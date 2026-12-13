import hashlib
import logging
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field

from ia_service.core.config import get_settings

logger = logging.getLogger(__name__)


@dataclass
class ProjectRequirement:
    """Requisito ya evaluado dentro del proyecto."""

    text: str
    same_conversation: bool = False


@dataclass
class ProjectContext:
    """Contexto que el frontend envía cuando la conversación pertenece a un proyecto."""

    name: str
    description: str | None = None
    requirements: list[ProjectRequirement] = field(default_factory=list)


def _normalize(text: str) -> str:
    """Misma normalización que la caché: minúsculas, espacios simples y sin puntuación final."""
    normalized = re.sub(r"\s+", " ", text.strip().lower())
    return re.sub(r"[.!?]+$", "", normalized)


def parse_project_context(raw: dict | None) -> ProjectContext | None:
    """Convierte el campo 'project' del mensaje del WebSocket. Devuelve None si no hay proyecto."""
    if not isinstance(raw, dict) or not str(raw.get("name") or "").strip():
        return None

    requirements = []
    for item in raw.get("requirements") or []:
        if isinstance(item, str):
            text, same = item, False
        elif isinstance(item, dict):
            text = item.get("text", "")
            same = bool(item.get("sameConversation") or item.get("same_conversation"))
        else:
            continue
        if text and text.strip():
            requirements.append(ProjectRequirement(text=text.strip(), same_conversation=same))

    description = str(raw.get("description") or "").strip() or None
    return ProjectContext(name=str(raw["name"]).strip(), description=description, requirements=requirements)


class ContextSelector(ABC):
    """Decide qué requisitos del proyecto se incluyen en el prompt."""

    @abstractmethod
    def select(self, requirement_text: str, requirements: list[ProjectRequirement]) -> list[ProjectRequirement]:
        pass


class AllRequirementsSelector(ContextSelector):
    """Incluye todos los requisitos del proyecto (estrategia inicial)."""

    def select(self, requirement_text: str, requirements: list[ProjectRequirement]) -> list[ProjectRequirement]:
        current = _normalize(requirement_text)
        selected: list[ProjectRequirement] = []
        seen: set[str] = set()
        for req in requirements:
            key = _normalize(req.text)
            # El mismo texto reenviado en la misma conversación es un reintento, no un duplicado
            if key == current and req.same_conversation:
                continue
            if key in seen:
                continue
            seen.add(key)
            selected.append(req)
        return selected


# Para agregar una estrategia (p. ej. los requisitos más similares por embeddings),
# implementar ContextSelector y registrarla aquí con el nombre que se usará en PROJECT_CONTEXT_STRATEGY.
SELECTORS: dict[str, type[ContextSelector]] = {
    "all": AllRequirementsSelector,
}


def get_context_selector() -> ContextSelector:
    settings = get_settings()
    strategy = (settings.PROJECT_CONTEXT_STRATEGY or "all").lower().strip()
    selector_cls = SELECTORS.get(strategy)
    if selector_cls is None:
        logger.warning("Estrategia de contexto desconocida '%s'; se usa 'all'", strategy)
        selector_cls = AllRequirementsSelector
    return selector_cls()


def select_project_requirements(requirement_text: str, project: ProjectContext) -> list[ProjectRequirement]:
    """Aplica la estrategia configurada y el límite opcional de requisitos (0 = sin límite)."""
    selected = get_context_selector().select(requirement_text, project.requirements)
    limit = get_settings().PROJECT_CONTEXT_MAX_REQUIREMENTS
    if limit and limit > 0:
        selected = selected[-limit:]  # los más recientes
    return selected


def format_project_context(project: ProjectContext, selected: list[ProjectRequirement]) -> str:
    """Texto del contexto del proyecto que se inserta en el prompt de evaluación."""
    lines = [f"Nombre del proyecto: {project.name}"]
    lines.append(f"Descripción del proyecto: {project.description or 'Sin descripción.'}")
    if not selected:
        lines.append("Requisitos del proyecto: ninguno todavía (este es el primer requisito que se evalúa).")
    else:
        lines.append("Requisitos ya evaluados en el proyecto:")
        for i, req in enumerate(selected, 1):
            marker = " (misma conversación)" if req.same_conversation else ""
            lines.append(f"[R{i}]{marker} {req.text}")
    return "\n".join(lines)


def project_fingerprint(project: ProjectContext | None, selected: list[ProjectRequirement] | None) -> str | None:
    """Huella del contexto para la clave de caché: cambia si cambia el proyecto o sus requisitos."""
    if project is None:
        return None
    parts = [project.name, project.description or ""]
    parts += [f"{int(r.same_conversation)}:{_normalize(r.text)}" for r in (selected or [])]
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()[:16]
