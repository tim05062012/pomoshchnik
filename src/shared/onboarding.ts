import type { ProviderPresetId } from './types'

export type OnboardingRegion = 'ru' | 'world'

export interface OnboardingOption {
  presetId: ProviderPresetId
  title: string
  titleEn: string
  description: string
  descriptionEn: string
  badge?: string
  badgeEn?: string
  recommended?: boolean
}

export interface OnboardingGroup {
  id: string
  title: string
  titleEn: string
  options: OnboardingOption[]
}

export interface ProviderAdvice {
  steps: string[]
  stepsEn: string[]
  links: Array<{ label: string; labelEn: string; url: string }>
  recommended?: string[]
  recommendedEn?: string[]
}

export const WORLD_GROUPS: OnboardingGroup[] = [
  {
    id: 'subscription',
    title: 'По подписке',
    titleEn: 'Subscription',
    options: [
      {
        presetId: 'openai-chatgpt',
        title: 'ChatGPT Plus / Pro',
        titleEn: 'ChatGPT Plus / Pro',
        description:
          'Только если подписка уже оплачена и у вас есть VPN: вход через аккаунт ChatGPT без API-ключа.',
        descriptionEn:
          'Only if you already pay for ChatGPT Plus/Pro and have a VPN: sign in with your ChatGPT account, no API key.',
        badge: 'Нужна подписка и VPN',
        badgeEn: 'Subscription + VPN required'
      }
    ]
  },
  {
    id: 'payg',
    title: 'Pay-as-you-go — оплата за токены',
    titleEn: 'Pay-as-you-go',
    options: [
      {
        presetId: 'openai',
        title: 'OpenAI API',
        titleEn: 'OpenAI API',
        description:
          'Официальный API-ключ OpenAI. Нужна зарубежная карта и VPN из России; пополнение от $5.',
        descriptionEn:
          'Official OpenAI API key. Needs a foreign card and a VPN from Russia; top up from $5.'
      },
      {
        presetId: 'openrouter-oauth',
        title: 'OpenRouter',
        titleEn: 'OpenRouter',
        description:
          'Сотни моделей по одному ключу. Вход через аккаунт OpenRouter, ключ создаётся автоматически.',
        descriptionEn:
          'Hundreds of models with one key. Sign in with OpenRouter and the key is created automatically.'
      },
      {
        presetId: 'deepseek',
        title: 'DeepSeek',
        titleEn: 'DeepSeek',
        description:
          'Недорогие модели с хорошим русским. Нужен API-ключ и пополнение на platform.deepseek.com.',
        descriptionEn:
          'Affordable models with good Russian. Get an API key and top up on platform.deepseek.com.'
      },
      {
        presetId: 'aitunnel',
        title: 'AI Tunnel',
        titleEn: 'AI Tunnel',
        description:
          'Агрегатор моделей с оплатой в рублях от 500 ₽. Работает без VPN, ключ sk-aitunnel-….',
        descriptionEn:
          'Model aggregator billed in rubles from 500 RUB. Works without a VPN, sk-aitunnel-… key.',
        recommended: true
      },
      {
        presetId: 'provod',
        title: 'provod.ai',
        titleEn: 'provod.ai',
        description:
          'OpenAI-совместимый шлюз с рублёвым балансом: оплата за фактические запросы, без VPN.',
        descriptionEn:
          'OpenAI-compatible gateway with a ruble balance: pay only for actual requests, no VPN.'
      }
    ]
  }
]

export const RU_GROUPS: OnboardingGroup[] = [
  {
    id: 'subscriptions',
    title: 'По подписке — без VPN',
    titleEn: 'Subscription — no VPN',
    options: [
      {
        presetId: 'opencode-go',
        title: 'OpenCode Go',
        titleEn: 'OpenCode Go',
        description:
          'Подписка $10/мес: Kimi, DeepSeek, GLM, Qwen, MiniMax и другие. Вход через аккаунт OpenCode по коду.',
        descriptionEn:
          '$10/month subscription: Kimi, DeepSeek, GLM, Qwen, MiniMax and more. Sign in with OpenCode using a device code.',
        badge: 'Вход через OpenCode',
        badgeEn: 'OpenCode sign-in',
        recommended: true
      },
      {
        presetId: 'github-copilot',
        title: 'GitHub Copilot',
        titleEn: 'GitHub Copilot',
        description:
          'Подписка GitHub Copilot (Pro/Business): GPT, Claude, Gemini. Вход через GitHub по коду.',
        descriptionEn:
          'GitHub Copilot subscription (Pro/Business): GPT, Claude, Gemini. Sign in with GitHub using a device code.'
      }
    ]
  },
  {
    id: 'russian',
    title: 'Русские нейросети — оплата за токены',
    titleEn: 'Russian AI models — pay per token',
    options: [
      {
        presetId: 'yandexgpt',
        title: 'YandexGPT',
        titleEn: 'YandexGPT',
        description:
          'Yandex AI Studio: API-ключ сервисного аккаунта и Folder ID. Оплата в рублях в Yandex Cloud, без VPN.',
        descriptionEn:
          'Yandex AI Studio: service account API key and Folder ID. Billed in rubles in Yandex Cloud, no VPN.'
      },
      {
        presetId: 'gigachat-cloud',
        title: 'GigaChat',
        titleEn: 'GigaChat',
        description:
          'GigaChat через OpenAI-совместимый API Cloud.ru. API-ключ и баланс в Cloud.ru, оплата по токенам.',
        descriptionEn:
          'GigaChat through the OpenAI-compatible Cloud.ru API. API key and balance in Cloud.ru, paid per token.'
      }
    ]
  },
  {
    id: 'intermediaries',
    title: 'Посредники — рубли, без VPN',
    titleEn: 'Intermediaries — rubles, no VPN',
    options: [
      {
        presetId: 'aitunnel',
        title: 'AI Tunnel',
        titleEn: 'AI Tunnel',
        description:
          'Один ключ ко всем моделям: GPT, Claude, Gemini, DeepSeek, Qwen. Пополнение от 500 ₽ картой или СБП.',
        descriptionEn:
          'One key for all major models: GPT, Claude, Gemini, DeepSeek, Qwen. Top up from 500 RUB by card or SBP.',
        recommended: true
      },
      {
        presetId: 'provod',
        title: 'provod.ai',
        titleEn: 'provod.ai',
        description:
          'OpenAI-совместимый API с оплатой в рублях за запросы и единым балансом.',
        descriptionEn:
          'OpenAI-compatible API billed in rubles per request with a single balance.'
      },
      {
        presetId: 'openrouter-oauth',
        title: 'OpenRouter',
        titleEn: 'OpenRouter',
        description:
          'Много моделей, вход через аккаунт. Для пополнения может понадобиться зарубежная карта или посредник.',
        descriptionEn:
          'Many models, account sign-in. Topping up may require a foreign card or an intermediary.'
      }
    ]
  },
  {
    id: 'direct',
    title: 'Напрямую — нужен VPN или зарубежная карта',
    titleEn: 'Direct — VPN or foreign card required',
    options: [
      {
        presetId: 'openai',
        title: 'OpenAI API',
        titleEn: 'OpenAI API',
        description: 'Официальный API-ключ OpenAI, оплата в долларах.',
        descriptionEn: 'Official OpenAI API key, billed in US dollars.'
      },
      {
        presetId: 'deepseek',
        title: 'DeepSeek',
        titleEn: 'DeepSeek',
        description: 'API-ключ с platform.deepseek.com, недорогие модели.',
        descriptionEn: 'API key from platform.deepseek.com, affordable models.'
      },
      {
        presetId: 'gemini',
        title: 'Google Gemini',
        titleEn: 'Google Gemini',
        description: 'API-ключ Google AI Studio, есть бесплатный тариф.',
        descriptionEn: 'Google AI Studio API key, free tier available.'
      }
    ]
  }
]

export const PROVIDER_ADVICE: Partial<Record<ProviderPresetId, ProviderAdvice>> = {
  'openai-chatgpt': {
    steps: [
      'Нужна уже оплаченная подписка ChatGPT Plus или Pro — Assistant не продаёт подписку.',
      'Если вы в России, включите VPN: OpenAI не пускает вход из РФ.',
      'Нажмите «Войти через ChatGPT» и разрешите доступ в браузере.',
      'Если вход отклоняется, выберите PAYG-вариант: AI Tunnel, Provod AI, OpenRouter или API-ключ OpenAI.'
    ],
    stepsEn: [
      'Requires an active ChatGPT Plus or Pro subscription — Assistant does not sell subscriptions.',
      'If you are in Russia, turn on a VPN: OpenAI blocks sign-in from Russia.',
      'Click “Sign in with ChatGPT” and allow access in the browser.',
      'If sign-in is rejected, pick a PAYG option: AI Tunnel, Provod AI, OpenRouter or an OpenAI API key.'
    ],
    links: [{ label: 'ChatGPT', labelEn: 'ChatGPT', url: 'https://chatgpt.com' }]
  },
  openai: {
    steps: [
      'Создайте API-ключ на platform.openai.com → API keys.',
      'Пополните баланс в Billing (от $5). Из России нужны VPN и зарубежная карта.',
      'Вставьте ключ sk-… и выберите модель кнопкой «Список».'
    ],
    stepsEn: [
      'Create an API key on platform.openai.com → API keys.',
      'Top up in Billing (from $5). From Russia you need a VPN and a foreign card.',
      'Paste the sk-… key and load models with the “List” button.'
    ],
    links: [
      { label: 'Ключи OpenAI', labelEn: 'OpenAI keys', url: 'https://platform.openai.com/api-keys' },
      {
        label: 'Биллинг OpenAI',
        labelEn: 'OpenAI billing',
        url: 'https://platform.openai.com/settings/organization/billing/overview'
      }
    ]
  },
  'openrouter-oauth': {
    steps: [
      'Нажмите «Войти через OpenRouter» — откроется браузер, после входа ключ создастся сам.',
      'Пополните баланс в кабинете OpenRouter (нужна карта, поддерживающая международные платежи).',
      'Выберите модель из списка или нажмите «Список».'
    ],
    stepsEn: [
      'Click “Sign in with OpenRouter” — the browser opens and the key is created automatically.',
      'Top up your OpenRouter balance (a card supporting international payments is required).',
      'Pick a model from the list or click “List”.'
    ],
    links: [
      { label: 'OpenRouter', labelEn: 'OpenRouter', url: 'https://openrouter.ai' },
      { label: 'Баланс OpenRouter', labelEn: 'OpenRouter balance', url: 'https://openrouter.ai/settings/credits' }
    ]
  },
  openrouter: {
    steps: [
      'Создайте API-ключ в OpenRouter → Keys.',
      'Пополните баланс в OpenRouter → Credits.',
      'Вставьте ключ и выберите модель кнопкой «Список».'
    ],
    stepsEn: [
      'Create an API key in OpenRouter → Keys.',
      'Top up your balance in OpenRouter → Credits.',
      'Paste the key and load models with the “List” button.'
    ],
    links: [
      { label: 'Ключи OpenRouter', labelEn: 'OpenRouter keys', url: 'https://openrouter.ai/keys' },
      {
        label: 'Баланс OpenRouter',
        labelEn: 'OpenRouter credits',
        url: 'https://openrouter.ai/settings/credits'
      }
    ]
  },
  'opencode-go': {
    steps: [
      'Оформите подписку OpenCode Go ($10/мес) на opencode.ai.',
      'Нажмите «Войти через OpenCode» — приложение покажет код подтверждения.',
      'Введите код на открывшейся странице opencode.ai. Доступ и лимиты подключатся автоматически.',
      'Кнопка «Проверить лимиты» покажет расход по 5-часовому, недельному и месячному окну.',
      'Можно вместо входа вставить личный API-ключ из OpenCode Console — переключатель «API-ключ».'
    ],
    stepsEn: [
      'Subscribe to OpenCode Go ($10/month) on opencode.ai.',
      'Click “Sign in with OpenCode” — the app shows a confirmation code.',
      'Enter the code on the opencode.ai page that opens. Access and limits connect automatically.',
      'The “Check limits” button shows usage for the 5-hour, weekly and monthly windows.',
      'Alternatively paste a personal API key from the OpenCode Console using the “API key” switch.'
    ],
    links: [
      { label: 'OpenCode Console', labelEn: 'OpenCode Console', url: 'https://opencode.ai/console' },
      { label: 'OpenCode Go', labelEn: 'OpenCode Go', url: 'https://opencode.ai/go' }
    ],
    recommended: [
      'Модели Kimi, DeepSeek, GLM, Qwen хорошо работают с инструментами агента.',
      'Температура 0.4, окно контекста — автоматически.'
    ],
    recommendedEn: [
      'Kimi, DeepSeek, GLM and Qwen models work well with the agent tools.',
      'Temperature 0.4, context window set to automatic.'
    ]
  },
  'github-copilot': {
    steps: [
      'Нужна активная подписка GitHub Copilot (Pro, Business или Enterprise).',
      'Нажмите «Войти через GitHub Copilot» и введите код на github.com/login/device.',
      'После подтверждения токен сохранится автоматически.'
    ],
    stepsEn: [
      'Requires an active GitHub Copilot subscription (Pro, Business or Enterprise).',
      'Click “Sign in with GitHub Copilot” and enter the code on github.com/login/device.',
      'After confirmation the token is saved automatically.'
    ],
    links: [
      {
        label: 'GitHub Copilot',
        labelEn: 'GitHub Copilot',
        url: 'https://github.com/features/copilot'
      }
    ]
  },
  yandexgpt: {
    steps: [
      'Войдите в Yandex Cloud / AI Studio и создайте платёжный аккаунт. Обычная подписка в приложении не заменяет API-ключ.',
      'Создайте сервисный аккаунт с ролью ai.languageModels.user и выпустите API-ключ.',
      'Скопируйте Folder ID каталога и вставьте его в поле «Folder ID» ниже.',
      'Оплата — по токенам в биллинге Yandex Cloud, в рублях.'
    ],
    stepsEn: [
      'Sign in to Yandex Cloud / AI Studio and create a billing account. A regular in-app subscription does not replace an API key.',
      'Create a service account with the ai.languageModels.user role and issue an API key.',
      'Copy the catalog Folder ID and paste it into the “Folder ID” field below.',
      'Billed per token in Yandex Cloud billing, in rubles.'
    ],
    links: [
      { label: 'Yandex AI Studio', labelEn: 'Yandex AI Studio', url: 'https://aistudio.yandex.ru/' },
      {
        label: 'Биллинг Yandex Cloud',
        labelEn: 'Yandex Cloud billing',
        url: 'https://console.yandex.cloud/billing'
      }
    ],
    recommended: ['Модель yandexgpt-5.1 — основная, yandexgpt-lite — дешевле.'],
    recommendedEn: ['yandexgpt-5.1 is the main model, yandexgpt-lite is cheaper.']
  },
  'gigachat-cloud': {
    steps: [
      'Зарегистрируйтесь в Cloud.ru и откройте Foundation Models. Подписка GigaChat Pro в приложении не заменяет API-ключ.',
      'Создайте API-ключ в консоли Cloud.ru.',
      'Пополните баланс — оплата по токенам в рублях.',
      'GigaChat доступен через OpenAI-совместимый API https://foundation-models.api.cloud.ru/v1.'
    ],
    stepsEn: [
      'Register in Cloud.ru and open Foundation Models. A GigaChat Pro subscription in the app does not replace an API key.',
      'Create an API key in the Cloud.ru console.',
      'Top up the balance — billed per token in rubles.',
      'GigaChat is available through the OpenAI-compatible API https://foundation-models.api.cloud.ru/v1.'
    ],
    links: [
      {
        label: 'Cloud.ru Foundation Models',
        labelEn: 'Cloud.ru Foundation Models',
        url: 'https://cloud.ru/products/evolution-ai-factory/catalog-foundation-models'
      },
      { label: 'Консоль Cloud.ru', labelEn: 'Cloud.ru console', url: 'https://console.cloud.ru/' }
    ],
    recommended: ['GigaChat-4 и GigaChat-3-Pro — русскоязычные модели с сильным пониманием контекста.'],
    recommendedEn: ['GigaChat-4 and GigaChat-3-Pro are Russian-first models with strong context understanding.']
  },
  aitunnel: {
    steps: [
      'Зарегистрируйтесь на aitunnel.ru и пополните баланс от 500 ₽ картой или через СБП. VPN не нужен.',
      'Создайте ключ в разделе «Ключи» — он начинается с sk-aitunnel-….',
      'Вставьте ключ сюда: base URL https://api.aitunnel.ru/v1 уже подставлен.',
      'Если основной адрес блокируется у провайдера, в «Дополнительно» замените base URL на https://ru-api.aitunnel.ru/v1.'
    ],
    stepsEn: [
      'Register on aitunnel.ru and top up from 500 RUB by card or SBP. No VPN needed.',
      'Create a key in the “Keys” section — it starts with sk-aitunnel-….',
      'Paste the key here: base URL https://api.aitunnel.ru/v1 is already filled in.',
      'If your ISP blocks the main host, change the base URL in “Advanced” to https://ru-api.aitunnel.ru/v1.'
    ],
    links: [
      { label: 'Пополнить AI Tunnel', labelEn: 'Top up AI Tunnel', url: 'https://aitunnel.ru/panel/purchase' },
      { label: 'Ключи AI Tunnel', labelEn: 'AI Tunnel keys', url: 'https://aitunnel.ru/panel/keys' }
    ],
    recommended: [
      'Один ключ открывает GPT, Claude, Gemini, DeepSeek и Qwen — модель можно менять в шапке.',
      'Температура 0.4, окно контекста — автоматически.'
    ],
    recommendedEn: [
      'One key unlocks GPT, Claude, Gemini, DeepSeek and Qwen — switch models from the header.',
      'Temperature 0.4, context window set to automatic.'
    ]
  },
  provod: {
    steps: [
      'Зарегистрируйтесь на provod.ai и создайте API-ключ в кабинете (раздел API-ключей).',
      'Пополните рублёвый баланс — оплата за фактические запросы, VPN не нужен.',
      'Вставьте ключ сюда: base URL https://api.provod.ai/v1 уже подставлен.',
      'Модели можно загрузить кнопкой «Список» или выбрать из подсказки.'
    ],
    stepsEn: [
      'Register on provod.ai and create an API key in the dashboard (API keys section).',
      'Top up the ruble balance — you pay for actual requests, no VPN needed.',
      'Paste the key here: base URL https://api.provod.ai/v1 is already filled in.',
      'Load models with the “List” button or pick one from the suggestions.'
    ],
    links: [
      {
        label: 'Ключи provod.ai',
        labelEn: 'provod.ai API keys',
        url: 'https://app.provod.ai/register?next=%2Fapi-keys'
      },
      { label: 'Кабинет provod.ai', labelEn: 'provod.ai dashboard', url: 'https://app.provod.ai/' }
    ],
    recommended: [
      'Проверьте модель кнопкой «Список»: доступные модели и цены меняются.',
      'Температура 0.4, окно контекста — автоматически.'
    ],
    recommendedEn: [
      'Check models with the “List” button: available models and prices change.',
      'Temperature 0.4, context window set to automatic.'
    ]
  },
  deepseek: {
    steps: [
      'Зарегистрируйтесь на platform.deepseek.com.',
      'Пополните баланс в Billing и создайте API-ключ в API Keys.',
      'Вставьте ключ и выберите deepseek-chat или deepseek-reasoner.'
    ],
    stepsEn: [
      'Register on platform.deepseek.com.',
      'Top up in Billing and create an API key in API Keys.',
      'Paste the key and pick deepseek-chat or deepseek-reasoner.'
    ],
    links: [
      {
        label: 'Ключи DeepSeek',
        labelEn: 'DeepSeek keys',
        url: 'https://platform.deepseek.com/api_keys'
      },
      { label: 'Пополнить DeepSeek', labelEn: 'Top up DeepSeek', url: 'https://platform.deepseek.com/top_up' }
    ]
  },
  gemini: {
    steps: [
      'Откройте Google AI Studio и создайте API-ключ.',
      'Есть бесплатный тариф; для лимитов выше пополните биллинг Google Cloud.',
      'Вставьте ключ и выберите модель gemini-2.5-flash или gemini-2.5-pro.'
    ],
    stepsEn: [
      'Open Google AI Studio and create an API key.',
      'A free tier is available; top up Google Cloud billing for higher limits.',
      'Paste the key and pick gemini-2.5-flash or gemini-2.5-pro.'
    ],
    links: [
      { label: 'Google AI Studio', labelEn: 'Google AI Studio', url: 'https://aistudio.google.com/apikey' }
    ]
  },
  custom: {
    steps: [
      'Подойдёт любой OpenAI-совместимый сервер: AI Tunnel, Provod AI, OpenRouter, vLLM или локальный прокси.',
      'AI Tunnel: base URL https://api.aitunnel.ru/v1, ключ sk-aitunnel-…, пополнение от 500 ₽ картой или СБП.',
      'Provod AI: base URL https://api.provod.ai/v1, ключ sk_…, рублёвый баланс в кабинете.',
      'Укажите base URL с /v1 на конце и нажмите «Список», чтобы загрузить модели.'
    ],
    stepsEn: [
      'Any OpenAI-compatible server works: AI Tunnel, Provod AI, OpenRouter, vLLM or a local proxy.',
      'AI Tunnel: base URL https://api.aitunnel.ru/v1, sk-aitunnel-… key, top up from 500 RUB by card or SBP.',
      'Provod AI: base URL https://api.provod.ai/v1, sk_… key, ruble balance in the dashboard.',
      'Use a base URL ending with /v1 and click “List” to load models.'
    ],
    links: [
      { label: 'AI Tunnel', labelEn: 'AI Tunnel', url: 'https://aitunnel.ru/' },
      { label: 'Provod AI', labelEn: 'Provod AI', url: 'https://provod.ai/' }
    ],
    recommended: [
      'Для AI Tunnel: https://api.aitunnel.ru/v1, ключ sk-aitunnel-…',
      'Для Provod AI: https://api.provod.ai/v1, ключ sk_…'
    ],
    recommendedEn: [
      'AI Tunnel: https://api.aitunnel.ru/v1, sk-aitunnel-… key',
      'Provod AI: https://api.provod.ai/v1, sk_… key'
    ]
  }
}

export function getProviderAdvice(presetId: ProviderPresetId): ProviderAdvice | undefined {
  return PROVIDER_ADVICE[presetId]
}
