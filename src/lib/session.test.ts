import { beforeEach, describe, expect, it } from 'vitest'
import {
  formatSessionLength,
  readSession,
  readSessionStart,
  resumeSession,
  saveSession,
  saveSessionStart,
  sessionElapsedSec,
  startSession,
  stopSession,
} from './session'

beforeEach(() => localStorage.clear())

describe('session timer storage', () => {
  it('remembers and clears the start time', () => {
    expect(readSessionStart()).toBeNull()
    saveSessionStart(1_700_000_000_000)
    expect(readSessionStart()).toBe(1_700_000_000_000)
    saveSessionStart(null)
    expect(readSessionStart()).toBeNull()
  })
  it('formats session lengths', () => {
    expect(formatSessionLength(30)).toBe('1 min')
    expect(formatSessionLength(2700)).toBe('45 min')
    expect(formatSessionLength(3600)).toBe('1 h')
    expect(formatSessionLength(3900)).toBe('1 h 5 min')
  })
})

describe('stop and resume', () => {
  it('freezes on stop and continues on resume without counting the pause', () => {
    const s = startSession(1_000_000)
    expect(sessionElapsedSec(s, 1_060_000)).toBe(60)
    const stopped = stopSession(s, 1_600_000)
    expect(sessionElapsedSec(stopped, 9_999_999)).toBe(600)
    const resumed = resumeSession(stopped, 2_000_000) // paused for 400 s
    expect(sessionElapsedSec(resumed, 2_060_000)).toBe(660)
  })
  it('persists the stop time', () => {
    saveSession({ startedAt: 1000, stoppedAt: 5000 })
    expect(readSession()).toEqual({ startedAt: 1000, stoppedAt: 5000 })
    saveSession({ startedAt: null, stoppedAt: null })
    expect(readSession()).toEqual({ startedAt: null, stoppedAt: null })
  })
})
