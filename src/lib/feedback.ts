/** Builds a feedback note with a few details that help track down problems. No personal data is included. */

/** "iPhone · iOS 18.2", "iPad · iPadOS 17.5", "Android 14 · Pixel 8", or a short fallback. */
export function deviceSummary(ua: string, maxTouchPoints = 0): string {
  const ios = /OS (\d+)[_.](\d+)/.exec(ua)
  if (/iPhone/.test(ua)) return `iPhone · iOS ${ios ? `${ios[1]}.${ios[2]}` : '?'}`
  // iPads report themselves as a Mac; touch support gives them away.
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)) {
    const v = /Version\/(\d+)\.(\d+)/.exec(ua)
    return `iPad · iPadOS ${ios ? `${ios[1]}.${ios[2]}` : v ? `${v[1]}.${v[2]}` : '?'}`
  }
  const android = /Android (\d+(?:\.\d+)?)(?:;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?\))?/.exec(ua)
  if (android) return `Android ${android[1]}${android[2] ? ` · ${android[2].trim()}` : ''}`
  if (/Windows/.test(ua)) return 'Windows'
  if (/Macintosh/.test(ua)) return 'Mac'
  return 'Other device'
}

export interface FeedbackInfo {
  version: string
  device: string
  screen: string
  homeScreenApp: boolean
  logStyle: string
}

export function buildFeedback(message: string, info?: FeedbackInfo): string {
  const text = message.trim()
  if (!info) return text
  return [
    text,
    '',
    '— App info —',
    `Version: ${info.version}`,
    `Device: ${info.device}`,
    `Screen: ${info.screen}`,
    `Opened from: ${info.homeScreenApp ? 'Home Screen app' : 'browser'}`,
    `Logging style: ${info.logStyle === 'whole' ? 'Record whole workout' : 'Tick each set'}`,
  ].join('\n')
}

export function currentInfo(logStyle: string): FeedbackInfo {
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  return {
    version: __APP_VERSION__,
    device: deviceSummary(navigator.userAgent, navigator.maxTouchPoints),
    screen: `${window.screen.width}×${window.screen.height}`,
    homeScreenApp: !!standalone,
    logStyle,
  }
}
