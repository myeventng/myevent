// src/app/dashboard/events/page.tsx
import { DashboardLayout } from '@/components/layout/dashboard-layout';
import { OrganizerEventsTable } from '@/components/organizer/organizer-events-table';
import { StaffEventsList } from '@/components/dashboard/staff/staff-events-list';
import { getUserEvents } from '@/actions/event.actions';
import { getServerSideAuth } from '@/lib/auth-server';
import { listStaffEvents } from '@/lib/staff/access';
import { redirect } from 'next/navigation';

export default async function OrganizerEvents() {
  const session = await getServerSideAuth({
    roles: ['USER', 'ADMIN'], // Allow users and admins
  });

  if (!session) {
    console.log('No session found, redirecting to unauthorized');
    redirect('/unauthorized'); // Redirect to unauthorized page if no session
  }

  // Own events: organizers and admin roles. Membership of someone's team never changes the user's
  // own role, so a team member is "ordinary" here and sees ONLY the events they were given.
  const ownsEvents = ['ORGANIZER', 'STAFF', 'SUPER_ADMIN'].includes(session.user.subRole);
  const staffRows = await listStaffEvents(session.user.id);

  if (!ownsEvents && staffRows.length === 0) {
    redirect('/unauthorized');
  }

  const response = ownsEvents ? await getUserEvents() : null;
  const events = response?.success ? response.data : [];

  return (
    <DashboardLayout session={session}>
      <div className="space-y-10">
        {ownsEvents && (
          <section className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold">My Events</h1>
                <p className="text-muted-foreground">
                  Manage your events, track ticket sales, and view analytics.
                </p>
              </div>
            </div>

            <OrganizerEventsTable
              initialData={events ?? []}
              userRole={session.user.role}
              userSubRole={session.user.subRole}
            />
          </section>
        )}

        {staffRows.length > 0 && (
          <section className="space-y-4">
            <div>
              <h2 className={ownsEvents ? 'text-xl font-semibold' : 'text-2xl font-bold'}>
                Events you help run
              </h2>
              <p className="text-muted-foreground">
                Events organizers have given you access to, with the tools your role allows.
              </p>
            </div>
            <StaffEventsList rows={staffRows} />
          </section>
        )}
      </div>
    </DashboardLayout>
  );
}
