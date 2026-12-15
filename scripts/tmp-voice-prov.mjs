import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
const root = process.cwd(); const exe = path.join(root, 'release', 'win-unpacked', 'Assistant.exe'); const debugPort = 9302
const dir = path.join(os.tmpdir(), 'opencode', `assistant-voice-${Date.now()}`); fs.mkdirSync(dir, { recursive: true })
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'pomoshchnik', 'settings.json'), 'utf8'))
settings.workspace = path.join(dir, 'workspace'); fs.mkdirSync(settings.workspace, { recursive: true }); if (settings.knowledge) settings.knowledge.enabled = false
fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings, null, 2)); fs.copyFileSync(path.join(process.env.APPDATA, 'pomoshchnik', 'Local State'), path.join(dir, 'Local State'))
const wait = (ms) => new Promise(r => setTimeout(r, ms))
const child = spawn(exe, [], { env: { ...process.env, POMOSHCHNIK_USER_DATA: dir, POMOSHCHNIK_DEBUG_PORT: String(debugPort), POMOSHCHNIK_DISABLE_UPDATES: '1' }, stdio: ['ignore','ignore','ignore'] })
for (let i=0;i<100;i++){ try { if ((await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok) break } catch {} await wait(300) }
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`); const page = browser.contexts().flatMap(c=>c.pages())[0]; await page.waitForSelector('.app'); await wait(500)
if (await page.locator('.settings-modal').count()) { await page.locator('.settings-modal .modal-header button').click(); await wait(300) }
const providers = await page.evaluate(async () => { const s = await window.api.getSettings(); return { active: s.provider.presetId, profiles: Object.fromEntries(Object.entries(s.providerProfiles||{}).map(([k,v])=>[k,{baseUrl:v.baseUrl,key:v.apiKey,presetId:v.presetId}])) } })
console.log('active', providers.active, 'profiles', Object.fromEntries(Object.entries(providers.profiles).map(([k,v])=>[k,{base:v.baseUrl,key:Boolean(v.key)}])))
const custom = providers.profiles.custom
if (custom?.key) {
  // Generate 0.4s mono 16-bit WAV (silence) for an endpoint check.
  const sampleRate = 16000, samples = 6400, dataSize = samples * 2
  const wav = Buffer.alloc(44 + dataSize)
  wav.write('RIFF',0); wav.writeUInt32LE(36+dataSize,4); wav.write('WAVE',8); wav.write('fmt ',12); wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22); wav.writeUInt32LE(sampleRate,24); wav.writeUInt32LE(sampleRate*2,28); wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(dataSize,40)
  for (const model of ['whisper-1','openai/whisper-1']) {
    try {
      const form = new FormData(); form.append('file', new Blob([wav], {type:'audio/wav'}), 'test.wav'); form.append('model', model); form.append('language','ru')
      const r = await fetch(custom.baseUrl.replace(/\/+$/,'') + '/audio/transcriptions', { method:'POST', headers:{ Authorization:`Bearer ${custom.key}` }, body: form })
      console.log('provod', model, '=>', r.status, (await r.text()).slice(0,300))
    } catch(e) { console.log('provod', model, 'ERR', e.message) }
  }
}
await browser.close().catch(()=>{}); try { spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore'}) } catch {}; await wait(300)
