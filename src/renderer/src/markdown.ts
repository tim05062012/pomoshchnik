import { marked } from 'marked'
import DOMPurify from 'dompurify'

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const renderer = new marked.Renderer()
let copyLabel = 'Копировать'
let codeLabel = 'код'

renderer.code = ({ text, lang }: { text: string; lang?: string }) => {
  const language = (lang || codeLabel).trim()
  return `<div class="code-block"><div class="code-head"><span>${escapeHtml(
    language
  )}</span><button type="button" class="copy-code" data-code="${encodeURIComponent(
    text
  )}">${escapeHtml(copyLabel)}</button></div><pre><code>${escapeHtml(text)}</code></pre></div>`
}

renderer.link = ({ href, title, text }: { href: string; title?: string | null; text: string }) => {
  const safeHref = href ?? '#'
  return `<a href="${escapeHtml(safeHref)}" title="${escapeHtml(
    title ?? ''
  )}" target="_blank" rel="noreferrer noopener">${text}</a>`
}

renderer.image = ({ href, title, text }: { href: string; title?: string | null; text: string }) => {
  return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text ?? '')}" title="${escapeHtml(
    title ?? ''
  )}" />`
}

marked.use({
  renderer,
  gfm: true,
  breaks: true
})

export function renderMarkdown(
  source: string,
  labels?: { copy: string; code: string }
): string {
  if (labels) {
    copyLabel = labels.copy
    codeLabel = labels.code
  }
  const raw = marked.parse(source ?? '') as string
  return DOMPurify.sanitize(raw, {
    ADD_ATTR: ['target', 'data-code', 'rel'],
    ADD_TAGS: ['button']
  })
}
