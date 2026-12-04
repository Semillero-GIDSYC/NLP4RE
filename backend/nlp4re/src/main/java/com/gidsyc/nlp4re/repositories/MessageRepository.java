package com.gidsyc.nlp4re.repositories;

import com.gidsyc.nlp4re.models.Message;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface MessageRepository extends JpaRepository<Message, UUID> {
    List<Message> findAllByConversationIdOrderByCreatedAtAsc(UUID conversationId);

    @Query("SELECT m FROM Message m JOIN FETCH m.conversation c " +
           "WHERE c.project.id = :projectId AND m.kind = :kind ORDER BY m.createdAt ASC")
    List<Message> findByProjectIdAndKind(@Param("projectId") UUID projectId, @Param("kind") String kind);
}
