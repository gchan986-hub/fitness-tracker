/** Workout (session) timer: when the current session started, kept across reloads. */

const KEY = 'fitness-tracker:session-start'

export function readSessionStart(): number | null {
  try {
    const n = Number(localStorage.getItem(KEY))
    return n > 0 ? n : null
  } catch {
    return null
  }
}

export function saveSessionStart(at: number | null): void {
  try {
    if (at === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, String(at))
  } catch {
    /* timer just won't survive a reload */
  }
}

const STOP_KEY = 'fitness-tracker:session-stop'

/** The workout timer: when it started, and when it was stopped (null while running). */
export interface SessionTime {
  startedAt: number | null
  stoppedAt: number | null
}

export function readSession(): SessionTime {
  let stoppedAt: number | null = null
  try {
    const n = Number(localStorage.getItem(STOP_KEY))
    stoppedAt = n > 0 ? n : null
  } catch {
    /* ignore */
  }
  const startedAt = readSessionStart()
  return { startedAt, stoppedAt: startedAt ? stoppedAt : null }
}

export function saveSession(s: SessionTime): void {
  saveSessionStart(s.startedAt)
  try {
    if (s.stoppedAt === null) localStorage.removeItem(STOP_KEY)
    else localStorage.setItem(STOP_KEY, String(s.stoppedAt))
  } catch {
    /* timer just won't survive a reload */
  }
}

/** Seconds on the clock: up to the stop time if stopped, else up to `now`. */
export function sessionElapsedSec(s: SessionTime, now = Date.now()): number {
  if (s.startedAt === null) return 0
  return Math.max(0, Math.floor(((s.stoppedAt ?? now) - s.startedAt) / 1000))
}

export const startSession = (now = Date.now()): SessionTime => ({ startedAt: now, stoppedAt: null })
export const stopSession = (s: SessionTime, now = Date.now()): SessionTime => ({ ...s, stoppedAt: now })
/** Continues from where it stopped (the stopped time doesn't count). */
export function resumeSession(s: SessionTime, now = Date.now()): SessionTime {
  if (s.startedAt === null || s.stoppedAt === null) return s
  return { startedAt: s.startedAt + (now - s.stoppedAt), stoppedAt: null }
}
export const NO_SESSION: SessionTime = { startedAt: null, stoppedAt: null }

/** 2700 → "45 min", 3900 → "1 h 5 min", 30 → "1 min". */
export function formatSessionLength(sec: number): string {
  const mins = Math.max(1, Math.round(sec / 60))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`
}
