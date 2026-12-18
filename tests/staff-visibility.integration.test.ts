// Postgres integration tests (run with TEST_DATABASE_URL, like the rest of *.integration.test.ts).
// Covers what an invited team member can SEE after accepting: the organizer's events, scoped by
// membership, and the invitation preview used by the landing page.
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeEvent, makeOrganizer, makeUser, resetDb, resetVenueCache } from './helpers/db';
import { acceptInvite, inviteStaff, previewInvite, revokeStaff, requirePendingInvite } from '@/lib/staff/service';
import { getStaffSummary, listStaffEvents } from '@/lib/staff/access';

let org: Awaited<ReturnType<typeof makeOrganizer>>;
let other: Awaited<ReturnType<typeof makeOrganizer>>;
let ev1: Awaited<ReturnType<typeof makeEvent>>;
let ev2: Awaited<ReturnType<typeof makeEvent>>;
let otherEv: Awaited<ReturnType<typeof makeEvent>>;
const A = (u: { id: string }) => ({ id: u.id, role: 'USER' });

beforeEach(async () => {
  await resetDb();
  resetVenueCache();
  org = await makeOrganizer('Org');
  other = await makeOrganizer('Other');
  ev1 = await makeEvent(org, { title: 'First' });
  ev2 = await makeEvent(org, { title: 'Second' });
  otherEv = await makeEvent(other, { title: 'Not yours' });
});

async function join(role: 'MANAGER' | 'SCANNER', opts: { allEvents?: boolean; eventIds?: string[] } = {}) {
  const person = await makeUser({ email: `p${Math.random().toString(36).slice(2, 8)}@x.test` });
  const { token, staff } = await inviteStaff(A(org), {
    organizerId: org.id,
    email: person.email,
    role,
    allEvents: opts.allEvents ?? true,
    eventIds: opts.eventIds,
  });
  await acceptInvite(person, token);
  return { person, staffId: staff.id };
}

describe("a team member sees the organizer's events (the reported bug)", () => {
  it('an ORDINARY user who accepts an all-events invite sees every event of THAT organizer only', async () => {
    const { person } = await join('MANAGER', { allEvents: true });
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: person.id } });
    expect([stored.role, stored.subRole]).toEqual(['USER', 'ORDINARY']); // membership never promotes them
    const rows = await listStaffEvents(person.id);
    expect(rows.map((r) => r.event.id).sort()).toEqual([ev1.event.id, ev2.event.id].sort());
    expect(rows.every((r) => r.organizer.id === org.id)).toBe(true);
    expect(rows.map((r) => r.event.id)).not.toContain(otherEv.event.id);
  });

  it('a per-event invite shows only the assigned events, with the role and permissions that apply', async () => {
    const { person } = await join('SCANNER', { allEvents: false, eventIds: [ev1.event.id] });
    const rows = await listStaffEvents(person.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].event.id).toBe(ev1.event.id);
    expect(rows[0].role).toBe('SCANNER');
    expect(rows[0].permissions).toContain('SCAN_TICKETS');
    expect(rows[0].permissions).not.toContain('MANAGE_EVENTS');
  });

  it('all-events membership also covers events the organizer creates later', async () => {
    const { person } = await join('SCANNER', { allEvents: true });
    const later = await makeEvent(org, { title: 'Added afterwards' });
    expect((await listStaffEvents(person.id)).map((r) => r.event.id)).toContain(later.event.id);
  });

  it('shows nothing before accepting, and nothing again after revoking', async () => {
    const person = await makeUser({ email: 'later@x.test' });
    const { token, staff } = await inviteStaff(A(org), { organizerId: org.id, email: person.email, role: 'MANAGER', allEvents: true });
    expect(await listStaffEvents(person.id)).toEqual([]); // PENDING grants nothing
    await acceptInvite(person, token);
    expect(await listStaffEvents(person.id)).toHaveLength(2);
    await revokeStaff(A(org), staff.id);
    expect(await listStaffEvents(person.id)).toEqual([]); // immediate
  });

  it('works across several organizers, each scoped to its own assignment', async () => {
    const person = await makeUser({ email: 'multi@x.test' });
    const t1 = await inviteStaff(A(org), { organizerId: org.id, email: person.email, role: 'SCANNER', allEvents: false, eventIds: [ev2.event.id] });
    const t2 = await inviteStaff(A(other), { organizerId: other.id, email: person.email, role: 'MANAGER', allEvents: true });
    await acceptInvite(person, t1.token);
    await acceptInvite(person, t2.token);
    const rows = await listStaffEvents(person.id);
    expect(rows.map((r) => r.event.id).sort()).toEqual([ev2.event.id, otherEv.event.id].sort());
    expect(rows.find((r) => r.event.id === ev2.event.id)?.role).toBe('SCANNER');
    expect(rows.find((r) => r.event.id === otherEv.event.id)?.role).toBe('MANAGER');
  });

  it('a user with no memberships sees no staff events', async () => {
    const nobody = await makeUser();
    expect(await listStaffEvents(nobody.id)).toEqual([]);
    expect((await getStaffSummary(nobody.id)).teams).toEqual([]);
  });
});

describe('getStaffSummary (drives the sidebar)', () => {
  it('reports teams and what the memberships allow', async () => {
    const { person: scanner } = await join('SCANNER');
    const s = await getStaffSummary(scanner.id);
    expect(s.teams).toEqual([{ organizerId: org.id, organizerName: 'Org', role: 'SCANNER' }]);
    expect(s.can).toEqual({ scan: true, generate: false, manage: false });

    const { person: manager } = await join('MANAGER');
    const m = await getStaffSummary(manager.id);
    expect(m.can.scan).toBe(true);
    expect(m.can.manage).toBe(true);
  });
});

describe('invitation preview + sign-up proof (the landing page)', () => {
  it('previews a live invite and says whether the address already has an account', async () => {
    const { token } = await inviteStaff(A(org), { organizerId: org.id, email: 'newcomer@x.test', role: 'SCANNER', allEvents: false, eventIds: [ev1.event.id] });
    const fresh = await previewInvite(token);
    expect(fresh).toMatchObject({ state: 'VALID', email: 'newcomer@x.test', role: 'SCANNER', organizerName: 'Org', allEvents: false, eventCount: 1, accountExists: false });

    await makeUser({ email: 'Newcomer@X.test' }); // case-insensitive match
    const after = await previewInvite(token);
    expect(after).toMatchObject({ state: 'VALID', accountExists: true });
  });

  it('is INVALID once accepted (token is cleared), and EXPIRED past the deadline', async () => {
    const person = await makeUser({ email: 'once@x.test' });
    const { token } = await inviteStaff(A(org), { organizerId: org.id, email: person.email, role: 'SCANNER', allEvents: true });
    await acceptInvite(person, token);
    expect(await previewInvite(token)).toEqual({ state: 'INVALID' });

    const { token: t2 } = await inviteStaff(A(org), { organizerId: org.id, email: 'old@x.test', role: 'SCANNER', allEvents: true });
    expect(await previewInvite(t2, prisma, new Date(Date.now() + 8 * 24 * 3600_000))).toEqual({ state: 'EXPIRED', organizerName: 'Org' });
  });

  it('requirePendingInvite only returns live invitations (used by invited sign-up)', async () => {
    const { token } = await inviteStaff(A(org), { organizerId: org.id, email: 'proof@x.test', role: 'SCANNER', allEvents: true });
    expect((await requirePendingInvite(token)).email).toBe('proof@x.test');
    await expect(requirePendingInvite('not-a-token')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(requirePendingInvite(token, prisma, new Date(Date.now() + 8 * 24 * 3600_000))).rejects.toMatchObject({ code: 'EXPIRED' });
  });
});
