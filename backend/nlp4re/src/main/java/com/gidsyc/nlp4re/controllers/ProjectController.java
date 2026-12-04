package com.gidsyc.nlp4re.controllers;

import com.gidsyc.nlp4re.dto.project.ProjectRequest;
import com.gidsyc.nlp4re.dto.project.ProjectRequirementResponse;
import com.gidsyc.nlp4re.dto.project.ProjectResponse;
import com.gidsyc.nlp4re.services.ProjectService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@Tag(name = "Projects", description = "Endpoints para agrupar conversaciones en proyectos")
@RestController
@RequestMapping("/api/v1/projects")
public class ProjectController {

    private final ProjectService projectService;

    public ProjectController(ProjectService projectService) {
        this.projectService = projectService;
    }

    @GetMapping
    @Operation(summary = "Listar los proyectos del usuario autenticado")
    public ResponseEntity<List<ProjectResponse>> getProjects() {
        return ResponseEntity.ok(projectService.getProjects(getAuthenticatedUsername()));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Obtener un proyecto")
    public ResponseEntity<ProjectResponse> getProject(@PathVariable UUID id) {
        return ResponseEntity.ok(projectService.getProject(id, getAuthenticatedUsername()));
    }

    @PostMapping
    @Operation(summary = "Crear un proyecto")
    public ResponseEntity<ProjectResponse> createProject(@RequestBody ProjectRequest request) {
        return ResponseEntity.ok(projectService.createProject(getAuthenticatedUsername(), request));
    }

    @PutMapping("/{id}")
    @Operation(summary = "Editar el nombre y la descripción de un proyecto")
    public ResponseEntity<ProjectResponse> updateProject(@PathVariable UUID id, @RequestBody ProjectRequest request) {
        return ResponseEntity.ok(projectService.updateProject(id, getAuthenticatedUsername(), request));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Eliminar un proyecto junto con sus conversaciones")
    public ResponseEntity<Void> deleteProject(@PathVariable UUID id) {
        projectService.deleteProject(id, getAuthenticatedUsername());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/requirements")
    @Operation(summary = "Listar los requisitos evaluados en las conversaciones del proyecto")
    public ResponseEntity<List<ProjectRequirementResponse>> getRequirements(@PathVariable UUID id) {
        return ResponseEntity.ok(projectService.getRequirements(id, getAuthenticatedUsername()));
    }

    private String getAuthenticatedUsername() {
        return SecurityContextHolder.getContext().getAuthentication().getName();
    }
}
