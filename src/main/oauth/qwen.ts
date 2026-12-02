import { createHash, randomBytes } from 'node:crypto'
import { updateProviderOAuth } from '../settings'
import type { OAuthTokens, ProviderSettings } from '../../shared/types'

const CLIENT_ID = 'f0304373b74a44d2b584a3fb70ca9e56'
const DEVICE_URL = 'https://chat.qwen.ai/api/v1/oauth2/device/code'
const TOKEN_URL = 'https://chat.qwen.ai/api/v1/oauth2/token'
const SCOPE = 'openid profile email model.completion'
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'

interface DeviceInfo {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
  verifier: string
}

const polls = new Map<string, NodeJS.Timeout>()

export async function beginQwenOAuth(): Promise<DeviceInfo> {
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const response = await fetch(DEVICE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      scope: SCOPE,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    }).toString()
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(
      `Qwen sign-in: HTTP ${response.status}${body ? ` — ${body.slice(0, 300)}` : ''}`
    )
  }
  const data = (await response.json()) as {
    device_code?: string
    user_code?: string
    verification_uri?: string
    verification_uri_complete?: string
    expires_in?: number
    interval?: number
  }
  if (!data.device_code || !data.user_code) {
    throw new Error('Qwen sign-in did not return a device code')
  }
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri:
      data.verification_uri_complete ?? data.verification_uri ?? 'https://chat.qwen.ai',
    expiresIn: data.expires_in ?? 600,
    interval: data.interval ?? 5,
    verifier
  }
}

function parseToken(data: any): OAuthTokens {
  if (!data?.access_token) throw new Error('Qwen sign-in did not return an access token')
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
    scope: data.scope
  }
}

export function startQwenPolling(
  device: DeviceInfo,
  onDone: (provider: ProviderSettings) => void,
  onError: (error: Error) => void
): void {
  cancelQwenPolling()
  const started = Date.now()
  let interval = Math.max(device.interval, 3) * 1000

  const poll = async (): Promise<void> => {
    if (Date.now() - started > device.expiresIn * 1000) {
      cancelQwenPolling()
      onError(new Error('Qwen sign-in code expired. Try again.'))
      return
    }
    try {
      const response = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: DEVICE_GRANT,
          device_code: device.deviceCode,
          client_id: CLIENT_ID,
          code_verifier: device.verifier
        }).toString()
      })
      const data = (await response.json().catch(() => ({}))) as any
      if (response.ok && data.access_token) {
        cancelQwenPolling()
        const tokens = parseToken(data)
        const provider = updateProviderOAuth('qwen-oauth', tokens)
        onDone(provider)
        return
      }
      if (data?.error === 'slow_down') {
        interval += 5000
      } else if (data?.error && data.error !== 'authorization_pending') {
        cancelQwenPolling()
        onError(new Error(data.error_description || data.error))
        return
      }
    } catch (error) {
      cancelQwenPolling()
      onError(error instanceof Error ? error : new Error(String(error)))
      return
    }
    const timer = setTimeout(() => void poll(), interval)
    polls.set('qwen', timer)
  }

  const timer = setTimeout(() => void poll(), interval)
  polls.set('qwen', timer)
}

export function cancelQwenPolling(): void {
  const timer = polls.get('qwen')
  if (timer) clearTimeout(timer)
  polls.delete('qwen')
}

export async function refreshQwenOAuth(tokens: OAuthTokens): Promise<OAuthTokens> {
  if (!tokens.refreshToken) throw new Error('Qwen session expired. Sign in again.')
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken,
      client_id: CLIENT_ID
    }).toString()
  })
  if (!response.ok) throw new Error('Qwen session expired. Sign in again.')
  const data = (await response.json()) as any
  const next = parseToken(data)
  return {
    ...next,
    refreshToken: next.refreshToken ?? tokens.refreshToken
  }
}
