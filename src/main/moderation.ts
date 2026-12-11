/**
 * Lightweight local insult detector. It is deliberately conservative: only
 * direct insults, obscene abuse and explicit "shut up" phrases trigger a block.
 * The whole guard can be disabled in settings.
 */

const DIRECT_INSULTS = [
  'дурак',
  'дура',
  'дураки',
  'дурака',
  'идиот',
  'идиотка',
  'идиоты',
  'кретин',
  'кретинка',
  'дебил',
  'дебилка',
  'дебилы',
  'тупой',
  'тупая',
  'тупые',
  'тупица',
  'мразь',
  'сволочь',
  'скотина',
  'ублюдок',
  'придурок',
  'придурки',
  'недоумок',
  'ничтожество',
  'чмо',
  'лох',
  'лохи',
  'idiot',
  'moron',
  'dumbass',
  'stupid',
  'imbecile',
  'retard',
  'loser'
]

const OBSCENE = [
  'хуй',
  'хуя',
  'хуё',
  'хуе',
  'пизд',
  'бляд',
  'блят',
  'ебат',
  'ебан',
  'ёбан',
  'ебуч',
  'мудак',
  'мудил',
  'гандон',
  'долбоёб',
  'долбоеб',
  'пидор',
  'пидар',
  'сука',
  'сучка',
  'залуп',
  'fuck',
  'fucking',
  'asshole',
  'bastard',
  'bitch',
  'cunt',
  'motherfucker'
]

const SHUT_UP = [
  'заткнись',
  'заткнитесь',
  'замолчи',
  'замолчите',
  'пошёл ты',
  'пошел ты',
  'иди ты',
  'shut up',
  'shut the fuck up'
]

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s'-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function containsWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^\\p{L}])${escaped}([^\\p{L}]|$)`, 'u').test(text)
}

export function isInsult(value: string): boolean {
  const text = normalize(value)
  if (!text) return false

  for (const phrase of SHUT_UP) {
    if (text.includes(phrase)) return true
  }

  // Obscene words are abusive even without a direct "you".
  for (const word of OBSCENE) {
    if (text.includes(word)) return true
  }

  for (const word of DIRECT_INSULTS) {
    if (!containsWord(text, word)) continue
    // A direct insult is "ты дурак", "вы идиоты", "ты такой тупой".
    // A neutral mention inside a long sentence is ignored.
    const direct = new RegExp(
      `(^|[^\\p{L}])(ты|вы|тебя|вас|твой|ваш|твоя|ваша)\\s+[^.!?]{0,24}${word
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
      'u'
    ).test(text)
    if (direct || text.split(/\s+/).length <= 4) return true
  }

  return false
}

export function insultBlockMessage(minutes: number, locale: 'ru' | 'en'): string {
  return locale === 'en'
    ? `Chat is blocked for ${minutes} min: insults are not allowed. You can lift the block in the chat, or turn the guard off in Settings → Behavior.`
    : `Чат заблокирован на ${minutes} мин: оскорбления запрещены. Блокировку можно снять в чате, защиту — отключить в «Настройки → Поведение».`
}
