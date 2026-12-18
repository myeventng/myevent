import { notFound } from 'next/navigation';
import { DashboardLayout } from '@/components/layout/dashboard-layout';
import { EditEventForm } from '@/components/events/edit-event-form';
import { getEventById } from '@/actions/event.actions';
import { getServerSideAuth } from '@/lib/auth-server';
import { can, resolveEventAccess } from '@/lib/staff/access';
import { hasEventStarted } from '@/lib/event-status';

interface OrganizerEditEventPageProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function OrganizerEditEventPage({
  params,
}: OrganizerEditEventPageProps) {
  // Any signed-in user may reach this page; WHO may edit THIS event is decided below, from the database.
  const session = await getServerSideAuth({
    roles: ['USER', 'ADMIN'],
  });

  if (!session) {
    console.log('No session found, redirecting to unauthorized');
    notFound(); // Redirect to unauthorized page if no session
  }
  // Fetch the event
  const { id } = await params;
  const response = await getEventById(id);

  if (!response.success || !response.data) {
    notFound();
  }

  const event = response.data;

  // Platform admins, and organizers who own the event (unchanged rules).
  const isAdmin =
    session.user.role === 'ADMIN' &&
    ['STAFF', 'SUPER_ADMIN'].includes(session.user.subRole);
  const isOwner =
    ['ORGANIZER', 'STAFF', 'SUPER_ADMIN'].includes(session.user.subRole) &&
    event.userId === session.user.id;

  // Invited team members: an ACTIVE membership of this event's organizer that covers this event and
  // grants MANAGE_EVENTS. (updateEvent re-checks the same thing when they save.)
  let isTeamEditor = false;
  if (!isAdmin && !isOwner) {
    const access = await resolveEventAccess(
      { id: session.user.id, role: session.user.role },
      id
    );
    isTeamEditor = access?.via === 'STAFF' && can(access, 'MANAGE_EVENTS');
  }

  if (!isAdmin && !isOwner && !isTeamEditor) {
    notFound();
  }

  // The event payload carries order/buyer/rating data. Team members edit details only — never
  // send them sales, buyer or customer records.
  const initialData = isTeamEditor
    ? {
        ...event,
        orders: [],
        ratings: [],
        waitingList: [],
        ticketTypes: (event.ticketTypes ?? []).map((t: any) => ({ ...t, tickets: [] })),
      }
    : event;

  return (
    <DashboardLayout session={session}>
      <EditEventForm
        initialData={initialData}
        isEditing={true}
        userRole={session.user.role}
        userSubRole={session.user.subRole}
        staffLocked={isTeamEditor && hasEventStarted(event)}
      />
    </DashboardLayout>
  );
}
