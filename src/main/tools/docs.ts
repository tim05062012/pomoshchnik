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

interface SlideStat {
  value?: string
  label?: string
  detail?: string
}

interface SlideSpec {
  title?: string
  kicker?: string
  subtitle?: string
  bullets?: string[]
  text?: string
  notes?: string
  imagePath?: string
  imageUrl?: string
  imageQuery?: string
  imageCredit?: string
  layout?:
    | 'bullets'
    | 'cards'
    | 'stats'
    | 'image-right'
    | 'image-left'
    | 'full-image'
    | 'section'
    | 'quote'
  stats?: SlideStat[]
  table?: { headers?: string[]; rows?: string[][] }
  chart?: {
    type: 'bar' | 'line' | 'pie' | 'doughnut'
    categories: string[]
    series: Array<{ name: string; values: number[] }>
  }
}

interface Palette {
  bg: string
  card: string
  soft: string
  ink: string
  accent: string
  accent2: string
  muted: string
  line: string
  section: string
  sectionInk: string
  onAccent: string
  dark: boolean
}

export const PPTX_THEME_IDS = [
  'warm',
  'navy',
  'forest',
  'minimal',
  'midnight',
  'violet',
  'sunset',
  'ocean'
] as const

export type PptxThemeId = (typeof PPTX_THEME_IDS)[number]

const PALETTES: Record<PptxThemeId, Palette> = {
  warm: {
    bg: 'FFFDF9',
    card: 'FBF6EF',
    soft: 'F3EADF',
    ink: '241E18',
    accent: 'C0562F',
    accent2: '2F6B57',
    muted: '71685D',
    line: 'E7DCCB',
    section: '241E18',
    sectionInk: 'FFFDF9',
    onAccent: 'FFFFFF',
    dark: false
  },
  navy: {
    bg: 'F6F9FC',
    card: 'FFFFFF',
    soft: 'E7F0F7',
    ink: '0F2137',
    accent: '2563A8',
    accent2: 'E07A3F',
    muted: '5D6E80',
    line: 'D6E1EB',
    section: '0F2137',
    sectionInk: 'FFFFFF',
    onAccent: 'FFFFFF',
    dark: false
  },
  forest: {
    bg: 'F7FAF5',
    card: 'FFFFFF',
    soft: 'E7F1E4',
    ink: '1B3326',
    accent: '3F7A57',
    accent2: 'C98B3A',
    muted: '5D6D60',
    line: 'D5E2D4',
    section: '1B3326',
    sectionInk: 'FFFFFF',
    onAccent: 'FFFFFF',
    dark: false
  },
  minimal: {
    bg: 'FFFFFF',
    card: 'F7F7F5',
    soft: 'F0F0ED',
    ink: '181818',
    accent: '181818',
    accent2: 'C0562F',
    muted: '6C6C6C',
    line: 'E4E4E1',
    section: '181818',
    sectionInk: 'FFFFFF',
    onAccent: 'FFFFFF',
    dark: false
  },
  midnight: {
    bg: '0B1020',
    card: '131A30',
    soft: '18213C',
    ink: 'F4F7FB',
    accent: '6EA8FE',
    accent2: 'F4A261',
    muted: '9BA8C2',
    line: '25304D',
    section: '050914',
    sectionInk: 'FFFFFF',
    onAccent: '07101F',
    dark: true
  },
  violet: {
    bg: 'FAF7FF',
    card: 'FFFFFF',
    soft: 'EEE7FF',
    ink: '1F1738',
    accent: '6D4AE6',
    accent2: 'E85D75',
    muted: '675F7D',
    line: 'E0D8F5',
    section: '1F1738',
    sectionInk: 'FFFFFF',
    onAccent: 'FFFFFF',
    dark: false
  },
  sunset: {
    bg: 'FFF9F3',
    card: 'FFFFFF',
    soft: 'FFEDDE',
    ink: '2C1C14',
    accent: 'E2583A',
    accent2: '2E7D6B',
    muted: '7A655A',
    line: 'F0DBC9',
    section: '2C1C14',
    sectionInk: 'FFFFFF',
    onAccent: 'FFFFFF',
    dark: false
  },
  ocean: {
    bg: 'F4FBFA',
    card: 'FFFFFF',
    soft: 'E1F4F0',
    ink: '102F33',
    accent: '0E8F8A',
    accent2: 'F2994A',
    muted: '587274',
    line: 'CEE6E2',
    section: '102F33',
    sectionInk: 'FFFFFF',
    onAccent: 'FFFFFF',
    dark: false
  }
}

export function pickPptxTheme(title: string): PptxThemeId {
  let hash = 0
  for (const char of title) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return PPTX_THEME_IDS[hash % PPTX_THEME_IDS.length]
}

const NO_LINE = (color: string): Record<string, unknown> => ({
  color,
  transparency: 100
})

function plainTitle(value: string, max = 90): string {
  const text = plainText(value).replace(/\s+/g, ' ').trim()
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text
}

function addDecor(pptx: PptxGenJS, slide: any, palette: Palette, variant: number): void {
  const fill = (color: string, transparency: number): Record<string, unknown> => ({
    color,
    transparency
  })
  const kind = variant % 3
  if (kind === 0) {
    slide.addShape(pptx.ShapeType.ellipse, {
      x: 11.5,
      y: -2.1,
      w: 4.2,
      h: 4.2,
      fill: fill(palette.accent, palette.dark ? 88 : 92),
      line: NO_LINE(palette.accent)
    })
    slide.addShape(pptx.ShapeType.ellipse, {
      x: 12.3,
      y: 4.6,
      w: 2.4,
      h: 2.4,
      fill: fill(palette.accent2, palette.dark ? 88 : 92),
      line: NO_LINE(palette.accent2)
    })
  } else if (kind === 1) {
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 5; col++) {
        slide.addShape(pptx.ShapeType.ellipse, {
          x: 11.35 + col * 0.27,
          y: 0.5 + row * 0.27,
          w: 0.055,
          h: 0.055,
          fill: fill(palette.accent, palette.dark ? 45 : 55),
          line: NO_LINE(palette.accent)
        })
      }
    }
  } else {
    slide.addShape(pptx.ShapeType.rect, {
      x: 12.78,
      y: 0,
      w: 0.24,
      h: 2.5,
      fill: fill(palette.accent, palette.dark ? 55 : 82),
      line: NO_LINE(palette.accent)
    })
    slide.addShape(pptx.ShapeType.rect, {
      x: 13.12,
      y: 0,
      w: 0.1,
      h: 3.6,
      fill: fill(palette.accent2, palette.dark ? 50 : 80),
      line: NO_LINE(palette.accent2)
    })
  }
}

function addFooter(
  pptx: PptxGenJS,
  slide: any,
  palette: Palette,
  page: number,
  total: number,
  label: string,
  credit?: string
): void {
  slide.addText(plainTitle(label, 52), {
    x: 0.65,
    y: 7.14,
    w: 5.2,
    h: 0.22,
    fontSize: 8.5,
    color: palette.muted,
    fontFace: 'Segoe UI',
    margin: 0
  })
  if (credit) {
    slide.addText(`Фото: ${plainTitle(credit, 64)}`, {
      x: 5.9,
      y: 7.14,
      w: 5.7,
      h: 0.22,
      fontSize: 7.5,
      color: palette.muted,
      fontFace: 'Segoe UI',
      align: 'right',
      margin: 0
    })
  }
  slide.addText(`${String(page).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, {
    x: 11.65,
    y: 7.14,
    w: 1.05,
    h: 0.22,
    fontSize: 8.5,
    color: palette.muted,
    fontFace: 'Segoe UI',
    align: 'right',
    margin: 0
  })
  void pptx
}

function addContentHeader(
  pptx: PptxGenJS,
  slide: any,
  palette: Palette,
  title: string,
  kicker: string | undefined,
  width: number
): number {
  let titleY = 0.46
  if (kicker) {
    slide.addText(kicker.toUpperCase().slice(0, 48), {
      x: 0.67,
      y: 0.36,
      w: width,
      h: 0.28,
      fontSize: 10,
      bold: true,
      color: palette.accent,
      fontFace: 'Segoe UI',
      charSpacing: 1.4,
      margin: 0
    })
    titleY = 0.66
  }
  const size = title.length > 60 ? 23 : title.length > 42 ? 26 : 29
  slide.addText(title, {
    x: 0.65,
    y: titleY,
    w: width,
    h: 0.82,
    fontSize: size,
    bold: true,
    color: palette.ink,
    fontFace: 'Segoe UI',
    valign: 'middle',
    margin: 0
  })
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.67,
    y: titleY + 0.86,
    w: 0.78,
    h: 0.055,
    fill: { color: palette.accent, transparency: 0 },
    line: NO_LINE(palette.accent)
  })
  return titleY + 1.12
}

function addImage(
  pptx: PptxGenJS,
  slide: any,
  palette: Palette,
  pathValue: string,
  x: number,
  y: number,
  w: number,
  h: number,
  cover = true
): void {
  slide.addShape(pptx.ShapeType.rect, {
    x: x + 0.14,
    y: y + 0.14,
    w,
    h,
    fill: { color: palette.accent, transparency: palette.dark ? 60 : 76 },
    line: NO_LINE(palette.accent)
  })
  try {
    slide.addImage({
      path: pathValue,
      x,
      y,
      w,
      h,
      sizing: { type: cover ? 'cover' : 'contain', w, h }
    })
  } catch {
    slide.addShape(pptx.ShapeType.rect, {
      x,
      y,
      w,
      h,
      fill: { color: palette.soft, transparency: 0 },
      line: { color: palette.line, width: 1 }
    })
  }
}

function splitCardText(text: string): { title: string; body: string } {
  const match = /^([^:]{1,64}):\s+(.+)$/.exec(text)
  if (match) return { title: match[1].trim(), body: match[2].trim() }
  return { title: text, body: '' }
}

function estimateTextLines(
  text: string,
  widthInches: number,
  fontSize: number,
  factor = 0.56
): number {
  const usableWidthPt = Math.max(24, widthInches * 72)
  const charWidthPt = Math.max(4, fontSize * factor)
  const charsPerLine = Math.max(6, Math.floor(usableWidthPt / charWidthPt))
  const effective = Math.max(4, Math.floor(charsPerLine * 0.9))
  let lines = 0
  for (const paragraph of String(text).split(/\r?\n/)) {
    lines += Math.max(1, Math.ceil(paragraph.length / effective))
  }
  return Math.max(1, lines)
}

function addNumberedRows(
  pptx: PptxGenJS,
  slide: any,
  palette: Palette,
  bullets: string[],
  x: number,
  y: number,
  w: number,
  h: number,
  options: { fontSize?: number; minFont?: number; background?: boolean; marker?: boolean } = {}
): void {
  if (!bullets.length) return
  let fontSize = options.fontSize ?? 17
  const minFont = options.minFont ?? 10
  const gap = 0.12
  const cols = bullets.length > 7 && w > 7 ? 2 : 1
  const rowCount = Math.ceil(bullets.length / cols)
  const colW = (w - (cols - 1) * 0.3) / cols

  const measure = (
    size: number
  ): { heights: number[]; columns: number[][] } => {
    const padding = options.background === false ? 0.18 : 0.26
    const heights = bullets.map((bullet) => {
      const lines = estimateTextLines(bullet, colW - 0.72, size)
      const lineHeight = (size * 1.36) / 72
      return Math.max(options.background === false ? 0.42 : 0.52, lines * lineHeight + padding)
    })
    const columns = Array.from({ length: cols }, (_, column) =>
      heights.slice(column * rowCount, (column + 1) * rowCount)
    )
    return { heights, columns }
  }

  const columnTotal = (heights: number[]): number =>
    heights.reduce((sum, value) => sum + value, 0) + Math.max(0, heights.length - 1) * gap

  let metrics = measure(fontSize)
  while (
    fontSize > minFont &&
    metrics.columns.some((column) => columnTotal(column) > h + 0.01)
  ) {
    fontSize -= 1
    metrics = measure(fontSize)
  }

  for (let column = 0; column < cols; column++) {
    const columnHeights = metrics.columns[column]
    let total = columnTotal(columnHeights)
    // Keep rows readable and centered in the available area.
    const scale = total > h ? h / total : 1
    total = Math.min(total, h)
    let cursorY = y + Math.max(0, (h - total) / 2)
    for (let row = 0; row < columnHeights.length; row++) {
      const index = column * rowCount + row
      const bullet = bullets[index]
      const rowH = columnHeights[row] * scale
      const xPos = x + column * (colW + 0.3)
      if (options.background !== false) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: xPos,
          y: cursorY,
          w: colW,
          h: rowH,
          rectRadius: 0.09,
          fill: { color: palette.card, transparency: 0 },
          line: { color: palette.line, width: 0.75 }
        })
      }
      if (options.marker !== false) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: xPos + 0.14,
          y: cursorY + rowH / 2 - 0.17,
          w: 0.34,
          h: 0.34,
          rectRadius: 0.08,
          fill: { color: palette.accent, transparency: 0 },
          line: NO_LINE(palette.accent)
        })
        slide.addText(String(index + 1), {
          x: xPos + 0.14,
          y: cursorY + rowH / 2 - 0.135,
          w: 0.34,
          h: 0.28,
          fontSize: Math.min(11, Math.max(8, fontSize - 3)),
          bold: true,
          color: palette.onAccent,
          fontFace: 'Segoe UI',
          align: 'center',
          valign: 'middle',
          margin: 0
        })
      }
      slide.addText(bullet, {
        x: xPos + 0.6,
        y: cursorY + 0.03,
        w: colW - 0.74,
        h: rowH - 0.06,
        fontSize,
        color: palette.ink,
        fontFace: 'Segoe UI',
        valign: 'middle',
        margin: 0,
        breakLine: false
      })
      cursorY += rowH + gap
    }
  }
}

function addCardsGrid(
  pptx: PptxGenJS,
  slide: any,
  palette: Palette,
  bullets: string[],
  x: number,
  y: number,
  w: number,
  h: number,
  leadText?: string
): void {
  if (!bullets.length) return
  const count = Math.min(bullets.length, 9)
  const cols = count === 1 ? 1 : count === 2 || count === 4 ? 2 : 3
  const rows = Math.ceil(count / cols)
  const gap = 0.24
  const cardW = (w - gap * (cols - 1)) / cols
  const rawCardH = (h - gap * (rows - 1)) / rows
  const cardH = rows === 1 ? Math.min(rawCardH, 3.35) : Math.min(rawCardH, 2.65)
  const gridH = rows * cardH + gap * (rows - 1)
  const yStart = y + Math.max(0, (h - gridH) / 2)
  const innerW = cardW - 0.48
  const compact = cardH < 1.9 || count > 4

  bullets.slice(0, 9).forEach((bullet, index) => {
    const col = index % cols
    const row = Math.floor(index / cols)
    const cx = x + col * (cardW + gap)
    const cy = yStart + row * (cardH + gap)
    const parsed = splitCardText(bullet)
    let titleSize = compact ? 14.5 : cardH > 2.2 ? 19 : 17
    let bodySize = compact ? 11 : cardH > 2.2 ? 13 : 12
    const available = cardH - 0.78
    let titleLines = estimateTextLines(parsed.title, innerW, titleSize, 0.56)
    let bodyLines = parsed.body ? estimateTextLines(parsed.body, innerW, bodySize, 0.54) : 0
    const needed = (): number =>
      (titleLines * titleSize * 1.34) / 72 +
      (parsed.body ? 0.12 + (bodyLines * bodySize * 1.36) / 72 : 0)
    while (needed() > available && (bodySize > 10 || titleSize > 13)) {
      if (bodySize > 10 && parsed.body) {
        bodySize -= 0.5
        bodyLines = estimateTextLines(parsed.body, innerW, bodySize, 0.54)
      } else if (titleSize > 13) {
        titleSize -= 0.5
        titleLines = estimateTextLines(parsed.title, innerW, titleSize, 0.56)
      } else {
        break
      }
    }
    const titleH = (titleLines * titleSize * 1.34) / 72
    const bodyY = cy + 0.46 + titleH + 0.12

    slide.addShape(pptx.ShapeType.roundRect, {
      x: cx,
      y: cy,
      w: cardW,
      h: cardH,
      rectRadius: 0.1,
      fill: { color: palette.card, transparency: 0 },
      line: { color: palette.line, width: 0.9 }
    })
    slide.addShape(pptx.ShapeType.roundRect, {
      x: cx + 0.22,
      y: cy + 0.22,
      w: 0.5,
      h: 0.08,
      rectRadius: 0.04,
      fill: { color: index % 2 === 0 ? palette.accent : palette.accent2, transparency: 0 },
      line: NO_LINE(palette.accent)
    })
    slide.addText(String(index + 1).padStart(2, '0'), {
      x: cx + cardW - 0.8,
      y: cy + 0.18,
      w: 0.58,
      h: 0.3,
      fontSize: 11,
      bold: true,
      color: palette.muted,
      align: 'right',
      fontFace: 'Segoe UI',
      margin: 0
    })
    slide.addText(parsed.title, {
      x: cx + 0.24,
      y: cy + 0.43,
      w: innerW,
      h: titleH + 0.08,
      fontSize: titleSize,
      bold: true,
      color: palette.ink,
      fontFace: 'Segoe UI',
      valign: 'top',
      margin: 0
    })
    if (parsed.body) {
      slide.addText(parsed.body, {
        x: cx + 0.24,
        y: bodyY,
        w: innerW,
        h: Math.max(0.24, cy + cardH - 0.16 - bodyY),
        fontSize: bodySize,
        color: palette.muted,
        fontFace: 'Segoe UI',
        valign: 'top',
        margin: 0
      })
    }
  })
  if (leadText) {
    slide.addText(leadText, {
      x,
      y: y + h + 0.08,
      w,
      h: 0.3,
      fontSize: 11,
      color: palette.muted,
      fontFace: 'Segoe UI',
      margin: 0
    })
  }
}

function addStatsGrid(
  pptx: PptxGenJS,
  slide: any,
  palette: Palette,
  stats: SlideStat[],
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const items = stats.slice(0, 6)
  if (!items.length) return
  const cols = items.length <= 2 ? items.length : items.length === 3 ? 3 : items.length === 4 ? 2 : 3
  const rows = Math.ceil(items.length / cols)
  const gap = 0.24
  const cardW = (w - gap * (cols - 1)) / cols
  const rawCardH = (h - gap * (rows - 1)) / rows
  const cardH = rows === 1 ? Math.min(rawCardH, 3.15) : Math.min(rawCardH, 2.6)
  const gridH = rows * cardH + gap * (rows - 1)
  const yStart = y + Math.max(0, (h - gridH) / 2)

  items.forEach((item, index) => {
    const col = index % cols
    const row = Math.floor(index / cols)
    const cx = x + col * (cardW + gap)
    const cy = yStart + row * (cardH + gap)
    const innerW = cardW - 0.48
    slide.addShape(pptx.ShapeType.roundRect, {
      x: cx,
      y: cy,
      w: cardW,
      h: cardH,
      rectRadius: 0.1,
      fill: { color: palette.soft, transparency: 0 },
      line: { color: palette.line, width: 0.8 }
    })
    slide.addShape(pptx.ShapeType.rect, {
      x: cx + 0.24,
      y: cy + 0.24,
      w: 0.58,
      h: 0.08,
      fill: { color: index % 2 === 0 ? palette.accent : palette.accent2, transparency: 0 },
      line: NO_LINE(palette.accent)
    })
    const value = plainTitle(item.value ?? '', 18)
    const valueSize = value.length > 10 ? 28 : value.length > 6 ? 34 : 40
    const valueH = Math.min(0.95, cardH * 0.4)
    slide.addText(value, {
      x: cx + 0.24,
      y: cy + 0.44,
      w: innerW,
      h: valueH,
      fontSize: valueSize,
      bold: true,
      color: palette.ink,
      fontFace: 'Segoe UI',
      valign: 'middle',
      margin: 0
    })
    const labelY = cy + 0.44 + valueH + 0.02
    const labelH = 0.44
    slide.addText(plainTitle(item.label ?? '', 80), {
      x: cx + 0.24,
      y: labelY,
      w: innerW,
      h: labelH,
      fontSize: 13,
      bold: true,
      color: palette.ink,
      fontFace: 'Segoe UI',
      valign: 'top',
      margin: 0
    })
    if (item.detail) {
      const detailY = labelY + labelH
      slide.addText(plainTitle(item.detail, 180), {
        x: cx + 0.24,
        y: detailY,
        w: innerW,
        h: Math.max(0.22, cy + cardH - 0.12 - detailY),
        fontSize: 10.5,
        color: palette.muted,
        fontFace: 'Segoe UI',
        valign: 'top',
        margin: 0
      })
    }
  })
}

function addTable(
  pptx: PptxGenJS,
  slide: any,
  palette: Palette,
  table: { headers?: string[]; rows?: string[][] },
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const rows = [
    (table.headers ?? []).map((cell) => plainTitle(String(cell), 120)),
    ...(table.rows ?? []).map((row) => row.map((cell) => plainTitle(String(cell), 160)))
  ].filter((row) => row.length)
  if (!rows.length) return
  const colCount = Math.max(...rows.map((row) => row.length))
  const hasHeader = (table.headers ?? []).length > 0
  const fontSize = rows.length > 9 ? 9 : rows.length > 6 ? 10.5 : rows.length > 4 ? 11.5 : 13
  const rowH = Math.min(0.62, Math.max(0.32, (h - 0.1) / rows.length))
  const tableRows = rows.map((row, rowIndex) => {
    const cells = Array.from({ length: colCount }, (_, colIndex) => String(row[colIndex] ?? ''))
    const header = hasHeader && rowIndex === 0
    return cells.map((cell) => ({
      text: cell,
      options: {
        bold: header,
        color: header ? palette.onAccent : palette.ink,
        fill: {
          color: header ? palette.accent : rowIndex % 2 === 0 ? palette.card : palette.soft
        },
        fontSize,
        fontFace: 'Segoe UI',
        valign: 'middle',
        margin: 5
      }
    }))
  })
  try {
    slide.addTable(tableRows, {
      x,
      y,
      w,
      rowH,
      autoPage: false,
      border: { type: 'solid', pt: 0.5, color: palette.line },
      valign: 'middle',
      fontFace: 'Segoe UI'
    })
  } catch {
    slide.addTable(tableRows, { x, y, w, autoPage: false })
  }
}

function addChart(
  pptx: PptxGenJS,
  slide: any,
  palette: Palette,
  chart: NonNullable<SlideSpec['chart']>,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  if (!chart.series?.length) return
  const chartType = (
    {
      bar: 'bar',
      line: 'line',
      pie: 'pie',
      doughnut: 'doughnut'
    } as const
  )[chart.type ?? 'bar']
  const data = chart.series.map((series) => ({
    name: plainTitle(series.name, 60),
    labels: (chart.categories ?? []).map((label) => plainTitle(String(label), 40)),
    values: series.values ?? []
  }))
  const colors = [palette.accent, palette.accent2, 'C9A227', '7A9E7E', '8E6C88', '4F8FB5']
  const styled = {
    x,
    y,
    w,
    h,
    showLegend: data.length > 1 || chart.type === 'pie' || chart.type === 'doughnut',
    legendPos: 'b',
    legendColor: palette.muted,
    legendFontSize: 11,
    catAxisLabelColor: palette.muted,
    catAxisLabelFontSize: 11,
    valAxisLabelColor: palette.muted,
    valAxisLabelFontSize: 10,
    catAxisLineColor: palette.line,
    valAxisLineColor: palette.line,
    chartColors: colors,
    showValue: chart.type === 'bar' || chart.type === 'line',
    dataLabelColor: palette.ink,
    dataLabelFontSize: 9.5,
    barGapWidthPct: 55,
    lineSize: 2.5,
    holeSize: 62,
    border: { pt: 0, color: palette.bg }
  }
  try {
    slide.addChart(chartType as any, data, styled as any)
  } catch {
    try {
      slide.addChart(chartType as any, data, {
        x,
        y,
        w,
        h,
        showLegend: data.length > 1,
        legendPos: 'b',
        chartColors: colors
      } as any)
    } catch {
      // ignore unsupported chart
    }
  }
}

export async function buildPptx(
  title: string,
  subtitle: string,
  slides: SlideSpec[],
  theme: string = 'warm',
  locale: 'ru' | 'en' = 'ru'
): Promise<Buffer> {
  const themeId = (PPTX_THEME_IDS as readonly string[]).includes(theme)
    ? (theme as PptxThemeId)
    : pickPptxTheme(title)
  const palette = PALETTES[themeId]
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_16x9'
  pptx.author = translate(locale, 'Помощник')
  pptx.company = translate(locale, 'Помощник')
  pptx.title = title
  pptx.subject = subtitle
  pptx.theme = {
    headFontFace: 'Segoe UI',
    bodyFontFace: 'Segoe UI'
  }

  // ---- Title slide ----
  const titleSlide = pptx.addSlide()
  titleSlide.background = { color: palette.bg }
  titleSlide.addShape(pptx.ShapeType.ellipse, {
    x: 8.2,
    y: -1.9,
    w: 6.8,
    h: 6.8,
    fill: { color: palette.accent, transparency: palette.dark ? 84 : 88 },
    line: NO_LINE(palette.accent)
  })
  titleSlide.addShape(pptx.ShapeType.ellipse, {
    x: 10.3,
    y: 3.5,
    w: 4.1,
    h: 4.1,
    fill: { color: palette.accent2, transparency: palette.dark ? 82 : 86 },
    line: NO_LINE(palette.accent2)
  })
  titleSlide.addShape(pptx.ShapeType.ellipse, {
    x: 9.0,
    y: 1.0,
    w: 4.6,
    h: 4.6,
    fill: { color: palette.bg, transparency: 100 },
    line: { color: palette.accent, width: 1.5, transparency: palette.dark ? 35 : 45 }
  })
  titleSlide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.16,
    h: 7.5,
    fill: { color: palette.accent, transparency: 0 },
    line: NO_LINE(palette.accent)
  })
  titleSlide.addText(locale === 'en' ? 'PRESENTATION' : 'ПРЕЗЕНТАЦИЯ', {
    x: 0.95,
    y: 0.85,
    w: 6.5,
    h: 0.32,
    fontSize: 11,
    bold: true,
    color: palette.accent,
    fontFace: 'Segoe UI',
    charSpacing: 2,
    margin: 0
  })
  const titleText = plainTitle(title || translate(locale, 'Презентация'), 120)
  titleSlide.addText(titleText, {
    x: 0.9,
    y: 1.55,
    w: 7.9,
    h: 2.6,
    fontSize: titleText.length > 70 ? 36 : titleText.length > 40 ? 42 : 48,
    bold: true,
    color: palette.ink,
    fontFace: 'Segoe UI',
    valign: 'bottom',
    margin: 0
  })
  if (subtitle) {
    titleSlide.addShape(pptx.ShapeType.rect, {
      x: 0.95,
      y: 4.42,
      w: 1.4,
      h: 0.06,
      fill: { color: palette.accent2, transparency: 0 },
      line: NO_LINE(palette.accent2)
    })
    titleSlide.addText(plainTitle(subtitle, 180), {
      x: 0.95,
      y: 4.66,
      w: 7.2,
      h: 1.0,
      fontSize: subtitle.length > 100 ? 16 : 20,
      color: palette.muted,
      fontFace: 'Segoe UI',
      valign: 'top',
      margin: 0
    })
  }
  titleSlide.addText('Assistant', {
    x: 0.95,
    y: 6.62,
    w: 4,
    h: 0.32,
    fontSize: 10,
    color: palette.muted,
    fontFace: 'Segoe UI',
    charSpacing: 0.6,
    margin: 0
  })

  const total = slides.length + 1
  const visibleSlides = slides.slice(0, 60)
  let sectionNumber = 0

  visibleSlides.forEach((rawSpec, index) => {
    const spec: SlideSpec = {
      ...rawSpec,
      title: rawSpec.title ? plainTitle(rawSpec.title, 110) : undefined,
      kicker: rawSpec.kicker ? plainTitle(rawSpec.kicker, 60) : undefined,
      subtitle: rawSpec.subtitle ? plainTitle(rawSpec.subtitle, 180) : undefined,
      bullets: (rawSpec.bullets ?? []).map((b) => plainTitle(String(b), 420)).filter(Boolean),
      text: rawSpec.text ? plainTitle(String(rawSpec.text), 800) : undefined,
      notes: rawSpec.notes ? String(rawSpec.notes) : undefined,
      stats: (rawSpec.stats ?? []).map((item) => ({
        value: plainTitle(String(item.value ?? ''), 24),
        label: plainTitle(String(item.label ?? ''), 80),
        detail: item.detail ? plainTitle(String(item.detail), 160) : undefined
      }))
    }
    const slideTitle =
      spec.title || translate(locale, 'Слайд {number}', { number: index + 2 })
    const bullets = spec.bullets ?? []
    const hasImage = Boolean(spec.imagePath && fs.existsSync(spec.imagePath))
    const hasTable = Boolean(spec.table && (spec.table.rows?.length || spec.table.headers?.length))
    const hasChart = Boolean(spec.chart && spec.chart.series?.length)
    const hasStats = Boolean(spec.stats && spec.stats.length)
    const isSection =
      spec.layout === 'section' ||
      (!bullets.length &&
        !spec.text &&
        !hasImage &&
        !hasTable &&
        !hasChart &&
        !hasStats &&
        spec.layout !== 'quote')

    const slide = pptx.addSlide()

    // ---- Section slide ----
    if (isSection) {
      sectionNumber += 1
      slide.background = { color: palette.section }
      slide.addShape(pptx.ShapeType.ellipse, {
        x: 9.0,
        y: -2.2,
        w: 6.4,
        h: 6.4,
        fill: { color: palette.accent, transparency: 82 },
        line: NO_LINE(palette.accent)
      })
      slide.addShape(pptx.ShapeType.ellipse, {
        x: 10.6,
        y: 3.4,
        w: 3.2,
        h: 3.2,
        fill: { color: palette.accent2, transparency: 82 },
        line: NO_LINE(palette.accent2)
      })
      slide.addText(String(sectionNumber).padStart(2, '0'), {
        x: 0.82,
        y: 1.15,
        w: 4,
        h: 1.15,
        fontSize: 64,
        bold: true,
        color: palette.accent,
        fontFace: 'Segoe UI',
        margin: 0
      })
      slide.addText(slideTitle, {
        x: 0.86,
        y: 2.45,
        w: 10.6,
        h: 1.65,
        fontSize: slideTitle.length > 50 ? 30 : 38,
        bold: true,
        color: palette.sectionInk,
        fontFace: 'Segoe UI',
        valign: 'bottom',
        margin: 0
      })
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.9,
        y: 4.28,
        w: 1.35,
        h: 0.06,
        fill: { color: palette.accent, transparency: 0 },
        line: NO_LINE(palette.accent)
      })
      if (spec.subtitle || spec.text) {
        slide.addText(spec.subtitle ?? spec.text ?? '', {
          x: 0.9,
          y: 4.52,
          w: 9.6,
          h: 1.0,
          fontSize: 17,
          color: 'C3CBD9',
          fontFace: 'Segoe UI',
          valign: 'top',
          margin: 0
        })
      }
      slide.addText(`${String(index + 2).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, {
        x: 11.65,
        y: 7.14,
        w: 1.05,
        h: 0.22,
        fontSize: 8.5,
        color: 'C3CBD9',
        align: 'right',
        fontFace: 'Segoe UI',
        margin: 0
      })
      if (spec.notes) slide.addNotes(spec.notes)
      return
    }

    // ---- Quote slide ----
    if (spec.layout === 'quote') {
      slide.background = { color: palette.soft }
      addDecor(pptx, slide, palette, index + 2)
      slide.addText('“', {
        x: 0.72,
        y: 0.45,
        w: 1.4,
        h: 1.35,
        fontSize: 96,
        color: palette.accent,
        fontFace: 'Georgia',
        margin: 0
      })
      const quoteText = spec.text ?? bullets.join(' ')
      slide.addText(quoteText, {
        x: 1.25,
        y: 1.85,
        w: 10.8,
        h: 3.45,
        fontSize: quoteText.length > 220 ? 22 : quoteText.length > 120 ? 26 : 30,
        italic: true,
        color: palette.ink,
        fontFace: 'Segoe UI',
        valign: 'middle',
        margin: 0
      })
      slide.addShape(pptx.ShapeType.rect, {
        x: 1.25,
        y: 5.48,
        w: 0.9,
        h: 0.055,
        fill: { color: palette.accent, transparency: 0 },
        line: NO_LINE(palette.accent)
      })
      slide.addText(spec.subtitle ?? slideTitle, {
        x: 1.25,
        y: 5.68,
        w: 10.6,
        h: 0.55,
        fontSize: 14,
        color: palette.muted,
        fontFace: 'Segoe UI',
        margin: 0
      })
      addFooter(pptx, slide, palette, index + 2, total, title)
      if (spec.notes) slide.addNotes(spec.notes)
      return
    }

    // ---- Full-image slide ----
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
        y: 0,
        w: 13.333,
        h: 7.5,
        fill: { color: '000000', transparency: 68 },
        line: NO_LINE('000000')
      })
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 4.6,
        w: 13.333,
        h: 2.9,
        fill: { color: '000000', transparency: 35 },
        line: NO_LINE('000000')
      })
      if (spec.kicker) {
        slide.addText(spec.kicker.toUpperCase().slice(0, 60), {
          x: 0.75,
          y: 4.72,
          w: 11.8,
          h: 0.3,
          fontSize: 10.5,
          bold: true,
          color: 'FFFFFF',
          charSpacing: 1.5,
          fontFace: 'Segoe UI',
          margin: 0
        })
      }
      slide.addText(slideTitle, {
        x: 0.75,
        y: 5.02,
        w: 11.8,
        h: 1.15,
        fontSize: slideTitle.length > 55 ? 28 : 34,
        bold: true,
        color: 'FFFFFF',
        fontFace: 'Segoe UI',
        valign: 'middle',
        margin: 0
      })
      if (spec.subtitle || spec.text) {
        slide.addText(spec.subtitle ?? spec.text ?? '', {
          x: 0.75,
          y: 6.15,
          w: 11.6,
          h: 0.52,
          fontSize: 14,
          color: 'E5E7EB',
          fontFace: 'Segoe UI',
          margin: 0
        })
      }
      slide.addText(`${String(index + 2).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, {
        x: 11.65,
        y: 7.14,
        w: 1.05,
        h: 0.22,
        fontSize: 8.5,
        color: 'E5E7EB',
        align: 'right',
        fontFace: 'Segoe UI',
        margin: 0
      })
      if (spec.imageCredit) {
        slide.addText(`Фото: ${plainTitle(spec.imageCredit, 64)}`, {
          x: 0.75,
          y: 7.12,
          w: 7.5,
          h: 0.22,
          fontSize: 7.5,
          color: 'D1D5DB',
          fontFace: 'Segoe UI',
          margin: 0
        })
      }
      if (spec.notes) slide.addNotes(spec.notes)
      return
    }

    // ---- Regular content slide ----
    slide.background = { color: palette.bg }
    addDecor(pptx, slide, palette, index + 2)

    const imageLeft = hasImage && spec.layout === 'image-left'
    const useSideImage = hasImage && (spec.layout === 'image-left' || spec.layout === 'image-right')
    const hasBottom = hasTable || hasChart
    const headerWidth = useSideImage ? 6.0 : hasBottom && bullets.length ? 11.8 : hasStats ? 11.8 : 11.8
    const contentTop = addContentHeader(
      pptx,
      slide,
      palette,
      slideTitle,
      spec.kicker,
      headerWidth
    )
    addFooter(pptx, slide, palette, index + 2, total, title, spec.imageCredit)

    const contentBottom = 6.95
    const availableH = contentBottom - contentTop
    const gap = 0.28

    // Side image layout
    if (useSideImage) {
      const imageW = 5.55
      const imageH = Math.min(4.75, availableH + 0.08)
      const imageX = imageLeft ? 0.62 : 13.333 - 0.62 - imageW
      addImage(pptx, slide, palette, spec.imagePath!, imageX, contentTop + 0.05, imageW, imageH, true)
      const textX = imageLeft ? 6.62 : 0.68
      const textW = 5.85
      if (bullets.length) {
        addNumberedRows(pptx, slide, palette, bullets, textX, contentTop + 0.1, textW, availableH - 0.1, {
          fontSize: bullets.length <= 3 ? 17 : 15,
          minFont: 11,
          background: false,
          marker: true
        })
      } else if (spec.text) {
        slide.addText(spec.text, {
          x: textX,
          y: contentTop + 0.15,
          w: textW,
          h: availableH - 0.2,
          fontSize: 16,
          color: palette.muted,
          fontFace: 'Segoe UI',
          valign: 'top',
          lineSpacingMultiple: 1.25,
          margin: 0
        })
      }
      if (spec.notes) slide.addNotes(spec.notes)
      return
    }

    // Table / chart layout
    if (hasBottom) {
      if (bullets.length) {
        const leftW = 4.35
        addNumberedRows(pptx, slide, palette, bullets, 0.65, contentTop + 0.05, leftW, availableH - 0.05, {
          fontSize: 14,
          minFont: 10.5,
          background: false,
          marker: true
        })
        const rightX = 5.3
        const rightW = 13.333 - rightX - 0.65
        if (hasTable && spec.table) {
          addTable(pptx, slide, palette, spec.table, rightX, contentTop + 0.1, rightW, availableH - 0.2)
        }
        if (hasChart && spec.chart) {
          addChart(pptx, slide, palette, spec.chart, rightX, contentTop + 0.05, rightW, availableH - 0.1)
        }
      } else {
        const fullW = 12.0
        if (hasTable && spec.table) {
          addTable(pptx, slide, palette, spec.table, 0.67, contentTop + 0.15, fullW, availableH - 0.25)
        }
        if (hasChart && spec.chart) {
          addChart(pptx, slide, palette, spec.chart, 0.67, contentTop + 0.05, fullW, availableH - 0.1)
        }
      }
      if (spec.notes) slide.addNotes(spec.notes)
      return
    }

    // Stats layout
    if (hasStats) {
      addStatsGrid(pptx, slide, palette, spec.stats ?? [], 0.67, contentTop + 0.12, 12.0, availableH - 0.2)
      if (bullets.length) {
        addNumberedRows(pptx, slide, palette, bullets, 0.67, contentTop + 0.2, 12.0, 0.6, {
          fontSize: 12,
          minFont: 10,
          background: false,
          marker: false
        })
      }
      if (spec.notes) slide.addNotes(spec.notes)
      return
    }

    // Cards layout (explicit or automatic for 2-4 short bullets)
    const autoCards =
      spec.layout === 'cards' ||
      (!spec.layout && bullets.length >= 2 && bullets.length <= 4 && bullets.every((b) => b.length <= 150))
    if (autoCards && bullets.length) {
      addCardsGrid(pptx, slide, palette, bullets, 0.67, contentTop + 0.12, 12.0, availableH - 0.22, spec.text)
      if (spec.notes) slide.addNotes(spec.notes)
      return
    }

    // Rich bullet rows / list
    if (bullets.length) {
      addNumberedRows(pptx, slide, palette, bullets, 0.67, contentTop + 0.08, 12.0, availableH - 0.12, {
        fontSize: bullets.length <= 4 ? 18 : bullets.length <= 6 ? 15.5 : 13.5,
        minFont: 10.5,
        background: true,
        marker: true
      })
    } else if (spec.text) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 0.67,
        y: contentTop + 0.1,
        w: 12.0,
        h: Math.min(availableH - 0.2, 1.9),
        rectRadius: 0.1,
        fill: { color: palette.soft, transparency: 0 },
        line: NO_LINE(palette.soft)
      })
      slide.addText(spec.text, {
        x: 0.95,
        y: contentTop + 0.26,
        w: 11.5,
        h: Math.min(availableH - 0.5, 1.6),
        fontSize: spec.text.length > 380 ? 14 : 17,
        color: palette.ink,
        fontFace: 'Segoe UI',
        valign: 'top',
        lineSpacingMultiple: 1.25,
        margin: 0
      })
    }
    if (spec.notes) slide.addNotes(spec.notes)
  })

  const data = await pptx.write({ outputType: 'nodebuffer' })
  return Buffer.from(data as Uint8Array)
}

async function fetchTopicImage(
  query: string
): Promise<{ path: string; credit: string } | null> {
  const words = query.trim().split(/\s+/).filter(Boolean)
  const candidates = [
    query.trim(),
    words.slice(0, 5).join(' '),
    words.slice(0, 3).join(' '),
    words.slice(0, 2).join(' ')
  ].filter((item, index, list) => item && list.indexOf(item) === index)

  for (const candidate of candidates) {
    try {
      const response = await fetch(
        `https://api.openverse.org/v1/images/?q=${encodeURIComponent(candidate)}&page_size=8`,
        {
          headers: {
            'User-Agent': 'Assistant/1.4 (presentation image search)',
            Accept: 'application/json'
          },
          signal: AbortSignal.timeout(20_000)
        }
      )
      if (!response.ok) continue
      const data = (await response.json()) as {
        results?: Array<{
          url?: string
          thumbnail?: string
          creator?: string
          license?: string
          title?: string
        }>
      }
      for (const item of (data.results ?? []).slice(0, 8)) {
        const urls = [item.url, item.thumbnail].filter(
          (url): url is string => Boolean(url) && /^https?:\/\//.test(url!)
        )
        for (const url of urls) {
          try {
            const imageRes = await fetch(url, {
              headers: { 'User-Agent': 'Assistant/1.4' },
              signal: AbortSignal.timeout(20_000)
            })
            if (!imageRes.ok) continue
            const type = (imageRes.headers.get('content-type') ?? '').toLowerCase()
            if (!type.startsWith('image/')) continue
            const buffer = Buffer.from(await imageRes.arrayBuffer())
            if (buffer.length < 1500 || buffer.length > 15 * 1024 * 1024) continue
            const ext = type.includes('png')
              ? '.png'
              : type.includes('webp')
                ? '.webp'
                : type.includes('gif')
                  ? '.gif'
                  : '.jpg'
            const dir = ensureDir(cacheDir())
            const file = path.join(
              dir,
              `slide-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`
            )
            fs.writeFileSync(file, buffer)
            const credit = [
              item.creator ? plainTitle(item.creator, 32) : '',
              item.license ? String(item.license).toUpperCase() : '',
              'Openverse'
            ]
              .filter(Boolean)
              .join(' / ')
            return { path: file, credit }
          } catch {
            continue
          }
        }
      }
    } catch {
      continue
    }
  }
  return null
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

function presentationLines(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? '').trim()).filter(Boolean)
  }
  if (typeof value !== 'string') return []
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean)
}

function parsePresentationBullets(value: unknown): string[] {
  return presentationLines(value)
}

function parsePresentationStats(value: unknown): SlideStat[] | undefined {
  if (Array.isArray(value)) {
    const stats = value
      .map((item: any) => ({
        value: String(item?.value ?? ''),
        label: String(item?.label ?? ''),
        detail: item?.detail ? String(item.detail) : undefined
      }))
      .filter((item) => item.value || item.label)
    return stats.length ? stats : undefined
  }
  if (typeof value !== 'string') return undefined
  const stats: SlideStat[] = []
  for (const line of presentationLines(value)) {
    const parts = line.split('|').map((part) => part.trim())
    if (parts.length < 2) {
      const match = /^([^—–]+?)\s+[—–]\s+(.+)$/.exec(line)
      if (match) stats.push({ value: match[1].trim(), label: match[2].trim() })
      continue
    }
    if (!parts[0] && !parts[1]) continue
    stats.push({
      value: parts[0],
      label: parts[1] ?? '',
      detail: parts.slice(2).filter(Boolean).join(' | ') || undefined
    })
  }
  return stats.length ? stats : undefined
}

function parsePresentationTable(
  value: unknown
): { headers?: string[]; rows?: string[][] } | undefined {
  if (value && typeof value === 'object') {
    const table = value as { headers?: unknown; rows?: unknown }
    const headers = Array.isArray(table.headers) ? table.headers.map(String) : []
    const rows = Array.isArray(table.rows)
      ? (table.rows as unknown[]).map((row) =>
          Array.isArray(row) ? row.map(String) : []
        )
      : []
    if (!headers.length && !rows.length) return undefined
    return { headers, rows }
  }
  if (typeof value !== 'string' || !value.trim()) return undefined
  const lines = presentationLines(value)
  if (!lines.length) return undefined
  const cells = lines.map((line) => line.split('|').map((cell) => cell.trim()))
  const width = Math.max(...cells.map((row) => row.length))
  const normalized = cells.map((row) =>
    Array.from({ length: width }, (_, index) => row[index] ?? '')
  )
  return { headers: normalized[0], rows: normalized.slice(1) }
}

function parsePresentationChart(input: {
  chart?: unknown
  chartType?: unknown
  chartCategories?: unknown
  chartSeries?: unknown
}): SlideSpec['chart'] | undefined {
  const legacy = input.chart as any
  if (
    legacy &&
    typeof legacy === 'object' &&
    Array.isArray(legacy.series) &&
    legacy.series.length
  ) {
    const type =
      legacy.type === 'line' ||
      legacy.type === 'pie' ||
      legacy.type === 'doughnut' ||
      legacy.type === 'bar'
        ? legacy.type
        : 'bar'
    const categories = Array.isArray(legacy.categories)
      ? legacy.categories.map(String)
      : []
    const series = legacy.series
      .map((item: any) => ({
        name: String(item?.name ?? ''),
        values: Array.isArray(item?.values)
          ? item.values.map((cell: unknown) => Number(cell) || 0)
          : []
      }))
      .filter((item: { values: number[] }) => item.values.length)
    if (series.length) return { type, categories, series }
  }

  const rawType = String(input.chartType ?? '').trim()
  const type =
    rawType === 'line' || rawType === 'pie' || rawType === 'doughnut' || rawType === 'bar'
      ? rawType
      : 'bar'
  const categoriesRaw =
    typeof input.chartCategories === 'string'
      ? input.chartCategories.trim()
      : Array.isArray(input.chartCategories)
        ? input.chartCategories.map(String).join('|')
        : ''
  const separator = categoriesRaw.includes('|') ? '|' : ','
  let categories = categoriesRaw
    ? categoriesRaw
        .split(separator)
        .map((item) => item.trim())
        .filter(Boolean)
    : []
  const seriesLines =
    typeof input.chartSeries === 'string'
      ? input.chartSeries
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
      : Array.isArray(input.chartSeries)
        ? input.chartSeries.map(String)
        : []
  const series: Array<{ name: string; values: number[] }> = []
  for (const line of seriesLines) {
    let name = 'Значение'
    let valuesPart = line
    const match = /^([^:=]+)[:=]\s*(.+)$/.exec(line)
    if (match) {
      name = match[1].trim()
      valuesPart = match[2].trim()
    }
    const values = valuesPart
      .split(/[,;|]/)
      .map((item) => Number(item.trim().replace(',', '.')))
      .filter((cell) => Number.isFinite(cell))
    if (values.length) series.push({ name, values })
  }
  if (!series.length) return undefined
  if (!categories.length) {
    categories = series[0].values.map((_, index) => String(index + 1))
  }
  return { type, categories, series }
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
                type: 'string',
                description:
                  'Строки листа: каждая строка с новой строки, ячейки через |. Первая строка — заголовки. Формулы начинаются с =.'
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
          ? (args.sheets as Array<{ name?: string; rows?: unknown }>).map((sheet) => {
              let rows: unknown[][] = []
              if (Array.isArray(sheet.rows)) {
                rows = sheet.rows.map((row) => (Array.isArray(row) ? row : [row]))
              } else if (typeof sheet.rows === 'string') {
                rows = sheet.rows
                  .split(/\r?\n/)
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .map((line) =>
                    line.split('|').map((cell) => {
                      const value = cell.trim()
                      if (/^-?\d+(?:[.,]\d+)?$/.test(value)) {
                        return Number(value.replace(',', '.'))
                      }
                      return value
                    })
                  )
              }
              return { name: String(sheet.name ?? 'Лист'), rows }
            })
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
      'Создать современную презентацию PowerPoint (.pptx). Делай её визуально богатой и разнообразной, а не одинаковые слайды: 6–12 слайдов, чередуй макеты. Обязательно используй разные типы слайдов: section (разделы), bullets, cards (2–4 коротких тезиса «Заголовок: описание»), stats (2–4 крупные цифры с подписями), image-right/image-left/full-image с imageQuery (тематические фото подбираются автоматически), quote, таблица (table строкой) и chart (chartType + chartCategories + chartSeries). Для каждого слайда дай kicker (короткая надстрочная метка), короткий title, 3–5 ёмких тезисов в bullets (каждый с новой строки) и notes для доклада. Подбери theme под настроение: warm, navy, forest, minimal, midnight, violet, sunset, ocean. На одном слайде делай один визуальный акцент: либо imageQuery, либо chartType/chartSeries, либо table, либо stats, либо cards. Титульный слайд создаётся автоматически.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Имя файла, например «Презентация.pptx».' },
        title: { type: 'string', description: 'Название презентации.' },
        subtitle: { type: 'string', description: 'Подзаголовок на титульном слайде.' },
        theme: {
          type: 'string',
          enum: ['warm', 'navy', 'forest', 'minimal', 'midnight', 'violet', 'sunset', 'ocean'],
          description: 'Цветовая тема: warm, navy, forest, minimal, midnight, violet, sunset, ocean.'
        },
        slides: {
          type: 'array',
          description: 'Слайды презентации.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Заголовок слайда.' },
              kicker: { type: 'string', description: 'Короткая надстрочная метка над заголовком (необязательно).' },
              subtitle: { type: 'string', description: 'Подзаголовок или пояснение (для section/quote/full-image).' },
              layout: {
                type: 'string',
                enum: ['bullets', 'cards', 'stats', 'image-right', 'image-left', 'full-image', 'section', 'quote'],
                description: 'Макет слайда.'
              },
              bullets: {
                type: 'string',
                description: 'Тезисы слайда — каждый тезис с новой строки. Для cards формат «Заголовок: короткое описание».'
              },
              text: {
                type: 'string',
                description: 'Дополнительный текст или цитата (для quote — текст цитаты, для content — абзац).'
              },
              notes: { type: 'string', description: 'Заметки докладчика (необязательно).' },
              imageQuery: {
                type: 'string',
                description: 'Поисковый запрос для автоматического подбора тематического фото (например «healthy food vegetables»). Используй для 2–4 слайдов.'
              },
              stats: {
                type: 'string',
                description: 'Для layout=stats: каждый показатель с новой строки в формате «Значение | Подпись | Пояснение».'
              },
              table: {
                type: 'string',
                description: 'Для таблицы: каждая строка с новой строки, ячейки через |. Первая строка — заголовки столбцов.'
              },
              chartType: {
                type: 'string',
                enum: ['bar', 'line', 'pie', 'doughnut'],
                description: 'Тип диаграммы (вместе с chartCategories и chartSeries).'
              },
              chartCategories: {
                type: 'string',
                description: 'Подписи категорий диаграммы через запятую или |.'
              },
              chartSeries: {
                type: 'string',
                description: 'Ряды данных диаграммы: каждый ряд с новой строки в формате «Название: 10, 20, 30».'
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
          let imageCredit: string | undefined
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
          if (!imagePath && typeof slide.imageQuery === 'string' && slide.imageQuery.trim()) {
            const found = await fetchTopicImage(slide.imageQuery.trim())
            if (found) {
              imagePath = found.path
              imageCredit = found.credit
            }
          }
          slides.push({
            title: String(slide.title ?? ''),
            kicker: slide.kicker ? String(slide.kicker) : undefined,
            subtitle: slide.subtitle ? String(slide.subtitle) : undefined,
            bullets: parsePresentationBullets(slide.bullets),
            text: slide.text ? String(slide.text) : undefined,
            notes: slide.notes ? String(slide.notes) : undefined,
            imagePath,
            imageCredit,
            stats: parsePresentationStats(slide.stats),
            layout:
              slide.layout === 'image-right' ||
              slide.layout === 'image-left' ||
              slide.layout === 'full-image' ||
              slide.layout === 'section' ||
              slide.layout === 'quote' ||
              slide.layout === 'cards' ||
              slide.layout === 'stats' ||
              slide.layout === 'bullets'
                ? slide.layout
                : undefined,
            table: parsePresentationTable(slide.table),
            chart: parsePresentationChart({
              chart: slide.chart,
              chartType: slide.chartType,
              chartCategories: slide.chartCategories,
              chartSeries: slide.chartSeries
            })
          })
        }
        if (!slides.length) {
          return {
            ok: false,
            summary:
              ctx.locale === 'en'
                ? 'Could not create the presentation: no slides were provided.'
                : 'Не удалось создать презентацию: не передано ни одного слайда.'
          }
        }
        const hasContent = slides.some((slide) =>
          Boolean(
            slide.bullets?.length ||
              slide.text ||
              slide.stats?.length ||
              slide.imagePath ||
              (slide.table &&
                (slide.table.headers?.length || slide.table.rows?.length)) ||
              slide.chart?.series?.length
          )
        )
        if (!hasContent) {
          return {
            ok: false,
            summary:
              ctx.locale === 'en'
                ? 'Could not create the presentation: slides have no content. Add bullets (one point per line), text, stats, table or chart.'
                : 'Не удалось создать презентацию: на слайдах нет содержимого. Добавь bullets (каждый тезис с новой строки), text, stats, table или chart.'
          }
        }
        const theme =
          typeof args.theme === 'string' &&
          (PPTX_THEME_IDS as readonly string[]).includes(args.theme)
            ? args.theme
            : pickPptxTheme(title)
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
