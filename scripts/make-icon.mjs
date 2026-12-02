import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const SIZE = 512
const SS = 4
const W = SIZE * SS
const RADIUS = 112 * SS
const pixels = new Float64Array(W * W * 4)

function lerp(a, b, t) {
  return a + (b - a) * t
}

function insideRounded(x, y, w, h, r) {
  const cx = Math.min(Math.max(x, r), w - r)
  const cy = Math.min(Math.max(y, r), h - r)
  const dx = x - cx
  const dy = y - cy
  return dx * dx + dy * dy <= r * r
}

function pointInPolygon(x, y, points) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]
    const [xj, yj] = points[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

const star = [
  [256, 92],
  [288, 224],
  [420, 256],
  [288, 288],
  [256, 420],
  [224, 288],
  [92, 256],
  [224, 224]
].map(([x, y]) => [x * SS, y * SS])

const smallStar = [
  [396, 118],
  [410, 164],
  [456, 178],
  [410, 192],
  [396, 238],
  [382, 192],
  [336, 178],
  [382, 164]
].map(([x, y]) => [x * SS, y * SS])

for (let y = 0; y < W; y++) {
  for (let x = 0; x < W; x++) {
    const index = (y * W + x) * 4
    if (!insideRounded(x + 0.5, y + 0.5, W, W, RADIUS)) continue

    const t = (x / W) * 0.45 + (y / W) * 0.55
    let r = lerp(213, 163, t)
    let g = lerp(124, 76, t)
    let b = lerp(88, 47, t)
    let a = 255

    // мягкий блик сверху
    const highlight = Math.max(0, 1 - Math.hypot(x - W * 0.28, y - W * 0.18) / (W * 0.7))
    r += highlight * 22
    g += highlight * 16
    b += highlight * 10

    const px = x + 0.5
    const py = y + 0.5

    if (pointInPolygon(px, py, star)) {
      r = 255
      g = 253
      b = 249
    } else if (pointInPolygon(px, py, smallStar)) {
      r = 255
      g = 247
      b = 240
      a = 220
    } else if (Math.hypot(px - 152 * SS, py - 366 * SS) < 16 * SS) {
      r = 255
      g = 245
      b = 236
      a = 150
    }

    pixels[index] = r
    pixels[index + 1] = g
    pixels[index + 2] = b
    pixels[index + 3] = a
  }
}

// Усредняем с учётом альфы, чтобы края были аккуратными.
const out = Buffer.alloc(SIZE * SIZE * 4)
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let r = 0
    let g = 0
    let b = 0
    let a = 0
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const index = ((y * SS + sy) * W + (x * SS + sx)) * 4
        const alpha = pixels[index + 3] / 255
        r += pixels[index] * alpha
        g += pixels[index + 1] * alpha
        b += pixels[index + 2] * alpha
        a += alpha
      }
    }
    const index = (y * SIZE + x) * 4
    if (a > 0) {
      out[index] = Math.round(r / a)
      out[index + 1] = Math.round(g / a)
      out[index + 2] = Math.round(b / a)
    }
    out[index + 3] = Math.round((a / (SS * SS)) * 255)
  }
}

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let i = 0; i < 8; i++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii')
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])))
  return Buffer.concat([length, typeBuffer, data, crc])
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8
ihdr[9] = 6
ihdr[10] = 0
ihdr[11] = 0
ihdr[12] = 0

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0
  out.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4)
}

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
])

const dir = path.join(process.cwd(), 'build')
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, 'icon.png'), png)
console.log('icon written:', path.join(dir, 'icon.png'), png.length, 'bytes')
