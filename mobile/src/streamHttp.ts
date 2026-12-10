import { Capacitor, registerPlugin } from '@capacitor/core'

export interface StreamOptions {
  url: string
  headers: Record<string, string>
  body: unknown
  signal: AbortSignal
  onChunk: (text: string) => void
}

interface StreamHttpPlugin {
  request(options: {
    url: string
    headers: Record<string, string>
    body: string
    requestId: string
  }): Promise<{ requestId: string }>
  abort(options: { requestId: string }): Promise<void>
  addListener(
    eventName: 'chunk',
    listener: (event: { requestId: string; text: string }) => void
  ): Promise<{ remove: () => Promise<void> }>
  addListener(
    eventName: 'end',
    listener: (event: { requestId: string }) => void
  ): Promise<{ remove: () => Promise<void> }>
  addListener(
    eventName: 'error',
    listener: (event: { requestId: string; message: string; status?: number }) => void
  ): Promise<{ remove: () => Promise<void> }>
}

const NativeStream = registerPlugin<StreamHttpPlugin>('StreamHttp')

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `req-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export async function streamRequest(options: StreamOptions): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    const response = await fetch(options.url, {
      method: 'POST',
      headers: options.headers,
      body: JSON.stringify(options.body),
      signal: options.signal
    })
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw new Error(text.slice(0, 500) || `HTTP ${response.status}`)
    }
    if (!response.body) throw new Error('Empty response')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      options.onChunk(decoder.decode(value, { stream: true }))
    }
    return
  }

  const requestId = makeId()
  let settled = false
  let cleanup: Array<() => Promise<void>> = []

  const promise = new Promise<void>((resolve, reject) => {
    const finish = (error?: Error): void => {
      if (settled) return
      settled = true
      for (const remove of cleanup) void remove()
      if (error) reject(error)
      else resolve()
    }

    const abort = (): void => {
      void NativeStream.abort({ requestId })
      finish(new Error('Aborted'))
    }
    options.signal.addEventListener('abort', abort, { once: true })

    Promise.all([
      NativeStream.addListener('chunk', (event) => {
        if (event.requestId === requestId) options.onChunk(event.text)
      }),
      NativeStream.addListener('end', (event) => {
        if (event.requestId === requestId) finish()
      }),
      NativeStream.addListener('error', (event) => {
        if (event.requestId === requestId) {
          finish(new Error(event.message || `HTTP ${event.status ?? 'error'}`))
        }
      })
    ])
      .then((listeners) => {
        cleanup = listeners.map((listener) => listener.remove)
        return NativeStream.request({
          url: options.url,
          headers: options.headers,
          body: JSON.stringify(options.body),
          requestId
        })
      })
      .catch((error) => finish(error instanceof Error ? error : new Error(String(error))))
  })

  await promise
}
