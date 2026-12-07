CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_user_project FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Una conversacion puede pertenecer a un proyecto; al eliminar el proyecto se eliminan sus conversaciones
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS project_id UUID;
ALTER TABLE conversations ADD CONSTRAINT fk_project_conv
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;

-- Tipo de mensaje del usuario: REQUIREMENT (se evaluo como requisito) o CHAT (saludo, pregunta, etc.)
ALTER TABLE messages ADD COLUMN IF NOT EXISTS kind VARCHAR(20) NOT NULL DEFAULT 'CHAT';

-- Mensajes existentes: es requisito el mensaje del usuario cuya respuesta siguiente fue una evaluacion
UPDATE messages SET kind = 'REQUIREMENT'
WHERE id IN (
    SELECT id FROM (
        SELECT id, sender,
               LEAD(content) OVER (PARTITION BY conversation_id ORDER BY created_at) AS next_content
        FROM messages
    ) ordered
    WHERE sender = 'USER' AND next_content LIKE '{"evaluation"%'
);

CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_project ON conversations(project_id);
