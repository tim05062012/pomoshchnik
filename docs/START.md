# Как запустить всё с нуля

## Для пользователя Windows

1. Скачайте `Assistant-Setup-<версия>.exe` со страницы [Releases](https://github.com/tim05062012/pomoshchnik/releases/latest) и установите (или запустите `Assistant-Portable-<версия>.exe` без установки).
2. Если SmartScreen предупреждает о неизвестном издателе: **Подробнее → Выполнить всё равно** (установщик пока без code-signing сертификата).
3. При первом запуске откроется **мастер настройки**:
   - выберите «Для не шарящих в ПК» или «Профи»;
   - в простом режиме ответьте, где вы живёте;
   - выберите провайдера: для России — OpenCode Go / GitHub Copilot по подписке, YandexGPT, GigaChat (Cloud.ru), AI Tunnel, provod.ai; для остальных — ChatGPT по подписке + VPN или PAYG;
   - вставьте ключ или войдите в аккаунт, проверьте подключение и нажмите «Начать».
4. Открыть мастер повторно: **Настройки → Запустить мастер настройки** (кнопка в левом меню настроек).
5. Дополнительно: «Настройки → Интернет» (ключи Tavily/Brave для более стабильного поиска), там же **Голосовой ввод** (модель, отдельный STT API и ключ), «Настройки → Плагины», «Настройки → MCP», «Настройки → Синхронизация».
6. Сжатие контекста: «Настройки → Поведение → Сжатие контекста» — обрезать старые сообщения или суммаризировать их.

## Полный сброс приложения

Закройте Assistant и удалите (или переименуйте) папку данных:

```
%APPDATA%\pomoshchnik
```

После запуска приложение создаст её заново и снова покажет мастер настройки. Рабочая папка с документами (`Документы\Помощник` по умолчанию) не удаляется.Для удаления программы используйте «Параметры Windows → Приложения → Assistant → Удалить».

## Android

1. Скачайте `Assistant-Android-<версия>.apk` из Releases и разрешите установку из неизвестных источников.
2. При первом запуске выберите провайдера и введите ключ либо подключитесь к ПК по Wi-Fi через «Настройки → Телефон».
3. Для полного сброса: «Настройки Android → Приложения → Assistant → Очистить данные» или удалите и установите APK заново.

## Для разработчика (из исходников)

Требования: Windows, Node.js 22+ (проверено на Node 26), Git.

```powershell
git clone https://github.com/tim05062012/pomoshchnik.git
cd pomoshchnik
npm install
node node_modules\electron\install.js   # если Electron не скачался сам
npm run dev
```

Полезные команды:

```powershell
npm run typecheck
npm run test:tools
npm run test:web
npm run test:dsml
npm run test:presentation
npm run build       # сборка в out/
npm run dist        # установщик + portable в release/
```

Android-часть находится в `mobile/` (Capacitor + React + Android Gradle), инструкция — в [`mobile/README.md`](../mobile/README.md).

Релиз: bump версии, коммит, `git tag vX.Y.Z`, `git push --tags` — GitHub Actions соберёт установщик, portable, checksums, `latest.yml` и APK и опубликует в Releases.

## Переменные окружения

- `POMOSHCHNIK_USER_DATA` — отдельная папка данных (тесты, портативный режим).
- `POMOSHCHNIK_DEBUG_PORT` — порт отладки Chromium для автотестов.
- `POMOSHCHNIK_DISABLE_UPDATES=1` — отключить проверку обновлений.
