/**
 * Permanent chat block message. The decision to block is made by the model
 * through the `block_chat` tool, guided by the insult-guard skill in the
 * system prompt. There is no local keyword algorithm.
 */

/**
 * The block is permanent by design. The user can only take the blocking tool
 * away from the assistant (turn the guard off) — an already blocked chat stays
 * blocked forever.
 */
export function insultBlockMessage(locale: 'ru' | 'en'): string {
  return locale === 'en'
    ? 'Chat blocked forever: insults are not allowed. The guard can be turned off in Settings → Behavior, but this chat cannot be restored.'
    : 'Чат заблокирован навсегда: оскорбления запрещены. Защиту можно отключить в «Настройки → Поведение», но этот чат восстановить нельзя.'
}
