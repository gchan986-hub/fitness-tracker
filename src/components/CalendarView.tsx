import { activityByDate, monthGrid, monthLabel, monthSummary, shiftMonth } from '../lib/calendar'
import { formatDate } from '../lib/id'
import { DAYS } from '../lib/routines'
import type { Workout } from '../lib/types'

interface Props {
  workouts: Workout[]
  month: string
  onMonthChange: (month: string) => void
  selected: string | null
  onSelect: (date: string) => void
  today: string
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Month grid with a green dot for weights and a blue dot for cardio on each day trained. */
export function CalendarView({ workouts, month, onMonthChange, selected, onSelect, today }: Props) {
  const activity = activityByDate(workouts)
  const sum = monthSummary(workouts, month)

  return (
    <div className="calendar card">
      <div className="cal-head">
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => onMonthChange(shiftMonth(month, -1))}>
          ◀
        </button>
        <h3 aria-live="polite">{monthLabel(month)}</h3>
        <button type="button" className="icon-btn" aria-label="Next month" onClick={() => onMonthChange(shiftMonth(month, 1))}>
          ▶
        </button>
      </div>
      <p className="muted cal-summary">
        {sum.workouts === 0
          ? 'No workouts this month'
          : `${plural(sum.workouts, 'workout')} · ${sum.strength} with weights · ${sum.cardio} with cardio`}
      </p>
      <div className="cal-grid" role="group" aria-label={`${monthLabel(month)} calendar`}>
        {DAYS.map((d) => (
          <span key={d.d} className="cal-dow" aria-hidden>
            {d.short.slice(0, 1)}
          </span>
        ))}
        {monthGrid(month)
          .flat()
          .map((date, i) => {
            if (!date) return <span key={`pad-${i}`} />
            const a = activity.get(date)
            const kinds = [a?.strength && 'weights', a?.cardio && 'cardio'].filter(Boolean).join(' and ')
            const classes = ['cal-day', date === today && 'today', date === selected && 'selected', a && 'trained']
            return (
              <button
                key={date}
                type="button"
                className={classes.filter(Boolean).join(' ')}
                aria-label={`${formatDate(date)}${kinds ? `: ${kinds}` : ''}`}
                aria-pressed={date === selected}
                onClick={() => onSelect(date)}
              >
                <span className="cal-num">{Number(date.slice(8))}</span>
                <span className="cal-dots" aria-hidden>
                  {a?.strength && <span className="dot weights" />}
                  {a?.cardio && <span className="dot cardio" />}
                </span>
              </button>
            )
          })}
      </div>
      <p className="cal-legend muted">
        <span className="dot weights" /> Weights <span className="dot cardio" /> Cardio
      </p>
    </div>
  )
}
