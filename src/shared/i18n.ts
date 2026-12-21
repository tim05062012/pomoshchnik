export type Locale = 'ru' | 'en'

type Vars = Record<string, string | number>

/**
 * Перевод по русской строке-ключу. Так проще поддерживать:
 * в коде остаётся читаемый русский текст, а английский вариант лежит в словаре.
 */
const EN: Record<string, string> = {
  // Общее
  'Помощник': 'Assistant',
  'чат, поиск и документы': 'chat, search & documents',
  'Новый чат': 'New chat',
  'Настройки': 'Settings',
  'Отмена': 'Cancel',
  'Сохранить': 'Save',
  'Закрыть': 'Close',
  'Удалить': 'Delete',
  'Открыть': 'Open',
  'Открыть файл': 'Open file',
  'Показать в папке': 'Show in folder',
  'Прикрепить': 'Attach',
  'Прикрепить файл': 'Attach file',
  'Отправить': 'Send',
  'Остановить': 'Stop',
  'Готово': 'Done',
  'Ошибка': 'Error',
  'Загрузка…': 'Loading…',
  'Позже': 'Later',
  'Изменить': 'Change',
  'Проверить': 'Check',
  'Проверить подключение': 'Test connection',
  'Проверить обновления': 'Check for updates',
  'Перезапустить': 'Restart',
  'Перезапустить и обновить': 'Restart and update',
  'Копировать': 'Copy',
  'Скопировано': 'Copied',
  'Скрыть': 'Hide',
  'Повторить': 'Retry',
  'Редактировать': 'Edit',
  'Перегенерировать': 'Regenerate',
  'Закрепить': 'Pin',
  'Открепить': 'Unpin',
  'Экспорт': 'Export',
  'Экспорт в Word': 'Export to Word',
  'Экспорт в PDF': 'Export to PDF',
  'Поиск': 'Search',
  'Поиск по чатам': 'Search chats',
  'Шаблоны': 'Templates',
  'Файлы': 'Files',
  'Плагины': 'Plugins',
  'Интернет': 'Internet',
  'Модель': 'Model',
  'Вид': 'Appearance',
  'О программе': 'About',
  'Язык': 'Language',
  'Русский': 'Russian',
  'Английский': 'English',
  'Тема': 'Theme',
  'Светлая': 'Light',
  'Тёмная': 'Dark',
  'Размер текста': 'Text size',
  'Обычный': 'Normal',
  'Крупный': 'Large',
  'Рабочая папка': 'Working folder',
  'Папка данных': 'App data folder',
  'Открыть папку': 'Open folder',
  'Открыть рабочую папку': 'Open working folder',
  'Версия': 'Version',
  'Обновления': 'Updates',
  'Проверяю обновления…': 'Checking for updates…',
  'У вас последняя версия': 'You have the latest version',
  'Ещё не проверялись': 'Not checked yet',
  'Автообновления работают в установленной версии приложения':
    'Auto-updates work in the installed version of the app',
  'Проверка обновлений отключена': 'Update checks are disabled',
  'Найдено обновление — скачиваю': 'Update found — downloading',
  'Обновление готово к установке': 'Update ready to install',
  'Не удалось проверить обновления': 'Could not check for updates',
  'Начинаю загрузку…': 'Starting download…',
  'Перезапустите приложение, чтобы установить новую версию.':
    'Restart the app to install the new version.',
  'Доступно обновление {version}': 'Update {version} is available',
  'Скачивается обновление {version}': 'Downloading update {version}',
  'Обновление {version} готово': 'Update {version} is ready',
  'Обновление {version} готово к установке': 'Update {version} is ready to install',
  'Скачивается обновление {version} — {percent}%':
    'Downloading update {version} — {percent}%',
  'Найдено обновление {version}, начинаю загрузку…':
    'Found update {version}, starting download…',
  'Не удалось проверить обновления: {message}':
    'Could not check for updates: {message}',
  'Не удалось запустить установку обновления':
    'Could not start the update installation',

  // Sidebar
  'Здесь появятся ваши беседы': 'Your chats will appear here',
  'Сегодня': 'Today',
  'Вчера': 'Yesterday',
  'На этой неделе': 'This week',
  'Удалить беседу': 'Delete chat',
  'Удалить «{title}»? Это действие нельзя отменить.':
    'Delete “{title}”? This cannot be undone.',
  'MCP не подключён': 'MCP not connected',
  'MCP: {count} подключено': 'MCP: {count} connected',
  'Поиск и файлы включены': 'Search and files are on',

  // Empty state
  'Ваш личный помощник': 'Your personal assistant',
  'Здравствуйте! Чем помочь?': 'Hello! How can I help?',
  'Могу найти информацию в интернете, сделать презентацию, таблицу или документ Word. Прикрепляйте файлы — прочитаю и помогу с ними. Просто напишите, что нужно.':
    'I can search the web, make a presentation, a spreadsheet or a Word document. Attach files and I will read them and help. Just tell me what you need.',
  'Сделать презентацию': 'Make a presentation',
  'Расскажу тему — соберу слайды с заголовками и тезисами.':
    'Give me a topic — I will build slides with headings and key points.',
  'Собрать таблицу': 'Build a spreadsheet',
  'Бюджет, список покупок, план дел — всё в аккуратном Excel.':
    'A budget, shopping list or plan — neatly in Excel.',
  'Найти в интернете': 'Search the web',
  'Найду свежую информацию и дам ссылки на источники.':
    'I will find fresh information and cite the sources.',
  'Разобрать документ': 'Understand a document',
  'Пришлите PDF, Word, Excel или фото — прочитаю и объясню.':
    'Send a PDF, Word, Excel file or photo — I will read and explain it.',
  'Работает с ключом API или входом через аккаунт. Данные остаются на компьютере.':
    'Works with an API key or account sign-in. Data stays on this computer.',
  'Выберите провайдера, войдите в аккаунт или вставьте ключ. Настройки применяются сразу после сохранения.':
    'Choose a provider, sign in to an account or paste a key. Settings apply right after saving.',
  'Или начните с шаблона': 'Or start from a template',
  'Открыть шаблоны': 'Open templates',
  'Глубокий поиск': 'Deep research',
  'Несколько запросов, сравнение источников и отчёт со ссылками.':
    'Multiple searches, source comparison and a report with links.',
  'Включён': 'Enabled',
  'Выключен': 'Disabled',

  // Composer / messages
  'Напишите, что нужно сделать…': 'Tell me what to do…',
  'Помощник отвечает… Можно остановить кнопкой ■':
    'The assistant is replying… You can stop it with ■',
  'Enter — отправить · Shift + Enter — новая строка':
    'Enter — send · Shift + Enter — new line',
  'Стоп': 'Stop',
  'Вы': 'You',
  'Остановлено': 'Stopped',
  'Пустой ответ': 'Empty response',
  'Показать больше': 'Show more',
  'Параметры': 'Parameters',
  'Результат': 'Result',
  'Файл': 'File',
  'Документ Word': 'Word document',
  'Таблица Excel': 'Excel spreadsheet',
  'Презентация': 'Presentation',
  'PDF': 'PDF',
  'Изображение': 'Image',
  'Текст': 'Text',
  'Создано в приложении «Помощник»': 'Created with Assistant',
  'Читаю «{name}»…': 'Reading “{name}”…',
  'Читаю прикреплённые файлы…': 'Reading attachments…',
  'Думаю…': 'Thinking…',
  'Думаю над результатом…': 'Thinking about the result…',
  'Ищу источники…': 'Searching for sources…',
  'Скачивается…': 'Downloading…',
  'Документ': 'Document',
  'Ссылка': 'Link',

  // Attachments / file cards
  'Word': 'Word',
  'Excel': 'Excel',
  'PowerPoint': 'PowerPoint',
  'Убрать {name}': 'Remove {name}',
  'Не удалось открыть файл': 'Could not open the file',
  'Не удалось прикрепить «{name}»: {error}': 'Could not attach “{name}”: {error}',
  '«{name}» больше 30 МБ — такие файлы пока не поддерживаются':
    '“{name}” is larger than 30 MB — such files are not supported yet',
  'За один раз можно прикрепить не больше {count} файлов':
    'You can attach up to {count} files at a time',
  'Это не файл': 'This is not a file',
  'Нет файлов': 'No files',
  'Пусто': 'Empty',
  'Файл не найден': 'File not found',
  'Это папка, а не файл': 'This is a folder, not a file',
  'Файл выглядит как двоичный': 'The file looks binary',
  'Формат {ext} пока не поддерживается. Поддерживаются PDF, DOCX, XLSX, PPTX, CSV, HTML, TXT, MD и изображения.':
    'The {ext} format is not supported yet. Supported: PDF, DOCX, XLSX, PPTX, CSV, HTML, TXT, MD and images.',
  'Не удалось прочитать файл': 'Could not read the file',
  'Не удалось прочитать файл: {error}': 'Could not read the file: {error}',
  'Скачать': 'Download',
  'Удалить в корзину': 'Move to trash',
  'Предпросмотр': 'Preview',
  'Размер': 'Size',
  'Изменён': 'Modified',
  'Имя': 'Name',
  'Тип': 'Type',
  'Ничего не найдено': 'Nothing found',
  'Поиск по файлам…': 'Search files…',
  'Открыть папку с файлами': 'Open files',
  'Файлы помощника': 'Assistant files',

  // Settings
  'Выберите провайдера и вставьте ключ. Настройки применяются сразу после сохранения.':
    'Choose a provider and paste your key. Settings apply right after saving.',
  'Провайдер': 'Provider',
  'Ключ API': 'API key',
  'Название модели': 'Model name',
  'Список': 'List',
  'Где взять ключ?': 'Where to get a key?',
  'Можно выбрать из подсказки или вписать название вручную.':
    'Pick a suggestion or type the model name manually.',
  'Дополнительно': 'Advanced',
  'Адрес API (base URL)': 'API address (base URL)',
  'Творческость: {value}': 'Creativity: {value}',
  'Меньше — точнее и суше, больше — живее и свободнее.':
    'Lower is more precise, higher is more vivid and free.',
  'Сервер не вернул список моделей. Впишите название вручную.':
    'The server returned no models. Type the name manually.',
  'Модель ответила: «{text}»': 'The model replied: “{text}”',
  'Подключение работает, модель ответила пустым сообщением.':
    'Connection works, but the model returned an empty message.',
  'Укажите адрес API (base URL).': 'Enter the API address (base URL).',
  'Укажите название модели.': 'Enter the model name.',
  'Вставьте ключ API.': 'Paste an API key.',
  'Ключ API не подошёл или у него нет доступа к модели. Откройте «Настройки» и проверьте ключ.':
    'The API key is invalid or has no access to the model. Check it in Settings.',
  'На счёте провайдера закончились средства. Пополните баланс или выберите другого провайдера.':
    'The provider account has no funds. Top it up or choose another provider.',
  'Модель или адрес API не найдены. Проверьте название модели и base URL. Ответ сервера: {error}':
    'Model or API address not found. Check the model name and base URL. Server response: {error}',
  'Слишком много запросов или закончилась квота. Подождите минуту и попробуйте снова — или выберите другую модель.':
    'Too many requests or the quota is exhausted. Wait a minute and try again — or choose another model.',
  'Сервер модели временно недоступен. Попробуйте ещё раз через минуту.':
    'The model server is temporarily unavailable. Try again in a minute.',
  'Нет связи с сервером модели. Проверьте интернет и адрес API в настройках.':
    'No connection to the model server. Check the internet and the API address in Settings.',
  'Не настроен ключ API. Откройте «Настройки» и вставьте ключ провайдера — после этого можно общаться.':
    'No API key configured. Open Settings and paste your provider key to start chatting.',
  'Не выбрана модель. Откройте «Настройки» и укажите модель.':
    'No model selected. Open Settings and choose a model.',
  'Беседа не найдена. Создайте новый чат.': 'Chat not found. Create a new chat.',
  'Не удалось сохранить ответ': 'Could not save the response',
  'Помощник уже отвечает в этой беседе': 'The assistant is already replying in this chat',
  'Не удалось отправить сообщение': 'Could not send the message',
  'Этот путь находится вне рабочей папки. Я могу работать только внутри неё и с прикреплёнными файлами.':
    'This path is outside the working folder. I can only work inside it and with attached files.',
  'Локальные и служебные адреса открывать нельзя': 'Local and service addresses cannot be opened',
  'Можно открывать только ссылки http и https': 'Only http and https links can be opened',
  'Некорректная ссылка': 'Invalid link',
  'Не указана ссылка': 'No link provided',
  'Не указан путь к файлу': 'No file path provided',
  'Некорректный путь к файлу': 'Invalid file path',
  'Не указан путь': 'No path provided',
  'Поиск в интернете': 'Web search',
  'Без ключей используется бесплатный DuckDuckGo. Если добавить ключ Tavily или Brave, поиск станет стабильнее и точнее.':
    'DuckDuckGo works for free without keys. Adding a Tavily or Brave key makes search more reliable and precise.',
  'Ключ Tavily': 'Tavily key',
  'Получить ключ Tavily': 'Get a Tavily key',
  'Ключ Brave Search': 'Brave Search key',
  'Получить ключ Brave': 'Get a Brave key',
  'Свой SearXNG (необязательно)': 'Custom SearXNG (optional)',
  'Адрес вашего экземпляра SearXNG с включённым JSON-форматом.':
    'Address of your SearXNG instance with JSON enabled.',
  'Здесь помощник создаёт документы и куда складывает скачанные файлы.':
    'The assistant creates documents here and saves downloaded files.',
  'Прикреплённые в чат файлы копируются в папку данных приложения — оригиналы остаются на месте.':
    'Files attached to chats are copied into the app data folder — the originals stay untouched.',
  'Дополнительные инструменты по протоколу Model Context Protocol. Формат — JSON массив. Обычному пользователю это не нужно; настройка для продвинутых.':
    'Extra tools via Model Context Protocol. Format: a JSON array. Most users do not need this; it is an advanced setting.',
  'Пример конфигурации': 'Example configuration',
  'Серверы (JSON)': 'Servers (JSON)',
  'Проверить подключения': 'Test connections',
  'После сохранения серверы подключатся автоматически. Ошибки появятся ниже.':
    'Servers connect automatically after saving. Errors will appear below.',
  'Не подключён': 'Not connected',
  '{count} инструментов': '{count} tools',
  'Серверы MCP': 'MCP servers',
  'Плагины помощника': 'Assistant plugins',
  'Плагины добавляются только с обновлениями приложения. Устанавливайте и включайте те, что нужны.':
    'Plugins are added only with app updates. Install and enable the ones you need.',
  'Установить': 'Install',
  'Удалить плагин': 'Uninstall',
  'Встроенный плагин': 'Built-in plugin',
  'Уже установлен': 'Installed',
  'Плагин включён': 'Plugin enabled',
  'Плагин выключен': 'Plugin disabled',
  'Плагин установлен': 'Plugin installed',
  'Плагин удалён': 'Plugin uninstalled',
  'Инструменты': 'Tools',
  'Возможности': 'Capabilities',
  'Ключи провайдера, Tavily и Brave шифруются средствами Windows. Токены внутри MCP-конфигурации (поля env и headers) хранятся в settings.json в открытом виде — не подключайте чужие MCP-серверы.':
    'Provider, Tavily and Brave keys are encrypted by Windows. Tokens inside MCP config (env and headers) are stored in settings.json in plain text — do not connect untrusted MCP servers.',
  'Ключи API хранятся локально и шифруются средствами Windows. Приложение не отправляет их никуда, кроме выбранного вами провайдера.':
    'API keys are stored locally and encrypted by Windows. The app sends them only to the provider you choose.',
  '«Помощник» — настольное приложение для общения с ИИ, поиска в интернете и создания документов. Работает с вашим ключом API.':
    '“Assistant” is a desktop app for chatting with AI, searching the web and creating documents. It works with your API key.',
  'Внешний вид': 'Appearance',
  'Сохранено': 'Saved',
  'Настройки сохранены': 'Settings saved',
  'Не удалось сохранить настройки': 'Could not save settings',

  // Onboarding
  'Давайте настроим помощника': 'Let’s set up your assistant',
  'Один раз вставляем ключ — дальше просто общаемся.':
    'Paste the key once — then simply chat.',
  'Модель и ключ': 'Model and key',
  'Куда сохранять файлы': 'Where to save files',
  'Здесь будут появляться презентации, таблицы и документы, которые создаст помощник.':
    'Presentations, spreadsheets and documents created by the assistant will appear here.',
  'Начать': 'Start',
  'Настроить позже': 'Set up later',
  'Ключ хранится только на этом компьютере в зашифрованном виде.':
    'The key is stored only on this computer, encrypted.',
  'Вставьте ключ API — без него помощник не сможет отвечать.':
    'Paste an API key — the assistant cannot reply without it.',
  'Настроить помощника': 'Set up the assistant',
  'Язык интерфейса': 'Interface language',

  // Errors / toasts
  'Не удалось подключить MCP-серверы': 'Could not connect MCP servers',
  'Не удалось запуститься': 'Failed to start',
  'Загружаю настройки…': 'Loading settings…',
  'Некорректная беседа': 'Invalid chat',
  'Беседа не найдена': 'Chat not found',
  'Некорректный идентификатор беседы': 'Invalid chat identifier',
  'Неизвестная ошибка': 'Unknown error',
  'Ошибка инструмента: {error}': 'Tool error: {error}',
  'Инструмент «{name}» недоступен.': 'Tool “{name}” is unavailable.',
  'Инструмент «{name}» не успел выполнить задачу за {seconds} секунд':
    'Tool “{name}” did not finish within {seconds} seconds',
  'MCP-инструмент «{name}» не ответил вовремя': 'MCP tool “{name}” did not respond in time',
  'Аргументы инструмента должны быть объектом JSON':
    'Tool arguments must be a JSON object',
  'Не удалось разобрать аргументы инструмента как JSON':
    'Could not parse tool arguments as JSON',
  'Достигнут лимит шагов': 'Step limit reached',
  'PDF содержит {pages} страниц, обработаны первые {processed}':
    'The PDF has {pages} pages; the first {processed} were processed',
  '…[текст обрезан: показаны первые {count} символов]':
    '…[text truncated: first {count} characters shown]',
  '…[файл показан не полностью]': '…[file shown partially]',
  '[изображение]': '[image]',
  '[Прикреплено изображение: {name}]': '[Image attached: {name}]',
  '[Прикреплён файл «{name}», но прочитать его не удалось: {error}]':
    '[File “{name}” attached, but could not be read: {error}]',
  '[Прикреплён файл «{name}», текст не извлечён]':
    '[File “{name}” attached, no text extracted]',
  '--- Файл «{name}» ({type}, {size}) ---': '--- File “{name}” ({type}, {size}) ---',
  '--- Конец файла «{name}» ---': '--- End of file “{name}” ---',
  '[Файл большой, текст показан не полностью.]':
    '[The file is large; text is shown partially.]',
  'Не удалось создать документ: {error}': 'Could not create the document: {error}',
  'Не удалось создать таблицу: {error}': 'Could not create the spreadsheet: {error}',
  'Не удалось создать презентацию: {error}': 'Could not create the presentation: {error}',
  'Не удалось создать PDF: {error}': 'Could not create the PDF: {error}',
  'Документ Word создан: «{name}» ({size}).': 'Word document created: “{name}” ({size}).',
  'Таблица Excel создана: «{name}» ({size}).': 'Excel spreadsheet created: “{name}” ({size}).',
  'Презентация создана: «{name}» ({size}, слайдов: {slides}).':
    'Presentation created: “{name}” ({size}, {slides} slides).',
  'PDF создан: «{name}» ({size}).': 'PDF created: “{name}” ({size}).',
  'Файл сохранён: «{name}» ({size}).': 'File saved: “{name}” ({size}).',
  'Файл слишком большой: максимум 5 МБ текста.':
    'The file is too large: maximum 5 MB of text.',
  'Папка создана: «{name}».': 'Folder created: “{name}”.',
  'Папка не найдена: {name}': 'Folder not found: {name}',
  'Источник не найден': 'Source not found',
  'Исходный файл не найден': 'Source file not found',
  'Файл перемещён в «{name}».': 'File moved to “{name}”.',
  'Не удалось открыть: {error}': 'Could not open: {error}',
  'Открыл «{name}» на компьютере.': 'Opened “{name}” on the computer.',
  'Сейчас {date} (часовой пояс: {zone}).': 'It is {date} (time zone: {zone}).',
  'Содержимое «{name}»:': 'Contents of “{name}”:',
  'Пока пусто. Здесь можно создавать файлы.': 'Empty for now. You can create files here.',
  'Файл «{name}» ({size}):': 'File “{name}” ({size}):',
  'Результаты поиска ({engine}) по запросу «{query}»:':
    'Search results ({engine}) for “{query}”:',
  'Без описания.': 'No description.',
  'Найдено {count} результатов': 'Found {count} results',
  'Страница «{title}» ({url}):': 'Page “{title}” ({url}):',
  '…[страница обрезана]': '…[page truncated]',
  'Сайт ответил HTTP {status}': 'The site returned HTTP {status}',
  'Файл скачан: «{name}» ({size}).': 'File downloaded: “{name}” ({size}).',
  'Не удалось скачать файл: {error}': 'Could not download the file: {error}',
  'Файл больше 30 МБ': 'The file is larger than 30 MB',
  'По этой ссылке не текстовая страница, а файл. Используйте download_file.':
    'This link points to a file, not a text page. Use download_file.',
  'Страница слишком большая': 'The page is too large',
  'PDF слишком большой': 'The PDF is too large',
  'Поиск не удался. {errors}': 'Search failed. {errors}',
  'DuckDuckGo не вернул результаты. Попробуйте ещё раз или добавьте ключ Tavily в настройках.':
    'DuckDuckGo returned no results. Try again or add a Tavily key in Settings.',
  'Tavily не нашёл результатов': 'Tavily found no results',
  'Brave не нашёл результатов': 'Brave found no results',
  'SearXNG не нашёл результатов': 'SearXNG found no results',
  'Bing не вернул результаты': 'Bing returned no results',
  'Пустой поисковый запрос': 'Empty search query',
  'Не указан URL': 'No URL provided',
  'Некорректный URL': 'Invalid URL',

  // Tools
  'Смотрю рабочую папку': 'Looking at the working folder',
  'Смотрю папку «{folder}»': 'Looking at folder “{folder}”',
  'Читаю «{name}»': 'Reading “{name}”',
  'Сохраняю «{name}»': 'Saving “{name}”',
  'Создаю папку «{name}»': 'Creating folder “{name}”',
  'Перемещаю «{name}»': 'Moving “{name}”',
  'Открываю «{name}»': 'Opening “{name}”',
  'Смотрю дату и время': 'Checking date and time',
  'Ищу в интернете: «{query}»': 'Searching the web: “{query}”',
  'Читаю сайт {host}': 'Reading {host}',
  'Читаю сайт': 'Reading website',
  'Скачиваю {name}': 'Downloading {name}',
  'Скачиваю файл': 'Downloading file',
  'Создаю документ «{name}»': 'Creating document “{name}”',
  'Создаю таблицу «{name}»': 'Creating spreadsheet “{name}”',
  'Создаю презентацию «{name}»': 'Creating presentation “{name}”',
  'Создаю PDF «{name}»': 'Creating PDF “{name}”',
  'Редактирую документ «{name}»': 'Editing document “{name}”',
  'Редактирую таблицу «{name}»': 'Editing spreadsheet “{name}”',
  'Управляю MCP-серверами': 'Managing MCP servers',
  'Управляю плагинами': 'Managing plugins',

  // Chat actions
  'Действия с сообщением': 'Message actions',
  'Скопировать текст': 'Copy text',
  'Текст скопирован': 'Text copied',
  'Перегенерировать ответ': 'Regenerate response',
  'Редактировать сообщение': 'Edit message',
  'Вернуть в поле ввода': 'Return to input',
  'Закреплённые': 'Pinned',
  'Все чаты': 'All chats',
  'Найдено: {count}': 'Found: {count}',
  'Экспортировать чат': 'Export chat',
  'Чат экспортирован: «{name}»': 'Chat exported: “{name}”',
  'Не удалось экспортировать чат: {error}': 'Could not export the chat: {error}',
  'Нет сообщений для экспорта': 'No messages to export',
  'Сначала выберите беседу': 'Select a chat first',

  // Research
  'Глубокий поиск включён': 'Deep research enabled',
  'Глубокий поиск выключен': 'Deep research disabled',
  'Исследую тему…': 'Researching the topic…',
  'Источники': 'Sources',

  // Voice
  'Голосовой ввод': 'Voice input',
  'Распознавание речи': 'Speech recognition',
  'Локально (Whisper на этом компьютере)': 'Local (Whisper on this computer)',
  'Облачный STT API': 'Cloud STT API',
  'Аудио не покидает компьютер. Модель скачивается один раз и работает без интернета.':
    'Audio never leaves the computer. The model is downloaded once and works offline.',
  'Аудио отправляется в Whisper-совместимый API.':
    'Audio is sent to a Whisper-compatible API.',
  'Локальная модель': 'Local model',
  'Быстрая (tiny, ~32 МБ)': 'Fast (tiny, ~32 MB)',
  'Сбалансированная (base, ~60 МБ)': 'Balanced (base, ~60 MB)',
  'Точная (small, ~190 МБ)': 'Accurate (small, ~190 MB)',
  'Состояние модели': 'Model status',
  'Модель установлена': 'Model installed',
  'Модель не установлена': 'Model is not installed',
  'Проверяю…': 'Checking…',
  'Скачать модель': 'Download model',
  'Скачиваю компонент распознавания… {percent}%':
    'Downloading the speech component… {percent}%',
  'Скачиваю модель… {percent}%': 'Downloading the model… {percent}%',
  'Модель распознавания готова': 'Speech model is ready',
  'Не удалось скачать модель: {error}': 'Could not download the model: {error}',
  'Открыть папку моделей': 'Open models folder',
  'Запись…': 'Recording…',
  'Остановить запись': 'Stop recording',
  'Распознаю речь…': 'Transcribing…',
  'Не удалось начать запись': 'Could not start recording',
  'Нет доступа к микрофону': 'No microphone access',
  'Распознавание речи не настроено. Укажите модель транскрипции в настройках.':
    'Speech recognition is not configured. Set a transcription model in Settings.',
  'Модель транскрипции': 'Transcription model',
  'Модель для распознавания речи (например, whisper-1).':
    'Model used for speech recognition (for example, whisper-1).',
  'Прослушать': 'Read aloud',
  'Остановить чтение': 'Stop reading',
  'Чтение недоступно на этом компьютере': 'Speech is not available on this computer',

  // Templates
  'Выберите шаблон': 'Choose a template',
  'Шаблон подставит готовую просьбу в поле ввода — её можно изменить.':
    'The template fills the input with a ready request — you can edit it.',
  'Презентация на 8 слайдов': '8-slide presentation',
  'Письмо': 'Letter',
  'Заявление': 'Application',
  'Бюджет на месяц': 'Monthly budget',
  'Список покупок': 'Shopping list',
  'Рецепт': 'Recipe',
  'Отчёт': 'Report',
  'Открытка': 'Greeting card',
  'План поездки': 'Trip plan',
  'Школьный доклад': 'School report',

  // Files manager
  'Поиск по рабочей папке': 'Search the working folder',
  'Корзина': 'Trash',
  'Удалить файл «{name}»? Он переместится в корзину Windows.':
    'Delete “{name}”? It will be moved to the Windows Recycle Bin.',
  'Файл перемещён в корзину': 'File moved to the trash',
  'Не удалось удалить файл: {error}': 'Could not delete the file: {error}',
  'Предпросмотр недоступен': 'Preview is not available',
  'Открыть в программе': 'Open in app',
  'Обновить': 'Refresh',
  'Скрыть скрытые файлы': 'Hide hidden files',
  'Показать скрытые файлы': 'Show hidden files',

  // Plugins/MCP
  'Плагин установлен. Его инструменты доступны помощнику.':
    'Plugin installed. Its tools are available to the assistant.',
  'Плагин удалён. Его инструменты больше не доступны.':
    'Plugin uninstalled. Its tools are no longer available.',
  'MCP-сервер добавлен': 'MCP server added',
  'MCP-сервер обновлён': 'MCP server updated',
  'MCP-сервер удалён': 'MCP server removed',
  'MCP-сервер включён': 'MCP server enabled',
  'MCP-сервер выключен': 'MCP server disabled',
  'Нужно указать имя сервера': 'A server name is required',
  'Нужно указать команду или URL': 'A command or URL is required',
  'Сервер с таким именем уже есть': 'A server with this name already exists',
  'Сервер не найден': 'Server not found',
  'Плагин не найден': 'Plugin not found',
  'Плагин уже установлен': 'Plugin already installed',
  'Плагин не установлен': 'Plugin is not installed',
  'Агент изменил список MCP-серверов': 'The assistant changed the MCP server list',
  'Агент изменил плагины': 'The assistant changed the plugins',

  // Misc
  'Например: «Сделай презентацию про здоровое питание, 8 слайдов»':
    'For example: “Make a presentation about healthy eating, 8 slides”',
  'Например: «Собери таблицу расходов семьи на месяц»':
    'For example: “Build a family monthly budget spreadsheet”',
  'Например: «Найди выставки в Москве в этом месяце»':
    'For example: “Find exhibitions in Moscow this month”',
  'Например: «Прочитай этот PDF и перескажи главное»':
    'For example: “Read this PDF and summarize the key points”',
  'Скриншот': 'Screenshot',
  'Снимок экрана': 'Screen capture',
  'Вставить из буфера': 'Paste from clipboard',
  'Микрофон': 'Microphone',
  'Автоматически': 'Automatic',
  'Автообновления недоступны': 'Auto-updates are unavailable',
  'Включить': 'Enable',
  'Вставьте ключ…': 'Paste the key…',
  'Выберите файл слева': 'Select a file on the left',
  'Выключить': 'Disable',
  'ИИ-помощник': 'AI assistant',
  'Модель не выбрана': 'No model selected',
  'Можно оставить пустым': 'Can be left empty',
  'Найди в интернете, какие выставки и события проходят в Москве в этом месяце.':
    'Find exhibitions and events in Moscow this month.',
  'Не удалось распознать речь': 'Could not transcribe the speech',
  'Не удалось удалить файл': 'Could not delete the file',
  'Ожидается массив серверов в квадратных скобках.':
    'Expected an array of servers in square brackets.',
  'Отпустите файлы — прикреплю их к сообщению':
    'Drop the files — I will attach them to the message',
  'Поиск шаблонов…': 'Search templates…',
  'Показать ключ': 'Show key',
  'Сделай презентацию про здоровое питание, 8 слайдов. Пиши простым языком.':
    'Make an 8-slide presentation about healthy eating. Use simple language.',
  'Сделай таблицу Excel «Расходы семьи на месяц»: категория, планируемая сумма, фактическая сумма, комментарий. Заполни примером.':
    'Create an Excel spreadsheet “Family monthly expenses”: category, planned amount, actual amount, comment. Fill it with an example.',
  'Скрыть ключ': 'Hide key',
  'Файлов: {count} · {size}': 'Files: {count} · {size}',
  'Язык распознавания': 'Recognition language',
  'код': 'code',
  'необязательно': 'optional',
  'новая строка': 'new line',
  'отправить': 'send',
  'эту беседу': 'this chat',
  'Чат': 'Chat',
  'Нет сообщения для повторной генерации': 'There is no message to regenerate',
  'Сначала остановите текущий ответ': 'Stop the current response first',
  'API-ключ': 'API key',
  'Аккаунт': 'Account',
  'Введите код на странице входа': 'Enter the code on the sign-in page',
  'Войти через {provider}': 'Sign in with {provider}',
  'Вставьте код авторизации': 'Paste the authorization code',
  'Вход через аккаунт провайдера': 'Signed in with a provider account',
  'Выйти': 'Sign out',
  'Завершите вход в открывшемся браузере…': 'Finish signing in in the opened browser…',
  'Завершить': 'Finish',
  'Код из браузера': 'Code from the browser',
  'Не удалось войти': 'Sign-in failed',
  'Сначала войдите в аккаунт провайдера.': 'Sign in to the provider account first.',
  'Ожидаю подтверждения…': 'Waiting for confirmation…',
  'Откройте страницу, разрешите доступ и скопируйте код.':
    'Open the page, allow access and copy the code.',
  'Открыть страницу входа': 'Open sign-in page',
  'Отменить вход': 'Cancel sign-in',
  'Подключено': 'Connected',
  'Способ входа': 'Sign-in method',
  'Страница откроется в браузере. Введите этот код и подтвердите вход.':
    'The page will open in your browser. Enter this code and confirm.',
  'Этот провайдер использует вход через аккаунт. Нажмите «Войти» в настройках провайдера.':
    'This provider uses account sign-in. Press “Sign in” in the provider settings.',
  'Слайд {number}': 'Slide {number}',
  'Беседа': 'Chat',
  'Документ изменён: «{name}» (замен: {replaced}, добавлено: {appended}).':
    'Document updated: “{name}” (replacements: {replaced}, appended: {appended}).',
  'Таблица изменена: «{name}» ({size}).':
    'Spreadsheet updated: “{name}” ({size}).',
  'Не удалось изменить документ: {error}': 'Could not update the document: {error}',
  'Не удалось изменить таблицу: {error}': 'Could not update the spreadsheet: {error}',
  'Редактирование поддерживается только для файлов .docx':
    'Editing is supported only for .docx files',
  'Редактирование поддерживается только для файлов .xlsx':
    'Editing is supported only for .xlsx files',
  'Ключ API не подошёл при загрузке списка моделей.':
    'The API key was rejected while loading models.',
  'Сервер вернул HTTP {status} при загрузке списка моделей.':
    'The server returned HTTP {status} while loading models.',
  'Ищу в файлах…': 'Searching your files…',
  'Знания': 'Knowledge',
  'Знания из рабочей папки': 'Knowledge from your working folder',
  'Помощник индексирует документы, заметки и таблицы в рабочей папке и сам подставляет подходящие фрагменты в ответ. Всё хранится на компьютере.':
    'The assistant indexes documents, notes and spreadsheets in your working folder and adds relevant fragments to the answer. Everything stays on your computer.',
  'Использовать знания из файлов': 'Use knowledge from files',
  'Включено': 'On',
  'Выключено': 'Off',
  'При каждом вопросе помощник ищет подходящие фрагменты и передаёт модели только их, а не всю папку.':
    'For every question the assistant finds relevant fragments and sends only those to the model, not the whole folder.',
  'Сколько фрагментов подставлять': 'How many fragments to include',
  'Проиндексировано': 'Indexed',
  '{files} файлов, {chunks} фрагментов': '{files} files, {chunks} fragments',
  'Обновлено': 'Updated',
  'Индексирую файлы…': 'Indexing files…',
  'Обновить индекс': 'Rebuild index',
  'Индекс знаний обновлён': 'Knowledge index updated',
  'Индексируются PDF, Word, Excel, PowerPoint, текстовые файлы и код. Файлы больше 4 МБ и служебные папки пропускаются.':
    'PDF, Word, Excel, PowerPoint, text files and code are indexed. Files over 4 MB and service folders are skipped.',
  'Окно контекста модели': 'Model context window',
  'контекст': 'context',
  'Контекст: {used} из {limit} токенов': 'Context: {used} of {limit} tokens',
  'Окно контекста: {tokens} токенов ({source})':
    'Context window: {tokens} tokens ({source})',
  'задано вручную': 'manual',
  'получено от провайдера': 'from provider',
  'из встроенного списка': 'from the built-in list',
  'Окно контекста (токенов)': 'Context window (tokens)',
  'Оставьте пустым — приложение определит размер автоматически и возьмёт из списка модели, если провайдер не сообщает его.':
    'Leave empty to detect the size automatically. If the provider does not report it, the built-in model list is used.',
  'Телефон': 'Phone',
  'Assistant на телефоне': 'Assistant on your phone',
  'Подключите Android-телефон к этому компьютеру по Wi-Fi: чаты, модели и файлы останутся на ПК, а телефон будет только экраном. Сервер работает только в локальной сети.':
    'Connect an Android phone to this computer over Wi-Fi: chats, models and files stay on the PC, and the phone is just a screen. The server works only on your local network.',
  'Сервер для телефона': 'Phone server',
  'Изменения применяются после нажатия «Сохранить».':
    'Changes apply after you press Save.',
  'Порт': 'Port',
  'Адрес': 'Address',
  'Код сопряжения': 'Pairing code',
  'Код действует до': 'Code valid until',
  'Новый код': 'New code',
  'Новый код сопряжения создан': 'New pairing code created',
  'Сервер запустится после сохранения настроек.':
    'The server will start after saving the settings.',
  'В приложении Assistant на телефоне выберите «Подключиться к компьютеру», введите адрес и код. Телефон и ПК должны быть в одной Wi-Fi сети. Ключи API и файлы не покидают компьютер.':
    'In the Assistant app on your phone, choose “Connect to computer”, then enter the address and code. The phone and PC must be on the same Wi-Fi network. API keys and files never leave the computer.',
  'Если Windows спросит про доступ к сети, разрешите приложению частные сети.':
    'If Windows asks about network access, allow private networks for the app.',
  'Сбросить доступ': 'Reset access',
  'Отключить все телефоны? Понадобится ввести новый код сопряжения.':
    'Disconnect all phones? You will need to enter a new pairing code.',
  'Доступ для телефонов сброшен': 'Phone access has been reset',
  'Где искать': 'Where to search',
  'Вся система': 'Whole computer',
  'Индексируются все локальные диски, кроме системных папок, AppData, node_modules и служебных каталогов. Это может занять несколько минут и занять место на диске.':
    'All local drives are indexed except system folders, AppData, node_modules and service directories. This can take several minutes and use disk space.',
  'Индексируется только рабочая папка из раздела «Файлы».':
    'Only the working folder from the Files section is indexed.',
  'Корни индекса': 'Index roots',
  'найдено {scanned}, прочитано {indexed}':
    'found {scanned}, read {indexed}',
  'Поведение': 'Behavior',
  'Защита общения': 'Conversation guard',
  'Помощник сам следит за общением: сначала предупреждает, что оскорбления запрещены, а если пользователь продолжает оскорблять — блокирует чат навсегда с помощью инструмента block_chat. Блокировку нельзя отменить; защиту можно заранее выключить, но тогда инструмент блокировки недоступен.':
    'The assistant watches the conversation itself: first it warns that insults are not allowed, and if the user keeps insulting it blocks the chat forever with the block_chat tool. The block cannot be undone; you can turn the guard off in advance, but then the blocking tool is unavailable.',
  'Реагировать на оскорбления': 'React to insults',
  'Решение принимает выбранная модель по инструкции. Отдельного алгоритма и локальных списков слов нет.':
    'The selected model makes the decision following the skill instructions. There is no local keyword algorithm.',
  'Чат заблокирован навсегда из-за оскорблений':
    'Chat blocked forever because of insults',
  'Блокировка необратима. Единственный способ — заранее выключить защиту, тогда помощник не сможет блокировать чаты.':
    'The block is irreversible. The only option is to turn the guard off in advance so the assistant cannot block chats.',
  'Устройства нашли друг друга': 'Devices found each other',
  'Поиск модели…': 'Search models…',
  'Терминал': 'Terminal',
  'STT API (необязательно)': 'STT API (optional)',
  'Whisper-совместимый API для распознавания речи. Если пусто, используется активный провайдер OpenAI/Groq/Mistral или их сохранённый профиль.':
    'Whisper-compatible API for speech recognition. When empty, the active OpenAI/Groq/Mistral provider or its saved profile is used.',
  'Ключ STT API (необязательно)': 'STT API key (optional)',
  'Ключ отдельного STT API': 'Separate STT API key',
  'Ключ хранится зашифрованным на этом компьютере.':
    'The key is stored encrypted on this computer.',
  'Сжатие контекста': 'Context compression',
  'Обрезать старые сообщения (как сейчас)': 'Trim old messages (current behavior)',
  'Суммаризировать старые сообщения': 'Summarize old messages',
  'Что делать, когда история перестаёт помещаться в контекст: отбрасывать старые сообщения или сначала сжимать их в краткое резюме.':
    'What to do when history no longer fits the context: drop old messages or first compress them into a short summary.',
  'Сжимаю историю…': 'Compressing history…',
  'Распознавание речи не настроено: выберите активного провайдера OpenAI/Groq/Mistral с API-ключом или укажите отдельный Whisper-совместимый API в настройках.':
    'Speech recognition is not configured: choose an active OpenAI/Groq/Mistral provider with an API key or set a dedicated Whisper-compatible API in Settings.',
  'Не настроен адрес API для распознавания речи.':
    'The speech recognition API URL is not configured.',
  'Запустить мастер настройки': 'Open setup wizard',
  'Пополнить баланс / тарифы': 'Top up / pricing',
  'Folder ID (каталог Yandex Cloud)': 'Folder ID (Yandex Cloud catalog)',
  'Folder ID из настроек каталога. Модель примет вид gpt://<folder_id>/yandexgpt-5.1.':
    'Folder ID from the catalog settings. The model becomes gpt://<folder_id>/yandexgpt-5.1.',
  'Примеры: AI Tunnel — https://api.aitunnel.ru/v1 (ключ sk-aitunnel-…, пополнение от 500 ₽, без VPN); Provod AI — https://api.provod.ai/v1 (ключ sk_…, оплата в рублях).':
    'Examples: AI Tunnel — https://api.aitunnel.ru/v1 (sk-aitunnel-… key, top up from 500 RUB, no VPN); Provod AI — https://api.provod.ai/v1 (sk_… key, billed in rubles).',
  'Подставить пример': 'Fill example',
  'Формулирую ответ…': 'Writing the answer…',
  'Вот что удалось получить:': 'Here is what I found:',
  'Модель не вернула ответ. Попробуйте повторить запрос или выбрать другую модель.':
    'The model returned no answer. Try again or pick another model.',
  'Модель не вернула итоговый ответ. Попробуйте повторить запрос или выбрать другую модель.':
    'The model did not produce a final answer. Try again or pick another model.',
  'Мысль': 'Thought',
  'Продолжаю ответ…': 'Continuing the answer…',
  'Подтверждение команд': 'Command confirmation',
  'Только опасные': 'Dangerous only',
  'Все команды': 'All commands',
  'YOLO — без подтверждений': 'YOLO — no confirmations',
  'Таймаут, секунд': 'Timeout, seconds',
  'Агент сможет запускать git, npm, python и другие команды на этом компьютере.':
    'The agent can run git, npm, python and other commands on this computer.',
  'YOLO отключает подтверждения: модель сможет выполнить любую команду без вопроса. Используйте только если понимаете риск.':
    'YOLO disables confirmations: the model can run any command without asking. Use only if you understand the risk.',
  'Выполнить команду?': 'Run this command?',
  'Запретить': 'Deny',
  'Разрешить': 'Allow',
  'Агент сможет выполнить эту команду на компьютере от вашего имени.':
    'The agent will run this command on your computer with your permissions.',
  'Управление компьютером': 'Computer control',
  'Ассистент видит интерфейс как дерево элементов Windows (UI Automation), а не как скриншот: нажимает кнопки, вводит текст и переключает окна. Работает с текстовыми моделями.':
    'The assistant sees the interface as a tree of Windows UI Automation elements instead of a screenshot: it clicks buttons, types text and switches windows. Works with text-only models.',
  'Подтверждение действий': 'Action confirmation',
  'Один раз на задачу': 'Once per task',
  'Каждое действие': 'Every action',
  'YOLO отключает подтверждения: ассистент сможет нажимать кнопки и вводить текст без вопроса. Используйте только если понимаете риск.':
    'YOLO disables confirmations: the assistant can click buttons and type text without asking. Use only if you understand the risk.',
  'Разрешить управление компьютером?': 'Allow computer control?',
  'Ассистент сможет нажимать кнопки, вводить текст и открывать окна на этом компьютере.':
    'The assistant will be able to click buttons, type text and open windows on this computer.',
  'Расход (оценка)': 'Usage (estimate)',
  'Чатов': 'Chats',
  'Сообщений': 'Messages',
  'Токены': 'Tokens',
  'Примерно $': 'Approx. $',
  'Считаю…': 'Calculating…',
  'Оценка по текущей модели. Точные токены зависят от провайдера.':
    'Estimated with the current model. Exact tokens depend on the provider.',
  'Лимиты OpenCode Go': 'OpenCode Go limits',
  'Проверить лимиты': 'Check limits',
  'Не удалось получить лимиты OpenCode Go': 'Could not load OpenCode Go limits',
  '5 часов': '5 hours',
  'Неделя': 'Week',
  'Месяц': 'Month',
  'Сейчас': 'Current',
  'Выберите, с какого устройства взять чаты и настройки. После выбора все устройства синхронизируются, а это окно исчезнет.':
    'Choose which device to take chats and settings from. After the choice all devices sync and this window closes.',
  'Это устройство': 'This device',
  'Нет данных': 'No data',
  'Объединить все чаты': 'Merge all chats',
  'Встреча': 'Meeting',
  'Запись встречи': 'Meeting recording',
  'Assistant запишет системный звук и микрофон, расшифрует речь и составит протокол. Аудио не сохраняется — только текст.':
    'Assistant records system audio and the microphone, transcribes speech and writes meeting notes. Audio is not saved — only text.',
  'Название встречи': 'Meeting title',
  'Собеседники должны быть предупреждены о записи. В некоторых программах системный звук может быть недоступен — тогда используется только микрофон.':
    'Participants must be informed about the recording. Some apps do not expose system audio — then only the microphone is used.',
  'Записываю системный звук и микрофон': 'Recording system audio and microphone',
  'Записываю микрофон': 'Recording the microphone',
  'Распознаю речь и готовлю протокол…': 'Transcribing speech and preparing notes…',
  'Это может занять до минуты.': 'This can take up to a minute.',
  'Запись обработана': 'Recording processed',
  'Протокол': 'Meeting notes',
  'Протокол не сформирован': 'No notes generated',
  'Транскрипт': 'Transcript',
  'Транскрипт пуст': 'Transcript is empty',
  'Начать запись': 'Start recording',
  'Остановить и расшифровать': 'Stop and transcribe',
  'Обработка…': 'Processing…',
  'Сохранить протокол': 'Save notes',
  'Протокол сохранён': 'Meeting notes saved',
  'Не удалось сохранить протокол': 'Could not save meeting notes',
  'Не удалось распознать запись': 'Could not transcribe the recording',
  'Нет доступа к микрофону и системному звуку':
    'No access to the microphone or system audio',
  'Не удалось получить звук для записи': 'Could not capture audio for recording',
  'Остановить запись и закрыть?': 'Stop recording and close?',
  'Синхронизация': 'Sync',
  'Синхронизация чатов и настроек': 'Chat and settings sync',
  'Выберите папку, которую синхронизирует Google Drive, OneDrive, Яндекс.Диск или другой облачный клиент. Приложение будет складывать туда чаты и настройки, а на другом устройстве — забирать их.':
    'Choose a folder synced by Google Drive, OneDrive, Yandex Disk or another cloud client. The app stores chats and settings there and picks them up on another device.',
  'Папка синхронизации': 'Sync folder',
  'Папка не выбрана': 'No folder selected',
  'Выбрать': 'Choose',
  'Пароль шифрования (необязательно)': 'Encryption password (optional)',
  'Один и тот же на всех устройствах': 'The same on all devices',
  'Если задан пароль, файл синхронизации шифруется. На всех устройствах должен быть одинаковый пароль. Без пароля файл хранится открытым текстом.':
    'If a password is set, the sync file is encrypted. The same password must be used on all devices. Without a password the file is stored as plain text.',
  'Синхронизировать сейчас': 'Sync now',
  'Синхронизация завершена': 'Sync completed',
  'Последняя синхронизация: {time}': 'Last sync: {time}',
  'Синхронизируются чаты и настройки интерфейса, знаний и поведения. API-ключи, OAuth-токены, MCP-секреты и путь рабочей папки остаются на каждом устройстве отдельно.':
    'Chats and interface, knowledge and behavior settings are synced. API keys, OAuth tokens, MCP secrets and the working folder path stay on each device.',
  'Папка не обязательна: помощник сразу готов к чату. Документы будут сохраняться в «Документы\\Assistant», а папку можно изменить позже в настройках.':
    'A folder is optional: the assistant is ready to chat right away. Documents are saved to “Documents\\Assistant”, and you can change the folder later in settings.',
  'Один аккаунт для всех устройств. Можно синхронизировать через папку Google Drive/OneDrive или через собственный сервер Assistant Sync.':
    'One account for all devices. Sync through a Google Drive/OneDrive folder or through your own Assistant Sync server.',
  'Способ': 'Method',
  'Папка': 'Folder',
  'Облако': 'Cloud',
  'Адрес сервера': 'Server address',
  'Пароль': 'Password',
  'Пароль также шифрует чаты на устройстве. Сервер не видит их содержимое.':
    'The password also encrypts chats on the device. The server cannot see their content.',
  'Войти': 'Sign in',
  'Создать аккаунт': 'Create account',
  'Аккаунт создан': 'Account created',
  'Вход выполнен': 'Signed in',
  'MQTT': 'MQTT',
  'MQTT-брокер': 'MQTT broker',
  'Публичный брокер не хранит ваши данные: сообщения зашифрованы, а старые очищаются. Для стабильности можно указать свой MQTT-брокер.':
    'The public broker does not store your data: messages are encrypted and old ones are cleared. For stability you can use your own MQTT broker.',
  'Код аккаунта': 'Account code',
  'Вставьте код с другого устройства': 'Paste the code from another device',
  'Создать код': 'Create code',
  'Один код = один аккаунт. Введите его на всех устройствах. Код также является ключом шифрования — не публикуйте его.':
    'One code = one account. Enter it on every device. The code is also the encryption key — do not share it publicly.'
}

export function translate(locale: Locale, ru: string, vars?: Vars): string {
  if (ru === 'Помощник') return 'Assistant'
  let value = locale === 'en' ? (EN[ru] ?? ru) : ru
  if (vars) {
    for (const [key, replacement] of Object.entries(vars)) {
      value = value.split(`{${key}}`).join(String(replacement))
    }
  }
  return value
}

export function dateLocale(locale: Locale): string {
  return locale === 'en' ? 'en-US' : 'ru-RU'
}

/** Переводит типовые фразы инструментов для английского интерфейса. */
export function localizeToolSummary(locale: Locale, text: string): string {
  if (locale !== 'en' || !text) return text
  const rules: Array<[RegExp, (...matches: string[]) => string]> = [
    [
      /^Документ Word создан: «([^»]+)» \(([^)]+)\)\./,
      (_m, name, size) => `Word document created: “${name}” (${size}).`
    ],
    [
      /^Таблица Excel создана: «([^»]+)» \(([^)]+)\)\./,
      (_m, name, size) => `Excel spreadsheet created: “${name}” (${size}).`
    ],
    [
      /^Презентация создана: «([^»]+)» \(([^,]+), слайдов: (\d+)\)\./,
      (_m, name, size, slides) =>
        `Presentation created: “${name}” (${size}, ${slides} slides).`
    ],
    [
      /^PDF создан: «([^»]+)» \(([^)]+)\)\./,
      (_m, name, size) => `PDF created: “${name}” (${size}).`
    ],
    [
      /^Файл сохранён: «([^»]+)» \(([^)]+)\)\./,
      (_m, name, size) => `File saved: “${name}” (${size}).`
    ],
    [/^Папка создана: «([^»]+)»\./, (_m, name) => `Folder created: “${name}”.`],
    [/^Файл перемещён в «([^»]+)»\./, (_m, name) => `File moved to “${name}”.`],
    [/^Открыл «([^»]+)» на компьютере\./, (_m, name) => `Opened “${name}”.`],
    [/^Содержимое «([^»]+)»:/, (_m, name) => `Contents of “${name}”:`],
    [
      /^Пока пусто\. Здесь можно создавать файлы\./,
      () => 'Empty for now. You can create files here.'
    ],
    [/^Файл «([^»]+)» \(([^)]+)\):/, (_m, name, size) => `File “${name}” (${size}):`],
    [
      /^Результаты поиска \(([^)]+)\) по запросу «([^»]+)»:/,
      (_m, engine, query) => `Search results (${engine}) for “${query}”:`
    ],
    [/^Страница «([^»]+)» \(([^)]+)\):/, (_m, title, url) => `Page “${title}” (${url}):`],
    [/^Найдено (\d+) результатов/, (_m, count) => `Found ${count} results`],
    [
      /^Файл скачан: «([^»]+)» \(([^)]+)\)\./,
      (_m, name, size) => `File downloaded: “${name}” (${size}).`
    ],
    [
      /^Не удалось создать документ: (.+)$/,
      (_m, error) => `Could not create the document: ${error}`
    ],
    [
      /^Не удалось создать таблицу: (.+)$/,
      (_m, error) => `Could not create the spreadsheet: ${error}`
    ],
    [
      /^Не удалось создать презентацию: (.+)$/,
      (_m, error) => `Could not create the presentation: ${error}`
    ],
    [/^Не удалось создать PDF: (.+)$/, (_m, error) => `Could not create the PDF: ${error}`],
    [
      /^Не удалось открыть страницу: (.+)$/,
      (_m, error) => `Could not open the page: ${error}`
    ],
    [
      /^Не удалось скачать файл: (.+)$/,
      (_m, error) => `Could not download the file: ${error}`
    ],
    [/^Ошибка инструмента: (.+)$/, (_m, error) => `Tool error: ${error}`]
  ]

  for (const [pattern, replacement] of rules) {
    const match = pattern.exec(text)
    if (match) return replacement(...match)
  }
  return text
}

export function formatBytesLocalized(bytes: number, locale: Locale): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return locale === 'en' ? '0 B' : '0 Б'
  if (bytes < 1024) return `${bytes} ${locale === 'en' ? 'B' : 'Б'}`
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} ${locale === 'en' ? 'KB' : 'КБ'}`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} ${locale === 'en' ? 'MB' : 'МБ'}`
}
