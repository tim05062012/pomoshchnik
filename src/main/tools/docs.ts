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
import JSZip from 'jszip'
import { marked } from 'marked'
import { translate } from '../../shared/i18n'
import { cacheDir, ensureDir } from '../paths'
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

async function downloadImageToCache(url: string): Promise<string | null> {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(parsed.hostname)) return null
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Pomoshchnik/1.0' },
      signal: AbortSignal.timeout(25_000)
    })
    if (!response.ok) return null
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (!contentType.startsWith('image/')) return null
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > 15 * 1024 * 1024) return null
    const ext = contentType.includes('png')
      ? '.png'
      : contentType.includes('webp')
        ? '.webp'
        : contentType.includes('gif')
          ? '.gif'
          : '.jpg'
    const dir = ensureDir(cacheDir())
    const file = path.join(dir, `img-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`)
    fs.writeFileSync(file, buffer)
    return file
  } catch {
    return null
  }
}

function backupOriginal(filePath: string): string {
  const dir = path.join(path.dirname(filePath), '.backups')
  fs.mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backup = path.join(dir, `${stamp}-${path.basename(filePath)}`)
  fs.copyFileSync(filePath, backup)
  return backup
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function encodeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

async function editDocxBuffer(
  buffer: Buffer,
  operations: Array<Record<string, unknown>>
): Promise<{ buffer: Buffer; replaced: number; appended: boolean }> {
  const zip = await JSZip.loadAsync(buffer)
  const documentFile = zip.file('word/document.xml')
  if (!documentFile) throw new Error('В файле нет word/document.xml — это не документ Word')
  let xml = await documentFile.async('string')
  let replaced = 0
  let appended = false

  for (const operation of operations) {
    const type = String(operation.type ?? '')

    if (type === 'replace') {
      const find = String(operation.find ?? '')
      const replacement = String(operation.replace ?? '')
      if (!find) continue
      const all = operation.all !== false
      const pattern = new RegExp(
        `<w:t(\\s[^>]*)?>([\\s\\S]*?)<\\/w:t>`,
        'g'
      )
      let matched = false
      xml = xml.replace(pattern, (match, attrs, text) => {
        if (!all && matched) return match
        const decoded = decodeXml(text)
        if (!decoded.includes(find)) return match
        matched = true
        replaced++
        const next = all
          ? decoded.split(find).join(replacement)
          : decoded.replace(find, replacement)
        return `<w:t${attrs ?? ''}>${encodeXml(next)}</w:t>`
      })

      // Запасной вариант: фраза разбита на несколько runs внутри абзаца.
      if (!matched) {
        xml = xml.replace(/<w:p[\s>][\s\S]*?<\/w:p>/g, (paragraph) => {
          const texts = [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(
            (m) => decodeXml(m[1])
          )
          const joined = texts.join('')
          if (!joined.includes(find)) return paragraph
          const nextText = all
            ? joined.split(find).join(replacement)
            : joined.replace(find, replacement)
          let first = true
          replaced++
          return paragraph.replace(
            /<w:t(\s[^>]*)?>([\s\S]*?)<\/w:t>/g,
            (_m, attrs) => {
              if (first) {
                first = false
                return `<w:t${attrs ?? ''} xml:space="preserve">${encodeXml(nextText)}</w:t>`
              }
              return '<w:t></w:t>'
            }
          )
        })
      }
    }

    if (type === 'append') {
      const markdown = String(operation.content ?? '')
      if (!markdown.trim()) continue
      const addition = await buildDocx('', markdown)
      const additionZip = await JSZip.loadAsync(addition)
      const additionXml = await additionZip.file('word/document.xml')?.async('string')
      if (!additionXml) throw new Error('Не удалось подготовить содержимое для добавления')
      const inner =
        /<w:body[^>]*>([\s\S]*)<\/w:body>/.exec(additionXml)?.[1]?.replace(
          /<w:sectPr[\s\S]*?<\/w:sectPr>/g,
          ''
        ) ?? ''
      if (!inner.trim()) continue

      const pageBreak =
        operation.newPage === true
          ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
          : ''
      if (/<w:sectPr[\s\S]*?<\/w:sectPr>/.test(xml)) {
        xml = xml.replace(/<w:sectPr[\s\S]*?<\/w:sectPr>/, (section) => {
          return `${pageBreak}${inner}${section}`
        })
      } else {
        xml = xml.replace('</w:body>', () => `${pageBreak}${inner}</w:body>`)
      }
      appended = true
    }
  }

  zip.file('word/document.xml', xml)
  const output = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE'
  })
  return { buffer: output, replaced, appended }
}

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
    creator: 'Assistant',
    title,
    description: 'Created with Assistant',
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
  workbook.creator = 'Assistant'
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
  imageUrl?: string
  layout?: 'bullets' | 'image-right' | 'image-left' | 'full-image' | 'section' | 'quote'
  table?: { headers?: string[]; rows?: string[][] }
  chart?: {
    type: 'bar' | 'line' | 'pie' | 'doughnut'
    categories: string[]
    series: Array<{ name: string; values: number[] }>
  }
}

interface Palette {
  bg: string
  soft: string
  ink: string
  accent: string
  muted: string
  line: string
  section: string
}

const PALETTES: Record<string, Palette> = {
  warm: {
    bg: 'FFFFFF',
    soft: 'FAF7F2',
    ink: '1F2A44',
    accent: 'B85C38',
    muted: '6B665E',
    line: 'E2DCCF',
    section: '1F2A44'
  },
  navy: {
    bg: 'F7F9FC',
    soft: 'EAF1F6',
    ink: '14243D',
    accent: '2F6B8F',
    muted: '5E6B7A',
    line: 'D6E0E8',
    section: '14243D'
  },
  forest: {
    bg: 'F7FAF6',
    soft: 'ECF3EB',
    ink: '1F3A2C',
    accent: '4F7A5A',
    muted: '5F6E63',
    line: 'D8E3D7',
    section: '1F3A2C'
  },
  minimal: {
    bg: 'FFFFFF',
    soft: 'F5F5F3',
    ink: '222222',
    accent: '777777',
    muted: '6E6E6E',
    line: 'E2E2E2',
    section: '222222'
  }
}

function addSlideFrame(
  pptx: PptxGenJS,
  slide: any,
  title: string,
  pageNumber: number,
  total: number,
  textWidthInches: number,
  palette: Palette,
  footer: string
): void {
  slide.background = { color: palette.bg }
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 13.333,
    h: 0.09,
    fill: { color: palette.accent },
    line: { color: palette.accent }
  })
  slide.addText(title, {
    x: 0.55,
    y: 0.38,
    w: textWidthInches,
    h: 0.9,
    fontSize: 26,
    bold: true,
    color: palette.ink,
    fontFace: 'Segoe UI Semibold',
    valign: 'middle',
    margin: 0
  })
  slide.addShape(pptx.ShapeType.line, {
    x: 0.6,
    y: 1.32,
    w: textWidthInches,
    h: 0,
    line: { color: palette.line, width: 1 }
  })
  slide.addText(`${pageNumber} / ${total}`, {
    x: 12.2,
    y: 7.05,
    w: 0.9,
    h: 0.3,
    fontSize: 10,
    color: palette.muted,
    align: 'right',
    fontFace: 'Segoe UI'
  })
  slide.addText(footer, {
    x: 0.6,
    y: 7.05,
    w: 2.2,
    h: 0.3,
    fontSize: 9,
    color: palette.muted,
    fontFace: 'Segoe UI'
  })
}

export async function buildPptx(
  title: string,
  subtitle: string,
  slides: SlideSpec[],
  theme = 'warm',
  locale: 'ru' | 'en' = 'ru'
): Promise<Buffer> {
  const palette = PALETTES[theme] ?? PALETTES.warm
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_16x9'
  pptx.author = translate(locale, 'Помощник')
  pptx.company = translate(locale, 'Помощник')
  pptx.title = title
  pptx.subject = subtitle
  pptx.theme = {
    headFontFace: 'Segoe UI Semibold',
    bodyFontFace: 'Segoe UI'
  }

  const titleSlide = pptx.addSlide()
  titleSlide.background = { color: palette.soft }
  titleSlide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.18,
    h: 7.5,
    fill: { color: palette.accent },
    line: { color: palette.accent }
  })
  titleSlide.addText(title || translate(locale, 'Презентация'), {
    x: 0.9,
    y: 2.1,
    w: 11.5,
    h: 1.8,
    fontSize: 42,
    bold: true,
    color: palette.ink,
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
      color: palette.muted,
      fontFace: 'Segoe UI'
    })
  }
  titleSlide.addShape(pptx.ShapeType.line, {
    x: 0.95,
    y: 3.95,
    w: 2.2,
    h: 0,
    line: { color: palette.accent, width: 2 }
  })
  titleSlide.addText(locale === 'en' ? 'Created with Assistant' : 'Создано в Assistant', {
    x: 0.95,
    y: 6.6,
    w: 5,
    h: 0.4,
    fontSize: 10,
    color: palette.muted,
    fontFace: 'Segoe UI'
  })

  const total = slides.length + 1

  slides.slice(0, 60).forEach((spec, index) => {
    const slideTitle = String(
      spec.title ?? translate(locale, 'Слайд {number}', { number: index + 2 })
    )
    const bullets = (spec.bullets ?? []).map((b) => plainText(String(b))).filter(Boolean)
    const hasImage = Boolean(spec.imagePath && fs.existsSync(spec.imagePath))
    const isSection =
      spec.layout === 'section' ||
      (!bullets.length &&
        !spec.text &&
        !hasImage &&
        !spec.table &&
        !spec.chart &&
        spec.layout !== 'quote')

    const slide = pptx.addSlide()

    if (isSection) {
      slide.background = { color: palette.section }
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 3.35,
        w: 2.4,
        h: 0.08,
        fill: { color: palette.accent },
        line: { color: palette.accent }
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
        color: 'B8C0CE',
        align: 'right',
        fontFace: 'Segoe UI'
      })
      if (spec.notes) slide.addNotes(spec.notes)
      return
    }

    if (spec.layout === 'full-image' && hasImage) {
      slide.background = { color: palette.ink }
      try {
        slide.addImage({
          path: spec.imagePath!,
          x: 0,
          y: 0,
          w: 13.333,
          h: 7.5,
          sizing: { type: 'cover', w: 13.333, h: 7.5 }
        })
      } catch {
        // ignore
      }
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 5.3,
        w: 13.333,
        h: 2.2,
        fill: { color: '000000', transparency: 35 },
        line: { color: '000000', transparency: 35 }
      })
      slide.addText(slideTitle, {
        x: 0.75,
        y: 5.55,
        w: 11.8,
        h: 1.2,
        fontSize: 32,
        bold: true,
        color: 'FFFFFF',
        fontFace: 'Segoe UI Semibold',
        valign: 'middle'
      })
      if (spec.notes) slide.addNotes(String(spec.notes))
      return
    }

    if (spec.layout === 'quote') {
      slide.background = { color: palette.soft }
      slide.addText('“', {
        x: 0.8,
        y: 0.5,
        w: 1,
        h: 1,
        fontSize: 80,
        color: palette.accent,
        fontFace: 'Georgia'
      })
      slide.addText(String(spec.text ?? bullets.join('\n')), {
        x: 1.2,
        y: 2.0,
        w: 10.9,
        h: 3.2,
        fontSize: 30,
        italic: true,
        color: palette.ink,
        fontFace: 'Segoe UI',
        valign: 'middle'
      })
      if (slideTitle) {
        slide.addText(slideTitle, {
          x: 1.2,
          y: 5.5,
          w: 10.9,
          h: 0.6,
          fontSize: 14,
          color: palette.muted,
          fontFace: 'Segoe UI'
        })
      }
      if (spec.notes) slide.addNotes(String(spec.notes))
      return
    }

    const imageLeft = hasImage && spec.layout === 'image-left'
    const textWidth = hasImage ? 6.2 : 11.9
    addSlideFrame(
      pptx,
      slide,
      slideTitle,
      index + 2,
      total,
      textWidth,
      palette,
      translate(locale, 'Помощник')
    )

    let y = 1.6
    let contentHeight = 4.9

    if (hasImage) {
      try {
        slide.addImage({
          path: spec.imagePath!,
          x: imageLeft ? 0.55 : 6.95,
          y: 1.6,
          w: 5.8,
          h: 4.9,
          sizing: { type: 'contain', w: 5.8, h: 4.9 }
        })
        y = 1.6
      } catch {
        // ignore
      }
    }

    const textX = imageLeft ? 6.9 : 0.75

    if (bullets.length) {
      const fontSize = bullets.length <= 4 ? 20 : bullets.length <= 7 ? 18 : 16
      slide.addText(
        bullets.map((text) => ({
          text,
          options: {
            bullet: { indent: 18 },
            breakLine: true,
            fontSize,
            color: palette.ink,
            fontFace: 'Segoe UI',
            paraSpaceAfter: 10
          }
        })),
        {
          x: textX,
          y,
          w: textWidth,
          h: spec.table || spec.chart ? 1.9 : contentHeight,
          valign: 'top',
          margin: 0
        }
      )
      y += spec.table || spec.chart ? 1.9 : 0.2
    }

    if (spec.text && !bullets.length && !spec.table && !spec.chart) {
      slide.addText(String(spec.text), {
        x: textX,
        y: 1.7,
        w: textWidth,
        h: 4.7,
        fontSize: 15,
        color: palette.muted,
        fontFace: 'Segoe UI',
        valign: 'top',
        margin: 0
      })
    }

    if (spec.table) {
      const rows = [
        (spec.table.headers ?? []).map((cell) => String(cell)),
        ...(spec.table.rows ?? []).map((row) => row.map((cell) => String(cell)))
      ].filter((row) => row.length)
      if (rows.length) {
        const tableRows = rows.map((row, rowIndex) =>
          row.map((cell) => ({
            text: cell,
            options: {
              bold: rowIndex === 0,
              color: palette.ink,
              fill: { color: rowIndex === 0 ? palette.soft : palette.bg },
              fontSize: rows.length > 8 ? 10 : 12
            }
          }))
        )
        slide.addTable(tableRows, {
          x: imageLeft ? 6.9 : 0.75,
          y,
          w: textWidth,
          border: { type: 'solid', pt: 0.5, color: palette.line },
          valign: 'middle',
          autoPage: false
        })
      }
    }

    if (spec.chart && spec.chart.series?.length) {
      const chartType = (
        {
          bar: 'bar',
          line: 'line',
          pie: 'pie',
          doughnut: 'doughnut'
        } as const
      )[spec.chart.type]
      const data = spec.chart.series.map((series) => ({
        name: series.name,
        labels: spec.chart!.categories,
        values: series.values
      }))
      try {
        slide.addChart(chartType as any, data, {
          x: imageLeft ? 6.9 : 0.75,
          y,
          w: textWidth,
          h: 3.0,
          showLegend: true,
          legendPos: 'b',
          catAxisLabelColor: palette.muted,
          valAxisLabelColor: palette.muted,
          chartColors: [palette.accent, palette.section, 'C9A227', '7A9E7E', '8E6C88']
        })
      } catch {
        // ignore unsupported chart
      }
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
    label: (args, locale) =>
      translate(locale, 'Создаю документ «{name}»', {
        name: path.basename(String(args.path ?? ''))
      }),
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
    label: (args, locale) =>
      translate(locale, 'Создаю таблицу «{name}»', {
        name: path.basename(String(args.path ?? ''))
      }),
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
        theme: {
          type: 'string',
          enum: ['warm', 'navy', 'forest', 'minimal'],
          description: 'Цветовая тема: warm, navy, forest или minimal.'
        },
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
              },
              imageUrl: {
                type: 'string',
                description: 'Прямая ссылка на картинку для слайда (необязательно).'
              },
              layout: {
                type: 'string',
                enum: ['bullets', 'image-right', 'image-left', 'full-image', 'section', 'quote'],
                description: 'Макет слайда.'
              },
              table: {
                type: 'object',
                properties: {
                  headers: { type: 'array', items: { type: 'string' } },
                  rows: {
                    type: 'array',
                    items: { type: 'array', items: { type: 'string' } }
                  }
                },
                description: 'Таблица на слайде (необязательно).'
              },
              chart: {
                type: 'object',
                properties: {
                  type: {
                    type: 'string',
                    enum: ['bar', 'line', 'pie', 'doughnut']
                  },
                  categories: { type: 'array', items: { type: 'string' } },
                  series: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        name: { type: 'string' },
                        values: { type: 'array', items: { type: 'number' } }
                      },
                      required: ['name', 'values']
                    }
                  }
                },
                required: ['type', 'categories', 'series'],
                description: 'Диаграмма на слайде (необязательно).'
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
    label: (args, locale) =>
      translate(locale, 'Создаю презентацию «{name}»', {
        name: path.basename(String(args.path ?? ''))
      }),
    run: async (args, ctx) => {
      try {
        const target = uniquePath(
          withExtension(resolveSafePath(ctx, args.path), '.pptx')
        )
        ensureParent(target)
        const title = String(args.title ?? 'Презентация')
        const subtitle = String(args.subtitle ?? '')
        const rawSlides = Array.isArray(args.slides) ? args.slides : []
        const slides: SlideSpec[] = []
        for (const slide of rawSlides as any[]) {
          let imagePath: string | undefined
          if (typeof slide.imagePath === 'string' && slide.imagePath.trim()) {
            try {
              const resolved = resolveSafePath(ctx, slide.imagePath)
              if (fs.existsSync(resolved)) imagePath = resolved
            } catch {
              imagePath = undefined
            }
          }
          if (!imagePath && typeof slide.imageUrl === 'string' && slide.imageUrl.trim()) {
            imagePath = (await downloadImageToCache(slide.imageUrl.trim())) ?? undefined
          }
          slides.push({
            title: String(slide.title ?? ''),
            bullets: Array.isArray(slide.bullets)
              ? slide.bullets.map((b: unknown) => String(b))
              : [],
            text: slide.text ? String(slide.text) : undefined,
            notes: slide.notes ? String(slide.notes) : undefined,
            imagePath,
            layout:
              slide.layout === 'image-right' ||
              slide.layout === 'image-left' ||
              slide.layout === 'full-image' ||
              slide.layout === 'section' ||
              slide.layout === 'quote' ||
              slide.layout === 'bullets'
                ? slide.layout
                : undefined,
            table:
              slide.table && typeof slide.table === 'object'
                ? {
                    headers: Array.isArray(slide.table.headers)
                      ? slide.table.headers.map(String)
                      : [],
                    rows: Array.isArray(slide.table.rows)
                      ? slide.table.rows.map((row: unknown[]) =>
                          Array.isArray(row) ? row.map(String) : []
                        )
                      : []
                  }
                : undefined,
            chart:
              slide.chart && typeof slide.chart === 'object'
                ? {
                    type:
                      slide.chart.type === 'line' ||
                      slide.chart.type === 'pie' ||
                      slide.chart.type === 'doughnut'
                        ? slide.chart.type
                        : 'bar',
                    categories: Array.isArray(slide.chart.categories)
                      ? slide.chart.categories.map(String)
                      : [],
                    series: Array.isArray(slide.chart.series)
                      ? slide.chart.series.map((item: any) => ({
                          name: String(item.name ?? ''),
                          values: Array.isArray(item.values)
                            ? item.values.map((value: unknown) => Number(value) || 0)
                            : []
                        }))
                      : []
                  }
                : undefined
          })
        }
        const theme =
          args.theme === 'navy' ||
          args.theme === 'forest' ||
          args.theme === 'minimal'
            ? args.theme
            : 'warm'
        const buffer = await buildPptx(title, subtitle, slides, theme, ctx.locale)
        fs.writeFileSync(target, buffer)
        return ok(
          translate(ctx.locale, 'Презентация создана: «{name}» ({size}, слайдов: {slides}).', {
            name: relativeDisplay(ctx, target),
            size: formatBytes(buffer.length),
            slides: slides.length + 1
          }),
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
  },
  {
    name: 'edit_document',
    description:
      'Edit an existing Word (.docx) document: replace text or append new Markdown content to the end. Creates a backup in the .backups folder first. Use this instead of recreating the document when the user asks to change an existing file.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the existing .docx file' },
        operations: {
          type: 'array',
          description:
            'Edit operations. replace: find and replace text. append: add Markdown content at the end.',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['replace', 'append'] },
              find: { type: 'string', description: 'Text to find (replace)' },
              replace: { type: 'string', description: 'Replacement text (replace)' },
              all: {
                type: 'boolean',
                description: 'Replace all occurrences, default true'
              },
              content: {
                type: 'string',
                description: 'Markdown content to append (append)'
              },
              newPage: {
                type: 'boolean',
                description: 'Start appended content on a new page'
              }
            },
            required: ['type'],
            additionalProperties: false
          }
        }
      },
      required: ['path', 'operations'],
      additionalProperties: false
    },
    label: (args, locale) =>
      translate(locale, 'Редактирую документ «{name}»', {
        name: path.basename(String(args.path ?? ''))
      }),
    run: async (args, ctx) => {
      try {
        const target = resolveSafePath(ctx, args.path)
        if (!fs.existsSync(target)) {
          return { ok: false, summary: translate(ctx.locale, 'Файл не найден') }
        }
        if (path.extname(target).toLowerCase() !== '.docx') {
          return {
            ok: false,
            summary: translate(ctx.locale, 'Редактирование поддерживается только для файлов .docx')
          }
        }
        backupOriginal(target)
        const buffer = fs.readFileSync(target)
        const operations = Array.isArray(args.operations)
          ? (args.operations as Array<Record<string, unknown>>)
          : []
        const result = await editDocxBuffer(buffer, operations)
        fs.writeFileSync(target, result.buffer)
        const stat = fs.statSync(target)
        return {
          ok: true,
          summary: translate(
            ctx.locale,
            'Документ изменён: «{name}» (замен: {replaced}, добавлено: {appended}).',
            {
              name: relativeDisplay(ctx, target),
              replaced: result.replaced,
              appended: result.appended ? (ctx.locale === 'en' ? 'yes' : 'да') : ctx.locale === 'en' ? 'no' : 'нет'
            }
          ),
          files: [
            {
              path: target,
              name: path.basename(target),
              kind: 'docx',
              size: stat.size
            }
          ]
        }
      } catch (error) {
        return {
          ok: false,
          summary: translate(ctx.locale, 'Не удалось изменить документ: {error}', {
            error: error instanceof Error ? error.message : String(error)
          })
        }
      }
    }
  },
  {
    name: 'edit_spreadsheet',
    description:
      'Edit an existing Excel (.xlsx) spreadsheet: set cells, write ranges, add rows, add/rename/delete sheets. Creates a backup in the .backups folder first.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the existing .xlsx file' },
        operations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['set', 'setRange', 'addRows', 'addSheet', 'renameSheet', 'deleteSheet']
              },
              sheet: { type: 'string', description: 'Sheet name (default: first sheet)' },
              cell: { type: 'string', description: 'Cell address, for example B2' },
              value: { description: 'Value for set' },
              start: { type: 'string', description: 'Top-left cell for setRange' },
              values: {
                type: 'array',
                items: { type: 'array', items: {} },
                description: 'Rows for setRange'
              },
              rows: {
                type: 'array',
                items: { type: 'array', items: {} },
                description: 'Rows for addRows'
              },
              name: { type: 'string', description: 'Sheet name for addSheet' },
              from: { type: 'string', description: 'Current sheet name for renameSheet' },
              to: { type: 'string', description: 'New sheet name for renameSheet' }
            },
            required: ['type'],
            additionalProperties: false
          }
        }
      },
      required: ['path', 'operations'],
      additionalProperties: false
    },
    label: (args, locale) =>
      translate(locale, 'Редактирую таблицу «{name}»', {
        name: path.basename(String(args.path ?? ''))
      }),
    run: async (args, ctx) => {
      try {
        const target = resolveSafePath(ctx, args.path)
        if (!fs.existsSync(target)) {
          return { ok: false, summary: translate(ctx.locale, 'Файл не найден') }
        }
        if (path.extname(target).toLowerCase() !== '.xlsx') {
          return {
            ok: false,
            summary: translate(ctx.locale, 'Редактирование поддерживается только для файлов .xlsx')
          }
        }
        backupOriginal(target)
        const workbook = new ExcelJS.Workbook()
        await workbook.xlsx.load(fs.readFileSync(target) as unknown as ArrayBuffer)
        const operations = Array.isArray(args.operations)
          ? (args.operations as Array<Record<string, unknown>>)
          : []

        for (const operation of operations) {
          const type = String(operation.type ?? '')
          const sheetName = operation.sheet ? String(operation.sheet) : ''
          const worksheet =
            (sheetName && workbook.getWorksheet(sheetName)) ||
            (sheetName
              ? workbook.addWorksheet(sheetName)
              : workbook.worksheets[0] ?? workbook.addWorksheet('Sheet1'))

          if (type === 'set') {
            const cell = worksheet.getCell(String(operation.cell ?? 'A1'))
            const value = operation.value
            if (typeof value === 'string' && value.startsWith('=') && value.length > 1) {
              cell.value = { formula: value.slice(1) }
            } else {
              cell.value = value as ExcelJS.CellValue
            }
          } else if (type === 'setRange') {
            const start = worksheet.getCell(String(operation.start ?? 'A1'))
            const rows = Array.isArray(operation.values) ? operation.values : []
            rows.forEach((row, rowOffset) => {
              if (!Array.isArray(row)) return
              row.forEach((value, colOffset) => {
                worksheet.getCell(start.row + rowOffset, start.col + colOffset).value =
                  value as ExcelJS.CellValue
              })
            })
          } else if (type === 'addRows') {
            const rows = Array.isArray(operation.rows) ? operation.rows : []
            for (const row of rows) {
              if (Array.isArray(row)) worksheet.addRow(row)
            }
          } else if (type === 'addSheet') {
            const name = String(operation.name ?? 'Sheet')
            if (!workbook.getWorksheet(name)) workbook.addWorksheet(name)
          } else if (type === 'renameSheet') {
            const from = String(operation.from ?? '')
            const to = String(operation.to ?? '')
            const source = workbook.getWorksheet(from)
            if (source && to) source.name = to
          } else if (type === 'deleteSheet') {
            const name = String(operation.name ?? '')
            const source = name ? workbook.getWorksheet(name) : undefined
            if (source) workbook.removeWorksheet(source.id)
          }
        }

        const buffer = Buffer.from(await workbook.xlsx.writeBuffer())
        fs.writeFileSync(target, buffer)
        const stat = fs.statSync(target)
        return {
          ok: true,
          summary: translate(ctx.locale, 'Таблица изменена: «{name}» ({size}).', {
            name: relativeDisplay(ctx, target),
            size: formatBytes(stat.size)
          }),
          files: [
            {
              path: target,
              name: path.basename(target),
              kind: 'xlsx',
              size: stat.size
            }
          ]
        }
      } catch (error) {
        return {
          ok: false,
          summary: translate(ctx.locale, 'Не удалось изменить таблицу: {error}', {
            error: error instanceof Error ? error.message : String(error)
          })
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
