import { Capacitor, registerPlugin } from '@capacitor/core'
import JSZip from 'jszip'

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
