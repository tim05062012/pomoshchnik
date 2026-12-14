import { shell } from 'electron'
import {
  getSettings,
  saveSettings,
  switchProvider,
  updateActiveProviderOAuth
} from '../settings'
import { getProviderPreset } from '../../shared/providers'
import { beginAnthropicOAuth, completeAnthropicOAuth, refreshAnthropicOAuth } from './anthropic'
import { beginChatGptOAuth, cancelChatGptOAuth, refreshChatGptOAuth } from './chatgpt'
import { beginQwenOAuth, cancelQwenPolling, refreshQwenOAuth, startQwenPolling } from './qwen'
import { beginOpenRouterOAuth } from './openrouter'
import {
  beginOpenCodeOAuth,
  cancelOpenCodePolling,
  fetchOpenCodeWorkspace,
  refreshOpenCodeOAuth,
  startOpenCodePolling
} from './opencode'
import {
  beginCopilotOAuth,
  cancelCopilotPolling,
  refreshCopilotOAuth,
  startCopilotPolling
} from './copilot'
import type {
  OAuthProviderId,
  OAuthStartResult,
  OAuthStatus,
  OAuthTokens,
  ProviderPresetId,
  ProviderSettings
} from '../../shared/types'

let statusListener: ((status: OAuthStatus) => void) | null = null
let anthropicPending: { verifier: string; state: string } | null = null
const refreshInFlight = new Map<string, Promise<OAuthTokens>>()

export function setOAuthStatusListener(listener: (status: OAuthStatus) => void): void {
  statusListener = listener
}

function emit(status: OAuthStatus): void {
  statusListener?.(status)
}

export async function startOAuth(presetId: ProviderPresetId): Promise<OAuthStartResult> {
  const preset = getProviderPreset(presetId)
  if (!preset.oauth) {
    return { ok: false, mode: 'error', error: 'OAuth is not available for this provider' }
  }

  switchProvider(presetId)
  const provider = getSettings().provider

  try {
    if (preset.oauth === 'chatgpt') {
      emit({ provider: 'chatgpt', state: 'pending' })
      const updated = await beginChatGptOAuth(provider.oauth)
      emit({
        provider: 'chatgpt',
        state: 'done',
        email: updated.oauth?.email
      })
      return {
        ok: true,
        mode: 'browser',
        email: updated.oauth?.email,
        provider: updated
      }
    }

    if (preset.oauth === 'anthropic') {
      const info = beginAnthropicOAuth()
      anthropicPending = { verifier: info.verifier, state: info.state }
      await shell.openExternal(info.url)
      emit({ provider: 'anthropic', state: 'pending' })
      return {
        ok: true,
        mode: 'manual',
        url: info.url,
        state: info.state
      }
    }

    if (preset.oauth === 'openrouter') {
      emit({ provider: 'openrouter', state: 'pending' })
      const { key } = await beginOpenRouterOAuth()
      const current = getSettings()
      const provider: ProviderSettings = {
        ...current.provider,
        authMethod: 'apiKey',
        apiKey: key,
        oauth: undefined
      }
      saveSettings({
        provider,
        providerProfiles: {
          ...current.providerProfiles,
          [provider.presetId]: provider
        }
      })
      emit({ provider: 'openrouter', state: 'done' })
      return { ok: true, mode: 'browser', provider }
    }

    if (preset.oauth === 'copilot') {
      const device = await beginCopilotOAuth()
      await shell.openExternal(device.verificationUri)
      emit({ provider: 'copilot', state: 'pending' })
      startCopilotPolling(
        device,
        (updated) => {
          emit({
            provider: 'copilot',
            state: 'done',
            email: updated.oauth?.email
          })
        },
        (error) => {
          emit({ provider: 'copilot', state: 'error', error: error.message })
        }
      )
      return {
        ok: true,
        mode: 'device',
        userCode: device.userCode,
        verificationUri: device.verificationUri,
        expiresIn: device.expiresIn
      }
    }

    if (preset.oauth === 'opencode') {
      const device = await beginOpenCodeOAuth()
      await shell.openExternal(device.verificationUri)
      emit({ provider: 'opencode', state: 'pending' })
      startOpenCodePolling(
        device,
        (updated) => {
          emit({
            provider: 'opencode',
            state: 'done',
            email: updated.oauth?.email
          })
        },
        (error) => {
          emit({ provider: 'opencode', state: 'error', error: error.message })
        }
      )
      return {
        ok: true,
        mode: 'device',
        userCode: device.userCode,
        verificationUri: device.verificationUri,
        expiresIn: device.expiresIn
      }
    }

    if (preset.oauth === 'qwen') {
      const device = await beginQwenOAuth()
      await shell.openExternal(device.verificationUri)
      emit({ provider: 'qwen', state: 'pending' })
      startQwenPolling(
        device,
        (updated) => {
          emit({
            provider: 'qwen',
            state: 'done',
            email: updated.oauth?.email
          })
        },
        (error) => {
          emit({ provider: 'qwen', state: 'error', error: error.message })
        }
      )
      return {
        ok: true,
        mode: 'device',
        userCode: device.userCode,
        verificationUri: device.verificationUri,
        expiresIn: device.expiresIn
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    emit({ provider: preset.oauth, state: 'error', error: message })
    return { ok: false, mode: 'error', error: message }
  }

  return { ok: false, mode: 'error', error: 'OAuth is not available' }
}

export async function completeOAuth(
  presetId: ProviderPresetId,
  code: string,
  state?: string
): Promise<OAuthStartResult> {
  const preset = getProviderPreset(presetId)
  if (preset.oauth !== 'anthropic') {
    return { ok: false, mode: 'error', error: 'Manual code entry is only used for Anthropic' }
  }
  if (!anthropicPending) {
    return { ok: false, mode: 'error', error: 'OAuth session expired. Start sign-in again.' }
  }
  try {
    const provider = await completeAnthropicOAuth(
      'anthropic',
      code,
      anthropicPending.verifier,
      state ?? anthropicPending.state
    )
    anthropicPending = null
    emit({
      provider: 'anthropic',
      state: 'done',
      email: provider.oauth?.email
    })
    return { ok: true, mode: 'manual', provider, email: provider.oauth?.email }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    emit({ provider: 'anthropic', state: 'error', error: message })
    return { ok: false, mode: 'error', error: message }
  }
}

export function cancelOAuth(provider: OAuthProviderId): void {
  if (provider === 'chatgpt') cancelChatGptOAuth()
  if (provider === 'qwen') cancelQwenPolling()
  if (provider === 'copilot') cancelCopilotPolling()
  if (provider === 'opencode') cancelOpenCodePolling()
  if (provider === 'anthropic') anthropicPending = null
  emit({ provider, state: 'error', error: 'Sign-in cancelled' })
}

async function refreshTokens(
  presetId: ProviderPresetId,
  tokens: OAuthTokens
): Promise<OAuthTokens> {
  const preset = getProviderPreset(presetId)
  if (preset.oauth === 'chatgpt') return refreshChatGptOAuth(tokens)
  if (preset.oauth === 'anthropic') return refreshAnthropicOAuth(tokens)
  if (preset.oauth === 'qwen') return refreshQwenOAuth(tokens)
  if (preset.oauth === 'copilot') return refreshCopilotOAuth(tokens)
  if (preset.oauth === 'opencode') return refreshOpenCodeOAuth(tokens)
  return tokens
}

export async function ensureOAuthToken(
  provider: ProviderSettings
): Promise<ProviderSettings> {
  if (provider.authMethod !== 'oauth' || !provider.oauth?.accessToken) return provider
  const preset = getProviderPreset(provider.presetId)
  if (preset.oauth === 'opencode' && !provider.oauth.orgId) {
    try {
      const workspace = await fetchOpenCodeWorkspace(
        provider.oauth.accessToken,
        provider.oauth.orgId
      )
      if (workspace.orgId) {
        const tokens: OAuthTokens = {
          ...provider.oauth,
          orgId: workspace.orgId,
          email: workspace.email ?? provider.oauth.email
        }
        const active = getSettings().provider
        if (active.presetId === provider.presetId) {
          return updateActiveProviderOAuth(tokens)
        }
        return { ...provider, oauth: tokens }
      }
    } catch {
      // Fall through: the request will report a clear error if the workspace is still unknown.
    }
  }
  const expires = provider.oauth.expiresAt ?? 0
  if (expires && expires > Date.now() + 90_000) return provider
  if (!provider.oauth.refreshToken) return provider

  let refresh = refreshInFlight.get(provider.presetId)
  if (!refresh) {
    refresh = refreshTokens(provider.presetId, provider.oauth).finally(() => {
      refreshInFlight.delete(provider.presetId)
    })
    refreshInFlight.set(provider.presetId, refresh)
  }
  const tokens = await refresh
  const active = getSettings().provider
  if (active.presetId === provider.presetId) {
    return updateActiveProviderOAuth(tokens)
  }
  return { ...provider, oauth: tokens }
}
