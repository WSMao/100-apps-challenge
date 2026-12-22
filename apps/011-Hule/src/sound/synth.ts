/** 音效全部用 WebAudio 現場合成，不含任何音檔。 */
import type { Cue } from './cues'

let context: AudioContext | null = null

/** 瀏覽器要求在使用者操作之後才能發聲；操作前就建立會在主控台留警告。 */
export function unlockAudio(): AudioContext | null {
  if (navigator.userActivation?.hasBeenActive === false) return null
  try {
    if (!context && typeof AudioContext !== 'undefined') context = new AudioContext()
    if (context?.state === 'suspended') void context.resume().catch(() => {})
  } catch {
    // 沒有音訊裝置就安靜地玩。
  }
  return context
}

/** 快起快落的音量包絡。 */
function envelope(audio: AudioContext, at: number, length: number, peak: number) {
  const gain = audio.createGain()
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.005)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  gain.connect(audio.destination)
  return gain
}

function tone(audio: AudioContext, at: number, frequency: number, length: number, peak = 0.18) {
  const source = audio.createOscillator()
  source.type = 'triangle'
  source.frequency.value = frequency
  source.connect(envelope(audio, at, length, peak))
  source.start(at)
  source.stop(at + length)
}

/** 牌敲桌面：一小段濾過的雜訊加一點低頻。 */
function clack(audio: AudioContext, at: number) {
  const length = 0.06
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * length), audio.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length)
  const source = audio.createBufferSource()
  source.buffer = buffer
  const filter = audio.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 2200
  source.connect(filter).connect(envelope(audio, at, length, 0.5))
  source.start(at)
  tone(audio, at, 180, length, 0.12)
}

const CUES: Record<Cue, (audio: AudioContext, now: number) => void> = {
  discard: (audio, now) => clack(audio, now),
  // 吃往上兩音、碰兩下同音、槓三下，胡是一段上行琶音。
  chow: (audio, now) => {
    clack(audio, now)
    tone(audio, now + 0.05, 523, 0.14)
    tone(audio, now + 0.16, 659, 0.18)
  },
  pung: (audio, now) => {
    for (const offset of [0, 0.12]) {
      clack(audio, now + offset)
      tone(audio, now + offset, 587, 0.12)
    }
  },
  kong: (audio, now) => {
    for (const offset of [0, 0.1, 0.2]) {
      clack(audio, now + offset)
      tone(audio, now + offset, 392 + offset * 1000, 0.14)
    }
  },
  hu: (audio, now) => {
    clack(audio, now)
    ;[523, 659, 784, 1047].forEach((note, i) => tone(audio, now + i * 0.11, note, i === 3 ? 0.6 : 0.2, 0.22))
  },
}

export function playCue(cue: Cue): void {
  const audio = unlockAudio()
  // 還沒解鎖就略過，免得之後一次全部爆出來。
  if (audio?.state !== 'running') return
  CUES[cue](audio, audio.currentTime)
}
