import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { getSettings } from '../settings'
import { dataDir } from '../paths'
import { requestToolConfirmation } from '../agent/confirm'
import type { ToolContext, ToolDefinition, ToolOutcome } from './types'

const MAX_OUTPUT = 200_000

const DANGEROUS: Array<{ pattern: RegExp; ru: string; en: string }> = [
  { pattern: /(^|\s)format(\s|$)/i, ru: 'форматирование диска', en: 'disk formatting' },
  { pattern: /diskpart/i, ru: 'работа с разделами диска', en: 'disk partitioning' },
  {
    pattern: /(^|\s)(shutdown|restart-computer|stop-computer)(\s|$)/i,
    ru: 'выключение или перезагрузка компьютера',
    en: 'shutting down or restarting the computer'
  },
  {
    pattern: /remove-item\s+.*-recurse/i,
    ru: 'рекурсивное удаление файлов',
    en: 'recursive file deletion'
  },
  {
    pattern: /(^|\s)(rm|del|erase|rd|rmdir)\s+.*(\/s|\/q|-rf|-r\s+-f|\/f)/i,
    ru: 'рекурсивное удаление файлов',
    en: 'recursive file deletion'
  },
  { pattern: /reg\s+delete/i, ru: 'изменение реестра', en: 'registry modification' },
  { pattern: /bcdedit/i, ru: 'изменение загрузчика', en: 'boot configuration change' },
  {
    pattern: /vssadmin\s+delete/i,
    ru: 'удаление теневых копий',
    en: 'deleting shadow copies'
  },
  { pattern: /cipher\s+\/w/i, ru: 'очистка диска', en: 'disk wiping' },
  {
    pattern: /takeown\s+\/f|icacls\s+.*\/reset/i,
    ru: 'смена прав доступа',
    en: 'permission changes'
  },
  {
    pattern: /net\s+user\s+.*\/delete|sc\s+delete|taskkill\s+.*\/f/i,
    ru: 'удаление пользователя, службы или процесса',
    en: 'deleting a user, service or process'
  },
  {
    pattern: /(curl|wget|iwr|invoke-webrequest).*(\|\s*(iex|bash|sh|powershell))/i,
    ru: 'загрузка и выполнение кода из сети',
    en: 'downloading and running remote code'
  },
  {
    pattern: /(^|\s)(dd|mkfs)(\s|$)|>\s*(\/dev\/sd|\\\\\.\\physicaldrive)/i,
    ru: 'низкоуровневая запись на диск',
    en: 'raw disk write'
  },
  {
    pattern: /chmod\s+-r\s+777\s+\/|sudo\s+rm|:\(\)\s*\{/i,
    ru: 'опасная системная команда',
    en: 'dangerous system command'
  }
]

function dangerousReason(command: string, locale: 'ru' | 'en'): string | undefined {
  const match = DANGEROUS.find((item) => item.pattern.test(command))
  if (!match) return undefined
  return locale === 'en'
    ? `Potentially dangerous command: ${match.en}`
    : `Потенциально опасная команда: ${match.ru}`
}

function truncate(value: string): string {
  if (value.length <= MAX_OUTPUT) return value
  return `${value.slice(0, MAX_OUTPUT)}\n… вывод обрезан`
}

function logCommand(entry: string): void {
  try {
    const dir = path.join(dataDir(), 'logs')
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, 'commands.log'), `${new Date().toISOString()} ${entry}\n`, 'utf8')
  } catch {
    // logging must never break the command
  }
}

async function runCommand(
  command: string,
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const isWindows = process.platform === 'win32'
    const file = isWindows ? 'powershell.exe' : 'bash'
    const args = isWindows
      ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command]
      : ['-lc', command]
    const child = spawn(file, args, {
      cwd,
      windowsHide: true,
      env: { ...process.env, GIT_PAGER: 'cat', PAGER: 'cat' }
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill()
      } catch {
        // ignore
      }
    }, timeoutMs)
    const abort = (): void => {
      try {
        child.kill()
      } catch {
        // ignore
      }
    }
    signal?.addEventListener('abort', abort, { once: true })
    child.stdout.on('data', (data) => {
      stdout = truncate(stdout + String(data))
    })
    child.stderr.on('data', (data) => {
      stderr = truncate(stderr + String(data))
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      resolve({ code: null, stdout, stderr: stderr + String(error.message), timedOut })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      resolve({ code, stdout, stderr, timedOut })
    })
  })
}

export const terminalTools: ToolDefinition[] = [
  {
    name: 'run_command',
    description:
      'Run a shell command on this computer (PowerShell on Windows, bash otherwise). Use it for git, npm, python, ffmpeg and other CLI tools. Dangerous commands require user confirmation.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Command line to execute' },
        cwd: {
          type: 'string',
          description: 'Working directory. Relative paths are resolved from the workspace.'
        },
        timeoutSeconds: {
          type: 'number',
          description: 'Timeout in seconds, 5-300'
        }
      },
      required: ['command']
    },
    label: (args, locale) => {
      const command = String(args.command ?? '').slice(0, 120)
      return locale === 'en' ? `Run: ${command}` : `Выполнить: ${command}`
    },
    async run(args, ctx: ToolContext): Promise<ToolOutcome> {
      const settings = getSettings()
      if (!settings.terminal.enabled) {
        return {
          ok: false,
          summary:
            ctx.locale === 'en'
              ? 'Terminal access is disabled in Settings → Behavior.'
              : 'Доступ к терминалу выключен в «Настройки → Поведение».'
        }
      }
      const command = String(args.command ?? '').trim()
      if (!command) return { ok: false, summary: 'Команда пустая' }
      const workspace = ctx.workspace || process.cwd()
      const rawCwd = typeof args.cwd === 'string' ? args.cwd.trim() : ''
      const cwd = rawCwd
        ? path.isAbsolute(rawCwd)
          ? rawCwd
          : path.resolve(workspace, rawCwd)
        : workspace
      if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) {
        return { ok: false, summary: `Папка не найдена: ${cwd}` }
      }
      const timeoutSeconds = Math.max(
        5,
        Math.min(
          300,
          Number(args.timeoutSeconds ?? settings.terminal.timeoutSeconds) ||
            settings.terminal.timeoutSeconds
        )
      )
      const reason = dangerousReason(command, ctx.locale)
      const needsConfirm =
        settings.terminal.confirmMode === 'all' ||
        (settings.terminal.confirmMode === 'dangerous' && Boolean(reason))
      if (needsConfirm) {
        const allowed = await requestToolConfirmation({
          id: randomUUID(),
          command,
          cwd,
          reason,
          mode: settings.terminal.confirmMode
        })
        if (!allowed) {
          logCommand(`DENIED cwd=${cwd} cmd=${command}`)
          return {
            ok: false,
            summary:
              ctx.locale === 'en'
                ? 'The user rejected this command.'
                : 'Пользователь отклонил выполнение команды.'
          }
        }
      }
      logCommand(`START cwd=${cwd} cmd=${command}`)
      const result = await runCommand(command, cwd, timeoutSeconds * 1000, ctx.signal)
      logCommand(
        `END code=${result.code} timeout=${result.timedOut} cwd=${cwd} cmd=${command}`
      )
      if (result.timedOut) {
        return {
          ok: false,
          summary: `Команда превысила таймаут ${timeoutSeconds} с`,
          details: result.stdout + (result.stderr ? `\n${result.stderr}` : '')
        }
      }
      const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim()
      const ok = result.code === 0
      return {
        ok,
        summary:
          `Код выхода: ${result.code ?? '—'}` +
          (output ? `\n${output}` : '\n(без вывода)'),
        details: output
      }
    }
  }
]
