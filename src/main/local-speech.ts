import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import JSZip from 'jszip'
import { dataDir, ensureDir } from './paths'
import type {
  LocalSpeechModelId,
  LocalSpeechProgress,
  LocalSpeechStatus,
  TranscriptionResult
} from '../shared/types'

const RELEASE_URL =
  'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip'

const MODELS: Record<
  LocalSpeechModelId,
  { file: string; url: string; size: number }
> = {
  tiny: {
    file: 'ggml-tiny-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny-q5_1.bin',
    size: 32_152_673
  },
  base: {
    file: 'ggml-base-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin',
    size: 59_707_625
  },
  small: {
    file: 'ggml-small-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
    size: 190_085_487
  }
}

export function whisperRootDir(): string {
  return path.join(dataDir(), 'models', 'whisper')
}

function whisperBinDir(): string {
  return path.join(whisperRootDir(), 'bin')
}

function whisperCliPath(): string {
  for (const name of ['whisper-cli.exe', 'main.exe']) {
    const candidate = path.join(whisperBinDir(), name)
    if (fs.existsSync(candidate)) return candidate
  }
  return path.join(whisperBinDir(), 'whisper-cli.exe')
}

function whisperModelPath(model: LocalSpeechModelId): string {
  return path.join(whisperRootDir(), MODELS[model].file)
}

function isAscii(value: string): boolean {
  return !/[^\x00-\x7f]/.test(value)
}

/**
 * whisper.cpp's Windows build uses ANSI command-line arguments and fails on
 * non-ASCII paths (for example a Cyrillic Windows user name). Resolve an 8.3
 * short path when possible.
 */
function windowsShortPath(target: string): string {
  if (isAscii(target) || process.platform !== 'win32') return target
  try {
    const escaped = target.replace(/'/g, "''")
    const kind = fs.existsSync(target) && fs.statSync(target).isDirectory() ? 'GetFolder' : 'GetFile'
    const result = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(New-Object -ComObject Scripting.FileSystemObject).${kind}('${escaped}').ShortPath`
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 15_000 }
    )
    const short = result.stdout.trim()
    if (short && isAscii(short)) return short
  } catch {
    // Fall through to the original path.
  }
  return target
}

function speechStagingRoot(): string {
  const root = path.join(os.tmpdir(), 'pomoshchnik-whisper')
  ensureDir(root)
  return windowsShortPath(root)
}

/**
 * Return an ASCII-safe path for the model file. Hard-linking into the temp
 * folder is instant and does not duplicate model data.
 */
function asciiModelPath(model: LocalSpeechModelId): string {
  const source = whisperModelPath(model)
  if (isAscii(source)) return source
  try {
    const linked = path.join(ensureDir(path.join(speechStagingRoot(), 'models')), MODELS[model].file)
    const sourceSize = fs.statSync(source).size
    if (fs.existsSync(linked) && fs.statSync(linked).size === sourceSize) return linked
    fs.rmSync(linked, { force: true })
    try {
      fs.linkSync(source, linked)
      return linked
    } catch {
      const short = windowsShortPath(source)
      if (isAscii(short)) return short
      fs.copyFileSync(source, linked)
      return linked
    }
  } catch {
    return source
  }
}

function isInstalledModel(model: LocalSpeechModelId): boolean {
  try {
    const file = whisperModelPath(model)
    return fs.existsSync(file) && fs.statSync(file).size > 1_000_000
  } catch {
    return false
  }
}

export function getLocalSpeechStatus(): LocalSpeechStatus {
  const models: Record<LocalSpeechModelId, boolean> = {
    tiny: isInstalledModel('tiny'),
    base: isInstalledModel('base'),
    small: isInstalledModel('small')
  }
  return {
    binary: fs.existsSync(whisperCliPath()),
    models,
    directory: whisperRootDir()
  }
}

async function downloadToFile(
  url: string,
  destination: string,
  onProgress: (received: number, total: number) => void
): Promise<void> {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Assistant/1.5' },
    signal: AbortSignal.timeout(20 * 60 * 1000)
  })
  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status}`)
  }
  const total = Number(response.headers.get('content-length') ?? 0)
  ensureDir(path.dirname(destination))
  const tmp = `${destination}.part-${Date.now()}`
  let received = 0
  let lastPercent = -1
  const stream = Readable.fromWeb(response.body as any)
  stream.on('data', (chunk: Buffer) => {
    received += chunk.length
    const percent = total > 0 ? Math.floor((received / total) * 100) : 0
    if (percent !== lastPercent) {
      lastPercent = percent
      onProgress(received, total)
    }
  })
  try {
    await pipeline(stream, fs.createWriteStream(tmp))
    await fs.promises.rename(tmp, destination)
  } catch (error) {
    await fs.promises.rm(tmp, { force: true }).catch(() => undefined)
    throw error
  }
}

async function ensureWhisperBinary(
  model: LocalSpeechModelId,
  onProgress: (progress: LocalSpeechProgress) => void
): Promise<void> {
  if (fs.existsSync(whisperCliPath())) return
  const zipFile = path.join(whisperRootDir(), 'whisper-bin-x64.zip')
  await downloadToFile(RELEASE_URL, zipFile, (received, total) => {
    onProgress({
      phase: 'binary',
      model,
      received,
      total,
      percent: total > 0 ? Math.round((received / total) * 100) : 0
    })
  })
  const zip = await JSZip.loadAsync(fs.readFileSync(zipFile))
  ensureDir(whisperBinDir())
  for (const [name, file] of Object.entries(zip.files)) {
    if (file.dir || !name.startsWith('Release/')) continue
    const fileName = path.basename(name)
    if (!fileName) continue
    const buffer = await file.async('nodebuffer')
    fs.writeFileSync(path.join(whisperBinDir(), fileName), buffer)
  }
  await fs.promises.rm(zipFile, { force: true }).catch(() => undefined)
  if (!fs.existsSync(whisperCliPath())) {
    throw new Error('The downloaded Whisper archive did not contain whisper-cli.exe')
  }
  onProgress({ phase: 'binary', model, received: 1, total: 1, percent: 100 })
}

export async function downloadLocalSpeechModel(
  model: LocalSpeechModelId,
  onProgress: (progress: LocalSpeechProgress) => void
): Promise<LocalSpeechStatus> {
  if (!MODELS[model]) throw new Error('Unknown local speech model')
  await ensureWhisperBinary(model, onProgress)
  if (!isInstalledModel(model)) {
    const destination = whisperModelPath(model)
    let lastPercent = -1
    await downloadToFile(MODELS[model].url, destination, (received, total) => {
      const effectiveTotal = total || MODELS[model].size
      const percent = Math.floor((received / effectiveTotal) * 100)
      if (percent !== lastPercent) {
        lastPercent = percent
        onProgress({
          phase: 'model',
          model,
          received,
          total: effectiveTotal,
          percent
        })
      }
    })
    onProgress({
      phase: 'model',
      model,
      received: MODELS[model].size,
      total: MODELS[model].size,
      percent: 100
    })
  }
  return getLocalSpeechStatus()
}

async function runWhisperCli(
  cli: string,
  args: string[],
  cwd: string,
  timeoutMs: number
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cli, args, {
      cwd,
      windowsHide: true,
      env: { ...process.env }
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (code: number | null, extraError?: string): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr: stderr + (extraError ?? '') })
    }
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        // ignore
      }
      finish(null, 'timeout')
    }, timeoutMs)
    child.stdout.on('data', (data) => {
      if (stdout.length < 50_000) stdout += String(data)
    })
    child.stderr.on('data', (data) => {
      if (stderr.length < 50_000) stderr += String(data)
    })
    child.on('error', (error) => finish(null, error.message))
    child.on('close', (code) => finish(code))
  })
}

export async function transcribeLocalAudio(
  data: Uint8Array,
  mime: string,
  language: 'auto' | 'ru' | 'en',
  model: LocalSpeechModelId,
  locale: 'ru' | 'en' = 'ru'
): Promise<TranscriptionResult> {
  const status = getLocalSpeechStatus()
  if (!status.binary || !status.models[model]) {
    return {
      ok: false,
      error:
        locale === 'en'
          ? 'The local Whisper model is not installed yet. Open Settings → Internet → Voice input and download the model.'
          : 'Локальная модель Whisper ещё не установлена. Откройте «Настройки → Интернет → Голосовой ввод» и скачайте модель.'
    }
  }
  const dir = ensureDir(path.join(speechStagingRoot(), 'work', randomUUID()))
  try {
    const source = Buffer.from(data)
    const extension = mime.includes('flac')
      ? '.flac'
      : mime.includes('mp3') || mime.includes('mpeg')
        ? '.mp3'
        : mime.includes('ogg')
          ? '.ogg'
          : mime.includes('webm')
            ? '.webm'
            : '.wav'
    const inputPath = path.join(dir, `input${extension}`)
    fs.writeFileSync(inputPath, source)
    const outputPrefix = path.join(dir, 'result')
    const cli = whisperCliPath()
    const threads = Math.max(2, Math.min(8, os.cpus().length))
    const lang = language === 'auto' ? 'auto' : language
    const modelPath = asciiModelPath(model)
    const result = await runWhisperCli(
      cli,
      [
        '-m',
        modelPath,
        '-f',
        inputPath,
        '-l',
        lang,
        '-otxt',
        '-of',
        outputPrefix,
        '-nt',
        '-np',
        '-t',
        String(threads),
        '-ng'
      ],
      whisperBinDir(),
      Math.max(5 * 60 * 1000, Math.min(60 * 60 * 1000, (source.length / 32000) * 1500))
    )
    if (result.code !== 0) {
      return {
        ok: false,
        error:
          result.stderr.trim().slice(0, 400) ||
          (locale === 'en'
            ? 'Local Whisper failed to transcribe the audio.'
            : 'Не удалось распознать речь локально.')
      }
    }
    const outputFile = `${outputPrefix}.txt`
    const rawText = fs.existsSync(outputFile)
      ? fs.readFileSync(outputFile, 'utf8').trim()
      : result.stdout.trim()
    const text = rawText
      .replace(/\[(?:BLANK_AUDIO|MUSIC|NOISE|SILENCE)\]/gi, '')
      .trim()
    return { ok: true, text }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}
