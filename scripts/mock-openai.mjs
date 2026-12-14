import http from 'node:http'

const PORT = Number(process.env.MOCK_PORT || 18080)

function sendEvent(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`)
}

function chunk(delta, finishReason = null) {
  return {
    id: 'chatcmpl-mock',
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finishReason }]
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function textOf(message) {
  if (typeof message?.content === 'string') return message.content
  if (Array.isArray(message?.content)) {
    return message.content.map((part) => part?.text ?? '').join(' ')
  }
  return ''
}

function buildToolCall(text) {
  if (/empty after tool|пустой ответ/i.test(text)) {
    return {
      name: 'get_current_datetime',
      args: {}
    }
  }
  if (/allowed dangerous|разрешённ.*опасн/i.test(text)) {
    return {
      name: 'run_command',
      args: { command: 'taskkill /f /im definitely-not-running.exe' }
    }
  }
  if (/dangerous command|опасн.*команд/i.test(text)) {
    return {
      name: 'run_command',
      args: { command: 'shutdown /s /t 0' }
    }
  }
  if (/\b(run|execute)\b.*\bcommand\b|выполни.*команд/i.test(text)) {
    return {
      name: 'run_command',
      args: { command: 'echo assistant-command-ok' }
    }
  }
  if (/плагин/i.test(text) && /установ|install/i.test(text)) {
    return {
      name: 'manage_plugins',
      args: { action: 'install', id: 'weather' }
    }
  }
  if (/\bmcp\b/i.test(text) && /добав|add/i.test(text)) {
    return {
      name: 'manage_mcp',
      args: {
        action: 'add',
        name: 'Test MCP',
        transport: 'stdio',
        command: 'node',
        args: ['-e', 'process.exit(0)'],
        enabled: false
      }
    }
  }
  if (/прочитай|прочти|read/i.test(text) && /pdf/i.test(text)) {
    return {
      name: 'read_file',
      args: { path: 'Проверка PDF.pdf' }
    }
  }
  if (/\bpdf\b/i.test(text)) {
    return {
      name: 'create_pdf',
      args: {
        path: 'Проверка PDF.pdf',
        title: 'Проверка PDF',
        content:
          '# Проверка PDF\n\nЭто PDF с русским текстом, созданный помощником.\n\n## Список\n\n- Первый пункт\n- Второй пункт\n- Третий пункт\n\n**Жирный текст** и обычный.'
      }
    }
  }
  if (/презентац|слайд/i.test(text)) {
    return {
      name: 'create_presentation',
      args: {
        path: 'Проверка презентации.pptx',
        title: 'Проверка презентации',
        subtitle: 'Тест приложения',
        slides: [
          {
            title: 'Первый слайд',
            bullets: ['Приложение работает', 'Инструменты вызываются', 'Файлы создаются'],
            notes: 'Это тестовые заметки'
          },
          { title: 'Второй раздел' }
        ]
      }
    }
  }
  if (/таблиц|excel/i.test(text)) {
    return {
      name: 'create_spreadsheet',
      args: {
        path: 'Проверка таблицы.xlsx',
        sheets: [
          {
            name: 'Проверка',
            rows: [
              ['Пункт', 'Значение'],
              ['Работает', 1],
              ['Отлично', 2]
            ]
          }
        ]
      }
    }
  }
  return {
    name: 'create_document',
    args: {
      path: 'Тест от помощника.docx',
      title: 'Тест от помощника',
      content:
        '# Привет!\n\nЭто документ, созданный приложением «Помощник» в тестовом режиме.\n\n## Что проверяем\n\n- Вызов инструментов\n- Создание файлов\n- Потоковый ответ\n\n**Всё работает.**'
    }
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/v1/models') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        object: 'list',
        data: [
          {
            id: 'mock-model',
            object: 'model',
            context_length: 64000,
            top_provider: { max_completion_tokens: 4096 }
          }
        ]
      })
    )
    return
  }

  if (req.method === 'POST' && req.url === '/v1/audio/transcriptions') {
    for await (const _part of req) {
      // consume the multipart body
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ text: 'тестовая речь' }))
    return
  }

  if (req.method === 'POST' && req.url?.startsWith('/v1/chat/completions')) {
    let raw = ''
    for await (const part of req) raw += part
    let body = {}
    try {
      body = JSON.parse(raw)
    } catch {
      res.writeHead(400)
      res.end('bad json')
      return
    }

    const messages = Array.isArray(body.messages) ? body.messages : []
    if (body.stream === false) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: 'Привет! Это ответ с телефона.'
              }
            }
          ]
        })
      )
      return
    }
    const lastUser = [...messages].reverse().find((message) => message.role === 'user')
    const toolMessage = [...messages].reverse().find((message) => message.role === 'tool')
    const toolContent =
      typeof toolMessage?.content === 'string' ? toolMessage.content : ''
    const lastAssistantTool = [...messages]
      .reverse()
      .find((message) => message.role === 'assistant' && message.tool_calls?.length)

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    })

    if (!Array.isArray(body.tools) || !body.tools.length) {
      const text = 'Привет! Это ответ с телефона.'
      for (let i = 0; i < text.length; i += 5) {
        await sleep(6)
        sendEvent(res, chunk({ content: text.slice(i, i + 5) }))
      }
      sendEvent(res, chunk({}, 'stop'))
      res.write('data: [DONE]\n\n')
      res.end()
      return
    }

    if (!toolMessage) {
      const tool = buildToolCall(textOf(lastUser))
      const args = JSON.stringify(tool.args)
      const callId = `call_${Date.now()}`

      sendEvent(
        res,
        chunk({
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: callId,
              type: 'function',
              function: { name: tool.name, arguments: '' }
            }
          ]
        })
      )

      for (let i = 0; i < args.length; i += 24) {
        await sleep(8)
        sendEvent(
          res,
          chunk({
            tool_calls: [
              { index: 0, function: { arguments: args.slice(i, i + 24) } }
            ]
          })
        )
      }

      sendEvent(res, chunk({}, 'tool_calls'))
    } else {
      const toolName = lastAssistantTool?.tool_calls?.[0]?.function?.name ?? 'инструмент'
      let text =
        toolName === 'create_presentation'
          ? 'Готово! Презентация создана. Откройте файл кнопкой «Открыть» — в ней два слайда и заметки докладчика.'
          : toolName === 'create_spreadsheet'
            ? 'Готово! Таблица Excel создана. Внутри один лист с тестовыми данными.'
            : toolName === 'create_pdf'
              ? 'Готово! PDF создан. Проверьте русский текст и списки.'
              : toolName === 'read_file'
                ? toolContent.includes('Проверка PDF')
                  ? 'PDF прочитан. Текст извлёкся корректно.'
                  : 'ОШИБКА ЧТЕНИЯ PDF'
                : toolName === 'manage_plugins'
                  ? 'Плагин погоды установлен.'
                  : toolName === 'manage_mcp'
                    ? 'MCP-сервер добавлен.'
                    : 'Готово! Я создал документ Word «Тест от помощника.docx». Откройте его кнопкой «Открыть».'

      // Simulate a model that stops right after a tool call without any text.
      if (
        toolName === 'get_current_datetime' &&
        /empty after tool|пустой ответ/i.test(textOf(lastUser))
      ) {
        text = ''
      }

      for (let i = 0; i < text.length; i += 5) {
        await sleep(6)
        sendEvent(res, chunk({ content: text.slice(i, i + 5) }))
      }
      sendEvent(res, chunk({}, 'stop'))
    }

    res.write('data: [DONE]\n\n')
    res.end()
    return
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' })
  res.end('not found')
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock openai listening on http://127.0.0.1:${PORT}/v1`)
})
