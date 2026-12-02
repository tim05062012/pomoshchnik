import { pluginManager } from '../src/main/plugins/manager'
import type { PluginState } from '../src/shared/types'

async function main(): Promise<void> {
  const states: PluginState[] = [
    { id: 'weather', installed: true, enabled: true },
    { id: 'currency', installed: true, enabled: true },
    { id: 'wikipedia', installed: true, enabled: true },
    { id: 'holidays', installed: true, enabled: true }
  ]
  const statuses = await pluginManager.sync(states)
  console.log(
    'plugin statuses:',
    statuses.map((status) => `${status.id}:${status.connected}:${status.toolCount}`)
  )
  if (statuses.some((status) => !status.connected)) {
    throw new Error('Some plugins failed to start')
  }

  const tools = pluginManager.listTools()
  console.log('plugin tools:', tools.map((tool) => tool.exposedName))

  for (const [toolName, args] of [
    ['plugin__weather__get_weather', { city: 'Москва', days: 2 }],
    ['plugin__currency__get_exchange_rates', { currencies: ['USD', 'EUR'] }],
    ['plugin__wikipedia__search_wikipedia', { query: 'Москва', lang: 'ru' }],
    ['plugin__holidays__get_holidays', { country: 'RU', year: new Date().getFullYear() }]
  ] as const) {
    const result = await pluginManager.callTool(toolName, args as Record<string, unknown>)
    console.log(`\n${toolName}: ok=${result.ok}`)
    console.log(result.text.slice(0, 400))
    if (!result.ok) throw new Error(`Plugin tool failed: ${toolName}`)
  }

  await pluginManager.closeAll()
  console.log('\nOK: plugins work')
}

main().catch((error) => {
  console.error('FAIL:', error)
  process.exitCode = 1
})
