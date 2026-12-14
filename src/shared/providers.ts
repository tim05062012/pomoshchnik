import type { ProviderPreset, ProviderPresetId } from './types'

const OPENAI_SUBSCRIPTION_MODELS = [
  'gpt-5.6-sol',
  'gpt-5.6-luna',
  'gpt-5.6-terra',
  'gpt-6-astra',
  'gpt-6-sol',
  'gpt-6.1-sol',
  'gpt-6.2-sol'
]

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openai-chatgpt',
    name: 'ChatGPT (подписка)',
    nameEn: 'ChatGPT (subscription)',
    baseUrl: 'https://api.openai.com/v1',
    models: OPENAI_SUBSCRIPTION_MODELS,
    keyUrl: 'https://chatgpt.com',
    hint: 'Вход через ChatGPT Plus/Pro. Без API-ключа.',
    hintEn: 'Sign in with ChatGPT Plus/Pro. No API key required.',
    oauthNote:
      'Неофициальный вход. OpenAI может отклонить его в некоторых странах — тогда используйте API-ключ.',
    oauthNoteEn:
      'Unofficial sign-in. OpenAI may reject it in some countries — use an API key instead.',
    requiresKey: false,
    oauth: 'chatgpt',
    protocol: 'openai'
  },
  {
    id: 'openai',
    name: 'OpenAI (API-ключ)',
    nameEn: 'OpenAI (API key)',
    baseUrl: 'https://api.openai.com/v1',
    models: [
      'gpt-5.6',
      'gpt-5.6-mini',
      'gpt-5.2',
      'gpt-4.1',
      'gpt-4.1-mini',
      'gpt-4o-mini',
      'o4-mini'
    ],
    keyUrl: 'https://platform.openai.com/api-keys',
    topUpUrl: 'https://platform.openai.com/settings/organization/billing/overview',
    hint: 'Ключ начинается с sk-…',
    hintEn: 'The key starts with sk-…',
    requiresKey: true
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1/',
    models: ['claude-opus-4-5', 'claude-sonnet-4-5', 'claude-haiku-4-5'],
    keyUrl: 'https://console.anthropic.com/settings/keys',
    topUpUrl: 'https://console.anthropic.com/settings/billing',
    hint: 'Можно войти через Claude Pro/Max или вставить API-ключ.',
    hintEn: 'Sign in with Claude Pro/Max or paste an API key.',
    oauthNote:
      'Вход использует OAuth Claude Code, требует подписку Claude Pro/Max и может измениться.',
    oauthNoteEn:
      'Sign-in uses Claude Code OAuth, requires a Claude Pro/Max plan and may change.',
    requiresKey: true,
    oauth: 'anthropic',
    protocol: 'anthropic-oauth'
  },
  {
    id: 'qwen-oauth',
    name: 'Qwen (вход по коду)',
    nameEn: 'Qwen (device sign-in)',
    baseUrl: 'https://portal.qwen.ai/v1',
    models: [
      'qwen3-coder-plus',
      'qwen3.5-plus',
      'qwen3-max',
      'qwen3-coder-flash'
    ],
    hint: 'Вход через аккаунт Qwen по коду устройства.',
    hintEn: 'Sign in with your Qwen account using a device code.',
    requiresKey: false,
    oauth: 'qwen',
    protocol: 'openai'
  },
  {
    id: 'qwen',
    name: 'Qwen / DashScope (API-ключ)',
    nameEn: 'Qwen / DashScope (API key)',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    models: [
      'qwen3-max',
      'qwen3-coder-plus',
      'qwen3.5-plus',
      'qwen-plus',
      'qwen-turbo'
    ],
    keyUrl: 'https://bailian.console.aliyun.com/',
    hint: 'Международный DashScope. Для Китая замените base URL на dashscope.aliyuncs.com.',
    hintEn: 'International DashScope. For China, change the base URL to dashscope.aliyuncs.com.',
    requiresKey: true
  },
  {
    id: 'aitunnel',
    name: 'AI Tunnel (рубли, PAYG)',
    nameEn: 'AI Tunnel (RUB, pay-as-you-go)',
    baseUrl: 'https://api.aitunnel.ru/v1',
    models: ['deepseek-v4.1-flash', 'gpt-5.4', 'gpt-5.5', 'claude-sonnet-4.5', 'gemini-2.5-flash'],
    keyUrl: 'https://aitunnel.ru/panel/keys',
    topUpUrl: 'https://aitunnel.ru/panel/purchase',
    hint: 'Один ключ ко всем моделям, оплата в рублях. Пополните баланс от 500 ₽ (карта, СБП), создайте ключ sk-aitunnel-… — VPN не нужен.',
    hintEn:
      'One key for all major models, paid in rubles. Top up from 500 RUB (card or SBP), create a sk-aitunnel-… key — no VPN needed.',
    requiresKey: true
  },
  {
    id: 'provod',
    name: 'provod.ai (рубли, PAYG)',
    nameEn: 'provod.ai (RUB, pay-as-you-go)',
    baseUrl: 'https://api.provod.ai/v1',
    models: ['deepseek-v4.1-flash', 'gpt-5.4', 'claude-sonnet-5', 'gemini-4-neon'],
    keyUrl: 'https://app.provod.ai/register?next=%2Fapi-keys',
    topUpUrl: 'https://app.provod.ai/',
    hint: 'OpenAI-совместимый шлюз с оплатой в рублях за запросы. Создайте API-ключ в кабинете и пополните баланс — VPN не нужен.',
    hintEn:
      'OpenAI-compatible gateway billed in rubles per request. Create an API key in the dashboard and top up the balance — no VPN needed.',
    requiresKey: true
  },
  {
    id: 'yandexgpt',
    name: 'YandexGPT (Yandex AI Studio)',
    nameEn: 'YandexGPT (Yandex AI Studio)',
    baseUrl: 'https://ai.api.cloud.yandex.net/v1',
    models: ['gpt://<folder_id>/yandexgpt-5.1', 'gpt://<folder_id>/yandexgpt-lite'],
    keyUrl: 'https://console.yandex.cloud/',
    topUpUrl: 'https://console.yandex.cloud/billing',
    hint: 'Нужны API-ключ сервисного аккаунта и Folder ID каталога. Укажите Folder ID ниже — модель gpt://<folder_id>/… соберётся сама. Оплата по токенам в Yandex Cloud.',
    hintEn:
      'Requires a service account API key and the catalog Folder ID. Enter the Folder ID below and the gpt://<folder_id>/… model is built automatically. Paid per token in Yandex Cloud.',
    requiresKey: true
  },
  {
    id: 'gigachat-cloud',
    name: 'GigaChat / Cloud.ru (API)',
    nameEn: 'GigaChat via Cloud.ru (API)',
    baseUrl: 'https://foundation-models.api.cloud.ru/v1',
    models: [
      'GigaChat/GigaChat-4-708B-A41',
      'GigaChat/GigaChat-4-37B-A3',
      'GigaChat/GigaChat-3-Pro'
    ],
    keyUrl: 'https://console.cloud.ru/',
    topUpUrl: 'https://cloud.ru/products/evolution-ai-factory/catalog-foundation-models',
    hint: 'GigaChat через OpenAI-совместимый API Cloud.ru. Создайте API-ключ, пополните баланс — оплата по токенам в рублях.',
    hintEn:
      'GigaChat through the OpenAI-compatible Cloud.ru API. Create an API key and top up — paid per token in rubles.',
    requiresKey: true
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyUrl: 'https://platform.deepseek.com/api_keys',
    topUpUrl: 'https://platform.deepseek.com/top_up',
    hint: 'Недорого и хорошо понимает русский. OAuth недоступен — нужен API-ключ.',
    hintEn: 'Affordable and good at Russian. OAuth is not available — use an API key.',
    requiresKey: true
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (много моделей, один ключ)',
    nameEn: 'OpenRouter (many models, one key)',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: [
      'openai/gpt-5.6',
      'anthropic/claude-sonnet-4.5',
      'google/gemini-2.5-flash',
      'deepseek/deepseek-chat-v3.1',
      'qwen/qwen3-coder',
      'x-ai/grok-4'
    ],
    keyUrl: 'https://openrouter.ai/keys',
    topUpUrl: 'https://openrouter.ai/settings/credits',
    hint: 'Удобно: один ключ даёт доступ к десяткам моделей.',
    hintEn: 'Convenient: one key gives access to dozens of models.',
    requiresKey: true
  },
  {
    id: 'openrouter-oauth',
    name: 'OpenRouter (вход без ключа)',
    nameEn: 'OpenRouter (sign-in, no key)',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: [
      'openai/gpt-5.6',
      'anthropic/claude-sonnet-4.5',
      'google/gemini-2.5-flash',
      'deepseek/deepseek-chat-v3.1',
      'qwen/qwen3-coder',
      'x-ai/grok-4'
    ],
    keyUrl: 'https://openrouter.ai/keys',
    topUpUrl: 'https://openrouter.ai/settings/credits',
    hint: 'Вход через аккаунт OpenRouter — ключ создаётся автоматически.',
    hintEn: 'Sign in with your OpenRouter account — the key is created automatically.',
    requiresKey: false,
    oauth: 'openrouter',
    oauthNote: 'Откроется браузер. После входа вернитесь в Assistant.',
    oauthNoteEn: 'A browser window opens. Return to Assistant after signing in.',
    protocol: 'openai'
  },
  {
    id: 'opencode-go',
    name: 'OpenCode Go (подписка)',
    nameEn: 'OpenCode Go (subscription)',
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    models: [
      'kimi-k3',
      'kimi-k3.1-pro',
      'glm-5.3-flash',
      'glm-5.4',
      'deepseek-v4.1-flash',
      'gpt-5.6-luna',
      'gpt-6-luna',
      'claude-haiku-5-5',
      'qwen3.8-max',
      'minimax-m4',
      'mimo-v2.6-pro',
      'grok-4.7'
    ],
    keyUrl: 'https://opencode.ai/auth',
    topUpUrl: 'https://opencode.ai/go',
    hint: 'Подписка OpenCode Go ($10/мес). Войдите через аккаунт OpenCode по коду или вставьте личный API-ключ из OpenCode Console.',
    hintEn:
      'OpenCode Go subscription ($10/month). Sign in with OpenCode using a device code or paste a personal API key from the OpenCode Console.',
    oauthNote:
      'Откроется страница opencode.ai с кодом подтверждения. Введите код в браузере — доступ и лимиты подключатся автоматически.',
    oauthNoteEn:
      'opencode.ai opens with a confirmation code. Enter it in the browser and your subscription connects automatically.',
    requiresKey: true,
    oauth: 'opencode',
    protocol: 'openai'
  },
  {
    id: 'github-copilot',
    name: 'GitHub Copilot (подписка)',
    nameEn: 'GitHub Copilot (subscription)',
    baseUrl: 'https://api.githubcopilot.com',
    models: [
      'gpt-4.1',
      'gpt-4o',
      'claude-3.5-sonnet',
      'claude-sonnet-4',
      'o3-mini',
      'gemini-2.0-flash-001'
    ],
    keyUrl: 'https://github.com/features/copilot',
    hint: 'Вход через GitHub-аккаунт с подпиской Copilot. API-ключ не нужен.',
    hintEn: 'Sign in with a GitHub account that has a Copilot subscription. No API key.',
    requiresKey: false,
    oauth: 'copilot',
    oauthNote: 'Экспериментально: используется OAuth GitHub Copilot.',
    oauthNoteEn: 'Experimental: uses GitHub Copilot OAuth.',
    protocol: 'openai'
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    models: ['gemini-3-pro-preview', 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
    keyUrl: 'https://aistudio.google.com/apikey',
    topUpUrl: 'https://console.cloud.google.com/billing',
    hint: 'Есть бесплатный тариф.',
    hintEn: 'Free tier available.',
    requiresKey: true
  },
  {
    id: 'groq',
    name: 'Groq (очень быстро)',
    nameEn: 'Groq (very fast)',
    baseUrl: 'https://api.groq.com/openai/v1',
    models: [
      'llama-3.3-70b-versatile',
      'openai/gpt-oss-120b',
      'qwen/qwen3-32b',
      'moonshotai/kimi-k2-instruct'
    ],
    keyUrl: 'https://console.groq.com/keys',
    topUpUrl: 'https://console.groq.com/settings/billing',
    requiresKey: true
  },
  {
    id: 'mistral',
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    models: ['mistral-large-latest', 'mistral-medium-latest', 'codestral-latest', 'ministral-8b-latest'],
    keyUrl: 'https://console.mistral.ai/api-keys',
    topUpUrl: 'https://console.mistral.ai/billing/',
    requiresKey: true
  },
  {
    id: 'xai',
    name: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    models: ['grok-4', 'grok-4-fast', 'grok-3', 'grok-code-fast-1'],
    keyUrl: 'https://console.x.ai/team/default/api-keys',
    topUpUrl: 'https://console.x.ai/team/default/billing',
    requiresKey: true
  },
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    models: [
      'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      'Qwen/Qwen3-235B-A22B-Instruct-2507',
      'deepseek-ai/DeepSeek-V3',
      'moonshotai/Kimi-K2-Instruct'
    ],
    keyUrl: 'https://api.together.xyz/settings/api-keys',
    requiresKey: true
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    models: [
      'accounts/fireworks/models/llama-v3p3-70b-instruct',
      'accounts/fireworks/models/deepseek-v3',
      'accounts/fireworks/models/qwen3-235b-a22b'
    ],
    keyUrl: 'https://fireworks.ai/account/api-keys',
    requiresKey: true
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    models: ['llama-3.3-70b', 'qwen-3-32b', 'gpt-oss-120b'],
    keyUrl: 'https://cloud.cerebras.ai/',
    requiresKey: true
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    baseUrl: 'https://api.perplexity.ai',
    models: ['sonar', 'sonar-pro', 'sonar-reasoning', 'sonar-reasoning-pro'],
    keyUrl: 'https://www.perplexity.ai/settings/api',
    requiresKey: true
  },
  {
    id: 'cohere',
    name: 'Cohere',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    models: ['command-a-03-2025', 'command-r-plus', 'command-r'],
    keyUrl: 'https://dashboard.cohere.com/api-keys',
    requiresKey: true
  },
  {
    id: 'moonshot',
    name: 'Moonshot / Kimi',
    baseUrl: 'https://api.moonshot.ai/v1',
    models: ['kimi-k2-0905-preview', 'kimi-k2-turbo-preview', 'moonshot-v1-128k'],
    keyUrl: 'https://platform.moonshot.ai/console/api-keys',
    requiresKey: true
  },
  {
    id: 'zai',
    name: 'Z.ai / GLM',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    models: ['glm-4.6', 'glm-4.5', 'glm-4.5-air'],
    keyUrl: 'https://z.ai/manage-apikey/apikey-list',
    requiresKey: true
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    baseUrl: 'https://api.minimax.io/v1',
    models: ['MiniMax-M2', 'MiniMax-Text-01', 'abab6.5s-chat'],
    keyUrl: 'https://platform.minimax.io/user-center/basic-information/interface-key',
    requiresKey: true
  },
  {
    id: 'nebius',
    name: 'Nebius AI Studio',
    baseUrl: 'https://api.studio.nebius.com/v1',
    models: [
      'meta-llama/Llama-3.3-70B-Instruct',
      'Qwen/Qwen3-235B-A22B',
      'deepseek-ai/DeepSeek-V3'
    ],
    keyUrl: 'https://studio.nebius.com/settings/api-keys',
    requiresKey: true
  },
  {
    id: 'deepinfra',
    name: 'DeepInfra',
    baseUrl: 'https://api.deepinfra.com/v1/openai',
    models: [
      'meta-llama/Llama-3.3-70B-Instruct',
      'deepseek-ai/DeepSeek-V3',
      'Qwen/Qwen3-235B-A22B-Instruct-2507'
    ],
    keyUrl: 'https://deepinfra.com/dash/api_keys',
    requiresKey: true
  },
  {
    id: 'novita',
    name: 'Novita AI',
    baseUrl: 'https://api.novita.ai/v3/openai',
    models: [
      'deepseek/deepseek-v3',
      'qwen/qwen3-235b-a22b',
      'meta-llama/llama-3.3-70b-instruct'
    ],
    keyUrl: 'https://novita.ai/settings/key-management',
    requiresKey: true
  },
  {
    id: 'hyperbolic',
    name: 'Hyperbolic',
    baseUrl: 'https://api.hyperbolic.xyz/v1',
    models: [
      'meta-llama/Llama-3.3-70B-Instruct',
      'Qwen/Qwen3-235B-A22B',
      'deepseek-ai/DeepSeek-V3'
    ],
    keyUrl: 'https://app.hyperbolic.xyz/settings',
    requiresKey: true
  },
  {
    id: 'ollama',
    name: 'Ollama (локально, без ключа)',
    nameEn: 'Ollama (local, no key)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    models: ['qwen2.5:7b', 'llama3.1:8b', 'gemma3:4b'],
    hint: 'Нужно установить Ollama и скачать модель. Работает без интернета.',
    hintEn: 'Install Ollama and download a model. Works offline.',
    requiresKey: false
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (локально)',
    nameEn: 'LM Studio (local)',
    baseUrl: 'http://127.0.0.1:1234/v1',
    models: ['local-model'],
    hint: 'Запустите LM Studio и включите локальный сервер.',
    hintEn: 'Start LM Studio and enable the local server.',
    requiresKey: false
  },
  {
    id: 'custom',
    name: 'Свой сервер (OpenAI-совместимый)',
    nameEn: 'Custom server (OpenAI-compatible)',
    baseUrl: '',
    models: [],
    hint: 'Подойдёт любой API, совместимый с OpenAI: vLLM, PROXY и т. п.',
    hintEn: 'Any OpenAI-compatible API works: vLLM, a proxy, etc.',
    requiresKey: false
  }
]

export function getProviderPreset(id: ProviderPresetId): ProviderPreset {
  return PROVIDER_PRESETS.find((preset) => preset.id === id) ?? PROVIDER_PRESETS[0]
}

export function defaultProviderForPreset(id: ProviderPresetId): {
  presetId: ProviderPresetId
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
  authMethod: 'apiKey' | 'oauth'
} {
  const preset = getProviderPreset(id)
  return {
    presetId: preset.id,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.models[0] ?? '',
    temperature: 0.4,
    authMethod: preset.oauth ? 'oauth' : 'apiKey'
  }
}
