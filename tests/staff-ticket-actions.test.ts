// Server-side enforcement for a team member (staff Manager) changing ticket types:
// allowed before the event starts (price changes send a live event back to review),
// locked once it has started, and never available to someone with no access.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  session: null as null | { user: { id: string; role: string; subRole: string } },
  access: null as null | Record<string, unknown>,
  event: null as null | Record<string, unknown>,
  ticketType: null as null | Record<string, unknown>,
  calls: [] as string[],
  reviewRows: 1,
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: async () => state.session } } }));
vi.mock('@/lib/staff/access', () => ({
  resolveEventAccess: async () => state.access,
  can: (a: { permissions: Set<string> } | null, p: string) => !!a && a.permissions.has(p),
  isOwnerOrAdmin: () => false,
}));
vi.mock('@/actions/notification.actions', () => ({
  createEventNotification: async (_id: string, kind: string) => { state.calls.push(`notify:${kind}`); },
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    event: {
      findUnique: async () => state.event,
      updateMany: async () => { state.calls.push('event.updateMany'); return { count: state.reviewRows }; },
    },
    ticketType: {
      findUnique: async () => state.ticketType,
      create: async ({ data }: { data: Record<string, unknown> }) => { state.calls.push('ticketType.create'); return { id: 'new', ...data }; },
      update: async ({ data }: { data: Record<string, unknown> }) => { state.calls.push('ticketType.update'); return { id: 'tt1', ...data }; },
      delete: async () => { state.calls.push('ticketType.delete'); return {}; },
    },
  },
}));

import { createTicketType, updateTicketType, deleteTicketType } from '@/actions/ticket.actions';

const FUTURE = new Date(Date.now() + 86_400_000);
const PAST = new Date(Date.now() - 3_600_000);
const base = { name: 'Regular', price: 5000, quantity: 10, eventId: 'e1' };

function setup(opts: { started: boolean; staff?: boolean; sold?: number }) {
  const event = { id: 'e1', userId: 'org1', startDateTime: opts.started ? PAST : FUTURE, endDateTime: opts.started ? FUTURE : new Date(FUTURE.getTime() + 3_600_000), publishedStatus: 'PUBLISHED' };
  state.event = event;
  state.ticketType = { id: 'tt1', eventId: 'e1', price: 5000, quantity: 10, event, tickets: Array.from({ length: opts.sold ?? 0 }) };
  state.session = { user: { id: 'mgr1', role: 'USER', subRole: 'ORDINARY' } };
  state.access = opts.staff === false ? null : { eventId: 'e1', organizerId: 'org1', via: 'STAFF', staffId: 's1', permissions: new Set(['MANAGE_EVENTS', 'VIEW_EVENTS']) };
  state.calls = [];
  state.reviewRows = 1;
}

beforeEach(() => setup({ started: false }));

describe('a manager changing ticket types BEFORE the event starts', () => {
  it('may change a price, and the live event is sent back to review', async () => {
    const r = await updateTicketType({ ...base, id: 'tt1', price: 6500 });
    expect(r.success).toBe(true);
    expect(r.sentForReview).toBe(true);
    expect(state.calls).toEqual(['ticketType.update', 'event.updateMany', 'notify:EVENT_SUBMITTED']);
  });
  it('may change only name/quantity without any review', async () => {
    const r = await updateTicketType({ ...base, id: 'tt1', name: 'Regular+', quantity: 40 });
    expect(r.success).toBe(true);
    expect(r.sentForReview).toBe(false);
    expect(state.calls).toEqual(['ticketType.update']);
  });
  it('may add and remove ticket types (each sends the event to review)', async () => {
    const c = await createTicketType({ ...base, name: 'VIP', price: 20000 });
    expect(c.success).toBe(true);
    expect(c.sentForReview).toBe(true);
    const d = await deleteTicketType('tt1');
    expect(d.success).toBe(true);
    expect(d.sentForReview).toBe(true);
  });
  it('does not claim a review when the event was not live (nothing to take down)', async () => {
    state.reviewRows = 0;
    const r = await updateTicketType({ ...base, id: 'tt1', price: 6500 });
    expect(r.success).toBe(true);
    expect(r.sentForReview).toBe(false);
    expect(state.calls).not.toContain('notify:EVENT_SUBMITTED');
  });
});

describe('a manager changing ticket types AFTER the event has started', () => {
  beforeEach(() => setup({ started: true }));

  it('cannot change a price, and nothing is written', async () => {
    const r = await updateTicketType({ ...base, id: 'tt1', price: 1 });
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/started/i);
    expect(state.calls).toEqual([]);
  });
  it('cannot add or remove ticket types, and nothing is written', async () => {
    const c = await createTicketType({ ...base, name: 'Cheap', price: 1 });
    const d = await deleteTicketType('tt1');
    expect(c.success).toBe(false);
    expect(d.success).toBe(false);
    expect(state.calls).toEqual([]);
  });
  it('can still adjust name and quantity (price unchanged), with no review', async () => {
    const r = await updateTicketType({ ...base, id: 'tt1', name: 'Regular (late)', quantity: 99 });
    expect(r.success).toBe(true);
    expect(r.sentForReview).toBe(false);
    expect(state.calls).toEqual(['ticketType.update']);
  });
});

describe('someone with no access to the event', () => {
  beforeEach(() => setup({ started: false, staff: false }));
  it('is refused for create, update and delete', async () => {
    expect((await createTicketType({ ...base })).success).toBe(false);
    expect((await updateTicketType({ ...base, id: 'tt1', price: 1 })).success).toBe(false);
    expect((await deleteTicketType('tt1')).success).toBe(false);
    expect(state.calls).toEqual([]);
  });
  it('is refused when only a lesser permission is held (no MANAGE_EVENTS)', async () => {
    state.access = { eventId: 'e1', organizerId: 'org1', via: 'STAFF', staffId: 's1', permissions: new Set(['SCAN_TICKETS']) };
    expect((await updateTicketType({ ...base, id: 'tt1', price: 1 })).success).toBe(false);
    expect(state.calls).toEqual([]);
  });
});
