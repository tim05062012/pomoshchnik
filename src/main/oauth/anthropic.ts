import { randomBytes, createHash } from 'node:crypto'
import { updateProviderOAuth } from '../settings'
import type { OAuthTokens, ProviderSettings } from '../../shared/types'

const CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e'
const AUTHORIZE_URL = 'https://claude.ai/oauth/authorize'
const TOKEN_URL = 'https://console.anthropic.com/v1/oauth/token'
const REDIRECT_URI = 'https://console.anthropic.com/oauth/code/callback'
const SCOPES = 'org:create_api_key user:profile user:inference'
const USER_AGENT = 'Assistant/1.0'

function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url')
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url')
  }
}

export function beginAnthropicOAuth(): {
  url: string
  state: string
  verifier: string
} {
  const { verifier, challenge } = pkce()
  const state = randomBytes(24).toString('base64url')
  const params = new URLSearchParams({
    code: 'true',
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state
  })
  return { url: `${AUTHORIZE_URL}?${params}`, state, verifier }
}

async function parseTokenResponse(response: Response): Promise<OAuthTokens> {
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(
      `Anthropic OAuth: HTTP ${response.status}${body ? ` — ${body.slice(0, 300)}` : ''}`
    )
  }
  const data = (await response.json()) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    scope?: string
    account?: { uuid?: string; email?: string }
  }
  if (!data.access_token) throw new Error('Anthropic OAuth did not return an access token')
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
    scope: data.scope,
    accountId: data.account?.uuid,
    email: data.account?.email
  }
}

export async function completeAnthropicOAuth(
  presetId: 'anthropic',
  inputCode: string,
  verifier: string,
  state?: string
): Promise<ProviderSettings> {
  const [code, stateFromCode] = inputCode.trim().split('#')
  if (!code) throw new Error('Authorization code is empty')
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT
    },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
      ...(stateFromCode || state ? { state: stateFromCode || state } : {})
    })
  })
  const tokens = await parseTokenResponse(response)
  return updateProviderOAuth(presetId, tokens)
}

export async function refreshAnthropicOAuth(tokens: OAuthTokens): Promise<OAuthTokens> {
  if (!tokens.refreshToken) throw new Error('Anthropic session expired. Sign in again.')
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT
    },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: CLIENT_ID,
      refresh_token: tokens.refreshToken
    })
  })
  const next = await parseTokenResponse(response)
  return {
    ...next,
    refreshToken: next.refreshToken ?? tokens.refreshToken,
    accountId: next.accountId ?? tokens.accountId,
    email: next.email ?? tokens.email
  }
}
