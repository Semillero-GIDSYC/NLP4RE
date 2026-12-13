import json
import os
from pathlib import Path

from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser
from langchain_core.documents import Document

from ia_service.core.config import get_settings
from ia_service.core.llm import get_llm


BASE_DIMENSIONS = ["VERIFIABILITY", "ATOMICITY", "AMBIGUITY", "COMPLETENESS", "TRACEABLE"]
CONSISTENCY = "CONSISTENCY"
CONSISTENCY_NOT_APPLICABLE = {
    "score": None,
    "explanation": "No aplica: el requisito no pertenece a un proyecto, así que no hay otros requisitos con los cuales compararlo.",
}

CONSISTENCY_RULE = """6. CONSISTENCY (Consistencia con el proyecto): Mide si el requisito es coherente con los demás requisitos del proyecto: no los contradice ni los repite.
   - Nivel 0: Contradice a otro requisito del proyecto (valores, permisos, comportamientos o reglas incompatibles: no pueden cumplirse los dos a la vez) o lo duplica (especifica la misma acción, sobre el mismo objeto y para los mismos actores, con otras palabras; o uno de los dos ya contiene por completo al otro).
   - Nivel 1: Repite solo una parte de la funcionalidad de otro requisito: una parte concreta de lo que pide ya está especificada en otro requisito, pero el resto es nuevo.
   - Nivel 2: No contradice ni repite ningún requisito del proyecto. Compartir el mismo módulo, tema u objeto con otros requisitos es normal y no reduce el puntaje."""

CONSISTENCY_INSTRUCTIONS = """5. Para la dimensión "CONSISTENCY":
   - Compara el requerimiento únicamente con los requisitos listados en el "Contexto del proyecto".
   - Si asignas 0 o 1, indica en la explicación con cuál requisito ocurre el conflicto usando su identificador (por ejemplo, "[R3]") y explica brevemente la contradicción, la duplicación o el solapamiento.
   - Operaciones distintas sobre el mismo objeto (crear, consultar, modificar, eliminar) son requisitos diferentes y complementarios: no son duplicados ni solapamientos. Por ejemplo, "eliminar un plan de trabajo" no repite a "registrar un plan de trabajo" ni a "modificar un plan de trabajo". En cambio, la misma operación sobre el mismo objeto dicha con sinónimos sí es un duplicado (borrar = eliminar, editar = modificar, consultar = visualizar = ver, agendar = reservar).
   - Que un requisito se relacione con otro, lo complemente o dependa de él no es una inconsistencia.
   - Solo asigna 0 o 1 si puedes señalar exactamente qué parte de la funcionalidad se repite o qué regla se contradice; si no puedes, asigna 2.
   - Los requisitos marcados "(misma conversación)" pueden ser versiones anteriores del mismo requisito que el estudiante está reescribiendo: si el requerimiento parece una reescritura de uno de ellos, no lo cuentes como duplicado ni como contradicción. Esta excepción aplica solo a los requisitos que tienen esa marca; un requisito sin la marca que diga lo mismo sí es un duplicado.
   - Si el proyecto todavía no tiene otros requisitos, asigna 2 y explica que es el primer requisito del proyecto.
   - Usa la descripción del proyecto como contexto del dominio (actores, términos), sin cambiar las reglas de puntuación de las demás dimensiones."""


def evaluation_dimensions(with_project: bool) -> list[str]:
    """Dimensiones que el modelo debe calificar: CONSISTENCY solo cuando hay proyecto."""
    return BASE_DIMENSIONS + [CONSISTENCY] if with_project else list(BASE_DIMENSIONS)


def _get_llm(provider: str | None = None, model: str | None = None, api_key: str | None = None, base_url: str | None = None):
    return get_llm(provider=provider, model=model, api_key=api_key, base_url=base_url)


def _format_db_examples(examples: list[dict]) -> str:
    """Formatea los requerimientos de ejemplo recuperados de la DB."""
    if not examples:
        return "No se encontraron ejemplos de requerimientos en la base de datos."

    examples_str = ""
    for idx, ex in enumerate(examples):
        text = ex["text"]
        meta = ex["metadata"] or {}
        tag_str = meta.get("tags", "")

        # Parse tags like "VERIFIABILITY:1;ATOMICITY:0;AMBIGUITY:1;COMPLETENESS:1;TRACEABLE:1"
        tags = {}
        if isinstance(tag_str, str):
            for pair in tag_str.split(';'):
                if ':' in pair:
                    k, v = pair.split(':')
                    try:
                        tags[k.strip().upper()] = int(v.strip())
                    except ValueError:
                        pass

        examples_str += f"Ejemplo {idx + 1}:\nRequerimiento: {text}\nEvaluación:\n"
        for dim in ["VERIFIABILITY", "ATOMICITY", "AMBIGUITY", "COMPLETENESS", "TRACEABLE"]:
            score = tags.get(dim, 0)
            examples_str += f" - {dim}: {score}\n"
        examples_str += "\n"

    return examples_str


def _build_evaluation_prompt(examples_str: str, with_project: bool = False) -> ChatPromptTemplate:
    """
    Construye el prompt de evaluación con reglas del sistema (ISO 29148),
    ejemplos recuperados de la DB y contexto normativo.
    Con with_project=True agrega el contexto del proyecto (variable {project_context})
    y la dimensión CONSISTENCY.
    """
    # Definición estática de las reglas basadas en la ISO 29148
    rules_str = """1. VERIFIABILITY (Verificabilidad): Mide si existe un proceso finito y costo-efectivo para comprobar que el sistema cumple el requisito. Evitar términos subjetivos.
   - Nivel 0: El requisito usa términos subjetivos o no medibles (ej. 'rápido', 'fácil', 'seguro', 'estadísticas de uso' sin definir métricas). No se puede probar objetivamente.
   - Nivel 1: El requisito intenta incluir una métrica pero es incompleta, imprecisa o carece de contexto.
   - Nivel 2: El requisito incluye una métrica concreta, medible y objetiva bajo condiciones de prueba claras (ej. valores numéricos específicos, porcentajes o estados booleanos claros).

2. ATOMICITY (Atomicidad): Mide si el requisito expresa una única idea o función. No debe contener conjunciones que unan dos o más requisitos independientes.
   - Nivel 0: Expresa dos o más ideas independientes unidas por conjunciones como 'y', 'o', 'además'.
   - Nivel 1: Es mayormente atómico pero contiene una idea secundaria que podría separarse.
   - Nivel 2: Expresa exactamente una única idea y no puede dividirse más.

3. CLARITY / UNAMBIGUITY (Ambigüedad/Claridad): Mide si el requisito tiene una sola interpretación posible para todos los interesados.
   - Nivel 0: Usa términos sumamente ambiguos o vagos con múltiples interpretaciones. (Altamente Ambiguo - Calidad Mala).
   - Nivel 1: Es mayormente claro pero tiene al menos un término que podría malinterpretarse.
   - Nivel 2: Tiene una única interpretación posible. Todos los términos son precisos y el contexto está definido. (Libre de Ambigüedades - Calidad Óptima).

4. COMPLETENESS (Completitud): Mide si contiene toda la información necesaria para implementarlo y verificarlo (condición bajo la que aplica, acción del sistema y resultado esperado).
   - Nivel 0: Faltan dos o más elementos clave (condición, acción o resultado esperado).
   - Nivel 1: Mencionó la condición y la acción, pero no define un resultado o efecto esperado explícito. O le falta la condición de activación.
   - Nivel 2: Declara claramente y sin omisiones: la condición de activación (cuándo), la acción del sistema (qué) y el resultado o salida esperada (efecto visible).

5. TRACEABLE (Trazabilidad): Mide si el requisito se puede vincular a su origen.
   - Nivel 0: No hace referencia a ningún actor, stakeholder, rol, caso de uso o regla de negocio.
   - Nivel 1: Solo menciona a un actor genérico (ej. "El administrador...", "The user...", "todos los actores") o implica un flujo general, sin vincularse a un código o identificador formal de caso de uso o requisito origen.
   - Nivel 2: Referencia de manera clara, explícita y formal su origen o documento fuente mediante un identificador o código formal (ej. "según el caso de uso UC-04", "requisito de negocio BR-12")."""

    if with_project:
        rules_str += "\n\n" + CONSISTENCY_RULE
    project_section = (
        "\nContexto del proyecto al que pertenece el requerimiento:\n{project_context}\n" if with_project else ""
    )
    consistency_instructions = "\n" + CONSISTENCY_INSTRUCTIONS if with_project else ""
    consistency_output = (
        ',\n  "CONSISTENCY": {{"score": <0|1|2>, "explanation": "<explicación concisa en español que cite el requisito en conflicto, si lo hay>"}}'
        if with_project else ""
    )

    template = f"""Eres un experto en Ingeniería de Requisitos.
Se te proporcionará contexto normativo basado en la ISO 29148.
Tu tarea es evaluar un requerimiento según las reglas y ejemplos de referencia proporcionados.

Reglas de evaluación (ISO 29148):
{rules_str}

Ejemplos de referencia recuperados dinámicamente de la base de datos (con sus puntajes reales del dataset):
{examples_str}

Contexto normativo recuperado de la ISO:
{{context}}
{project_section}
Requerimiento a evaluar:
{{requirement}}

INSTRUCCIONES DE PUNTUACIÓN GENERALES:
1. Para todas las dimensiones, incluyendo "AMBIGUITY" (Claridad) y "TRACEABLE" (Trazabilidad):
   - Un puntaje de 0 es el PEOR caso (defecto completo: altamente ambiguo / nula trazabilidad / no verificable / no atómico).
   - Un puntaje de 1 es el caso PARCIAL o intermedio.
   - Un puntaje de 2 es el MEJOR caso (calidad óptima: nula ambigüedad o total claridad / excelente trazabilidad / totalmente verificable / totalmente atómico).
2. Para la dimensión "AMBIGUITY" (Claridad / No ambigüedad):
   - Mide la CLARIDAD del requerimiento. Un requerimiento sin ambigüedad debe evaluarse con puntaje 2 (Excelente calidad).
   - ¡CUIDADO! No asignes 0 para significar "cero ambigüedades". 0 significa "Altamente Ambiguo" (Malo). Para indicar "Sin ambigüedad" debes asignar 2.
3. Para la dimensión "TRACEABLE":
   - Mide si hay referencia explícita al origen.
   - REGLA ESTRICTA: Si el requerimiento no menciona un identificador o código formal (como "UC-04" o "BR-12"), pero sí menciona un actor genérico o rol (como "El administrador"), el puntaje de TRACEABLE debe ser 1 (No 2). Si no menciona absolutamente ningún actor ni origen, debe ser 0.
4. REGLA DE FIDELIDAD (FAITHFULNESS): En cada "explanation", debes justificar tu puntuación utilizando de forma directa la información provista en el "Contexto normativo recuperado de la ISO". Si el contexto recuperado no contiene información pertinente sobre el tema del requisito, indícalo explícitamente en la explicación en lugar de inventar justificaciones o asumir normas externas.{consistency_instructions}

INSTRUCCIONES DE SALIDA:
Analiza el requerimiento y devuelve EXACTAMENTE un JSON válido con la siguiente estructura (conservando la clave "AMBIGUITY" para compatibilidad con la base de datos):
{{{{
  "VERIFIABILITY": {{{{"score": <0|1|2>, "explanation": "<explicación concisa en español>"}}}},
  "ATOMICITY": {{{{"score": <0|1|2>, "explanation": "<explicación concisa en español>"}}}},
  "AMBIGUITY": {{{{"score": <0|1|2>, "explanation": "<explicación concisa en español de la claridad o falta de ambigüedad del requisito>"}}}},
  "COMPLETENESS": {{{{"score": <0|1|2>, "explanation": "<explicación concisa en español>"}}}},
  "TRACEABLE": {{{{"score": <0|1|2>, "explanation": "<explicación concisa en español>"}}}}{consistency_output}
}}}}

IMPORTANTE:
- Responde SOLO con el JSON, sin texto adicional, sin markdown, sin bloques de código.
- Cada score es un entero: 0, 1 o 2.
- Cada explanation es una cadena de texto concisa en español."""

    return ChatPromptTemplate.from_template(template)


def _format_context(docs: list[Document]) -> str:
    """Formatea los documentos de contexto como string."""
    if not docs:
        return "No se encontró contexto normativo relevante."

    context_parts = []
    for i, doc in enumerate(docs):
        source = doc.metadata.get("source_file", doc.metadata.get("source", "desconocido"))
        context_parts.append(f"[Contexto {i + 1} - {source}]\n{doc.page_content}")

    return "\n\n".join(context_parts)


def evaluate_requirement(
    requirement_text: str,
    context_docs: list[Document],
    provider: str | None = None,
    model: str | None = None,
    api_key: str | None = None,
    base_url: str | None = None,
    project_context: str | None = None,
) -> dict:
    """
    Evalúa un requisito usando LLM con contexto del retriever.
    Si se pasa project_context (texto ya formateado), también califica CONSISTENCY.

    Args:
        requirement_text: Texto del requisito a evaluar.
        context_docs: Documentos de contexto del retriever.
        provider: Proveedor de LLM (gemini, openai, anthropic, local).
        model: Nombre del modelo específico.
        api_key: Clave API personalizada.
        base_url: URL base personalizada (para modelos locales).

    Returns:
        Diccionario con evaluación estructurada por dimensión.
    """
    from ia_service.services.retriever.retriever_service import retrieve_examples

    # 1. Recuperar 4 ejemplos dinámicos de requerimientos
    examples_list = retrieve_examples(requirement_text, k=4)
    examples_str = _format_db_examples(examples_list)

    llm = get_llm(provider=provider, model=model, api_key=api_key, base_url=base_url)
    with_project = project_context is not None
    prompt = _build_evaluation_prompt(examples_str, with_project=with_project)
    context_str = _format_context(context_docs)

    # Ejecutar cadena LLM
    chain = prompt | llm | StrOutputParser()
    inputs = {"context": context_str, "requirement": requirement_text}
    if with_project:
        inputs["project_context"] = project_context
    raw_response = chain.invoke(inputs)


    # Parsear JSON de la respuesta
    try:
        # Limpiar posibles artifacts de markdown
        cleaned = raw_response.strip()
        if cleaned.startswith("```"):
            # Remover bloques de código markdown
            cleaned = cleaned.split("\n", 1)[1] if "\n" in cleaned else cleaned
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3]
            cleaned = cleaned.strip()

        evaluation = json.loads(cleaned)

        # Validar estructura
        required_keys = set(evaluation_dimensions(with_project))
        if not required_keys.issubset(evaluation.keys()):
            missing = required_keys - evaluation.keys()
            # Agregar dimensiones faltantes con score 0
            for key in missing:
                evaluation[key] = {"score": 0, "explanation": "No evaluado por el LLM."}

        return evaluation

    except json.JSONDecodeError as e:

        # Fallback: retornar evaluación vacía
        return {
            dim: {"score": 0, "explanation": "Error en la evaluación automática. Revisar manualmente."}
            for dim in evaluation_dimensions(with_project)
        }
