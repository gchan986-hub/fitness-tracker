import { describe, expect, it } from 'vitest'
import { activityByDate, monthGrid, monthSummary, shiftMonth } from './calendar'
import { cardio, sets, workout } from '../test/fixtures'

describe('monthGrid', () => {
  it('lays out a month Monday-first', () => {
    const weeks = monthGrid('2026-11') // Nov 1, 2026 is a Sunday
    expect(weeks[0]).toEqual([null, null, null, null, null, null, '2026-11-01'])
    expect(weeks[1][0]).toBe('2026-11-02')
    expect(weeks.at(-1)).toEqual(['2026-11-30', null, null, null, null, null, null])
    expect(weeks.flat().filter(Boolean)).toHaveLength(30)
    expect(weeks.every((w) => w.length === 7)).toBe(true)
  })
  it('handles February in a leap year and a month starting on Monday', () => {
    expect(monthGrid('2028-02').flat().filter(Boolean)).toHaveLength(29)
    expect(monthGrid('2027-02')[0][0]).toBe('2027-02-01')
  })
})

describe('shiftMonth', () => {
  it('moves across years', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  })
})

describe('activity', () => {
  const ws = [
    workout('2026-11-02', [{ name: 'Squat', sets: sets([5, 100]) }]),
    workout('2026-11-04', [cardio('Run', 1500, 5)]),
    workout('2026-11-06', [{ name: 'Bench Press', sets: sets([5, 80]) }, cardio('Bike', 600)]),
    workout('2026-11-06', [cardio('Walk', 1200)]),
    workout('2026-12-01', [cardio('Run', 1500, 5)]),
  ]
  it('marks weights and cardio per day', () => {
    const a = activityByDate(ws)
    expect(a.get('2026-11-02')).toEqual({ strength: true, cardio: false })
    expect(a.get('2026-11-04')).toEqual({ strength: false, cardio: true })
    expect(a.get('2026-11-06')).toEqual({ strength: true, cardio: true })
    expect(a.has('2026-11-03')).toBe(false)
  })
  it('summarises a month', () => {
    expect(monthSummary(ws, '2026-11')).toEqual({ workouts: 4, strength: 2, cardio: 3 })
    expect(monthSummary(ws, '2026-10')).toEqual({ workouts: 0, strength: 0, cardio: 0 })
  })
})
