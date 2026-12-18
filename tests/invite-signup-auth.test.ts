// Verifies, against the real better-auth engine (in-memory adapter, no database), the auth-layer
// behaviour that invited sign-up relies on. The options below mirror src/lib/auth.ts: the same
// requireEmailVerification, the same create hook, and the same "skip if already verified" guard.
// If a better-auth upgrade changes any of this, this test fails instead of invitees silently
// receiving a pointless (or missing) verification email.
import { describe, expect, it, vi } from 'vitest';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { inviteVerifiedEmail, isInviteVerified } from '@/lib/auth-invite-context';
import { safeRedirectPath } from '@/lib/safe-redirect';

function makeAuth() {
  const sent: { to: string; url: string }[] = [];
  const db: Record<string, unknown[]> = { user: [], session: [], account: [], verification: [] };
  const auth = betterAuth({
    secret: 'test-secret-test-secret-test-secret-1234',
    baseURL: 'http://localhost:3000',
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true, autoSignIn: false, requireEmailVerification: true, minPasswordLength: 6 },
    emailVerification: {
      sendOnSignUp: true,
      sendVerificationEmail: async ({ user, url }) => {
        if (user.emailVerified) return; // same guard as src/lib/auth.ts
        const link = new URL(url);
        const requested = safeRedirectPath(link.searchParams.get('callbackURL'));
        link.searchParams.set('callbackURL', requested && requested !== '/' ? requested : '/auth/verify');
        sent.push({ to: user.email, url: String(link) });
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (isInviteVerified(user.email)) return { data: { ...user, emailVerified: true } };
            return { data: user };
          },
        },
      },
    },
  });
  return { auth, sent, db };
}

describe('invited sign-up (better-auth, in-memory)', () => {
  it('inside the invite scope: account is verified, NO verification email, and sign-in works at once', async () => {
    const { auth, sent } = makeAuth();
    await inviteVerifiedEmail.run({ email: 'ada@example.com' }, () =>
      auth.api.signUpEmail({ body: { name: 'Ada', email: 'ada@example.com', password: 'secret123' } }),
    );
    await new Promise((r) => setTimeout(r, 25)); // verification mail is queued after the transaction
    expect(sent).toEqual([]);

    const res = await auth.api.signInEmail({ body: { email: 'ada@example.com', password: 'secret123' } });
    expect(res.user.email).toBe('ada@example.com');
    expect(res.user.emailVerified).toBe(true);
    expect(res.token).toBeTruthy();
  });

  it('WITHOUT the invite scope nothing changed: unverified, a verification email is sent, sign-in is refused', async () => {
    const { auth, sent } = makeAuth();
    await auth.api.signUpEmail({ body: { name: 'Bo', email: 'bo@example.com', password: 'secret123' } });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].to).toBe('bo@example.com');
    await expect(auth.api.signInEmail({ body: { email: 'bo@example.com', password: 'secret123' } })).rejects.toMatchObject({
      body: { code: 'EMAIL_NOT_VERIFIED' },
    });
  });

  it('the marker is bound to the validated address: a different email in scope is NOT auto-verified', async () => {
    const { auth, sent } = makeAuth();
    await inviteVerifiedEmail.run({ email: 'ada@example.com' }, () =>
      auth.api.signUpEmail({ body: { name: 'Eve', email: 'eve@example.com', password: 'secret123' } }),
    );
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await expect(auth.api.signInEmail({ body: { email: 'eve@example.com', password: 'secret123' } })).rejects.toMatchObject({
      body: { code: 'EMAIL_NOT_VERIFIED' },
    });
  });

  it('a normal sign-up that asks to come back to the invitation keeps that destination in the verify link', async () => {
    const { auth, sent } = makeAuth();
    await auth.api.signUpEmail({
      body: { name: 'Cy', email: 'cy@example.com', password: 'secret123', callbackURL: '/staff/accept?token=abc' },
    });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(new URL(sent[0].url).searchParams.get('callbackURL')).toBe('/staff/accept?token=abc');
  });

  it('with no (or an unsafe) destination the verify link falls back to /auth/verify', async () => {
    const { auth, sent } = makeAuth();
    await auth.api.signUpEmail({ body: { name: 'Di', email: 'di@example.com', password: 'secret123' } });
    await auth.api.signUpEmail({ body: { name: 'Ed', email: 'ed@example.com', password: 'secret123', callbackURL: '/auth/login' } });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    for (const m of sent) expect(new URL(m.url).searchParams.get('callbackURL')).toBe('/auth/verify');
  });
});
