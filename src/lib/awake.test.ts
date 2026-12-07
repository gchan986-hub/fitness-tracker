import { afterEach, describe, expect, it, vi } from 'vitest'
import { allowScreenSleep, isKeepingAwake, keepScreenAwake } from './awake'

describe('keeping the screen awake', () => {
  afterEach(() => {
    allowScreenSleep()
    vi.unstubAllGlobals()
  })

  it('asks for a wake lock again whenever the app comes back on screen', async () => {
    const releases: (() => void)[] = []
    const request = vi.fn(() => {
      const listeners: (() => void)[] = []
      const sentinel = {
        release: vi.fn(() => Promise.resolve()),
        addEventListener: (_: string, fn: () => void) => listeners.push(fn),
      }
      releases.push(() => listeners.forEach((f) => f()))
      return Promise.resolve(sentinel)
    })
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })

    keepScreenAwake()
    await Promise.resolve()
    expect(request).toHaveBeenCalledTimes(1)
    expect(isKeepingAwake()).toBe(true)

    // iPhone drops the lock when you switch apps...
    releases[0]()
    // ...and the app asks again when you come back
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
    expect(request).toHaveBeenCalledTimes(2)

    allowScreenSleep()
    document.dispatchEvent(new Event('visibilitychange'))
    expect(request).toHaveBeenCalledTimes(2)
    expect(isKeepingAwake()).toBe(false)
  })
})
