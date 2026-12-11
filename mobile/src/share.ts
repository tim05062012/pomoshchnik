import { registerPlugin } from '@capacitor/core'

export interface SharedFilePayload {
  name: string
  mime: string
  data: string
}

export interface SharedPayload {
  text: string
  files: SharedFilePayload[]
}

interface ShareReceiverPlugin {
  getPending(): Promise<SharedPayload>
  addListener(
    eventName: 'share',
    listener: (payload: SharedPayload) => void
  ): Promise<{ remove: () => Promise<void> }>
}

const NativeShare = registerPlugin<ShareReceiverPlugin>('ShareReceiver')

export async function getPendingShare(): Promise<SharedPayload | null> {
  try {
    const payload = await NativeShare.getPending()
    if ((!payload?.text || !payload.text.trim()) && !payload?.files?.length) return null
    return payload
  } catch {
    return null
  }
}

export async function onShared(
  callback: (payload: SharedPayload) => void
): Promise<() => void> {
  const listener = await NativeShare.addListener('share', (payload) => {
    if ((!payload?.text || !payload.text.trim()) && !payload?.files?.length) return
    callback(payload)
  })
  return () => {
    void listener.remove()
  }
}
