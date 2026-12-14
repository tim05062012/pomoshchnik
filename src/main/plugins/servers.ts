import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { randomInt, randomUUID } from 'node:crypto'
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

function evaluateExpression(input: string): number {
  const tokens = input
    .replace(/\s+/g, '')
    .match(/\d+(?:\.\d+)?|\.\d+|[a-zA-Z]+|[+\-*/%^()]/g)
  if (!tokens || !tokens.length) throw new Error('Empty expression')
  let index = 0
  const peek = (): string | undefined => tokens[index]
  const next = (): string => tokens[index++]

  const parseExpression = (): number => {
    let value = parseTerm()
    while (peek() === '+' || peek() === '-') {
      const op = next()
      const right = parseTerm()
      value = op === '+' ? value + right : value - right
    }
    return value
  }
  const parseTerm = (): number => {
    let value = parsePower()
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = next()
      const right = parsePower()
      if ((op === '/' || op === '%') && right === 0) throw new Error('Division by zero')
      value = op === '*' ? value * right : op === '/' ? value / right : value % right
    }
    return value
  }
  const parsePower = (): number => {
    let value = parseUnary()
    if (peek() === '^') {
      next()
      value = Math.pow(value, parsePower())
    }
    return value
  }
  const parseUnary = (): number => {
    if (peek() === '-') {
      next()
      return -parseUnary()
    }
    if (peek() === '+') {
      next()
      return parseUnary()
    }
    return parsePrimary()
  }
  const parsePrimary = (): number => {
    const token = next()
    if (token === undefined) throw new Error('Unexpected end of expression')
    if (token === '(') {
      const value = parseExpression()
      if (next() !== ')') throw new Error('Missing closing parenthesis')
      return value
    }
    if (/^[a-zA-Z]+$/.test(token)) {
      const lower = token.toLowerCase()
      if (lower === 'pi') return Math.PI
      if (lower === 'e') return Math.E
      if (next() !== '(') throw new Error(`Function ${token} needs parentheses`)
      const argument = parseExpression()
      if (next() !== ')') throw new Error('Missing closing parenthesis')
      switch (lower) {
        case 'sqrt':
          return Math.sqrt(argument)
        case 'abs':
          return Math.abs(argument)
        case 'sin':
          return Math.sin(argument)
        case 'cos':
          return Math.cos(argument)
        case 'tan':
          return Math.tan(argument)
        case 'log':
          return Math.log(argument)
        case 'log10':
          return Math.log10(argument)
        case 'round':
          return Math.round(argument)
        case 'floor':
          return Math.floor(argument)
        case 'ceil':
          return Math.ceil(argument)
        default:
          throw new Error(`Unknown function ${token}`)
      }
    }
    const value = Number(token)
    if (!Number.isFinite(value)) throw new Error(`Unknown token ${token}`)
    return value
  }

  const result = parseExpression()
  if (index !== tokens.length) throw new Error('Unexpected token')
  if (!Number.isFinite(result)) throw new Error('Result is not a finite number')
  return result
}

function createCalculatorServer(): McpServer {
  const server = new McpServer({ name: 'calculator', version: '1.0.0' })
  server.registerTool(
    'calculate',
    {
      title: 'Calculator',
      description:
        'Evaluate a math expression. Supports + - * / % ^, parentheses, pi, e, sqrt, abs, sin, cos, tan, log, log10, round, floor, ceil.',
      inputSchema: {
        expression: z.string().describe('Example: (2+3)*4 or sqrt(144)')
      }
    },
    async ({ expression }) => {
      try {
        const result = evaluateExpression(expression)
        return textResult(`${expression.trim()} = ${result}`)
      } catch (error) {
        return textResult(
          `Calculation error: ${error instanceof Error ? error.message : String(error)}`,
          true
        )
      }
    }
  )
  server.registerTool(
    'random_number',
    {
      title: 'Random number',
      description: 'Return a random integer between min and max inclusive.',
      inputSchema: {
        min: z.number().optional().describe('Minimum, default 1'),
        max: z.number().optional().describe('Maximum, default 100')
      }
    },
    async ({ min, max }) => {
      const low = Math.ceil(min ?? 1)
      const high = Math.floor(max ?? 100)
      if (high < low) return textResult('Maximum must be greater than minimum', true)
      return textResult(`Random number: ${randomInt(low, high + 1)}`)
    }
  )
  return server
}

function createDateTimeServer(): McpServer {
  const server = new McpServer({ name: 'datetime', version: '1.0.0' })
  server.registerTool(
    'get_current_time',
    {
      title: 'Current date and time',
      description:
        'Return current date and time. Optional timeZone is an IANA name such as Europe/Moscow or America/New_York.',
      inputSchema: {
        timeZone: z.string().optional().describe('IANA time zone, default system zone')
      }
    },
    async ({ timeZone }) => {
      const now = new Date()
      const zone = timeZone?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone
      try {
        const formatted = new Intl.DateTimeFormat('ru-RU', {
          timeZone: zone,
          dateStyle: 'full',
          timeStyle: 'long'
        }).format(now)
        return textResult(
          `${formatted}\nЧасовой пояс: ${zone}\nUTC: ${now.toISOString()}`
        )
      } catch {
        return textResult(`Unknown time zone: ${zone}`, true)
      }
    }
  )
  return server
}

const COIN_ALIASES: Record<string, string> = {
  btc: 'bitcoin',
  eth: 'ethereum',
  sol: 'solana',
  ton: 'the-open-network',
  xrp: 'ripple',
  ada: 'cardano',
  doge: 'dogecoin',
  usdt: 'tether',
  bnb: 'binancecoin'
}

function createCryptoServer(): McpServer {
  const server = new McpServer({ name: 'crypto', version: '1.0.0' })
  server.registerTool(
    'get_crypto_price',
    {
      title: 'Crypto prices',
      description:
        'Get cryptocurrency prices from CoinGecko. Use ids like bitcoin, ethereum or tickers like btc, eth.',
      inputSchema: {
        coins: z
          .array(z.string())
          .optional()
          .describe('Coins, default bitcoin and ethereum'),
        currencies: z
          .array(z.string())
          .optional()
          .describe('Fiat currencies, default usd and rub')
      }
    },
    async ({ coins, currencies }) => {
      try {
        const ids = (coins?.length ? coins : ['bitcoin', 'ethereum']).map(
          (coin) => COIN_ALIASES[coin.toLowerCase()] ?? coin.toLowerCase()
        )
        const vs = (currencies?.length ? currencies : ['usd', 'rub']).map((code) =>
          code.toLowerCase()
        )
        const data = await getJson(
          `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(
            ','
          )}&vs_currencies=${vs.join(',')}&include_24hr_change=true`
        )
        const lines = ['Crypto prices (CoinGecko):']
        for (const id of ids) {
          const item = data?.[id]
          if (!item) {
            lines.push(`${id}: not found`)
            continue
          }
          const values = vs
            .map((code) => {
              const price = item[code]
              if (price === undefined) return null
              const change = item[`${code}_24h_change`]
              return `${code.toUpperCase()} ${Number(price).toLocaleString('ru-RU', {
                maximumFractionDigits: 8
              })}${change !== undefined ? ` (${Number(change).toFixed(2)}%)` : ''}`
            })
            .filter(Boolean)
          lines.push(`${id}: ${values.join(', ')}`)
        }
        return textResult(lines.join('\n'))
      } catch (error) {
        return textResult(
          `Could not get crypto prices: ${
            error instanceof Error ? error.message : String(error)
          }`,
          true
        )
      }
    }
  )
  return server
}

const LENGTH: Record<string, number> = {
  m: 1,
  km: 1000,
  cm: 0.01,
  mm: 0.001,
  mi: 1609.344,
  mile: 1609.344,
  ft: 0.3048,
  in: 0.0254,
  yd: 0.9144
}
const MASS: Record<string, number> = {
  kg: 1,
  g: 0.001,
  t: 1000,
  lb: 0.45359237,
  oz: 0.028349523125
}
const VOLUME: Record<string, number> = {
  l: 1,
  ml: 0.001,
  m3: 1000,
  gal: 3.785411784,
  cup: 0.2365882365
}

function createUnitsServer(): McpServer {
  const server = new McpServer({ name: 'units', version: '1.0.0' })
  server.registerTool(
    'convert_units',
    {
      title: 'Unit converter',
      description:
        'Convert length (m, km, cm, mm, mi, ft, in, yd), mass (kg, g, t, lb, oz), volume (l, ml, m3, gal, cup) or temperature (c, f, k).',
      inputSchema: {
        value: z.number().describe('Value to convert'),
        from: z.string().describe('Source unit'),
        to: z.string().describe('Target unit')
      }
    },
    async ({ value, from, to }) => {
      const source = from.toLowerCase()
      const target = to.toLowerCase()
      const temperature = ['c', 'f', 'k', '°c', '°f']
      if (temperature.includes(source) || temperature.includes(target)) {
        const celsius =
          source === 'c' || source === '°c'
            ? value
            : source === 'f' || source === '°f'
              ? (value - 32) * (5 / 9)
              : value - 273.15
        const result =
          target === 'c' || target === '°c'
            ? celsius
            : target === 'f' || target === '°f'
              ? celsius * (9 / 5) + 32
              : celsius + 273.15
        return textResult(`${value} ${from} = ${result.toFixed(4)} ${to}`)
      }
      for (const table of [LENGTH, MASS, VOLUME]) {
        if (table[source] && table[target]) {
          const result = (value * table[source]) / table[target]
          return textResult(`${value} ${from} = ${result.toFixed(6)} ${to}`)
        }
      }
      return textResult(`Unsupported units: ${from} → ${to}`, true)
    }
  )
  return server
}

function createTextToolsServer(): McpServer {
  const server = new McpServer({ name: 'texttools', version: '1.0.0' })
  server.registerTool(
    'text_stats',
    {
      title: 'Text statistics',
      description: 'Count characters, words, lines and estimate reading time.',
      inputSchema: { text: z.string().describe('Text to analyse') }
    },
    async ({ text }) => {
      const characters = [...text].length
      const withoutSpaces = text.replace(/\s/g, '').length
      const words = text.trim() ? text.trim().split(/\s+/).length : 0
      const lines = text ? text.split(/\r?\n/).length : 0
      const sentences = text.trim()
        ? text.split(/[.!?…]+/).filter((part) => part.trim()).length
        : 0
      const minutes = Math.max(1, Math.ceil(words / 200))
      return textResult(
        `Символов: ${characters}\nБез пробелов: ${withoutSpaces}\nСлов: ${words}\nСтрок: ${lines}\nПредложений: ${sentences}\nВремя чтения: ~${minutes} мин.`
      )
    }
  )
  server.registerTool(
    'base64',
    {
      title: 'Base64',
      description: 'Encode text to Base64 or decode Base64 back to text.',
      inputSchema: {
        text: z.string().describe('Text or Base64 string'),
        mode: z.enum(['encode', 'decode']).describe('encode or decode')
      }
    },
    async ({ text, mode }) => {
      try {
        if (mode === 'encode') {
          return textResult(Buffer.from(text, 'utf8').toString('base64'))
        }
        return textResult(Buffer.from(text, 'base64').toString('utf8'))
      } catch (error) {
        return textResult(
          `Base64 error: ${error instanceof Error ? error.message : String(error)}`,
          true
        )
      }
    }
  )
  server.registerTool(
    'generate_password',
    {
      title: 'Password generator',
      description: 'Generate a strong random password. The password is not stored anywhere.',
      inputSchema: {
        length: z.number().min(8).max(128).optional().describe('Length, default 20'),
        symbols: z.boolean().optional().describe('Include symbols, default true')
      }
    },
    async ({ length, symbols }) => {
      const size = Math.round(length ?? 20)
      const alphabet =
        'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789' +
        (symbols === false ? '' : '!@#$%^&*()-_=+[]{}:,.?')
      let password = ''
      for (let index = 0; index < size; index++) {
        password += alphabet[randomInt(0, alphabet.length)]
      }
      return textResult(`Пароль (${size} символов): ${password}`)
    }
  )
  server.registerTool(
    'generate_uuid',
    {
      title: 'UUID',
      description: 'Generate a random UUID v4.',
      inputSchema: {}
    },
    async () => textResult(randomUUID())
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
    case 'calculator':
      return createCalculatorServer()
    case 'datetime':
      return createDateTimeServer()
    case 'crypto':
      return createCryptoServer()
    case 'units':
      return createUnitsServer()
    case 'texttools':
      return createTextToolsServer()
    default:
      throw new Error(`Unknown plugin: ${id}`)
  }
}
