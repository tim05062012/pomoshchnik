import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildDocx, buildPptx, buildXlsx, docTools } from '../src/main/tools/docs'
import { extractAttachment } from '../src/main/tools/extract'
import { searchWeb } from '../src/main/tools/web'
import ExcelJS from 'exceljs'

const dir = path.join(os.tmpdir(), 'opencode', 'pomoshchnik-test')
fs.mkdirSync(dir, { recursive: true })

async function testDocs(): Promise<void> {
  const docxPath = path.join(dir, 'Проверка.docx')
  const docx = await buildDocx('Проверка документа', `
# Раздел первый

Это **жирный** текст, *курсив* и \`код\`. Ссылка на [пример](https://example.com).

## Список

- Первый пункт
- Второй пункт
  - Вложенный пункт
- Третий пункт

1. Раз
2. Два
3. Три

> Цитата для проверки.

| Название | Сумма |
| --- | ---: |
| Хлеб | 50 |
| Молоко | 89 |

\`\`\`js
console.log('привет')
\`\`\`
`)
  fs.writeFileSync(docxPath, docx)
  console.log('docx:', fs.statSync(docxPath).size, 'bytes')

  const xlsxPath = path.join(dir, 'Проверка.xlsx')
  const xlsx = await buildXlsx([
    {
      name: 'Расходы',
      rows: [
        ['Категория', 'План', 'Факт', 'Разница'],
        ['Продукты', 30000, 28500, '=B2-C2'],
        ['Транспорт', 5000, 6200, '=B3-C3'],
        ['Итого', '=SUM(B2:B3)', '=SUM(C2:C3)', '=B4-C4']
      ]
    },
    {
      name: 'Заметки',
      rows: [['Что', 'Когда'], ['Проверка', 'Сегодня']]
    }
  ])
  fs.writeFileSync(xlsxPath, xlsx)
  console.log('xlsx:', fs.statSync(xlsxPath).size, 'bytes')

  const pptxPath = path.join(dir, 'Проверка.pptx')
  const pptx = await buildPptx(
    'Проверка презентации',
    'Подзаголовок',
    [
      {
        title: 'О чём это',
        bullets: ['Первый тезис', 'Второй тезис', 'Третий тезис'],
        notes: 'Заметки докладчика'
      },
      { title: 'Большой раздел', layout: 'section' },
      {
        title: 'Таблица',
        table: {
          headers: ['Категория', 'Сумма'],
          rows: [
            ['Продукты', '30000'],
            ['Транспорт', '5000']
          ]
        }
      },
      {
        title: 'Диаграмма',
        chart: {
          type: 'bar',
          categories: ['Январь', 'Февраль', 'Март'],
          series: [{ name: 'Расходы', values: [10, 20, 15] }]
        }
      }
    ],
    'navy',
    'ru'
  )
  fs.writeFileSync(pptxPath, pptx)
  console.log('pptx:', fs.statSync(pptxPath).size, 'bytes')

  for (const [kind, file] of [
    ['docx', docxPath],
    ['xlsx', xlsxPath],
    ['pptx', pptxPath]
  ] as const) {
    const extracted = await extractAttachment({
      id: kind,
      name: path.basename(file),
      path: file,
      size: fs.statSync(file).size,
      kind: 'other',
      mime: 'application/octet-stream'
    })
    if (extracted.error) throw new Error(`${kind}: ${extracted.error}`)
    const text = extracted.extractedText ?? ''
    console.log(`${kind} extract:`, text.length, 'chars, sample:', JSON.stringify(text.slice(0, 90)))
    if (text.length < 20) throw new Error(`${kind}: слишком мало текста`)
  }

  const ctx = {
    workspace: dir,
    conversationId: 'test',
    attachmentsDir: dir,
    locale: 'ru' as const
  }

  const editDoc = docTools.find((tool) => tool.name === 'edit_document')
  const editSheet = docTools.find((tool) => tool.name === 'edit_spreadsheet')
  if (!editDoc || !editSheet) throw new Error('Edit tools not found')

  const docResult = await editDoc.run(
    {
      path: path.basename(docxPath),
      operations: [
        { type: 'replace', find: 'Молоко', replace: 'Кефир' },
        { type: 'append', content: '## Добавлено\n\nНовый абзац после редактирования.' }
      ]
    },
    ctx
  )
  if (!docResult.ok) throw new Error(docResult.summary)
  const editedDoc = await extractAttachment({
    id: 'docx-edit',
    name: path.basename(docxPath),
    path: docxPath,
    size: fs.statSync(docxPath).size,
    kind: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  })
  if (!editedDoc.extractedText?.includes('Кефир')) throw new Error('Replace in DOCX failed')
  if (!editedDoc.extractedText?.includes('Новый абзац')) throw new Error('Append in DOCX failed')
  console.log('docx edit: ok')

  const sheetResult = await editSheet.run(
    {
      path: path.basename(xlsxPath),
      operations: [
        { type: 'set', sheet: 'Расходы', cell: 'B2', value: 99999 },
        { type: 'addRows', sheet: 'Расходы', rows: [['Новая строка', 1, 2, 3]] },
        { type: 'addSheet', name: 'Новый лист' }
      ]
    },
    ctx
  )
  if (!sheetResult.ok) throw new Error(sheetResult.summary)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(fs.readFileSync(xlsxPath) as unknown as ArrayBuffer)
  if (workbook.getWorksheet('Расходы')?.getCell('B2').value !== 99999) {
    throw new Error('Set cell in XLSX failed')
  }
  if (!workbook.getWorksheet('Новый лист')) throw new Error('Add sheet failed')
  console.log('xlsx edit: ok')
}

async function testPdf(): Promise<void> {
  const pdfPath = path.join(dir, 'dummy.pdf')
  if (!fs.existsSync(pdfPath)) {
    const res = await fetch(
      'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf'
    )
    if (!res.ok) throw new Error(`PDF download HTTP ${res.status}`)
    fs.writeFileSync(pdfPath, Buffer.from(await res.arrayBuffer()))
  }
  const extracted = await extractAttachment({
    id: 'pdf',
    name: 'dummy.pdf',
    path: pdfPath,
    size: fs.statSync(pdfPath).size,
    kind: 'pdf',
    mime: 'application/pdf'
  })
  if (extracted.error) throw new Error(extracted.error)
  console.log('pdf extract:', JSON.stringify((extracted.extractedText ?? '').slice(0, 80)))
}

async function testSearch(): Promise<void> {
  const result = await searchWeb('погода в Москве сегодня', 3, {})
  console.log('search engine:', result.engine)
  for (const item of result.results) {
    console.log(' -', item.title.slice(0, 70), '|', item.url.slice(0, 70))
  }
  if (!result.results.length) throw new Error('Поиск не вернул результатов')
}

async function main(): Promise<void> {
  await testDocs()
  if (process.env.CI_SKIP_NETWORK !== '1') {
    await testPdf()
    await testSearch()
  } else {
    console.log('network tests skipped (CI_SKIP_NETWORK=1)')
  }
  console.log('OK: все проверки пройдены. Папка:', dir)
}

main().catch((error) => {
  console.error('FAIL:', error)
  process.exitCode = 1
})
