'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Eye, EyeOff, Loader2, MailCheck, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { signUpWithInviteAction } from '@/actions/staff.actions';
import { authUrl } from '@/lib/safe-redirect';

interface Props {
  token: string;
  /** The invitation's own URL, e.g. /staff/accept?token=… — where every auth path must lead back to. */
  self: string;
  email: string;
  organizerName: string;
  roleLabel: string;
  scope: string;
  accountExists: boolean;
}

/**
 * What an invitee sees BEFORE signing in. Instead of dropping them on a generic login page, show
 * who invited them and to what, then give them exactly one obvious next step:
 *  - no account yet → pick a password right here (email is locked to the invited address, and is
 *    already proven by the invitation email, so there's no verification round-trip);
 *  - account exists → sign in, with the email pre-filled and a return to this invitation.
 */
export function InviteLanding({ token, self, email, organizerName, roleLabel, scope, accountExists }: Props) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signInHref = authUrl('/auth/login', { redirectTo: self, email });

  async function createAccount(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await signUpWithInviteAction({ token, name, password });
    if (res.success) {
      toast.success('Account created');
      // Full navigation so the new session cookie is picked up; the accept page then joins the team.
      window.location.assign(self);
      return;
    }
    setError(res.message);
    setPending(false);
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <MailCheck className="h-8 w-8 text-primary" />
        <CardTitle>{organizerName} invited you to their team</CardTitle>
        <CardDescription>
          You&apos;ve been invited as <strong>{roleLabel}</strong> — {scope}. Accepting does not change your own account type.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {accountExists ? (
          <>
            <p className="text-sm text-muted-foreground">
              There&apos;s already an account for <strong>{email}</strong>. Sign in to accept the invitation.
            </p>
            <Button asChild className="w-full">
              <Link href={signInHref}>Sign in to accept</Link>
            </Button>
          </>
        ) : (
          <>
            <form onSubmit={createAccount} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="invite-email">Email</Label>
                <Input id="invite-email" value={email} readOnly disabled />
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <ShieldCheck className="h-3.5 w-3.5" /> Confirmed by this invitation — no verification email needed.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="invite-name">Full name</Label>
                <Input id="invite-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chioma Ade" autoComplete="name" required minLength={2} disabled={pending} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="invite-password">Choose a password</Label>
                <div className="relative">
                  <Input
                    id="invite-password"
                    type={show ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={6}
                    required
                    disabled={pending}
                    className="pr-10"
                  />
                  <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <Button type="submit" className="w-full" disabled={pending}>
                {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Create account &amp; join team
              </Button>
            </form>
            <p className="text-center text-sm text-muted-foreground">
              Already have an account?{' '}
              <Link href={signInHref} className="font-medium text-primary underline-offset-4 hover:underline">
                Sign in instead
              </Link>
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
