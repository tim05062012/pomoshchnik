/**
 * Decode a recorded audio blob (for example webm/opus from MediaRecorder) and
 * re-encode it as 16 kHz mono 16-bit PCM WAV. Local Whisper and all
 * Whisper-compatible cloud endpoints accept this format.
 */
export async function blobToWav(blob: Blob, targetRate = 16000): Promise<ArrayBuffer> {
  const raw = await blob.arrayBuffer()
  const AudioCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtor) throw new Error('Web Audio API is not available')

  const decodeContext = new AudioCtor()
  let decoded: AudioBuffer
  try {
    decoded = await decodeContext.decodeAudioData(raw.slice(0))
  } finally {
    void decodeContext.close().catch(() => undefined)
  }

  const frames = Math.max(1, Math.ceil(decoded.duration * targetRate))
  const offline = new OfflineAudioContext(1, frames, targetRate)
  const source = offline.createBufferSource()
  source.buffer = decoded
  source.connect(offline.destination)
  source.start(0)
  const rendered = await offline.startRendering()

  const samples = rendered.length
  const buffer = new ArrayBuffer(44 + samples * 2)
  const view = new DataView(buffer)
  const writeString = (offset: number, text: string): void => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index))
    }
  }
  writeString(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, targetRate, true)
  view.setUint32(28, targetRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeString(36, 'data')
  view.setUint32(40, samples * 2, true)

  const channel = rendered.getChannelData(0)
  let offset = 44
  for (let index = 0; index < samples; index += 1) {
    const sample = Math.max(-1, Math.min(1, channel[index]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
    offset += 2
  }
  return buffer
}
