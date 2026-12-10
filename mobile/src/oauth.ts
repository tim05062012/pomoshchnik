import { requestForm } from './api'

// Qwen device sign-in: the phone shows a short code, the user approves it on
// chat.qwen.ai, and the app polls for tokens. No redirect or client secret.
const CLIENT_ID = 'f0304373b74a44d2b584a3fb70ca9e56'
const DEVICE_URL = 'https://chat.qwen.ai/api/v1/oauth2/device/code'
const TOKEN_URL = 'https://chat.qwen.ai/api/v1/oauth2/token'
const SCOPE = 'openid profile email model.completion'
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'

export interface QwenDevice {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
  verifier: string
}

export interface QwenTokens {
  accessToken: string
  refreshToken?: string
  expiresAt?: number
}

function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function randomVerifier(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(48))
  return base64url(bytes)
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64url(new Uint8Array(digest))
}

function parseTokens(data: any): QwenTokens {
  if (!data?.access_token) throw new Error('Qwen не вернул токен доступа')
  return {
    accessToken: String(data.access_token),
    refreshToken: data.refresh_token ? String(data.refresh_token) : undefined,
    expiresAt: data.expires_in ? Date.now() + Number(data.expires_in) * 1000 : undefined
  }
}

export async function beginQwenSignIn(): Promise<QwenDevice> {
  const verifier = randomVerifier()
  const challenge = await challengeFor(verifier)
  const response = await requestForm(DEVICE_URL, {
    client_id: CLIENT_ID,
    scope: SCOPE,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  })
  if (!response.ok) {
    throw new Error(`Qwen: HTTP ${response.status}`)
  }
  const data = response.data ?? {}
  if (!data.device_code || !data.user_code) throw new Error('Qwen не вернул код устройства')
  return {
    deviceCode: String(data.device_code),
    userCode: String(data.user_code),
    verificationUri: String(
      data.verification_uri_complete ?? data.verification_uri ?? 'https://chat.qwen.ai'
    ),
    expiresIn: Number(data.expires_in ?? 600),
    interval: Number(data.interval ?? 5),
    verifier
  }
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export async function pollQwenSignIn(
  device: QwenDevice,
  signal: AbortSignal
): Promise<QwenTokens> {
  const started = Date.now()
  let interval = Math.max(device.interval, 3) * 1000
  while (Date.now() - started < device.expiresIn * 1000) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    const response = await requestForm(TOKEN_URL, {
      grant_type: DEVICE_GRANT,
      device_code: device.deviceCode,
      client_id: CLIENT_ID,
      code_verifier: device.verifier
    })
    const data = response.data
    if (response.ok && data?.access_token) return parseTokens(data)
    if (data?.error === 'slow_down') interval += 5000
    else if (data?.error && data.error !== 'authorization_pending') {
      throw new Error(String(data.error_description ?? data.error))
    }
    await delay(interval)
  }
  throw new Error('Код входа Qwen истёк. Попробуйте снова.')
}

export async function refreshQwen(refreshToken: string): Promise<QwenTokens> {
  const response = await requestForm(TOKEN_URL, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: CLIENT_ID
  })
  if (!response.ok) throw new Error('Сессия Qwen истекла. Войдите снова.')
  return parseTokens(response.data)
}
