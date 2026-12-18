import Link from 'next/link';
import { Calendar, QrCode, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ROLE_LABELS } from '@/lib/staff/permissions';
import type { StaffSummary } from '@/lib/staff/access';

/** Shown on the dashboard home for people who are on one or more organizer teams. */
export function StaffTeamsCard({ summary }: { summary: StaffSummary }) {
  if (summary.teams.length === 0) return null;
  return (
    <Card className="mb-6 border-primary/30">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Users className="h-5 w-5" />
          Your teams
        </CardTitle>
        <CardDescription>You help run events for these organizers. Your own account is unchanged.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="space-y-2">
          {summary.teams.map((t) => (
            <li key={`${t.organizerId}:${t.role}`} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{t.organizerName}</span>
              <Badge variant="secondary">{ROLE_LABELS[t.role]}</Badge>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link href="/dashboard/events">
              <Calendar className="mr-1.5 h-4 w-4" />
              View team events
            </Link>
          </Button>
          {summary.can.scan && (
            <Button asChild size="sm" variant="outline">
              <Link href="/dashboard/scanner">
                <QrCode className="mr-1.5 h-4 w-4" />
                Open scanner
              </Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
