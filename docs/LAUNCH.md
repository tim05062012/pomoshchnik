# Launch kit

Материалы для продвижения Assistant. Репозиторий: https://github.com/tim05062012/pomoshchnik

> Реальные каналы без аккаунтов не публикуются автоматически. Ниже — готовые тексты, которые можно вставить как есть. Лучший порядок: сначала витрина (README, скриншоты, релиз), потом Habr/VC, затем Reddit/HN, затем Product Hunt.

## Короткое описание (для GitHub About)

> Open-source AI assistant for Windows & Android: BYOK/OAuth, MCP plugins, web search, Word/Excel/PowerPoint/PDF, local RAG, terminal, E2E sync. No mandatory folder, no telemetry.

## Product Hunt

**Tagline:** Your own AI assistant that actually creates files.

**Description:**

Assistant is a free, open-source AI desktop and Android app that turns one message into a finished result: a PDF report, an Excel budget, a PowerPoint deck or a Word document. Connect 25+ providers with your own key or account — including ChatGPT, Claude, Gemini, DeepSeek, OpenRouter, GitHub Copilot, Ollama and LM Studio.

What makes it different:
- Works instantly — no project folder, no Docker, no server required.
- Built-in tools: web research with sources, local file knowledge base, terminal with safe confirmations, 9 one-click plugins and any MCP server.
- End-to-end encrypted sync across PCs and phones via MQTT or a synced folder.
- Your keys are encrypted with Windows DPAPI. No telemetry.

Windows installer, portable build and signed Android APK are available on GitHub Releases.

## Habr (черновик статьи)

**Заголовок:** Как я сделал открытого ИИ-помощника для Windows и Android, который сам создаёт документы, ищет в интернете и запускает команды

**Вступление:**
Большинство ИИ-чатов умеют только отвечать текстом. Мне хотелось помощника, которому пишешь «сделай презентацию про здоровое питание» или «собери таблицу расходов» — и получаешь готовый файл. Так появился Assistant: открытое приложение для Windows и Android на Electron + React + TypeScript.

**Что внутри:**
- 25+ провайдеров: OAuth-вход (ChatGPT, Claude, Qwen, OpenRouter, GitHub Copilot, OpenCode Go), API-ключи, локальные Ollama и LM Studio. У каждого провайдера свой профиль.
- Инструменты агента: Word/Excel/PowerPoint/PDF, поиск в интернете со ссылками и глубокий поиск, локальная база знаний (RAG), файловый менеджер, терминал с подтверждением опасных команд, MCP.
- 9 встроенных плагинов: погода, курсы валют, Википедия, праздники, калькулятор, дата и время, криптовалюты, конвертер единиц, текст/Base64/UUID/пароли.
- Терминал: PowerShell, таймаут, журнал команд, три режима подтверждений — только опасные (по умолчанию), все команды или YOLO.
- Синхронизация без своего сервера: MQTT с E2E-шифрованием, папка Google Drive/OneDrive или собственный sync-server.
- Android-приложение: почти полный паритет с ПК, включая автономную работу, вложения, голос, встречи, базу знаний и автообновление.
- Безопасность: ключи шифруются DPAPI, телеметрии нет, файловые инструменты ограничены рабочей папкой.

**Честные ограничения:**
- Установщик Windows пока без code-signing сертификата — SmartScreen предупреждает.
- Сканы PDF требуют vision-модель.
- В магазинах приложений пока не опубликовано.

**Ссылки:**
GitHub: https://github.com/tim05062012/pomoshchnik
Релизы: https://github.com/tim05062012/pomoshchnik/releases/latest

**Призыв:** Попробуйте сборку, напишите в Issues, какие инструменты и плагины нужны в первую очередь, и поставьте звезду, если проект полезен.

## Reddit (r/LocalLLaMA, r/selfhosted, r/opensource)

**Title:** I built an open-source desktop + Android AI assistant that creates Word/Excel/PPT/PDF files, uses MCP and syncs E2E

**Body:**

Hey! I've been working on Assistant — an open-source (MIT) Electron + React app for Windows and Android.

Unlike chat-only clients, it runs a full tool loop:
- generates and edits DOCX, XLSX, PPTX and PDF from chat;
- web search with sources and deep research mode;
- local RAG over a folder or the whole computer;
- terminal tool (PowerShell/bash) with dangerous-command confirmation, "confirm all" and YOLO modes;
- 9 built-in plugins + any MCP server (stdio/HTTP/SSE);
- 25+ providers: ChatGPT/Claude/Qwen/OpenRouter/Copilot OAuth, API keys, Ollama and LM Studio;
- E2E sync via MQTT (no own server), a synced folder, or self-hosted sync-server;
- Android app with near-parity, standalone or as a client to your PC;
- no telemetry, API keys encrypted with Windows DPAPI.

Downloads (installer, portable, signed APK): https://github.com/tim05062012/pomoshchnik/releases/latest

The Windows installer isn't code-signed yet, so SmartScreen will warn. Feedback and feature requests are very welcome — especially on which plugins/MCP tools you'd use daily.

## Show HN

**Title:** Show HN: Open-source AI assistant that creates documents and runs MCP tools

**Body:**

I built Assistant, a desktop (Windows) and Android AI client with a tool loop rather than just chat. It creates/edits Word, Excel, PowerPoint and PDF files, searches the web with citations, indexes local files for RAG, runs shell commands with confirmation modes, and supports MCP servers plus 9 bundled plugins. It works with 25+ providers (OAuth or API key), including local Ollama/LM Studio. Keys are DPAPI-encrypted; no telemetry. Sync across devices uses E2E-encrypted MQTT or a synced folder, no backend required.

Written in TypeScript with Electron, React and Capacitor. Installer/portable/APK on GitHub Releases; the Windows build is unsigned for now.

## Telegram / VK (короткий пост)

Открытый ИИ-помощник для Windows и Android: создаёт Word, Excel, PowerPoint и PDF из одного сообщения, ищет в интернете со ссылками, читает ваши файлы, запускает команды в терминале с подтверждением опасных и подключает MCP. 25+ провайдеров, свои ключи, без телеметрии, синхронизация с E2E между ПК и телефоном. Установщик, portable и APK: https://github.com/tim05062012/pomoshchnik/releases/latest

## X / Twitter (тред)

1/ Сделал открытого ИИ-помощника для Windows и Android. Он не просто отвечает — он делает: Word, Excel, PowerPoint, PDF, поиск со ссылками, RAG по вашим файлам, терминал с подтверждением опасных команд, MCP и 9 плагинов. GitHub: [ссылка]
2/ 25+ провайдеров: ChatGPT, Claude, Qwen, OpenRouter, GitHub Copilot, DeepSeek, Gemini, Ollama, LM Studio… Ключи шифруются DPAPI, телеметрии нет.
3/ Синхронизация ПК и телефона с E2E-шифрованием: MQTT без своего сервера, папка или self-hosted sync-server.
4/ Установщик, portable и подписанный APK: [ссылка на релиз]. MIT. Буду рад фидбеку и звёздам.

## Чек-лист после публикации

- Ответить на первые комментарии в течение часа — алгоритмы любят активность.
- Добавить ссылку на пост в README (раздел «In the wild») и в описание репозитория.
- Собрать запросы из Issues в план 1.2 и выпустить релиз с самой частой просьбой.
- Через неделю подвести итоги: просмотры, клоны, скачивания, звёзды.
