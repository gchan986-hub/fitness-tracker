import { workoutDistanceKm, workoutVolume } from './stats'
import type { Workout } from './types'

/** Weeks run Monday to Sunday. Dates are local YYYY-MM-DD strings. */

const parse = (d: string) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day)
}
const fmt = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function addDays(date: string, n: number): string {
  const d = parse(date)
  d.setDate(d.getDate() + n)
  return fmt(d)
}

/** The Monday on or before `date`. */
export function weekStart(date: string): string {
  const d = parse(date)
  return addDays(date, -((d.getDay() + 6) % 7))
}

export const DEFAULT_WEEKLY_GOAL = 3

export interface WeekStats {
  start: string
  /** Distinct days with at least one workout. */
  days: number
  workouts: number
  durationSec: number
  volumeKg: number
  distanceKm: number
}

export function weekStats(workouts: Workout[], start: string): WeekStats {
  const end = addDays(start, 6)
  const inWeek = workouts.filter((w) => w.date >= start && w.date <= end)
  return {
    start,
    days: new Set(inWeek.map((w) => w.date)).size,
    workouts: inWeek.length,
    durationSec: inWeek.reduce((n, w) => n + (w.durationSec ?? 0), 0),
    volumeKg: inWeek.reduce((n, w) => n + workoutVolume(w), 0),
    distanceKm: inWeek.reduce((n, w) => n + workoutDistanceKm(w), 0),
  }
}

/** Days trained per week, keyed by the week's Monday. */
function daysByWeek(workouts: Workout[]): Map<string, number> {
  const days = new Map<string, Set<string>>()
  for (const w of workouts) {
    const k = weekStart(w.date)
    days.set(k, (days.get(k) ?? new Set()).add(w.date))
  }
  return new Map([...days].map(([k, v]) => [k, v.size]))
}

/**
 * Weeks in a row that hit the goal (days trained ≥ goal). The current week counts once it's hit; until then it
 * doesn't break the streak. `best` is the longest run ever, including the current one.
 */
export function weeklyStreak(workouts: Workout[], goal: number, today: string): { current: number; best: number } {
  const byWeek = daysByWeek(workouts)
  const met = (wk: string) => (byWeek.get(wk) ?? 0) >= goal
  const thisWeek = weekStart(today)

  let current = 0
  let wk = met(thisWeek) ? thisWeek : addDays(thisWeek, -7)
  while (met(wk)) {
    current++
    wk = addDays(wk, -7)
  }

  let best = current
  const weeks = [...byWeek.keys()].filter((k) => k <= thisWeek).sort()
  if (weeks.length) {
    let run = 0
    for (let k = weeks[0]; k <= thisWeek; k = addDays(k, 7)) {
      run = met(k) ? run + 1 : 0
      best = Math.max(best, run)
    }
  }
  return { current, best }
}

/** The last `n` weeks, oldest first, ending with the current week. */
export function recentWeeks(workouts: Workout[], today: string, n = 8): WeekStats[] {
  const thisWeek = weekStart(today)
  return Array.from({ length: n }, (_, i) => weekStats(workouts, addDays(thisWeek, -7 * (n - 1 - i))))
}

const GOAL_KEY = 'fitness-tracker:weekly-goal'
export function readWeeklyGoal(): number {
  try {
    const n = Number(localStorage.getItem(GOAL_KEY))
    return Number.isInteger(n) && n >= 1 && n <= 7 ? n : DEFAULT_WEEKLY_GOAL
  } catch {
    return DEFAULT_WEEKLY_GOAL
  }
}
export function saveWeeklyGoal(n: number): void {
  try {
    localStorage.setItem(GOAL_KEY, String(n))
  } catch {
    /* preference just won't persist */
  }
}
