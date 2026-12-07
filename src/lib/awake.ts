/**
 * Keeps the screen on during a rest so the phone doesn't lock (a locked phone freezes the app, so the end-of-rest
 * sound can't play). Uses two methods together:
 *  - the Screen Wake Lock API, re-requested whenever the app comes back on screen (iPhone drops it when you switch
 *    apps);
 *  - a tiny silent, muted video on a loop, which keeps iPhones awake even where the Wake Lock API is missing or
 *    doesn't work in Home Screen apps. It has no sound track, so music keeps playing.
 */

let wanted = false
let lock: WakeLockSentinel | null = null
let video: HTMLVideoElement | null = null
const inTests = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)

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

function playVideo(): void {
  if (inTests) return
  try {
    if (!video) {
      video = document.createElement('video')
      video.muted = true
      video.loop = true
      video.setAttribute('muted', '')
      video.setAttribute('playsinline', '')
      video.setAttribute('aria-hidden', 'true')
      video.src = `${import.meta.env.BASE_URL}keep-awake.mp4`
      Object.assign(video.style, { position: 'fixed', left: '0', top: '0', width: '1px', height: '1px', opacity: '0.01', pointerEvents: 'none' })
      document.body.appendChild(video)
    }
    void video.play().catch(() => {})
  } catch {
    /* not available */
  }
}

/** Ask to keep the screen on. Call it from a tap where possible (iPhone is more willing then). */
export function keepScreenAwake(): void {
  wanted = true
  requestLock()
  playVideo()
}

/** Let the screen sleep again. */
export function allowScreenSleep(): void {
  wanted = false
  void lock?.release().catch(() => {})
  lock = null
  video?.pause()
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (wanted && document.visibilityState === 'visible') {
      requestLock()
      playVideo()
    }
  })
}

/** For tests. */
export const isKeepingAwake = () => wanted
