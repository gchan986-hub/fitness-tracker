import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, readWeeklyGoal, recentWeeks, saveWeeklyGoal, weekStart, weekStats, weeklyStreak } from './weekly'
import { cardio, sets, workout } from '../test/fixtures'

describe('weeks', () => {
  it('start on Monday', () => {
    expect(weekStart('2026-11-29')).toBe('2026-11-23') // Sunday → previous Monday
    expect(weekStart('2026-11-23')).toBe('2026-11-23')
    expect(weekStart('2026-01-01')).toBe('2025-12-29') // across a year
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
  })
})

describe('weekStats', () => {
  it('totals a week and counts distinct days', () => {
    const ws = [
      workout('2026-11-23', [{ name: 'Squat', sets: sets([5, 100]) }], { durationSec: 3600 }),
      workout('2026-11-23', [cardio('Run', 1500, 5)], { durationSec: 1500 }),
      workout('2026-11-26', [{ name: 'Bench Press', sets: sets([5, 80]) }]),
      workout('2026-11-30', [cardio('Run', 1500, 5)]), // next week
    ]
    expect(weekStats(ws, '2026-11-23')).toEqual({
      start: '2026-11-23',
      days: 2,
      workouts: 3,
      durationSec: 5100,
      volumeKg: 900,
      distanceKm: 5,
    })
  })
})

describe('weeklyStreak', () => {
  // Days trained per week, by Monday: 3 weeks hitting a goal of 2, a miss, then 2 hits and the current week.
  const days = [
    '2026-10-05', '2026-10-07', // hit
    '2026-10-12', '2026-10-14', // hit
    '2026-10-19', '2026-10-20', '2026-10-21', // hit
    '2026-10-26', // miss
    '2026-11-02', '2026-11-04', // hit
    '2026-11-09', '2026-11-13', // hit
  ]
  const ws = days.map((d) => workout(d, [{ name: 'Squat', sets: sets([5, 100]) }]))

  it("doesn't break while the current week is in progress", () => {
    expect(weeklyStreak(ws, 2, '2026-11-17')).toEqual({ current: 2, best: 3 })
  })
  it('counts the current week once the goal is hit', () => {
    const more = [...ws, workout('2026-11-16', []), workout('2026-11-18', [])]
    expect(weeklyStreak(more, 2, '2026-11-19')).toEqual({ current: 3, best: 3 })
  })
  it('resets after a missed week', () => {
    expect(weeklyStreak(ws, 2, '2026-11-24')).toEqual({ current: 0, best: 3 })
  })
  it('depends on the goal', () => {
    expect(weeklyStreak(ws, 3, '2026-11-17')).toEqual({ current: 0, best: 1 })
    expect(weeklyStreak(ws, 1, '2026-11-17')).toEqual({ current: 6, best: 6 })
    expect(weeklyStreak([], 3, '2026-11-17')).toEqual({ current: 0, best: 0 })
  })
})

describe('recentWeeks / goal', () => {
  beforeEach(() => localStorage.clear())
  it('lists the last n weeks oldest first, ending this week', () => {
    const r = recentWeeks([workout('2026-11-24', [])], '2026-11-26', 3)
    expect(r.map((w) => [w.start, w.days])).toEqual([
      ['2026-11-09', 0],
      ['2026-11-16', 0],
      ['2026-11-23', 1],
    ])
  })
  it('remembers the weekly goal (1–7, default 3)', () => {
    expect(readWeeklyGoal()).toBe(3)
    saveWeeklyGoal(5)
    expect(readWeeklyGoal()).toBe(5)
    localStorage.setItem('fitness-tracker:weekly-goal', '9')
    expect(readWeeklyGoal()).toBe(3)
  })
})
