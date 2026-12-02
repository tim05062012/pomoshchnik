import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildDocx, buildPptx, buildXlsx } from '../src/main/tools/docs'
import { extractAttachment } from '../src/main/tools/extract'
import { searchWeb } from '../src/main/tools/web'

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
  const pptx = await buildPptx('Проверка презентации', 'Подзаголовок', [
    {
      title: 'О чём это',
      bullets: ['Первый тезис', 'Второй тезис', 'Третий тезис'],
      notes: 'Заметки докладчика'
    },
    { title: 'Большой раздел' },
    {
      title: 'Цифры',
      bullets: ['Один', 'Два', 'Три', 'Четыре', 'Пять', 'Шесть', 'Семь', 'Восемь'],
      text: 'Дополнительный текст'
    }
  ])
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
  await testPdf()
  await testSearch()
  console.log('OK: все проверки пройдены. Папка:', dir)
}

main().catch((error) => {
  console.error('FAIL:', error)
  process.exitCode = 1
})
