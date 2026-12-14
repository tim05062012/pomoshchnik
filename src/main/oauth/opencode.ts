import { updateProviderOAuth } from '../settings'
import type { OAuthTokens, ProviderSettings } from '../../shared/types'

const CLIENT_ID = 'opencode'
const CONSOLE_BASE = 'https://opencode.ai/console'
const DEVICE_CODE_URL = `${CONSOLE_BASE}/auth/device/code`
const DEVICE_TOKEN_URL = `${CONSOLE_BASE}/auth/device/token`
const REFRESH_TOKEN_URL = `${CONSOLE_BASE}/auth/oauth/token`
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'

export interface OpenCodeDevice {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

const polls = new Map<string, NodeJS.Timeout>()

function absoluteUrl(value: string | undefined, fallback: string): string {
  if (!value) return fallback
  try {
    return new URL(value, 'https://opencode.ai').toString()
  } catch {
    return fallback
  }
}

function parseTokens(data: any, previous?: OAuthTokens): OAuthTokens {
  if (!data?.access_token) throw new Error('OpenCode sign-in did not return an access token')
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? previous?.refreshToken,
    expiresAt: data.expires_in ? Date.now() + Number(data.expires_in) * 1000 : undefined,
    email: data.email ?? data.user?.email ?? previous?.email,
    scope: data.scope ?? previous?.scope
  }
}

export async function beginOpenCodeOAuth(): Promise<OpenCodeDevice> {
  const response = await fetch(DEVICE_CODE_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'Assistant/1.2'
    },
    body: JSON.stringify({ client_id: CLIENT_ID })
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(
      `OpenCode sign-in: HTTP ${response.status}${body ? ` — ${body.slice(0, 200)}` : ''}`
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
    throw new Error('OpenCode did not return a device code')
  }
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: absoluteUrl(
      data.verification_uri_complete ?? data.verification_uri,
      'https://opencode.ai/console/device'
    ),
    expiresIn: data.expires_in ?? 600,
    interval: data.interval ?? 5
  }
}

export function startOpenCodePolling(
  device: OpenCodeDevice,
  onDone: (provider: ProviderSettings) => void,
  onError: (error: Error) => void
): void {
  cancelOpenCodePolling()
  const started = Date.now()
  let interval = Math.max(device.interval, 3) * 1000

  const poll = async (): Promise<void> => {
    if (Date.now() - started > device.expiresIn * 1000) {
      cancelOpenCodePolling()
      onError(new Error('OpenCode sign-in code expired. Try again.'))
      return
    }
    try {
      const response = await fetch(DEVICE_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'Assistant/1.2'
        },
        body: JSON.stringify({
          client_id: CLIENT_ID,
          grant_type: DEVICE_GRANT,
          device_code: device.deviceCode
        })
      })
      const data = (await response.json().catch(() => ({}))) as any
      if (response.ok && data.access_token) {
        cancelOpenCodePolling()
        const tokens = parseTokens(data)
        const provider = updateProviderOAuth('opencode-go', tokens)
        onDone(provider)
        return
      }
      if (data?.error === 'slow_down') {
        interval += 5000
      } else if (data?.error && data.error !== 'authorization_pending') {
        cancelOpenCodePolling()
        onError(new Error(data.error_description || data.error))
        return
      }
    } catch (error) {
      cancelOpenCodePolling()
      onError(error instanceof Error ? error : new Error(String(error)))
      return
    }
    const timer = setTimeout(() => void poll(), interval)
    polls.set('opencode', timer)
  }

  const timer = setTimeout(() => void poll(), interval)
  polls.set('opencode', timer)
}

export function cancelOpenCodePolling(): void {
  const timer = polls.get('opencode')
  if (timer) clearTimeout(timer)
  polls.delete('opencode')
}

export async function refreshOpenCodeOAuth(tokens: OAuthTokens): Promise<OAuthTokens> {
  if (!tokens.refreshToken) throw new Error('OpenCode session expired. Sign in again.')
  const response = await fetch(REFRESH_TOKEN_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'Assistant/1.2'
    },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken,
      client_id: CLIENT_ID
    })
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(
      `OpenCode session expired (HTTP ${response.status}). Sign in again.${
        body ? ` ${body.slice(0, 160)}` : ''
      }`
    )
  }
  const data = (await response.json()) as any
  return parseTokens(data, tokens)
}
