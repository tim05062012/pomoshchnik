import { updateProviderOAuth } from '../settings'
import type { OAuthTokens, ProviderSettings } from '../../shared/types'

const CLIENT_ID = 'opencode'
const CONSOLE_BASE = 'https://opencode.ai/console'
const DEVICE_CODE_URL = `${CONSOLE_BASE}/auth/device/code`
const DEVICE_TOKEN_URL = `${CONSOLE_BASE}/auth/device/token`
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'

export interface OpenCodeDevice {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

export interface OpenCodeWorkspace {
  orgId?: string
  orgName?: string
  email?: string
}

const polls = new Map<string, NodeJS.Timeout>()

async function getJson(
  url: string,
  accessToken: string
): Promise<any> {
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'User-Agent': 'Assistant/1.2'
    },
    signal: AbortSignal.timeout(20_000)
  })
  if (!response.ok) throw new Error(`OpenCode HTTP ${response.status}`)
  return response.json()
}

/**
 * OpenCode OAuth tokens are account-level until an organization is selected.
 * The Console API lists the user's workspaces; the first one (sorted by name
 * and id, like the official CLI does) becomes the x-opencode-org-id header.
 */
export async function fetchOpenCodeWorkspace(
  accessToken: string,
  preferredOrgId?: string
): Promise<OpenCodeWorkspace> {
  const [user, orgs] = await Promise.all([
    getJson(`${CONSOLE_BASE}/api/user`, accessToken).catch(() => null),
    getJson(`${CONSOLE_BASE}/api/orgs`, accessToken).catch(() => null)
  ])
  const list = Array.isArray(orgs)
    ? (orgs as Array<{ id?: string; name?: string }>).filter((item) => typeof item?.id === 'string')
    : []
  const sorted = [...list].sort(
    (a, b) =>
      String(a.name ?? '').localeCompare(String(b.name ?? '')) ||
      String(a.id).localeCompare(String(b.id))
  )
  const selected =
    preferredOrgId ? sorted.find((item) => item.id === preferredOrgId) ?? sorted[0] : sorted[0]
  return {
    orgId: selected?.id,
    orgName: selected?.name,
    email: typeof user?.email === 'string' ? user.email : undefined
  }
}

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
    orgId: typeof data.org_id === 'string' ? data.org_id : previous?.orgId,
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
    body: JSON.stringify({ client_id: CLIENT_ID, supports_org_scope: true })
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
        try {
          const workspace = await fetchOpenCodeWorkspace(tokens.accessToken, tokens.orgId)
          tokens.orgId = workspace.orgId ?? tokens.orgId
          tokens.email = workspace.email ?? tokens.email
        } catch {
          // The workspace is resolved lazily on the first inference request.
        }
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
  const response = await fetch(DEVICE_TOKEN_URL, {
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
  const next = parseTokens(data, tokens)
  if (!next.orgId || !next.email) {
    try {
      const workspace = await fetchOpenCodeWorkspace(next.accessToken, next.orgId)
      next.orgId = workspace.orgId ?? next.orgId
      next.email = workspace.email ?? next.email
    } catch {
      // Keep the existing workspace id if the Console API is temporarily down.
    }
  }
  return next
}
