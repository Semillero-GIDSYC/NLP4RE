package com.gidsyc.nlp4re.dto.project;

import java.time.LocalDateTime;
import java.util.UUID;

public record ProjectRequirementResponse(
    UUID id,
    UUID conversationId,
    String conversationTitle,
    String content,
    LocalDateTime createdAt
) {}
