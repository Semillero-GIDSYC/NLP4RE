import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ConversationResponse, MessageKind, MessageResponse } from '../models/chat.model';

@Injectable({
  providedIn: 'root'
})
export class ChatService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = 'http://localhost:8081/api/v1/conversations';

  getConversations(): Observable<ConversationResponse[]> {
    return this.http.get<ConversationResponse[]>(this.apiUrl);
  }

  createConversation(title: string, projectId: string | null = null): Observable<ConversationResponse> {
    return this.http.post<ConversationResponse>(this.apiUrl, { title, projectId });
  }

  moveConversation(conversationId: string, projectId: string | null): Observable<ConversationResponse> {
    return this.http.patch<ConversationResponse>(`${this.apiUrl}/${conversationId}/project`, { projectId });
  }

  getMessages(conversationId: string): Observable<MessageResponse[]> {
    return this.http.get<MessageResponse[]>(`${this.apiUrl}/${conversationId}/messages`);
  }

  addMessage(conversationId: string, sender: string, content: string): Observable<MessageResponse> {
    return this.http.post<MessageResponse>(`${this.apiUrl}/${conversationId}/messages`, { sender, content });
  }

  updateMessageKind(conversationId: string, messageId: string, kind: MessageKind): Observable<MessageResponse> {
    return this.http.patch<MessageResponse>(`${this.apiUrl}/${conversationId}/messages/${messageId}`, { kind });
  }

  deleteConversation(conversationId: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${conversationId}`);
  }
}
