export interface ConversationResponse {
  id: string;
  title: string;
  projectId: string | null;
  createdAt: string;
}

export type MessageKind = 'REQUIREMENT' | 'CHAT';

export interface MessageResponse {
  id: string;
  sender: string;
  content: string;
  kind: MessageKind;
  createdAt: string;
}

export interface ProjectResponse {
  id: string;
  name: string;
  description: string | null;
  conversationCount: number;
  createdAt: string;
}

export interface ProjectRequest {
  name: string;
  description: string;
}

export interface ProjectRequirement {
  id: string;
  conversationId: string;
  conversationTitle: string;
  content: string;
  createdAt: string;
}

/** Contexto del proyecto que se envía al servicio de IA junto con el requisito. */
export interface ProjectContextPayload {
  name: string;
  description: string | null;
  requirements: { text: string; sameConversation: boolean }[];
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: 'gemini' | 'openai' | 'anthropic' | 'local';
  description?: string;
  is_local: boolean;
  requires_key: boolean;
}

export interface ApiKeysConfig {
  gemini: string;
  openai: string;
  anthropic: string;
  localUrl: string;
}

export interface WebSocketMessage {
  type: 'status' | 'context' | 'evaluation_chunk' | 'evaluation_result' | 'feedback_chunk' | 'feedback_result' | 'done' | 'error' | 'chat_reply';
  content: any;
}
