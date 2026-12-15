import type { GeneratedFile, ToolCallView } from '../../shared/types'

export interface ToolContext {
  workspace: string
  conversationId: string
  /** Unique id of the current assistant run (one user request). */
  runId?: string
  attachmentsDir: string
  signal?: AbortSignal
  locale: 'ru' | 'en'
}

export interface ToolOutcome {
  ok: boolean
  summary: string
  details?: string
  files?: GeneratedFile[]
}

export interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
  label: (args: Record<string, unknown>, locale: 'ru' | 'en') => string
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolOutcome>
}

export function makeCallView(
  id: string,
  name: string,
  label: string,
  args: unknown
): ToolCallView {
  return {
    id,
    name,
    label,
    args,
    status: 'running',
    startedAt: Date.now()
  }
}
