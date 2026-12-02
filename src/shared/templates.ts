export interface TemplateDefinition {
  id: string
  title: { ru: string; en: string }
  description: { ru: string; en: string }
  kind: 'presentation' | 'document' | 'spreadsheet' | 'card' | 'plan'
  prompt: { ru: string; en: string }
}

export const TEMPLATE_CATALOG: TemplateDefinition[] = [
  {
    id: 'presentation-8',
    title: { ru: 'Презентация на 8 слайдов', en: '8-slide presentation' },
    description: {
      ru: 'Красивая презентация с титульным слайдом, тезисами и выводами.',
      en: 'A polished presentation with a title slide, key points and conclusions.'
    },
    kind: 'presentation',
    prompt: {
      ru: 'Сделай презентацию на 8 слайдов по теме: [тема]. Нужны титульный слайд, 6 содержательных слайдов с короткими тезисами и финальный слайд с выводами. Подбери удачное название и подзаголовок.',
      en: 'Make an 8-slide presentation about: [topic]. Include a title slide, 6 content slides with short bullet points, and a final conclusions slide. Choose a good title and subtitle.'
    }
  },
  {
    id: 'letter',
    title: { ru: 'Письмо', en: 'Letter' },
    description: {
      ru: 'Официальное или личное письмо в Word.',
      en: 'A formal or personal letter in Word.'
    },
    kind: 'document',
    prompt: {
      ru: 'Сделай письмо в Word. Кому: [кому]. Тема: [тема]. Тон: [официальный/дружеский]. Кратко изложи суть и закончи уважительной подписью.',
      en: 'Create a Word letter. To: [recipient]. Subject: [subject]. Tone: [formal/friendly]. State the purpose briefly and end with a polite signature.'
    }
  },
  {
    id: 'application',
    title: { ru: 'Заявление', en: 'Application' },
    description: {
      ru: 'Заявление в организацию с шапкой и подписью.',
      en: 'A formal application with a header and signature.'
    },
    kind: 'document',
    prompt: {
      ru: 'Сделай заявление в Word. Организация: [куда]. От кого: [ФИО]. Суть: [что просите]. Добавь шапку, заголовок, основной текст, дату и место для подписи.',
      en: 'Create a formal application in Word. Organization: [where]. From: [full name]. Request: [what you ask for]. Add a header, title, body, date and signature line.'
    }
  },
  {
    id: 'budget',
    title: { ru: 'Бюджет на месяц', en: 'Monthly budget' },
    description: {
      ru: 'Таблица доходов и расходов с итогами и формулами.',
      en: 'An income and expense spreadsheet with totals and formulas.'
    },
    kind: 'spreadsheet',
    prompt: {
      ru: 'Сделай таблицу Excel «Бюджет на месяц». Колонки: категория, тип (доход/расход), план, факт, разница. Добавь разделы «Доходы», «Обязательные расходы», «Повседневные расходы», «Накопления» и итоговые строки с формулами.',
      en: 'Create an Excel monthly budget. Columns: category, type (income/expense), planned, actual, difference. Add sections for income, essential expenses, everyday expenses and savings, plus total rows with formulas.'
    }
  },
  {
    id: 'shopping',
    title: { ru: 'Список покупок', en: 'Shopping list' },
    description: {
      ru: 'Удобный список покупок с категориями и количеством.',
      en: 'A convenient shopping list with categories and quantities.'
    },
    kind: 'spreadsheet',
    prompt: {
      ru: 'Сделай таблицу Excel «Список покупок»: продукт, категория, количество, цена, сумма. Добавь примеры и итоговую строку.',
      en: 'Create an Excel shopping list: item, category, quantity, price, total. Add sample rows and a total row.'
    }
  },
  {
    id: 'recipe',
    title: { ru: 'Рецепт', en: 'Recipe' },
    description: {
      ru: 'Карточка рецепта с ингредиентами и шагами.',
      en: 'A recipe card with ingredients and steps.'
    },
    kind: 'document',
    prompt: {
      ru: 'Сделай красивый рецепт в Word. Блюдо: [название]. Добавь время приготовления, порции, список ингредиентов и пошаговые инструкции. Оформи заголовками и списками.',
      en: 'Create a beautiful recipe in Word. Dish: [name]. Add cooking time, servings, ingredients and step-by-step instructions. Use headings and lists.'
    }
  },
  {
    id: 'report',
    title: { ru: 'Отчёт', en: 'Report' },
    description: {
      ru: 'Структурированный отчёт с введением, разделами и выводами.',
      en: 'A structured report with an introduction, sections and conclusions.'
    },
    kind: 'document',
    prompt: {
      ru: 'Сделай отчёт в Word по теме: [тема]. Добавь титульный лист, введение, 2–3 раздела, выводы и список источников, если использовал интернет.',
      en: 'Create a Word report about: [topic]. Add a title page, introduction, 2–3 sections, conclusions and a source list if you used the web.'
    }
  },
  {
    id: 'card',
    title: { ru: 'Открытка', en: 'Greeting card' },
    description: {
      ru: 'Тёплое поздравление, которое можно распечатать.',
      en: 'A warm greeting card ready to print.'
    },
    kind: 'card',
    prompt: {
      ru: 'Сделай открытку-поздравление в PDF. Повод: [праздник]. Кому: [имя]. Добавь короткое тёплое поздравление, пожелания и красивую подпись. Оформи так, чтобы было приятно распечатать.',
      en: 'Create a greeting card PDF. Occasion: [holiday]. For: [name]. Add a short warm message, wishes and a nice signature. Make it printable and beautiful.'
    }
  },
  {
    id: 'trip',
    title: { ru: 'План поездки', en: 'Trip plan' },
    description: {
      ru: 'Маршрут, бюджет и список вещей.',
      en: 'Itinerary, budget and packing list.'
    },
    kind: 'plan',
    prompt: {
      ru: 'Сделай план поездки в Word. Куда: [город/страна]. Когда: [даты]. Кто едет: [состав]. Добавь маршрут по дням, бюджет, список вещей и важные советы.',
      en: 'Create a trip plan in Word. Destination: [city/country]. Dates: [dates]. Travelers: [who]. Add a day-by-day itinerary, budget, packing list and important tips.'
    }
  },
  {
    id: 'school',
    title: { ru: 'Школьный доклад', en: 'School report' },
    description: {
      ru: 'Доклад с планом, текстом и источниками.',
      en: 'A school report with an outline, text and sources.'
    },
    kind: 'document',
    prompt: {
      ru: 'Сделай школьный доклад в Word по теме: [тема]. Класс: [класс]. Добавь план, введение, основной текст, выводы и источники. Пиши понятным языком.',
      en: 'Create a school report in Word about: [topic]. Grade: [grade]. Add an outline, introduction, body, conclusions and sources. Use clear language.'
    }
  }
]
