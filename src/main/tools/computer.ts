import { randomUUID } from 'node:crypto'
import { requestToolConfirmation } from '../agent/confirm'
import { runUiAutomation, type UiRunnerResult } from '../computer/runner'
import { getSettings } from '../settings'
import type { ToolContext, ToolDefinition, ToolOutcome } from './types'

interface UiNode {
  id: string
  depth: number
  name?: string
  type?: string
  automationId?: string
  className?: string
  value?: string
  enabled?: boolean
  focusable?: boolean
  patterns?: string[]
}

interface UiWindowInfo {
  handle: number
  title: string
  processId: number
  processName: string
  controlType: string
}

interface UiSnapshotResult extends UiRunnerResult {
  activeWindow?: UiWindowInfo
  windows?: UiWindowInfo[]
  nodes?: UiNode[]
  truncated?: boolean
}

interface UiActionResult extends UiRunnerResult {
  action?: string
  detail?: string
  name?: string
  value?: string
  text?: string
  windowTitle?: string
}

interface SnapshotRecord {
  createdAt: number
  windowTitle: string
  windowHandle: number
  nodes: Map<string, UiNode>
}

const snapshots = new Map<string, SnapshotRecord>()
const approvedRuns = new Set<string>()
let snapshotCounter = 0
const MAX_SNAPSHOTS = 24

const ELEMENT_ACTIONS = new Set([
  'click',
  'double_click',
  'invoke',
  'set_value',
  'type',
  'focus',
  'select',
  'toggle',
  'expand',
  'collapse',
  'scroll',
  'read'
])

const ACTIONS = [
  ...ELEMENT_ACTIONS,
  'key',
  'activate_window',
  'close_window',
  'launch'
]

function clip(value: unknown, max = 140): string {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= max) return text
  return `${text.slice(0, max)}…`
}

function quote(value: unknown, max = 140): string {
  return JSON.stringify(clip(value, max))
}

function describeNode(node: UiNode | undefined): string {
  if (!node) return 'element'
  const name = node.name ? quote(node.name, 100) : ''
  return `${node.type || 'element'}${name ? ` ${name}` : ''}`.trim()
}

function storeSnapshot(
  result: UiSnapshotResult,
  snapshotId: string
): { id: string; record: SnapshotRecord } {
  const nodes = new Map<string, UiNode>()
  for (const node of result.nodes ?? []) {
    if (!node?.id) continue
    nodes.set(node.id, node)
  }
  const record: SnapshotRecord = {
    createdAt: Date.now(),
    windowTitle: result.activeWindow?.title ?? '',
    windowHandle: Number(result.activeWindow?.handle) || 0,
    nodes
  }
  snapshots.set(snapshotId, record)
  while (snapshots.size > MAX_SNAPSHOTS) {
    const oldest = snapshots.keys().next().value
    if (!oldest) break
    snapshots.delete(oldest)
  }
  return { id: snapshotId, record }
}

function resolveNode(
  id: string
): { snapshotId: string; node: UiNode; record: SnapshotRecord } | null {
  const value = id.trim()
  if (!value) return null
  const direct = /^(s\d+):(e\d+)$/.exec(value)
  if (direct) {
    const record = snapshots.get(direct[1])
    const node = record?.nodes.get(direct[2])
    return node && record ? { snapshotId: direct[1], node, record } : null
  }
  for (const [snapshotId, record] of [...snapshots.entries()].reverse()) {
    const node = record.nodes.get(value)
    if (node) return { snapshotId, node, record }
  }
  return null
}

function formatSnapshot(snapshotId: string, result: UiSnapshotResult): string {
  const active = result.activeWindow
  const lines: string[] = []
  if (active) {
    lines.push(
      `UI snapshot ${snapshotId}: ${quote(active.title, 160)} [${active.processName || 'unknown'}]`
    )
  } else {
    lines.push(`UI snapshot ${snapshotId}`)
  }
  const others = (result.windows ?? []).filter(
    (window) => window.title && window.handle !== active?.handle
  )
  if (others.length) {
    lines.push(
      `Other windows: ${others
        .slice(0, 10)
        .map((window) => `${quote(window.title, 70)} [${window.processName || '?'}]`)
        .join('; ')}`
    )
  }
  const nodes = result.nodes ?? []
  if (!nodes.length) {
    lines.push('The window exposes no UI Automation elements.')
  } else {
    lines.push('Tree (id, control type, name, value, supported patterns):')
    for (const node of nodes) {
      const indent = '  '.repeat(Math.min(node.depth, 10))
      const parts = [`${indent}${snapshotId}:${node.id}`, node.type || 'Element']
      if (node.name) parts.push(quote(node.name, 110))
      if (node.automationId) parts.push(`id=${clip(node.automationId, 60)}`)
      if (node.value) parts.push(`value=${quote(node.value, 120)}`)
      if (node.patterns?.length) parts.push(`[${node.patterns.join(',')}]`)
      if (node.enabled === false) parts.push('(disabled)')
      lines.push(parts.join(' '))
    }
  }
  if (result.truncated) {
    lines.push('Tree truncated. Increase maxElements/depth or target a child window.')
  }
  const example =
    nodes.find(
      (node) =>
        node.type !== 'Window' &&
        (node.patterns?.some((pattern) =>
          ['Value', 'Invoke', 'SelectionItem', 'Toggle', 'ExpandCollapse'].includes(pattern)
        ) ??
          false)
    ) ?? nodes.find((node) => node.type !== 'Window') ?? nodes[0]
  const examplePatterns = example?.patterns ?? []
  const exampleAction = examplePatterns.includes('Value')
    ? 'set_value'
    : examplePatterns.includes('Invoke') || examplePatterns.includes('SelectionItem')
      ? 'click'
      : 'read'
  lines.push(
    `Use these ids with computer_action, for example {"action":"${exampleAction}","id":"${snapshotId}:${
      example?.id ?? 'e1'
    }"${exampleAction === 'set_value' ? ',"value":"..."' : ''}}.`
  )
  return lines.join('\n')
}

function actionDescription(
  action: string,
  node: UiNode | undefined,
  windowTitle: string,
  args: Record<string, unknown>,
  locale: 'ru' | 'en'
): string {
  const target = describeNode(node)
  const windowLabel = windowTitle || clip(args.window ?? '', 100)
  switch (action) {
    case 'click':
    case 'invoke':
      return locale === 'en' ? `Click ${target}` : `Нажать ${target}`
    case 'double_click':
      return locale === 'en' ? `Double-click ${target}` : `Двойной клик: ${target}`
    case 'set_value':
      return locale === 'en' ? `Fill ${target}` : `Заполнить ${target}`
    case 'type':
      return locale === 'en' ? `Type into ${target}` : `Ввести текст в ${target}`
    case 'focus':
      return locale === 'en' ? `Focus ${target}` : `Фокус на ${target}`
    case 'select':
      return locale === 'en' ? `Select ${target}` : `Выбрать ${target}`
    case 'toggle':
      return locale === 'en' ? `Toggle ${target}` : `Переключить ${target}`
    case 'expand':
    case 'collapse':
      return locale === 'en'
        ? `${action === 'expand' ? 'Expand' : 'Collapse'} ${target}`
        : `${action === 'expand' ? 'Развернуть' : 'Свернуть'} ${target}`
    case 'scroll':
      return locale === 'en' ? `Scroll ${target}` : `Прокрутить ${target}`
    case 'read':
      return locale === 'en' ? `Read ${target}` : `Прочитать ${target}`
    case 'key':
      return locale === 'en'
        ? `Send keys ${clip(args.key, 40)}`
        : `Отправить клавиши ${clip(args.key, 40)}`
    case 'launch':
      return locale === 'en'
        ? `Launch ${clip(args.value, 100)}`
        : `Запустить ${clip(args.value, 100)}`
    case 'activate_window':
      return locale === 'en'
        ? `Activate window ${windowLabel || 'active'}`
        : `Активировать окно ${windowLabel || 'активное'}`
    case 'close_window':
      return locale === 'en'
        ? `Close window ${windowLabel || 'active'}`
        : `Закрыть окно ${windowLabel || 'активное'}`
    default:
      return action
  }
}

function confirmationReason(action: string, locale: 'ru' | 'en'): string {
  if (locale === 'en') {
    switch (action) {
      case 'browser':
        return 'The assistant will open and control a browser window on this computer.'
      case 'launch':
        return 'The assistant will launch an application or URL on this computer.'
      case 'type':
      case 'set_value':
        return 'The assistant will type text into an application on this computer.'
      case 'key':
        return 'The assistant will send keystrokes to the active window.'
      case 'close_window':
        return 'The assistant will close a window on this computer.'
      default:
        return 'The assistant will control the mouse, keyboard and windows on this computer.'
    }
  }
  switch (action) {
    case 'browser':
      return 'Ассистент откроет браузер и будет управлять страницами на этом компьютере.'
    case 'launch':
      return 'Ассистент запустит приложение или откроет ссылку на этом компьютере.'
    case 'type':
    case 'set_value':
      return 'Ассистент введёт текст в приложение на этом компьютере.'
    case 'key':
      return 'Ассистент отправит нажатия клавиш в активное окно.'
    case 'close_window':
      return 'Ассистент закроет окно на этом компьютере.'
    default:
      return 'Ассистент будет управлять мышью, клавиатурой и окнами на этом компьютере.'
  }
}

export async function approveComputerUse(
  ctx: ToolContext,
  action: string,
  command: string,
  target: string
): Promise<boolean> {
  const mode = getSettings().computer.confirmMode
  if (mode === 'yolo') return true
  const runKey = `${ctx.conversationId}:${ctx.runId ?? 'run'}`
  if (mode === 'run' && approvedRuns.has(runKey)) return true
  if (approvedRuns.size > 1000) approvedRuns.clear()
  const allowed = await requestToolConfirmation({
    id: randomUUID(),
    command,
    cwd: target,
    reason: confirmationReason(action, ctx.locale),
    mode: mode === 'run' ? 'all' : mode,
    kind: 'computer'
  })
  if (allowed && mode === 'run') approvedRuns.add(runKey)
  return allowed
}

export function disabledMessage(locale: 'ru' | 'en'): string {
  return locale === 'en'
    ? 'Computer control is disabled in Settings → Behavior.'
    : 'Управление компьютером выключено в «Настройки → Поведение».'
}

export const computerTools: ToolDefinition[] = [
  {
    name: 'computer_snapshot',
    description:
      'Read the Windows UI Automation tree of the active or named window. Returns compact element ids, control types, names, values and supported patterns. This is a fast structured alternative to screenshots and works with text-only models. Call it before computer_action and whenever the UI changes. Parameters: window (optional title or process substring, empty = active window), depth (1-15, default 6), maxElements (20-500, default 160).',
    parameters: {
      type: 'object',
      properties: {
        window: {
          type: 'string',
          description:
            'Window title or process name substring (for example Notepad or chrome). Empty means the active window.'
        },
        depth: {
          type: 'number',
          description: 'Maximum tree depth, 1-15 (default 6).'
        },
        maxElements: {
          type: 'number',
          description: 'Maximum number of elements, 20-500 (default 160).'
        }
      }
    },
    label: (args, locale) => {
      const window = clip(args.window ?? '', 70)
      if (locale === 'en') return `Inspect PC UI${window ? `: ${window}` : ''}`
      return `Посмотреть интерфейс ПК${window ? `: ${window}` : ''}`
    },
    async run(args, ctx): Promise<ToolOutcome> {
      const settings = getSettings()
      if (!settings.computer.enabled) {
        return { ok: false, summary: disabledMessage(ctx.locale) }
      }
      const window = typeof args.window === 'string' ? args.window.trim() : ''
      const target = window || (ctx.locale === 'en' ? 'Active window' : 'Активное окно')
      const allowed = await approveComputerUse(
        ctx,
        'read',
        ctx.locale === 'en' ? `Inspect UI: ${target}` : `Посмотреть интерфейс: ${target}`,
        target
      )
      if (!allowed) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? 'The user denied computer control.'
              : 'Пользователь запретил управление компьютером.'
        }
      }
      const snapshotId = `s${++snapshotCounter}`
      const result = (await runUiAutomation(
        {
          command: 'snapshot',
          snapshotId,
          window,
          depth: typeof args.depth === 'number' ? args.depth : undefined,
          maxElements: typeof args.maxElements === 'number' ? args.maxElements : undefined
        },
        25_000
      )) as UiSnapshotResult
      if (!result.ok) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? `Could not inspect the UI: ${result.error ?? 'unknown error'}`
              : `Не удалось прочитать интерфейс: ${result.error ?? 'неизвестная ошибка'}`
        }
      }
      const stored = storeSnapshot(result, snapshotId)
      return {
        ok: true,
        summary: formatSnapshot(stored.id, result)
      }
    }
  },
  {
    name: 'computer_action',
    description:
      'Control the PC through Windows UI Automation. Use ids from computer_snapshot (for example s1:e12). Actions: click, double_click, invoke, set_value, type, focus, select, toggle, expand, collapse, scroll, read, key, activate_window, close_window, launch. Key combos use ctrl+s / alt+f4 / enter style. Prefer UI Automation over blind clicks; use launch for apps and URLs. If an id is stale, take a fresh computer_snapshot. Do not use this instead of run_command for shell work.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ACTIONS,
          description: 'Action to perform.'
        },
        id: {
          type: 'string',
          description: 'Element id from computer_snapshot, for example s1:e12.'
        },
        value: {
          type: 'string',
          description: 'Text for set_value/type, or the application/URL for launch.'
        },
        key: {
          type: 'string',
          description: 'Key combination for key, for example ctrl+s, alt+f4, ctrl+shift+t, enter.'
        },
        window: {
          type: 'string',
          description: 'Window title/process substring for activate_window or close_window.'
        },
        args: {
          type: 'string',
          description: 'Optional command-line arguments for launch.'
        },
        amount: {
          type: 'number',
          description: 'Scroll amount; negative scrolls up, positive scrolls down.'
        }
      },
      required: ['action']
    },
    label: (args, locale) => {
      const action = String(args.action ?? 'action').toLowerCase()
      if (locale === 'en') return `PC: ${action}`
      const map: Record<string, string> = {
        click: 'нажать',
        double_click: 'двойной клик',
        invoke: 'нажать',
        set_value: 'заполнить',
        type: 'ввести текст',
        focus: 'фокус',
        select: 'выбрать',
        toggle: 'переключить',
        expand: 'развернуть',
        collapse: 'свернуть',
        scroll: 'прокрутить',
        read: 'прочитать',
        key: 'клавиши',
        activate_window: 'активировать окно',
        close_window: 'закрыть окно',
        launch: 'запустить'
      }
      return `ПК: ${map[action] ?? action}`
    },
    async run(args, ctx): Promise<ToolOutcome> {
      const settings = getSettings()
      if (!settings.computer.enabled) {
        return { ok: false, summary: disabledMessage(ctx.locale) }
      }
      const action = String(args.action ?? '').trim().toLowerCase()
      if (!ACTIONS.includes(action)) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? `Unknown computer action: ${action || '(empty)'}`
              : `Неизвестное действие: ${action || '(пусто)'}`
        }
      }
      const id = typeof args.id === 'string' ? args.id.trim() : ''
      const resolved = id ? resolveNode(id) : null
      if (ELEMENT_ACTIONS.has(action) && !resolved) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? 'Element id not found or the snapshot expired. Take a fresh computer_snapshot first.'
              : 'ID элемента не найден или снимок устарел. Сначала сделайте новый computer_snapshot.'
        }
      }
      if (action === 'key' && !String(args.key ?? '').trim()) {
        return {
          ok: false,
          summary: ctx.locale === 'en' ? 'No key combination was provided.' : 'Не указаны клавиши.'
        }
      }
      if (action === 'launch' && !String(args.value ?? '').trim()) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? 'No application or URL was provided for launch.'
              : 'Не указано приложение или ссылка для запуска.'
        }
      }
      if (action === 'activate_window' || action === 'close_window') {
        const window = String(args.window ?? '').trim()
        if (!window && !resolved?.record.windowTitle) {
          return {
            ok: false,
            summary: ctx.locale === 'en' ? 'No window was specified.' : 'Не указано окно.'
          }
        }
      }

      const node = resolved?.node
      const targetWindow =
        String(args.window ?? '').trim() ||
        resolved?.record.windowTitle ||
        (ctx.locale === 'en' ? 'Active window' : 'Активное окно')
      const command = actionDescription(
        action,
        node,
        resolved?.record.windowTitle ?? '',
        args,
        ctx.locale
      )
      const allowed = await approveComputerUse(ctx, action, command, targetWindow)
      if (!allowed) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? 'The user denied this computer action.'
              : 'Пользователь запретил это действие на компьютере.'
        }
      }

      const payload: Record<string, unknown> = { command: 'action', action }
      if (resolved) {
        payload.id = `${resolved.snapshotId}:${resolved.node.id}`
        payload.windowHandle = resolved.record.windowHandle
      }
      if (action === 'key') payload.key = String(args.key ?? '')
      if (action === 'launch') {
        payload.value = String(args.value ?? '')
        if (typeof args.args === 'string') payload.args = args.args
      }
      if (action === 'set_value' || action === 'type') {
        payload.value = String(args.value ?? '')
      }
      if (action === 'scroll' && typeof args.amount === 'number') {
        payload.amount = Math.max(-10, Math.min(10, Math.round(args.amount)))
      }
      if (typeof args.window === 'string' && args.window.trim()) {
        payload.window = args.window.trim()
      }
      if (
        (action === 'activate_window' || action === 'close_window') &&
        !payload.window &&
        resolved?.record.windowTitle
      ) {
        payload.window = resolved.record.windowTitle
      }

      const result = (await runUiAutomation(payload, 45_000)) as UiActionResult
      if (!result.ok) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? `Computer action failed: ${result.error ?? 'unknown error'}`
              : `Не удалось выполнить действие: ${result.error ?? 'неизвестная ошибка'}`
        }
      }

      if (action === 'read') {
        const name = result.name ? ` ${quote(result.name, 120)}` : ''
        const text = result.text?.trim() || result.value?.trim()
        return {
          ok: true,
          summary: text
            ? `Read${name}:\n${text}`
            : ctx.locale === 'en'
              ? `Read${name}: this element exposes no text or value.`
              : `Прочитано${name}: элемент не отдаёт текст или значение.`
        }
      }

      const detail = result.detail ? ` (${result.detail})` : ''
      const value = result.value ? `\nValue: ${clip(result.value, 500)}` : ''
      return {
        ok: true,
        summary:
          ctx.locale === 'en'
            ? `${command} — done${detail}.${value}\nTake a fresh computer_snapshot if the UI changed.`
            : `${command} — готово${detail}.${value}\nЕсли интерфейс изменился, сделайте новый computer_snapshot.`
      }
    }
  }
]
