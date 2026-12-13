import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim()
adb('shell', 'locksettings', 'set-pin', '1234')
adb('shell', 'am', 'force-stop', 'ru.pomoshchnik.assistant')
adb('shell', 'am', 'start', '-n', 'ru.pomoshchnik.assistant/.MainActivity')
await wait(3000)
const unix = adb('shell', 'cat', '/proc/net/unix')
const m = /@webview_devtools_remote_(\d+)/.exec(unix)
adb('forward', 'tcp:9268', `localabstract:webview_devtools_remote_${m[1]}`)
const browser = await chromium.connectOverCDP('http://127.0.0.1:9268')
const page = browser.contexts().flatMap((c) => c.pages())[0]
await page.evaluate(() => {
  const config = JSON.parse(localStorage.getItem('assistant.config') ?? '{}')
  config.appLock = true
  config.locale = 'ru'
  localStorage.setItem('assistant.config', JSON.stringify(config))
})
await page.reload()
await page.waitForSelector('.composer textarea')
console.log('lock screen:', await page.evaluate(() => Boolean(document.querySelector('.lock-screen'))))
console.log(
  'plugin available:',
  JSON.stringify(await page.evaluate(() => window.Capacitor.Plugins.AppLock.isAvailable()))
)
await page.evaluate(() => document.querySelector('.lock-screen button')?.click())
await wait(2000)
console.log('system credential:', adb('shell', 'dumpsys activity activities').includes('ConfirmDeviceCredential'))
await browser.close().catch(() => {})
