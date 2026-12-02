import { useMemo, useRef } from 'react'
import { renderMarkdown } from '../markdown'

interface Props {
  content: string
}

export function Markdown({ content }: Props): React.JSX.Element {
  const html = useMemo(() => renderMarkdown(content), [content])
  const containerRef = useRef<HTMLDivElement>(null)

  const handleClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement

    const copyButton = target.closest('.copy-code') as HTMLElement | null
    if (copyButton) {
      const encoded = copyButton.dataset.code ?? ''
      let code = encoded
      try {
        code = decodeURIComponent(encoded)
      } catch {
        // ignore
      }
      void navigator.clipboard.writeText(code).then(() => {
        copyButton.textContent = 'Скопировано'
        window.setTimeout(() => {
          copyButton.textContent = 'Копировать'
        }, 1600)
      })
      return
    }

    const link = target.closest('a')
    if (link) {
      event.preventDefault()
      const href = link.getAttribute('href')
      if (href) void window.api.openExternal(href)
    }
  }

  return (
    <div
      ref={containerRef}
      className="markdown"
      onClick={handleClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
