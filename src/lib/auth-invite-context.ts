import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Request-scoped marker set ONLY by `signUpWithInviteAction`, after it has validated a live staff
 * invitation token for exactly this address. While it is active, the user created by the auth
 * layer is stored as email-verified (the invitation email already proved mailbox ownership), and
 * no separate verification email is sent.
 *
 * It lives in AsyncLocalStorage rather than a global so it can never leak to another request, and
 * the auth hook still checks that the created user's email equals the validated one.
 */
export const inviteVerifiedEmail = new AsyncLocalStorage<{ email: string }>();

export function isInviteVerified(email: string): boolean {
  const ctx = inviteVerifiedEmail.getStore();
  return !!ctx && ctx.email === email.trim().toLowerCase();
}
