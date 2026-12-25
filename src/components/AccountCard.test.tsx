import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AccountCard } from './AccountCard'
import type { Cloud } from '../lib/cloud/useCloud'

const fake = (over: Partial<Cloud> = {}): Cloud => ({
  email: null,
  status: 'offline',
  signIn: vi.fn(async () => {}),
  createAccount: vi.fn(async () => {}),
  resetPassword: vi.fn(async () => {}),
  signOut: vi.fn(async () => {}),
  ...over,
})

describe('AccountCard', () => {
  it('signs in with the email and password typed', async () => {
    const cloud = fake()
    render(<AccountCard cloud={cloud} />)
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'secret1')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(cloud.signIn).toHaveBeenCalledWith('me@example.com', 'secret1')
  })

  it('creates an account and explains errors in plain words', async () => {
    const cloud = fake({ createAccount: vi.fn(async () => Promise.reject({ code: 'auth/weak-password' })) })
    render(<AccountCard cloud={cloud} />)
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')
    await userEvent.type(screen.getByLabelText('Password'), '123')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 6 characters')
  })

  it('asks for the email before sending a reset link', async () => {
    const cloud = fake()
    render(<AccountCard cloud={cloud} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter your email')
    await userEvent.type(screen.getByLabelText('Email'), 'me@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(cloud.resetPassword).toHaveBeenCalledWith('me@example.com')
    expect(await screen.findByText(/Check your email/)).toBeInTheDocument()
  })

  it('shows who is signed in, the sync status, and signs out after confirming', async () => {
    const cloud = fake({ email: 'me@example.com', status: 'synced' })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<AccountCard cloud={cloud} />)
    expect(screen.getByText('me@example.com')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Synced')
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(cloud.signOut).toHaveBeenCalled()
  })

  it('says changes are kept on the phone when offline', () => {
    render(<AccountCard cloud={fake({ email: 'me@example.com', status: 'offline' })} />)
    expect(screen.getByRole('status')).toHaveTextContent('saved on this phone')
  })
})
