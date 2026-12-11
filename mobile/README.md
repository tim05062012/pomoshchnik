# Assistant для Android

Мобильная версия Assistant. Отдельного переключателя «автономно / через ПК» больше нет: чат один, а синхронизация идёт по коду аккаунта.

- Если ПК подключён — доступны инструменты, документы, RAG и файлы рабочей папки.
- Если ПК выключен — приложение само переключается на прямой API, чат продолжает работать.
- Ответы идут потоком.

## Модели

Нажмите на название модели в шапке (или «Сменить модель» на пустом экране):

- поиск по моделям всех провайдеров;
- 25 провайдеров в каталоге — как в Windows (включая OpenCode Go по подписке);
- недавние модели;
- размер контекста у каждой модели;
- своя модель вручную.

Выбор сохраняется сразу. Если у провайдера есть ключ, приложение дополнительно подгружает его живой список моделей.

## Вложения и поведение

- Скрепка в поле ввода: изображения (сжимаются до 1280 px и уходят в модель как vision-вложения) и текстовые файлы/код.
- В настройках: системный промпт, температура, защита от оскорблений.
- Если защита включена и пользователь оскорбляет помощника, чат блокируется сразу и навсегда. Восстановить его нельзя. Защиту можно выключить заранее, но делать это не рекомендуется.

## Вход в Qwen

Выберите провайдера «Qwen (sign-in)» в настройках и нажмите «Войти через Qwen». Приложение покажет код, откроет chat.qwen.ai и само дождётся подтверждения. API-ключ не нужен, токен обновляется автоматически.

## Синхронизация

В «Настройки → Синхронизация»:

- **MQTT** — код аккаунта и публичный брокер. Один код на всех устройствах, данные шифруются AES-GCM, брокер не видит содержимое.
- **Облако** — свой `sync-server` (email + пароль).
- **Папка** — Google Drive/OneDrive.

Для MQTT нажмите «Создать код» на первом устройстве и введите его на остальных. Когда два или больше устройств находят друг друга, на каждом появляется окно: с какого устройства взять чаты и настройки. Выбор на одном устройстве синхронизирует все и закрывает окна. Публичный брокер не гарантирует вечное хранение — для стабильности используйте свой MQTT-брокер.

API-ключи провайдеров не синхронизируются.

## Автообновление

Приложение само проверяет последний релиз на GitHub: при запуске, при возврате в приложение и раз в 6 часов.

- Если версия новее — сверху появляется баннер «Доступно обновление».
- «Обновить» скачивает APK с прогрессом, проверяет подпись (она должна совпадать с установленной) и открывает системный установщик.
- Android требует один раз разрешить установку из этого источника и подтвердить установку — без Google Play обойти это нельзя.
- В настройках есть кнопка «Проверить» и текущая версия.

## Сборка

Нужны Node.js 20+, JDK 21 и Android SDK (platform 35, build-tools 34+).

```bash
cd mobile
npm install
npm run build
npx cap sync android
```

Release APK:

```bash
cd android
./gradlew assembleRelease
```

Файл: `mobile/android/app/build/outputs/apk/release/app-release.apk`. Он подписан ключом из `mobile/android/keystore.properties`; без него Gradle соберёт неподписанный APK, который нельзя установить.

На Windows:

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21..."
$env:ANDROID_HOME = "C:\Android\Sdk"
cd mobile\android
.\gradlew.bat assembleRelease
```

GitHub Actions собирает release APK, если в секретах репозитория заданы `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Иначе workflow откатывается на debug APK.

Иконки приложения генерируются из `build/icon.png`:

```bash
node scripts/make-android-icons.mjs
```

## Подпись release-сборки

Для установки на чужие телефоны и обновлений нужен собственный keystore:

```bash
keytool -genkeypair -v -keystore assistant-release.jks -alias assistant \
  -keyalg RSA -keysize 2048 -validity 10000
```

Создайте `mobile/android/keystore.properties` (не коммитится):

```properties
storeFile=../../assistant-release.jks
storePassword=...
keyAlias=assistant
keyPassword=...
```

Добавьте в `android/app/build.gradle`:

```groovy
def keystoreProperties = new Properties()
def keystoreFile = rootProject.file('keystore.properties')
if (keystoreFile.exists()) {
    keystoreProperties.load(new FileInputStream(keystoreFile))
}
android {
    signingConfigs {
        release {
            if (keystoreFile.exists()) {
                storeFile file(keystoreProperties['storeFile'])
                storePassword keystoreProperties['storePassword']
                keyAlias keystoreProperties['keyAlias']
                keyPassword keystoreProperties['keyPassword']
            }
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release
        }
    }
}
```

Затем `./gradlew assembleRelease`.

## Как подключить телефон к ПК

1. На ПК: «Настройки → Телефон → Сервер для телефона → Включено», сохранить.
2. Запомнить адрес вида `http://192.168.1.10:47821` и шестизначный код.
3. На телефоне: «Настройки → Через компьютер», ввести адрес и код, нажать «Подключиться».
4. Телефон и ПК должны быть в одной Wi-Fi сети. При первом запуске Windows может спросить доступ к сети — разрешите частные сети.

Сервер слушает только локальную сеть и требует код сопряжения. Ключи API, история и файлы не передаются на телефон.
