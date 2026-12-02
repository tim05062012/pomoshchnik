import { translate, type Locale } from '../../shared/i18n'

export function describeError(error: unknown, locale: Locale = 'ru'): string {
  const any = error as any
  const status = typeof any?.status === 'number' ? any.status : undefined
  const raw =
    any?.error?.message ??
    any?.response?.data?.error?.message ??
    any?.message ??
    String(error)

  if (status === 401 || status === 403) {
    return translate(
      locale,
      'Ключ API не подошёл или у него нет доступа к модели. Откройте «Настройки» и проверьте ключ.'
    )
  }
  if (status === 402) {
    return translate(
      locale,
      'На счёте провайдера закончились средства. Пополните баланс или выберите другого провайдера.'
    )
  }
  if (status === 404) {
    return translate(
      locale,
      'Модель или адрес API не найдены. Проверьте название модели и base URL. Ответ сервера: {error}',
      { error: raw }
    )
  }
  if (status === 429) {
    return translate(
      locale,
      'Слишком много запросов или закончилась квота. Подождите минуту и попробуйте снова — или выберите другую модель.'
    )
  }
  if (status && status >= 500) {
    return translate(
      locale,
      'Сервер модели временно недоступен. Попробуйте ещё раз через минуту.'
    )
  }
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|network|Socket/i.test(raw)) {
    return translate(
      locale,
      'Нет связи с сервером модели. Проверьте интернет и адрес API в настройках.'
    )
  }
  return raw
}
