# Assistant для Android

Мобильная версия Assistant. Умеет работать в двух режимах:

- **Автономно** — телефон сам обращается к OpenAI-совместимому API (OpenAI, OpenRouter, DeepSeek, Gemini, Groq, Mistral, xAI, Qwen и другим). Ключ хранится только на телефоне (в локальном хранилище WebView, без шифрования — для чувствительных ключей используйте режим «Через компьютер»).
- **Через компьютер** — телефон подключается к Assistant на ПК по Wi-Fi. Чаты, инструменты, файлы и ключи остаются на компьютере; сервер включается в «Настройки → Телефон».

Сейчас мобильная версия — это чат с потоковыми ответами. Инструменты, документы, RAG и голосовой ввод работают в режиме «Через компьютер» на стороне ПК.

## Синхронизация

В «Настройки → Синхронизация» можно войти в аккаунт Assistant Sync:

- адрес сервера (свой `sync-server` или HTTPS-адрес);
- email и пароль;
- «Создать» — на первом устройстве, «Войти» — на остальных;
- «Синхронизировать» — обмен чатами.

Пароль также шифрует данные на устройстве (PBKDF2 + AES-GCM), сервер видит только зашифрованный блоб. API-ключи провайдеров не синхронизируются.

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
