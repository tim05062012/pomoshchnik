import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

function textResult(text: string, isError = false): {
  content: Array<{ type: 'text'; text: string }>
  isError?: boolean
} {
  return {
    content: [{ type: 'text', text }],
    ...(isError ? { isError: true } : {})
  }
}

async function getJson(url: string): Promise<any> {
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Pomoshchnik/1.0 (desktop assistant)',
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(20_000)
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

const CITY_ALIASES: Record<string, string> = {
  москва: 'Moscow',
  'санкт-петербург': 'Saint Petersburg',
  петербург: 'Saint Petersburg',
  новосибирск: 'Novosibirsk',
  екатеринбург: 'Yekaterinburg',
  казань: 'Kazan',
  'нижний новгород': 'Nizhny Novgorod',
  челябинск: 'Chelyabinsk',
  самара: 'Samara',
  омск: 'Omsk',
  ростов: 'Rostov-on-Don',
  'ростов-на-дону': 'Rostov-on-Don',
  уфа: 'Ufa',
  красноярск: 'Krasnoyarsk',
  воронеж: 'Voronezh',
  пермь: 'Perm',
  волгоград: 'Volgograd',
  краснодар: 'Krasnodar',
  саратов: 'Saratov',
  тюмень: 'Tyumen',
  сочи: 'Sochi',
  владивосток: 'Vladivostok',
  иркутск: 'Irkutsk',
  хабаровск: 'Khabarovsk',
  мурманск: 'Murmansk',
  калининград: 'Kaliningrad'
}

const TRANSLIT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya'
}

function citySearchName(city: string): string {
  const normalized = city.trim().toLowerCase()
  if (CITY_ALIASES[normalized]) return CITY_ALIASES[normalized]
  if (!/[а-яё]/i.test(city)) return city
  return [...city.toLowerCase()]
    .map((char) => TRANSLIT[char] ?? char)
    .join('')
    .replace(/(^|\s)\S/g, (letter) => letter.toUpperCase())
}

const WEATHER_CODES: Record<number, string> = {
  0: 'clear sky',
  1: 'mainly clear',
  2: 'partly cloudy',
  3: 'overcast',
  45: 'fog',
  48: 'depositing rime fog',
  51: 'light drizzle',
  53: 'moderate drizzle',
  55: 'dense drizzle',
  56: 'light freezing drizzle',
  57: 'dense freezing drizzle',
  61: 'slight rain',
  63: 'moderate rain',
  65: 'heavy rain',
  66: 'light freezing rain',
  67: 'heavy freezing rain',
  71: 'slight snow',
  73: 'moderate snow',
  75: 'heavy snow',
  77: 'snow grains',
  80: 'slight rain showers',
  81: 'moderate rain showers',
  82: 'violent rain showers',
  85: 'slight snow showers',
  86: 'heavy snow showers',
  95: 'thunderstorm',
  96: 'thunderstorm with slight hail',
  99: 'thunderstorm with heavy hail'
}

function createWeatherServer(): McpServer {
  const server = new McpServer({ name: 'weather', version: '1.0.0' })

  server.registerTool(
    'get_weather',
    {
      title: 'Weather',
      description:
        'Get current weather and a daily forecast for a city. Uses Open-Meteo, no API key required.',
      inputSchema: {
        city: z.string().describe('City name, for example "Moscow" or "Berlin"'),
        days: z.number().min(1).max(7).optional().describe('Forecast days, 1-7, default 3')
      }
    },
    async ({ city, days }) => {
      try {
        let geo = await getJson(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
            citySearchName(city)
          )}&count=1&language=en&format=json`
        )
        if (!geo?.results?.length) {
          geo = await getJson(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
              city
            )}&count=1&language=en&format=json`
          )
        }
        const place = geo?.results?.[0]
        if (!place) return textResult(`City not found: ${city}`, true)

        const count = days ?? 3
        const forecast = await getJson(
          `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${
            place.longitude
          }&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=${count}`
        )

        const current = forecast.current
        const daily = forecast.daily
        const lines = [
          `Weather in ${place.name}${place.country ? `, ${place.country}` : ''}:`,
          `Now: ${Math.round(current.temperature_2m)}°C (feels like ${Math.round(
            current.apparent_temperature
          )}°C), ${WEATHER_CODES[current.weather_code] ?? 'unknown conditions'}, ` +
            `humidity ${current.relative_humidity_2m}%, wind ${Math.round(
              current.wind_speed_10m
            )} km/h.`,
          ''
        ]

        for (let i = 0; i < (daily?.time?.length ?? 0); i++) {
          lines.push(
            `${daily.time[i]}: ${WEATHER_CODES[daily.weather_code[i]] ?? 'unknown'}, ` +
              `${Math.round(daily.temperature_2m_min[i])}…${Math.round(
                daily.temperature_2m_max[i]
              )}°C, precipitation ${daily.precipitation_probability_max[i] ?? 0}%.`
          )
        }

        return textResult(lines.join('\n'))
      } catch (error) {
        return textResult(
          `Could not get the weather: ${error instanceof Error ? error.message : String(error)}`,
          true
        )
      }
    }
  )

  return server
}

function createCurrencyServer(): McpServer {
  const server = new McpServer({ name: 'currency', version: '1.0.0' })

  server.registerTool(
    'get_exchange_rates',
    {
      title: 'Exchange rates',
      description:
        'Get official Bank of Russia exchange rates against the ruble. Optionally filter by currency codes.',
      inputSchema: {
        currencies: z
          .array(z.string())
          .optional()
          .describe('Currency codes such as USD, EUR, CNY. Default: main currencies')
      }
    },
    async ({ currencies }) => {
      try {
        const data = await getJson('https://www.cbr-xml-daily.ru/daily_json.js')
        const valute = data?.Valute ?? {}
        const requested = (currencies?.length ? currencies : ['USD', 'EUR', 'CNY', 'GBP', 'JPY'])
          .map((code) => code.toUpperCase())
          .filter((code) => valute[code])

        if (!requested.length) {
          return textResult('No matching currencies found. Available: USD, EUR, CNY, GBP, JPY and more.', true)
        }

        const lines = [`Bank of Russia rates for ${data.Date ?? 'today'} (per nominal):`]
        for (const code of requested) {
          const item = valute[code]
          lines.push(
            `${code} — ${(item.Value / (item.Nominal || 1)).toFixed(4)} RUB (${item.Name})`
          )
        }
        return textResult(lines.join('\n'))
      } catch (error) {
        return textResult(
          `Could not get exchange rates: ${
            error instanceof Error ? error.message : String(error)
          }`,
          true
        )
      }
    }
  )

  return server
}

function createWikipediaServer(): McpServer {
  const server = new McpServer({ name: 'wikipedia', version: '1.0.0' })

  server.registerTool(
    'search_wikipedia',
    {
      title: 'Wikipedia',
      description: 'Search Wikipedia and return a short summary of the best matching article.',
      inputSchema: {
        query: z.string().describe('Search query'),
        lang: z.enum(['ru', 'en']).optional().describe('Wikipedia language, default ru')
      }
    },
    async ({ query, lang }) => {
      try {
        const language = lang ?? 'ru'
        const search = await getJson(
          `https://${language}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
            query
          )}&srlimit=1&format=json&utf8=1`
        )
        const title = search?.query?.search?.[0]?.title
        if (!title) return textResult(`Nothing found on Wikipedia for “${query}”.`, true)

        const extract = await getJson(
          `https://${language}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&titles=${encodeURIComponent(
            title
          )}&format=json&utf8=1`
        )
        const pages = extract?.query?.pages ?? {}
        const page = Object.values(pages)[0] as { extract?: string } | undefined
        const summary = (page?.extract ?? '').split('\n').slice(0, 8).join('\n').trim()
        const url = `https://${language}.wikipedia.org/wiki/${encodeURIComponent(
          title.replace(/ /g, '_')
        )}`

        return textResult(
          `${title}\n${url}\n\n${summary || 'No summary available.'}`
        )
      } catch (error) {
        return textResult(
          `Wikipedia search failed: ${error instanceof Error ? error.message : String(error)}`,
          true
        )
      }
    }
  )

  return server
}

function createHolidaysServer(): McpServer {
  const server = new McpServer({ name: 'holidays', version: '1.0.0' })

  server.registerTool(
    'get_holidays',
    {
      title: 'Public holidays',
      description:
        'Get official public holidays for a country and year. Country is an ISO code such as RU, US, DE, GB, KZ.',
      inputSchema: {
        country: z.string().optional().describe('ISO country code, default RU'),
        year: z.number().optional().describe('Year, default current year')
      }
    },
    async ({ country, year }) => {
      try {
        const code = (country ?? 'RU').toUpperCase()
        const targetYear = year ?? new Date().getFullYear()
        const data = await getJson(
          `https://date.nager.at/api/v3/PublicHolidays/${targetYear}/${code}`
        )
        if (!Array.isArray(data) || !data.length) {
          return textResult(`No holidays found for ${code} in ${targetYear}.`, true)
        }
        const lines = [`Public holidays in ${code}, ${targetYear}:`]
        for (const holiday of data.slice(0, 40)) {
          lines.push(`${holiday.date} — ${holiday.localName ?? holiday.name}`)
        }
        return textResult(lines.join('\n'))
      } catch (error) {
        return textResult(
          `Could not get holidays: ${error instanceof Error ? error.message : String(error)}`,
          true
        )
      }
    }
  )

  return server
}

export function createPluginServer(id: string): McpServer {
  switch (id) {
    case 'weather':
      return createWeatherServer()
    case 'currency':
      return createCurrencyServer()
    case 'wikipedia':
      return createWikipediaServer()
    case 'holidays':
      return createHolidaysServer()
    default:
      throw new Error(`Unknown plugin: ${id}`)
  }
}
