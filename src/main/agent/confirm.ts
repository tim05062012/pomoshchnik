import type { ToolConfirmRequest } from '../../shared/types'

let broadcaster: ((request: ToolConfirmRequest) => void) | null = null
const pending = new Map<string, (allowed: boolean) => void>()

export function setToolConfirmBroadcaster(
  listener: ((request: ToolConfirmRequest) => void) | null
): void {
  broadcaster = listener
}

export function resolveToolConfirmation(id: string, allowed: boolean): void {
  const resolve = pending.get(id)
  if (!resolve) return
  pending.delete(id)
  resolve(allowed)
}

export function requestToolConfirmation(
  request: ToolConfirmRequest,
  timeoutMs = 5 * 60 * 1000
): Promise<boolean> {
  if (!broadcaster) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(request.id)
      resolve(false)
    }, timeoutMs)
    pending.set(request.id, (allowed) => {
      clearTimeout(timer)
      resolve(allowed)
    })
    broadcaster?.(request)
  })
}
