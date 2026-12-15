import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, Check, ChevronDown, Loader2 } from 'lucide-react'
import type { AgentTraceEntry } from './api'

interface Props {
  trace: AgentTraceEntry[]
  active?: boolean
  status?: string
  locale?: 'ru' | 'en'
}

function formatDuration(ms: number, locale: 'ru' | 'en'): string {
  const seconds = Math.max(1, Math.round(Math.max(0, ms) / 1000))
  return locale === 'en' ? `${seconds}s` : `${seconds} с`
}

export function TraceView({ trace, active = false, status = '', locale = 'ru' }: Props): React.JSX.Element {
  const hasRunning = trace.some((entry) => entry.status === 'running')
  const [expanded, setExpanded] = useState(active || hasRunning)
  const [now, setNow] = useState(() => Date.now())
  const [openTools, setOpenTools] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    if (active || hasRunning) setExpanded(true)
  }, [active, hasRunning])

  useEffect(() => {
    if (!active && !hasRunning) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [active, hasRunning])

  const toolEntries = trace.filter((entry) => entry.kind === 'tool')
  const summary = useMemo(() => {
    const categories: string[] = []
    for (const entry of toolEntries) {
      if (!categories.includes(entry.label)) categories.push(entry.label)
    }
    if (toolEntries.length) {
      return locale === 'en'
        ? `Used ${toolEntries.length}: ${categories.join(', ')}`
        : `Использовано ${toolEntries.length}: ${categories.join(', ')}`
    }
    return locale === 'en' ? 'Work log' : 'Ход работы'
  }, [toolEntries, locale])

  const durationOf = (entry: AgentTraceEntry): number => {
    if (typeof entry.durationMs === 'number') return entry.durationMs
    return entry.status === 'running' ? Math.max(0, now - entry.startedAt) : 0
  }

  const toggleTool = (id: string): void => {
    setOpenTools((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className={`trace ${expanded ? 'open' : ''}`}>
      <button
        type="button"
        className="trace-summary"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
      >
        <span className="trace-summary-text">{summary}</span>
        <ChevronDown size={16} className={`trace-chevron ${expanded ? 'open' : ''}`} />
      </button>
      {expanded ? (
        <div className="trace-timeline">
          {trace.map((entry) => {
            if (entry.kind === 'thought') {
              return (
                <div className="trace-row trace-thought" key={entry.id}>
                  <div className="trace-row-head">
                    <span className="trace-label">{entry.label}</span>
                    <span className="trace-time">{formatDuration(durationOf(entry), locale)}</span>
                    {entry.status === 'running' ? (
                      <Loader2 size={12} className="spin trace-spinner" />
                    ) : null}
                  </div>
                  {entry.text ? <div className="trace-thought-text">{entry.text}</div> : null}
                </div>
              )
            }
            const outputOpen = openTools.has(entry.id)
            return (
              <div className="trace-row trace-tool" key={entry.id}>
                <button
                  type="button"
                  className="trace-tool-row"
                  onClick={() => toggleTool(entry.id)}
                  title={entry.output || entry.detail || entry.tool}
                >
                  <span className="trace-label">{entry.label}</span>
                  <span className="trace-detail">{entry.detail || entry.tool}</span>
                  <span className="trace-tool-state">
                    {entry.status === 'running' ? (
                      <Loader2 size={12} className="spin trace-spinner" />
                    ) : entry.status === 'error' ? (
                      <AlertCircle size={13} className="trace-failed" />
                    ) : (
                      <Check size={13} className="trace-done" />
                    )}
                  </span>
                </button>
                {outputOpen && entry.output ? (
                  <pre className="trace-output">{entry.output}</pre>
                ) : null}
              </div>
            )
          })}
          {active && !hasRunning ? (
            <div className="trace-row trace-live">
              <Loader2 size={12} className="spin trace-spinner" />
              <span>{status || (locale === 'en' ? 'Working…' : 'Работаю…')}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
