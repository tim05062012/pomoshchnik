import fs from 'node:fs'
import path from 'node:path'
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  PageNumber,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType
} from 'docx'
import ExcelJS from 'exceljs'
import PptxGenJS from 'pptxgenjs'
import { marked } from 'marked'
import {
  ensureParent,
  fileKindOf,
  relativeDisplay,
  resolveSafePath,
  uniquePath,
  withExtension
} from './paths'
import type { ToolDefinition, ToolOutcome } from './types'

const NAVY = '1F2A44'
const ACCENT = 'B85C38'
const MUTED = '6B665E'
const CREAM = 'FAF7F2'

function plainText(value: string): string {
  return value
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
}

function inlineRuns(text: string): Array<TextRun | ExternalHyperlink> {
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g
  const parts = text.split(pattern).filter((part) => part !== '')
  const runs: Array<TextRun | ExternalHyperlink> = []

  for (const part of parts) {
    const bold = /^\*\*([^*]+)\*\*$/.exec(part)
    const italic = /^\*([^*]+)\*$/.exec(part)
    const code = /^`([^`]+)`$/.exec(part)
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)

    if (bold) {
      runs.push(new TextRun({ text: bold[1], bold: true }))
    } else if (italic) {
      runs.push(new TextRun({ text: italic[1], italics: true }))
    } else if (code) {
      runs.push(
        new TextRun({
          text: code[1],
          font: 'Consolas',
          size: 20,
          shading: { type: ShadingType.CLEAR, fill: 'F2F0EB' }
        })
      )
    } else if (link) {
      runs.push(
        new ExternalHyperlink({
          link: link[2],
          children: [new TextRun({ text: link[1], style: 'Hyperlink' })]
        })
      )
    } else {
      runs.push(new TextRun({ text: part }))
    }
  }

  return runs.length ? runs : [new TextRun({ text })]
}

function paragraphFromToken(token: any): Paragraph {
  const text = String(token.text ?? '')
  if (token.type === 'heading') {
    const level = Math.min(Math.max(Number(token.depth) || 1, 1), 4)
    const heading =
      level === 1
        ? HeadingLevel.HEADING_1
        : level === 2
          ? HeadingLevel.HEADING_2
          : level === 3
            ? HeadingLevel.HEADING_3
            : HeadingLevel.HEADING_4
    return new Paragraph({
      heading,
      children: inlineRuns(text)
    })
  }

  if (token.type === 'code') {
    const lines = String(token.text ?? '').split('\n')
    const children: TextRun[] = []
    lines.forEach((line, index) => {
      children.push(
        new TextRun({
          text: line || ' ',
          font: 'Consolas',
          size: 19,
          color: '333333',
          break: index === 0 ? undefined : 1
        })
      )
    })
    return new Paragraph({
      children,
      shading: { type: ShadingType.CLEAR, fill: 'F4F2ED' },
      spacing: { before: 120, after: 160 },
      indent: { left: 240, right: 240 }
    })
  }

  if (token.type === 'blockquote') {
    return new Paragraph({
      children: inlineRuns(text),
      indent: { left: 480 },
      border: {
        left: { style: BorderStyle.SINGLE, size: 18, color: ACCENT, space: 16 }
      },
      spacing: { before: 100, after: 100 }
    })
  }

  return new Paragraph({
    children: inlineRuns(text),
    spacing: { after: 160 }
  })
}

function listParagraphs(token: any, level = 0): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const items = Array.isArray(token.items) ? token.items : []
  for (const item of items) {
    const ownToken = Array.isArray(item.tokens)
      ? item.tokens.find((t: any) => t.type === 'text' || t.type === 'paragraph')
      : null
    const text = String(ownToken?.text ?? item.text ?? '')
    paragraphs.push(
      new Paragraph({
        children: inlineRuns(text),
        ...(token.ordered
          ? {
              numbering: {
                reference: 'ordered-list',
                level: Math.min(level, 2)
              }
            }
          : { bullet: { level: Math.min(level, 2) } }),
        spacing: { after: 80 }
      })
    )
    const nested = Array.isArray(item.tokens)
      ? item.tokens.filter((t: any) => t.type === 'list')
      : []
    for (const sub of nested) {
      paragraphs.push(...listParagraphs(sub, level + 1))
    }
  }
  return paragraphs
}

function tableFromToken(token: any): Table {
  const header = Array.isArray(token.header) ? token.header : []
  const rows = Array.isArray(token.rows) ? token.rows : []
  const columnCount = Math.max(header.length, ...rows.map((r: any[]) => r.length), 1)

  const cell = (text: string, isHeader: boolean): TableCell =>
    new TableCell({
      children: [
        new Paragraph({
          children: inlineRuns(text || ' '),
          spacing: { before: 60, after: 60 }
        })
      ],
      shading: isHeader
        ? { type: ShadingType.CLEAR, fill: 'EFE8DD' }
        : undefined,
      width: { size: Math.floor(100 / columnCount), type: WidthType.PERCENTAGE }
    })

  const tableRows: TableRow[] = []
  if (header.length) {
    tableRows.push(
      new TableRow({
        tableHeader: true,
        children: header.map((c: any) => cell(String(c.text ?? ''), true))
      })
    )
  }
  for (const row of rows) {
    tableRows.push(
      new TableRow({
        children: Array.from({ length: columnCount }, (_, i) =>
          cell(String(row[i]?.text ?? ''), false)
        )
      })
    )
  }
  return new Table({
    rows: tableRows,
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: 'D8D2C7' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D8D2C7' },
      left: { style: BorderStyle.SINGLE, size: 4, color: 'D8D2C7' },
      right: { style: BorderStyle.SINGLE, size: 4, color: 'D8D2C7' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'D8D2C7' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'D8D2C7' }
    }
  })
}

export async function buildDocx(title: string, markdown: string): Promise<Buffer> {
  const tokens = marked.lexer(markdown || '')
  const children: Array<Paragraph | Table> = []

  if (title.trim()) {
    const firstHeading = tokens.find((t: any) => t.type === 'heading')
    const duplicate =
      firstHeading && plainText(String((firstHeading as any).text ?? '')).trim() === title.trim()
    if (!duplicate) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: title.trim(), bold: true, size: 52, color: NAVY })],
          spacing: { after: 280 }
        })
      )
    }
  }

  for (const token of tokens as any[]) {
    if (token.type === 'space' || token.type === 'hr') continue
    if (token.type === 'list') {
      children.push(...listParagraphs(token))
    } else if (token.type === 'table') {
      children.push(tableFromToken(token))
      children.push(new Paragraph({ text: '', spacing: { after: 120 } }))
    } else if (token.type === 'paragraph' || token.type === 'heading' || token.type === 'code' || token.type === 'blockquote') {
      children.push(paragraphFromToken(token))
    } else if (token.type === 'text') {
      children.push(paragraphFromToken(token))
    } else if (token.type === 'html') {
      const text = plainText(String(token.text ?? '').replace(/<[^>]+>/g, ' '))
      if (text.trim()) children.push(new Paragraph({ children: [new TextRun({ text })] }))
    }
  }

  if (!children.length) {
    children.push(new Paragraph({ children: [new TextRun({ text: ' ' })] }))
  }

  const doc = new Document({
    creator: 'Помощник',
    title,
    description: 'Создано в приложении «Помощник»',
    styles: {
      default: {
        document: {
          run: { font: 'Calibri', size: 22, color: '26231F' },
          paragraph: { spacing: { line: 276, after: 140 } }
        }
      },
      paragraphStyles: [
        {
          id: 'Heading1',
          name: 'Heading 1',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { font: 'Calibri Light', size: 36, bold: true, color: NAVY },
          paragraph: { spacing: { before: 320, after: 160 } }
        },
        {
          id: 'Heading2',
          name: 'Heading 2',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { font: 'Calibri Light', size: 30, bold: true, color: NAVY },
          paragraph: { spacing: { before: 260, after: 120 } }
        },
        {
          id: 'Heading3',
          name: 'Heading 3',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { font: 'Calibri Light', size: 26, bold: true, color: ACCENT },
          paragraph: { spacing: { before: 220, after: 100 } }
        },
        {
          id: 'Heading4',
          name: 'Heading 4',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { font: 'Calibri', size: 23, bold: true, color: ACCENT },
          paragraph: { spacing: { before: 180, after: 80 } }
        }
      ],
      characterStyles: [
        {
          id: 'Hyperlink',
          name: 'Hyperlink',
          basedOn: 'DefaultParagraphFont',
          run: {
            color: '0563C1',
            underline: { type: UnderlineType.SINGLE }
          }
        }
      ]
    },
    numbering: {
      config: [
        {
          reference: 'ordered-list',
          levels: [
            {
              level: 0,
              format: 'decimal',
              text: '%1.',
              alignment: AlignmentType.START,
              style: { paragraph: { indent: { left: 720, hanging: 360 } } }
            },
            {
              level: 1,
              format: 'lowerLetter',
              text: '%2.',
              alignment: AlignmentType.START,
              style: { paragraph: { indent: { left: 1080, hanging: 360 } } }
            },
            {
              level: 2,
              format: 'lowerRoman',
              text: '%3.',
              alignment: AlignmentType.START,
              style: { paragraph: { indent: { left: 1440, hanging: 360 } } }
            }
          ]
        }
      ]
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 }
          }
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    children: ['Стр. ', PageNumber.CURRENT],
                    size: 18,
                    color: MUTED
                  })
                ]
              })
            ]
          })
        },
        children
      }
    ]
  })

  return Packer.toBuffer(doc)
}

function safeSheetName(name: string, used: Set<string>): string {
  let base = name.replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Лист'
  let candidate = base
  let i = 2
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${i})`
    candidate = base.slice(0, 31 - suffix.length) + suffix
    i++
  }
  used.add(candidate.toLowerCase())
  return candidate
}

export async function buildXlsx(
  sheets: Array<{ name?: string; rows: unknown[][] }>
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Помощник'
  workbook.created = new Date()
  const used = new Set<string>()

  if (!sheets.length) sheets = [{ name: 'Лист 1', rows: [] }]

  for (const sheet of sheets.slice(0, 20)) {
    const name = safeSheetName(String(sheet.name ?? 'Лист'), used)
    const rows = Array.isArray(sheet.rows) ? sheet.rows.slice(0, 5000) : []
    const ws = workbook.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: rows.length ? 1 : 0 }]
    })

    let maxColumns = 1
    rows.forEach((row, rowIndex) => {
      const values = Array.isArray(row) ? row.slice(0, 80) : []
      maxColumns = Math.max(maxColumns, values.length)
      const excelRow = ws.addRow(
        values.map((value) => {
          if (typeof value === 'number' || typeof value === 'boolean') return value
          if (value === null || value === undefined) return ''
          const text = String(value)
          if (text.startsWith('=') && text.length > 1) return { formula: text.slice(1) }
          return text
        })
      )
      if (rowIndex === 0) {
        excelRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
        excelRow.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF1F2A44' }
        }
        excelRow.height = 22
        excelRow.alignment = { vertical: 'middle' }
      }
    })

    for (let col = 1; col <= maxColumns; col++) {
      let width = 12
      for (let row = 1; row <= Math.min(rows.length, 80); row++) {
        const text = String(ws.getRow(row).getCell(col).text ?? '')
        width = Math.max(width, Math.min(text.length + 2, 48))
      }
      ws.getColumn(col).width = width
    }

    if (rows.length) {
      ws.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: maxColumns }
      }
    }
  }

  const buffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(buffer)
}

interface SlideSpec {
  title?: string
  bullets?: string[]
  text?: string
  notes?: string
  imagePath?: string
}

function addSlideFrame(
  pptx: PptxGenJS,
  slide: any,
  title: string,
  pageNumber: number,
  total: number,
  textWidthInches: number
): void {
  slide.background = { color: 'FFFFFF' }
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 13.333,
    h: 0.09,
    fill: { color: ACCENT },
    line: { color: ACCENT }
  })
  slide.addText(title, {
    x: 0.55,
    y: 0.38,
    w: textWidthInches,
    h: 0.9,
    fontSize: 26,
    bold: true,
    color: NAVY,
    fontFace: 'Segoe UI Semibold',
    valign: 'middle',
    margin: 0
  })
  slide.addShape(pptx.ShapeType.line, {
    x: 0.6,
    y: 1.32,
    w: textWidthInches,
    h: 0,
    line: { color: 'E2DCCF', width: 1 }
  })
  slide.addText(`${pageNumber} / ${total}`, {
    x: 12.2,
    y: 7.05,
    w: 0.9,
    h: 0.3,
    fontSize: 10,
    color: '9A9388',
    align: 'right',
    fontFace: 'Segoe UI'
  })
  slide.addText('Помощник', {
    x: 0.6,
    y: 7.05,
    w: 2.2,
    h: 0.3,
    fontSize: 9,
    color: 'B8B1A5',
    fontFace: 'Segoe UI'
  })
}

export async function buildPptx(
  title: string,
  subtitle: string,
  slides: SlideSpec[]
): Promise<Buffer> {
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_16x9'
  pptx.author = 'Помощник'
  pptx.company = 'Помощник'
  pptx.title = title
  pptx.subject = subtitle
  pptx.theme = {
    headFontFace: 'Segoe UI Semibold',
    bodyFontFace: 'Segoe UI'
  }

  // Титульный слайд
  const titleSlide = pptx.addSlide()
  titleSlide.background = { color: CREAM }
  titleSlide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.18,
    h: 7.5,
    fill: { color: ACCENT },
    line: { color: ACCENT }
  })
  titleSlide.addText(title || 'Презентация', {
    x: 0.9,
    y: 2.1,
    w: 11.5,
    h: 1.8,
    fontSize: 42,
    bold: true,
    color: NAVY,
    fontFace: 'Segoe UI Semibold',
    valign: 'bottom'
  })
  if (subtitle) {
    titleSlide.addText(subtitle, {
      x: 0.95,
      y: 4.0,
      w: 10.5,
      h: 0.9,
      fontSize: 20,
      color: MUTED,
      fontFace: 'Segoe UI'
    })
  }
  titleSlide.addShape(pptx.ShapeType.line, {
    x: 0.95,
    y: 3.95,
    w: 2.2,
    h: 0,
    line: { color: ACCENT, width: 2 }
  })
  titleSlide.addText('Создано в приложении «Помощник»', {
    x: 0.95,
    y: 6.6,
    w: 5,
    h: 0.4,
    fontSize: 10,
    color: 'A69E90',
    fontFace: 'Segoe UI'
  })

  const total = slides.length + 1

  slides.slice(0, 60).forEach((spec, index) => {
    const slideTitle = String(spec.title ?? `Слайд ${index + 2}`)
    const bullets = (spec.bullets ?? []).map((b) => plainText(String(b))).filter(Boolean)
    const hasImage = Boolean(spec.imagePath && fs.existsSync(spec.imagePath))
    const isSection = !bullets.length && !spec.text && !hasImage

    const slide = pptx.addSlide()

    if (isSection) {
      slide.background = { color: NAVY }
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 3.35,
        w: 2.4,
        h: 0.08,
        fill: { color: ACCENT },
        line: { color: ACCENT }
      })
      slide.addText(slideTitle, {
        x: 0.9,
        y: 2.1,
        w: 11.4,
        h: 1.3,
        fontSize: 36,
        bold: true,
        color: 'FFFFFF',
        fontFace: 'Segoe UI Semibold'
      })
      slide.addText(`${index + 2} / ${total}`, {
        x: 11.8,
        y: 6.9,
        w: 1,
        h: 0.3,
        fontSize: 10,
        color: '8E99AE',
        align: 'right',
        fontFace: 'Segoe UI'
      })
      if (spec.notes) slide.addNotes(spec.notes)
      return
    }

    const textWidth = hasImage ? 6.2 : 11.9
    addSlideFrame(pptx, slide, slideTitle, index + 2, total, textWidth)

    let y = 1.6
    let contentHeight = 4.9

    if (hasImage) {
      try {
        slide.addImage({
          path: spec.imagePath!,
          x: 6.95,
          y: 1.6,
          w: 5.8,
          h: 4.9,
          sizing: { type: 'contain', w: 5.8, h: 4.9 }
        })
      } catch {
        // если картинка не подошла — просто не вставляем
      }
    }

    if (bullets.length) {
      const fontSize = bullets.length <= 4 ? 20 : bullets.length <= 7 ? 18 : 16
      slide.addText(
        bullets.map((text) => ({
          text,
          options: {
            bullet: { indent: 18 },
            breakLine: true,
            fontSize,
            color: '2E2B27',
            fontFace: 'Segoe UI',
            paraSpaceAfter: 10
          }
        })),
        {
          x: 0.75,
          y,
          w: textWidth,
          h: contentHeight,
          valign: 'top',
          margin: 0
        }
      )
      y += 0.2
    }

    if (spec.text) {
      slide.addText(String(spec.text), {
        x: 0.75,
        y: bullets.length ? 5.8 : 1.7,
        w: textWidth,
        h: bullets.length ? 1.1 : 4.7,
        fontSize: 14,
        color: MUTED,
        fontFace: 'Segoe UI',
        valign: 'top',
        margin: 0
      })
    }

    if (spec.notes) slide.addNotes(String(spec.notes))
  })

  const data = await pptx.write({ outputType: 'nodebuffer' })
  return Buffer.from(data as Uint8Array)
}

function ok(summary: string, file: string, ctx: Parameters<ToolDefinition['run']>[1]): ToolOutcome {
  const stat = fs.statSync(file)
  return {
    ok: true,
    summary,
    files: [
      {
        path: file,
        name: path.basename(file),
        kind: fileKindOf(file),
        size: stat.size
      }
    ]
  }
}

export const docTools: ToolDefinition[] = [
  {
    name: 'create_document',
    description:
      'Создать документ Word (.docx) из текста в формате Markdown. Поддерживаются заголовки (#, ##), списки, таблицы, жирный текст, курсив и блоки кода. Используй, когда просят документ, письмо, отчёт, инструкцию или статью в Word.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Имя файла, например «Отчёт.docx».' },
        title: { type: 'string', description: 'Заголовок документа.' },
        content: {
          type: 'string',
          description: 'Содержимое в Markdown. Не включай заголовок повторно.'
        }
      },
      required: ['path', 'title', 'content'],
      additionalProperties: false
    },
    label: (args) => `Создаю документ «${path.basename(String(args.path ?? ''))}»`,
    run: async (args, ctx) => {
      try {
        const target = uniquePath(
          withExtension(resolveSafePath(ctx, args.path), '.docx')
        )
        ensureParent(target)
        const title = String(args.title ?? 'Документ')
        const content = String(args.content ?? '')
        const buffer = await buildDocx(title, content)
        fs.writeFileSync(target, buffer)
        return ok(
          `Документ Word создан: «${relativeDisplay(ctx, target)}» (${formatBytes(buffer.length)}).`,
          target,
          ctx
        )
      } catch (error) {
        return {
          ok: false,
          summary: `Не удалось создать документ: ${
            error instanceof Error ? error.message : String(error)
          }`
        }
      }
    }
  },
  {
    name: 'create_spreadsheet',
    description:
      'Создать таблицу Excel (.xlsx). Передай листы и строки. Первая строка каждого листа считается заголовком и оформляется. Числа сохраняются как числа, строки с «=» — как формулы.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Имя файла, например «Бюджет.xlsx».' },
        sheets: {
          type: 'array',
          description: 'Листы таблицы.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Название листа.' },
              rows: {
                type: 'array',
                description: 'Строки. Каждая строка — массив значений.',
                items: { type: 'array', items: {} }
              }
            },
            required: ['name', 'rows'],
            additionalProperties: false
          }
        }
      },
      required: ['path', 'sheets'],
      additionalProperties: false
    },
    label: (args) => `Создаю таблицу «${path.basename(String(args.path ?? ''))}»`,
    run: async (args, ctx) => {
      try {
        const target = uniquePath(
          withExtension(resolveSafePath(ctx, args.path), '.xlsx')
        )
        ensureParent(target)
        const sheets = Array.isArray(args.sheets)
          ? (args.sheets as Array<{ name?: string; rows?: unknown[] }>).map((sheet) => ({
              name: String(sheet.name ?? 'Лист'),
              rows: Array.isArray(sheet.rows)
                ? sheet.rows.map((row) => (Array.isArray(row) ? row : [row]))
                : []
            }))
          : []
        const buffer = await buildXlsx(sheets)
        fs.writeFileSync(target, buffer)
        return ok(
          `Таблица Excel создана: «${relativeDisplay(ctx, target)}» (${formatBytes(buffer.length)}).`,
          target,
          ctx
        )
      } catch (error) {
        return {
          ok: false,
          summary: `Не удалось создать таблицу: ${
            error instanceof Error ? error.message : String(error)
          }`
        }
      }
    }
  },
  {
    name: 'create_presentation',
    description:
      'Создать презентацию PowerPoint (.pptx). Каждый слайд: заголовок и список тезисов (3–6 коротких пунктов). Можно добавить заметки докладчика и картинку (путь внутри рабочей папки). Титульный слайд создаётся автоматически.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Имя файла, например «Презентация.pptx».' },
        title: { type: 'string', description: 'Название презентации.' },
        subtitle: { type: 'string', description: 'Подзаголовок на титульном слайде.' },
        slides: {
          type: 'array',
          description: 'Слайды презентации.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Заголовок слайда.' },
              bullets: {
                type: 'array',
                items: { type: 'string' },
                description: 'Тезисы слайда.'
              },
              text: {
                type: 'string',
                description: 'Дополнительный текст под тезисами (необязательно).'
              },
              notes: { type: 'string', description: 'Заметки докладчика (необязательно).' },
              imagePath: {
                type: 'string',
                description: 'Путь к картинке внутри рабочей папки (необязательно).'
              }
            },
            required: ['title'],
            additionalProperties: false
          }
        }
      },
      required: ['path', 'title', 'slides'],
      additionalProperties: false
    },
    label: (args) => `Создаю презентацию «${path.basename(String(args.path ?? ''))}»`,
    run: async (args, ctx) => {
      try {
        const target = uniquePath(
          withExtension(resolveSafePath(ctx, args.path), '.pptx')
        )
        ensureParent(target)
        const title = String(args.title ?? 'Презентация')
        const subtitle = String(args.subtitle ?? '')
        const rawSlides = Array.isArray(args.slides) ? args.slides : []
        const slides: SlideSpec[] = rawSlides.map((slide: any) => {
          let imagePath: string | undefined
          if (typeof slide.imagePath === 'string' && slide.imagePath.trim()) {
            try {
              const resolved = resolveSafePath(ctx, slide.imagePath)
              if (fs.existsSync(resolved)) imagePath = resolved
            } catch {
              imagePath = undefined
            }
          }
          return {
            title: String(slide.title ?? ''),
            bullets: Array.isArray(slide.bullets)
              ? slide.bullets.map((b: unknown) => String(b))
              : [],
            text: slide.text ? String(slide.text) : undefined,
            notes: slide.notes ? String(slide.notes) : undefined,
            imagePath
          }
        })
        const buffer = await buildPptx(title, subtitle, slides)
        fs.writeFileSync(target, buffer)
        return ok(
          `Презентация создана: «${relativeDisplay(ctx, target)}» (${formatBytes(buffer.length)}, слайдов: ${slides.length + 1}).`,
          target,
          ctx
        )
      } catch (error) {
        return {
          ok: false,
          summary: `Не удалось создать презентацию: ${
            error instanceof Error ? error.message : String(error)
          }`
        }
      }
    }
  }
]

// Небольшой хелпер, чтобы не импортировать formatBytes в каждом месте.
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}
