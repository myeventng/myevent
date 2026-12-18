'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CheckCircle, Loader2, UserX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { acceptStaffInviteAction } from '@/actions/staff.actions';
import { signOut } from '@/lib/auth-client';

/** Where a new team member should land: scanners go to the scanner, managers to the events they run. */
const landingFor = (role: 'MANAGER' | 'SCANNER') => (role === 'SCANNER' ? '/dashboard/scanner' : '/dashboard/events');

/**
 * Signed in as the invited address → join the team straight away. Reaching this screen already
 * took a click on the emailed link and a sign-in, so a third "Accept" click is just friction.
 * (The token is single-use and bound to this email server-side, so auto-accepting is safe.)
 */
export function AcceptInviteCard({ token, email }: { token: string; email: string }) {
  const router = useRouter();
  const started = useRef(false); // React strict mode runs effects twice in dev; the token is single-use
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState<{ organizerName: string; role: 'MANAGER' | 'SCANNER' } | null>(null);

  const accept = async () => {
    setBusy(true);
    setError(null);
    const res = await acceptStaffInviteAction(token);
    if (res.success) {
      setJoined(res.data);
      toast.success(res.message ?? 'Joined');
      setTimeout(() => router.replace(landingFor(res.data.role)), 1500);
    } else {
      setError(res.message);
    }
    setBusy(false);
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void accept();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (joined) {
    return (
      <Card className="w-full">
        <CardHeader className="items-center text-center">
          <CheckCircle className="h-10 w-10 text-green-600" />
          <CardTitle>You&apos;re on the team</CardTitle>
          <CardDescription>
            You can now work on {joined.organizerName}&apos;s events with the access they gave you. Taking you there…
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center">
          <Button asChild>
            <Link href={landingFor(joined.role)}>{joined.role === 'SCANNER' ? 'Open scanner' : 'View events'}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>{error ? 'We couldn\u2019t add you to the team' : 'Joining the team…'}</CardTitle>
        <CardDescription>
          Signed in as <strong>{email}</strong>. Accepting gives you access to the events the organizer chose. It does not change your own account type.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {busy && !error && (
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Accepting your invitation
          </div>
        )}
        {error && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button onClick={accept} disabled={busy} className="flex-1">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Try again
            </Button>
            <Button asChild variant="outline" className="flex-1">
              <Link href="/dashboard">Go to dashboard</Link>
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Signed in, but as someone other than the invited address. Say so plainly and offer the way out. */
export function WrongAccountCard({ invitedEmail, currentEmail, token }: { invitedEmail: string; currentEmail: string; token: string }) {
  const [pending, setPending] = useState(false);

  const switchAccount = async () => {
    setPending(true);
    await signOut({
      fetchOptions: {
        // Back to this same invitation link: with no session it now shows the sign-in / create-account landing.
        onSuccess: () => {
          window.location.assign(`/staff/accept?token=${encodeURIComponent(token)}`);
        },
        onError: (ctx) => {
          toast.error(ctx.error.message);
          setPending(false);
        },
      },
    });
  };

  return (
    <Card className="w-full">
      <CardHeader>
        <UserX className="h-8 w-8 text-amber-600" />
        <CardTitle>This invitation is for a different account</CardTitle>
        <CardDescription>
          It was sent to <strong>{invitedEmail}</strong>, but you&apos;re signed in as <strong>{currentEmail}</strong>.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 sm:flex-row">
        <Button onClick={switchAccount} disabled={pending} className="flex-1">
          {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Sign out and continue as {invitedEmail}
        </Button>
        <Button asChild variant="outline" className="flex-1">
          <Link href="/dashboard">Stay signed in</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
