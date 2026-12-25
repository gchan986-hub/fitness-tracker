/**
 * Accounts and cloud sync (Firebase Auth + Firestore). Loaded only when someone signs in, so people who never use
 * an account don't download any of it.
 *
 * How sync works:
 *  - The phone's own database stays the main store, so the app works offline as before.
 *  - Each signed-in user's data lives under users/{uid}/{workouts|routines|profile|bodyWeights}/{key}.
 *  - Local changes are written to Firestore as they happen. Firestore keeps writes made offline (or with the VPN
 *    off) and sends them when the connection returns.
 *  - Listeners on each collection apply changes from other devices to the phone's database.
 *  - The first time a device signs in to an account, records on the phone that the account doesn't have yet are
 *    uploaded; for records both have, the account's version wins.
 */
import { initializeApp, type FirebaseApp } from 'firebase/app'
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  type Auth,
  type User,
} from 'firebase/auth'
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDocsFromServer,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  setDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { allRecords, applyRemoteChanges, onLocalChange, SYNCED_STORES, type RecordChange, type SyncedStore } from '../db'
import { firebaseConfig } from './config'

export type SyncStatus = 'synced' | 'syncing' | 'offline'

export interface CloudOptions {
  /** "host" for the local Firebase emulator (tests). */
  emulatorHost?: string
  /** Keep Firestore's cache in memory instead of on the device (tests, or where storage isn't available). */
  memoryCache?: boolean
  /** Called when changes from another device have been saved on this one. */
  onRemoteChange?: () => void
  /** Called when the signed-in user or the sync status changes. */
  onState?: (state: CloudState) => void
}

export interface CloudState {
  email: string | null
  status: SyncStatus
}

const LINKED_KEY = 'fitness-tracker:cloud-linked'

let app: FirebaseApp | undefined
let auth: Auth
let store: Firestore
let options: CloudOptions = {}
let stopSync: (() => void) | null = null
let state: CloudState = { email: null, status: 'offline' }

const setState = (patch: Partial<CloudState>) => {
  state = { ...state, ...patch }
  options.onState?.(state)
}

/** Firestore rejects undefined fields; records are plain JSON, so a JSON round trip cleans them. */
const clean = (v: unknown) => JSON.parse(JSON.stringify(v)) as Record<string, unknown>

const linkedFor = (uid: string) => {
  try {
    return localStorage.getItem(LINKED_KEY) === uid
  } catch {
    return false
  }
}
const setLinked = (uid: string | null) => {
  try {
    if (uid) localStorage.setItem(LINKED_KEY, uid)
    else localStorage.removeItem(LINKED_KEY)
  } catch {
    /* ignore */
  }
}

/** Sets up Firebase (once) and starts syncing whenever someone is signed in. */
export function initCloud(opts: CloudOptions = {}): void {
  options = opts
  if (app) return
  app = initializeApp(firebaseConfig, opts.emulatorHost ? `emulator-${Date.now()}` : undefined)
  auth = getAuth(app)
  const canPersist = !opts.memoryCache && typeof indexedDB !== 'undefined'
  store = initializeFirestore(app, {
    localCache: canPersist
      ? persistentLocalCache({ tabManager: persistentMultipleTabManager() })
      : memoryLocalCache(),
  })
  if (opts.emulatorHost) {
    connectAuthEmulator(auth, `http://${opts.emulatorHost}:9099`, { disableWarnings: true })
    connectFirestoreEmulator(store, opts.emulatorHost, 8080)
  }
  onAuthStateChanged(auth, (user) => {
    stopSync?.()
    stopSync = null
    setState({ email: user?.email ?? null })
    if (user) void startSync(user)
  })
}

async function startSync(user: User): Promise<void> {
  const uid = user.uid
  const col = (s: SyncedStore) => collection(store, 'users', uid, s)
  const ref = (s: SyncedStore, key: string) => doc(store, 'users', uid, s, key)
  let stopped = false
  const unsubs: (() => void)[] = []
  stopSync = () => {
    stopped = true
    unsubs.forEach((u) => u())
  }
  setState({ status: 'syncing' })

  // From now on, every local change is sent to the account.
  unsubs.push(
    onLocalChange((changes) => {
      for (const c of changes) {
        const write = c.value === undefined ? deleteDoc(ref(c.store, c.key)) : setDoc(ref(c.store, c.key), clean(c.value))
        void write.catch(() => {})
      }
    }),
  )

  // First sign-in on this device: upload what the account doesn't have yet. Needs a connection; until then it's
  // retried whenever the app comes back online.
  if (!linkedFor(uid)) {
    const link = async () => {
      try {
        await uploadMissing(uid, col, ref)
        setLinked(uid)
        window.removeEventListener('online', link)
      } catch {
        /* offline: try again when back online */
      }
    }
    window.addEventListener('online', link)
    unsubs.push(() => window.removeEventListener('online', link))
    await link()
    if (stopped) return
  }

  // Changes from other devices.
  const pending = new Map<SyncedStore, boolean>()
  const fromCache = new Map<SyncedStore, boolean>()
  const updateStatus = () => {
    const online = typeof navigator === 'undefined' || navigator.onLine !== false
    const anyPending = [...pending.values()].some(Boolean)
    const anyCache = SYNCED_STORES.some((s) => fromCache.get(s) !== false)
    setState({ status: !online ? 'offline' : anyPending || anyCache ? 'syncing' : 'synced' })
  }
  for (const s of SYNCED_STORES) {
    unsubs.push(
      onSnapshot(col(s), { includeMetadataChanges: true }, (snap) => {
        pending.set(s, snap.metadata.hasPendingWrites)
        fromCache.set(s, snap.metadata.fromCache)
        // Skip echoes of this device's own writes that haven't reached the server yet.
        const changes: RecordChange[] = snap
          .docChanges()
          .filter((c) => !c.doc.metadata.hasPendingWrites)
          .map((c) => (c.type === 'removed' ? { store: s, key: c.doc.id } : { store: s, key: c.doc.id, value: c.doc.data() }))
        if (changes.length) {
          void applyRemoteChanges(changes).then(() => {
            if (!stopped) options.onRemoteChange?.()
          })
        }
        updateStatus()
      }, () => updateStatus()),
    )
  }
  const onNet = () => updateStatus()
  window.addEventListener('online', onNet)
  window.addEventListener('offline', onNet)
  unsubs.push(() => {
    window.removeEventListener('online', onNet)
    window.removeEventListener('offline', onNet)
  })
}

async function uploadMissing(
  _uid: string,
  col: (s: SyncedStore) => ReturnType<typeof collection>,
  ref: (s: SyncedStore, key: string) => ReturnType<typeof doc>,
): Promise<number> {
  const remote = new Map<SyncedStore, Set<string>>()
  for (const s of SYNCED_STORES) remote.set(s, new Set((await getDocsFromServer(col(s))).docs.map((d) => d.id)))
  const missing = (await allRecords()).filter((r) => !remote.get(r.store)!.has(r.key))
  for (let i = 0; i < missing.length; i += 400) {
    const batch = writeBatch(store)
    for (const r of missing.slice(i, i + 400)) batch.set(ref(r.store, r.key), clean(r.value))
    await batch.commit()
  }
  return missing.length
}

export { authMessage } from './messages'

export async function signIn(email: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(auth, email.trim(), password)
}

export async function createAccount(email: string, password: string): Promise<void> {
  await createUserWithEmailAndPassword(auth, email.trim(), password)
}

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim())
}

/** Signs out. The data stays on this phone; signing in again later uploads anything added in the meantime. */
export async function signOut(): Promise<void> {
  setLinked(null)
  await fbSignOut(auth)
}

export const cloudState = (): CloudState => state

/** Test helper: the Firebase pieces, for checking what reached the account. */
export const _internals = () => ({ auth, store })
