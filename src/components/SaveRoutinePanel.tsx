import { useState } from 'react'
import { exerciseLabel } from '../lib/equipment'
import { validateRoutine } from '../lib/routines'
import { exerciseKey } from '../lib/stats'
import type { Routine, RoutineExercise, RoutineInput } from '../lib/types'
import { DayPicker } from './DayPicker'

interface Props {
  exercises: RoutineExercise[]
  defaultName: string
  defaultDays: number[]
  /** The saved routine these exercises came from, if any: offered as "Update" (replace it) or "Save as new". */
  source?: Routine
  /**
   * Resolves true once saved (false if the user backed out). `replaceId` is the routine to overwrite: its old
   * exercises are deleted and replaced.
   */
  onSave: (input: RoutineInput, replaceId?: string) => Promise<boolean>
  onCancel: () => void
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Inline panel that names a list of exercises and saves it as a routine (or updates the one it came from). */
export function SaveRoutinePanel({ exercises, defaultName, defaultDays, source, onSave, onCancel }: Props) {
  const [name, setName] = useState(source?.name ?? defaultName)
  const [days, setDays] = useState(source?.days ?? defaultDays)
  const [errors, setErrors] = useState<string[]>([])

  const checked = () => {
    const input = { name: name.trim(), days, exercises }
    const problems = validateRoutine(input)
    setErrors(problems)
    return problems.length ? null : input
  }

  const saveNew = async () => {
    const input = checked()
    if (!input) return
    if (source && exerciseKey(input.name) === exerciseKey(source.name)) {
      setErrors([`Give the new routine a different name, or use Update to replace "${source.name}".`])
      return
    }
    await onSave(input)
  }

  const update = async () => {
    const input = checked()
    if (!input || !source) return
    const ok = confirm(
      `Replace your saved routine "${source.name}"? Its previous ${plural(source.exercises.length, 'exercise')} will be ` +
        `deleted and replaced with these ${input.exercises.length}.`,
    )
    if (ok) await onSave(input, source.id)
  }

  return (
    <div className="card save-routine" role="group" aria-label="Save as routine">
      <h3>Save as routine</h3>
      <label className="field">
        Routine name
        <input value={name} placeholder="e.g. Push day" onChange={(e) => setName(e.target.value)} />
      </label>
      <DayPicker value={days} onChange={setDays} />
      <p className="muted">
        {exercises.length ? exercises.map((e) => exerciseLabel(e.name, e.equipment)).join(', ') : 'No exercises named yet.'}
      </p>
      <p className="muted">Only the exercises are saved. Next time, they’re filled in with your latest numbers.</p>
      {errors.length > 0 && (
        <ul className="errors" role="alert">
          {errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}
      {source ? (
        <div className="confirm-actions">
          <button type="button" className="primary" onClick={update}>
            Update “{source.name}”
          </button>
          <button type="button" className="secondary" onClick={saveNew}>
            Save as new
          </button>
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="actions">
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={saveNew}>
            Save routine
          </button>
        </div>
      )}
    </div>
  )
}
