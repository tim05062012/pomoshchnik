import fs from 'node:fs'
import path from 'node:path'
import { dataDir, ensureDir } from './paths'
import { getSettings } from './settings'
import { attachmentKind, extractAttachment, mimeOf } from './tools/extract'
import type { KnowledgeHit, KnowledgeStatus } from '../shared/types'

const INDEX_VERSION = 1
const MAX_FILES = 2500
const MAX_FILE_SIZE = 4 * 1024 * 1024
const MAX_CHUNKS = 30_000
const CHUNK_CHARS = 1600
const CHUNK_OVERLAP = 220
const MAX_DEPTH = 10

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
  '$RECYCLE.BIN',
  'System Volume Information'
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

function indexRoot(): string {
  return getSettings().workspace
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

function walk(root: string): string[] {
  const files: string[] = []
  const visited = new Set<string>()

  const visit = (dir: string, depth: number): void => {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES) return
    let real = dir
    try {
      real = fs.realpathSync(dir)
    } catch {
      return
    }
    if (visited.has(real)) return
    visited.add(real)

    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (files.length >= MAX_FILES) return
      if (entry.name.startsWith('.')) continue
      if (entry.isSymbolicLink()) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        visit(full, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      const ext = path.extname(entry.name).toLowerCase()
      if (SKIP_EXT.has(ext) || !SUPPORTED.has(ext)) continue
      try {
        const stat = fs.statSync(full)
        if (stat.size > 0 && stat.size <= MAX_FILE_SIZE) files.push(full)
      } catch {
        // file disappeared
      }
    }
  }

  visit(root, 0)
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

function loadIndex(root: string): RagIndex | null {
  try {
    const raw = JSON.parse(fs.readFileSync(indexPath(), 'utf8')) as RagIndex
    if (
      raw?.version !== INDEX_VERSION ||
      raw.root !== root ||
      !Array.isArray(raw.files)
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

async function buildIndex(root: string): Promise<RagIndex> {
  const existing = cachedIndex?.root === root ? cachedIndex : loadIndex(root)
  const byPath = new Map<string, RagFile>()
  for (const file of existing?.files ?? []) byPath.set(file.path, file)

  const files: RagFile[] = []
  let chunksTotal = 0
  const paths = walk(root)

  for (const filePath of paths) {
    if (chunksTotal >= MAX_CHUNKS) break
    let stat: fs.Stats
    try {
      stat = fs.statSync(filePath)
    } catch {
      continue
    }

    const previous = byPath.get(filePath)
    if (
      previous &&
      previous.mtime === stat.mtimeMs &&
      previous.size === stat.size &&
      previous.chunks.length
    ) {
      files.push(previous)
      chunksTotal += previous.chunks.length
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
      const pieces = chunkText(text)
      if (!pieces.length) continue
      const relative = path.relative(root, filePath) || path.basename(filePath)
      const chunks = pieces
        .slice(0, Math.max(1, MAX_CHUNKS - chunksTotal))
        .map((piece, index) => ({
          id: `${filePath}#${index}`,
          text: piece
        }))
      files.push({
        path: filePath,
        name: path.basename(filePath),
        relative,
        mtime: stat.mtimeMs,
        size: stat.size,
        chunks
      })
      chunksTotal += chunks.length
    } catch {
      // unreadable files are skipped
    }

    // Yield periodically so the app stays responsive while indexing.
    if (files.length % 8 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  const index: RagIndex = {
    version: INDEX_VERSION,
    root,
    builtAt: Date.now(),
    files
  }
  cachedIndex = index
  rebuildTokenized()
  saveIndex(index)
  return index
}

export async function ensureKnowledgeIndex(): Promise<RagIndex> {
  const root = indexRoot()
  if (cachedIndex?.root === root) return cachedIndex
  const loaded = loadIndex(root)
  if (loaded) {
    cachedIndex = loaded
    rebuildTokenized()
    return loaded
  }
  if (!buildPromise) {
    building = true
    lastError = undefined
    buildPromise = buildIndex(root)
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

export async function rebuildKnowledgeIndex(): Promise<KnowledgeStatus> {
  cachedIndex = null
  tokenized = []
  try {
    fs.rmSync(indexPath(), { force: true })
  } catch {
    // ignore
  }
  building = true
  lastError = undefined
  buildPromise = buildIndex(indexRoot())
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
}

export function warmKnowledgeIndex(): void {
  const settings = getSettings()
  if (!settings.knowledge.enabled) return
  void ensureKnowledgeIndex().catch((error) => {
    console.error('Knowledge index failed:', error)
  })
}

export function getKnowledgeStatus(): KnowledgeStatus {
  const settings = getSettings()
  const root = settings.workspace
  const index =
    cachedIndex?.root === root ? cachedIndex : loadIndex(root)
  if (index && cachedIndex?.root !== root) {
    cachedIndex = index
    rebuildTokenized()
  }
  return {
    enabled: settings.knowledge.enabled,
    building,
    files: index?.files.length ?? 0,
    chunks: index?.files.reduce((sum, file) => sum + file.chunks.length, 0) ?? 0,
    builtAt: index?.builtAt,
    root,
    error: lastError
  }
}

export async function searchKnowledge(
  query: string,
  limit = 4
): Promise<KnowledgeHit[]> {
  const queryTokens = [...new Set(tokenize(query))]
  if (!queryTokens.length) return []

  const index = await ensureKnowledgeIndex()
  if (!tokenized.length || !index.files.length) return []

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
