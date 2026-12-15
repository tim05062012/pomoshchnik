import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import { docTools } from '../src/main/tools/docs'

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message)
}

async function main() {
  const dir = path.join(os.tmpdir(), 'opencode', `pptx-test-${Date.now()}`)
  fs.mkdirSync(dir, { recursive: true })
  const tool = docTools.find((item) => item.name === 'create_presentation')!
  const ctx = { workspace: dir, conversationId: 'test', attachmentsDir: dir, locale: 'ru' as const }
  const result = await tool.run(
    {
      path: 'Проверка.pptx',
      title: 'Проверка',
      subtitle: 'Плоские строковые аргументы',
      theme: 'forest',
      slides: [
        {
          title: 'Цифры',
          kicker: 'Статистика',
          layout: 'stats',
          stats: '2 л | воды в день | норма\n5 порций | овощей | каждый день'
        },
        {
          title: 'Таблица',
          table: 'Продукт | Польза | Частота\nОвощи | Витамины | Каждый день'
        },
        {
          title: 'График',
          chartType: 'bar',
          chartCategories: 'Завтрак, Обед',
          chartSeries: 'Калории: 400, 600\nБелок: 20, 30',
          bullets: '- Первый тезис\n- Второй тезис'
        },
        {
          title: 'Карточки',
          layout: 'cards',
          bullets: 'Вода: пейте стакан утром\nОвощи: половина тарелки'
        }
      ]
    } as any,
    ctx
  )
  assert(result.ok, `presentation failed: ${result.summary}`)
  const file = result.files?.[0]?.path
  assert(file && fs.existsSync(file), 'pptx file missing')
  const zip = await JSZip.loadAsync(fs.readFileSync(file))
  const presentationXml = await zip.file('ppt/presentation.xml')!.async('string')
  const slideSize = /<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(presentationXml)
  assert(
    slideSize && Number(slideSize[1]) >= 12_000_000 && Number(slideSize[2]) >= 6_800_000,
    `unexpected slide size: ${slideSize?.[0] ?? 'missing'}`
  )
  const slides = Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
  assert(slides.length === 5, `expected 5 slides, got ${slides.length}`)
  const xml = await zip.file('ppt/slides/slide2.xml')!.async('string')
  assert(xml.includes('2 л') && xml.includes('воды в день'), 'stats were not rendered')
  const tableXml = await zip.file('ppt/slides/slide3.xml')!.async('string')
  assert(tableXml.includes('Овощи') && tableXml.includes('Витамины'), 'table was not rendered')
  const chartXml = await zip.file('ppt/slides/slide4.xml')!.async('string')
  assert(chartXml.includes('Первый тезис') && /graphicFrame/.test(chartXml), 'chart/bullets were not rendered')
  console.log('flat presentation args OK:', result.summary)

  const empty = await tool.run(
    { path: 'Пусто.pptx', title: 'Пусто', slides: [{ title: 'Один', layout: 'bullets' }] } as any,
    ctx
  )
  assert(!empty.ok, 'empty presentation must be rejected')
  console.log('empty presentation rejected OK')
  console.log('PRESENTATION TESTS OK')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
