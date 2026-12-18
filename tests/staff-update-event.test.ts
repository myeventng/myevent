// updateEvent for a team member (staff Manager): small edits keep a live event live, a date change sends
// it back to review, and once the event has started the date cannot be changed at all.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  session: null as null | { user: { id: string; role: string; subRole: string } },
  access: null as null | Record<string, unknown>,
  existing: null as null | Record<string, unknown>,
  hasProfile: true,
  updates: [] as Record<string, unknown>[],
  notified: [] as string[],
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: async () => state.session } } }));
vi.mock('@/lib/share-image-server', () => ({
  validateAndMeasureShareImage: async () => ({}),
  validateAndMeasureMobileImage: async () => ({}),
  ShareImageError: class extends Error {},
}));
vi.mock('@/lib/staff/access', () => ({
  resolveEventAccess: async () => state.access,
  can: (a: { permissions: Set<string> } | null, p: string) => !!a && a.permissions.has(p),
}));
vi.mock('@/actions/notification.actions', () => ({
  createEventNotification: async (_id: string, kind: string) => { state.notified.push(kind); },
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    organizerProfile: { findUnique: async () => (state.hasProfile ? { id: 'p1' } : null) },
    event: {
      findUnique: async () => state.existing,
      update: async ({ data }: { data: Record<string, unknown> }) => { state.updates.push(data); return { id: 'e1', slug: 'show', ...data }; },
    },
  },
}));

import { updateEvent } from '@/actions/event.actions';

const H = 3_600_000;
const NOW = Date.now();

function setup(opts: { started: boolean; status?: string; actor?: 'manager' | 'organizer-also-staff' | 'stranger' | 'owner' }) {
  const start = new Date(NOW + (opts.started ? -H : 24 * H));
  const end = new Date(NOW + (opts.started ? 3 * H : 27 * H));
  state.existing = { id: 'e1', userId: 'org1', title: 'Show', slug: 'show', tags: [], publishedStatus: opts.status ?? 'PUBLISHED', startDateTime: start, endDateTime: end };
  const actor = opts.actor ?? 'manager';
  state.session = { user: { id: actor === 'owner' ? 'org1' : 'u2', role: 'USER', subRole: actor === 'organizer-also-staff' || actor === 'owner' ? 'ORGANIZER' : 'ORDINARY' } };
  state.access = actor === 'stranger' ? null : actor === 'owner' ? null : { eventId: 'e1', organizerId: 'org1', via: 'STAFF', staffId: 's1', permissions: new Set(['MANAGE_EVENTS', 'VIEW_EVENTS']) };
  state.hasProfile = true;
  state.updates = [];
  state.notified = [];
  return { start, end };
}

const payload = (start: Date, end: Date, over: Record<string, unknown> = {}) => ({
  id: 'e1', title: 'Show', description: 'edited', tagIds: [], venueId: 'v1', eventType: 'STANDARD', isFree: false,
  startDateTime: start, endDateTime: end, publishedStatus: 'PUBLISHED', ...over,
});

describe('manager edits BEFORE the event starts', () => {
  it('a description-only save keeps the event PUBLISHED and does not re-submit it for review', async () => {
    const { start, end } = setup({ started: false });
    const r = await updateEvent(payload(start, end));
    expect(r.success).toBe(true);
    expect(state.updates[0].publishedStatus).toBe('PUBLISHED');
    expect(state.notified).toEqual([]);
  });
  it('moving the date sends it back to review', async () => {
    const { start, end } = setup({ started: false });
    const r = await updateEvent(payload(new Date(start.getTime() + H), new Date(end.getTime() + H)));
    expect(r.success).toBe(true);
    expect(state.updates[0].publishedStatus).toBe('PENDING_REVIEW');
    expect(state.notified).toEqual(['EVENT_SUBMITTED']);
  });
  it('a save of something that was not published never publishes it', async () => {
    const { start, end } = setup({ started: false, status: 'DRAFT' });
    await updateEvent(payload(start, end));
    expect(state.updates[0].publishedStatus).toBe('PENDING_REVIEW');
  });
  it('an explicit draft request is honoured', async () => {
    const { start, end } = setup({ started: false });
    await updateEvent(payload(start, end, { publishedStatus: 'DRAFT' }));
    expect(state.updates[0].publishedStatus).toBe('DRAFT');
  });
});

describe('manager edits AFTER the event has started', () => {
  it('cannot move the date or time, and nothing is written', async () => {
    const { start, end } = setup({ started: true });
    const moved = await updateEvent(payload(start, new Date(end.getTime() + 5 * H)));
    const movedStart = await updateEvent(payload(new Date(start.getTime() + H), end));
    expect(moved.success).toBe(false);
    expect(movedStart.success).toBe(false);
    expect(moved.message).toMatch(/started/i);
    expect(state.updates).toEqual([]);
  });
  it('can still make a small edit, and the live event stays PUBLISHED', async () => {
    const { start, end } = setup({ started: true });
    const r = await updateEvent(payload(start, end));
    expect(r.success).toBe(true);
    expect(state.updates[0].publishedStatus).toBe('PUBLISHED');
  });
});

describe('who may use the staff path', () => {
  it('a stranger with no membership is refused', async () => {
    const { start, end } = setup({ started: false, actor: 'stranger' });
    const r = await updateEvent(payload(start, end));
    expect(r.success).toBe(false);
    expect(state.updates).toEqual([]);
  });
  it('an organizer in their own right can still manage ANOTHER organizer\'s event as a team member', async () => {
    const { start, end } = setup({ started: false, actor: 'organizer-also-staff' });
    const r = await updateEvent(payload(start, end));
    expect(r.success).toBe(true);
    expect(state.updates[0].publishedStatus).toBe('PUBLISHED');
  });
  it('...but is still bound by the lock after the start', async () => {
    const { start, end } = setup({ started: true, actor: 'organizer-also-staff' });
    const r = await updateEvent(payload(new Date(start.getTime() + H), end));
    expect(r.success).toBe(false);
  });
  it('an organizer with no membership on someone else\'s event is refused', async () => {
    const { start, end } = setup({ started: false, actor: 'organizer-also-staff' });
    state.access = null;
    const r = await updateEvent(payload(start, end));
    expect(r.success).toBe(false);
    expect(state.updates).toEqual([]);
  });
});

describe('the owner is unchanged', () => {
  it('the organizer\'s own edit still goes to review, and may change dates after the start', async () => {
    const { start, end } = setup({ started: true, actor: 'owner' });
    const r = await updateEvent(payload(new Date(start.getTime() - H), end));
    expect(r.success).toBe(true);
    expect(state.updates[0].publishedStatus).toBe('PENDING_REVIEW');
  });
});
