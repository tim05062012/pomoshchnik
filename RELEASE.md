# Windows release

Версия: **1.6.4**

## Что публикуется

- `Assistant-Setup-1.6.4.exe` — установщик (NSIS, per-user).
- `Assistant-Portable-1.6.4.exe` — portable-версия без установки.
- `Assistant-Setup-1.6.4.exe.blockmap` — дифференциальное обновление.
- `SHA256SUMS.txt` — контрольные суммы.
- `latest.yml` — автообновление.

## Перед тегом

1. `npm ci`
2. `npm run typecheck`
3. `node scripts/smoke-packaged.mjs`
4. `node scripts/smoke-mqtt-choice.mjs`
5. `node scripts/smoke-mqtt-delete.mjs`
6. `node scripts/smoke-mqtt-attachments.mjs`
7. `node scripts/smoke-oauth-packaged.mjs`
8. `node scripts/smoke-terminal.mjs`
9. `node scripts/smoke-final-answer.mjs`
10. `node scripts/smoke-computer.mjs`
11. `npm run dist` и проверить `release/Assistant-Setup-<version>.exe`,
    `release/Assistant-Portable-<version>.exe`, `release/latest.yml`.
12. Проверить обновление с предыдущей версии (установить старую, запустить, дождаться баннера).

## Выпуск

```powershell
git tag v1.6.4
git push origin main --tags
```

GitHub Actions соберёт установщик, portable-версию, checksums, APK
и приложит всё к релизу.

## Подпись

Установщик подписывается автоматически, если заданы секреты:

- `CSC_LINK` — base64 PFX или путь к сертификату;
- `CSC_KEY_PASSWORD` — пароль.

Без сертификата Windows покажет SmartScreen. В описании релиза нужно
оставить инструкцию «Подробнее → Выполнить всё равно».

## После релиза

- Проверить `latest.yml` и автообновление на чистой машине.
- Проверить, что portable-версия запускается и хранит данные в
  `%APPDATA%\pomoshchnik`.
- Обновить README, STATUS и страницу релиза.
- Для магазинов: RuStore/Google Play требуют аккаунт разработчика,
  privacy policy и прохождение модерации. APK уже подписан.
