import { app, shell } from 'electron'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { updateProviderOAuth } from '../settings'
import { decodeJwtPayload } from './pkce'
import type { OAuthTokens, ProviderSettings } from '../../shared/types'

const REGISTRATION_CLIENT_ID = 'dynamic_agent_client'
const ISSUER = 'https://auth.openai.com'
const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`
const RESOURCE = 'https://api.openai.com/v1'
const TOKEN_SHARING_SCOPE = 'chatgpt.tokens.use.direct'
const SCOPES = `openid profile email offline_access resource.invoke ${TOKEN_SHARING_SCOPE}`
const USER_AGENT = 'Assistant/1.0'

interface Pending {
  server: Server
  state: string
  reject: (error: Error) => void
}

const pending = new Map<string, Pending>()

function stableHostID(): string {
  try {
    const file = path.join(app.getPath('userData'), 'oauth-host-id')
    if (fs.existsSync(file)) {
      const value = fs.readFileSync(file, 'utf8').trim()
      if (value) return value
    }
    const value = `urn:uuid:${randomUUID()}`
    fs.writeFileSync(file, value, 'utf8')
    return value
  } catch {
    return `urn:uuid:${randomUUID()}`
  }
}

const hostID = stableHostID()

function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url')
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url')
  }
}

function authorizeUrl(
  redirect: string,
  challenge: string,
  state: string,
  nonce: string,
  savedClientId?: string,
  email?: string
): string {
  const params = new URLSearchParams({
    client_id: savedClientId ?? REGISTRATION_CLIENT_ID,
    ...(savedClientId ? {} : { agent_name_hint: 'Assistant' }),
    ext_agent_host_id: hostID,
    ...(email ? { login_hint: email } : {}),
    response_type: 'code',
    redirect_uri: redirect,
    scope: SCOPES,
    resource: RESOURCE,
    state,
    nonce,
    code_challenge_method: 'S256',
    code_challenge: challenge
  })
  return `${AUTHORIZE_URL}?${params}`
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('Missing OAuth callback port'))
        return
      }
      resolve(address.port)
    })
  })
}

async function exchange(
  code: string,
  clientId: string,
  redirect: string,
  verifier: string
): Promise<OAuthTokens> {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
      resource: RESOURCE
    }).toString()
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(
      `ChatGPT OAuth: HTTP ${response.status}${body ? ` — ${body.slice(0, 300)}` : ''}`
    )
  }
  const tokens = (await response.json()) as {
    access_token?: string
    refresh_token?: string
    id_token?: string
    expires_in?: number
    scope?: string
  }
  if (!tokens.access_token) throw new Error('ChatGPT OAuth did not return an access token')
  const scopes = tokens.scope?.split(' ').filter(Boolean) ?? []
  if (!scopes.includes(TOKEN_SHARING_SCOPE)) {
    throw new Error(
      'ChatGPT sign-in finished without token sharing. Sign in again and allow token sharing, or use an OpenAI API key.'
    )
  }
  const claims = tokens.id_token ? decodeJwtPayload(tokens.id_token) : null
  const authClaims = claims?.['https://api.openai.com/auth'] as
    | { chatgpt_account_id?: string }
    | undefined
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : undefined,
    clientId,
    email: typeof claims?.email === 'string' ? claims.email : undefined,
    accountId:
      authClaims?.chatgpt_account_id ??
      (typeof claims?.chatgpt_account_id === 'string'
        ? claims.chatgpt_account_id
        : typeof claims?.sub === 'string'
          ? claims.sub
          : undefined),
    scope: tokens.scope
  }
}

export async function beginChatGptOAuth(
  existing?: OAuthTokens
): Promise<ProviderSettings> {
  const savedClientId = existing?.clientId
  const { verifier, challenge } = pkce()
  const state = randomBytes(24).toString('base64url')
  const nonce = randomBytes(24).toString('base64url')

  const server = createServer()
  const port = await listen(server)
  const redirect = `http://127.0.0.1:${port}/auth/callback`

  let rejectPending: (error: Error) => void = () => undefined
  const result = new Promise<ProviderSettings>((resolve, reject) => {
    rejectPending = reject
    const timer = setTimeout(() => {
      pending.delete('chatgpt')
      server.close()
      reject(new Error('ChatGPT sign-in timed out. Try again.'))
    }, 5 * 60 * 1000)

    server.on('request', (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/auth/callback') {
        response.writeHead(404).end('Not found')
        return
      }
      const error =
        url.searchParams.get('error_description') ?? url.searchParams.get('error')
      const code = url.searchParams.get('code')
      const callbackState = url.searchParams.get('state')
      if (error) {
        response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        response.end('<h1>ChatGPT sign-in cancelled</h1><p>You can close this tab.</p>')
        clearTimeout(timer)
        pending.delete('chatgpt')
        server.close()
        reject(new Error(error))
        return
      }
      if (!code || callbackState !== state) {
        response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        response.end('<h1>Invalid OAuth callback</h1><p>You can close this tab.</p>')
        clearTimeout(timer)
        pending.delete('chatgpt')
        server.close()
        reject(new Error('Invalid OAuth state'))
        return
      }

      const issuedClientId = url.searchParams.get('client_id') ?? savedClientId
      if (!issuedClientId) {
        response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        response.end('<h1>ChatGPT did not return a client ID</h1>')
        clearTimeout(timer)
        pending.delete('chatgpt')
        server.close()
        reject(new Error('ChatGPT sign-in did not return a client ID. Try again.'))
        return
      }

      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      response.end(
        '<h1>Signed in to Assistant</h1><p>You can close this tab and return to the app.</p>'
      )
      clearTimeout(timer)
      pending.delete('chatgpt')
      server.close()

      void exchange(code, issuedClientId, redirect, verifier)
        .then((tokens) => {
          resolve(updateProviderOAuth('openai-chatgpt', tokens))
        })
        .catch(reject)
    })
  })

  pending.set('chatgpt', { server, state, reject: rejectPending })
  const url = authorizeUrl(
    redirect,
    challenge,
    state,
    nonce,
    savedClientId,
    existing?.email
  )
  await shell.openExternal(url)
  return result
}

export function cancelChatGptOAuth(): void {
  const entry = pending.get('chatgpt')
  if (!entry) return
  pending.delete('chatgpt')
  entry.server.close()
  entry.reject(new Error('ChatGPT sign-in cancelled'))
}

export async function refreshChatGptOAuth(tokens: OAuthTokens): Promise<OAuthTokens> {
  if (!tokens.refreshToken || !tokens.clientId) {
    throw new Error('ChatGPT session expired. Sign in again.')
  }
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: tokens.clientId,
      refresh_token: tokens.refreshToken,
      resource: RESOURCE
    }).toString()
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(
      `ChatGPT session expired (HTTP ${response.status}). Sign in again.${
        body ? ` ${body.slice(0, 160)}` : ''
      }`
    )
  }
  const data = (await response.json()) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    scope?: string
  }
  if (!data.access_token) throw new Error('ChatGPT refresh did not return a token')
  return {
    ...tokens,
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? tokens.refreshToken,
    expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
    scope: data.scope ?? tokens.scope
  }
}
