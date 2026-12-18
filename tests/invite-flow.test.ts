// Unit tests for the staff-invite flow that need no database: the invitation state machine
// (against a fake client), the auth layer's invite-verified marker, and the staff events list UI.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { hashInviteToken, previewInvite, requirePendingInvite, StaffError } from '@/lib/staff/service';
import { inviteVerifiedEmail, isInviteVerified } from '@/lib/auth-invite-context';
import { StaffEventsList } from '@/components/dashboard/staff/staff-events-list';
import type { StaffEventRow } from '@/lib/staff/access';

// These tests never touch a database; keep the real Prisma client (and its native engine) out of them.
vi.mock('@/lib/prisma', () => ({ prisma: {} }));

const NOW = new Date('2026-12-18T12:00:00Z');
const FUTURE = new Date(NOW.getTime() + 3_600_000);
const PAST = new Date(NOW.getTime() - 3_600_000);

/** Just enough of the Prisma client for previewInvite / requirePendingInvite. */
function fakeDb(row: Record<string, unknown> | null, existingUser = false) {
  return {
    organizerStaff: {
      findUnique: async ({ where }: { where: { inviteTokenHash: string } }) =>
        row && row.inviteTokenHash === where.inviteTokenHash ? row : null,
    },
    user: { findFirst: async () => (existingUser ? { id: 'u1' } : null) },
  } as never;
}

const pending = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  email: 'ada@example.com',
  role: 'SCANNER',
  status: 'PENDING',
  allEvents: false,
  inviteTokenHash: hashInviteToken('tok'),
  inviteExpiresAt: FUTURE,
  organizer: { name: 'Lagos Live', email: 'org@example.com' },
  _count: { events: 2 },
  ...over,
});

describe('previewInvite (what the landing page may show before sign-in)', () => {
  it('returns the invite details for a live token', async () => {
    const p = await previewInvite('tok', fakeDb(pending()), NOW);
    expect(p).toEqual({
      state: 'VALID',
      email: 'ada@example.com',
      role: 'SCANNER',
      organizerName: 'Lagos Live',
      allEvents: false,
      eventCount: 2,
      accountExists: false,
    });
  });

  it('tells the page to sign in (not sign up) when the invited address already has an account', async () => {
    const p = await previewInvite('tok', fakeDb(pending(), true), NOW);
    expect(p.state === 'VALID' && p.accountExists).toBe(true);
  });

  it('falls back to the organizer email when they have no display name', async () => {
    const p = await previewInvite('tok', fakeDb(pending({ organizer: { name: '', email: 'org@example.com' } })), NOW);
    expect(p.state === 'VALID' && p.organizerName).toBe('org@example.com');
  });

  it('is EXPIRED once past inviteExpiresAt, without exposing the invited address', async () => {
    const p = await previewInvite('tok', fakeDb(pending({ inviteExpiresAt: PAST })), NOW);
    expect(p).toEqual({ state: 'EXPIRED', organizerName: 'Lagos Live' });
  });

  it('is an opaque INVALID for unknown, used, revoked or oversized tokens', async () => {
    expect(await previewInvite('nope', fakeDb(pending()), NOW)).toEqual({ state: 'INVALID' });
    expect(await previewInvite('tok', fakeDb(pending({ status: 'ACTIVE' })), NOW)).toEqual({ state: 'INVALID' });
    expect(await previewInvite('tok', fakeDb(pending({ status: 'REVOKED' })), NOW)).toEqual({ state: 'INVALID' });
    expect(await previewInvite('', fakeDb(pending()), NOW)).toEqual({ state: 'INVALID' });
    expect(await previewInvite('x'.repeat(201), fakeDb(pending()), NOW)).toEqual({ state: 'INVALID' });
  });
});

describe('requirePendingInvite (proof of mailbox for invited sign-up)', () => {
  it('returns the invitation row for a live token', async () => {
    const row = await requirePendingInvite('tok', fakeDb(pending()), NOW);
    expect(row.email).toBe('ada@example.com');
  });

  it('rejects unknown/used tokens as NOT_FOUND and expired ones as EXPIRED', async () => {
    await expect(requirePendingInvite('nope', fakeDb(pending()), NOW)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(requirePendingInvite('tok', fakeDb(pending({ status: 'ACTIVE' })), NOW)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(requirePendingInvite('tok', fakeDb(pending({ inviteExpiresAt: PAST })), NOW)).rejects.toMatchObject({ code: 'EXPIRED' });
    await expect(requirePendingInvite('tok', fakeDb(pending({ inviteExpiresAt: null })), NOW)).rejects.toBeInstanceOf(StaffError);
  });
});

describe('invite-verified marker (auth layer)', () => {
  it('is off by default, so ordinary sign-ups still need email verification', () => {
    expect(isInviteVerified('ada@example.com')).toBe(false);
  });

  it('applies only to the exact validated address, only inside the scope', async () => {
    await inviteVerifiedEmail.run({ email: 'ada@example.com' }, async () => {
      expect(isInviteVerified('ada@example.com')).toBe(true);
      expect(isInviteVerified('  ADA@example.com ')).toBe(true); // email normalisation
      expect(isInviteVerified('someone-else@example.com')).toBe(false);
      await Promise.resolve(); // survives awaits within the same request
      expect(isInviteVerified('ada@example.com')).toBe(true);
    });
    expect(isInviteVerified('ada@example.com')).toBe(false); // does not leak after the scope ends
  });

  it('does not leak between concurrent requests', async () => {
    const seen: Record<string, boolean> = {};
    await Promise.all([
      inviteVerifiedEmail.run({ email: 'a@example.com' }, async () => {
        await new Promise((r) => setTimeout(r, 10));
        seen.aSeesB = isInviteVerified('b@example.com');
        seen.aSeesA = isInviteVerified('a@example.com');
      }),
      inviteVerifiedEmail.run({ email: 'b@example.com' }, async () => {
        seen.bSeesA = isInviteVerified('a@example.com');
        seen.bSeesB = isInviteVerified('b@example.com');
      }),
    ]);
    expect(seen).toEqual({ aSeesB: false, aSeesA: true, bSeesA: false, bSeesB: true });
  });
});

describe('StaffEventsList', () => {
  const row = (over: Partial<StaffEventRow> = {}): StaffEventRow => ({
    event: {
      id: 'ev1',
      title: 'Owambe Night',
      slug: 'owambe-night',
      startDateTime: new Date('2026-12-20T18:00:00Z'),
      endDateTime: new Date('2026-12-20T23:00:00Z'),
      publishedStatus: 'PUBLISHED',
      coverImageUrl: null,
      venueName: 'Eko Hotel',
    },
    organizer: { id: 'org1', name: 'Lagos Live' },
    staffId: 's1',
    role: 'SCANNER',
    permissions: ['VIEW_EVENTS', 'SCAN_TICKETS', 'VIEW_CHECKIN_STATS'],
    ...over,
  });
  const html = (rows: StaffEventRow[]) => renderToStaticMarkup(createElement(StaffEventsList, { rows }));

  it("shows the organizer's event with the organizer's name, venue and role", () => {
    const out = html([row()]);
    expect(out).toContain('Owambe Night');
    expect(out).toContain('Organized by Lagos Live');
    expect(out).toContain('Eko Hotel');
    expect(out).toContain('Ticket Scanner');
  });

  it('a scanner gets the scanner link and nothing that edits the event or prints tickets', () => {
    const out = html([row()]);
    expect(out).toContain('/dashboard/scanner/ev1');
    expect(out).not.toContain('/edit');
    expect(out).not.toContain('/tickets/generate');
  });

  it('a manager gets edit (and print only if granted)', () => {
    const manager = row({ role: 'MANAGER', permissions: ['VIEW_EVENTS', 'MANAGE_EVENTS', 'SCAN_TICKETS'] });
    const out = html([manager]);
    expect(out).toContain('/dashboard/events/ev1/edit');
    expect(out).toContain('/dashboard/scanner/ev1');
    expect(out).not.toContain('/tickets/generate');
    expect(html([row({ role: 'MANAGER', permissions: ['VIEW_EVENTS', 'GENERATE_TICKETS'] })])).toContain('/dashboard/events/ev1/tickets/generate');
  });

  it('only links the public page for published events', () => {
    expect(html([row()])).toContain('/events/owambe-night');
    expect(html([row({ event: { ...row().event, publishedStatus: 'DRAFT' } })])).not.toContain('/events/owambe-night');
  });

  it('shows a helpful empty state', () => {
    expect(html([])).toContain('No events are assigned to you yet');
  });
});
