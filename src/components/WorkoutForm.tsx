import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { newId, todayLocal } from '../lib/id'
import { dedupeExercises, findRoutineByName, sortRoutines, weekdayOf } from '../lib/routines'
import { EQUIPMENT, exerciseLabel, isEquipment } from '../lib/equipment'
import { catalogKey, equipmentOf, exerciseKey, isCardio, kindOf, lastEntryFor, type CatalogItem } from '../lib/stats'
import type { Equipment, ExerciseEntry, ExerciseKind, Routine, RoutineExercise, RoutineInput, Units, Workout } from '../lib/types'
import { formatPace, fromKg, fromKm, toKg, toKm } from '../lib/units'
import { validateWorkout } from '../lib/validate'
import { ExercisePicker } from './ExercisePicker'
import { SessionTimer } from './SessionTimer'
import {
  NO_SESSION,
  readSession,
  resumeSession,
  saveSession,
  sessionElapsedSec,
  startSession,
  stopSession,
  type SessionTime,
} from '../lib/session'
import { REST_OPTIONS } from '../lib/rest'
import { applyPlannedIncrease, formatIncrease, INCREMENTS } from '../lib/progression'
import { clearDraft, readDraft, saveDraft } from '../lib/draft'
import { formatDuration } from '../lib/units'
import { SaveRoutinePanel } from './SaveRoutinePanel'

interface SetDraft {
  key: string
  reps: string
  weight: string
  /** Ticked off during the session (not saved). */
  done?: boolean
}
interface ExerciseDraft {
  key: string
  kind: ExerciseKind
  name: string
  /** Weights only. */
  equipment?: Equipment
  /** Weights only: rest between sets for this exercise; undefined = default. */
  restSec?: number
  /** True once you've typed numbers in this card; until then it may be re-filled from history. */
  edited?: boolean
  /** Cardio only, not saved: ticked off as done during the session. */
  cardioDone?: boolean
  /** Weights only: planned increase for next session (kg). */
  nextIncKg?: number
  /** Weights only, not saved: increase applied when pre-filling from last time's plan (kg). */
  bumpedKg?: number
  sets: SetDraft[]
  distance: string
  minutes: string
  seconds: string
}

const blankSet = (): SetDraft => ({ key: newId(), reps: '', weight: '' })
const blankExercise = (kind: ExerciseKind = 'strength'): ExerciseDraft => ({
  key: newId(),
  kind,
  name: '',
  sets: [blankSet()],
  distance: '',
  minutes: '',
  seconds: '',
})
const round = (n: number, dp = 1) => String(Math.round(n * 10 ** dp) / 10 ** dp)
/** Accepts "7,5" as well as "7.5"; blank or junk becomes NaN. */
const num = (s: string) => (s.trim() === '' ? NaN : Number(s.trim().replace(',', '.')))

function entryToDraft(ex: ExerciseEntry, units: Units): ExerciseDraft {
  const base: ExerciseDraft = { ...blankExercise(kindOf(ex)), name: ex.name }
  if (isCardio(ex)) {
    return {
      ...base,
      distance: ex.distanceKm === undefined ? '' : round(fromKm(ex.distanceKm, units.distance), 2),
      minutes: String(Math.floor(ex.durationSec / 60)),
      seconds: ex.durationSec % 60 ? String(Math.round(ex.durationSec % 60)) : '',
    }
  }
  return {
    ...base,
    equipment: equipmentOf(ex),
    ...(ex.restSec ? { restSec: ex.restSec } : {}),
    ...(ex.nextIncreaseKg ? { nextIncKg: ex.nextIncreaseKg } : {}),
    sets: ex.sets.map((s) => ({ key: newId(), reps: String(s.reps), weight: round(fromKg(s.weightKg, units.weight)) })),
  }
}

/** Weight column heading: dumbbells are logged per dumbbell, bodyweight as added weight. */
function weightHeading(equipment: Equipment | undefined, unit: string): string {
  if (equipment === 'dumbbell') return `Weight (${unit}, each)`
  if (equipment === 'bodyweight') return `Added (${unit})`
  return `Weight (${unit})`
}

/** Minutes + seconds fields to seconds; NaN if both blank or invalid. */
function draftDuration(d: ExerciseDraft): number {
  if (!d.minutes.trim() && !d.seconds.trim()) return NaN
  const m = d.minutes.trim() ? Number(d.minutes) : 0
  const s = d.seconds.trim() ? Number(d.seconds) : 0
  if (!Number.isInteger(m) || !Number.isInteger(s) || m < 0 || s < 0 || s > 59) return NaN
  return m * 60 + s
}

function draftToEntry(d: ExerciseDraft, units: Units): ExerciseEntry {
  const name = d.name.trim().replace(/\s+/g, ' ')
  if (d.kind === 'cardio') {
    return {
      kind: 'cardio',
      name,
      durationSec: draftDuration(d),
      ...(d.distance.trim() ? { distanceKm: toKm(num(d.distance), units.distance) } : {}),
    }
  }
  return {
    name,
    ...(d.equipment ? { equipment: d.equipment } : {}),
    ...(d.restSec ? { restSec: d.restSec } : {}),
    ...(d.nextIncKg ? { nextIncreaseKg: d.nextIncKg } : {}),
    sets: d.sets.map((s) => ({
      reps: num(s.reps),
      weightKg: s.weight.trim() === '' ? 0 : toKg(num(s.weight), units.weight),
    })),
  }
}

/** A card pre-filled from last session, with last time's planned increase applied (and the plan used up). */
function fromLastTime(last: ExerciseEntry, units: Units): ExerciseDraft {
  if (isCardio(last) || !last.nextIncreaseKg) return entryToDraft(last, units)
  const { entry, bumpKg } = applyPlannedIncrease(last)
  return { ...entryToDraft(entry, units), bumpedKg: bumpKg }
}

/** No numbers typed by you (numbers filled in from last time don't count). */
const isUntouched = (d: ExerciseDraft) => !d.edited

export interface WorkoutFormHandle {
  /** Replaces the form's exercises with a routine's (asks first if something has been entered). */
  loadRoutine: (r: Routine) => void
}

interface Props {
  units: Units
  history: Workout[]
  catalog: CatalogItem[]
  routines: Routine[]
  /** When set, the form edits this workout instead of creating a new one. */
  editing?: Workout
  onSave: (w: Workout) => Promise<void>
  onSaveRoutine: (input: RoutineInput) => Promise<boolean>
  onCancel?: () => void
  /** When given, each set gets a ✓ button that calls this with the exercise's rest (to start the rest timer). */
  onSetDone?: (restSec: number) => void
  /** Rest used for exercises without their own setting. */
  defaultRestSec?: number
  /** "Record whole workout" mode: no ticking; ask for the workout time if the timer wasn't used. */
  wholeWorkout?: boolean
  ref?: Ref<WorkoutFormHandle>
}

export function WorkoutForm({ units, history, catalog, routines, editing, onSave, onSaveRoutine, onCancel, onSetDone, defaultRestSec = 90, wholeWorkout = false, ref }: Props) {
  const listId = useId()
  // A new workout picks up where you left off if the app was closed mid-session.
  const [restored] = useState(() => (editing ? null : readDraft<ExerciseDraft>()))
  const [showRestored, setShowRestored] = useState(!!restored)
  const [date, setDate] = useState(editing?.date ?? restored?.date ?? todayLocal())
  const [notes, setNotes] = useState(editing?.notes ?? restored?.notes ?? '')
  const [exercises, setExercises] = useState<ExerciseDraft[]>(
    editing
      ? editing.exercises.map((ex) => ({ ...entryToDraft(ex, units), edited: true }))
      : (restored?.exercises ?? []),
  )
  const [errors, setErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [routineName, setRoutineName] = useState(editing?.routineName ?? restored?.routineName ?? '')

  // Save the in-progress workout on every change (not when editing a saved one).
  useEffect(() => {
    if (!editing) saveDraft({ date, notes, routineName, exercises })
  }, [editing, date, notes, routineName, exercises])

  const discardDraft = () => {
    if (!confirm('Discard this unsaved workout?')) return
    setExercises([])
    setNotes('')
    setRoutineName('')
    setDate(todayLocal())
    setSession(NO_SESSION)
    setShowRestored(false)
    clearDraft()
  }
  // New workout: live session timer. Editing: duration typed in minutes.
  const [session, setSessionState] = useState<SessionTime>(() => (editing ? NO_SESSION : readSession()))
  const setSession = (next: SessionTime) => {
    setSessionState(next)
    saveSession(next)
  }
  const [durationMin, setDurationMin] = useState(
    editing?.durationSec !== undefined ? String(Math.round(editing.durationSec / 60)) : '',
  )
  const [picking, setPicking] = useState(false)
  const [savingRoutine, setSavingRoutine] = useState(false)
  const day = weekdayOf(date)

  /** A card for a routine/catalog exercise, filled in with last session's numbers when the type matches. */
  const draftFor = (rx: RoutineExercise): ExerciseDraft => {
    const equipment = rx.kind === 'strength' ? rx.equipment : undefined
    const last = lastEntryFor(history, rx.name, equipment)
    if (last && kindOf(last) === rx.kind) return { ...fromLastTime(last, units), name: rx.name, equipment }
    return { ...blankExercise(rx.kind), name: rx.name, equipment }
  }

  /** Changing equipment on a card with no numbers yet fills in what you last did on that equipment. */
  const changeEquipment = (ex: ExerciseDraft, equipment: Equipment | undefined) => {
    if (!isUntouched(ex)) return updateExercise(ex.key, (e) => ({ ...e, equipment }))
    // Numbers you haven't typed yourself came from the old equipment: swap in this equipment's last numbers,
    // or start blank if you've never done it on this equipment.
    const last = ex.name.trim() && equipment ? lastEntryFor(history, ex.name, equipment) : undefined
    updateExercise(ex.key, (e) =>
      last && !isCardio(last)
        ? { ...fromLastTime(last, units), key: e.key, name: e.name, equipment, restSec: e.restSec }
        : { ...e, equipment, bumpedKg: undefined, sets: [{ ...blankSet(), key: e.sets[0]?.key ?? newId() }] },
    )
  }

  const loadRoutine = (r: Routine) => {
    const dirty = exercises.some((x) => x.name.trim() || !isUntouched(x))
    if (dirty && !confirm(`Replace the exercises you've entered with "${r.name}"?`)) return
    setExercises(r.exercises.map(draftFor))
    setRoutineName(r.name)
    setErrors([])
    setPicking(false)
  }
  useImperativeHandle(ref, () => ({ loadRoutine }))

  /** Card to bring into view after the next render (a freshly added exercise). */
  const scrollTo = useRef<string | null>(null)
  useEffect(() => {
    if (!scrollTo.current) return
    document.querySelector(`[data-exercise="${scrollTo.current}"]`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    scrollTo.current = null
  }, [exercises])

  /** Adds a picked exercise to the workout and closes the list. */
  const addFromCatalog = (item: CatalogItem) => {
    const d = draftFor(item)
    scrollTo.current = d.key
    setExercises((xs) => [...xs, d])
    setPicking(false)
  }

  const namedExercises = (): RoutineExercise[] =>
    dedupeExercises(exercises.map((x) => ({ name: x.name, kind: x.kind, equipment: x.equipment })))

  const updateExercise = (key: string, fn: (e: ExerciseDraft) => ExerciseDraft) =>
    setExercises((xs) => xs.map((x) => (x.key === key ? fn(x) : x)))

  /** Steps offered in the user's unit, plus the current plan if it isn't one of them (e.g. after switching units). */
  const incrementOptions = (currentKg?: number) => {
    const steps = INCREMENTS[units.weight]
    const current = currentKg ? Math.round(fromKg(currentKg, units.weight) * 100) / 100 : undefined
    return current && !steps.includes(current) ? [...steps, current].sort((a, b) => a - b) : steps
  }

  /** Takes the planned increase back off the pre-filled weights. */
  const undoBump = (exKey: string) =>
    updateExercise(exKey, (x) => {
      const step = fromKg(x.bumpedKg ?? 0, units.weight)
      return {
        ...x,
        bumpedKg: undefined,
        sets: x.sets.map((s) =>
          s.weight.trim() === '' || Number.isNaN(num(s.weight)) ? s : { ...s, weight: round(num(s.weight) - step) },
        ),
      }
    })

  const updateSet = (exKey: string, setKey: string, patch: Partial<SetDraft>) =>
    updateExercise(exKey, (x) => ({
      ...x,
      edited: true,
      sets: x.sets.map((y) => (y.key === setKey ? { ...y, ...patch } : y)),
    }))

  /**
   * When a known exercise is entered into an empty card, switch to its type and pre-fill last time's numbers.
   * Runs on blur, so `nextFocus` is the field being tapped: that field is left as it is (so typing into it doesn't
   * append to a pre-filled value) and inputs keep their identity (so the keyboard stays open).
   */
  const prefill = (ex: ExerciseDraft, nextFocus: EventTarget | null) => {
    if (!isUntouched(ex) || !ex.name.trim()) return
    const last = lastEntryFor(history, ex.name)
    if (!last) {
      // Never logged: just match the type of a known exercise (e.g. "Swim" switches to cardio).
      const known = catalog.find((c) => exerciseKey(c.name) === exerciseKey(ex.name))
      if (known) updateExercise(ex.key, (e) => ({ ...e, kind: known.kind, equipment: known.equipment }))
      return
    }
    const el = nextFocus instanceof HTMLElement ? nextFocus : null
    const field = el?.closest('[data-exercise]')?.getAttribute('data-exercise') === ex.key ? el?.dataset.field : undefined
    updateExercise(ex.key, (e) => {
      const next: ExerciseDraft = { ...fromLastTime(last, units), key: e.key, name: e.name }
      next.sets = next.sets.map((s, i) => ({ ...s, key: e.sets[i]?.key ?? s.key }))
      if (field === 'distance' || field === 'minutes' || field === 'seconds') next[field] = e[field]
      const m = field?.match(/^(reps|weight):(\d+)$/)
      if (m) {
        const [, prop, idx] = m as unknown as [string, 'reps' | 'weight', string]
        const i = Number(idx)
        if (next.sets[i]) next.sets[i] = { ...next.sets[i], [prop]: e.sets[i]?.[prop] ?? '' }
      }
      return next
    })
  }

  const durationField = (): { durationSec?: number } => {
    if (editing) return durationMin.trim() ? { durationSec: num(durationMin) * 60 } : {}
    return session.startedAt ? { durationSec: sessionElapsedSec(session) } : {}
  }

  /** Weights sets and cardio not ticked off, per exercise (only while logging live, where things can be ticked). */
  const untickedSets = () =>
    !editing && onSetDone
      ? exercises.flatMap((x) => {
          if (x.kind === 'cardio')
            return x.cardioDone ? [] : [{ key: x.key, label: x.name.trim() || 'Unnamed activity', sets: [], cardio: true }]
          const sets = x.sets.flatMap((s, i) => (s.done ? [] : [i + 1]))
          return sets.length ? [{ key: x.key, label: exerciseLabel(x.name.trim() || 'Unnamed exercise', x.equipment), sets }] : []
        })
      : []
  const [askUnticked, setAskUnticked] = useState(false)
  const [askTime, setAskTime] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (untickedSets().length) {
      setAskUnticked(true)
      return
    }
    if (wholeWorkout && !editing && session.startedAt === null && exercises.length > 0) {
      setAskTime(true)
      return
    }
    await saveWith(exercises)
  }

  /** Before saving: count unticked sets and cardio as done, or drop them (and any exercise left with no sets). */
  const resolveUnticked = async (choice: 'done' | 'discard') => {
    const list =
      choice === 'done'
        ? exercises.map((x) =>
            x.kind === 'strength' ? { ...x, sets: x.sets.map((s) => ({ ...s, done: true })) } : { ...x, cardioDone: true },
          )
        : exercises.flatMap((x) => {
            if (x.kind === 'cardio') return x.cardioDone ? [x] : []
            const sets = x.sets.filter((s) => s.done)
            return sets.length ? [{ ...x, sets }] : []
          })
    setAskUnticked(false)
    setExercises(list)
    await saveWith(list)
  }

  /** Saves after asking how long the workout was (blank = no time). */
  const saveWithMinutes = async (minutes: string) => {
    setAskTime(false)
    await saveWith(exercises, minutes.trim() ? num(minutes) * 60 : null)
  }

  /** `durationSec`: null = no duration; undefined = from the workout timer (or the edit field). */
  const saveWith = async (list: ExerciseDraft[], durationSec?: number | null) => {
    const workout: Workout = {
      id: editing?.id ?? newId(),
      createdAt: editing?.createdAt ?? new Date().toISOString(),
      date,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(routineName ? { routineName } : {}),
      ...(durationSec === undefined ? durationField() : durationSec === null ? {} : { durationSec }),
      exercises: list.map((d) => draftToEntry(d, units)),
    }
    const problems = validateWorkout(workout)
    setErrors(problems)
    if (problems.length) return
    setSaving(true)
    try {
      await onSave(workout)
      if (!editing) {
        setExercises([])
        setNotes('')
        setRoutineName('')
        setSession(NO_SESSION)
        setShowRestored(false)
        clearDraft()
        setSavingRoutine(false)
        setPicking(false)
      }
    } catch (err) {
      setErrors([`Could not save: ${(err as Error).message}`])
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="workout-form" onSubmit={submit} noValidate aria-label={editing ? 'Edit workout' : 'Log workout'}>
      <h2>{editing ? 'Edit workout' : 'Log workout'}</h2>
      {showRestored && (
        <div className="restored" role="status">
          <span>Picked up your unsaved workout where you left off.</span>
          <span className="restored-actions">
            <button type="button" className="secondary" onClick={() => setShowRestored(false)}>
              OK
            </button>
            <button type="button" className="danger" onClick={discardDraft}>
              Discard
            </button>
          </span>
        </div>
      )}
      <label className="field">
        Date
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </label>
      {editing ? (
        <label className="field">
          Duration (minutes, optional)
          <input inputMode="numeric" value={durationMin} onChange={(e) => setDurationMin(e.target.value)} />
        </label>
      ) : (
        <SessionTimer
          session={session}
          prominent={wholeWorkout}
          onStart={() => setSession(startSession())}
          onStop={() => setSession(stopSession(session))}
          onResume={() => setSession(resumeSession(session))}
          onReset={() => setSession(NO_SESSION)}
        />
      )}

      {!editing && routines.length > 0 && (
        <div className="routine-picker">
          <span className="muted">Start from a routine</span>
          <div className="chips">
            {sortRoutines(routines, day).map((r) => (
              <button
                key={r.id}
                type="button"
                className={r.days.includes(day) ? 'chip today' : 'chip'}
                onClick={() => loadRoutine(r)}
              >
                {r.name}
                {r.days.includes(day) && (
                  <>
                    {' '}
                    <span className="chip-tag">· Today</span>
                  </>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
      {routineName && (
        <p className="routine-badge">
          <span>
            Routine: <strong>{routineName}</strong>
          </span>
          <button type="button" className="icon-btn" aria-label="Unlink routine" onClick={() => setRoutineName('')}>
            ✕
          </button>
        </p>
      )}

      <datalist id={listId}>
        {[...new Set(catalog.map((c) => c.name))].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {exercises.map((ex, i) => {
        const n = i + 1
        const durationSec = draftDuration(ex)
        const distKm = toKm(num(ex.distance), units.distance)
        const pace = ex.kind === 'cardio' && durationSec > 0 && distKm > 0 ? formatPace(durationSec / distKm, units.distance) : ''
        return (
          <fieldset key={ex.key} className="exercise card" data-exercise={ex.key}>
            <legend className="sr-only">Exercise {n}</legend>
            <div className="kind-toggle" role="group" aria-label={`Exercise ${n} type`}>
              {(['strength', 'cardio'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={ex.kind === k}
                  onClick={() => updateExercise(ex.key, (x) => ({ ...x, kind: k }))}
                >
                  {k === 'strength' ? 'Weights' : 'Cardio'}
                </button>
              ))}
            </div>
            <div className="exercise-head">
              <input
                aria-label={`Exercise ${n} name`}
                placeholder={ex.kind === 'cardio' ? 'Activity, e.g. Run' : 'Exercise, e.g. Bench Press'}
                list={listId}
                value={ex.name}
                autoCapitalize="words"
                onChange={(e) => updateExercise(ex.key, (x) => ({ ...x, name: e.target.value }))}
                onBlur={(e) => prefill(ex, e.relatedTarget)}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove exercise ${n}`}
                onClick={() => setExercises((xs) => xs.filter((x) => x.key !== ex.key))}
              >
                ✕
              </button>
            </div>

            {ex.kind === 'strength' && (
              <div className="card-options">
                <label>
                  <span>Equipment</span>
                  <select
                    aria-label={`Exercise ${n} equipment`}
                    value={ex.equipment ?? ''}
                    onChange={(e) => changeEquipment(ex, isEquipment(e.target.value) ? e.target.value : undefined)}
                  >
                    <option value="">Not set</option>
                    {EQUIPMENT.map((q) => (
                      <option key={q.value} value={q.value}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                </label>
                {onSetDone && (
                  <label>
                    <span>Rest</span>
                    <select
                      aria-label={`Exercise ${n} rest`}
                      value={ex.restSec ?? ''}
                      onChange={(e) =>
                        updateExercise(ex.key, (x) => ({ ...x, restSec: e.target.value ? Number(e.target.value) : undefined }))
                      }
                    >
                      <option value="">Default ({formatDuration(defaultRestSec)})</option>
                      {REST_OPTIONS.map((sec) => (
                        <option key={sec} value={sec}>
                          {formatDuration(sec)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
            {ex.kind === 'cardio' ? (
              <>
                <div className={onSetDone ? 'cardio-row set-head with-done' : 'cardio-row set-head'} aria-hidden>
                  <span>Distance ({units.distance})</span>
                  <span>Min</span>
                  <span>Sec</span>
                  {onSetDone && <span />}
                </div>
                <div
                  className={['cardio-row', onSetDone && 'with-done', ex.cardioDone && 'done'].filter(Boolean).join(' ')}
                >
                  <input
                    aria-label={`Exercise ${n} distance`}
                    data-field="distance"
                    inputMode="decimal"
                    placeholder="optional"
                    value={ex.distance}
                    onChange={(e) => updateExercise(ex.key, (x) => ({ ...x, edited: true, distance: e.target.value }))}
                  />
                  <input
                    aria-label={`Exercise ${n} minutes`}
                    data-field="minutes"
                    inputMode="numeric"
                    value={ex.minutes}
                    onChange={(e) => updateExercise(ex.key, (x) => ({ ...x, edited: true, minutes: e.target.value }))}
                  />
                  <input
                    aria-label={`Exercise ${n} seconds`}
                    data-field="seconds"
                    inputMode="numeric"
                    placeholder="0"
                    value={ex.seconds}
                    onChange={(e) => updateExercise(ex.key, (x) => ({ ...x, edited: true, seconds: e.target.value }))}
                  />
                  {onSetDone && (
                    <button
                      type="button"
                      className="done-btn"
                      aria-label={`Exercise ${n} done`}
                      aria-pressed={!!ex.cardioDone}
                      onClick={() => {
                        updateExercise(ex.key, (x) => ({ ...x, edited: true, cardioDone: !x.cardioDone }))
                        // Starts the workout timer like a ticked set, but no rest timer: that's for between sets.
                        if (!ex.cardioDone && session.startedAt === null) setSession(startSession())
                      }}
                    >
                      ✓
                    </button>
                  )}
                </div>
                {pace && <p className="muted pace">Pace {pace}</p>}
              </>
            ) : (
              <>
                <div className={onSetDone ? 'sets with-done' : 'sets'}>
                  <div className="set-row set-head" aria-hidden>
                    <span>Set</span>
                    <span>Reps</span>
                    <span>{weightHeading(ex.equipment, units.weight)}</span>
                    <span />
                    {onSetDone && <span />}
                  </div>
                  {ex.sets.map((s, j) => (
                    <div className={s.done ? 'set-row done' : 'set-row'} key={s.key}>
                      <span className="set-num">{j + 1}</span>
                      <input
                        aria-label={`Exercise ${n} set ${j + 1} reps`}
                        data-field={`reps:${j}`}
                        inputMode="numeric"
                        value={s.reps}
                        onChange={(e) => updateSet(ex.key, s.key, { reps: e.target.value })}
                      />
                      <input
                        aria-label={`Exercise ${n} set ${j + 1} weight`}
                        data-field={`weight:${j}`}
                        inputMode="decimal"
                        placeholder="0"
                        value={s.weight}
                        onChange={(e) => updateSet(ex.key, s.key, { weight: e.target.value })}
                      />
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Remove exercise ${n} set ${j + 1}`}
                        disabled={ex.sets.length === 1}
                        onClick={() =>
                          updateExercise(ex.key, (x) => ({ ...x, edited: true, sets: x.sets.filter((y) => y.key !== s.key) }))
                        }
                      >
                        ✕
                      </button>
                      {onSetDone && (
                        <button
                          type="button"
                          className="done-btn"
                          aria-label={`Exercise ${n} set ${j + 1} done`}
                          aria-pressed={!!s.done}
                          onClick={() => {
                            updateSet(ex.key, s.key, { done: !s.done })
                            if (s.done) return
                            if (session.startedAt === null) setSession(startSession())
                            onSetDone(ex.restSec ?? defaultRestSec)
                          }}
                        >
                          ✓
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {ex.bumpedKg ? (
                  <p className="bump-note">
                    <span>↑ {formatIncrease(ex.bumpedKg, units.weight)} from last time, as planned</span>
                    <button type="button" className="link-btn" onClick={() => undoBump(ex.key)}>
                      Undo
                    </button>
                  </p>
                ) : null}
                <div className="set-footer">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      updateExercise(ex.key, (x) => {
                        const last = x.sets[x.sets.length - 1]
                        return { ...x, sets: [...x.sets, { ...blankSet(), reps: last?.reps ?? '', weight: last?.weight ?? '' }] }
                      })
                    }
                  >
                    + Add set
                  </button>
                  <label className="next-session">
                    <span>Next session</span>
                    <select
                      aria-label={`Exercise ${n} next session`}
                      value={ex.nextIncKg ? String(Math.round(fromKg(ex.nextIncKg, units.weight) * 100) / 100) : ''}
                      onChange={(e) =>
                        updateExercise(ex.key, (x) => ({
                          ...x,
                          nextIncKg: e.target.value ? toKg(Number(e.target.value), units.weight) : undefined,
                        }))
                      }
                    >
                      <option value="">Same weight</option>
                      {incrementOptions(ex.nextIncKg).map((v) => (
                        <option key={v} value={String(v)}>
                          +{v} {units.weight}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </>
            )}
          </fieldset>
        )
      })}

      {exercises.length === 0 && (
        <p className="empty-log muted">
          {routines.length && !editing ? 'Start from a routine above, or add exercises one by one.' : 'No exercises yet.'}
        </p>
      )}
      <button type="button" className="add-exercise wide" onClick={() => setPicking(true)}>
        + Add exercise
      </button>
      {picking && (
        <ExercisePicker
          title="Add exercise"
          catalog={catalog}
          selected={exercises.map(catalogKey)}
          onPick={addFromCatalog}
          onClose={() => setPicking(false)}
        />
      )}

      <label className="field">
        Notes (optional)
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>

      {errors.length > 0 && (
        <ul className="errors" role="alert">
          {errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}

      {savingRoutine && (
        <SaveRoutinePanel
          exercises={namedExercises()}
          defaultName={routineName}
          defaultDays={day >= 0 ? [day] : []}
          source={routineName ? findRoutineByName(routines, routineName) : undefined}
          onCancel={() => setSavingRoutine(false)}
          onSave={async (input) => {
            const saved = await onSaveRoutine(input)
            if (saved) {
              setSavingRoutine(false)
              setRoutineName(input.name)
            }
            return saved
          }}
        />
      )}

      <div className="actions">
        {!editing && !savingRoutine && (
          <button type="button" className="secondary push-left" onClick={() => setSavingRoutine(true)}>
            Save as routine
          </button>
        )}
        {onCancel && (
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : editing ? 'Save changes' : 'Save workout'}
        </button>
      </div>

      {askTime && <MissingTimePrompt onSave={(m) => void saveWithMinutes(m)} onCancel={() => setAskTime(false)} />}
      {askUnticked && (
        <UntickedPrompt
          items={untickedSets()}
          onDone={() => void resolveUnticked('done')}
          onDiscard={() => void resolveUnticked('discard')}
          onCancel={() => setAskUnticked(false)}
        />
      )}
    </form>
  )
}

interface UntickedProps {
  /** Weights: the unticked set numbers. Cardio: `cardio` and no sets. */
  items: { key: string; label: string; sets: number[]; cardio?: boolean }[]
  onDone: () => void
  onDiscard: () => void
  onCancel: () => void
}

/** "3 sets aren't ticked", "1 cardio exercise isn't ticked", "2 sets and 1 cardio exercise aren't ticked". */
function untickedTitle(sets: number, cardio: number): string {
  const parts = [
    sets ? `${sets} ${sets === 1 ? 'set' : 'sets'}` : '',
    cardio ? `${cardio} cardio ${cardio === 1 ? 'exercise' : 'exercises'}` : '',
  ].filter(Boolean)
  return `${parts.join(' and ')} ${sets + cardio === 1 ? "isn't" : "aren't"} ticked`
}

/** Asks what to do with sets and cardio that weren't ticked off before saving. */
function UntickedPrompt({ items, onDone, onDiscard, onCancel }: UntickedProps) {
  const sets = items.reduce((n, i) => n + i.sets.length, 0)
  const cardio = items.filter((i) => i.cardio).length
  const titleId = useId()
  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div
        className="confirm-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id={titleId}>{untickedTitle(sets, cardio)}</h3>
        <ul className="unticked-list">
          {items.map((i) => (
            <li key={i.key}>
              <strong>{i.label}</strong>:{' '}
              {i.cardio ? 'not ticked' : `${i.sets.length === 1 ? 'set' : 'sets'} ${i.sets.join(', ')}`}
            </li>
          ))}
        </ul>
        <p className="muted">Did you do them and forget to tick, or didn't get to them?</p>
        <div className="confirm-actions">
          <button type="button" className="primary" onClick={onDone}>
            Mark them done &amp; save
          </button>
          <button type="button" className="danger" onClick={onDiscard}>
            Discard them &amp; save
          </button>
          <button type="button" className="secondary" onClick={onCancel}>
            Keep logging
          </button>
        </div>
      </div>
    </div>
  )
}

/** "Record whole workout" mode, saving without having used the timer: ask how long it was. */
function MissingTimePrompt({ onSave, onCancel }: { onSave: (minutes: string) => void; onCancel: () => void }) {
  const [minutes, setMinutes] = useState('')
  const titleId = useId()
  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div className="confirm-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <h3 id={titleId}>No workout time recorded</h3>
        <p className="muted">You didn't start the workout timer. How long was your workout? Leave it blank to save without a time.</p>
        <label className="field">
          Minutes
          <input inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </label>
        <div className="confirm-actions">
          <button type="button" className="primary" onClick={() => onSave(minutes)}>
            Save workout
          </button>
          <button type="button" className="secondary" onClick={onCancel}>
            Keep logging
          </button>
        </div>
      </div>
    </div>
  )
}
