/** Rest timer settings, persistence and the "rest over" alert. */

export const REST_OPTIONS = [30, 45, 60, 90, 120, 150, 180, 240, 300]
export const DEFAULT_REST_SEC = 90

export interface RestState {
  /** Epoch ms when the rest ends. Using an end time keeps the countdown right after the app was in the background. */
  endAt: number
  /** Total length, for the progress bar. */
  totalSec: number
}

const SEC_KEY = 'fitness-tracker:rest-sec'
const SOUND_KEY = 'fitness-tracker:rest-sound'
const STATE_KEY = 'fitness-tracker:rest'

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* preference just won't persist */
  }
}

export function readRestSec(): number {
  const n = Number(read(SEC_KEY))
  return REST_OPTIONS.includes(n) ? n : DEFAULT_REST_SEC
}
export const saveRestSec = (sec: number) => write(SEC_KEY, String(sec))

/** How the end of rest sounds. */
export type RestSound = 'off' | 'soft' | 'chime' | 'loud'
export const REST_SOUNDS: { value: RestSound; label: string }[] = [
  { value: 'soft', label: 'Soft' },
  { value: 'chime', label: 'Chime' },
  { value: 'loud', label: 'Loud' },
  { value: 'off', label: 'Off (flash only)' },
]

/** Older versions stored "on"/"off"; "on" now means the soft sound. */
export function readRestSound(): RestSound {
  const v = read(SOUND_KEY)
  return v === 'off' || v === 'chime' || v === 'loud' ? v : 'soft'
}
export const saveRestSound = (s: RestSound) => write(SOUND_KEY, s)

const FLASH_KEY = 'fitness-tracker:rest-flash'
export const readRestFlash = (): boolean => read(FLASH_KEY) !== 'off'
export const saveRestFlash = (on: boolean) => write(FLASH_KEY, on ? 'on' : 'off')

/** A running timer from before the app was closed, if it hasn't long finished. */
export function readRestState(now = Date.now()): RestState | null {
  try {
    const v = JSON.parse(read(STATE_KEY) ?? 'null') as RestState | null
    return v && typeof v.endAt === 'number' && typeof v.totalSec === 'number' && v.endAt > now - 15_000 ? v : null
  } catch {
    return null
  }
}
export const saveRestState = (s: RestState | null) => write(STATE_KEY, s ? JSON.stringify(s) : null)

type AudioCtor = typeof AudioContext
let audio: AudioContext | undefined

/** Test helper: forget the sound engine so a fresh fake can be used. */
export function _resetAudioForTests(): void {
  audio = undefined
}

/**
 * Must run inside a tap: iPhone only allows sound from audio that was started by the user. Creates the sound engine
 * if needed, restarts it if iPhone paused it (calls, Siri, switching apps report "suspended" or "interrupted"), and
 * plays a silent blip, which older iPhones need before they allow later sounds.
 */
export function unlockAudio(): void {
  try {
    const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext) as
      | AudioCtor
      | undefined
    if (!AC) return
    mixWithOtherAudio()
    audio ??= new AC()
    if (audio.state !== 'running') void audio.resume().catch(() => {})
    const blip = audio.createBuffer?.(1, 1, 22050)
    if (blip) {
      const src = audio.createBufferSource()
      src.buffer = blip
      src.connect(audio.destination)
      src.start(0)
    }
  } catch {
    /* no sound available */
  }
}

/**
 * Tells iPhone (Safari 16.4+) that this app's sounds are short effects to be mixed with whatever else is playing,
 * so the chime plays over Spotify instead of pausing it.
 */
export function mixWithOtherAudio(): void {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
    if (session && session.type !== 'ambient') session.type = 'ambient'
  } catch {
    /* not supported */
  }
}

/** Re-arms sound on any tap, e.g. after the app reloaded itself for an update mid-workout. Call once at startup. */
export function installAudioUnlock(): void {
  for (const type of ['pointerdown', 'touchend', 'keydown']) {
    document.addEventListener(type, unlockAudio, { capture: true, passive: true })
  }
}

interface Tone {
  freq: number
  /** Seconds from now. */
  at: number
  dur: number
}

interface ToneOptions {
  level?: number
  wave?: OscillatorType
  /** Squeeze peaks so the brighter sounds are loud without distorting. */
  compress?: boolean
}

/**
 * Plays chime-like tones (quick attack, bell-style fade). If iPhone has paused the sound engine, it is restarted
 * first and the tones play once it's running (scheduling on a paused engine can silently drop them).
 */
function playTones(tones: Tone[], { level = 1, wave = 'triangle', compress = false }: ToneOptions = {}): void {
  const ctx = audio
  if (!ctx) return
  const run = () => {
    const t0 = ctx.currentTime + 0.02
    let out: AudioNode = ctx.destination
    if (compress) {
      const c = ctx.createDynamicsCompressor()
      c.threshold.value = -12
      c.ratio.value = 6
      c.connect(ctx.destination)
      out = c
    }
    for (const tone of tones) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = wave
      osc.frequency.value = tone.freq
      const start = t0 + tone.at
      const end = start + tone.dur
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(level, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(level * 0.35, start + tone.dur * 0.45)
      gain.gain.exponentialRampToValueAtTime(0.0001, end)
      osc.connect(gain).connect(out)
      osc.start(start)
      osc.stop(end + 0.02)
    }
  }
  if (ctx.state === 'running') run()
  else ctx.resume().then(run, () => {})
}

/**
 * "Rest over" sound, plus a vibration where supported.
 * Soft: a gentle two-note ding-dong. Chime/Loud: a brighter rising three-note chime.
 */
export function restOverAlert(sound: RestSound, vibrate = true): void {
  if (vibrate) {
    try {
      navigator.vibrate?.([300, 150, 300, 150, 500])
    } catch {
      /* not supported */
    }
  }
  if (sound === 'off') return
  try {
    if (sound === 'soft') {
      // Mid-high triangle tones: mellow, but with enough overtones for a phone speaker to actually play them.
      playTones(
        [
          { freq: 1175, at: 0, dur: 0.6 },
          { freq: 880, at: 0.3, dur: 0.9 },
        ],
        { level: 0.7 },
      )
    } else {
      playTones(
        [
          { freq: 1319, at: 0, dur: 0.35 },
          { freq: 1568, at: 0.22, dur: 0.35 },
          { freq: 2093, at: 0.44, dur: 0.8 },
        ],
        { compress: true },
      )
    }
  } catch {
    /* no sound available */
  }
}

/** Short pip for the last 3 seconds of rest. */
export function countdownPip(sound: RestSound): void {
  if (sound === 'off') return
  try {
    if (sound === 'soft') playTones([{ freq: 880, at: 0, dur: 0.1 }], { level: 0.3 })
    else playTones([{ freq: 1047, at: 0, dur: 0.15 }], { level: sound === 'loud' ? 0.7 : 0.45, compress: true })
  } catch {
    /* no sound available */
  }
}

/** For the Settings "Test sound" button (a tap, so it can also unlock audio on iPhone). */
export function testRestAlert(sound: RestSound): void {
  unlockAudio()
  restOverAlert(sound)
}

/** Only the loud sound repeats. */
export const repeatsFor = (sound: RestSound) => (sound === 'loud' ? [2000, 4000] : [])
