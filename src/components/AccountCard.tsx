import { useState } from 'react'
import { authMessage } from '../lib/cloud/messages'
import type { Cloud } from '../lib/cloud/useCloud'

const STATUS = {
  synced: '✓ Synced',
  syncing: 'Syncing…',
  offline: 'Offline – changes are saved on this phone and sync when you’re back online.',
}

/** Sign in / create an account to sync across devices; shows the sync status once signed in. */
export function AccountCard({ cloud }: { cloud: Cloud }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  const run = async (action: () => Promise<void>, done?: string) => {
    setBusy(true)
    setError('')
    setNote('')
    try {
      await action()
      if (done) setNote(done)
      setPassword('')
    } catch (err) {
      setError(authMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (cloud.email) {
    return (
      <div className="card account" role="region" aria-label="Account and sync">
        <h3>Account &amp; sync</h3>
        <p>
          Signed in as <strong>{cloud.email}</strong>
        </p>
        <p className={`sync-status ${cloud.status}`} role="status">
          {STATUS[cloud.status]}
        </p>
        <p className="muted">Workouts, routines, your profile and weigh-ins sync to every phone or tablet you sign in on.</p>
        <div className="actions">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => {
              if (confirm('Sign out? Your data stays on this phone but stops syncing.')) void run(cloud.signOut)
            }}
          >
            Sign out
          </button>
        </div>
      </div>
    )
  }

  return (
    <form
      className="card account"
      aria-label="Account and sync"
      onSubmit={(e) => {
        e.preventDefault()
        void run(() => cloud.signIn(email, password))
      }}
    >
      <h3>Account &amp; sync</h3>
      <p className="muted">
        Sign in to keep your workouts in sync on all your phones and tablets. Without an account, everything stays on
        this phone only.
      </p>
      <label className="field">
        Email
        <input type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="field">
        Password
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && (
        <p className="errors" role="alert">
          {error}
        </p>
      )}
      {note && <p role="status">{note}</p>}
      <div className="actions">
        <button
          type="button"
          className="link-btn push-left"
          disabled={busy}
          onClick={() =>
            void run(
              () => (email.trim() ? cloud.resetPassword(email) : Promise.reject({ code: 'auth/missing-email' })),
              'Check your email for a link to reset your password.',
            )
          }
        >
          Forgot password?
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void run(() => cloud.createAccount(email, password))}>
          Create account
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Please wait…' : 'Sign in'}
        </button>
      </div>
      <p className="muted small">Workouts already on this phone are added to your account when you first sign in.</p>
    </form>
  )
}
