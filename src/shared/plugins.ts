export interface PluginDefinition {
  id: string
  name: { ru: string; en: string }
  description: { ru: string; en: string }
  icon:
    | 'weather'
    | 'currency'
    | 'wikipedia'
    | 'calendar'
    | 'calculator'
    | 'clock'
    | 'crypto'
    | 'ruler'
    | 'text'
  tools: Array<{ name: string; description: { ru: string; en: string } }>
}

export const PLUGIN_CATALOG: PluginDefinition[] = [
  {
    id: 'weather',
    name: { ru: 'Погода', en: 'Weather' },
    description: {
      ru: 'Текущая погода и прогноз на несколько дней для любого города.',
      en: 'Current weather and a multi-day forecast for any city.'
    },
    icon: 'weather',
    tools: [
      {
        name: 'get_weather',
        description: {
          ru: 'Погода сейчас и прогноз на 1–7 дней',
          en: 'Current weather and a 1–7 day forecast'
        }
      }
    ]
  },
  {
    id: 'currency',
    name: { ru: 'Курсы валют', en: 'Exchange rates' },
    description: {
      ru: 'Официальные курсы валют ЦБ РФ к рублю и другим валютам.',
      en: 'Official exchange rates from the Bank of Russia.'
    },
    icon: 'currency',
    tools: [
      {
        name: 'get_exchange_rates',
        description: {
          ru: 'Курсы валют к рублю',
          en: 'Currency rates against the ruble'
        }
      }
    ]
  },
  {
    id: 'wikipedia',
    name: { ru: 'Википедия', en: 'Wikipedia' },
    description: {
      ru: 'Поиск статей и краткие справки из Википедии на русском и английском.',
      en: 'Search Wikipedia articles and get short summaries in Russian or English.'
    },
    icon: 'wikipedia',
    tools: [
      {
        name: 'search_wikipedia',
        description: {
          ru: 'Найти статью и получить краткое содержание',
          en: 'Find an article and get a summary'
        }
      }
    ]
  },
  {
    id: 'calculator',
    name: { ru: 'Калькулятор', en: 'Calculator' },
    description: {
      ru: 'Вычисления, проценты, корни, тригонометрия и случайные числа.',
      en: 'Arithmetic, roots, trigonometry and random numbers.'
    },
    icon: 'calculator',
    tools: [
      {
        name: 'calculate',
        description: {
          ru: 'Вычислить математическое выражение',
          en: 'Evaluate a math expression'
        }
      },
      {
        name: 'random_number',
        description: {
          ru: 'Случайное число в диапазоне',
          en: 'Random number in a range'
        }
      }
    ]
  },
  {
    id: 'datetime',
    name: { ru: 'Дата и время', en: 'Date and time' },
    description: {
      ru: 'Текущая дата и время в любом часовом поясе, день недели, UTC.',
      en: 'Current date and time in any time zone, weekday and UTC.'
    },
    icon: 'clock',
    tools: [
      {
        name: 'get_current_time',
        description: {
          ru: 'Дата и время в часовом поясе',
          en: 'Date and time in a time zone'
        }
      }
    ]
  },
  {
    id: 'crypto',
    name: { ru: 'Криптовалюты', en: 'Crypto prices' },
    description: {
      ru: 'Курсы биткоина, эфира и других монет к доллару и рублю.',
      en: 'Bitcoin, Ethereum and other coin prices in USD and RUB.'
    },
    icon: 'crypto',
    tools: [
      {
        name: 'get_crypto_price',
        description: {
          ru: 'Курс монет по CoinGecko',
          en: 'Coin prices from CoinGecko'
        }
      }
    ]
  },
  {
    id: 'units',
    name: { ru: 'Конвертер единиц', en: 'Unit converter' },
    description: {
      ru: 'Длина, масса, объём и температура: метры, мили, килограммы, литры, °C/°F/K.',
      en: 'Length, mass, volume and temperature: meters, miles, kilograms, liters, °C/°F/K.'
    },
    icon: 'ruler',
    tools: [
      {
        name: 'convert_units',
        description: {
          ru: 'Перевести значение из одной единицы в другую',
          en: 'Convert a value between units'
        }
      }
    ]
  },
  {
    id: 'texttools',
    name: { ru: 'Текст и утилиты', en: 'Text utilities' },
    description: {
      ru: 'Статистика текста, Base64, UUID и генератор паролей.',
      en: 'Text statistics, Base64, UUID and password generator.'
    },
    icon: 'text',
    tools: [
      {
        name: 'text_stats',
        description: {
          ru: 'Символы, слова, строки, время чтения',
          en: 'Characters, words, lines and reading time'
        }
      },
      {
        name: 'base64',
        description: {
          ru: 'Кодировать или декодировать Base64',
          en: 'Encode or decode Base64'
        }
      },
      {
        name: 'generate_password',
        description: {
          ru: 'Сгенерировать надёжный пароль',
          en: 'Generate a strong password'
        }
      },
      {
        name: 'generate_uuid',
        description: {
          ru: 'Сгенерировать UUID',
          en: 'Generate a UUID'
        }
      }
    ]
  },
  {
    id: 'holidays',
    name: { ru: 'Праздники и выходные', en: 'Holidays' },
    description: {
      ru: 'Официальные праздники и выходные дни в разных странах.',
      en: 'Official public holidays and days off in different countries.'
    },
    icon: 'calendar',
    tools: [
      {
        name: 'get_holidays',
        description: {
          ru: 'Праздники страны за год',
          en: 'Public holidays for a country and year'
        }
      }
    ]
  }
]

export function getPlugin(id: string): PluginDefinition | undefined {
  return PLUGIN_CATALOG.find((plugin) => plugin.id === id)
}
