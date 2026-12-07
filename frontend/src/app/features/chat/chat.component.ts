import { Component, ElementRef, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, map, of } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { ChatService } from '../../core/services/chat.service';
import { ProjectService } from '../../core/services/project.service';
import { WebSocketService } from '../../core/services/websocket.service';
import { ModelService } from '../../core/services/model.service';
import { TypewriterComponent } from '../../shared/typewriter/typewriter.component';
import {
  ConversationResponse,
  MessageResponse,
  ProjectContextPayload,
  ProjectRequirement,
  ProjectResponse,
  WebSocketMessage
} from '../../core/models/chat.model';

@Component({
  selector: 'app-chat',
  imports: [CommonModule, FormsModule, RouterLink, TypewriterComponent],
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.css',
  host: { '(document:keydown.escape)': 'closeModals()' }
})
export class ChatComponent implements OnInit {
  @ViewChild('scrollContainer') private scrollContainer!: ElementRef;

  private readonly authService = inject(AuthService);
  private readonly chatService = inject(ChatService);
  private readonly projectService = inject(ProjectService);
  private readonly websocketService = inject(WebSocketService);
  readonly modelService = inject(ModelService);

  readonly currentUser = this.authService.currentUser;
  readonly conversations = signal<ConversationResponse[]>([]);
  readonly activeConversation = signal<ConversationResponse | null>(null);
  readonly messages = signal<MessageResponse[]>([]);

  // Proyectos (carpetas)
  readonly projects = signal<ProjectResponse[]>([]);
  readonly expandedProjects = signal<Set<string>>(new Set());
  readonly viewProject = signal<ProjectResponse | null>(null);
  readonly viewRequirements = signal<ProjectRequirement[]>([]);
  // Proyecto en el que se creará la próxima conversación (null = chat suelto)
  readonly newChatProjectId = signal<string | null>(null);
  readonly looseConversations = computed(() => this.conversations().filter(c => !c.projectId));

  // Ventana para crear o editar un proyecto
  readonly projectModal = signal<{ mode: 'create' | 'edit'; project?: ProjectResponse } | null>(null);
  readonly projectName = signal('');
  readonly projectDescription = signal('');
  readonly projectError = signal<string | null>(null);
  readonly projectSaving = signal(false);

  // Confirmación para eliminar un proyecto y ventana para mover una conversación
  readonly projectToDelete = signal<ProjectResponse | null>(null);
  readonly deletingProject = signal(false);
  readonly conversationToMove = signal<ConversationResponse | null>(null);

  readonly typingMessageId = signal<string | null>(null);
  readonly typingElapsed = signal(0);
  readonly typingSpeed = 10;
  private typingTimer?: ReturnType<typeof setInterval>;
  private followTyping = true;
  private lastScrollTop = 0;
  readonly baseDimensions = ['VERIFIABILITY', 'ATOMICITY', 'AMBIGUITY', 'COMPLETENESS', 'TRACEABLE'];
  // Orden en que se escriben las explicaciones: las 5 dimensiones y después la consistencia
  private readonly dimensions = [...this.baseDimensions, 'CONSISTENCY'];
  readonly consistencyIndex = this.baseDimensions.length;

  readonly inputValue = signal('');
  readonly isAnalyzing = signal(false);
  readonly currentStatus = signal('');

  // Real-time Token Streaming Signals
  readonly streamingEvaluation = signal<any>(null);
  readonly streamingFeedback = signal<any>(null);
  readonly streamingSuggestions = signal<string[]>([]);
  readonly chatReply = signal('');
  readonly analysisError = signal('');

  private accumulatedEval = '';
  private accumulatedFeedback = '';

  // API Key & Model Configuration Modal State
  readonly isConfigModalOpen = signal(false);
  readonly configGeminiKey = signal('');
  readonly configOpenAIKey = signal('');
  readonly configAnthropicKey = signal('');
  readonly configLocalUrl = signal('http://localhost:1234/v1');

  ngOnInit(): void {
    this.loadConversations();
    this.loadProjects();
    this.modelService.fetchModels().subscribe();
  }

  loadConversations(): void {
    this.chatService.getConversations().subscribe({
      next: (data) => this.conversations.set(data),
      error: (err) => console.error('Error cargando conversaciones', err)
    });
  }

  loadProjects(): void {
    this.projectService.getProjects().subscribe({
      next: (data) => this.projects.set(data),
      error: (err) => console.error('Error cargando proyectos', err)
    });
  }

  // ---------- Proyectos ----------

  projectConversations(projectId: string): ConversationResponse[] {
    return this.conversations().filter(c => c.projectId === projectId);
  }

  projectById(projectId: string | null | undefined): ProjectResponse | null {
    if (!projectId) return null;
    return this.projects().find(p => p.id === projectId) ?? null;
  }

  isExpanded(projectId: string): boolean {
    return this.expandedProjects().has(projectId);
  }

  toggleProject(event: Event, projectId: string): void {
    event.stopPropagation();
    this.expandedProjects.update(set => {
      const next = new Set(set);
      if (next.has(projectId)) {
        next.delete(projectId);
      } else {
        next.add(projectId);
      }
      return next;
    });
  }

  private expandProject(projectId: string): void {
    this.expandedProjects.update(set => new Set(set).add(projectId));
  }

  openProject(project: ProjectResponse): void {
    if (this.isAnalyzing()) return;
    this.stopTyping();
    this.resetStreaming();
    this.activeConversation.set(null);
    this.messages.set([]);
    this.viewProject.set(project);
    this.newChatProjectId.set(project.id);
    this.expandProject(project.id);
    this.viewRequirements.set([]);
    this.projectService.getRequirements(project.id).subscribe({
      next: (data) => this.viewRequirements.set(data),
      error: (err) => console.error('Error cargando requisitos del proyecto', err)
    });
  }

  startNewConversationInProject(event: Event | null, projectId: string): void {
    event?.stopPropagation();
    if (this.isAnalyzing()) return;
    this.startNewConversation();
    this.newChatProjectId.set(projectId);
    this.expandProject(projectId);
  }

  openCreateProject(): void {
    this.projectName.set('');
    this.projectDescription.set('');
    this.projectError.set(null);
    this.projectModal.set({ mode: 'create' });
  }

  openEditProject(event: Event | null, project: ProjectResponse): void {
    event?.stopPropagation();
    this.projectName.set(project.name);
    this.projectDescription.set(project.description ?? '');
    this.projectError.set(null);
    this.projectModal.set({ mode: 'edit', project });
  }

  saveProject(): void {
    const modal = this.projectModal();
    const name = this.projectName().trim();
    if (!modal || !name || this.projectSaving()) return;

    this.projectSaving.set(true);
    this.projectError.set(null);
    const request = { name, description: this.projectDescription().trim() };
    const call = modal.mode === 'edit' && modal.project
      ? this.projectService.updateProject(modal.project.id, request)
      : this.projectService.createProject(request);

    call.subscribe({
      next: (saved) => {
        this.projectSaving.set(false);
        this.projectModal.set(null);
        if (modal.mode === 'edit') {
          this.projects.update(list => list.map(p => p.id === saved.id ? saved : p));
          if (this.viewProject()?.id === saved.id) this.viewProject.set(saved);
        } else {
          this.projects.update(list => [saved, ...list]);
          this.openProject(saved);
        }
      },
      error: (err) => {
        this.projectSaving.set(false);
        this.projectError.set(this.getErrorMessage(err, 'No se pudo guardar el proyecto.'));
      }
    });
  }

  askDeleteProject(event: Event | null, project: ProjectResponse): void {
    event?.stopPropagation();
    if (this.isAnalyzing()) return;
    this.projectToDelete.set(project);
  }

  confirmDeleteProject(): void {
    const project = this.projectToDelete();
    if (!project || this.deletingProject()) return;

    this.deletingProject.set(true);
    this.projectService.deleteProject(project.id).subscribe({
      next: () => {
        this.deletingProject.set(false);
        this.projectToDelete.set(null);
        const activeWasInside = this.activeConversation()?.projectId === project.id;
        // Las conversaciones del proyecto también se eliminaron en el servidor
        this.conversations.update(list => list.filter(c => c.projectId !== project.id));
        this.projects.update(list => list.filter(p => p.id !== project.id));
        if (activeWasInside || this.viewProject()?.id === project.id || this.newChatProjectId() === project.id) {
          this.startNewConversation();
        }
      },
      error: (err) => {
        this.deletingProject.set(false);
        console.error('Error al eliminar el proyecto', err);
      }
    });
  }

  openMoveConversation(event: Event, conv: ConversationResponse): void {
    event.stopPropagation();
    if (this.isAnalyzing()) return;
    this.conversationToMove.set(conv);
  }

  moveConversationTo(projectId: string | null): void {
    const conv = this.conversationToMove();
    if (!conv) return;
    if (conv.projectId === projectId) {
      this.conversationToMove.set(null);
      return;
    }
    this.chatService.moveConversation(conv.id, projectId).subscribe({
      next: (updated) => {
        this.conversations.update(list => list.map(c => c.id === updated.id ? updated : c));
        if (this.activeConversation()?.id === updated.id) this.activeConversation.set(updated);
        if (projectId) this.expandProject(projectId);
        this.conversationToMove.set(null);
        // Si la vista del proyecto está abierta, sus requisitos cambiaron
        const view = this.viewProject();
        if (view && (view.id === projectId || view.id === conv.projectId)) this.openProject(view);
      },
      error: (err) => console.error('Error al mover la conversación', err)
    });
  }

  closeModals(): void {
    if (this.projectSaving() || this.deletingProject()) return;
    this.projectModal.set(null);
    this.projectToDelete.set(null);
    this.conversationToMove.set(null);
    this.isConfigModalOpen.set(false);
  }

  /** Requisitos del proyecto que el modelo recibe como contexto para calificar la consistencia. */
  private buildProjectContext(conv: ConversationResponse): Observable<ProjectContextPayload | null> {
    const project = this.projectById(conv.projectId);
    if (!project) return of(null);
    return this.projectService.getRequirements(project.id).pipe(
      map(requirements => ({
        name: project.name,
        description: project.description,
        requirements: requirements.map(r => ({ text: r.content, sameConversation: r.conversationId === conv.id }))
      }))
    );
  }

  // ---------- Conversaciones ----------

  selectConversation(conv: ConversationResponse): void {
    if (this.isAnalyzing()) return;
    this.viewProject.set(null);
    this.newChatProjectId.set(conv.projectId);
    this.activeConversation.set(conv);
    this.resetStreaming();
    this.stopTyping();

    this.chatService.getMessages(conv.id).subscribe({
      next: (data) => {
        this.messages.set(data);
        this.scrollToBottom();
      },
      error: (err) => console.error('Error cargando mensajes', err)
    });
  }

  startNewConversation(): void {
    if (this.isAnalyzing()) return;
    this.viewProject.set(null);
    this.newChatProjectId.set(null);
    this.activeConversation.set(null);
    this.messages.set([]);
    this.resetStreaming();
    this.inputValue.set('');
    this.stopTyping();
  }

  deleteConversation(event: Event, convId: string): void {
    event.stopPropagation();
    if (this.isAnalyzing()) return;

    this.chatService.deleteConversation(convId).subscribe({
      next: () => {
        this.conversations.update(list => list.filter(c => c.id !== convId));
        if (this.activeConversation()?.id === convId) {
          const projectId = this.activeConversation()?.projectId ?? null;
          this.startNewConversation();
          this.newChatProjectId.set(projectId);
        }
        const view = this.viewProject();
        if (view) this.openProject(view);
      },
      error: (err) => console.error('Error al borrar conversacion', err)
    });
  }

  typingDelay(aiData: any, kind: 'dim' | 'sug', index: number): number {
    const texts: string[] = [
      ...this.dimensions.map(d => aiData.evaluation[d]?.explanation ?? ''),
      ...aiData.feedback.suggestions
    ];
    const position = kind === 'dim' ? index : this.dimensions.length + index;
    const charsBefore = texts.slice(0, position).reduce((sum, t) => sum + t.length, 0);
    return charsBefore * this.typingSpeed;
  }

  // Una tarjeta o sugerencia del mensaje que se está escribiendo solo aparece cuando le toca
  isTypingVisible(msgId: string, aiData: any, kind: 'dim' | 'sug', index: number): boolean {
    if (msgId !== this.typingMessageId()) return true;
    return this.typingElapsed() >= this.typingDelay(aiData, kind, index);
  }

  private startTyping(msg: MessageResponse): void {
    const aiData = this.parseJSONContent(msg.content);
    const isEvaluation = aiData?.evaluation && aiData?.feedback;

    this.stopTyping();
    // Una evaluación escribe tarjeta por tarjeta; una respuesta de texto plano se escribe completa
    const total = isEvaluation
      ? this.typingDelay(aiData, 'sug', aiData.feedback.suggestions.length)
      : msg.content.length * this.typingSpeed;
    this.followTyping = true;
    const start = Date.now();
    this.typingMessageId.set(msg.id);
    this.typingElapsed.set(0);
    this.typingTimer = setInterval(() => {
      const elapsed = Date.now() - start;
      this.typingElapsed.set(elapsed);
      // Solo baja si el usuario no subió a leer algo
      if (this.followTyping) {
        requestAnimationFrame(() => {
          const el = this.scrollContainer.nativeElement;
          el.scrollTop = el.scrollHeight;
          this.lastScrollTop = el.scrollTop;
        });
      }
      // Margen para que el último texto termine antes de pasar a mostrarlo estático
      if (elapsed > total + 300) {
        this.stopTyping();
      }
    }, 30);
  }

  private stopTyping(): void {
    clearInterval(this.typingTimer);
    this.typingMessageId.set(null);
  }


  openConfigModal(): void {
    const keys = this.modelService.apiKeys();
    this.configGeminiKey.set(keys.gemini);
    this.configOpenAIKey.set(keys.openai);
    this.configAnthropicKey.set(keys.anthropic);
    this.configLocalUrl.set(keys.localUrl);
    this.isConfigModalOpen.set(true);
  }

  closeConfigModal(): void {
    this.isConfigModalOpen.set(false);
  }

  saveConfig(): void {
    this.modelService.saveApiKeys({
      gemini: this.configGeminiKey().trim(),
      openai: this.configOpenAIKey().trim(),
      anthropic: this.configAnthropicKey().trim(),
      localUrl: this.configLocalUrl().trim() || 'http://localhost:1234/v1'
    });
    this.isConfigModalOpen.set(false);
  }

  onModelSelectChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    if (select && select.value) {
      this.modelService.selectModelById(select.value);
    }
  }

  private resetStreaming(): void {
    this.streamingEvaluation.set(null);
    this.streamingFeedback.set(null);
    this.streamingSuggestions.set([]);
    this.accumulatedEval = '';
    this.accumulatedFeedback = '';
    this.chatReply.set('');
    this.analysisError.set('');
  }

  onSend(): void {
    const text = this.inputValue().trim();
    if (!text || this.isAnalyzing()) return;

    this.inputValue.set('');

    if (!this.activeConversation()) {
      const title = text.length > 35 ? text.substring(0, 35) + '...' : text;
      this.chatService.createConversation(title, this.newChatProjectId()).subscribe({
        next: (conv) => {
          this.viewProject.set(null);
          this.activeConversation.set(conv);
          this.conversations.update(list => [conv, ...list]);
          if (conv.projectId) this.expandProject(conv.projectId);
          this.saveAndAnalyzeMessage(conv, text);
        },
        error: (err) => console.error('Error creando conversacion', err)
      });
    } else {
      this.saveAndAnalyzeMessage(this.activeConversation()!, text);
    }
  }

  private saveAndAnalyzeMessage(conv: ConversationResponse, text: string): void {
    const convId = conv.id;
    this.chatService.addMessage(convId, 'USER', text).subscribe({
      next: (userMsg) => {
        this.messages.update(list => [...list, userMsg]);
        this.scrollToBottom();

        this.isAnalyzing.set(true);
        this.currentStatus.set(conv.projectId ? 'Reuniendo los requisitos del proyecto...' : 'Iniciando analizador...');
        this.resetStreaming();

        this.buildProjectContext(conv).subscribe({
          next: (project) => this.runAnalysis(convId, userMsg, text, project),
          error: (err) => {
            // Si no se pudo leer el proyecto, se analiza igual pero sin contexto
            console.error('Error cargando el contexto del proyecto', err);
            this.runAnalysis(convId, userMsg, text, null);
          }
        });
      },
      error: (err) => console.error('Error al guardar mensaje usuario', err)
    });
  }

  private runAnalysis(convId: string, userMsg: MessageResponse, text: string, project: ProjectContextPayload | null): void {
    const selModel = this.modelService.selectedModel();
    const apiKey = this.modelService.getCurrentApiKey();
    const localUrl = this.modelService.getCurrentLocalUrl();

    this.websocketService.analyzeRequirement(text, {
      provider: selModel.provider,
      model: selModel.id,
      apiKey,
      localUrl,
      project
    }).subscribe({
      next: (msg: WebSocketMessage) => {
        if (msg.type === 'status') {
          this.currentStatus.set(msg.content);
          this.scrollToBottom();
        } else if (msg.type === 'evaluation_chunk') {
          // Parse token by token streaming for evaluation dimensions
          this.accumulatedEval += msg.content;
          for (const dim of this.baseDimensions) {
            const regex = new RegExp(`"${dim}"\\s*:\\s*\\{[\\s\\S]*?"score"\\s*:\\s*(\\d)[\\s\\S]*?"explanation"\\s*:\\s*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)`);
            const match = this.accumulatedEval.match(regex);
            if (match) {
              const current = this.streamingEvaluation() || {};
              current[dim] = {
                score: parseInt(match[1], 10),
                explanation: match[2].replace(/\\"/g, '"').replace(/\\n/g, '\n')
              };
              this.streamingEvaluation.set({ ...current });
            }
          }
          this.scrollToBottom();
        } else if (msg.type === 'evaluation_result') {
          this.streamingEvaluation.set(msg.content);
          this.scrollToBottom();
        } else if (msg.type === 'feedback_chunk') {
          // Parse token by token streaming for suggestions
          this.accumulatedFeedback += msg.content;

          // Extract suggestions in real time
          const suggMatch = this.accumulatedFeedback.match(/"suggestions"\s*:\s*\[([\s\S]*?)(\]|$)/);
          if (suggMatch) {
            const items = [...suggMatch[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => m[1].replace(/\\"/g, '"'));
            const unclosed = suggMatch[1].match(/"((?:[^"\\]|\\.)*)$/);
            if (unclosed && unclosed[1]) {
              items.push(unclosed[1].replace(/\\"/g, '"'));
            }
            if (items.length > 0) {
              this.streamingSuggestions.set(items);
            }
          }
          this.scrollToBottom();
        } else if (msg.type === 'feedback_result') {
          this.streamingFeedback.set(msg.content);
          if (msg.content.suggestions) {
            this.streamingSuggestions.set(msg.content.suggestions);
          }
          this.scrollToBottom();
        } else if (msg.type === 'chat_reply') {
          this.chatReply.set(msg.content);
        } else if (msg.type === 'error') {
          this.analysisError.set(msg.content);
        }
      },
      error: (err) => {
        console.error('Error en websocket streaming', err);
        this.isAnalyzing.set(false);
        this.currentStatus.set('');
      },
      complete: () => {
        this.isAnalyzing.set(false);
        this.currentStatus.set('');

        const evalObj = this.streamingEvaluation();
        const feedObj = this.streamingFeedback() || {
          suggestions: this.streamingSuggestions().length > 0 ? this.streamingSuggestions() : ['Evaluación completada.']
        };

        let finalAIContent = '';
        const wasEvaluated = !this.chatReply() && !!evalObj && !!feedObj;
        if (this.chatReply()) {
          finalAIContent = this.chatReply();
        } else if (wasEvaluated) {
          finalAIContent = JSON.stringify({
            evaluation: evalObj,
            feedback: feedObj
          });
        } else {
          finalAIContent = this.analysisError() || 'No se pudo completar el análisis del requisito.';
        }

        // Si se evaluó como requisito, pasa a formar parte del contexto del proyecto
        if (wasEvaluated) {
          this.chatService.updateMessageKind(convId, userMsg.id, 'REQUIREMENT').subscribe({
            next: (updated) => this.messages.update(list => list.map(m => m.id === updated.id ? updated : m)),
            error: (err) => console.error('Error al marcar el mensaje como requisito', err)
          });
        }

        this.chatService.addMessage(convId, 'AI', finalAIContent).subscribe({
          next: (aiMsg) => {
            this.messages.update(list => [...list, aiMsg]);
            this.resetStreaming();
            this.scrollToBottom();
            this.startTyping(aiMsg);
          },
          error: (err) => console.error('Error al guardar respuesta IA', err)
        });
      }
    });
  }

  parseJSONContent(content: string): any {
    try {
      return JSON.parse(content);
    } catch {
      return null;
    }
  }

  dimensionLabel(dim: string): string {
    return dim === 'TRACEABLE' ? 'TRAZABILIDAD' : dim;
  }

  logout(): void {
    this.authService.logout();
  }

  // Si el usuario sube, se deja de seguir el texto; si vuelve al final, se retoma
  onChatScroll(): void {
    const el = this.scrollContainer.nativeElement;
    if (el.scrollTop < this.lastScrollTop) {
      this.followTyping = false;
    } else if (el.scrollHeight - el.scrollTop - el.clientHeight < 20) {
      this.followTyping = true;
    }
    this.lastScrollTop = el.scrollTop;
  }

  private scrollToBottom(): void {
    setTimeout(() => {
      if (this.scrollContainer) {
        const el = this.scrollContainer.nativeElement;
        el.scrollTop = el.scrollHeight;
      }
    }, 50);
  }

  private getErrorMessage(err: HttpErrorResponse, fallback: string): string {
    if (typeof err.error === 'string' && err.error) return err.error;
    return err.error?.message || fallback;
  }
}
