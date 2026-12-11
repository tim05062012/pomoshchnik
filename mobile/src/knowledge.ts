import { extractFileText } from './files'

interface KnowledgeChunk {
  id: string
  document: string
  text: string
}

const DB_NAME = 'assistant-knowledge'
const STORE = 'chunks'
const MAX_CHUNKS = 600

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB is unavailable'))
  })
}

function chunkText(text: string): string[] {
  const clean = text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim()
  if (!clean) return []
  const chunks: string[] = []
  let current = ''
  for (const paragraph of clean.split('\n')) {
    if ((current + paragraph).length > 1100 && current) {
      chunks.push(current.trim())
      current = paragraph.slice(-200)
    }
    current += `${current ? '\n' : ''}${paragraph}`
  }
  if (current.trim()) chunks.push(current.trim())
  return chunks
}

export async function addKnowledgeFiles(files: FileList | File[]): Promise<number> {
  const db = await openDb()
  let added = 0
  for (const file of Array.from(files).slice(0, 10)) {
    const text = await extractFileText(file)
    if (!text.trim()) continue
    const chunks = chunkText(text)
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      const store = transaction.objectStore(STORE)
      chunks.forEach((chunk, index) => {
        const id = `${file.name}:${Date.now()}:${index}:${Math.random().toString(36).slice(2, 8)}`
        store.put({ id, document: file.name, text: chunk } satisfies KnowledgeChunk)
        added++
      })
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('Cannot index file'))
    })
  }
  await trim()
  db.close()
  return added
}

async function trim(): Promise<void> {
  const db = await openDb()
  const count = await new Promise<number>((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readonly')
    const request = transaction.objectStore(STORE).count()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  if (count > MAX_CHUNKS) {
    const extra = count - MAX_CHUNKS
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(STORE, 'readwrite')
      const store = transaction.objectStore(STORE)
      let removed = 0
      const cursor = store.openCursor()
      cursor.onsuccess = () => {
        const result = cursor.result
        if (!result || removed >= extra) {
          resolve()
          return
        }
        result.delete()
        removed++
        result.continue()
      }
      cursor.onerror = () => resolve()
    })
  }
  db.close()
}

export async function knowledgeCount(): Promise<number> {
  try {
    const db = await openDb()
    const count = await new Promise<number>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readonly')
      const request = transaction.objectStore(STORE).count()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return count
  } catch {
    return 0
  }
}

export async function clearKnowledge(): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite')
    transaction.objectStore(STORE).clear()
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
  })
  db.close()
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'what',
  'how',
  'why',
  'где',
  'что',
  'как',
  'это',
  'для',
  'или',
  'при',
  'про',
  'если',
  'чтобы',
  'какой',
  'какая',
  'какие'
])

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word))
}

export async function searchKnowledge(query: string, limit = 4): Promise<string> {
  const words = tokens(query)
  if (!words.length) return ''
  try {
    const db = await openDb()
    const chunks = await new Promise<KnowledgeChunk[]>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readonly')
      const request = transaction.objectStore(STORE).getAll()
      request.onsuccess = () => resolve(request.result as KnowledgeChunk[])
      request.onerror = () => reject(request.error)
    })
    db.close()
    const scored = chunks
      .map((chunk) => {
        const haystack = chunk.text.toLowerCase()
        let score = 0
        for (const word of words) {
          let index = haystack.indexOf(word)
          while (index >= 0) {
            score += 1
            index = haystack.indexOf(word, index + word.length)
          }
        }
        return { chunk, score }
      })
      .filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, limit)
    return scored
      .map(({ chunk }) => `--- ${chunk.document} ---\n${chunk.text}`)
      .join('\n\n')
      .slice(0, 8000)
  } catch {
    return ''
  }
}
