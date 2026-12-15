import { Capacitor, registerPlugin } from '@capacitor/core'
import JSZip from 'jszip'
import PptxGenJS from 'pptxgenjs'

interface FileSaverPlugin {
  save(options: { name: string; mime: string; base64: string }): Promise<{ uri: string }>
  share(options: { name: string; mime: string; base64: string }): Promise<{ path: string }>
  createPdf(options: {
    name: string
    title: string
    text: string
    action: 'save' | 'share'
  }): Promise<{ uri?: string; path?: string }>
}

const NativeSaver = registerPlugin<FileSaverPlugin>('FileSaver')

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

export async function buildDocx(title: string, text: string): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  )
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  )
  const paragraphs = text.split(/\r?\n/)
  const body = paragraphs
    .map((line) => {
      if (!line.trim()) return '<w:p/>'
      return `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`
    })
    .join('')
  const titleParagraph = title.trim()
    ? `<w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">${escapeXml(
        title.trim()
      )}</w:t></w:r></w:p><w:p/>`
    : ''
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${titleParagraph}${body}</w:body></w:document>`
  )
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

function columnName(index: number): string {
  let value = index + 1
  let result = ''
  while (value > 0) {
    const rest = (value - 1) % 26
    result = String.fromCharCode(65 + rest) + result
    value = Math.floor((value - 1) / 26)
  }
  return result
}

export async function buildXlsx(title: string, rows: string[][]): Promise<Uint8Array> {
  const zip = new JSZip()
  const sheetName = (title || 'Sheet1').replace(/[\\/*?:[\]]/g, ' ').slice(0, 31) || 'Sheet1'
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`
  )
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  )
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(
      sheetName
    )}" sheetId="1" r:id="rId1"/></sheets></workbook>`
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`
  )
  const sheetRows = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((cell, columnIndex) => {
          const reference = `${columnName(columnIndex)}${rowIndex + 1}`
          if (cell === '') return ''
          if (/^-?\d+(\.\d+)?$/.test(cell)) {
            return `<c r="${reference}"><v>${cell}</v></c>`
          }
          return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
            cell
          )}</t></is></c>`
        })
        .join('')
      return `<row r="${rowIndex + 1}">${cells}</row>`
    })
    .join('')
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`
  )
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

export interface PresentationSlide {
  title: string
  bullets: string[]
}

const PRESENTATION_THEMES: Record<
  string,
  { bg: string; ink: string; muted: string; accent: string; accentSoft: string }
> = {
  warm: { bg: 'F7F1EB', ink: '2E2620', muted: '7B6B5F', accent: 'B45F3F', accentSoft: 'EAD7CB' },
  navy: { bg: '0E1B2A', ink: 'F4F7FB', muted: 'A9B8C8', accent: '5CB8FF', accentSoft: '1D344B' },
  forest: { bg: 'F1F5EF', ink: '1F2D24', muted: '617366', accent: '2F6B4F', accentSoft: 'D8E8DE' },
  midnight: { bg: '16131F', ink: 'F5F0FF', muted: 'B8AACB', accent: 'B18CFF', accentSoft: '2A2140' },
  sunset: { bg: 'FFF3EC', ink: '332019', muted: '8A6960', accent: 'E2693C', accentSoft: 'FFD9C8' },
  minimal: { bg: 'F5F5F2', ink: '222222', muted: '777777', accent: '333333', accentSoft: 'E2E2DE' }
}

export async function buildPresentation(
  title: string,
  subtitle: string,
  slides: PresentationSlide[],
  themeName = 'warm'
): Promise<Uint8Array> {
  const theme = PRESENTATION_THEMES[themeName] ?? PRESENTATION_THEMES.warm
  const pptx = new PptxGenJS()
  // Wide 16:9, matching the desktop presentation engine.
  pptx.layout = 'LAYOUT_WIDE'
  pptx.author = 'Assistant'
  pptx.company = 'Assistant'
  pptx.subject = title || 'Presentation'
  pptx.title = title || 'Presentation'

  const addFooter = (slide: PptxGenJS.Slide, index: number): void => {
    slide.addText('Assistant', {
      x: 0.7,
      y: 6.98,
      w: 2,
      h: 0.25,
      fontSize: 9,
      color: theme.muted,
      fontFace: 'Aptos'
    })
    slide.addText(String(index), {
      x: 12.1,
      y: 6.98,
      w: 0.55,
      h: 0.25,
      fontSize: 9,
      color: theme.muted,
      align: 'right',
      fontFace: 'Aptos'
    })
  }

  const cover = pptx.addSlide()
  cover.background = { color: theme.bg }
  cover.addText('ASSISTANT', {
    x: 0.8,
    y: 0.55,
    w: 4,
    h: 0.35,
    fontSize: 11,
    bold: true,
    charSpacing: 2.5,
    color: theme.accent,
    fontFace: 'Aptos'
  })
  cover.addText(title || 'Presentation', {
    x: 0.8,
    y: 1.7,
    w: 11.5,
    h: 2.3,
    fontSize: title && title.length > 70 ? 30 : 38,
    bold: true,
    color: theme.ink,
    breakLine: false,
    valign: 'middle',
    fontFace: 'Aptos Display'
  })
  cover.addText(subtitle || '', {
    x: 0.82,
    y: 4.25,
    w: 10.8,
    h: 0.9,
    fontSize: 17,
    color: theme.muted,
    fontFace: 'Aptos'
  })
  cover.addText('', {
    x: 0.8,
    y: 5.55,
    w: 2.2,
    h: 0.08,
    fill: { color: theme.accent },
    line: { color: theme.accent }
  })
  cover.addText(
    new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }),
    {
      x: 0.8,
      y: 5.86,
      w: 5,
      h: 0.35,
      fontSize: 11,
      color: theme.muted,
      fontFace: 'Aptos'
    }
  )

  const content = slides.filter((slide) => slide.title.trim() || slide.bullets.length)
  content.forEach((item, index) => {
    const slide = pptx.addSlide()
    slide.background = { color: theme.bg }
    slide.addText('', {
      x: 0,
      y: 0,
      w: 0.18,
      h: 7.5,
      fill: { color: theme.accent },
      line: { color: theme.accent }
    })
    slide.addText(item.title || `Slide ${index + 2}`, {
      x: 0.75,
      y: 0.65,
      w: 11.6,
      h: 0.9,
      fontSize: item.title.length > 55 ? 24 : 29,
      bold: true,
      color: theme.ink,
      fontFace: 'Aptos Display',
      valign: 'middle'
    })
    slide.addText('', {
      x: 0.78,
      y: 1.62,
      w: 1.5,
      h: 0.055,
      fill: { color: theme.accent },
      line: { color: theme.accent }
    })
    const bullets = item.bullets.length ? item.bullets.slice(0, 8) : ['']
    const fontSize = bullets.length > 6 ? 15 : bullets.length > 4 ? 17 : 19
    slide.addText(
      bullets.map((bullet) => ({
        text: bullet,
        options: {
          bullet: { code: '2022' },
          breakLine: true,
          paraSpaceAfter: 8
        }
      })),
      {
        x: 0.82,
        y: 1.95,
        w: 11.3,
        h: 4.65,
        fontSize,
        color: theme.ink,
        fontFace: 'Aptos',
        valign: 'top',
        breakLine: false
      }
    )
    addFooter(slide, index + 2)
  })

  const data = await pptx.write({ outputType: 'arraybuffer' })
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (data instanceof Uint8Array) return data
  throw new Error('Presentation export failed')
}

export async function saveBytes(name: string, mime: string, bytes: Uint8Array): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') {
    const blob = new Blob([bytes as BlobPart], { type: mime })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    URL.revokeObjectURL(url)
    return
  }
  await NativeSaver.save({ name, mime, base64: base64(bytes) })
}

export async function shareBytes(name: string, mime: string, bytes: Uint8Array): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') {
    await saveBytes(name, mime, bytes)
    return
  }
  await NativeSaver.share({ name, mime, base64: base64(bytes) })
}

export async function createPdf(
  name: string,
  title: string,
  text: string,
  action: 'save' | 'share'
): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') {
    throw new Error('PDF export is available in the Android app')
  }
  await NativeSaver.createPdf({ name, title, text, action })
}
