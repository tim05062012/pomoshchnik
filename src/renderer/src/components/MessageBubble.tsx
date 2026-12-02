import type { ChatMessage } from '../../../shared/types'
import { formatDate } from '../utils'
import { AttachmentChip } from './Attachments'
import { Logo } from './Logo'
import { Markdown } from './Markdown'
import { ToolActivity } from './ToolActivity'

interface Props {
  message: ChatMessage
  streaming?: boolean
  status?: string
  onNotify?: (text: string, kind?: 'success' | 'error' | 'info') => void
}

export function MessageBubble({ message, streaming, status, onNotify }: Props): React.JSX.Element {
  if (message.role === 'user') {
    return (
      <div className="message user">
        <div className="user-bubble">
          {message.attachments?.length ? (
            <div className="user-attachments">
              {message.attachments.map((attachment) => (
                <AttachmentChip key={attachment.id} attachment={attachment} />
              ))}
            </div>
          ) : null}
          {message.content ? <div className="user-text">{message.content}</div> : null}
        </div>
        <div className="message-time user-time">{formatDate(message.createdAt)}</div>
      </div>
    )
  }

  const hasTools = Boolean(message.toolCalls?.length)
  const hasContent = Boolean(message.content.trim())
  const showTyping = streaming && !hasContent && !hasTools
  const showStatus = streaming && !hasContent

  return (
    <div className="message assistant">
      <div className="assistant-avatar">
        <Logo size={30} />
      </div>
      <div className="assistant-main">
        <div className="message-head">
          <span className="assistant-name">Помощник</span>
          <span className="message-time">{formatDate(message.createdAt)}</span>
        </div>

        {message.error ? <div className="message-error">{message.error}</div> : null}

        {message.toolCalls?.length ? (
          <div className="tool-list">
            {message.toolCalls.map((call) => (
              <ToolActivity key={call.id} call={call} onNotify={onNotify} />
            ))}
          </div>
        ) : null}

        {hasContent ? (
          <div className="assistant-content">
            <Markdown content={message.content} />
            {streaming ? <span className="stream-caret" /> : null}
          </div>
        ) : null}

        {showTyping ? (
          <div className="typing-wrap">
            <div className="typing">
              <span />
              <span />
              <span />
            </div>
          </div>
        ) : null}

        {showStatus && status ? <div className="stream-status">{status}</div> : null}

        {message.aborted ? <div className="message-note">Остановлено</div> : null}

        {!streaming && !hasContent && !hasTools && !message.error ? (
          <div className="message-note">Пустой ответ</div>
        ) : null}
      </div>
    </div>
  )
}
