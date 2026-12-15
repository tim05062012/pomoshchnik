import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import scriptSource from './uia.ps1?raw'

let scriptPath: string | null = null
let helper: ChildProcessWithoutNullStreams | null = null
let stdoutBuffer = ''
let stderrBuffer = ''
let requestCounter = 0
let idleTimer: NodeJS.Timeout | null = null
let queue: Promise<unknown> = Promise.resolve()

interface PendingRequest {
  resolve: (value: UiRunnerResult) => void
  timer: NodeJS.Timeout
}

const pending = new Map<number, PendingRequest>()

export interface UiRunnerResult {
  ok: boolean
  error?: string
  [key: string]: unknown
}

function ensureScript(): string {
  if (scriptPath) return scriptPath
  const dir = path.join(os.tmpdir(), 'pomoshchnik-computer')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'uia.ps1')
  // Windows PowerShell 5.1 reads BOM-less scripts using the ANSI code page.
  const content = `\uFEFF${scriptSource}`
  try {
    if (fs.readFileSync(file, 'utf8') !== content) fs.writeFileSync(file, content, 'utf8')
  } catch {
    fs.writeFileSync(file, content, 'utf8')
  }
  scriptPath = file
  return file
}

function killHelper(reason: string): void {
  const child = helper
  helper = null
  stdoutBuffer = ''
  if (idleTimer) {
    clearTimeout(idleTimer)
    idleTimer = null
  }
  if (child) {
    try {
      child.kill()
    } catch {
      // ignore
    }
  }
  for (const [id, entry] of pending) {
    clearTimeout(entry.timer)
    pending.delete(id)
    entry.resolve({ ok: false, error: reason })
  }
}

function scheduleIdleShutdown(): void {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    if (pending.size === 0 && helper) {
      const child = helper
      helper = null
      try {
        child.kill()
      } catch {
        // ignore
      }
    }
  }, 10 * 60 * 1000)
  idleTimer.unref?.()
}

function handleLine(line: string): void {
  const text = line.replace(/^\uFEFF/, '').trim()
  if (!text) return
  let parsed: UiRunnerResult & { requestId?: number }
  try {
    parsed = JSON.parse(text) as UiRunnerResult & { requestId?: number }
  } catch {
    return
  }
  const requestId = typeof parsed.requestId === 'number' ? parsed.requestId : null
  if (requestId === null) return
  const entry = pending.get(requestId)
  if (!entry) return
  pending.delete(requestId)
  clearTimeout(entry.timer)
  entry.resolve(parsed)
  scheduleIdleShutdown()
}

function ensureHelper(): ChildProcessWithoutNullStreams {
  if (helper && helper.exitCode === null) return helper
  stdoutBuffer = ''
  stderrBuffer = ''
  const child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      ensureScript()
    ],
    {
      windowsHide: true,
      env: { ...process.env },
      stdio: ['pipe', 'pipe', 'pipe']
    }
  ) as ChildProcessWithoutNullStreams
  helper = child

  child.stdout.on('data', (data: Buffer) => {
    stdoutBuffer += data.toString('utf8')
    let newline = stdoutBuffer.indexOf('\n')
    while (newline >= 0) {
      const line = stdoutBuffer.slice(0, newline).replace(/\r$/, '')
      stdoutBuffer = stdoutBuffer.slice(newline + 1)
      handleLine(line)
      newline = stdoutBuffer.indexOf('\n')
    }
  })
  child.stderr.on('data', (data: Buffer) => {
    stderrBuffer = (stderrBuffer + data.toString('utf8')).slice(-4000)
  })
  child.on('error', (error) => {
    killHelper(`UI Automation helper failed: ${error.message}`)
  })
  child.on('close', () => {
    if (helper === child) {
      killHelper(
        stderrBuffer.trim()
          ? `UI Automation helper stopped: ${stderrBuffer.trim().slice(0, 1500)}`
          : 'UI Automation helper stopped.'
      )
    }
  })
  scheduleIdleShutdown()
  return child
}

function request(
  payload: Record<string, unknown>,
  timeoutMs: number
): Promise<UiRunnerResult> {
  const child = ensureHelper()
  const requestId = ++requestCounter
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(requestId)
      resolve({ ok: false, error: 'UI Automation timed out.' })
      killHelper('UI Automation timed out.')
    }, Math.max(1000, timeoutMs))
    pending.set(requestId, { resolve, timer })
    try {
      child.stdin.write(`${JSON.stringify({ ...payload, requestId })}\n`)
    } catch (error) {
      pending.delete(requestId)
      clearTimeout(timer)
      resolve({
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  })
}

export function runUiAutomation(
  payload: Record<string, unknown>,
  timeoutMs = 30_000
): Promise<UiRunnerResult> {
  const task = queue.then(() => request(payload, timeoutMs))
  queue = task.catch(() => undefined)
  return task
}

export function shutdownUiAutomation(): void {
  killHelper('UI Automation helper stopped.')
}

process.on('exit', () => {
  try {
    helper?.kill()
  } catch {
    // ignore
  }
})
