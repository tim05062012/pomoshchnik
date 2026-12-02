import { useMemo } from 'react'
import { Plus, Settings, Sparkles, Trash2 } from 'lucide-react'
import type { ConversationMeta } from '../../../shared/types'
import { groupLabel } from '../utils'
import { Logo } from './Logo'

interface Props {
  conversations: ConversationMeta[]
  currentId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onSettings: () => void
  mcpConnected: number
}

export function Sidebar({
  conversations,
  currentId,
  onSelect,
  onNew,
  onDelete,
  onSettings,
  mcpConnected
}: Props): React.JSX.Element {
  const groups = useMemo(() => {
    const map = new Map<string, ConversationMeta[]>()
    for (const conversation of conversations) {
      const label = groupLabel(conversation.updatedAt)
      const list = map.get(label) ?? []
      list.push(conversation)
      map.set(label, list)
    }
    return [...map.entries()]
  }, [conversations])

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <Logo size={38} />
        <div>
          <div className="brand-title">Помощник</div>
          <div className="brand-subtitle">чат, поиск и документы</div>
        </div>
      </div>

      <button type="button" className="new-chat" onClick={onNew}>
        <Plus size={18} />
        Новый чат
      </button>

      <div className="sidebar-list">
        {groups.length === 0 ? (
          <div className="sidebar-empty">
            <Sparkles size={18} />
            <span>Здесь появятся ваши беседы</span>
          </div>
        ) : (
          groups.map(([label, items]) => (
            <div className="sidebar-group" key={label}>
              <div className="sidebar-group-label">{label}</div>
              {items.map((conversation) => (
                <div
                  key={conversation.id}
                  className={`conversation-item ${conversation.id === currentId ? 'active' : ''}`}
                >
                  <button
                    type="button"
                    className="conversation-title"
                    onClick={() => onSelect(conversation.id)}
                    title={conversation.title}
                  >
                    {conversation.title}
                  </button>
                  <button
                    type="button"
                    className="conversation-delete"
                    title="Удалить беседу"
                    onClick={() => onDelete(conversation.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          ))
        )}
      </div>

      <div className="sidebar-footer">
        <div className="sidebar-status">
          <span className={`status-dot ${mcpConnected ? 'online' : ''}`} />
          {mcpConnected ? `MCP: ${mcpConnected} подключено` : 'MCP не подключён'}
        </div>
        <button type="button" className="settings-button" onClick={onSettings}>
          <Settings size={18} />
          Настройки
        </button>
      </div>
    </aside>
  )
}
