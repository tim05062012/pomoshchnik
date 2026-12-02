export interface PluginDefinition {
  id: string
  name: { ru: string; en: string }
  description: { ru: string; en: string }
  icon: 'weather' | 'currency' | 'wikipedia' | 'calendar'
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
