import { describe, expect, it } from 'vitest'
import { buildFeedback, deviceSummary } from './feedback'

describe('deviceSummary', () => {
  it('recognises common phones and tablets', () => {
    expect(
      deviceSummary('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'),
    ).toBe('iPhone · iOS 18.2')
    expect(
      deviceSummary('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15', 5),
    ).toBe('iPad · iPadOS 17.5')
    expect(
      deviceSummary('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'),
    ).toBe('Android 14 · Pixel 8')
    expect(deviceSummary('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/120 Mobile')).toBe('Android 10 · K')
    expect(deviceSummary('Mozilla/5.0 (Linux; Android 13; SM-S911W Build/TP1A.220624.014) AppleWebKit/537.36')).toBe(
      'Android 13 · SM-S911W',
    )
    expect(deviceSummary('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605')).toBe('Mac')
  })
})

describe('buildFeedback', () => {
  it('adds app info below the message, or nothing when left out', () => {
    const info = { version: '2026-12-08 · abc1234', device: 'iPhone · iOS 18.2', screen: '390×844', homeScreenApp: true, logStyle: 'tick' }
    expect(buildFeedback('  Timer too quiet  ', info)).toBe(
      [
        'Timer too quiet',
        '',
        '— App info —',
        'Version: 2026-12-08 · abc1234',
        'Device: iPhone · iOS 18.2',
        'Screen: 390×844',
        'Opened from: Home Screen app',
        'Logging style: Tick each set',
      ].join('\n'),
    )
    expect(buildFeedback('Timer too quiet')).toBe('Timer too quiet')
  })
})
