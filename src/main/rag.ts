import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { dataDir, ensureDir } from './paths'
import { getSettings } from './settings'
import { attachmentKind, extractAttachment, mimeOf } from './tools/extract'
import type {
  KnowledgeHit,
  KnowledgeProgress,
  KnowledgeStatus
} from '../shared/types'

const INDEX_VERSION = 2
const WORKSPACE_MAX_FILES = 2500
const SYSTEM_MAX_FILES = 80_000
const MAX_FILE_SIZE = 4 * 1024 * 1024
const WORKSPACE_MAX_CHUNKS = 30_000
const SYSTEM_MAX_CHUNKS = 60_000
const MAX_TOTAL_CHARS = 30_000_000
const CHUNK_CHARS = 1600
const CHUNK_OVERLAP = 220
const MAX_DEPTH = 14

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'out',
  'dist',
  'build',
  'release',
  '.next',
  '.nuxt',
  '.cache',
  '__pycache__',
  'venv',
  '.venv',
  '.secrets',
  'secrets',
  'AppData',
  'Windows',
  'Program Files',
  'Program Files (x86)',
  'ProgramData',
  '$RECYCLE.BIN',
  'System Volume Information',
  'Recovery',
  'PerfLogs',
  '.gradle'
])

const SKIP_EXT = new Set([
  '.exe',
  '.dll',
  '.msi',
  '.zip',
  '.7z',
  '.rar',
  '.tar',
  '.gz',
  '.iso',
  '.mp4',
  '.mkv',
  '.avi',
  '.mp3',
  '.wav',
  '.ogg',
  '.webm',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.ico',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.sqlite',
  '.db'
])

const SUPPORTED = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.json',
  '.xml',
  '.yaml',
  '.yml',
  '.log',
  '.ini',
  '.cfg',
  '.html',
  '.htm',
  '.js',
  '.ts',
  '.jsx',
  '.tsx',
  '.css',
  '.py',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.cs',
  '.go',
  '.rs',
  '.sql',
  '.sh',
  '.bat',
  '.ps1',
  '.pdf',
  '.docx',
  '.xlsx',
  '.pptx'
])

interface RagChunk {
  id: string
  text: string
}

interface RagFile {
  path: string
  name: string
  relative: string
  mtime: number
  size: number
  chunks: RagChunk[]
}

interface RagIndex {
  version: number
  root: string
  scope: 'workspace' | 'system'
  roots: string[]
  builtAt: number
  files: RagFile[]
}

interface TokenizedChunk {
  file: RagFile
  chunk: RagChunk
  tokens: string[]
  lower: string
  length: number
}

let cachedIndex: RagIndex | null = null
let tokenized: TokenizedChunk[] = []
let building = false
let buildPromise: Promise<RagIndex> | null = null
let lastError: string | undefined
let progress: KnowledgeProgress = { scanned: 0, indexed: 0, chars: 0 }

const STOP_WORDS = new Set([
  'и',
  'в',
  'во',
  'не',
  'что',
  'он',
  'на',
  'я',
  'с',
  'со',
  'как',
  'а',
  'то',
  'все',
  'она',
  'так',
  'его',
  'но',
  'да',
  'ты',
  'к',
  'у',
  'же',
  'вы',
  'за',
  'бы',
  'по',
  'только',
  'ее',
  'мне',
  'было',
  'вот',
  'от',
  'меня',
  'еще',
  'нет',
  'о',
  'из',
  'ему',
  'теперь',
  'когда',
  'даже',
  'ну',
  'вдруг',
  'ли',
  'если',
  'уже',
  'или',
  'ни',
  'быть',
  'был',
  'него',
  'до',
  'вас',
  'нибудь',
  'опять',
  'уж',
  'вам',
  'ведь',
  'там',
  'потом',
  'себя',
  'ничего',
  'ей',
  'может',
  'они',
  'тут',
  'где',
  'есть',
  'надо',
  'ней',
  'для',
  'мы',
  'тебя',
  'их',
  'чем',
  'была',
  'сам',
  'чтоб',
  'без',
  'будто',
  'чего',
  'раз',
  'тоже',
  'себе',
  'под',
  'будет',
  'ж',
  'тогда',
  'кто',
  'этот',
  'того',
  'потому',
  'этого',
  'какой',
  'совсем',
  'ним',
  'здесь',
  'этом',
  'один',
  'почти',
  'мой',
  'тем',
  'чтобы',
  'нее',
  'были',
  'куда',
  'зачем',
  'всех',
  'никогда',
  'можно',
  'при',
  'наконец',
  'два',
  'об',
  'другой',
  'хоть',
  'после',
  'над',
  'больше',
  'тот',
  'через',
  'эти',
  'нас',
  'про',
  'всего',
  'них',
  'какая',
  'много',
  'разве',
  'три',
  'эту',
  'моя',
  'впрочем',
  'хорошо',
  'свою',
  'этой',
  'перед',
  'иногда',
  'лучше',
  'чуть',
  'том',
  'нельзя',
  'такой',
  'им',
  'более',
  'всегда',
  'конечно',
  'всю',
  'между',
  'the',
  'a',
  'an',
  'and',
  'or',
  'of',
  'to',
  'in',
  'on',
  'for',
  'with',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'it',
  'this',
  'that',
  'these',
  'those',
  'as',
  'at',
  'by',
  'from',
  'we',
  'you',
  'they',
  'he',
  'she',
  'i',
  'me',
  'my',
  'our',
  'your',
  'not',
  'no',
  'do',
  'does',
  'did',
  'can',
  'could',
  'should',
  'would',
  'will',
  'what',
  'which',
  'who',
  'how',
  'why',
  'when',
  'where'
])

function indexPath(): string {
  return path.join(dataDir(), 'knowledge', 'index.json')
}

let systemRootsCache: string[] | null = null

function systemRoots(): string[] {
  const override = process.env.POMOSHCHNIK_RAG_ROOTS
  if (override) {
    const roots = override
      .split(';')
      .map((item) => item.trim())
      .filter((item) => item && fs.existsSync(item))
    if (roots.length) return [...new Set(roots.map((item) => path.resolve(item)))]
  }
  if (systemRootsCache) return systemRootsCache
  const roots: string[] = []
  if (process.platform === 'win32') {
    try {
      const output = execFileSync(
        'wmic',
        ['logicaldisk', 'where', 'drivetype=3', 'get', 'deviceid'],
        { encoding: 'utf8', timeout: 3000, windowsHide: true }
      )
      for (const match of output.matchAll(/([A-Za-z]):/g)) {
        const root = `${match[1].toUpperCase()}:\\`
        if (fs.existsSync(root)) roots.push(root)
      }
    } catch {
      // wmic may be absent on newer Windows builds
      try {
        const output = execFileSync(
          'powershell.exe',
          [
            '-NoProfile',
            '-Command',
            '(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3").DeviceID'
          ],
          { encoding: 'utf8', timeout: 4000, windowsHide: true }
        )
        for (const match of output.matchAll(/([A-Za-z]):/g)) {
          const root = `${match[1].toUpperCase()}:\\`
          if (fs.existsSync(root)) roots.push(root)
        }
      } catch {
        // PowerShell may be unavailable or restricted
      }
    }
  }
  if (!roots.length) {
    const fallback = path.parse(os.homedir()).root || 'C:\\'
    roots.push(fallback)
  }
  const home = os.homedir()
  if (home && !roots.some((root) => home.toLowerCase().startsWith(root.toLowerCase()))) {
    roots.push(home)
  }
  systemRootsCache = [...new Set(roots.map((root) => path.resolve(root)))]
  return systemRootsCache
}

function indexScope(): {
  scope: 'workspace' | 'system'
  roots: string[]
  key: string
} {
  const settings = getSettings()
  if (settings.knowledge.scope === 'system') {
    const roots = systemRoots()
    return { scope: 'system', roots, key: 'system' }
  }
  const workspace = settings.workspace
  return { scope: 'workspace', roots: [workspace], key: `workspace:${workspace}` }
}

function tokenize(text: string): string[] {
  const matches = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const result: string[] = []
  for (const token of matches) {
    if (token.length < 2 || token.length > 48) continue
    if (STOP_WORDS.has(token)) continue
    result.push(token)
  }
  return result
}

function chunkText(text: string): string[] {
  const normalized = text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (!normalized) return []

  const chunks: string[] = []
  const paragraphs = normalized.split(/\n{2,}/)
  let buffer = ''

  const flush = (): void => {
    const value = buffer.trim()
    if (value) chunks.push(value)
    buffer = ''
  }

  for (const paragraph of paragraphs) {
    if (paragraph.length > CHUNK_CHARS) {
      flush()
      const step = CHUNK_CHARS - CHUNK_OVERLAP
      for (let i = 0; i < paragraph.length; i += step) {
        const piece = paragraph.slice(i, i + CHUNK_CHARS).trim()
        if (piece) chunks.push(piece)
        if (i + CHUNK_CHARS >= paragraph.length) break
      }
      continue
    }

    if (buffer && buffer.length + paragraph.length + 2 > CHUNK_CHARS) {
      const tail = buffer.slice(-CHUNK_OVERLAP)
      flush()
      buffer = tail ? `${tail}\n\n${paragraph}` : paragraph
    } else {
      buffer += `${buffer ? '\n\n' : ''}${paragraph}`
    }
  }
  flush()
  return chunks
}

async function walk(
  roots: string[],
  maxFiles: number,
  skipDataDir = false
): Promise<string[]> {
  const files: string[] = []
  const visited = new Set<string>()
  const ownData = path.resolve(dataDir()).toLowerCase()
  const allowOwnData = roots.some((root) =>
    path.resolve(root).toLowerCase().startsWith(ownData)
  )
  const fsp = fs.promises

  const visit = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || files.length >= maxFiles) return
    if (skipDataDir && !allowOwnData && dir.toLowerCase().startsWith(ownData)) return
    let real = dir
    try {
      real = await fsp.realpath(dir)
    } catch {
      return
    }
    if (visited.has(real)) return
    visited.add(real)

    let entries: fs.Dirent[]
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (files.length >= maxFiles) return
      if (entry.name.startsWith('.')) continue
      if (entry.isSymbolicLink()) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        await visit(full, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      const ext = path.extname(entry.name).toLowerCase()
      if (SKIP_EXT.has(ext) || !SUPPORTED.has(ext)) continue
      try {
        const stat = await fsp.stat(full)
        if (stat.size > 0 && stat.size <= MAX_FILE_SIZE) {
          files.push(full)
          progress.scanned++
          progress.current = full
          if (files.length % 200 === 0) {
            await new Promise((resolve) => setTimeout(resolve, 0))
          }
        }
      } catch {
        // file disappeared
      }
    }
  }

  for (const root of roots) await visit(root, 0)
  return files
}

function rebuildTokenized(): void {
  tokenized = []
  if (!cachedIndex) return
  for (const file of cachedIndex.files) {
    for (const chunk of file.chunks) {
      const tokens = tokenize(chunk.text)
      if (!tokens.length) continue
      tokenized.push({
        file,
        chunk,
        tokens,
        lower: chunk.text.toLowerCase(),
        length: tokens.length
      })
    }
  }
}

function sameRoots(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false
  const a = [...left].map((item) => item.toLowerCase()).sort()
  const b = [...right].map((item) => item.toLowerCase()).sort()
  return a.every((item, index) => item === b[index])
}

function loadIndex(key: string, roots: string[]): RagIndex | null {
  try {
    const raw = JSON.parse(fs.readFileSync(indexPath(), 'utf8')) as RagIndex
    if (
      raw?.version !== INDEX_VERSION ||
      raw.root !== key ||
      !Array.isArray(raw.files) ||
      !Array.isArray(raw.roots) ||
      !sameRoots(raw.roots, roots)
    ) {
      return null
    }
    return raw
  } catch {
    return null
  }
}

function saveIndex(index: RagIndex): void {
  try {
    ensureDir(path.dirname(indexPath()))
    fs.writeFileSync(indexPath(), JSON.stringify(index), 'utf8')
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  }
}

function fileRelative(root: string, filePath: string): string {
  const relative = path.relative(root, filePath)
  if (relative && !relative.startsWith('..')) return relative
  return filePath
}

async function buildIndex(
  scope: 'workspace' | 'system',
  roots: string[]
): Promise<RagIndex> {
  const key = scope === 'system' ? 'system' : `workspace:${roots[0]}`
  const existing =
    cachedIndex?.root === key && sameRoots(cachedIndex.roots, roots)
      ? cachedIndex
      : loadIndex(key, roots)
  const byPath = new Map<string, RagFile>()
  for (const file of existing?.files ?? []) byPath.set(file.path, file)

  const files: RagFile[] = []
  let chunksTotal = 0
  let totalChars = 0
  const maxFiles = scope === 'system' ? SYSTEM_MAX_FILES : WORKSPACE_MAX_FILES
  const maxChunks = scope === 'system' ? SYSTEM_MAX_CHUNKS : WORKSPACE_MAX_CHUNKS

  progress = { scanned: 0, indexed: 0, chars: 0 }
  const paths = await walk(roots, maxFiles, scope === 'system')

  for (const filePath of paths) {
    if (chunksTotal >= maxChunks || totalChars >= MAX_TOTAL_CHARS) break
    let stat: fs.Stats
    try {
      stat = fs.statSync(filePath)
    } catch {
      continue
    }
    progress.current = filePath

    const previous = byPath.get(filePath)
    if (
      previous &&
      previous.mtime === stat.mtimeMs &&
      previous.size === stat.size &&
      previous.chunks.length
    ) {
      files.push(previous)
      chunksTotal += previous.chunks.length
      totalChars += previous.chunks.reduce((sum, chunk) => sum + chunk.text.length, 0)
      progress.indexed++
      continue
    }

    try {
      const ref = await extractAttachment({
        id: '',
        name: path.basename(filePath),
        path: filePath,
        size: stat.size,
        kind: attachmentKind(filePath),
        mime: mimeOf(filePath)
      })
      const text = ref.extractedText ?? ''
      if (!text.trim()) continue
      if (totalChars + text.length > MAX_TOTAL_CHARS) break
      const pieces = chunkText(text)
      if (!pieces.length) continue
      const root = roots.find((candidate) => filePath.startsWith(candidate)) ?? roots[0]
      const chunks = pieces
        .slice(0, Math.max(1, maxChunks - chunksTotal))
        .map((piece, index) => ({
          id: `${filePath}#${index}`,
          text: piece
        }))
      files.push({
        path: filePath,
        name: path.basename(filePath),
        relative: fileRelative(root, filePath),
        mtime: stat.mtimeMs,
        size: stat.size,
        chunks
      })
      chunksTotal += chunks.length
      totalChars += text.length
      progress.indexed++
      progress.chars = totalChars
    } catch {
      // unreadable files are skipped
    }

    // Yield periodically so the app stays responsive while indexing.
    if (progress.indexed % 8 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  const index: RagIndex = {
    version: INDEX_VERSION,
    root: key,
    scope,
    roots,
    builtAt: Date.now(),
    files
  }
  cachedIndex = index
  rebuildTokenized()
  saveIndex(index)
  progress.current = undefined
  return index
}

function startBuild(
  scope: 'workspace' | 'system',
  roots: string[]
): Promise<RagIndex> {
  if (!buildPromise) {
    building = true
    lastError = undefined
    buildPromise = buildIndex(scope, roots)
      .catch((error) => {
        lastError = error instanceof Error ? error.message : String(error)
        throw error
      })
      .finally(() => {
        building = false
        buildPromise = null
      })
  }
  return buildPromise
}

export async function ensureKnowledgeIndex(
  wait = false
): Promise<RagIndex | null> {
  const { scope, roots, key } = indexScope()
  if (cachedIndex?.root === key && sameRoots(cachedIndex.roots, roots)) {
    return cachedIndex
  }
  const loaded = loadIndex(key, roots)
  if (loaded) {
    cachedIndex = loaded
    rebuildTokenized()
    return loaded
  }
  const promise = startBuild(scope, roots)
  return wait ? promise : null
}

export async function rebuildKnowledgeIndex(): Promise<KnowledgeStatus> {
  cachedIndex = null
  tokenized = []
  progress = { scanned: 0, indexed: 0, chars: 0 }
  try {
    fs.rmSync(indexPath(), { force: true })
  } catch {
    // ignore
  }
  const { scope, roots } = indexScope()
  building = true
  lastError = undefined
  buildPromise = buildIndex(scope, roots)
    .catch((error) => {
      lastError = error instanceof Error ? error.message : String(error)
      throw error
    })
    .finally(() => {
      building = false
      buildPromise = null
    })
  await buildPromise
  return getKnowledgeStatus()
}

export function invalidateKnowledgeIndex(): void {
  cachedIndex = null
  tokenized = []
  progress = { scanned: 0, indexed: 0, chars: 0 }
}

export function warmKnowledgeIndex(): void {
  const settings = getSettings()
  if (!settings.knowledge.enabled) return
  void ensureKnowledgeIndex(false).catch((error) => {
    console.error('Knowledge index failed:', error)
  })
}

export function getKnowledgeStatus(): KnowledgeStatus {
  const settings = getSettings()
  const { scope, roots, key } = indexScope()
  const index =
    cachedIndex?.root === key && sameRoots(cachedIndex.roots, roots)
      ? cachedIndex
      : loadIndex(key, roots)
  if (index && cachedIndex !== index) {
    cachedIndex = index
    rebuildTokenized()
  }
  return {
    enabled: settings.knowledge.enabled,
    building,
    files: index?.files.length ?? 0,
    chunks: index?.files.reduce((sum, file) => sum + file.chunks.length, 0) ?? 0,
    builtAt: index?.builtAt,
    root: key,
    roots: index?.roots ?? roots,
    scope,
    progress: building ? { ...progress } : undefined,
    error: lastError
  }
}

export async function searchKnowledge(
  query: string,
  limit = 4,
  wait = false
): Promise<KnowledgeHit[]> {
  const queryTokens = [...new Set(tokenize(query))]
  if (!queryTokens.length) return []

  const index = await ensureKnowledgeIndex(wait)
  if (!index || !tokenized.length || !index.files.length) return []

  const total = tokenized.length
  const avgLength =
    tokenized.reduce((sum, item) => sum + item.length, 0) / Math.max(total, 1)
  const documentFrequency = new Map<string, number>()
  for (const term of queryTokens) {
    let count = 0
    for (const item of tokenized) {
      if (item.tokens.includes(term)) count++
    }
    documentFrequency.set(term, count)
  }

  const normalizedQuery = query.toLowerCase().trim()
  const scored: Array<{ item: TokenizedChunk; score: number }> = []

  for (const item of tokenized) {
    let score = 0
    let matches = 0
    for (const term of queryTokens) {
      let tf = 0
      for (const token of item.tokens) {
        if (token === term) tf++
        else if (term.length >= 4 && (token.startsWith(term) || term.startsWith(token))) {
          tf += 0.6
        }
      }
      if (tf <= 0) continue
      matches++
      const df = documentFrequency.get(term) ?? 0
      const idf = Math.log(1 + (total - df + 0.5) / (df + 0.5))
      const denominator = tf + 1.2 * (0.25 + 0.75 * (item.length / avgLength))
      score += (idf * tf * 2.2) / denominator
    }
    if (!score) continue
    if (matches > 1) score *= 1 + (matches - 1) * 0.15
    if (item.file.name.toLowerCase().includes(normalizedQuery)) score += 3
    if (item.lower.includes(normalizedQuery)) score += 4
    scored.push({ item, score })
  }

  scored.sort((a, b) => b.score - a.score)

  const hits: KnowledgeHit[] = []
  const perFile = new Map<string, number>()
  for (const entry of scored) {
    const used = perFile.get(entry.item.file.path) ?? 0
    if (used >= 2) continue
    perFile.set(entry.item.file.path, used + 1)

    const text = entry.item.chunk.text
    const lower = entry.item.lower
    let position = lower.indexOf(normalizedQuery)
    if (position < 0) {
      for (const term of queryTokens) {
        position = lower.indexOf(term)
        if (position >= 0) break
      }
    }
    const start = Math.max(0, (position >= 0 ? position : 0) - 260)
    const end = Math.min(text.length, start + 1000)
    const snippet =
      `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`

    hits.push({
      path: entry.item.file.path,
      relative: entry.item.file.relative,
      name: entry.item.file.name,
      snippet,
      score: entry.score
    })
    if (hits.length >= Math.max(1, Math.min(limit, 12))) break
  }

  return hits
}
