import type { StrengthEntry, WeightUnit } from './types'
import { fromKg } from './units'

/** Step sizes offered for "next session", in the user's unit. */
export const INCREMENTS: Record<WeightUnit, number[]> = { kg: [1, 2.5, 5, 10], lb: [2.5, 5, 10, 20] }

/**
 * Last session's entry with its planned increase applied to every set, ready to pre-fill the next session.
 * The plan is used up: the result has no plan of its own.
 */
export function applyPlannedIncrease(e: StrengthEntry): { entry: StrengthEntry; bumpKg: number } {
  const bumpKg = e.nextIncreaseKg ?? 0
  const { nextIncreaseKg: _, ...rest } = e
  void _
  return {
    entry: { ...rest, sets: e.sets.map((s) => ({ ...s, weightKg: s.weightKg + bumpKg })) },
    bumpKg,
  }
}

/** 2.5 kg → "+2.5 kg"; in lb, 2.26796 kg → "+5 lb". */
export function formatIncrease(kg: number, unit: WeightUnit): string {
  return `+${Math.round(fromKg(kg, unit) * 100) / 100} ${unit}`
}
