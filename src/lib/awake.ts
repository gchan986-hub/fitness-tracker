/**
 * Keeps the screen on during a rest so the phone doesn't lock (a locked phone freezes the app, so the end-of-rest
 * sound can't play). Uses the Screen Wake Lock API, re-requested whenever the app comes back on screen, because
 * iPhone drops it when you switch apps.
 *
 * Deliberately no silent-video fallback: on iPhone, playing any video (even muted, with no sound track) makes the
 * app a media player and pauses Spotify and other music. If the wake lock isn't available, a rest that ends while
 * the phone is locked is announced when the app is opened again instead.
 */

let wanted = false
let lock: WakeLockSentinel | null = null

function requestLock(): void {
  if (!('wakeLock' in navigator) || lock) return
  navigator.wakeLock
    .request('screen')
    .then((l) => {
      if (!wanted) return void l.release()
      lock = l
      l.addEventListener('release', () => {
        if (lock === l) lock = null
      })
    })
    .catch(() => {})
}

/** Ask to keep the screen on. Call it from a tap where possible (iPhone is more willing then). */
export function keepScreenAwake(): void {
  wanted = true
  requestLock()
}

/** Let the screen sleep again. */
export function allowScreenSleep(): void {
  wanted = false
  void lock?.release().catch(() => {})
  lock = null
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (wanted && document.visibilityState === 'visible') requestLock()
  })
}

/** For tests. */
export const isKeepingAwake = () => wanted
