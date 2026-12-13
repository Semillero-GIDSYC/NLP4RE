package com.gidsyc.nlp4re.services;

import com.gidsyc.nlp4re.dto.chat.ConversationRequest;
import com.gidsyc.nlp4re.dto.chat.ConversationResponse;
import com.gidsyc.nlp4re.dto.chat.MessageRequest;
import com.gidsyc.nlp4re.dto.chat.MessageResponse;

import java.util.List;
import java.util.UUID;

public interface ConversationService {
    List<ConversationResponse> getConversations(String username);
    ConversationResponse createConversation(String username, ConversationRequest request);
    ConversationResponse moveConversation(UUID conversationId, String username, UUID projectId);
    List<MessageResponse> getMessages(UUID conversationId, String username);
    MessageResponse addMessage(UUID conversationId, String username, MessageRequest request);
    MessageResponse updateMessageKind(UUID conversationId, UUID messageId, String username, String kind);
    void deleteConversation(UUID conversationId, String username);
}
