import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDocsFromServer,
  initializeFirestore,
  memoryLocalCache,
  setDoc,
} from 'firebase/firestore'
import { afterAll, describe, expect, it } from 'vitest'
import { deleteWorkout, getProfile, listWorkouts, saveProfile, saveWorkout } from '../db'
import { sets, workout } from '../../test/fixtures'
import { firebaseConfig } from './config'
import { _internals, cloudState, createAccount, initCloud, signOut, type CloudState } from './sync'

const HOST = '127.0.0.1'
const email = `tester-${Date.now()}@example.com`
const password = 'secret123'

/** Waits until `check` passes (sync happens in the background). */
async function eventually(check: () => Promise<void> | void, ms = 15_000) {
  const start = Date.now()
  for (;;) {
    try {
      await check()
      return
    } catch (err) {
      if (Date.now() - start > ms) throw err
      await new Promise((r) => setTimeout(r, 200))
    }
  }
}

/** A second device signed in to the same account (or another account), talking to Firestore directly. */
async function otherDevice(name: string, who = email, pw = password) {
  const app = initializeApp(firebaseConfig, name)
  const auth = getAuth(app)
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true })
  const db = initializeFirestore(app, { localCache: memoryLocalCache() })
  connectFirestoreEmulator(db, HOST, 8080)
  const { user } = await signInWithEmailAndPassword(auth, who, pw)
  return { db, uid: user.uid }
}

describe('cloud sync (Firebase emulator)', () => {
  const states: CloudState[] = []
  let remoteChanges = 0
  afterAll(() => signOut())

  it('uploads what is already on the phone when the account is created', async () => {
    await saveWorkout(workout('2026-12-01', [{ name: 'Squat', sets: sets([5, 100]) }], { id: 'local-1' }))
    await saveProfile({ name: 'Sam', heightCm: 175, updatedAt: '2026-12-01T00:00:00Z' })
    initCloud({ emulatorHost: HOST, memoryCache: true, onState: (s) => states.push(s), onRemoteChange: () => remoteChanges++ })
    await createAccount(email, password)
    const { store, auth } = _internals()
    const uid = auth.currentUser!.uid
    await eventually(async () => {
      const ids = (await getDocsFromServer(collection(store, 'users', uid, 'workouts'))).docs.map((d) => d.id)
      expect(ids).toEqual(['local-1'])
      const profile = (await getDocsFromServer(collection(store, 'users', uid, 'profile'))).docs.map((d) => d.data())
      expect(profile).toEqual([{ name: 'Sam', heightCm: 175, updatedAt: '2026-12-01T00:00:00Z' }])
    })
    expect(cloudState().email).toBe(email)
    await eventually(() => expect(cloudState().status).toBe('synced'))
  })

  it('brings in workouts added on the other phone', async () => {
    const other = await otherDevice('phone-b')
    await setDoc(doc(other.db, 'users', other.uid, 'workouts', 'from-b'), workout('2026-12-02', [{ name: 'Row', sets: sets([10, 50]) }], { id: 'from-b' }))
    await eventually(async () => expect((await listWorkouts()).map((w) => w.id).sort()).toEqual(['from-b', 'local-1']))
    expect(remoteChanges).toBeGreaterThan(0)
  })

  it('sends this phone’s new workouts, edits and deletions to the account', async () => {
    const other = await otherDevice('phone-b2')
    const remoteIds = async () => (await getDocsFromServer(collection(other.db, 'users', other.uid, 'workouts'))).docs.map((d) => d.id).sort()
    await saveWorkout(workout('2026-12-03', [{ name: 'Bench Press', sets: sets([5, 80]) }], { id: 'local-2' }))
    await eventually(async () => expect(await remoteIds()).toEqual(['from-b', 'local-1', 'local-2']))
    await saveProfile({ name: 'Sam C', heightCm: 175, updatedAt: '2026-12-03T00:00:00Z' })
    await eventually(async () => {
      const p = (await getDocsFromServer(collection(other.db, 'users', other.uid, 'profile'))).docs[0].data()
      expect(p.name).toBe('Sam C')
    })
    await deleteWorkout('local-1')
    await eventually(async () => expect(await remoteIds()).toEqual(['from-b', 'local-2']))
  })

  it('removes workouts deleted on the other phone, and applies their edits', async () => {
    const other = await otherDevice('phone-b3')
    await deleteDoc(doc(other.db, 'users', other.uid, 'workouts', 'from-b'))
    await setDoc(doc(other.db, 'users', other.uid, 'profile', 'me'), { name: 'Sammy', updatedAt: '2026-12-04T00:00:00Z' })
    await eventually(async () => expect((await listWorkouts()).map((w) => w.id)).toEqual(['local-2']))
    await eventually(async () => expect((await getProfile())?.name).toBe('Sammy'))
  })

  it("keeps each person's data private", async () => {
    const owner = _internals().auth.currentUser!.uid
    // Another person with their own account
    const otherEmail = `someone-${Date.now()}@example.com`
    const app = initializeApp(firebaseConfig, 'stranger')
    const auth = getAuth(app)
    connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true })
    const { createUserWithEmailAndPassword } = await import('firebase/auth')
    await createUserWithEmailAndPassword(auth, otherEmail, password)
    const db = initializeFirestore(app, { localCache: memoryLocalCache() })
    connectFirestoreEmulator(db, HOST, 8080)
    await expect(getDocsFromServer(collection(db, 'users', owner, 'workouts'))).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(setDoc(doc(db, 'users', owner, 'workouts', 'x'), { id: 'x' })).rejects.toMatchObject({ code: 'permission-denied' })
    // ...while signed-out visitors can't read anything
    await auth.signOut()
    await expect(getDocsFromServer(collection(db, 'users', owner, 'workouts'))).rejects.toMatchObject({ code: 'permission-denied' })
  })
})
