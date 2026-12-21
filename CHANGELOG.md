# Changelog

All notable changes to Assistant are documented here.

## [1.6.4] — 2026-12-22

- **Thinking is visible on Windows**: live reasoning (`reasoning_content` / `reasoning`) appears in a collapsible “Мысль” block with a running timer; the status line shows elapsed time instead of a frozen “Думаю…”. Reasoning is saved with the assistant message and can be expanded later.
- **No more abruptly ended answers on complex tasks**:
  - Desktop agent step limit raised from 12 to 20 and Android from 8 to 12.
  - If the model finishes with tools but no final answer (or hits the step limit), Assistant makes one extra no-tools request for a complete final answer and appends the last tool result if the model stays silent.
  - If an answer is cut off by the output length limit (`finish_reason=length`), Assistant asks the model to continue from where it stopped.
- Mobile agent loop has the same final-answer recovery and extended step budget.
- Added Russian/English translations for the new thinking and continuation statuses.

## [1.6.3] — 2026-12-17

- **Desktop browser agent**: new `browser_open`, `browser_snapshot` and `browser_action` tools automate a real Chrome/Edge window with a persistent profile (logins and cookies are kept).
- `browser_snapshot` returns a compact structured page tree — title/URL, headings, text, links, buttons, inputs, selects and values with refs — so text-only models can read and fill websites without screenshots.
- `browser_action` supports click, fill, press, select, check/uncheck, scroll, wait, back and reload by element ref.
- Browser control uses the same confirmation flow as PC control (once per task / every action / YOLO) and opens HTTPS/HTTP URLs only.
- `playwright-core` is now a production dependency and unpacked from asar; the browser is closed cleanly when Assistant quits.

## [1.6.2] — 2026-12-15

- **Notification access on Android**: new NotificationListenerService + `phone_notifications` agent tool summarize active notifications/messages; Settings shows status and opens Android notification-access settings.
- **System actions & gestures**: `phone_system` for alarms, calendar events, dialer, SMS compose, camera and system settings; `phone_action` now supports `swipe_up/down/left/right` gestures.
- **Local voice input on Android**: Android SpeechRecognizer plugin with offline preference, partial results and live dictation; Settings → Speech to text lets you switch between Local (Android) and Cloud API.
- **Files manager on Android**: new Files tab with Downloads listing, open and delete, plus `list_downloads` / `open_download` / `delete_download` agent tools. File deletion asks for confirmation.
- **Reminders**: native AlarmManager + notification receiver and `create_reminder` / `list_reminders` / `cancel_reminder` tools. Scheduling asks for confirmation.
- **Long-term memory**: `remember` / `list_memory` / `forget_memory` tools store durable user preferences and inject them into the system prompt on future chats.
- Updated system prompt, trace categories and settings UI for all new tools.

## [1.6.1] — 2026-12-15

- **Android UI redesigned** to a standard Material-style shell: a single top app bar with chat title/model chip and an overflow menu, bottom navigation (Чат · Чаты · Настройки), cards in Settings, a cleaner chat list, an empty state with tonal actions, and a system-following dark theme.
- **Live agent activity log**, modeled after the desktop trace: a collapsible “Использовано N: …” header, each thought with a live timer and reasoning text, tool rows with category, argument preview, status and expandable result, plus a current-activity spinner.
- Reasoning is captured from OpenAI-compatible `reasoning_content` / `reasoning` / `thinking` fields, `<think>…</think>` content tags, and Anthropic thinking blocks. The trace is saved with the chat message.
- Companion mode also shows PC reasoning and tool events in the same trace.
- Android accessibility snapshots now skip empty layout nodes, reducing tree size, tokens and latency during phone control.
- The activity trace shows exactly what the agent is doing while it controls the phone, so long steps no longer look frozen.

## [1.6.0] — 2026-12-15

**Mobile 1.0 feature milestone** (technical version 1.6.0 so auto-update from 1.5.0 keeps working).

- **Full agent on Android**: the phone now runs the same tool loop as the desktop app instead of a plain chat. Tools: documents, spreadsheets, PowerPoint presentations, PDF, web search, local knowledge base, current date/time, URLs and phone control.
- **Phone control without screenshots**: a native Android AccessibilityService exposes the current screen as a structured tree of texts, view ids, clickable/editable/scrollable flags. `phone_open_app`, `phone_snapshot` and `phone_action` let the agent open Telegram and read the visible chat list, click, type, scroll, go back/home, open notifications and more. No screenshots are taken.
- **Telegram-style app questions**: after enabling Accessibility, ask “what chats are in Telegram?” — the agent opens Telegram, reads the visible chat list and answers from real on-screen text. It is instructed never to invent chats or messages.
- **Presentations on the phone**: `create_presentation` and the document modal generate real `.pptx` decks with a cover, themes, bullets and slide numbers via PptxGenJS.
- **Files**: Word, Excel, PowerPoint and PDF are saved to Downloads or opened in the Android share sheet.
- **Phone-control permission UI**: Settings shows Accessibility status, a check button and a shortcut to Android Accessibility settings.
- Per-task phone-control confirmation: the agent asks once before reading the screen or acting in another app.
- Sync is unchanged: MQTT / cloud / folder, E2E, chats and settings merge as before.

## [1.5.0] — 2026-12-15

- **PC control without screenshots**: new `computer_snapshot` and `computer_action` tools use the Windows UI Automation tree — buttons, fields, menus and windows are addressed by element id. This works with text-only models and uses far fewer tokens than screenshot + coordinate clicking.
- Snapshot shows control types, names, values and supported patterns; actions include click, double-click, set value, type, focus, select, toggle, expand/collapse, scroll, read, key shortcuts, activate/close window and launch.
- The UI Automation helper runs as a persistent process, so subsequent actions are fast and element references stay valid between calls.
- New **Settings → Behavior → Computer control** section: enable/disable, and confirmation mode — once per task (default), every action, or YOLO without confirmations. Confirmation explains exactly what will be clicked, typed or launched.
- Cyrillic Windows user paths are supported; the helper runs in a UTF-8 JSON protocol.

## [1.4.0] — 2026-12-15

- **Speech recognition is now local by default**: voice input and meeting recordings are transcribed on the computer with bundled whisper.cpp (`whisper-cli.exe`) and a local Whisper model — audio never leaves the device, only LLM requests go to the network.
- **Local model manager** in Settings → Internet → Voice input: choose tiny (~32 MB), base (~60 MB) or small (~190 MB), see the installation status and download the model once with a progress bar.
- Recorded audio is converted to 16 kHz mono WAV on the device before transcription; cloud STT (`whisper-1` / Groq / Mistral / custom endpoint) remains available as an opt-in mode in the same settings section.
- Meeting recordings use the same local engine with a duration-aware timeout.

## [1.3.4] — 2026-12-15

- Fixed speech recognition on provod.ai: the default transcription model is now the valid audio model `yandex/speechkit-stt-general` instead of the chat model `whisper-1`, which caused HTTP 400 “The audio model does not support the requested parameters”.

## [1.3.3] — 2026-12-15

- **Presentation slide size fix**: decks switched to the wide 13.333×7.5 layout that matches the design coordinates; content no longer renders larger than the slide.
- **Speech recognition fixed**: dedicated Whisper-compatible STT endpoint and key in Settings; falls back to an active or saved OpenAI/Groq/Mistral/AI Tunnel/provod profile with an API key, and uses the correct `/audio/transcriptions` URL and file type.
- **Context compression setting**: Settings → Behavior lets you choose between the current “trim old messages” behavior and model-based summarization of older history before it is dropped.
- **Voice settings** are stored encrypted and kept local during sync.

## [1.3.2] — 2026-12-15

- **Presentations layout fixes**: accurate text measurement for Russian/English, vertically centered rows, cards and stats, no overflowing titles/descriptions, capped card heights and improved single-row grids.
- **Automatic topic photos**: long `imageQuery` phrases now retry with shorter queries and thumbnails, so images are found more reliably.
- **Setup wizard button**: Settings → sidebar has a new “Open setup wizard” action to re-run onboarding at any time.
- **GitHub infrastructure**: CI workflow on push/PR, Dependabot, CodeQL, CHANGELOG, Code of Conduct, GitHub Pages landing page, social preview asset, branch protection.
- Spreadsheet schema also accepts flat string rows (`cell | cell`) for gateways that drop nested arrays.

## [1.3.1] — 2026-12-14

- Fixed empty presentations and repeated `create_presentation` calls with DeepSeek-based gateways (provod.ai / Relace): flat string arguments for slides, stats, tables and charts.
- `create_spreadsheet` rows can be passed as a flat string.
- Empty presentation without content is rejected with a clear message.

## [1.3.0] — 2026-12-14

- **OpenCode Go OAuth fixed**: automatic workspace selection (`x-opencode-org-id`); existing tokens are repaired without re-login. Usage limits work in both sign-in modes.
- **DSML tool-call parser**: DeepSeek tool calls leaked as text (`<｜DSML｜calls>`) are extracted, executed and hidden from the chat.
- **Search improvements**: DuckDuckGo throttling/cooldown, Bing ru-RU market with redirect decoding, Bing RSS, Bing News RSS, Seznam and Wikipedia fallbacks, relevance filtering, 10-minute cache.
- **Redesigned presentations**: 8 themes with auto-selection, designed title/section/quote slides, cards, stats, image layouts, tables, charts, Openverse photos with attribution, speaker notes.

## [1.2.0] — 2026-12-14

- **Setup wizard**: Simple vs Pro mode, region question, curated options for Russia and other countries, top-up and key instructions, recommended settings.
- **New providers**: AI Tunnel, provod.ai, YandexGPT (AI Studio, Folder ID), GigaChat via Cloud.ru.
- **OpenCode Go OAuth** device-code sign-in and usage limits.
- Custom OpenAI-compatible preset with AI Tunnel / Provod AI quick-fill buttons.

## [1.1.3] — 2026-12-14

- Clean HTML/XML noise from search results and pages: tags, entities, RSS/Atom/sitemap to readable text.
- System prompt rule not to output raw HTML/XML or tool-call markup.

## [1.1.2] — 2026-12-14

- Insult guard is now model-driven: `block_chat` tool + warn-first, block-on-repeat skill. No local keyword algorithm.

## [1.1.1] — 2026-12-14

- Human-readable localized reasons in dangerous command confirmation.
- Repository showcase: English/Russian README, screenshots, CONTRIBUTING, SECURITY, issue templates, Discussions, launch kit.

## [1.1.0] — 2026-12-14

- Terminal tool `run_command`: PowerShell/bash, dangerous-command confirmation by default, “all commands” and YOLO modes, timeout, output cap, command log.
- Reliable final answers: fallback request without tools if the model stops after a tool call with empty text.
- Last step forces the model to answer instead of calling tools again.

## [1.0.0] — 2026-12-14

- Five new built-in plugins: Calculator, Date and time, Crypto prices, Unit converter, Text utilities.
- Portable Windows build, `SHA256SUMS.txt`, release notes and release process docs.

## [0.1.0 – 0.8.0] — 2026-12-02 … 2026-12-14

Early development: chat and history, provider presets and OAuth/API keys, documents (Word/Excel/PowerPoint/PDF), web search and page reading, local RAG, meetings, voice, MCP, built-in plugins, terminal, sync (folder/cloud/MQTT with E2E encryption), Android app with offline mode and auto-update, signed APK releases.
