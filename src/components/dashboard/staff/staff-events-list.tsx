import Link from 'next/link';
import { Calendar, MapPin, Pencil, Printer, QrCode, ExternalLink } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ROLE_LABELS } from '@/lib/staff/permissions';
import type { StaffEventRow } from '@/lib/staff/access';

const fmt = new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Events the signed-in user helps run as invited staff. Read-only identity + schedule: no sales,
 * revenue, buyers or payout data is loaded for this view. Each action appears only when the
 * membership grants it (the destination pages re-check on the server — buttons are convenience).
 */
export function StaffEventsList({ rows }: { rows: StaffEventRow[] }) {
  if (rows.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          No events are assigned to you yet. When an organizer gives you access to an event, it will show up here.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {rows.map(({ event, organizer, role, permissions }) => {
        const can = (p: (typeof permissions)[number]) => permissions.includes(p);
        return (
          <Card key={`${organizer.id}:${event.id}`}>
            <CardHeader className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{ROLE_LABELS[role]}</Badge>
                <Badge variant="outline">{event.publishedStatus.replace(/_/g, ' ').toLowerCase()}</Badge>
              </div>
              <CardTitle className="text-lg leading-snug">{event.title}</CardTitle>
              <p className="text-xs text-muted-foreground">Organized by {organizer.name}</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1 text-sm text-muted-foreground">
                <p className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 shrink-0" />
                  {fmt.format(event.startDateTime)}
                </p>
                {event.venueName && (
                  <p className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 shrink-0" />
                    {event.venueName}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {can('SCAN_TICKETS') && (
                  <Button asChild size="sm">
                    <Link href={`/dashboard/scanner/${event.id}`}>
                      <QrCode className="mr-1.5 h-4 w-4" />
                      Scanner
                    </Link>
                  </Button>
                )}
                {can('MANAGE_EVENTS') && (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/dashboard/events/${event.id}/edit`}>
                      <Pencil className="mr-1.5 h-4 w-4" />
                      Edit details
                    </Link>
                  </Button>
                )}
                {can('GENERATE_TICKETS') && (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/dashboard/events/${event.id}/tickets/generate`}>
                      <Printer className="mr-1.5 h-4 w-4" />
                      Physical tickets
                    </Link>
                  </Button>
                )}
                {event.publishedStatus === 'PUBLISHED' && event.slug && (
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/events/${event.slug}`}>
                      <ExternalLink className="mr-1.5 h-4 w-4" />
                      View page
                    </Link>
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
