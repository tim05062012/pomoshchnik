import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import JSZip from 'jszip'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const MAX_TEXT = 60_000

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function tagsToText(xml: string): string {
  return decodeEntities(
    xml
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<a:br\/>/g, '\n')
      .replace(/<\/a:p>/g, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function extractPdf(data: Uint8Array): Promise<string> {
  const document = await pdfjs.getDocument({ data, useWorkerFetch: false }).promise
  const parts: string[] = []
  const pages = Math.min(document.numPages, 80)
  for (let index = 1; index <= pages; index++) {
    const page = await document.getPage(index)
    const content = await page.getTextContent()
    const text = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (text) parts.push(text)
  }
  return parts.join('\n\n')
}

async function extractDocx(zip: JSZip): Promise<string> {
  const xml = await zip.file('word/document.xml')?.async('string')
  return xml ? tagsToText(xml) : ''
}

async function extractPptx(zip: JSZip): Promise<string> {
  const slides = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const left = Number(a.match(/slide(\d+)/)?.[1] ?? 0)
      const right = Number(b.match(/slide(\d+)/)?.[1] ?? 0)
      return left - right
    })
  const parts: string[] = []
  for (const name of slides) {
    const xml = await zip.file(name)?.async('string')
    if (!xml) continue
    const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((match) =>
      decodeEntities(match[1])
    )
    if (texts.length) parts.push(`Слайд ${parts.length + 1}\n${texts.join('\n')}`)
  }
  return parts.join('\n\n')
}

async function extractXlsx(zip: JSZip): Promise<string> {
  const sharedXml = await zip.file('xl/sharedStrings.xml')?.async('string')
  const shared: string[] = []
  if (sharedXml) {
    for (const match of sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      const texts = [...match[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((item) =>
        decodeEntities(item[1])
      )
      shared.push(texts.join(''))
    }
  }
  const sheetNames = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort()
  const rows: string[] = []
  for (const name of sheetNames.slice(0, 5)) {
    const xml = await zip.file(name)?.async('string')
    if (!xml) continue
    rows.push(`Лист ${sheetNames.indexOf(name) + 1}`)
    for (const row of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = []
      for (const cell of row[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cell[1]
        const body = cell[2]
        const value = body.match(/<v>([\s\S]*?)<\/v>/)?.[1]
        if (value === undefined) {
          const inline = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
            .map((item) => decodeEntities(item[1]))
            .join('')
          cells.push(inline)
          continue
        }
        if (/t="s"/.test(attrs)) {
          cells.push(shared[Number(value)] ?? '')
        } else {
          cells.push(decodeEntities(value))
        }
      }
      const line = cells.join('\t').trimEnd()
      if (line) rows.push(line)
    }
  }
  return rows.join('\n')
}

/** Extracts readable text from PDF, DOCX, XLSX, PPTX and plain text files. */
export async function extractFileText(file: File): Promise<string> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.pdf')) {
    const text = await extractPdf(new Uint8Array(await file.arrayBuffer()))
    return text.slice(0, MAX_TEXT)
  }
  if (name.endsWith('.docx') || name.endsWith('.xlsx') || name.endsWith('.pptx')) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer())
    const text = name.endsWith('.docx')
      ? await extractDocx(zip)
      : name.endsWith('.xlsx')
        ? await extractXlsx(zip)
        : await extractPptx(zip)
    return text.slice(0, MAX_TEXT)
  }
  return (await file.text()).slice(0, MAX_TEXT)
}

export function isOfficeFile(name: string): boolean {
  return /\.(pdf|docx|xlsx|pptx)$/i.test(name)
}
