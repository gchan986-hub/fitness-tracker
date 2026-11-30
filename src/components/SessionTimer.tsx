import { useEffect, useState } from 'react'
import { sessionElapsedSec, type SessionTime } from '../lib/session'
import { formatDuration } from '../lib/units'

interface Props {
  session: SessionTime
  /** "Record whole workout" mode: nothing starts the timer automatically, so make Start stand out. */
  prominent?: boolean
  onStart: () => void
  onStop: () => void
  onResume: () => void
  onReset: () => void
}

/** Elapsed time for the whole workout, shown at the top of the Log screen. */
export function SessionTimer({ session, prominent, onStart, onStop, onResume, onReset }: Props) {
  const [now, setNow] = useState(() => Date.now())
  const running = session.startedAt !== null && session.stoppedAt === null
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])

  if (session.startedAt === null) {
    return (
      <div className={prominent ? 'session-timer idle prominent' : 'session-timer idle'}>
        <span className="muted">
          {prominent ? 'Tap Start when you begin your workout.' : 'Workout timer starts when you tick your first set.'}
        </span>
        <button type="button" className={prominent ? 'primary' : 'secondary'} onClick={onStart}>
          {prominent ? 'Start workout' : 'Start now'}
        </button>
      </div>
    )
  }
  const stopped = session.stoppedAt !== null
  const reset = () => {
    if (confirm('Reset the workout timer?')) onReset()
  }
  return (
    <div className={stopped ? 'session-timer stopped' : 'session-timer'} role="timer" aria-label="Workout time">
      <span>
        <span className="muted">Workout time </span>
        <strong>{formatDuration(sessionElapsedSec(session, Math.max(now, session.startedAt)))}</strong>
        {stopped && <span className="muted"> · stopped</span>}
      </span>
      <span className="session-actions">
        {stopped ? (
          <button type="button" className="secondary" onClick={onResume}>
            Resume
          </button>
        ) : (
          <button type="button" className="secondary" onClick={onStop}>
            Stop
          </button>
        )}
        <button type="button" className="secondary" onClick={reset}>
          Reset
        </button>
      </span>
    </div>
  )
}
