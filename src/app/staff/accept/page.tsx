import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertCircle } from 'lucide-react';
import { auth } from '@/lib/auth';
import { previewInvite } from '@/lib/staff/service';
import { ROLE_LABELS } from '@/lib/staff/permissions';
import { authUrl } from '@/lib/safe-redirect';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AcceptInviteCard, WrongAccountCard } from './accept-card';
import { InviteLanding } from './invite-landing';

export const metadata = { title: 'Team invitation', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

function Problem({ title, children, signedIn }: { title: string; children: React.ReactNode; signedIn: boolean }) {
  return (
    <Card className="w-full">
      <CardHeader>
        <AlertCircle className="h-8 w-8 text-amber-600" />
        <CardTitle>{title}</CardTitle>
        <CardDescription>{children}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild className="w-full">
          {signedIn ? <Link href="/dashboard">Go to dashboard</Link> : <Link href={authUrl('/auth/login')}>Sign in</Link>}
        </Button>
      </CardContent>
    </Card>
  );
}

export default async function AcceptStaffInvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token) redirect('/');

  const [session, preview] = await Promise.all([auth.api.getSession({ headers: await headers() }), previewInvite(token)]);
  const signedIn = !!session;
  const self = `/staff/accept?token=${encodeURIComponent(token)}`;

  let body: React.ReactNode;
  if (preview.state === 'INVALID') {
    body = (
      <Problem title="This invitation link can't be used" signedIn={signedIn}>
        It may already have been accepted, been replaced by a newer invitation, or been withdrawn. If you&apos;ve already joined, open your dashboard. Otherwise ask the organizer to send a new invitation.
      </Problem>
    );
  } else if (preview.state === 'EXPIRED') {
    body = (
      <Problem title="This invitation has expired" signedIn={signedIn}>
        Ask {preview.organizerName} to resend it — a fresh link will be emailed to you.
      </Problem>
    );
  } else if (!session) {
    body = (
      <InviteLanding
        token={token}
        self={self}
        email={preview.email}
        organizerName={preview.organizerName}
        roleLabel={ROLE_LABELS[preview.role]}
        scope={preview.allEvents ? 'all of their events' : `${preview.eventCount} selected event${preview.eventCount === 1 ? '' : 's'}`}
        accountExists={preview.accountExists}
      />
    );
  } else if (session.user.email.trim().toLowerCase() !== preview.email) {
    body = <WrongAccountCard invitedEmail={preview.email} currentEmail={session.user.email} token={token} />;
  } else {
    body = <AcceptInviteCard token={token} email={session.user.email} />;
  }

  return <main className="mx-auto flex min-h-[70vh] max-w-md items-center px-4 py-8">{body}</main>;
}
