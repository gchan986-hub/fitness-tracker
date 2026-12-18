import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  _resetAudioForTests,
  DEFAULT_REST_SEC,
  installAudioUnlock,
  mixWithOtherAudio,
  readRestSec,
  readRestSound,
  readRestState,
  restOverAlert,
  saveRestSec,
  saveRestSound,
  saveRestState,
  unlockAudio,
} from './rest'

beforeEach(() => localStorage.clear())

describe('rest settings', () => {
  it('defaults to 90 seconds with sound on', () => {
    expect(readRestSec()).toBe(DEFAULT_REST_SEC)
    expect(readRestSound()).toBe('soft')
  })
  it('remembers choices and ignores junk', () => {
    saveRestSec(120)
    saveRestSound('loud')
    expect(readRestSec()).toBe(120)
    expect(readRestSound()).toBe('loud')
    localStorage.setItem('fitness-tracker:rest-sound', 'on') // saved by an older version
    expect(readRestSound()).toBe('soft')
    localStorage.setItem('fitness-tracker:rest-sound', 'off')
    expect(readRestSound()).toBe('off')
    localStorage.setItem('fitness-tracker:rest-sec', '7')
    expect(readRestSec()).toBe(DEFAULT_REST_SEC)
  })
  it('restores a running timer but drops one that finished long ago', () => {
    saveRestState({ endAt: 100_000, totalSec: 90 })
    expect(readRestState(50_000)).toEqual({ endAt: 100_000, totalSec: 90 })
    expect(readRestState(200_000)).toBeNull()
    saveRestState(null)
    expect(readRestState(50_000)).toBeNull()
  })
})

describe('sound engine on iPhone', () => {
  /** A fake engine that starts paused, like iPhone after a call or switching apps. */
  function fakeEngine(initial: string) {
    const played: number[] = []
    let resumed = 0
    class Fake {
      state = initial
      currentTime = 0
      destination = {}
      resume() {
        resumed++
        this.state = 'running'
        return Promise.resolve()
      }
      createBuffer() {
        return {}
      }
      createBufferSource() {
        return { buffer: null, connect: () => {}, start: () => {} }
      }
      createDynamicsCompressor() {
        return { threshold: { value: 0 }, ratio: { value: 0 }, connect: () => {} }
      }
      createGain() {
        return { gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: (n: unknown) => n }
      }
      createOscillator() {
        const osc = { type: '', frequency: { value: 0 }, connect: (n: unknown) => n, stop: () => {}, start: () => played.push(osc.frequency.value) }
        return osc
      }
    }
    vi.stubGlobal('AudioContext', Fake)
    return { played, resumes: () => resumed }
  }

  beforeEach(() => _resetAudioForTests())
  afterEach(() => vi.unstubAllGlobals())

  it('restarts an "interrupted" engine and plays once it is running', async () => {
    const e = fakeEngine('interrupted')
    unlockAudio()
    expect(e.resumes()).toBe(1)
    restOverAlert('soft')
    await Promise.resolve()
    await Promise.resolve()
    expect(e.played).toEqual([1175, 880])
  })

  it('is silent until the first tap, then any tap arms it', () => {
    const e = fakeEngine('running')
    restOverAlert('soft')
    expect(e.played).toEqual([])
    installAudioUnlock()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    restOverAlert('soft')
    expect(e.played).toEqual([1175, 880])
  })
})

describe('playing alongside music', () => {
  it('asks iPhone to mix the app\'s sounds with other audio instead of pausing it', () => {
    const session = { type: 'auto' }
    Object.defineProperty(navigator, 'audioSession', { value: session, configurable: true })
    mixWithOtherAudio()
    expect(session.type).toBe('ambient')
    Object.defineProperty(navigator, 'audioSession', { value: undefined, configurable: true })
    expect(() => mixWithOtherAudio()).not.toThrow()
  })
})
