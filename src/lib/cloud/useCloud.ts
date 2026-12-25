import { useCallback, useEffect, useRef, useState } from 'react'
import type { CloudState } from './sync'

/** Set once someone has signed in on this device, so sync starts by itself next time the app opens. */
const USED_KEY = 'fitness-tracker:cloud'
const used = () => {
  try {
    return localStorage.getItem(USED_KEY) === '1'
  } catch {
    return false
  }
}
const setUsed = (on: boolean) => {
  try {
    if (on) localStorage.setItem(USED_KEY, '1')
    else localStorage.removeItem(USED_KEY)
  } catch {
    /* ignore */
  }
}

type CloudModule = typeof import('./sync')
let loading: Promise<CloudModule> | null = null
/** Firebase is only downloaded when it's needed. */
const loadCloud = () => (loading ??= import('./sync'))

export interface Cloud extends CloudState {
  signIn: (email: string, password: string) => Promise<void>
  createAccount: (email: string, password: string) => Promise<void>
  resetPassword: (email: string) => Promise<void>
  signOut: () => Promise<void>
}

/** The signed-in account and sync status, plus the account actions. */
export function useCloud(onRemoteChange: () => void): Cloud {
  const [state, setState] = useState<CloudState>({ email: null, status: 'offline' })
  const remote = useRef(onRemoteChange)
  useEffect(() => {
    remote.current = onRemoteChange
  }, [onRemoteChange])

  const ready = useCallback(async () => {
    const m = await loadCloud()
    m.initCloud({ onState: setState, onRemoteChange: () => remote.current() })
    return m
  }, [])

  useEffect(() => {
    if (used()) void ready()
  }, [ready])

  return {
    ...state,
    signIn: async (email, password) => {
      await (await ready()).signIn(email, password)
      setUsed(true)
    },
    createAccount: async (email, password) => {
      await (await ready()).createAccount(email, password)
      setUsed(true)
    },
    resetPassword: async (email) => {
      await (await ready()).resetPassword(email)
    },
    signOut: async () => {
      await (await ready()).signOut()
      setUsed(false)
    },
  }
}
