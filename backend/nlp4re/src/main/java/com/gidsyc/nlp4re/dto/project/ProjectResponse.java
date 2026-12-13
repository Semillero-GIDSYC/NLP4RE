package com.gidsyc.nlp4re.dto.project;

import java.time.LocalDateTime;
import java.util.UUID;

public record ProjectResponse(
    UUID id,
    String name,
    String description,
    long conversationCount,
    LocalDateTime createdAt
) {}
