/** Plain-English sign-in errors. Kept apart from sync.ts so showing them doesn't load Firebase. */
const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'No account with that email. Tap "Create account" to make one.',
  'auth/email-already-in-use': 'That email already has an account. Tap "Sign in" instead.',
  'auth/weak-password': 'Choose a password with at least 6 characters.',
  'auth/invalid-email': 'That email address doesn’t look right.',
  'auth/missing-password': 'Enter your password.',
  'auth/missing-email': 'Enter your email address.',
  'auth/network-request-failed': 'No connection. Check your internet (or VPN) and try again.',
  'auth/operation-not-allowed':
    'Email sign-in isn’t switched on yet. In the Firebase console: Authentication → Sign-in method → Email/Password → Enable.',
  'auth/configuration-not-found':
    'Sign-in isn’t set up yet. In the Firebase console: Authentication → Get started, then enable Email/Password.',
  'auth/admin-restricted-operation':
    'New accounts are blocked. In the Firebase console: Authentication → Settings → User actions → allow creating accounts.',
  'auth/unauthorized-domain': 'This web address isn’t allowed yet. Add it under Authentication → Settings → Authorized domains.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
}

export function authMessage(err: unknown): string {
  const code = (err as { code?: string } | null)?.code ?? ''
  if (MESSAGES[code]) return MESSAGES[code]
  const detail = code || (err as { message?: string } | null)?.message || ''
  return `Something went wrong. Please try again.${detail ? ` (${detail})` : ''}`
}
