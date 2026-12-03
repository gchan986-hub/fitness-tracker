import { describe, expect, it } from 'vitest'
import { applyPlannedIncrease, formatIncrease } from './progression'
import { KG_PER_LB } from './units'

describe('planned increase', () => {
  it('adds the plan to every set and uses the plan up', () => {
    const { entry, bumpKg } = applyPlannedIncrease({
      name: 'Squat',
      equipment: 'barbell',
      nextIncreaseKg: 2.5,
      sets: [
        { reps: 5, weightKg: 100 },
        { reps: 5, weightKg: 100 },
      ],
    })
    expect(bumpKg).toBe(2.5)
    expect(entry).toEqual({
      name: 'Squat',
      equipment: 'barbell',
      sets: [
        { reps: 5, weightKg: 102.5 },
        { reps: 5, weightKg: 102.5 },
      ],
    })
  })
  it('does nothing without a plan', () => {
    const e = { name: 'Row', sets: [{ reps: 10, weightKg: 50 }] }
    expect(applyPlannedIncrease(e)).toEqual({ entry: e, bumpKg: 0 })
  })
  it('formats in the chosen unit', () => {
    expect(formatIncrease(2.5, 'kg')).toBe('+2.5 kg')
    expect(formatIncrease(5 * KG_PER_LB, 'lb')).toBe('+5 lb')
  })
})
