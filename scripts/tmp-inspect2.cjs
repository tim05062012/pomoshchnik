const fs = require('fs')
const JSZip = require('jszip')
const path = require('path')
const file = 'C:/Users/Тимофей/Documents/Помощник/Здоровое питание — просто (2).pptx'
console.log('exists', fs.existsSync(file), fs.statSync(file).size)
JSZip.loadAsync(fs.readFileSync(file)).then(async (zip) => {
  const pres = await zip.file('ppt/presentation.xml').async('string')
  console.log('sldSz', /<p:sldSz[^>]*>/.exec(pres)?.[0])
  const media = Object.keys(zip.files).filter(n => n.startsWith('ppt/media/') && !zip.files[n].dir)
  console.log('media', media.map(m => m + ':' + (zip.files[m]._data?.uncompressedSize || 0)))
  const slides = Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>parseInt(a.match(/\d+/)[0])-parseInt(b.match(/\d+/)[0]))
  for (const s of slides) {
    const xml = await zip.file(s).async('string')
    const texts = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1])
    console.log('\n===', s, 'pics', (xml.match(/<p:pic>/g)||[]).length, 'sp', (xml.match(/<p:sp>/g)||[]).length, 'tbl', (xml.match(/<a:tbl>/g)||[]).length, 'chart', (xml.match(/<c:chart/g)||[]).length)
    console.log('text:', texts.join(' | ').slice(0, 300))
    const shapes = [...xml.matchAll(/<p:(sp|pic|graphicFrame)>[\s\S]*?<\/p:\1>/g)].map(m => m[0])
    for (const sh of shapes) {
      const off = /<a:off x="(\d+)" y="(\d+)"/.exec(sh)
      const ext = /<a:ext cx="(\d+)" cy="(\d+)"/.exec(sh)
      const tx = [...sh.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m=>m[1]).join('').slice(0,60)
      if (!off || !ext) continue
      const x=+off[1]/914400, y=+off[2]/914400, w=+ext[1]/914400, h=+ext[2]/914400
      const out = x < -0.01 || y < -0.01 || x+w > 13.35 || y+h > 7.52
      if (out) console.log('  OUT', {x:+x.toFixed(2),y:+y.toFixed(2),w:+w.toFixed(2),h:+h.toFixed(2),right:+(x+w).toFixed(2),bottom:+(y+h).toFixed(2),text:tx})
    }
  }
}).catch(e=>console.error(e))
