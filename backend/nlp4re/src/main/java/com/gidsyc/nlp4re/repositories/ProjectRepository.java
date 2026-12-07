package com.gidsyc.nlp4re.repositories;

import com.gidsyc.nlp4re.models.Project;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface ProjectRepository extends JpaRepository<Project, UUID> {
    List<Project> findAllByUserIdOrderByCreatedAtDesc(UUID userId);
}
