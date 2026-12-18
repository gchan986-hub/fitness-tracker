import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { _resetForTests, getProfile, listBodyWeights, listRoutines, saveBodyWeight, saveProfile, saveRoutine, saveWorkout } from './lib/db'
import { cardio, sets, workout } from './test/fixtures'
import { todayLocal } from './lib/id'
import { shiftMonth } from './lib/calendar'
import { addDays, weekStart } from './lib/weekly'

beforeEach(async () => {
  await _resetForTests()
  globalThis.indexedDB = new IDBFactory()
  localStorage.clear()
  localStorage.setItem('fitness-tracker:history-view', 'list') // most tests check the list; the calendar has its own
  vi.restoreAllMocks()
})

type User = ReturnType<typeof userEvent.setup>
const tab = (name: string) => screen.getByRole('button', { name })
const dialog = () => within(screen.getByRole('dialog'))

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Matches a list button for `name`, whatever its equipment ("Add Bench Press · Barbell"). */
const addButton = (name: string) => new RegExp(`^Add ${escape(name)}( · .+)?$`)

/** Taps Save workout and, if asked about unticked sets, counts them as done (most tests don't tick sets). */
async function saveWorkoutNow(user: User) {
  await user.click(screen.getByRole('button', { name: 'Save workout' }))
  const prompt = screen.queryByRole('dialog', { name: /ticked$/ })
  if (prompt) await user.click(within(prompt).getByRole('button', { name: 'Mark them done & save' }))
}

/** Taps "+ Add exercise", searches, and picks the exercise (adding it as new if it isn't listed). */
async function addExercise(user: User, name: string, asNew?: 'weights' | 'cardio') {
  await user.click(await screen.findByRole('button', { name: '+ Add exercise' }))
  await user.type(dialog().getByLabelText('Search exercises'), name)
  await user.click(
    asNew
      ? dialog().getByRole('button', { name: `Add “${name}” as ${asNew}` })
      : dialog().getAllByRole('button', { name: addButton(name) })[0],
  )
}

describe('App', () => {
  it('starts empty and logs a workout picked from the list', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Log workout' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Exercise 1 name')).not.toBeInTheDocument()

    await addExercise(user, 'Bench Press')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Exercise 1 name')).toHaveValue('Bench Press')
    await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
    await user.type(screen.getByLabelText('Exercise 1 set 1 weight'), '80')
    await user.click(screen.getByRole('button', { name: '+ Add set' }))
    expect(screen.getByLabelText('Exercise 1 set 2 weight')).toHaveValue('80')
    await saveWorkoutNow(user)

    expect(await screen.findByText('Workout saved')).toBeInTheDocument()
    expect(screen.queryByLabelText('Exercise 1 name')).not.toBeInTheDocument()

    await user.click(tab('History'))
    expect(await screen.findByText('5×80 kg, 5×80 kg')).toBeInTheDocument()
    expect(screen.getByText('800 kg volume')).toBeInTheDocument()
  })

  it('shows validation errors instead of saving bad input', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Save workout' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Add at least one exercise.')

    await addExercise(user, 'Squat')
    await saveWorkoutNow(user)
    expect(screen.getByRole('alert')).toHaveTextContent(/reps must be a whole number/)
  })

  it('filters the list by body part and searches within it', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'bench press', sets: sets([5, 60]) }, { name: 'Zercher Squat', sets: sets([5, 80]) }]))
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: '+ Add exercise' }))
    const d = dialog()
    const tabs = within(d.getByRole('group', { name: 'Body part' }))
      .getAllByRole('button')
      .map((b) => b.textContent)
    expect(tabs).toEqual(['All', 'Yours', 'Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Full body', 'Cardio'])
    // Browsing "All": your exercises first, then suggestions by body part
    expect(d.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)[0]).toBe('Your exercises')

    await user.click(d.getByRole('button', { name: 'Chest' }))
    const chest = d.getAllByRole('button', { name: /^Add / }).map((b) => b.getAttribute('aria-label'))
    expect(chest[0]).toBe('Add bench press · Barbell') // yours first, recognised as chest
    expect(chest).toContain('Add Chest Fly · Dumbbell')
    expect(chest).not.toContain('Add Squat · Barbell')

    await user.click(d.getByRole('button', { name: 'Yours' }))
    expect(d.getAllByRole('button', { name: /^Add / }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Add bench press · Barbell',
      'Add Zercher Squat',
    ])

    await user.click(d.getByRole('button', { name: 'Arms' }))
    await user.type(d.getByLabelText('Search exercises'), 'curl')
    const arms = within(d.getByRole('region', { name: 'Arms' }))
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'))
    expect(arms).toEqual([
      'Add Bicep Curl · Dumbbell',
      'Add Hammer Curl · Dumbbell',
      'Add Preacher Curl · Barbell',
      'Add Concentration Curl · Dumbbell',
    ])
    // "curl" alone isn't an exercise, so it can also be added as a new one
    expect(d.getByRole('button', { name: 'Add “curl” as weights' })).toBeInTheDocument()
    await user.click(d.getByRole('button', { name: 'Add Hammer Curl · Dumbbell' }))
    expect(screen.getByLabelText('Exercise 1 name')).toHaveValue('Hammer Curl')
  })

  it('adds a new exercise that is not in the list, and closes with Done', async () => {
    const user = userEvent.setup()
    render(<App />)
    await addExercise(user, 'Sled Push', 'weights')
    expect(screen.getByLabelText('Exercise 1 name')).toHaveValue('Sled Push')
    await user.click(screen.getByRole('button', { name: '+ Add exercise' }))
    await user.click(dialog().getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getAllByLabelText(/Exercise \d name/)).toHaveLength(1)
  })

  it('pre-fills last session’s numbers when an exercise is picked', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'Squat', sets: sets([5, 100], [5, 102.5]) }, cardio('Bike', 1800, 15)]))
    const user = userEvent.setup()
    render(<App />)
    await addExercise(user, 'Squat')
    await addExercise(user, 'Bike')
    expect(screen.getByLabelText('Exercise 1 set 2 weight')).toHaveValue('102.5')
    expect(screen.getByRole('group', { name: 'Exercise 2 type' })).toHaveTextContent('Cardio')
    expect(screen.getByLabelText('Exercise 2 distance')).toHaveValue('15')
    expect(screen.getByLabelText('Exercise 2 minutes')).toHaveValue('30')
  })

  it('pre-fills when a card is renamed, leaving the tapped field for typing', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'Squat', sets: sets([5, 100], [5, 100]) }]))
    const user = userEvent.setup()
    render(<App />)
    await addExercise(user, 'Mystery Lift', 'weights')
    const name = screen.getByLabelText('Exercise 1 name')
    await user.clear(name)
    await user.type(name, 'Squat')
    await user.click(screen.getByLabelText('Exercise 1 set 1 reps'))
    await user.keyboard('3')
    expect(screen.getByLabelText('Exercise 1 set 1 reps')).toHaveValue('3')
    expect(screen.getByLabelText('Exercise 1 set 1 reps')).toHaveFocus()
    expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('100')
    expect(screen.getByLabelText('Exercise 1 set 2 reps')).toHaveValue('5')
  })

  it('switches a renamed card to cardio for a built-in cardio name', async () => {
    const user = userEvent.setup()
    render(<App />)
    await addExercise(user, 'Mystery', 'weights')
    const name = screen.getByLabelText('Exercise 1 name')
    await user.clear(name)
    await user.type(name, 'rowing machine')
    await user.tab()
    expect(screen.getByRole('button', { name: 'Cardio' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('edits and deletes a workout from history', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'Row', sets: sets([10, 50]) }]))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'History' }))
    await user.click(await screen.findByRole('button', { name: 'Edit' }))

    const form = within(screen.getByRole('form', { name: 'Edit workout' }))
    // Changing equipment keeps the workout's own numbers
    await user.selectOptions(form.getByLabelText('Exercise 1 equipment'), 'cable')
    expect(form.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('50')
    const reps = form.getByLabelText('Exercise 1 set 1 reps')
    await user.clear(reps)
    await user.type(reps, '12')
    await user.click(form.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('12×50 kg')).toBeInTheDocument()
    expect(screen.getByText('Row · Cable')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/No workouts yet/)).toBeInTheDocument()
  })

  it('shows personal records and switches units', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'Deadlift', sets: sets([5, 140]) }]))
    await saveWorkout(workout('2026-01-08', [{ name: 'Deadlift', sets: sets([3, 150]) }]))
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Progress' }))
    expect(await screen.findByText('150 kg × 3')).toBeInTheDocument()

    await user.click(tab('Settings'))
    await user.click(screen.getByRole('radio', { name: 'lb' }))
    expect(localStorage.getItem('fitness-tracker:unit')).toBe('lb')
    await user.click(tab('Progress'))
    expect(await screen.findByText('330.7 lb × 3')).toBeInTheDocument()
  })

  it('logs cardio with pace and mixes it with weights', async () => {
    const user = userEvent.setup()
    render(<App />)
    await addExercise(user, 'Run')
    await user.type(screen.getByLabelText('Exercise 1 distance'), '5')
    await user.type(screen.getByLabelText('Exercise 1 minutes'), '25')
    expect(screen.getByText('Pace 5:00 /km')).toBeInTheDocument()

    await addExercise(user, 'Squat')
    await user.type(screen.getByLabelText('Exercise 2 set 1 reps'), '5')
    await user.type(screen.getByLabelText('Exercise 2 set 1 weight'), '100')
    await saveWorkoutNow(user)
    expect(await screen.findByText('Workout saved')).toBeInTheDocument()

    await user.click(tab('History'))
    expect(await screen.findByText('5 km in 25:00 (5:00 /km)')).toBeInTheDocument()
    expect(screen.getByText('500 kg volume · 5 km')).toBeInTheDocument()
  })

  it('rejects cardio without a time', async () => {
    const user = userEvent.setup()
    render(<App />)
    await addExercise(user, 'Run')
    await user.type(screen.getByLabelText('Exercise 1 seconds'), '75')
    await saveWorkoutNow(user)
    expect(screen.getByRole('alert')).toHaveTextContent('Run: enter a time')
  })

  it('shows cardio records and switches to miles', async () => {
    await saveWorkout(workout('2026-01-01', [cardio('Run', 1800, 5)]))
    await saveWorkout(workout('2026-01-08', [cardio('Run', 1500, 5)]))
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Progress' }))
    expect(await screen.findByText('5:00 /km')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Pace (lower is faster)' })).toBeInTheDocument()

    await user.click(tab('Settings'))
    await user.click(screen.getByRole('radio', { name: 'mi' }))
    await user.click(tab('Progress'))
    expect(await screen.findByText('8:03 /mi')).toBeInTheDocument()
    expect(screen.getByText('3.11 mi')).toBeInTheDocument()
  })

  it('keeps an in-progress workout when switching tabs', async () => {
    const user = userEvent.setup()
    render(<App />)
    await addExercise(user, 'Deadlift')
    await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
    await user.click(tab('History'))
    await user.click(tab('Log'))
    expect(screen.getByLabelText('Exercise 1 name')).toHaveValue('Deadlift')
    expect(screen.getByLabelText('Exercise 1 set 1 reps')).toHaveValue('5')
  })

  it('saves a session as a routine and recalls it with the latest numbers', async () => {
    const user = userEvent.setup()
    render(<App />)
    const date = await screen.findByLabelText('Date')
    await user.clear(date)
    await user.type(date, '2026-11-23') // a Monday
    await addExercise(user, 'Bench Press')
    await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
    await user.type(screen.getByLabelText('Exercise 1 set 1 weight'), '80')
    await addExercise(user, 'Run')
    await user.type(screen.getByLabelText('Exercise 2 distance'), '3')
    await user.type(screen.getByLabelText('Exercise 2 minutes'), '15')

    await user.click(screen.getByRole('button', { name: 'Save as routine' }))
    const panel = within(screen.getByRole('group', { name: 'Save as routine' }))
    expect(panel.getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(panel.getByRole('button', { name: 'Thursday' }))
    await user.type(panel.getByLabelText('Routine name'), 'Push day')
    await user.click(panel.getByRole('button', { name: 'Save routine' }))
    expect(await screen.findByText('Routine saved')).toBeInTheDocument()
    expect(await listRoutines()).toMatchObject([
      {
        name: 'Push day',
        days: [1, 4],
        exercises: [
          { name: 'Bench Press', kind: 'strength' },
          { name: 'Run', kind: 'cardio' },
        ],
      },
    ])
    await saveWorkoutNow(user)
    expect(await screen.findByText('Workout saved')).toBeInTheDocument()

    // Next session: the routine is suggested for Monday and loads last time's numbers
    await user.clear(screen.getByLabelText('Date'))
    await user.type(screen.getByLabelText('Date'), '2026-11-30')
    await user.click(screen.getByRole('button', { name: 'Push day · Today' }))
    expect(screen.getByLabelText('Exercise 1 name')).toHaveValue('Bench Press')
    expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('80')
    expect(screen.getByLabelText('Exercise 2 distance')).toHaveValue('3')
    expect(screen.getByLabelText('Exercise 2 minutes')).toHaveValue('15')
    await saveWorkoutNow(user)
    await user.click(tab('History'))
    expect(await screen.findAllByText('Push day', { selector: '.routine-tag' })).toHaveLength(2)
  })

  it('asks before replacing exercises already entered', async () => {
    await saveRoutine({
      id: 'r1',
      name: 'Legs',
      days: [],
      exercises: [{ name: 'Squat', kind: 'strength' }],
      createdAt: 'x',
      updatedAt: 'x',
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    render(<App />)
    await addExercise(user, 'Bicep Curl')
    await user.click(screen.getByRole('button', { name: 'Legs' }))
    expect(confirmSpy).toHaveBeenCalled()
    expect(screen.getByLabelText('Exercise 1 name')).toHaveValue('Bicep Curl')
  })

  it('creates, starts, edits and deletes a routine from the Routines tab', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'Squat', sets: sets([5, 120]) }]))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Routines' }))
    expect(screen.getByText(/No routines yet/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '+ New routine' }))
    await user.type(screen.getByLabelText('Routine name'), 'Leg day')
    await user.click(screen.getByRole('button', { name: 'Wednesday' }))
    await user.click(screen.getByRole('button', { name: '+ Add exercises' }))
    // The list stays open in the routine editor so several can be added
    await user.click(dialog().getByRole('button', { name: 'Legs' }))
    await user.click(dialog().getByRole('button', { name: 'Add Squat · Barbell' }))
    await user.click(dialog().getByRole('button', { name: 'Add Lunge · Dumbbell' }))
    expect(dialog().getByRole('button', { name: 'Add Lunge · Dumbbell' })).toHaveTextContent('✓ Added')
    await user.click(dialog().getByRole('button', { name: 'Done' }))
    await user.click(screen.getByRole('button', { name: 'Move Lunge · Dumbbell up' }))
    await user.click(screen.getByRole('button', { name: 'Save routine' }))

    expect(await screen.findByRole('heading', { name: 'Leg day' })).toBeInTheDocument()
    expect(screen.getByText('Lunge · Dumbbell, Squat · Barbell')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Start' }))
    expect(screen.getByLabelText('Exercise 1 name')).toHaveValue('Lunge')
    expect(screen.getByLabelText('Exercise 2 set 1 weight')).toHaveValue('120')
    expect(screen.getByText('Leg day', { selector: 'strong' })).toBeInTheDocument()

    await user.click(tab('Routines'))
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await user.click(screen.getByRole('button', { name: 'Remove Lunge · Dumbbell' }))
    await user.click(screen.getByRole('button', { name: 'Save routine' }))
    expect(await screen.findByText('Squat · Barbell')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/No routines yet/)).toBeInTheDocument()
  })

  it('saves a past workout as a routine from History', async () => {
    await saveWorkout(workout('2026-11-26', [{ name: 'Row', sets: sets([10, 50]) }])) // a Thursday
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'History' }))
    await user.click(screen.getByRole('button', { name: 'Save as routine' }))
    const panel = within(screen.getByRole('group', { name: 'Save as routine' }))
    expect(panel.getByRole('button', { name: 'Thursday' })).toHaveAttribute('aria-pressed', 'true')
    await user.type(panel.getByLabelText('Routine name'), 'Pull')
    await user.click(panel.getByRole('button', { name: 'Save routine' }))
    expect(await screen.findByText('Routine saved')).toBeInTheDocument()
    expect(await listRoutines()).toMatchObject([{ name: 'Pull', days: [4], exercises: [{ name: 'Row' }] }])
  })

  it('logs equipment per weights exercise and keeps numbers separate per equipment', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'Bench Press', sets: sets([5, 80]) }])) // old entry: barbell
    await saveWorkout(workout('2026-01-02', [{ name: 'Bench Press', equipment: 'dumbbell', sets: sets([10, 30]) }]))
    const user = userEvent.setup()
    render(<App />)

    // Your own entries are listed per equipment
    await user.click(await screen.findByRole('button', { name: '+ Add exercise' }))
    await user.click(dialog().getByRole('button', { name: 'Yours' }))
    expect(dialog().getByRole('button', { name: 'Add Bench Press · Barbell' })).toBeInTheDocument()
    await user.click(dialog().getByRole('button', { name: 'Add Bench Press · Dumbbell' }))
    expect(screen.getByLabelText('Exercise 1 equipment')).toHaveValue('dumbbell')
    expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('30')
    expect(screen.getByText('Weight (kg, each)')).toBeInTheDocument()

    // Switching equipment on an untouched card loads that equipment's last numbers
    await addExercise(user, 'Lateral Raise')
    expect(screen.getByLabelText('Exercise 2 equipment')).toHaveValue('dumbbell')
    await user.selectOptions(screen.getByLabelText('Exercise 1 equipment'), 'barbell')
    expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('80')
    await user.selectOptions(screen.getByLabelText('Exercise 2 equipment'), 'cable')
    await user.type(screen.getByLabelText('Exercise 2 set 1 reps'), '12')
    await user.type(screen.getByLabelText('Exercise 2 set 1 weight'), '10')
    await saveWorkoutNow(user)
    expect(await screen.findByText('Workout saved')).toBeInTheDocument()

    await user.click(tab('History'))
    expect(await screen.findByText('Lateral Raise · Cable')).toBeInTheDocument()
    expect(screen.getAllByText('Bench Press · Barbell')).toHaveLength(2)

    await user.click(tab('Progress'))
    const picker = await screen.findByLabelText('Exercise')
    expect(within(picker).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Bench Press · Barbell',
      'Bench Press · Dumbbell',
      'Lateral Raise · Cable',
    ])
  })

  it('shows "added weight" for bodyweight exercises', async () => {
    const user = userEvent.setup()
    render(<App />)
    await addExercise(user, 'Pull-up')
    expect(screen.getByLabelText('Exercise 1 equipment')).toHaveValue('bodyweight')
    expect(screen.getByText('Added (kg)')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '8')
    await user.click(screen.getByRole('button', { name: '+ Add set' }))
    await user.type(screen.getByLabelText('Exercise 1 set 2 weight'), '10')
    await saveWorkoutNow(user)
    await user.click(await screen.findByRole('button', { name: 'History' }))
    expect(await screen.findByText('8 reps, 8 × +10 kg')).toBeInTheDocument()
  })

  it('sets equipment per exercise in the routine editor', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Routines' }))
    await user.click(screen.getByRole('button', { name: '+ New routine' }))
    await user.type(screen.getByLabelText('Routine name'), 'Pull')
    await user.click(screen.getByRole('button', { name: '+ Add exercises' }))
    await user.type(dialog().getByLabelText('Search exercises'), 'face pull')
    await user.click(dialog().getByRole('button', { name: 'Add Face Pull · Cable' }))
    await user.click(dialog().getByRole('button', { name: 'Done' }))
    await user.selectOptions(screen.getByLabelText('Face Pull equipment'), 'band')
    await user.click(screen.getByRole('button', { name: 'Save routine' }))
    expect(await listRoutines()).toMatchObject([
      { name: 'Pull', exercises: [{ name: 'Face Pull', kind: 'strength', equipment: 'band' }] },
    ])
    await user.click(screen.getByRole('button', { name: 'Start' }))
    expect(screen.getByLabelText('Exercise 1 equipment')).toHaveValue('band')
  })

  it('deletes all workouts or all routines from Settings after confirming', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'Row', sets: sets([10, 50]) }]))
    await saveWorkout(workout('2026-01-02', [cardio('Run', 1500, 5)]))
    await saveRoutine({ id: 'r1', name: 'Pull', days: [], exercises: [{ name: 'Row', kind: 'strength' }], createdAt: 'x', updatedAt: 'x' })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Settings' }))

    // Cancelling keeps everything
    await user.click(screen.getByRole('button', { name: 'Delete all workouts (2)' }))
    expect(confirmSpy).toHaveBeenLastCalledWith("Delete all 2 workouts? Your routines are kept. This can't be undone.")
    expect(screen.getByRole('button', { name: 'Delete all workouts (2)' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Delete all workouts (2)' }))
    expect(await screen.findByRole('button', { name: 'Delete all workouts (0)' })).toBeDisabled()
    expect(screen.getByText('Deleted 2 workouts.')).toBeInTheDocument()
    await user.click(tab('History'))
    expect(await screen.findByText(/No workouts yet/)).toBeInTheDocument()
    await user.click(tab('Routines'))
    expect(screen.getByRole('heading', { name: 'Pull' })).toBeInTheDocument()

    await user.click(tab('Settings'))
    await user.click(screen.getByRole('button', { name: 'Delete all routines (1)' }))
    expect(await screen.findByRole('button', { name: 'Delete all routines (0)' })).toBeDisabled()
    expect(await listRoutines()).toEqual([])
  })

  describe('rest timer', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    })
    afterEach(() => vi.useRealTimers())
    const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms))
    const timer = () => screen.queryByRole('timer', { name: 'Rest timer' })

    it('starts when a set is ticked, counts down, adjusts and can be skipped', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await addExercise(user, 'Squat')
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
      expect(timer()).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      expect(screen.getByRole('button', { name: 'Exercise 1 set 1 done' })).toHaveAttribute('aria-pressed', 'true')
      expect(timer()).toHaveTextContent('Rest 1:30')

      await advance(15_000)
      expect(timer()).toHaveTextContent('Rest 1:15')
      await user.click(screen.getByRole('button', { name: '15 seconds more' }))
      expect(timer()).toHaveTextContent(/Rest 1:(30|29)/)
      await user.click(screen.getByRole('button', { name: '15 seconds less' }))
      await user.click(screen.getByRole('button', { name: '15 seconds less' }))
      expect(timer()).toHaveTextContent(/Rest 1:0[01]/)

      // Keeps running on other tabs
      await user.click(tab('History'))
      expect(timer()).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Skip' }))
      expect(timer()).not.toBeInTheDocument()

      // Unticking doesn't start a new rest
      await user.click(tab('Log'))
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      expect(timer()).not.toBeInTheDocument()
    })

    it('says when rest is over, vibrates, then hides', async () => {
      const vibrate = vi.fn()
      Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await addExercise(user, 'Squat')
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      await advance(90_000)
      expect(timer()).toHaveTextContent('Rest over · next set')
      expect(vibrate).toHaveBeenCalledTimes(1)
      await advance(5_000)
      expect(vibrate).toHaveBeenCalledTimes(1)
      await advance(15_000)
      expect(timer()).not.toBeInTheDocument()
    })

    it('uses the rest length chosen in Settings', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Settings' }))
      await user.selectOptions(screen.getByLabelText('Rest between sets'), '60')
      expect(localStorage.getItem('fitness-tracker:rest-sec')).toBe('60')
      await user.click(tab('Log'))
      await addExercise(user, 'Run')
      // Ticking cardio doesn't start a rest
      await user.click(screen.getByRole('button', { name: 'Exercise 1 done' }))
      expect(screen.getByRole('button', { name: 'Exercise 1 done' })).toHaveAttribute('aria-pressed', 'true')
      expect(timer()).not.toBeInTheDocument()
      await addExercise(user, 'Squat')
      await user.click(screen.getByRole('button', { name: '+ Add set' }))
      await user.click(screen.getByRole('button', { name: 'Exercise 2 set 2 done' }))
      expect(timer()).toHaveTextContent('Rest 1:00')
      expect(screen.getByRole('button', { name: 'Exercise 2 set 1 done' })).toHaveAttribute('aria-pressed', 'false')
    })
  })

  describe('per-exercise rest and workout timer', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    })
    afterEach(() => vi.useRealTimers())
    const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms))
    const restTimer = () => screen.queryByRole('timer', { name: 'Rest timer' })

    it('uses and remembers a rest time per exercise', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await addExercise(user, 'Squat')
      await addExercise(user, 'Lateral Raise')
      expect(screen.getByLabelText('Exercise 1 rest')).toHaveDisplayValue('Default (1:30)')
      await user.selectOptions(screen.getByLabelText('Exercise 1 rest'), '180')
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
      await user.type(screen.getByLabelText('Exercise 1 set 1 weight'), '100')
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      expect(restTimer()).toHaveTextContent('Rest 3:00')
      await user.click(screen.getByRole('button', { name: 'Skip' }))
      await user.click(screen.getByRole('button', { name: 'Exercise 2 set 1 done' }))
      expect(restTimer()).toHaveTextContent('Rest 1:30')
      await user.click(screen.getByRole('button', { name: 'Skip' }))
      await user.type(screen.getByLabelText('Exercise 2 set 1 reps'), '12')
      await saveWorkoutNow(user)
      expect(await screen.findByText('Workout saved')).toBeInTheDocument()

      // Next workout: Squat comes back with its 3:00 rest
      await addExercise(user, 'Squat')
      expect(screen.getByLabelText('Exercise 1 rest')).toHaveValue('180')
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      expect(restTimer()).toHaveTextContent('Rest 3:00')
    })

    it('times the workout from the first ticked set and records it in history', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await addExercise(user, 'Squat')
      expect(screen.getByRole('button', { name: 'Start now' })).toBeInTheDocument()
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      expect(screen.getByRole('timer', { name: 'Workout time' })).toHaveTextContent('0:00')

      await advance(25 * 60_000)
      expect(screen.getByRole('timer', { name: 'Workout time' })).toHaveTextContent('25:00')
      // Survives switching tabs
      await user.click(tab('History'))
      await user.click(tab('Log'))
      await advance(20 * 60_000)
      expect(screen.getByRole('timer', { name: 'Workout time' })).toHaveTextContent('45:0')

      await saveWorkoutNow(user)
      expect(await screen.findByText('Workout saved')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Start now' })).toBeInTheDocument()
      await user.click(tab('History'))
      expect(await screen.findByText('45 min', { selector: '.history-head span' })).toBeInTheDocument() // bodyweight-free set at 0 kg: no volume shown
    })

    it('can be started by hand and reset', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Start now' }))
      await advance(65_000)
      expect(screen.getByRole('timer', { name: 'Workout time' })).toHaveTextContent('1:05')
      expect(localStorage.getItem('fitness-tracker:session-start')).not.toBeNull()
      await user.click(screen.getByRole('button', { name: 'Reset' }))
      expect(screen.getByRole('button', { name: 'Start now' })).toBeInTheDocument()
      expect(localStorage.getItem('fitness-tracker:session-start')).toBeNull()
    })
  })

  it('lets you set or fix the duration when editing a workout', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'Row', sets: sets([10, 50]) }]))
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'History' }))
    expect(screen.getByText('500 kg volume')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const form = within(screen.getByRole('form', { name: 'Edit workout' }))
    expect(form.queryByRole('timer')).not.toBeInTheDocument()
    await user.type(form.getByLabelText('Duration (minutes, optional)'), 'abc')
    await user.click(form.getByRole('button', { name: 'Save changes' }))
    expect(form.getByRole('alert')).toHaveTextContent('Duration must be a number of minutes')
    await user.clear(form.getByLabelText('Duration (minutes, optional)'))
    await user.type(form.getByLabelText('Duration (minutes, optional)'), '75')
    await user.click(form.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('1 h 15 min · 500 kg volume')).toBeInTheDocument()
  })

  it('keeps an unsaved workout when the app is closed and reopened', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await addExercise(user, 'Squat')
    await user.selectOptions(screen.getByLabelText('Exercise 1 rest'), '180')
    await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
    await user.type(screen.getByLabelText('Exercise 1 set 1 weight'), '100')
    await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    await addExercise(user, 'Run')
    await user.type(screen.getByLabelText('Exercise 2 minutes'), '10')
    await user.type(screen.getByLabelText('Notes (optional)'), 'felt strong')
    first.unmount() // the phone closes the app

    render(<App />)
    expect(await screen.findByText('Picked up your unsaved workout where you left off.')).toBeInTheDocument()
    expect(screen.getByLabelText('Exercise 1 name')).toHaveValue('Squat')
    expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('100')
    expect(screen.getByLabelText('Exercise 1 rest')).toHaveValue('180')
    expect(screen.getByRole('button', { name: 'Exercise 1 set 1 done' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Exercise 2 minutes')).toHaveValue('10')
    expect(screen.getByLabelText('Notes (optional)')).toHaveValue('felt strong')
    expect(screen.getByRole('timer', { name: 'Workout time' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'OK' }))
    expect(screen.queryByText(/Picked up your unsaved workout/)).not.toBeInTheDocument()
    await saveWorkoutNow(user)
    expect(await screen.findByText('Workout saved')).toBeInTheDocument()
    expect(localStorage.getItem('fitness-tracker:draft')).toBeNull()
  })

  it('lets you discard a restored workout', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    const first = render(<App />)
    await addExercise(user, 'Squat')
    await user.click(screen.getByRole('button', { name: 'Start now' }))
    first.unmount()

    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Discard' }))
    expect(screen.queryByLabelText('Exercise 1 name')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start now' })).toBeInTheDocument()
    expect(localStorage.getItem('fitness-tracker:draft')).toBeNull()
  })

  it('does not show a restore note when there is nothing to restore, or when editing', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'Row', sets: sets([10, 50]) }]))
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Log workout' })
    expect(screen.queryByText(/Picked up your unsaved workout/)).not.toBeInTheDocument()
    await addExercise(user, 'Squat') // in-progress new workout
    await user.click(tab('History'))
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const form = within(screen.getByRole('form', { name: 'Edit workout' }))
    expect(form.queryByText(/Picked up your unsaved workout/)).not.toBeInTheDocument()
    await user.click(form.getByRole('button', { name: 'Save changes' }))
    // The new workout in progress is untouched by editing an old one
    await user.click(tab('Log'))
    expect(screen.getByLabelText('Exercise 1 name')).toHaveValue('Squat')
    expect(JSON.parse(localStorage.getItem('fitness-tracker:draft')!).exercises[0].name).toBe('Squat')
  })

  describe('profile', () => {
    it('welcomes a new user and sets up a profile with height and body weight', async () => {
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Set up profile' }))
      await user.click(screen.getByRole('button', { name: 'Save profile' }))
      expect(screen.getByRole('alert')).toHaveTextContent('Enter a name.')

      await user.type(screen.getByLabelText('Name'), 'Sam')
      await user.type(screen.getByLabelText('Height (cm)'), '175')
      await user.type(screen.getByLabelText('Birth year (optional)'), '2008')
      await user.click(screen.getByRole('button', { name: 'Save profile' }))
      expect(await screen.findByText('Profile saved')).toBeInTheDocument()
      expect(await getProfile()).toMatchObject({ name: 'Sam', heightCm: 175, birthYear: 2008 })
      expect(screen.getByRole('button', { name: 'Profile' })).toHaveTextContent('Sam')

      await user.type(screen.getByLabelText('Weight (kg)'), '70.5')
      await user.click(screen.getByRole('button', { name: 'Log weight' }))
      expect(await screen.findByText('Weight logged')).toBeInTheDocument()
      expect(screen.getByText('70.5 kg', { selector: 'strong' })).toBeInTheDocument()

      await user.click(tab('Log'))
      expect(screen.queryByRole('button', { name: 'Set up profile' })).not.toBeInTheDocument()
    })

    it('uses feet and inches with pounds, and keeps the profile across restarts', async () => {
      localStorage.setItem('fitness-tracker:unit', 'lb')
      const user = userEvent.setup()
      const first = render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Settings' }))
      await user.type(screen.getByLabelText('Name'), 'Dad')
      await user.type(screen.getByLabelText('Height feet'), '5')
      await user.type(screen.getByLabelText('Height inches'), '10')
      await user.click(screen.getByRole('button', { name: 'Save profile' }))
      expect(await screen.findByText('Profile saved')).toBeInTheDocument()
      expect((await getProfile())?.heightCm).toBeCloseTo(177.8, 5)
      await user.type(screen.getByLabelText('Weight (lb)'), '180')
      await user.click(screen.getByRole('button', { name: 'Log weight' }))
      expect((await listBodyWeights())[0].weightKg).toBeCloseTo(81.65, 2)
      first.unmount()

      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Settings' }))
      expect(screen.getByLabelText('Name')).toHaveValue('Dad')
      expect(screen.getByLabelText('Height feet')).toHaveValue('5')
      expect(screen.getByLabelText('Height inches')).toHaveValue('10')
      expect(screen.getByText('180 lb', { selector: 'strong' })).toBeInTheDocument()
    })

    it('charts body weight in Progress', async () => {
      await saveProfile({ name: 'Sam', updatedAt: 'x' })
      await saveBodyWeight({ date: '2026-01-01', weightKg: 72 })
      await saveBodyWeight({ date: '2026-01-15', weightKg: 70.5 })
      await saveBodyWeight({ date: '2026-02-01', weightKg: 71 })
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Progress' }))
      expect(await screen.findByRole('heading', { name: 'Summary' })).toBeInTheDocument()
      expect(screen.getByText('−1 kg')).toBeInTheDocument()
      expect(screen.getByText('70.5 kg')).toBeInTheDocument()
    })

    it('deletes a weigh-in, and the whole profile from Delete data', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      await saveProfile({ name: 'Sam', updatedAt: 'x' })
      await saveBodyWeight({ date: '2026-01-01', weightKg: 72 })
      await saveBodyWeight({ date: '2026-01-15', weightKg: 70.5 })
      await saveWorkout(workout('2026-01-01', [{ name: 'Row', sets: sets([10, 50]) }]))
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Settings' }))
      await user.click(screen.getByRole('button', { name: /Delete weigh-in on .*Jan 15, 2026/ }))
      expect(await screen.findByText('72 kg', { selector: 'strong' })).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Delete profile & weigh-ins' }))
      expect(await screen.findByText('Deleted profile and weigh-ins.')).toBeInTheDocument()
      expect(screen.getByLabelText('Name')).toHaveValue('')
      expect(await listBodyWeights()).toEqual([])
      expect(screen.getByRole('button', { name: 'Delete all workouts (1)' })).toBeInTheDocument()
    })
  })

  describe('rest alert sound', () => {
    /** Records every tone played instead of making sound. */
    let tones: { freq: number; type: string }[]
    class FakeAudioContext {
      state = 'running'
      currentTime = 0
      destination = {}
      resume() {
        return Promise.resolve()
      }
      createBuffer() {
        return {}
      }
      createBufferSource() {
        return { buffer: null, connect: () => {}, start: () => {} }
      }
      createDynamicsCompressor() {
        return { threshold: { value: 0 }, ratio: { value: 0 }, connect: () => {} }
      }
      createGain() {
        const param = { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }
        return { gain: param, connect: (n: unknown) => n }
      }
      createOscillator() {
        const osc = { type: 'sine', frequency: { value: 0 }, connect: (n: unknown) => n, stop: () => {}, start: () => tones.push({ freq: osc.frequency.value, type: osc.type }) }
        return osc
      }
    }

    beforeEach(() => {
      tones = []
      vi.stubGlobal('AudioContext', FakeAudioContext)
      vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    })
    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    })
    /** Moves the clock forward a second at a time, letting the screen update in between like the real app. */
    const advance = async (ms: number) => {
      for (let t = 0; t < ms; t += 1000) await act(() => vi.advanceTimersByTime(Math.min(1000, ms - t)))
    }

    const startRest = async (user: User) => {
      await addExercise(user, 'Squat')
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
    }

    it('plays a gentle ding-dong by default, once, after soft 3-2-1 pips', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await startRest(user)
      await advance(86_000)
      expect(tones).toEqual([])
      await advance(3_000) // 3, 2, 1
      expect(tones).toEqual([
        { freq: 880, type: 'triangle' },
        { freq: 880, type: 'triangle' },
        { freq: 880, type: 'triangle' },
      ])
      await advance(1_000) // rest over
      expect(tones.slice(3)).toEqual([
        { freq: 1175, type: 'triangle' },
        { freq: 880, type: 'triangle' },
      ])
      await advance(15_000)
      expect(tones).toHaveLength(5) // no repeats
    })

    it('Loud plays the brighter chime and repeats twice unless dismissed', async () => {
      localStorage.setItem('fitness-tracker:rest-sound', 'loud')
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await startRest(user)
      await advance(90_000)
      expect(tones.map((t) => t.freq)).toEqual([1047, 1047, 1047, 1319, 1568, 2093])
      expect(tones.slice(3).every((t) => t.type === 'triangle')).toBe(true)
      await advance(4_500)
      expect(tones).toHaveLength(3 + 9)
      await advance(10_000)
      expect(tones).toHaveLength(3 + 9)

      // A new rest, dismissed straight away: the repeats are cancelled
      tones = []
      await user.click(screen.getByRole('button', { name: '+ Add set' }))
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 2 done' }))
      await advance(91_000)
      expect(tones).toHaveLength(6)
      await user.click(screen.getByRole('button', { name: 'Dismiss' }))
      await advance(5_000)
      expect(tones).toHaveLength(6)
    })

    it('Chime plays once; Off is silent; Test sound plays the chosen sound', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Settings' }))
      const select = screen.getByLabelText('Sound when rest is over')
      expect(select).toHaveValue('soft')
      await user.click(screen.getByRole('button', { name: 'Test sound' }))
      expect(tones.map((t) => t.freq)).toEqual([1175, 880])

      tones = []
      await user.selectOptions(select, 'chime')
      expect(localStorage.getItem('fitness-tracker:rest-sound')).toBe('chime')
      await user.click(screen.getByRole('button', { name: 'Test sound' }))
      expect(tones.map((t) => t.freq)).toEqual([1319, 1568, 2093])

      tones = []
      await user.click(tab('Log'))
      await startRest(user)
      await advance(95_000)
      expect(tones.map((t) => t.freq)).toEqual([1047, 1047, 1047, 1319, 1568, 2093])

      tones = []
      await user.click(tab('Settings'))
      await user.selectOptions(screen.getByLabelText('Sound when rest is over'), 'off')
      expect(screen.getByRole('button', { name: 'Test sound' })).toBeDisabled()
      await user.click(tab('Log'))
      await user.click(screen.getByRole('button', { name: '+ Add set' }))
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 2 done' }))
      await advance(95_000)
      expect(tones).toEqual([])
    })
  })

  describe('rest over flash', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    })
    afterEach(() => vi.useRealTimers())
    const advance = async (ms: number) => {
      for (let t = 0; t < ms; t += 1000) await act(() => vi.advanceTimersByTime(Math.min(1000, ms - t)))
    }
    const flash = () => screen.queryByRole('button', { name: 'Rest over. Tap to continue' })

    it('fills the screen when rest is over; tapping it dismisses the timer', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await addExercise(user, 'Squat')
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      await advance(89_000)
      expect(flash()).not.toBeInTheDocument()
      await advance(1_000)
      expect(flash()).toHaveTextContent('REST OVER')
      await user.click(flash()!)
      expect(flash()).not.toBeInTheDocument()
      expect(screen.queryByRole('timer', { name: 'Rest timer' })).not.toBeInTheDocument()
    })

    it('closes by itself after 5 seconds, leaving the small bar', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await addExercise(user, 'Squat')
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      await advance(90_000)
      expect(flash()).toBeInTheDocument()
      await advance(4_000)
      expect(flash()).toBeInTheDocument()
      await advance(1_500)
      expect(flash()).not.toBeInTheDocument()
      expect(screen.getByRole('timer', { name: 'Rest timer' })).toHaveTextContent('Rest over')
    })

    it('still alerts if rest ended while the phone was locked, and says how long ago', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await addExercise(user, 'Squat')
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      await advance(10_000)
      // Phone locked: nothing runs for 2 minutes, then the app wakes up in one go
      await act(() => vi.advanceTimersByTime(120_000))
      expect(flash()).toBeInTheDocument()
      expect(screen.getByRole('timer', { name: 'Rest timer' })).toHaveTextContent(/Rest ended 0:4\d ago/)
      await advance(5_500)
      expect(flash()).not.toBeInTheDocument()
    })

    it('can be turned off in Settings', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Settings' }))
      await user.click(screen.getByRole('checkbox', { name: /Flash the screen/ }))
      expect(localStorage.getItem('fitness-tracker:rest-flash')).toBe('off')
      await user.click(tab('Log'))
      await addExercise(user, 'Squat')
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      await advance(91_000)
      expect(screen.getByRole('timer', { name: 'Rest timer' })).toHaveTextContent('Rest over')
      expect(flash()).not.toBeInTheDocument()
    })
  })

  it('previews the flash from Settings and shows the app version', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Settings' }))
      expect(screen.getByText(/^Version /)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Test flash' }))
      expect(screen.getByRole('button', { name: 'Rest over. Tap to continue' })).toBeInTheDocument()
      await act(() => vi.advanceTimersByTime(5_000))
      expect(screen.queryByRole('button', { name: 'Rest over. Tap to continue' })).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Test flash' }))
      await user.click(screen.getByRole('button', { name: 'Rest over. Tap to continue' }))
      expect(screen.queryByRole('button', { name: 'Rest over. Tap to continue' })).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  describe('history calendar', () => {
    const today = todayLocal()
    const month = today.slice(0, 7)
    const day = (d: number) => `${month}-${String(d).padStart(2, '0')}`
    const dayButton = (re: RegExp) => screen.getByRole('button', { name: re })

    beforeEach(() => localStorage.removeItem('fitness-tracker:history-view'))

    it('shows the month with green/blue dots and lists a tapped day', async () => {
      await saveWorkout(workout(day(2), [{ name: 'Squat', sets: sets([5, 100]) }]))
      await saveWorkout(workout(day(3), [cardio('Run', 1500, 5)]))
      await saveWorkout(workout(day(5), [{ name: 'Bench Press', sets: sets([5, 80]) }, cardio('Bike', 600)]))
      await saveWorkout(workout(`${shiftMonth(month, -1)}-15`, [cardio('Swim', 1800)]))
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'History' }))

      // Calendar is the default view
      expect(screen.getByRole('button', { name: 'Calendar' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByText('3 workouts · 2 with weights · 2 with cardio')).toBeInTheDocument()
      const d2 = dayButton(new RegExp(`${Number(day(2).slice(8))}, \\d{4}: weights$`))
      expect(d2.querySelector('.dot.weights')).not.toBeNull()
      expect(d2.querySelector('.dot.cardio')).toBeNull()
      const d3 = dayButton(/: cardio$/)
      expect(d3.querySelector('.dot.cardio')).not.toBeNull()
      const d5 = dayButton(/: weights and cardio$/)
      expect(d5.querySelectorAll('.dot')).toHaveLength(2)

      await user.click(d5)
      expect(d5).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByText('Bench Press · Barbell')).toBeInTheDocument()
      expect(screen.queryByText('Squat · Barbell')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()

      // Previous month
      await user.click(screen.getByRole('button', { name: 'Previous month' }))
      expect(screen.getByText('1 workout · 0 with weights · 1 with cardio')).toBeInTheDocument()
      await user.click(dayButton(/: cardio$/))
      expect(screen.getByText('Swim')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Next month' }))
      await user.click(screen.getByRole('button', { name: 'Next month' }))
      expect(screen.getByText('No workouts this month')).toBeInTheDocument()
    })

    it('says when a tapped day has nothing, and remembers the chosen view', async () => {
      await saveWorkout(workout('2020-01-01', [{ name: 'Row', sets: sets([10, 50]) }]))
      const user = userEvent.setup()
      const first = render(<App />)
      await user.click(await screen.findByRole('button', { name: 'History' }))
      expect(screen.getByText(/^Nothing logged on /)).toBeInTheDocument() // today is selected by default
      await user.click(screen.getByRole('button', { name: 'List' }))
      expect(screen.getByText('Row')).toBeInTheDocument()
      first.unmount()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'History' }))
      expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true')
    })
  })

  describe('unticked sets when saving', () => {
    const prompt = () => screen.queryByRole('dialog', { name: /ticked$/ })

    async function logSession(user: User) {
      await addExercise(user, 'Squat')
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
      await user.type(screen.getByLabelText('Exercise 1 set 1 weight'), '100')
      await user.click(screen.getByRole('button', { name: '+ Add set' }))
      await user.click(screen.getByRole('button', { name: '+ Add set' }))
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      await user.click(screen.getByRole('button', { name: 'Skip' }))
      await addExercise(user, 'Lateral Raise')
      await user.type(screen.getByLabelText('Exercise 2 set 1 reps'), '12')
      await user.type(screen.getByLabelText('Exercise 2 set 1 weight'), '10')
      await addExercise(user, 'Run')
      await user.type(screen.getByLabelText('Exercise 3 minutes'), '10')
    }

    it('lists unticked sets and can keep logging without saving', async () => {
      const user = userEvent.setup()
      render(<App />)
      await logSession(user)
      await user.click(screen.getByRole('button', { name: 'Save workout' }))
      const d = within(prompt()!)
      expect(d.getByRole('heading')).toHaveTextContent("3 sets and 1 cardio exercise aren't ticked")
      expect(prompt()).toHaveTextContent('Squat · Barbell: sets 2, 3')
      expect(prompt()).toHaveTextContent('Lateral Raise · Dumbbell: set 1')
      expect(prompt()).toHaveTextContent('Run: not ticked')
      await user.click(d.getByRole('button', { name: 'Keep logging' }))
      expect(prompt()).not.toBeInTheDocument()
      expect(screen.queryByText('Workout saved')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Exercise 1 set 3 weight')).toHaveValue('100')
    })

    it('"Mark them done" saves every set', async () => {
      const user = userEvent.setup()
      render(<App />)
      await logSession(user)
      await user.click(screen.getByRole('button', { name: 'Save workout' }))
      await user.click(within(prompt()!).getByRole('button', { name: 'Mark them done & save' }))
      expect(await screen.findByText('Workout saved')).toBeInTheDocument()
      await user.click(tab('History'))
      await user.click(screen.getByRole('button', { name: 'List' }))
      expect(await screen.findByText('5×100 kg, 5×100 kg, 5×100 kg')).toBeInTheDocument()
      expect(screen.getByText('Lateral Raise · Dumbbell')).toBeInTheDocument()
    })

    it('"Discard them" saves only ticked sets and drops untouched exercises', async () => {
      const user = userEvent.setup()
      render(<App />)
      await logSession(user)
      await user.click(screen.getByRole('button', { name: 'Save workout' }))
      await user.click(within(prompt()!).getByRole('button', { name: 'Discard them & save' }))
      expect(await screen.findByText('Workout saved')).toBeInTheDocument()
      await user.click(tab('History'))
      await user.click(screen.getByRole('button', { name: 'List' }))
      expect(await screen.findByText('5×100 kg')).toBeInTheDocument()
      expect(screen.queryByText('Lateral Raise · Dumbbell')).not.toBeInTheDocument()
      expect(screen.queryByText('Run')).not.toBeInTheDocument() // unticked cardio is dropped too
    })

    it('does not ask when every set is ticked, or when editing an old workout', async () => {
      await saveWorkout(workout('2026-01-01', [{ name: 'Row', sets: sets([10, 50]) }]))
      const user = userEvent.setup()
      render(<App />)
      await addExercise(user, 'Squat')
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
      await user.click(screen.getByRole('button', { name: 'Exercise 1 set 1 done' }))
      await user.click(screen.getByRole('button', { name: 'Skip' }))
      await user.click(screen.getByRole('button', { name: 'Save workout' }))
      expect(prompt()).not.toBeInTheDocument()
      expect(await screen.findByText('Workout saved')).toBeInTheDocument()

      await user.click(tab('History'))
      await user.click(screen.getByRole('button', { name: 'List' }))
      await user.click(screen.getAllByRole('button', { name: 'Edit' })[1])
      await user.click(screen.getByRole('button', { name: 'Save changes' }))
      expect(prompt()).not.toBeInTheDocument()
      expect(await screen.findByText('Workout updated')).toBeInTheDocument()
    })
  })

  describe('weekly summary and streaks', () => {
    const mon = weekStart(todayLocal())
    const squat = { name: 'Squat', sets: sets([5, 100]) }

    async function seed() {
      // Two weeks ago and last week: 3 days each. This week so far: 2 days.
      for (const d of [-14, -12, -10, -7, -5, -3]) await saveWorkout(workout(addDays(mon, d), [squat]))
      await saveWorkout(workout(mon, [squat], { durationSec: 3600 }))
      await saveWorkout(workout(addDays(mon, 1), [cardio('Run', 1500, 5)], { durationSec: 1500 }))
    }

    it('summarises this week against last week and counts the streak', async () => {
      await seed()
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'History' }))
      const card = within(screen.getByRole('region', { name: 'Weekly summary' }))
      expect(card.getByText('2 / 3')).toBeInTheDocument()
      expect(card.getByText('Last week 3')).toBeInTheDocument()
      expect(card.getByText('1 h 25 min')).toBeInTheDocument()
      expect(card.getByText('500 kg')).toBeInTheDocument()
      expect(card.getByText('Last week 1,500 kg')).toBeInTheDocument()
      expect(card.getByText('5 km')).toBeInTheDocument()
      // Goal 3: last two weeks hit it; this week (2 days) is still in progress
      expect(card.getByText('🔥 2 weeks in a row')).toBeInTheDocument()
      const bars = card.getAllByRole('listitem')
      expect(bars).toHaveLength(8)
      expect(bars.at(-1)).toHaveAccessibleName(/2 days$/)
      expect(bars.at(-2)).toHaveAccessibleName(/3 days, goal met$/)

      // Lowering the goal to 2 makes this week count too
      await user.selectOptions(card.getByLabelText('Weekly goal'), '2')
      expect(card.getByText('🔥 3 weeks in a row')).toBeInTheDocument()
      expect(localStorage.getItem('fitness-tracker:weekly-goal')).toBe('2')
    })

    it('shows a streak line on the Log screen that opens History', async () => {
      await seed()
      const user = userEvent.setup()
      render(<App />)
      const line = await screen.findByRole('button', { name: 'Weekly progress' })
      expect(line).toHaveTextContent('🔥 2-week streak · 2 of 3 days')
      await user.click(line)
      expect(screen.getByRole('region', { name: 'Weekly summary' })).toBeInTheDocument()
    })

    it('invites you to start a streak, and hides the Log line until something is logged', async () => {
      const user = userEvent.setup()
      const first = render(<App />)
      await screen.findByRole('heading', { name: 'Log workout' })
      expect(screen.queryByRole('button', { name: 'Weekly progress' })).not.toBeInTheDocument()
      first.unmount()
      await saveWorkout(workout('2020-01-06', [squat]))
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'History' }))
      expect(within(screen.getByRole('region', { name: 'Weekly summary' })).getByText('Train 3 days this week to start a streak.')).toBeInTheDocument()
    })
  })

  describe('logging style and workout timer stop', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    })
    afterEach(() => vi.useRealTimers())
    const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms))
    const workoutTime = () => screen.getByRole('timer', { name: 'Workout time' })
    const listHistory = async (user: User) => {
      await user.click(tab('History'))
      await user.click(screen.getByRole('button', { name: 'List' }))
    }

    it('Stop freezes the workout time and Resume carries on', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Start now' }))
      await advance(40 * 60_000)
      await user.click(screen.getByRole('button', { name: 'Stop' }))
      expect(workoutTime()).toHaveTextContent('40:00 · stopped')
      await advance(10 * 60_000)
      expect(workoutTime()).toHaveTextContent('40:00')
      await user.click(screen.getByRole('button', { name: 'Resume' }))
      await advance(5 * 60_000)
      expect(workoutTime()).toHaveTextContent('45:00')
      await user.click(screen.getByRole('button', { name: 'Stop' }))
      await advance(20 * 60_000) // tidying up entries afterwards
      await addExercise(user, 'Squat')
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
      await saveWorkoutNow(user)
      await listHistory(user)
      expect(await screen.findByText('45 min', { selector: '.history-head span' })).toBeInTheDocument()
    })

    it('"Record whole workout" has no ticks and saves every set without asking', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Settings' }))
      await user.click(screen.getByRole('radio', { name: /Record whole workout/ }))
      expect(localStorage.getItem('fitness-tracker:log-style')).toBe('whole')
      await user.click(tab('Log'))
      await user.click(screen.getByRole('button', { name: 'Start workout' }))
      await addExercise(user, 'Squat')
      expect(screen.queryByRole('button', { name: /done$/ })).not.toBeInTheDocument()
      expect(screen.queryByLabelText('Exercise 1 rest')).not.toBeInTheDocument()
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
      await user.type(screen.getByLabelText('Exercise 1 set 1 weight'), '100')
      await user.click(screen.getByRole('button', { name: '+ Add set' }))
      await advance(50 * 60_000)
      await user.click(screen.getByRole('button', { name: 'Stop' }))
      await user.click(screen.getByRole('button', { name: 'Save workout' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(await screen.findByText('Workout saved')).toBeInTheDocument()
      await listHistory(user)
      expect(await screen.findByText('50 min · 1000 kg volume')).toBeInTheDocument()
      expect(screen.getByText('5×100 kg, 5×100 kg')).toBeInTheDocument()
    })

    it('asks how long the workout was if the timer was never started', async () => {
      localStorage.setItem('fitness-tracker:log-style', 'whole')
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<App />)
      await addExercise(user, 'Squat')
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
      await user.click(screen.getByRole('button', { name: 'Save workout' }))
      const prompt = within(screen.getByRole('dialog', { name: 'No workout time recorded' }))
      await user.click(prompt.getByRole('button', { name: 'Keep logging' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Save workout' }))
      const again = within(screen.getByRole('dialog', { name: 'No workout time recorded' }))
      await user.type(again.getByLabelText('Minutes'), '55')
      await user.click(again.getByRole('button', { name: 'Save workout' }))
      expect(await screen.findByText('Workout saved')).toBeInTheDocument()

      // Blank minutes saves without a time
      await addExercise(user, 'Squat')
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '3')
      await user.click(screen.getByRole('button', { name: 'Save workout' }))
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save workout' }))
      expect(await screen.findByText('Workout saved')).toBeInTheDocument()

      await listHistory(user)
      const summaries = [...document.querySelectorAll('.history-head span')].map((e) => e.textContent)
      expect(summaries).toContain('55 min') // 5 reps at 0 kg: no volume to show
      expect(summaries).toContain('') // the one saved without a time
    })
  })

  describe('next session weight increase', () => {
    async function squatSession(user: User, weight = '100') {
      await addExercise(user, 'Squat')
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
      await user.type(screen.getByLabelText('Exercise 1 set 1 weight'), weight)
      await user.click(screen.getByRole('button', { name: '+ Add set' }))
    }

    it('raises the weights next time by the planned amount, once', async () => {
      const user = userEvent.setup()
      render(<App />)
      await squatSession(user)
      const next = screen.getByLabelText('Exercise 1 next session')
      expect(next).toHaveDisplayValue('Same weight')
      expect([...next.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
        'Same weight',
        '+1 kg',
        '+2.5 kg',
        '+5 kg',
        '+10 kg',
      ])
      await user.selectOptions(next, '+2.5 kg')
      await saveWorkoutNow(user)

      // History shows the plan
      await user.click(tab('History'))
      await user.click(screen.getByRole('button', { name: 'List' }))
      expect(await screen.findByText('Next: +2.5 kg')).toBeInTheDocument()

      // Next session: weights already raised, plan back to "Same weight"
      await user.click(tab('Log'))
      await addExercise(user, 'Squat')
      expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('102.5')
      expect(screen.getByLabelText('Exercise 1 set 2 weight')).toHaveValue('102.5')
      expect(screen.getByText('↑ +2.5 kg from last time, as planned')).toBeInTheDocument()
      expect(screen.getByLabelText('Exercise 1 next session')).toHaveDisplayValue('Same weight')
      await saveWorkoutNow(user)

      // The session after that stays at the new weight
      await addExercise(user, 'Squat')
      expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('102.5')
      expect(screen.queryByText(/as planned/)).not.toBeInTheDocument()
    })

    it('can undo the increase on the day', async () => {
      await saveWorkout(workout('2026-01-01', [{ name: 'Squat', nextIncreaseKg: 5, sets: sets([5, 100], [5, 95]) }]))
      const user = userEvent.setup()
      render(<App />)
      await addExercise(user, 'Squat')
      expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('105')
      await user.click(screen.getByRole('button', { name: 'Undo' }))
      expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('100')
      expect(screen.getByLabelText('Exercise 1 set 2 weight')).toHaveValue('95')
      expect(screen.queryByText(/as planned/)).not.toBeInTheDocument()
    })

    it('works in pounds and through routines, and is kept per equipment', async () => {
      localStorage.setItem('fitness-tracker:unit', 'lb')
      await saveWorkout(workout('2026-01-01', [{ name: 'Bench Press', equipment: 'dumbbell', sets: sets([10, 30]) }]))
      await saveRoutine({
        id: 'r1',
        name: 'Push',
        days: [],
        exercises: [{ name: 'Bench Press', kind: 'strength', equipment: 'barbell' }],
        createdAt: 'x',
        updatedAt: 'x',
      })
      const user = userEvent.setup()
      render(<App />)
      await addExercise(user, 'Bench Press')
      await user.selectOptions(screen.getByLabelText('Exercise 1 equipment'), 'barbell')
      await user.type(screen.getByLabelText('Exercise 1 set 1 reps'), '5')
      await user.type(screen.getByLabelText('Exercise 1 set 1 weight'), '185')
      expect([...screen.getByLabelText('Exercise 1 next session').querySelectorAll('option')].map((o) => o.textContent)).toContain('+5 lb')
      await user.selectOptions(screen.getByLabelText('Exercise 1 next session'), '+5 lb')
      await saveWorkoutNow(user)

      await user.click(screen.getByRole('button', { name: 'Push' }))
      expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('190')
      expect(screen.getByText('↑ +5 lb from last time, as planned')).toBeInTheDocument()

      // Dumbbell bench has its own numbers and no plan
      await addExercise(user, 'Bench Press')
      await user.selectOptions(screen.getByLabelText('Exercise 2 equipment'), 'dumbbell')
      expect(screen.getByLabelText('Exercise 2 set 1 weight')).toHaveValue('66.1') // 30 kg, no plan
    })

    it('can be set or changed when editing a past workout', async () => {
      await saveWorkout(workout('2026-01-01', [{ name: 'Row', sets: sets([10, 50]) }]))
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'History' }))
      await user.click(screen.getByRole('button', { name: 'Edit' }))
      const form = within(screen.getByRole('form', { name: 'Edit workout' }))
      await user.selectOptions(form.getByLabelText('Exercise 1 next session'), '+5 kg')
      await user.click(form.getByRole('button', { name: 'Save changes' }))
      expect(await screen.findByText('Next: +5 kg')).toBeInTheDocument()
      await user.click(tab('Log'))
      await addExercise(user, 'Row')
      expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('55')
    })
  })

  it('starts blank when switching to equipment never used for that exercise', async () => {
    await saveWorkout(workout('2026-01-01', [{ name: 'Bench Press', equipment: 'dumbbell', sets: sets([10, 30], [10, 30]) }]))
    const user = userEvent.setup()
    render(<App />)
    await addExercise(user, 'Bench Press')
    expect(screen.getByLabelText('Exercise 1 set 2 weight')).toHaveValue('30')
    await user.selectOptions(screen.getByLabelText('Exercise 1 equipment'), 'barbell')
    expect(screen.getByLabelText('Exercise 1 set 1 weight')).toHaveValue('')
    expect(screen.getByLabelText('Exercise 1 set 1 reps')).toHaveValue('')
    expect(screen.queryByLabelText('Exercise 1 set 2 weight')).not.toBeInTheDocument()
    // and back again brings the dumbbell numbers back
    await user.selectOptions(screen.getByLabelText('Exercise 1 equipment'), 'dumbbell')
    expect(screen.getByLabelText('Exercise 1 set 2 weight')).toHaveValue('30')
  })

  describe('feedback', () => {
    afterEach(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    })

    it('shares the note with app details through the share sheet', async () => {
      const share = vi.fn(() => Promise.resolve())
      Object.defineProperty(navigator, 'share', { value: share, configurable: true })
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'Settings' }))
      const send = screen.getByRole('button', { name: 'Send feedback' })
      expect(send).toBeDisabled()
      await user.type(screen.getByLabelText('Your feedback'), 'Love the calendar')
      await user.click(send)
      expect(share).toHaveBeenCalledTimes(1)
      const { text } = (share.mock.calls[0] as unknown as [{ text: string }])[0]
      expect(text).toMatch(/^Love the calendar\n\n— App info —\nVersion: /)
      expect(text).toContain('Logging style: Tick each set')
      expect(await screen.findByText('Thanks for the feedback!')).toBeInTheDocument()
      expect(screen.getByLabelText('Your feedback')).toHaveValue('')
    })

    it('copies the note when sharing is not available, without app details if unticked', async () => {
      const user = userEvent.setup()
      const writeText = vi.fn(() => Promise.resolve())
      render(<App />)
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
      await user.click(await screen.findByRole('button', { name: 'Settings' }))
      await user.type(screen.getByLabelText('Your feedback'), 'Add a plank timer')
      await user.click(screen.getByRole('checkbox', { name: /Include app version/ }))
      await user.click(screen.getByRole('button', { name: 'Send feedback' }))
      expect(writeText).toHaveBeenCalledWith('Add a plank timer')
      expect(await screen.findByText(/^Copied\./)).toBeInTheDocument()
    })
  })

  describe('overwriting a routine by saving under the same name', () => {
    const monday = {
      id: 'mon',
      name: 'Monday',
      days: [1],
      exercises: [
        { name: 'Bench Press', kind: 'strength' as const, equipment: 'barbell' as const },
        { name: 'Run', kind: 'cardio' as const },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }

    async function changedSession(user: User) {
      await user.click(await screen.findByRole('button', { name: /^Monday/ }))
      await user.click(screen.getByRole('button', { name: 'Remove exercise 2' }))
      await addExercise(user, 'Lateral Raise')
      await user.click(screen.getByRole('button', { name: 'Save as routine' }))
      return within(screen.getByRole('group', { name: 'Save as routine' }))
    }

    it('fills in the routine it came from and replaces it after asking', async () => {
      await saveRoutine(monday)
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
      const user = userEvent.setup()
      render(<App />)
      const panel = await changedSession(user)
      expect(panel.getByLabelText('Routine name')).toHaveValue('Monday')
      expect(panel.getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'true')
      expect(panel.getAllByRole('button').map((b) => b.textContent)).toContain('Save routine')
      expect(panel.queryByRole('button', { name: /Update|Save as new/ })).not.toBeInTheDocument()
      await user.click(panel.getByRole('button', { name: 'Save routine' }))
      expect(confirmSpy).toHaveBeenCalledWith(
        'A routine called "Monday" already exists. Replace it? Its previous 2 exercises will be deleted and replaced with these 2.',
      )
      expect(await screen.findByText('Routine updated')).toBeInTheDocument()
      expect(await listRoutines()).toMatchObject([
        {
          id: 'mon',
          name: 'Monday',
          days: [1],
          exercises: [
            { name: 'Bench Press', kind: 'strength', equipment: 'barbell' },
            { name: 'Lateral Raise', kind: 'strength', equipment: 'dumbbell' },
          ],
        },
      ])
    })

    it('leaves the routine alone if you cancel', async () => {
      await saveRoutine(monday)
      vi.spyOn(window, 'confirm').mockReturnValue(false)
      const user = userEvent.setup()
      render(<App />)
      const panel = await changedSession(user)
      await user.click(panel.getByRole('button', { name: 'Save routine' }))
      expect(await listRoutines()).toEqual([monday])
      expect(screen.getByRole('group', { name: 'Save as routine' })).toBeInTheDocument()
    })

    it('a different name saves a new routine and keeps the original', async () => {
      await saveRoutine(monday)
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
      const user = userEvent.setup()
      render(<App />)
      const panel = await changedSession(user)
      await user.clear(panel.getByLabelText('Routine name'))
      await user.type(panel.getByLabelText('Routine name'), 'Monday light')
      await user.click(panel.getByRole('button', { name: 'Save routine' }))
      expect(await screen.findByText('Routine saved')).toBeInTheDocument()
      expect(confirmSpy).not.toHaveBeenCalled()
      expect((await listRoutines()).map((r) => r.name).sort()).toEqual(['Monday', 'Monday light'])
    })

    it('works the same from History', async () => {
      await saveRoutine(monday)
      await saveWorkout(workout('2026-01-05', [{ name: 'Bench Press', sets: sets([5, 80]) }], { routineName: 'Monday' }))
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      const user = userEvent.setup()
      render(<App />)
      await user.click(await screen.findByRole('button', { name: 'History' }))
      await user.click(screen.getByRole('button', { name: 'Save as routine' }))
      const panel = within(screen.getByRole('group', { name: 'Save as routine' }))
      expect(panel.getByLabelText('Routine name')).toHaveValue('Monday')
      await user.click(panel.getByRole('button', { name: 'Save routine' }))
      expect(await screen.findByText('Routine updated')).toBeInTheDocument()
      expect(await listRoutines()).toMatchObject([
        { id: 'mon', exercises: [{ name: 'Bench Press', kind: 'strength', equipment: 'barbell' }] },
      ])
    })
  })

  describe('ticking cardio', () => {
    it('ticks a cardio exercise, starts the workout timer, and keeps it when discarding unticked sets', async () => {
      const user = userEvent.setup()
      render(<App />)
      await addExercise(user, 'Run')
      await user.type(screen.getByLabelText('Exercise 1 distance'), '5')
      await user.type(screen.getByLabelText('Exercise 1 minutes'), '25')
      expect(screen.getByRole('button', { name: 'Start now' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Exercise 1 done' }))
      expect(screen.getByRole('timer', { name: 'Workout time' })).toBeInTheDocument()
      expect(screen.queryByRole('timer', { name: 'Rest timer' })).not.toBeInTheDocument()

      await addExercise(user, 'Squat')
      await user.type(screen.getByLabelText('Exercise 2 set 1 reps'), '5')
      await user.click(screen.getByRole('button', { name: 'Save workout' }))
      const prompt = within(screen.getByRole('dialog', { name: /ticked$/ }))
      expect(prompt.getByRole('heading')).toHaveTextContent("1 set isn't ticked")
      await user.click(prompt.getByRole('button', { name: 'Discard them & save' }))
      expect(await screen.findByText('Workout saved')).toBeInTheDocument()
      await user.click(tab('History'))
      await user.click(screen.getByRole('button', { name: 'List' }))
      expect(await screen.findByText('5 km in 25:00 (5:00 /km)')).toBeInTheDocument()
      expect(screen.queryByText('Squat · Barbell')).not.toBeInTheDocument()
    })

    it('asks about an unticked cardio exercise on its own, and "Mark them done" keeps it', async () => {
      const user = userEvent.setup()
      render(<App />)
      await addExercise(user, 'Cycling')
      await user.type(screen.getByLabelText('Exercise 1 minutes'), '30')
      await user.click(screen.getByRole('button', { name: 'Save workout' }))
      const prompt = within(screen.getByRole('dialog', { name: /ticked$/ }))
      expect(prompt.getByRole('heading')).toHaveTextContent("1 cardio exercise isn't ticked")
      expect(screen.getByRole('dialog')).toHaveTextContent('Cycling: not ticked')
      await user.click(prompt.getByRole('button', { name: 'Mark them done & save' }))
      expect(await screen.findByText('Workout saved')).toBeInTheDocument()
    })

    it('has no ✓ on cardio when recording a whole workout', async () => {
      localStorage.setItem('fitness-tracker:log-style', 'whole')
      const user = userEvent.setup()
      render(<App />)
      await addExercise(user, 'Run')
      expect(screen.queryByRole('button', { name: 'Exercise 1 done' })).not.toBeInTheDocument()
    })
  })
})
