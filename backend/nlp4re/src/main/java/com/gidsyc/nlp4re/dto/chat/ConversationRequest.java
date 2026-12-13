package com.gidsyc.nlp4re.dto.chat;

import java.util.UUID;

public record ConversationRequest(
    String title,
    UUID projectId
) {}
