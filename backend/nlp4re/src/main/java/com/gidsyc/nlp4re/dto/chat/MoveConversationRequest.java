package com.gidsyc.nlp4re.dto.chat;

import java.util.UUID;

/** projectId null saca la conversacion del proyecto. */
public record MoveConversationRequest(
    UUID projectId
) {}
