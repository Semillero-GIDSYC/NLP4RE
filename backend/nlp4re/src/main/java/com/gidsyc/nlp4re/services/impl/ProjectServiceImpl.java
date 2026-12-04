package com.gidsyc.nlp4re.services.impl;

import com.gidsyc.nlp4re.dto.project.ProjectRequest;
import com.gidsyc.nlp4re.dto.project.ProjectRequirementResponse;
import com.gidsyc.nlp4re.dto.project.ProjectResponse;
import com.gidsyc.nlp4re.exceptions.BadRequestException;
import com.gidsyc.nlp4re.exceptions.ResourceNotFoundException;
import com.gidsyc.nlp4re.exceptions.UnauthorizedException;
import com.gidsyc.nlp4re.models.MessageKind;
import com.gidsyc.nlp4re.models.Project;
import com.gidsyc.nlp4re.models.User;
import com.gidsyc.nlp4re.repositories.ConversationRepository;
import com.gidsyc.nlp4re.repositories.MessageRepository;
import com.gidsyc.nlp4re.repositories.ProjectRepository;
import com.gidsyc.nlp4re.repositories.UserRepository;
import com.gidsyc.nlp4re.services.ProjectService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
@Transactional
public class ProjectServiceImpl implements ProjectService {

    private static final int MAX_NAME_LENGTH = 100;
    private static final int MAX_DESCRIPTION_LENGTH = 2000;

    private final ProjectRepository projectRepository;
    private final ConversationRepository conversationRepository;
    private final MessageRepository messageRepository;
    private final UserRepository userRepository;

    public ProjectServiceImpl(ProjectRepository projectRepository,
                              ConversationRepository conversationRepository,
                              MessageRepository messageRepository,
                              UserRepository userRepository) {
        this.projectRepository = projectRepository;
        this.conversationRepository = conversationRepository;
        this.messageRepository = messageRepository;
        this.userRepository = userRepository;
    }

    @Override
    public List<ProjectResponse> getProjects(String username) {
        User user = getUser(username);
        return projectRepository.findAllByUserIdOrderByCreatedAtDesc(user.getId()).stream()
                .map(this::mapToProjectResponse)
                .toList();
    }

    @Override
    public ProjectResponse getProject(UUID projectId, String username) {
        return mapToProjectResponse(getValidatedProject(projectId, username));
    }

    @Override
    public ProjectResponse createProject(String username, ProjectRequest request) {
        Project project = new Project();
        project.setUser(getUser(username));
        applyRequest(project, request);
        return mapToProjectResponse(projectRepository.save(project));
    }

    @Override
    public ProjectResponse updateProject(UUID projectId, String username, ProjectRequest request) {
        Project project = getValidatedProject(projectId, username);
        applyRequest(project, request);
        return mapToProjectResponse(projectRepository.save(project));
    }

    @Override
    public void deleteProject(UUID projectId, String username) {
        // Las conversaciones del proyecto (y sus mensajes) se eliminan en cascada en la base de datos
        projectRepository.delete(getValidatedProject(projectId, username));
    }

    @Override
    public List<ProjectRequirementResponse> getRequirements(UUID projectId, String username) {
        Project project = getValidatedProject(projectId, username);
        return messageRepository.findByProjectIdAndKind(project.getId(), MessageKind.REQUIREMENT).stream()
                .map(m -> new ProjectRequirementResponse(
                        m.getId(),
                        m.getConversation().getId(),
                        m.getConversation().getTitle(),
                        m.getContent(),
                        m.getCreatedAt()))
                .toList();
    }

    @Override
    public Project getValidatedProject(UUID projectId, String username) {
        User user = getUser(username);
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new ResourceNotFoundException("Proyecto no encontrado"));
        if (!project.getUser().getId().equals(user.getId())) {
            throw new UnauthorizedException("No está autorizado para acceder a este proyecto");
        }
        return project;
    }

    private void applyRequest(Project project, ProjectRequest request) {
        String name = request.name() == null ? "" : request.name().trim();
        String description = request.description() == null ? "" : request.description().trim();

        if (name.isEmpty() || name.length() > MAX_NAME_LENGTH) {
            throw new BadRequestException("El nombre del proyecto debe tener entre 1 y " + MAX_NAME_LENGTH + " caracteres.");
        }
        if (description.length() > MAX_DESCRIPTION_LENGTH) {
            throw new BadRequestException("La descripción no puede superar los " + MAX_DESCRIPTION_LENGTH + " caracteres.");
        }

        project.setName(name);
        project.setDescription(description.isEmpty() ? null : description);
    }

    private User getUser(String username) {
        return userRepository.findByUsername(username)
                .orElseThrow(() -> new ResourceNotFoundException("Usuario no encontrado"));
    }

    private ProjectResponse mapToProjectResponse(Project project) {
        return new ProjectResponse(
                project.getId(),
                project.getName(),
                project.getDescription(),
                conversationRepository.countByProjectId(project.getId()),
                project.getCreatedAt());
    }
}
