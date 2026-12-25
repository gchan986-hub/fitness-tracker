import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { History } from './components/History'
import { RestTimer } from './components/RestTimer'
import { Routines } from './components/Routines'
import { Settings } from './components/Settings'
import { WorkoutForm, type WorkoutFormHandle } from './components/WorkoutForm'
import {
  deleteBodyWeight,
  deleteRoutine,
  deleteWorkout,
  getProfile,
  listBodyWeights,
  listRoutines,
  listWorkouts,
  saveBodyWeight,
  saveProfile,
  saveRoutine,
  saveWorkout,
} from './lib/db'
import { newId } from './lib/id'
import {
  readRestSec,
  readRestFlash,
  readRestSound,
  readRestState,
  saveRestSec,
  saveRestFlash,
  saveRestSound,
  saveRestState,
  unlockAudio,
  type RestSound,
  type RestState,
} from './lib/rest'
import { findRoutineByName, fullCatalog } from './lib/routines'
import { exerciseCatalog } from './lib/stats'
import { keepScreenAwake } from './lib/awake'
import { useCloud } from './lib/cloud/useCloud'
import { todayLocal } from './lib/id'
import { readWeeklyGoal, saveWeeklyGoal, weekStart, weekStats, weeklyStreak } from './lib/weekly'
import type { BodyWeight, Profile, Routine, RoutineInput, Units, Workout } from './lib/types'

type Tab = 'log' | 'history' | 'progress' | 'routines' | 'settings'
const TABS: { id: Tab; label: string }[] = [
  { id: 'log', label: 'Log' },
  { id: 'history', label: 'History' },
  { id: 'progress', label: 'Progress' },
  { id: 'routines', label: 'Routines' },
  { id: 'settings', label: 'Settings' },
]
const Progress = lazy(() => import('./components/Progress').then((m) => ({ default: m.Progress })))
const WEIGHT_UNIT_KEY = 'fitness-tracker:unit'
const DISTANCE_UNIT_KEY = 'fitness-tracker:distance-unit'

function readUnits(): Units {
  try {
    return {
      weight: localStorage.getItem(WEIGHT_UNIT_KEY) === 'lb' ? 'lb' : 'kg',
      distance: localStorage.getItem(DISTANCE_UNIT_KEY) === 'mi' ? 'mi' : 'km',
    }
  } catch {
    return { weight: 'kg', distance: 'km' }
  }
}

/** "tick": tick each set (starts the rest timer). "whole": enter the whole workout, no ticking. */
export type LogStyle = 'tick' | 'whole'
const LOG_STYLE_KEY = 'fitness-tracker:log-style'
function readLogStyle(): LogStyle {
  try {
    return localStorage.getItem(LOG_STYLE_KEY) === 'whole' ? 'whole' : 'tick'
  } catch {
    return 'tick'
  }
}

const loadAll = () => Promise.all([listWorkouts(), listRoutines(), getProfile(), listBodyWeights()])

export default function App() {
  const [tab, setTab] = useState<Tab>('log')
  const [workouts, setWorkouts] = useState<Workout[]>([])
  const [routines, setRoutines] = useState<Routine[]>([])
  const [profile, setProfile] = useState<Profile>()
  const [bodyWeights, setBodyWeights] = useState<BodyWeight[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [editing, setEditing] = useState<Workout>()
  const [units, setUnits] = useState<Units>(readUnits)
  const [toast, setToast] = useState('')
  const [restSec, setRestSec] = useState(readRestSec)
  const [restSound, setRestSound] = useState(readRestSound)
  const [restFlash, setRestFlash] = useState(readRestFlash)
  const [weeklyGoal, setWeeklyGoal] = useState(readWeeklyGoal)
  const [logStyle, setLogStyle] = useState<LogStyle>(readLogStyle)
  const changeLogStyle = (s: LogStyle) => {
    setLogStyle(s)
    try {
      localStorage.setItem(LOG_STYLE_KEY, s)
    } catch {
      /* preference just won't persist */
    }
  }
  const changeWeeklyGoal = (n: number) => {
    setWeeklyGoal(n)
    saveWeeklyGoal(n)
  }
  const [rest, setRestState] = useState<RestState | null>(() => readRestState())
  const formRef = useRef<WorkoutFormHandle>(null)
  const reload = useCallback(async () => {
    try {
      const [ws, rs, p, bw] = await loadAll()
      setWorkouts(ws)
      setRoutines(rs)
      setProfile(p)
      setBodyWeights(bw)
    } catch (err) {
      setLoadError(`Could not open local storage: ${(err as Error).message}`)
    }
  }, [])
  // Changes from another device arrive in bursts: reload once they settle.
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scheduleReload = useCallback(() => {
    if (reloadTimer.current) clearTimeout(reloadTimer.current)
    reloadTimer.current = setTimeout(() => void reload(), 150)
  }, [reload])
  const cloud = useCloud(scheduleReload)


  useEffect(() => {
    let active = true
    loadAll()
      .then(([ws, rs, p, bw]) => {
        if (!active) return
        setWorkouts(ws)
        setRoutines(rs)
        setProfile(p)
        setBodyWeights(bw)
      })
      .catch((err: Error) => active && setLoadError(`Could not open local storage: ${err.message}`))
      .finally(() => active && setLoaded(true))
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 2500)
    return () => clearTimeout(t)
  }, [toast])

  const logged = useMemo(() => exerciseCatalog(workouts), [workouts])
  const catalog = useMemo(() => fullCatalog(workouts, routines), [workouts, routines])

  const changeUnits = (u: Units) => {
    setUnits(u)
    try {
      localStorage.setItem(WEIGHT_UNIT_KEY, u.weight)
      localStorage.setItem(DISTANCE_UNIT_KEY, u.distance)
    } catch {
      /* preference just won't persist */
    }
  }

  const setRest = useCallback((r: RestState | null) => {
    setRestState(r)
    saveRestState(r)
  }, [])
  const startRest = (sec: number) => {
    unlockAudio()
    keepScreenAwake() // also done by the timer, but iPhone is more willing during the tap
    setRest({ endAt: Date.now() + sec * 1000, totalSec: sec })
  }
  const adjustRest = (delta: number) => {
    if (!rest) return
    const endAt = Math.max(Date.now(), rest.endAt + delta * 1000)
    setRest({ endAt, totalSec: Math.max(rest.totalSec + delta, Math.ceil((endAt - Date.now()) / 1000)) })
  }
  const dismissRest = useCallback(() => setRest(null), [setRest])

  const goTo = (t: Tab) => {
    if (t !== 'log') setEditing(undefined)
    setTab(t)
  }

  const saveNew = async (w: Workout) => {
    await saveWorkout(w)
    await reload()
    setToast('Workout saved')
  }

  const saveEdit = async (w: Workout) => {
    await saveWorkout(w)
    await reload()
    setToast('Workout updated')
    setEditing(undefined)
    setTab('history')
  }

  /**
   * Creates or updates a routine. Saving under the name of another routine replaces that one (after asking).
   * `id` is the routine being edited, if any. Resolves false if the user backs out.
   */
  const saveRoutineInput = async (input: RoutineInput, id?: string): Promise<boolean> => {
    const clash = findRoutineByName(routines, input.name)
    const plural = (n: number) => `${n} exercise${n === 1 ? '' : 's'}`
    if (
      clash &&
      clash.id !== id &&
      !confirm(
        `A routine called "${clash.name}" already exists. Replace it? Its previous ${plural(clash.exercises.length)} ` +
          `will be deleted and replaced with these ${input.exercises.length}.`,
      )
    )
      return false
    const targetId = id ?? clash?.id ?? newId()
    if (id && clash && clash.id !== id) await deleteRoutine(clash.id)
    const existing = routines.find((r) => r.id === targetId)
    const now = new Date().toISOString()
    await saveRoutine({ ...input, id: targetId, createdAt: existing?.createdAt ?? now, updatedAt: now })
    await reload()
    setToast(existing ? 'Routine updated' : 'Routine saved')
    return true
  }

  return (
    <div className={rest ? 'app resting' : 'app'}>
      <header className="topbar">
        <h1>Fitness Tracker</h1>
        {profile && (
          <button type="button" className="profile-chip" onClick={() => goTo('settings')} aria-label="Profile">
            {profile.name}
          </button>
        )}
      </header>
      <main>
        {loadError && (
          <p className="errors" role="alert">
            {loadError}
          </p>
        )}
        {!loaded ? (
          <p className="muted">Loading…</p>
        ) : (
          <>
            {!profile && tab === 'log' && !editing && (
              <div className="card welcome">
                <strong>Welcome!</strong>
                <p className="muted">
                  Set up your profile (name, height and body weight). Everything you log on this phone is kept with it.
                </p>
                <button type="button" className="primary" onClick={() => goTo('settings')}>
                  Set up profile
                </button>
              </div>
            )}
            {/* The new-workout form stays mounted so an in-progress session survives switching tabs. */}
            <div hidden={tab !== 'log' || !!editing}>
              {workouts.length > 0 && <StreakLine workouts={workouts} goal={weeklyGoal} onOpen={() => goTo('history')} />}
              <WorkoutForm
                ref={formRef}
                units={units}
                history={workouts}
                catalog={catalog}
                routines={routines}
                onSave={saveNew}
                onSaveRoutine={saveRoutineInput}
                onSetDone={logStyle === 'tick' ? startRest : undefined}
                defaultRestSec={restSec}
                wholeWorkout={logStyle === 'whole'}
              />
            </div>
            {tab === 'log' && editing && (
              <WorkoutForm
                key={editing.id}
                units={units}
                history={workouts}
                catalog={catalog}
                routines={routines}
                editing={editing}
                onSave={saveEdit}
                onSaveRoutine={saveRoutineInput}
                onCancel={() => {
                  setEditing(undefined)
                  setTab('history')
                }}
              />
            )}
            {tab === 'history' && (
              <History
                workouts={workouts}
                units={units}
                onEdit={(w) => {
                  setEditing(w)
                  setTab('log')
                }}
                onDelete={async (w) => {
                  await deleteWorkout(w.id)
                  await reload()
                  setToast('Workout deleted')
                }}
                onSaveRoutine={saveRoutineInput}
                routines={routines}
                weeklyGoal={weeklyGoal}
                onWeeklyGoalChange={changeWeeklyGoal}
              />
            )}
            {tab === 'progress' && (
              <Suspense fallback={<p className="muted">Loading chart…</p>}>
                <Progress workouts={workouts} catalog={logged} units={units} bodyWeights={bodyWeights} />
              </Suspense>
            )}
            {tab === 'routines' && (
              <Routines
                routines={routines}
                catalog={catalog}
                onSave={saveRoutineInput}
                onStart={(r) => {
                  goTo('log')
                  formRef.current?.loadRoutine(r)
                }}
                onDelete={async (r) => {
                  await deleteRoutine(r.id)
                  await reload()
                  setToast('Routine deleted')
                }}
              />
            )}
            {tab === 'settings' && (
              <Settings
                units={units}
                onUnitsChange={changeUnits}
                onImported={reload}
                workoutCount={workouts.length}
                routineCount={routines.length}
                profile={profile}
                bodyWeights={bodyWeights}
                onSaveProfile={async (p) => {
                  await saveProfile(p)
                  await reload()
                  setToast('Profile saved')
                }}
                onAddWeight={async (b) => {
                  await saveBodyWeight(b)
                  await reload()
                  setToast('Weight logged')
                }}
                cloud={cloud}
                onDeleteWeight={async (b) => {
                  await deleteBodyWeight(b.date)
                  await reload()
                }}
                restSec={restSec}
                onRestSecChange={(sec) => {
                  setRestSec(sec)
                  saveRestSec(sec)
                }}
                restSound={restSound}
                onRestSoundChange={(sound: RestSound) => {
                  setRestSound(sound)
                  saveRestSound(sound)
                  if (sound !== 'off') unlockAudio()
                }}
                logStyle={logStyle}
                onLogStyleChange={changeLogStyle}
                restFlash={restFlash}
                onRestFlashChange={(on) => {
                  setRestFlash(on)
                  saveRestFlash(on)
                }}
              />
            )}
          </>
        )}
      </main>
      {rest && <RestTimer rest={rest} sound={restSound} flash={restFlash} onAdjust={adjustRest} onDismiss={dismissRest} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
{loaded && (
      <nav className="tabbar" aria-label="Sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => goTo(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      )}
    </div>
  )
}

/** One-line weekly progress shown above the Log screen. Tapping it opens the full summary in History. */
function StreakLine({ workouts, goal, onOpen }: { workouts: Workout[]; goal: number; onOpen: () => void }) {
  const today = todayLocal()
  const { current } = weeklyStreak(workouts, goal, today)
  const days = weekStats(workouts, weekStart(today)).days
  const left = Math.max(0, goal - days)
  return (
    <button type="button" className="streak-line" onClick={onOpen} aria-label="Weekly progress">
      {current > 0 ? <strong>🔥 {current}-week streak</strong> : <strong>This week</strong>}
      <span>
        {' '}
        · {days} of {goal} days{left === 0 ? ' ✓' : ''}
      </span>
    </button>
  )
}
