import path from 'node:path'
import { mcpManager, testMcpServer } from '../src/main/mcp'
import type { McpServerSettings } from '../src/shared/types'

async function main(): Promise<void> {
  const config: McpServerSettings = {
    id: 'test-server',
    name: 'Тестовый MCP',
    enabled: true,
    transport: 'stdio',
    command: process.execPath,
    args: ['--import', 'tsx', path.join(process.cwd(), 'scripts', 'mcp-test-server.ts')],
    env: {},
    headers: {}
  }

  const tested = await testMcpServer(config)
  console.log('testMcpServer:', tested)
  if (!tested.connected) throw new Error(tested.error ?? 'MCP не подключился')

  mcpManager.setStatusListener((statuses) => {
    console.log(
      'statuses:',
      statuses.map((s) => `${s.name}:${s.connected ? s.toolCount : 0}`).join(', ')
    )
  })
  await mcpManager.sync([config])
  const tools = mcpManager.listTools()
  console.log(
    'tools:',
    tools.map((tool) => `${tool.exposedName} (${tool.originalName})`)
  )
  if (!tools.length) throw new Error('Нет MCP-инструментов')

  const result = await mcpManager.callTool(tools[0].exposedName, { text: 'привет' })
  console.log('callTool:', result)
  if (!result.ok || !result.text.includes('Эхо: привет')) {
    throw new Error('MCP-инструмент вернул неожиданный результат')
  }

  await mcpManager.closeAll()
  console.log('OK: MCP работает')
}

main().catch((error) => {
  console.error('FAIL:', error)
  process.exitCode = 1
})
