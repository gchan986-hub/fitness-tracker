import { isCardio } from './stats'
import type { Workout } from './types'

/** "2026-11" → weeks (Monday first) of "YYYY-MM-DD" dates, with null for days outside the month. */
export function monthGrid(month: string): (string | null)[][] {
  const [y, m] = month.split('-').map(Number)
  const days = new Date(y, m, 0).getDate()
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7 // Monday = 0
  const cells: (string | null)[] = Array(lead).fill(null)
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`)
  while (cells.length % 7) cells.push(null)
  const weeks: (string | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

export interface DayActivity {
  strength: boolean
  cardio: boolean
}

/** What kind of training happened on each date that has a workout. */
export function activityByDate(workouts: Workout[]): Map<string, DayActivity> {
  const map = new Map<string, DayActivity>()
  for (const w of workouts) {
    const a = map.get(w.date) ?? { strength: false, cardio: false }
    for (const ex of w.exercises) {
      if (isCardio(ex)) a.cardio = true
      else a.strength = true
    }
    map.set(w.date, a)
  }
  return map
}

/** Workouts in a month, and how many included weights / cardio. */
export function monthSummary(workouts: Workout[], month: string): { workouts: number; strength: number; cardio: number } {
  const inMonth = workouts.filter((w) => w.date.startsWith(`${month}-`))
  return {
    workouts: inMonth.length,
    strength: inMonth.filter((w) => w.exercises.some((e) => !isCardio(e))).length,
    cardio: inMonth.filter((w) => w.exercises.some(isCardio)).length,
  }
}
