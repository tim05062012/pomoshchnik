import type { ProviderPreset, ProviderPresetId } from './types'

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'o4-mini'],
    keyUrl: 'https://platform.openai.com/api-keys',
    hint: 'Ключ начинается с sk-…',
    hintEn: 'The key starts with sk-…',
    requiresKey: true
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (много моделей, один ключ)',
    nameEn: 'OpenRouter (many models, one key)',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: [
      'openai/gpt-4.1-mini',
      'anthropic/claude-sonnet-4.5',
      'google/gemini-2.5-flash',
      'deepseek/deepseek-chat-v3-0324'
    ],
    keyUrl: 'https://openrouter.ai/keys',
    hint: 'Удобно: один ключ даёт доступ к десяткам моделей.',
    hintEn: 'Convenient: one key gives access to dozens of models.',
    requiresKey: true
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyUrl: 'https://platform.deepseek.com/api_keys',
    hint: 'Недорого и хорошо понимает русский.',
    hintEn: 'Affordable and good at Russian.',
    requiresKey: true
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    keyUrl: 'https://aistudio.google.com/apikey',
    hint: 'Есть бесплатный тариф.',
    hintEn: 'Free tier available.',
    requiresKey: true
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1/',
    models: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-haiku-4-5'],
    keyUrl: 'https://console.anthropic.com/settings/keys',
    hint: 'Подключается через совместимый API.',
    hintEn: 'Connects through the compatible API.',
    requiresKey: true
  },
  {
    id: 'groq',
    name: 'Groq (очень быстро)',
    nameEn: 'Groq (very fast)',
    baseUrl: 'https://api.groq.com/openai/v1',
    models: ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b'],
    keyUrl: 'https://console.groq.com/keys',
    requiresKey: true
  },
  {
    id: 'mistral',
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    models: ['mistral-large-latest', 'mistral-small-latest'],
    keyUrl: 'https://console.mistral.ai/api-keys',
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
    id: 'custom',
    name: 'Свой сервер (OpenAI-совместимый)',
    nameEn: 'Custom server (OpenAI-compatible)',
    baseUrl: '',
    models: [],
    hint: 'Подойдёт любой API, совместимый с OpenAI: LM Studio, vLLM, PROXY и т. п.',
    hintEn: 'Any OpenAI-compatible API works: LM Studio, vLLM, a proxy, etc.',
    requiresKey: false
  }
]

export function getProviderPreset(id: ProviderPresetId): ProviderPreset {
  return PROVIDER_PRESETS.find((p) => p.id === id) ?? PROVIDER_PRESETS[0]
}
