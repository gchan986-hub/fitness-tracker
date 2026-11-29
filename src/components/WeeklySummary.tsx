import { formatSessionLength } from '../lib/session'
import type { Units, Workout } from '../lib/types'
import { formatDistance, fromKg } from '../lib/units'
import { addDays, recentWeeks, weekStart, weekStats, weeklyStreak } from '../lib/weekly'

interface Props {
  workouts: Workout[]
  units: Units
  goal: number
  onGoalChange: (n: number) => void
  today: string
}

const shortDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** This week vs last week, the weekly-goal streak, and the last 8 weeks at a glance. */
export function WeeklySummary({ workouts, units, goal, onGoalChange, today }: Props) {
  const start = weekStart(today)
  const now = weekStats(workouts, start)
  const last = weekStats(workouts, addDays(start, -7))
  const streak = weeklyStreak(workouts, goal, today)
  const weeks = recentWeeks(workouts, today, 8)
  // Scale bars to the busiest week (at least one above the goal) so they use the available height.
  const scale = Math.max(goal + 1, ...weeks.map((w) => w.days))

  const volume = (kg: number) => (kg ? `${Math.round(fromKg(kg, units.weight)).toLocaleString()} ${units.weight}` : '—')
  const distance = (km: number) => (km ? formatDistance(km, units.distance) : '—')
  const time = (sec: number) => (sec ? formatSessionLength(sec) : '—')
  const stats = [
    { label: 'Days trained', value: `${now.days} / ${goal}`, last: String(last.days) },
    { label: 'Workout time', value: time(now.durationSec), last: time(last.durationSec) },
    { label: 'Weights volume', value: volume(now.volumeKg), last: volume(last.volumeKg) },
    { label: 'Cardio distance', value: distance(now.distanceKm), last: distance(last.distanceKm) },
  ]

  return (
    <div className="card weekly" aria-label="Weekly summary" role="region">
      <div className="weekly-head">
        <h3>This week</h3>
        <span className="muted">
          {shortDate(start)} – {shortDate(addDays(start, 6))}
        </span>
      </div>
      <dl className="weekly-stats">
        {stats.map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd>{s.value}</dd>
            <dd className="muted">Last week {s.last}</dd>
          </div>
        ))}
      </dl>

      <p className="streak">
        {streak.current > 0 ? (
          <strong>🔥 {plural(streak.current, 'week')} in a row</strong>
        ) : (
          <span>Train {plural(goal, 'day')} this week to start a streak.</span>
        )}
        {streak.best > 0 && <span className="muted"> · Best {plural(streak.best, 'week')}</span>}
      </p>

      <div className="week-bars" role="list" aria-label="Last 8 weeks">
        {weeks.map((w) => {
          const met = w.days >= goal
          return (
            <div
              key={w.start}
              role="listitem"
              className={['week-bar', met && 'met', w.start === start && 'current'].filter(Boolean).join(' ')}
              aria-label={`Week of ${shortDate(w.start)}: ${plural(w.days, 'day')}${met ? ', goal met' : ''}`}
            >
              <span className="week-count">{w.days || ''}</span>
              <span className="week-track">
                <span className="week-fill" style={{ height: `${(w.days / scale) * 100}%` }} />
                <span className="week-goal" style={{ bottom: `calc(${(goal / scale) * 100}% - 1px)` }} />
              </span>
              <span className="week-label">{shortDate(w.start).replace(/\s/, ' ')}</span>
            </div>
          )
        })}
      </div>

      <label className="weekly-goal">
        Weekly goal
        <select value={goal} onChange={(e) => onGoalChange(Number(e.target.value))}>
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <option key={n} value={n}>
              {plural(n, 'day')} a week
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
