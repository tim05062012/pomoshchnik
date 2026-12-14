import { blockConversation } from '../store'
import type { ToolContext, ToolDefinition, ToolOutcome } from './types'

const PERMANENT = Number.MAX_SAFE_INTEGER

export const moderationTools: ToolDefinition[] = [
  {
    name: 'block_chat',
    description:
      'Permanently block the current chat. Use ONLY as the last step of the insult-guard skill: first reply with a calm warning that insults are not allowed and that continuing will block the chat forever. Call this tool only if the user insults or abuses you again AFTER that warning. Never call it for criticism, disagreement, frustration with a task, or on the first offense. The block is irreversible and cannot be undone.',
    parameters: {
      type: 'object',
      properties: {
        reason: {
          type: 'string',
          description: 'Short reason for the block, e.g. "repeated insults after warning"'
        }
      },
      additionalProperties: false
    },
    label: (_args, locale) =>
      locale === 'en' ? 'Blocking this chat permanently' : 'Блокирую чат навсегда',
    async run(_args, ctx: ToolContext): Promise<ToolOutcome> {
      const meta = blockConversation(ctx.conversationId, PERMANENT)
      if (!meta) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en' ? 'Chat not found.' : 'Беседа не найдена.'
        }
      }
      return {
        ok: true,
        summary:
          ctx.locale === 'en'
            ? 'Chat blocked permanently.'
            : 'Чат заблокирован навсегда.'
      }
    }
  }
]
