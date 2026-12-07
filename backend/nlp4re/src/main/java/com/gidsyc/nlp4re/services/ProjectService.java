package com.gidsyc.nlp4re.services;

import com.gidsyc.nlp4re.dto.project.ProjectRequest;
import com.gidsyc.nlp4re.dto.project.ProjectRequirementResponse;
import com.gidsyc.nlp4re.dto.project.ProjectResponse;
import com.gidsyc.nlp4re.models.Project;

import java.util.List;
import java.util.UUID;

public interface ProjectService {
    List<ProjectResponse> getProjects(String username);
    ProjectResponse getProject(UUID projectId, String username);
    ProjectResponse createProject(String username, ProjectRequest request);
    ProjectResponse updateProject(UUID projectId, String username, ProjectRequest request);
    void deleteProject(UUID projectId, String username);
    List<ProjectRequirementResponse> getRequirements(UUID projectId, String username);
    Project getValidatedProject(UUID projectId, String username);
}
