import { useState } from 'react'
import { formatDate, todayLocal } from '../lib/id'
import { CalendarView } from './CalendarView'
import { WeeklySummary } from './WeeklySummary'
import { findRoutineByName, routineExercisesFrom, weekdayOf } from '../lib/routines'
import { formatSessionLength } from '../lib/session'
import { exerciseLabel } from '../lib/equipment'
import { equipmentOf, isCardio, sortByDateDesc, workoutDistanceKm, workoutVolume } from '../lib/stats'
import type { ExerciseEntry, Routine, RoutineInput, Units, Workout } from '../lib/types'
import { formatDistance, formatDuration, formatPace, formatWeight } from '../lib/units'
import { formatIncrease } from '../lib/progression'
import { SaveRoutinePanel } from './SaveRoutinePanel'

interface Props {
  workouts: Workout[]
  units: Units
  onEdit: (w: Workout) => void
  onDelete: (w: Workout) => void
  onSaveRoutine: (input: RoutineInput, replaceId?: string) => Promise<boolean>
  routines: Routine[]
  weeklyGoal: number
  onWeeklyGoalChange: (n: number) => void
}

function describe(ex: ExerciseEntry, units: Units): string {
  if (!isCardio(ex)) {
    const bodyweight = equipmentOf(ex) === 'bodyweight'
    return ex.sets
      .map((s) =>
        bodyweight
          ? s.weightKg > 0
            ? `${s.reps} × +${formatWeight(s.weightKg, units.weight)}`
            : `${s.reps} reps`
          : `${s.reps}×${formatWeight(s.weightKg, units.weight)}`,
      )
      .join(', ')
  }
  const time = formatDuration(ex.durationSec)
  if (!ex.distanceKm) return time
  return `${formatDistance(ex.distanceKm, units.distance)} in ${time} (${formatPace(ex.durationSec / ex.distanceKm, units.distance)})`
}

function summary(w: Workout, units: Units): string {
  const parts: string[] = []
  if (w.durationSec) parts.push(formatSessionLength(w.durationSec))
  const vol = workoutVolume(w)
  const dist = workoutDistanceKm(w)
  if (vol > 0) parts.push(`${formatWeight(vol, units.weight)} volume`)
  if (dist > 0) parts.push(formatDistance(dist, units.distance))
  return parts.join(' · ')
}

type View = 'calendar' | 'list'
const VIEW_KEY = 'fitness-tracker:history-view'
function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'calendar'
  } catch {
    return 'calendar'
  }
}

export function History({ workouts, units, onEdit, onDelete, onSaveRoutine, routines, weeklyGoal, onWeeklyGoalChange }: Props) {
  const [savingFrom, setSavingFrom] = useState<string>()
  const today = todayLocal()
  const [view, setViewState] = useState<View>(readView)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [selected, setSelected] = useState<string | null>(today)
  const setView = (v: View) => {
    setViewState(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      /* preference just won't persist */
    }
  }
  const card = (w: Workout) => (
      <li key={w.id} className="card">
        <div className="history-head">
          <h3>
            {formatDate(w.date)}
            {w.routineName && <span className="tag routine-tag">{w.routineName}</span>}
          </h3>
          <span className="muted">{summary(w, units)}</span>
        </div>
        <ul className="history-exercises">
          {w.exercises.map((ex, i) => (
            <li key={i}>
              <strong>{isCardio(ex) ? ex.name : exerciseLabel(ex.name, equipmentOf(ex))}</strong>{' '}
              <span className="muted">{describe(ex, units)}</span>
              {!isCardio(ex) && ex.nextIncreaseKg ? (
                <span className="tag next-plan">Next: {formatIncrease(ex.nextIncreaseKg, units.weight)}</span>
              ) : null}
            </li>
          ))}
        </ul>
        {w.notes && <p className="notes">{w.notes}</p>}
        {savingFrom === w.id && (
          <SaveRoutinePanel
            exercises={routineExercisesFrom(w.exercises)}
            defaultName={w.routineName ?? ''}
            defaultDays={[weekdayOf(w.date)]}
            source={w.routineName ? findRoutineByName(routines, w.routineName) : undefined}
            onCancel={() => setSavingFrom(undefined)}
            onSave={async (input, replaceId) => {
              const saved = await onSaveRoutine(input, replaceId)
              if (saved) setSavingFrom(undefined)
              return saved
            }}
          />
        )}
        <div className="actions">
          {savingFrom !== w.id && (
            <button type="button" className="secondary push-left" onClick={() => setSavingFrom(w.id)}>
              Save as routine
            </button>
          )}
          <button type="button" className="secondary" onClick={() => onEdit(w)}>
            Edit
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (confirm(`Delete the workout from ${formatDate(w.date)}?`)) onDelete(w)
            }}
          >
            Delete
          </button>
        </div>
      </li>
  )

  if (workouts.length === 0) {
    return <p className="empty">No workouts yet. Log your first one on the Log tab.</p>
  }
  const dayWorkouts = selected ? sortByDateDesc(workouts.filter((w) => w.date === selected)) : []
  return (
    <section>
      <div className="section-head">
        <h2>History</h2>
        <div className="view-switch" role="group" aria-label="History view">
          <button type="button" aria-pressed={view === 'calendar'} onClick={() => setView('calendar')}>
            Calendar
          </button>
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>
            List
          </button>
        </div>
      </div>
      <WeeklySummary workouts={workouts} units={units} goal={weeklyGoal} onGoalChange={onWeeklyGoalChange} today={today} />
      {view === 'calendar' ? (
        <>
          <CalendarView
            workouts={workouts}
            month={month}
            onMonthChange={setMonth}
            selected={selected}
            onSelect={setSelected}
            today={today}
          />
          {selected &&
            (dayWorkouts.length ? (
              <ul className="history">{dayWorkouts.map(card)}</ul>
            ) : (
              <p className="muted day-empty">Nothing logged on {formatDate(selected)}.</p>
            ))}
        </>
      ) : (
        <ul className="history">{sortByDateDesc(workouts).map(card)}</ul>
      )}
    </section>
  )
}
