import { BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { marked } from 'marked'
import { cacheDir, ensureDir } from '../paths'
import { translate } from '../../shared/i18n'
import {
  ensureParent,
  fileKindOf,
  relativeDisplay,
  resolveSafePath,
  uniquePath,
  withExtension
} from './paths'
import type { ToolDefinition, ToolOutcome } from './types'

const PDF_CSS = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: "Segoe UI", "Calibri", Arial, sans-serif;
    font-size: 11.5pt;
    line-height: 1.55;
    color: #26231f;
    background: #ffffff;
  }
  h1, h2, h3, h4 {
    color: #1f2a44;
    line-height: 1.25;
    page-break-after: avoid;
  }
  h1 { font-size: 26pt; margin: 0 0 18pt; }
  h2 { font-size: 18pt; margin: 22pt 0 10pt; border-bottom: 1.5pt solid #e6dfd2; padding-bottom: 4pt; }
  h3 { font-size: 14pt; margin: 16pt 0 8pt; }
  h4 { font-size: 12pt; margin: 12pt 0 6pt; }
  p { margin: 0 0 9pt; }
  ul, ol { margin: 0 0 10pt 18pt; padding: 0; }
  li { margin-bottom: 4pt; }
  a { color: #9d4d31; text-decoration: none; }
  strong { color: #1f2a44; }
  blockquote {
    margin: 12pt 0;
    padding: 8pt 12pt;
    border-left: 3pt solid #b85c38;
    background: #faf6f1;
    color: #514a41;
  }
  code {
    font-family: "Cascadia Mono", Consolas, monospace;
    font-size: 9.5pt;
    background: #f4f1ea;
    padding: 1pt 3pt;
    border-radius: 2pt;
  }
  pre {
    background: #f7f4ee;
    border: 0.8pt solid #e6dfd2;
    border-radius: 4pt;
    padding: 10pt 12pt;
    overflow: hidden;
    white-space: pre-wrap;
    page-break-inside: avoid;
  }
  pre code { background: transparent; padding: 0; }
  table { width: 100%; border-collapse: collapse; margin: 10pt 0 14pt; font-size: 10pt; page-break-inside: avoid; }
  th, td { border: 0.8pt solid #d9d2c6; padding: 6pt 8pt; text-align: left; vertical-align: top; }
  th { background: #efe8dd; color: #1f2a44; }
  hr { border: 0; border-top: 1pt solid #e6dfd2; margin: 16pt 0; }
  img { max-width: 100%; }
  .title-page { margin-bottom: 18pt; }
  .title-page .doc-title { font-size: 26pt; font-weight: 700; color: #1f2a44; margin-bottom: 6pt; }
  .title-page .doc-sub { color: #8a8174; font-size: 10pt; }
`

function sanitizeHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
    .replace(/javascript:/gi, '')
}

function buildHtml(title: string, markdown: string): string {
  const body = sanitizeHtml(marked.parse(markdown || '') as string)
  const safeTitle = title.replace(/[<>&]/g, '')
  const firstHeading = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(body)?.[1] ?? ''
  const headingText = firstHeading
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
  const duplicateTitle = headingText.toLowerCase() === title.trim().toLowerCase()

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>${PDF_CSS}</style>
</head>
<body>
  ${
    duplicateTitle
      ? ''
      : `<div class="title-page">
    <div class="doc-title">${safeTitle}</div>
    <div class="doc-sub">Создано в приложении «Помощник»</div>
  </div>`
  }
  ${body}
</body>
</html>`
}

export async function renderPdf(title: string, markdown: string): Promise<Buffer> {
  const dir = ensureDir(cacheDir())
  const htmlFile = path.join(dir, `pdf-${randomUUID()}.html`)
  fs.writeFileSync(htmlFile, buildHtml(title, markdown), 'utf8')

  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      javascript: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  try {
    await win.loadFile(htmlFile)
    const data = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: {
        top: 0.6,
        bottom: 0.6,
        left: 0.65,
        right: 0.65
      }
    })
    return data
  } finally {
    win.destroy()
    try {
      fs.rmSync(htmlFile, { force: true })
    } catch {
      // ignore
    }
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}

export const pdfTools: ToolDefinition[] = [
  {
    name: 'create_pdf',
    description:
      'Создать PDF-документ из текста в формате Markdown. Подходит для готовых к печати документов, инструкций, писем и отчётов.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Имя файла, например «Инструкция.pdf».' },
        title: { type: 'string', description: 'Заголовок документа.' },
        content: { type: 'string', description: 'Содержимое в Markdown.' }
      },
      required: ['path', 'title', 'content'],
      additionalProperties: false
    },
    label: (args, locale) =>
      translate(locale, 'Создаю PDF «{name}»', {
        name: path.basename(String(args.path ?? ''))
      }),
    run: async (args, ctx): Promise<ToolOutcome> => {
      try {
        const target = uniquePath(withExtension(resolveSafePath(ctx, args.path), '.pdf'))
        ensureParent(target)
        const buffer = await renderPdf(String(args.title ?? 'Документ'), String(args.content ?? ''))
        fs.writeFileSync(target, buffer)
        return {
          ok: true,
          summary: `PDF создан: «${relativeDisplay(ctx, target)}» (${formatBytes(buffer.length)}).`,
          files: [
            {
              path: target,
              name: path.basename(target),
              kind: fileKindOf(target),
              size: buffer.length
            }
          ]
        }
      } catch (error) {
        return {
          ok: false,
          summary: `Не удалось создать PDF: ${
            error instanceof Error ? error.message : String(error)
          }`
        }
      }
    }
  }
]
