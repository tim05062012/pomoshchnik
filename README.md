# Assistant

**An open-source AI assistant for Windows and Android that doesn't just chat — it gets things done.** It creates Word, Excel, PowerPoint and PDF files, searches the web with sources, reads your documents, runs CLI commands and connects tools through MCP. Bring your own API key (BYOK) or sign in with an account. No mandatory project folder, no telemetry.

[Русский](README.ru.md) · [Download](../../releases/latest) · [Website](https://tim05062012.github.io/pomoshchnik/) · [Android](mobile/README.md) · [Changelog](CHANGELOG.md) · [Start from scratch](docs/START.md) · [Release process](RELEASE.md)

[![CI](https://github.com/tim05062012/pomoshchnik/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tim05062012/pomoshchnik/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/tim05062012/pomoshchnik?color=b4532d&label=release)](https://github.com/tim05062012/pomoshchnik/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/tim05062012/pomoshchnik/total?color=b4532d)](https://github.com/tim05062012/pomoshchnik/releases)
[![License](https://img.shields.io/github/license/tim05062012/pomoshchnik?color=b4532d)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Android-b4532d)](#android)
[![Built with](https://img.shields.io/badge/Electron%20%2B%20React%20%2B%20TypeScript-b4532d)](#tech-stack)
[![Stars](https://img.shields.io/github/stars/tim05062012/pomoshchnik?style=social)](https://github.com/tim05062012/pomoshchnik/stargazers)

![Assistant chat creating a PDF from a single message](docs/screenshots/chat.png)

## Download

Grab the latest build from **[Releases](../../releases/latest)**:

| File | What it is |
| --- | --- |
| `Assistant-Setup-<version>.exe` | Windows installer (NSIS, per-user) |
| `Assistant-Portable-<version>.exe` | Windows portable build, no install needed |
| `Assistant-Android-<version>.apk` | Signed Android APK |
| `SHA256SUMS.txt` | Checksums for the desktop builds |

The Windows installer is currently unsigned, so SmartScreen may warn about an unknown publisher — click **More info → Run anyway**. Auto-updates are delivered through GitHub Releases.

## Screenshots

| Built-in plugins | Quick model switcher |
| --- | --- |
| ![Plugins](docs/screenshots/plugins.png) | ![Models](docs/screenshots/models.png) |

| Dangerous command confirmation | Clean first launch |
| --- | --- |
| ![Terminal confirmation](docs/screenshots/terminal.png) | ![Welcome screen](docs/screenshots/welcome.png) |

| Setup wizard | Options for Russia |
| --- | --- |
| ![Setup wizard](docs/screenshots/onboarding-mode.png) | ![Options for Russia](docs/screenshots/onboarding-choose.png) |

## Why Assistant?

- **It actually does things.** Files, spreadsheets, slide decks, PDFs, web research, terminal commands, MCP tools — all from one chat.
- **Your keys, your data.** API keys are encrypted with Windows DPAPI, history stays on your machine, there is no telemetry, and nothing is sent anywhere except the provider you choose.
- **Works with almost anything.** 25+ providers: subscription OAuth (ChatGPT, Claude, Qwen, OpenRouter, GitHub Copilot, OpenCode Go with device sign-in), API keys (OpenAI, Anthropic, Gemini, DeepSeek, Groq, Mistral, xAI, Together, Fireworks, Cerebras, Perplexity, Cohere, Kimi, GLM, MiniMax and more), ruble-friendly gateways (AI Tunnel, provod.ai, OpenRouter), Russian models (YandexGPT, GigaChat via Cloud.ru), plus local Ollama and LM Studio.
- **No setup ceremony.** No mandatory workspace, no Docker, no server. Install, pick a provider, start chatting.
- **Desktop + phone.** One account syncs chats, folders, tags and attachments across Windows PCs and Android phones — with end-to-end encryption.
- **Bilingual UI.** English by default, Russian in one click.

## Features

### Setup wizard

- **Simple mode** asks two questions: simple vs pro, then where you live. For users outside Russia it offers a ChatGPT subscription (only if you already have Plus/Pro and a VPN) or PAYG options. For Russia it offers OpenCode Go and GitHub Copilot subscriptions, Russian models (YandexGPT in Yandex AI Studio, GigaChat via Cloud.ru), ruble intermediaries (AI Tunnel, provod.ai, OpenRouter) and direct providers.
- Every option includes step-by-step instructions on where to get a key and how to top up, plus recommended settings (temperature 0.4, automatic context window, tool-capable models).
- **Pro mode** exposes every provider, custom base URLs, temperature and context window overrides. The custom OpenAI-compatible preset has one-click AI Tunnel and Provod AI examples.
- **OpenCode Go** supports OAuth device sign-in (no manual key copying) next to personal API keys, with usage meters for 5-hour, weekly and monthly windows.

### Chat & models

- Streaming responses, conversation history, full-text search, pin / rename / archive, folders and tags.
- Stop generation, regenerate, edit the last message, export a chat to Word or PDF.
- Quick model switcher from the header: search across every provider you've configured.
- Automatic context-window detection with visible token usage and accurate history trimming.
- **Context compression** — choose in Settings → Behavior: trim old messages as before, or summarize older history with the model before it is dropped; summaries are cached and inserted instead of the omitted messages.
- Per-provider profiles: key, tokens and model are remembered separately.

### Documents & files

- **Word (.docx)** from Markdown: headings, lists, tables, code, links.
- **Excel (.xlsx)**: multiple sheets, headers, column widths, filters, formulas.
- **PowerPoint (.pptx)**: 8 built-in themes with automatic theme selection, designed title and section slides, cards, big-number stats, full-bleed or side images (automatic topical photos from Openverse with attribution), quotes, tables, charts and speaker notes.
- **PDF** with Cyrillic support, rendered via Chromium.
- Edit existing Word and Excel files (with automatic backups in `.backups`).
- Read attachments: PDF, DOCX, XLSX, PPTX, CSV, HTML, TXT, MD and images. Scanned PDFs are rendered and passed to vision models.
- Paste screenshots from the clipboard, capture the screen, drag and drop files.
- Built-in file manager with previews for images, PDF and text.

### Agent tools

The assistant can call tools on its own and keeps working until it produces a final answer:

- Create and edit documents, spreadsheets, presentations and PDFs.
- **Web search** via DuckDuckGo (free, no key) or Tavily / Brave / SearXNG; automatic fallbacks (Bing with Russian market and decoded redirects, Bing RSS / News RSS, Seznam, Wikipedia), relevance filtering, caching and throttling when an engine rate-limits; open pages and extract the main article text; deep research mode with multiple queries and source comparison.
- Local knowledge base (RAG) over a folder or the whole computer, with automatic context injection and a `search_knowledge` tool.
- **Terminal** (`run_command`) — PowerShell on Windows, bash elsewhere. Dangerous-command confirmation by default; optional "confirm everything" and YOLO modes; timeout, output cap and command log.
- **PC control** (`computer_snapshot` / `computer_action`) — reads the Windows UI Automation tree instead of screenshots, then clicks, selects and types by element id. Works with text-only models; confirmation once per task by default (or every action / YOLO).
- **Browser automation** (`browser_open` / `browser_snapshot` / `browser_action`) — drives a real Chrome/Edge window with a persistent profile using a compact DOM tree with element refs. Read pages, fill fields, click buttons and navigate websites without vision models.
- Manage MCP servers and plugins just by asking.
- **Safety net:** if a model stops after a tool call without writing an answer, Assistant asks it once more for a final response and falls back to the tool output instead of showing an empty message.

### Built-in plugins

One-click MCP tools shipped with app updates:

| Plugin | Tools |
| --- | --- |
| Weather | Current weather and forecast (Open-Meteo, no key) |
| Exchange rates | Official rates from the Bank of Russia |
| Wikipedia | Article search and summaries |
| Holidays | Public holidays and days off by country |
| Calculator | Expressions, roots, trigonometry, random numbers |
| Date & time | Current time in any time zone and UTC |
| Crypto | BTC, ETH and other coins in USD/RUB via CoinGecko |
| Unit converter | Length, mass, volume, temperature |
| Text utilities | Text stats, Base64, UUID, password generator |

### MCP & extensibility

Connect any Model Context Protocol server over stdio, HTTP or SSE. Tools become available to the model automatically, and Windows `npx` / `.cmd` / `.bat` commands work without extra wrapping. See the [MCP section in README.ru.md](README.ru.md#mcp) for a JSON example.

### Voice & meetings

- Microphone input with local Whisper transcription by default (whisper.cpp on your PC, audio stays on-device; download the tiny/base/small model once in Settings → Internet → Voice input). Whisper-compatible cloud STT remains available as an optional mode, plus read-aloud with Windows voices.
- Meeting recorder: system audio + microphone, transcript, decisions and action items saved to `Meetings/*.md`. Audio is not stored.

### Sync across devices

Three options in **Settings → Sync**:

1. **MQTT (no own server)** — one account code for all devices, public broker `broker.hivemq.com`, AES-GCM end-to-end encryption. Devices discover each other and ask which device's chats to keep.
2. **Folder** — Google Drive, OneDrive, Yandex Disk or any synced folder, optionally encrypted with a password.
3. **Self-hosted cloud** — `sync-server/` (Node + SQLite), email + password, multiple devices, E2E encryption. Docker image included.

Chat folders, tags, archive state, deletions (tombstones) and attachments (images, extracted text) are synced. API keys and OAuth tokens are never synced.

### Android

The `mobile/` app mirrors the desktop feature set for phones: 25 providers with per-provider profiles, model switcher, Qwen device-code sign-in, attachments (images, PDF, DOCX, XLSX, PPTX, text), voice input and TTS, share target, document generation/export, on-device knowledge base, DuckDuckGo search, meeting recorder, PIN/biometric app lock, background sync with MQTT, folders/tags/archive and usage estimates.

Mobile 1.0 adds a **full agent loop** and **phone control**:

- Agent tools for Word, Excel, **PowerPoint**, PDF, web search, local knowledge, current time and URLs.
- **Android Accessibility-based phone control** (`phone_status`, `phone_open_app`, `phone_snapshot`, `phone_action`): reads the structured accessibility tree instead of screenshots, so text-only models can open Telegram and answer “what chats are in Telegram?”, click, type, scroll, go back/home and open notifications.
- Per-task confirmation before the agent reads another app or performs an action; Settings shows Accessibility status and opens Android settings.
- Sync is unchanged: MQTT/cloud/folder with E2E encryption.

It works standalone (direct to provider with your key) or connected to your PC over Wi-Fi, where models, tools, RAG and workspace files stay on the computer.

### Privacy & security

- No telemetry. Data goes only to your chosen provider and sites the model opens on request.
- Provider keys, search keys and OAuth tokens are encrypted with Windows DPAPI.
- File tools are restricted to the workspace and current conversation attachments.
- Web tools block localhost and private IP ranges.
- Insult guard (optional, on by default): there is no local keyword algorithm — the model itself follows a built-in "warn first, block on repeat" skill. On the first direct insult it warns the user; if the user keeps insulting, it calls the `block_chat` tool, which permanently blocks the chat. Criticism of answers is not an insult. Turning the guard off removes the tool and the skill and does not restore existing blocks.
- MCP secrets in `env` / `headers` are stored in `settings.json` in plain text — only connect servers you trust.
- Phone control (Android) sends a text accessibility tree of the current screen to the model only after you approve it once for that task; no screenshots are taken. You can disable it by turning off Accessibility for Assistant in Android settings.
- Legacy `.doc` / `.xls` are not supported; scans need a vision-capable model.

## Tech stack

```mermaid
flowchart LR
    R[React renderer] -->|window.api| P[Preload bridge]
    P --> M[Electron main process]
    M --> A[Agent runtime & tools]
    M --> S[Encrypted settings & history]
    M --> Y[Sync: MQTT / folder / cloud]
    M --> C[Local server for Android]
    A --> T[Documents · Web · RAG · Terminal · MCP]
    A --> L[Provider client: OAuth / API / local]
    Y --> S2[(Other devices)]
```

- **Desktop:** Electron + React + TypeScript, `electron-builder` for NSIS and portable builds, `electron-updater` for auto-updates.
- **Agent:** custom tool-calling loop with streaming, context budgeting and built-in MCP client/server.
- **Documents:** `docx`, `exceljs`, `pptxgenjs`, PDF via Chromium printing.
- **Sync:** MQTT with AES-256-GCM, folder sync, and a small Node/SQLite sync server.
- **Android:** Capacitor + React, signed release APK built in CI.

## Quick start (development)

Requirements: Node.js 22+ (tested on Node 26), Windows for desktop builds.

```bash
npm install
npm run dev
```

If Electron did not download automatically:

```bash
node node_modules/electron/install.js
```

Build the installer and portable build:

```bash
npm run dist
```

Artifacts land in `release/`.

## First launch

1. Choose **Simple setup** (not a tech person) or **Pro setup**.
2. Simple mode asks where you live and shows curated options with payment and key instructions. Pro mode opens the full provider list and advanced settings.
3. Sign in or paste an API key. Use the "Where to get a key?" and "Top up / pricing" links for provider instructions.
4. Choose a model (the "List" button fetches available models) and click **Check connection**, then **Start**.
5. Re-run the wizard later via **Settings → Open setup wizard**. Reset all app data with the guide in [docs/START.md](docs/START.md).

## Development commands

```bash
npm run dev          # hot-reload development
npm run build        # build to out/
npm run typecheck    # TypeScript check
npm run test:tools   # DOCX/XLSX/PPTX/PDF creation and editing
npm run test:mcp     # test MCP server connection
npm run test:plugins # built-in plugins
npm run test:web     # HTML/XML cleanup for search results and pages
npm run test:dsml    # DSML tool-call parsing for DeepSeek gateways
npm run test:presentation # flat string args for presentations
node scripts/smoke-packaged.mjs      # end-to-end packaged app smoke
node scripts/smoke-terminal.mjs      # terminal YOLO + dangerous command confirmation
node scripts/smoke-final-answer.mjs  # empty-after-tool fallback
node scripts/smoke-onboarding.mjs    # setup wizard flows and screenshots
node scripts/smoke-oauth-packaged.mjs
node scripts/capture-screenshots.mjs # regenerate README screenshots
```

Environment variables: `POMOSHCHNIK_USER_DATA` (separate data directory for tests/portable mode), `POMOSHCHNIK_DEBUG_PORT` (Chromium remote debugging port).

## Project structure

```
src/main/          Electron main: settings, history, agent, tools, MCP, sync
src/preload/       Safe window.api bridge
src/renderer/      React UI
src/shared/        Shared types, provider presets, model catalog, i18n
sync-server/       Self-hosted sync server (Node + SQLite, Docker)
mobile/            Android client (Capacitor)
scripts/           Smoke tests, mocks, screenshot capture
docs/              Screenshots and launch materials
```

## Release process

Pushing a tag like `v1.1.0` triggers GitHub Actions to build the Windows installer, portable build, blockmap, checksums, `latest.yml` and the signed Android APK, then attach everything to the GitHub Release. Full checklist: [RELEASE.md](RELEASE.md).

To sign Windows builds, add `CSC_LINK` and `CSC_KEY_PASSWORD` to repository secrets; `electron-builder` picks them up automatically.

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). If you like the project, a ⭐ helps others find it.

## License

MIT. Not affiliated with OpenAI, Anthropic, Google or any other provider.
