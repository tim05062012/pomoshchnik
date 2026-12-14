import { useMemo, useState } from 'react'
import {
  Archive,
  Folder,
  FolderOpen,
  LayoutTemplate,
  Mic,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2
} from 'lucide-react'
import type { ConversationMeta } from '../../../shared/types'
import { groupLabel } from '../utils'
import { useI18n } from '../i18n'
import { Logo } from './Logo'

interface Props {
  conversations: ConversationMeta[]
  currentId: string | null
  query: string
  onQueryChange: (value: string) => void
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onPin: (id: string, pinned: boolean) => void
  onMeta: (conversation: ConversationMeta) => void
  onSettings: () => void
  onTemplates: () => void
  onFiles: () => void
  onMeeting: () => void
  mcpConnected: number
}

export function Sidebar({
  conversations,
  currentId,
  query,
  onQueryChange,
  onSelect,
  onNew,
  onDelete,
  onPin,
  onMeta,
  onSettings,
  onTemplates,
  onFiles,
  onMeeting,
  mcpConnected
}: Props): React.JSX.Element {
  const { t, locale } = useI18n()
  const [view, setView] = useState<'all' | 'archive'>('all')
  const [folder, setFolder] = useState('')
  const [tag, setTag] = useState('')

  const folders = useMemo(
    () => [...new Set(conversations.map((item) => item.folder).filter(Boolean))] as string[],
    [conversations]
  )
  const tags = useMemo(
    () => [...new Set(conversations.flatMap((item) => item.tags ?? []))],
    [conversations]
  )

  const filtered = useMemo(
    () =>
      conversations.filter((conversation) => {
        if (view === 'archive' ? !conversation.archived : conversation.archived) return false
        if (folder && conversation.folder !== folder) return false
        if (tag && !(conversation.tags ?? []).includes(tag)) return false
        return true
      }),
    [conversations, folder, tag, view]
  )

  const groups = useMemo(() => {
    const map = new Map<string, ConversationMeta[]>()
    for (const conversation of filtered) {
      const label = groupLabel(conversation.updatedAt, locale)
      const list = map.get(label) ?? []
      list.push(conversation)
      map.set(label, list)
    }
    return [...map.entries()]
  }, [filtered, locale])

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <Logo size={38} />
        <div>
          <div className="brand-title">{t('Помощник')}</div>
          <div className="brand-subtitle">{t('чат, поиск и документы')}</div>
        </div>
      </div>

      <button type="button" className="new-chat" onClick={onNew}>
        <Plus size={18} />
        {t('Новый чат')}
      </button>

      <div className="sidebar-quick">
        <button type="button" onClick={onTemplates}>
          <LayoutTemplate size={16} />
          {t('Шаблоны')}
        </button>
        <button type="button" onClick={onFiles}>
          <FolderOpen size={16} />
          {t('Файлы')}
        </button>
        <button type="button" onClick={onMeeting}>
          <Mic size={16} />
          {t('Встреча')}
        </button>
      </div>

      <label className="sidebar-search">
        <Search size={15} />
        <input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t('Поиск по чатам')}
        />
      </label>

      <div className="sidebar-filters">
        <button
          type="button"
          className={view === 'all' ? 'active' : ''}
          onClick={() => setView('all')}
        >
          {t('Чаты')}
        </button>
        <button
          type="button"
          className={view === 'archive' ? 'active' : ''}
          onClick={() => setView('archive')}
        >
          <Archive size={13} /> {t('Архив')}
        </button>
        {folders.length ? (
          <label className="sidebar-filter-select">
            <Folder size={13} />
            <select value={folder} onChange={(event) => setFolder(event.target.value)}>
              <option value="">{t('Все папки')}</option>
              {folders.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {tags.length ? (
          <label className="sidebar-filter-select">
            <Tag size={13} />
            <select value={tag} onChange={(event) => setTag(event.target.value)}>
              <option value="">{t('Все теги')}</option>
              {tags.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="sidebar-list">
        {groups.length === 0 ? (
          <div className="sidebar-empty">
            <Sparkles size={18} />
            <span>{query ? t('Ничего не найдено') : t('Здесь появятся ваши беседы')}</span>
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
                    title={t('Папка и теги')}
                    onClick={() => onMeta(conversation)}
                  >
                    <SlidersHorizontal size={14} />
                  </button>
                  <button
                    type="button"
                    className="conversation-delete"
                    title={conversation.pinned ? t('Открепить') : t('Закрепить')}
                    onClick={() => onPin(conversation.id, !conversation.pinned)}
                  >
                    {conversation.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                  </button>
                  <button
                    type="button"
                    className="conversation-delete"
                    title={t('Удалить беседу')}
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
          {mcpConnected
            ? t('MCP: {count} подключено', { count: mcpConnected })
            : t('MCP не подключён')}
        </div>
        <button type="button" className="settings-button" onClick={onSettings}>
          <Settings size={18} />
          {t('Настройки')}
        </button>
      </div>
    </aside>
  )
}
