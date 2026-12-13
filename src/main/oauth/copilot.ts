import { updateProviderOAuth } from '../settings'
import type { OAuthTokens, ProviderSettings } from '../../shared/types'

const CLIENT_ID = 'Iv1.b507a08c87ecfe98'
const DEVICE_URL = 'https://github.com/login/device/code'
const TOKEN_URL = 'https://github.com/login/oauth/access_token'
const COPILOT_URL = 'https://api.github.com/copilot_internal/v2/token'
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'

export interface CopilotDevice {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

const polls = new Map<string, NodeJS.Timeout>()

function copilotHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Editor-Version': 'vscode/1.95.0',
    'Copilot-Integration-Id': 'vscode-chat',
    'User-Agent': 'GitHubCopilotChat/0.26.7',
    Accept: 'application/json'
  }
}

async function exchangeCopilot(githubToken: string): Promise<OAuthTokens> {
  const response = await fetch(COPILOT_URL, {
    headers: copilotHeaders(githubToken)
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(
      `Copilot: HTTP ${response.status}${body ? ` — ${body.slice(0, 200)}` : ''}`
    )
  }
  const data = (await response.json()) as { token?: string; expires_at?: number }
  if (!data.token) throw new Error('Copilot did not return a token')
  return {
    accessToken: data.token,
    refreshToken: githubToken,
    expiresAt: data.expires_at ? data.expires_at * 1000 : undefined
  }
}

export async function beginCopilotOAuth(): Promise<CopilotDevice> {
  const response = await fetch(DEVICE_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'Assistant'
    },
    body: JSON.stringify({ client_id: CLIENT_ID, scope: 'read:user' })
  })
  if (!response.ok) throw new Error(`GitHub device code: HTTP ${response.status}`)
  const data = (await response.json()) as {
    device_code?: string
    user_code?: string
    verification_uri?: string
    expires_in?: number
    interval?: number
  }
  if (!data.device_code || !data.user_code) {
    throw new Error('GitHub did not return a device code')
  }
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri ?? 'https://github.com/login/device',
    expiresIn: data.expires_in ?? 900,
    interval: data.interval ?? 5
  }
}

export function startCopilotPolling(
  device: CopilotDevice,
  onDone: (provider: ProviderSettings) => void,
  onError: (error: Error) => void
): void {
  cancelCopilotPolling()
  const started = Date.now()
  let interval = Math.max(device.interval, 5) * 1000

  const poll = async (): Promise<void> => {
    if (Date.now() - started > device.expiresIn * 1000) {
      cancelCopilotPolling()
      onError(new Error('GitHub sign-in code expired. Try again.'))
      return
    }
    try {
      const response = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'Assistant'
        },
        body: JSON.stringify({
          client_id: CLIENT_ID,
          device_code: device.deviceCode,
          grant_type: DEVICE_GRANT
        })
      })
      const data = (await response.json().catch(() => ({}))) as {
        access_token?: string
        error?: string
        error_description?: string
        interval?: number
      }
      if (response.ok && data.access_token) {
        cancelCopilotPolling()
        const tokens = await exchangeCopilot(data.access_token)
        const provider = updateProviderOAuth('github-copilot', tokens)
        onDone(provider)
        return
      }
      if (data.error === 'slow_down') {
        interval += 5000
      } else if (data.error && data.error !== 'authorization_pending') {
        cancelCopilotPolling()
        onError(new Error(data.error_description || data.error))
        return
      }
    } catch (error) {
      cancelCopilotPolling()
      onError(error instanceof Error ? error : new Error(String(error)))
      return
    }
    const timer = setTimeout(() => void poll(), interval)
    polls.set('copilot', timer)
  }

  const timer = setTimeout(() => void poll(), interval)
  polls.set('copilot', timer)
}

export function cancelCopilotPolling(): void {
  const timer = polls.get('copilot')
  if (timer) clearTimeout(timer)
  polls.delete('copilot')
}

export async function refreshCopilotOAuth(tokens: OAuthTokens): Promise<OAuthTokens> {
  if (!tokens.refreshToken) throw new Error('Copilot session expired. Sign in again.')
  const next = await exchangeCopilot(tokens.refreshToken)
  return { ...next, refreshToken: tokens.refreshToken }
}
