import { createCanvas, loadImage } from '@napi-rs/canvas'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const source = path.join(root, 'build', 'icon.png')
const res = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'res')
const image = await loadImage(fs.readFileSync(source))

const legacy = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }
const adaptive = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 }

function drawIcon(size, round, foreground) {
  const canvas = createCanvas(size, size)
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, size, size)
  if (!foreground) {
    ctx.fillStyle = '#f7f3ec'
    ctx.fillRect(0, 0, size, size)
  }
  if (round) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
    ctx.clip()
  }
  const scale = foreground ? 0.62 : 0.86
  const drawSize = size * scale
  ctx.drawImage(image, (size - drawSize) / 2, (size - drawSize) / 2, drawSize, drawSize)
  if (round) ctx.restore()
  return canvas.toBuffer('image/png')
}

for (const [density, size] of Object.entries(legacy)) {
  const dir = path.join(res, `mipmap-${density}`)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), drawIcon(size, false, false))
  fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), drawIcon(size, true, false))
}

for (const [density, size] of Object.entries(adaptive)) {
  const dir = path.join(res, `mipmap-${density}`)
  fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), drawIcon(size, false, true))
}

const backgroundFile = path.join(res, 'values', 'ic_launcher_background.xml')
fs.writeFileSync(
  backgroundFile,
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#F7F3EC</color>
</resources>
`,
  'utf8'
)

console.log('Android icons generated from build/icon.png')
