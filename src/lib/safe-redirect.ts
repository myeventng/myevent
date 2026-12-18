// Same-origin redirect targets only. Used for `?redirectTo=` on the auth screens, the
// middleware and the staff-invite flow, so a crafted link can never bounce a user to
// another site (open redirect) or back into an auth screen (loop).

const MAX_LENGTH = 2048;
// Control characters and backslashes (browsers treat "\" like "/", so "/\evil.com" is cross-origin).
const FORBIDDEN = /[\u0000-\u001f\u007f\\]/;
// Never send a signed-in user back to a sign-in / sign-up screen.
const AUTH_SCREEN = /^\/auth(\/|\?|#|$)/;

/** Returns a safe same-origin path (with query/hash) or `null` when the input is not acceptable. */
export function safeRedirectPath(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (value.length === 0 || value.length > MAX_LENGTH) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (FORBIDDEN.test(value)) return null;
  if (AUTH_SCREEN.test(value)) return null;
  try {
    // Must still resolve to the same origin once parsed.
    const base = 'http://redirect.invalid';
    if (new URL(value, base).origin !== base) return null;
  } catch {
    return null;
  }
  return value;
}

/** Append `redirectTo` (and optionally a pre-filled email) to an auth-screen URL. */
export function authUrl(
  screen: '/auth/login' | '/auth/register',
  opts: { redirectTo?: string | null; email?: string | null } = {},
): string {
  const params = new URLSearchParams();
  const redirectTo = safeRedirectPath(opts.redirectTo);
  if (redirectTo) params.set('redirectTo', redirectTo);
  if (opts.email) params.set('email', opts.email);
  const qs = params.toString();
  return qs ? `${screen}?${qs}` : screen;
}
