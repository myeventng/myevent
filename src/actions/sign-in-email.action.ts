'use server';

import { auth, ErrorCode } from '@/lib/auth';
import { headers } from 'next/headers';
import { APIError } from 'better-auth/api';
import { redirect } from 'next/navigation';
import { safeRedirectPath } from '@/lib/safe-redirect';

export async function signInEmailAction(formData: FormData) {
  const email = String(formData.get('email'));
  if (!email) return { error: 'Please enter your email' };

  const password = String(formData.get('password'));
  if (!password) return { error: 'Please enter your password' };

  // Where the user was headed (e.g. a staff invitation). Re-validated here: it comes from the client.
  const redirectTo = safeRedirectPath(String(formData.get('redirectTo') ?? ''));

  try {
    const result = await auth.api.signInEmail({
      headers: await headers(),
      body: {
        email,
        password,
      },
    });
    return { error: null, success: true };
  } catch (err) {
    if (err instanceof APIError) {
      const errCode = err.body ? (err.body.code as ErrorCode) : 'UNKNOWN';
      console.dir(err, { depth: 5 });
      switch (errCode) {
        case 'EMAIL_NOT_VERIFIED':
          redirect(
            `/auth/verify?error=email_not_verified${
              redirectTo ? `&redirectTo=${encodeURIComponent(redirectTo)}` : ''
            }`
          );
        default:
          return { error: err.message };
      }
    }

    return { error: 'Internal Server Error' };
  }
}
