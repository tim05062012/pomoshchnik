import { createContext, useContext, useMemo, type ReactNode } from 'react'
import {
  dateLocale,
  formatBytesLocalized,
  translate,
  type Locale
} from '../../shared/i18n'

interface I18nValue {
  locale: Locale
  t: (ru: string, vars?: Record<string, string | number>) => string
  dateLocale: string
  formatBytes: (bytes: number) => string
}

const I18nContext = createContext<I18nValue>({
  locale: 'ru',
  t: (text) => text,
  dateLocale: 'ru-RU',
  formatBytes: (bytes) => formatBytesLocalized(bytes, 'ru')
})

export function I18nProvider({
  locale,
  children
}: {
  locale: Locale
  children: ReactNode
}): React.JSX.Element {
  const value = useMemo<I18nValue>(
    () => ({
      locale,
      t: (text, vars) => translate(locale, text, vars),
      dateLocale: dateLocale(locale),
      formatBytes: (bytes) => formatBytesLocalized(bytes, locale)
    }),
    [locale]
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}
