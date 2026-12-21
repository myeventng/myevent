import { describe, it, expect } from 'vitest';
import {
  mergeSelections, planMissing, chunk, newTicketId, lockIsStale, createMissingTickets,
  InsufficientStockError, LOCK_STALE_MS, TICKET_BATCH_SIZE, type FulfillDb,
} from '@/lib/orders/fulfillment';

describe('mergeSelections', () => {
  it('sums the same ticket type and drops invalid rows', () => {
    const r = mergeSelections([
      { ticketTypeId: 'a', quantity: 60, name: 'Regular' },
      { ticketTypeId: 'a', quantity: 40 },
      { ticketTypeId: 'b', quantity: 0 },
      { ticketTypeId: 'c', quantity: -3 },
      { ticketTypeId: 'd', quantity: 1.5 },
      { ticketTypeId: '', quantity: 2 },
      { quantity: 2 },
      null,
    ]);
    expect(r).toEqual([{ ticketTypeId: 'a', quantity: 100, name: 'Regular' }]);
  });
  it('returns [] for non-arrays', () => {
    expect(mergeSelections(undefined)).toEqual([]);
    expect(mergeSelections('x')).toEqual([]);
  });
});

describe('planMissing', () => {
  it('only plans what is not already created (resume after a partial run)', () => {
    const plan = planMissing(
      [{ ticketTypeId: 'a', quantity: 100 }, { ticketTypeId: 'b', quantity: 3 }],
      new Map([['a', 50], ['b', 3]]),
    );
    expect(plan).toEqual([{ ticketTypeId: 'a', name: undefined, wanted: 100, have: 50, missing: 50 }]);
  });
  it('plans nothing when everything exists', () => {
    expect(planMissing([{ ticketTypeId: 'a', quantity: 5 }], new Map([['a', 9]]))).toEqual([]);
  });
});

describe('helpers', () => {
  it('chunk splits evenly with a remainder', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
  });
  it('newTicketId keeps the TKT- shape and is unique across a big burst', () => {
    const ids = new Set(Array.from({ length: 5000 }, newTicketId));
    expect(ids.size).toBe(5000);
    for (const id of ids) expect(id).toMatch(/^TKT-[0-9A-Z]+-[0-9A-F]{10}$/);
  });
  it('lockIsStale: fresh lock is held, old lock is abandoned, no lock is not stale', () => {
    const now = new Date('2026-12-21T10:00:00Z');
    expect(lockIsStale(null, now)).toBe(false);
    expect(lockIsStale(new Date(now.getTime() - 10_000), now)).toBe(false);
    expect(lockIsStale(new Date(now.getTime() - LOCK_STALE_MS), now)).toBe(true);
  });
});

// A tiny in-memory database that models just what createMissingTickets touches.
function fakeDb(opts: { stock: Record<string, number>; existing?: Record<string, number>; failOnBatch?: number }) {
  const state = {
    stock: { ...opts.stock },
    tickets: [] as Array<{ ticketTypeId: string; ticketId: string; orderId: string; qrCodeData: string; userId: string | null }>,
    batches: 0,
    txCount: 0,
  };
  for (const [t, n] of Object.entries(opts.existing ?? {})) {
    for (let i = 0; i < n; i++) state.tickets.push({ ticketTypeId: t, ticketId: `OLD-${t}-${i}`, orderId: 'o1', qrCodeData: '', userId: null });
  }
  const db: FulfillDb = {
    ticket: {
      groupBy: async () => {
        const m = new Map<string, number>();
        for (const t of state.tickets) m.set(t.ticketTypeId, (m.get(t.ticketTypeId) ?? 0) + 1);
        return Array.from(m, ([ticketTypeId, n]) => ({ ticketTypeId, _count: { _all: n } }));
      },
    },
    // Real transactions are all-or-nothing: work on a copy and only keep it if the callback succeeds.
    $transaction: async (fn) => {
      state.txCount++;
      const snapshot = { stock: { ...state.stock }, tickets: [...state.tickets] };
      try {
        const r = await fn({
          ticketType: {
            updateMany: async ({ where, data }: any) => {
              if (state.stock[where.id] >= where.quantity.gte) {
                state.stock[where.id] -= data.quantity.decrement;
                return { count: 1 };
              }
              return { count: 0 };
            },
          },
          ticket: {
            createMany: async ({ data }: any) => {
              state.batches++;
              if (opts.failOnBatch && state.batches === opts.failOnBatch) throw new Error('boom: connection dropped');
              state.tickets.push(...data);
              return { count: data.length };
            },
          },
        });
        return r;
      } catch (e) {
        state.stock = snapshot.stock;
        state.tickets = snapshot.tickets;
        throw e;
      }
    },
  };
  return { db, state };
}

const base = { orderId: 'o1', eventId: 'e1', buyerId: null, isGuestPurchase: true, guestEmail: 'g@x.com', guestName: 'Guest' };

describe('createMissingTickets: the 100-ticket order', () => {
  it('creates all 100 in batches, deducts exactly 100 from stock, and every ticket id is unique', async () => {
    const { db, state } = fakeDb({ stock: { reg: 255 } });
    const r = await createMissingTickets(db, { ...base, selections: [{ ticketTypeId: 'reg', quantity: 100 }] });
    expect(r.created).toBe(100);
    expect(state.tickets).toHaveLength(100);
    expect(new Set(state.tickets.map((t) => t.ticketId)).size).toBe(100);
    expect(state.stock.reg).toBe(155);
    expect(state.txCount).toBe(Math.ceil(100 / TICKET_BATCH_SIZE));
  });
  it('each ticket carries the order, guest details and a scannable payload', async () => {
    const { db, state } = fakeDb({ stock: { reg: 10 } });
    await createMissingTickets(db, { ...base, selections: [{ ticketTypeId: 'reg', quantity: 2 }] });
    const t = state.tickets[0];
    expect(t.orderId).toBe('o1');
    expect(JSON.parse(t.qrCodeData)).toMatchObject({ type: 'EVENT_TICKET', ticketId: t.ticketId, orderId: 'o1', eventId: 'e1', isGuestPurchase: true, guestEmail: 'g@x.com' });
  });
  it('is idempotent: running it again on a finished order creates nothing and deducts nothing', async () => {
    const { db, state } = fakeDb({ stock: { reg: 255 } });
    const input = { ...base, selections: [{ ticketTypeId: 'reg', quantity: 100 }] };
    await createMissingTickets(db, input);
    const again = await createMissingTickets(db, input);
    expect(again.created).toBe(0);
    expect(state.tickets).toHaveLength(100);
    expect(state.stock.reg).toBe(155);
  });
  it('resumes after a crash part-way: the failed batch rolls back whole, the retry finishes the rest, totals are exact', async () => {
    const { db, state } = fakeDb({ stock: { reg: 255 }, failOnBatch: 2 });
    const input = { ...base, selections: [{ ticketTypeId: 'reg', quantity: 100 }] };
    await expect(createMissingTickets(db, input)).rejects.toThrow('boom');
    expect(state.tickets).toHaveLength(50); // first batch survived
    expect(state.stock.reg).toBe(205); // ...and its stock deduction with it; the failed batch deducted nothing
    const retry = await createMissingTickets(db, input);
    expect(retry.created).toBe(50);
    expect(state.tickets).toHaveLength(100);
    expect(state.stock.reg).toBe(155);
  });
  it('refuses to oversell: stock never goes negative and the batch writes nothing', async () => {
    const { db, state } = fakeDb({ stock: { reg: 30 } });
    await expect(createMissingTickets(db, { ...base, selections: [{ ticketTypeId: 'reg', quantity: 100, name: 'Regular' }] }))
      .rejects.toBeInstanceOf(InsufficientStockError);
    expect(state.stock.reg).toBe(30);
    expect(state.tickets).toHaveLength(0);
  });
  it('handles several ticket types and counts existing tickets per type', async () => {
    const { db, state } = fakeDb({ stock: { reg: 100, vip: 10 }, existing: { vip: 2 } });
    await createMissingTickets(db, { ...base, selections: [{ ticketTypeId: 'reg', quantity: 60 }, { ticketTypeId: 'vip', quantity: 5 }] });
    expect(state.tickets.filter((t) => t.ticketTypeId === 'reg')).toHaveLength(60);
    expect(state.tickets.filter((t) => t.ticketTypeId === 'vip')).toHaveLength(5); // 2 existing + 3 new
    expect(state.stock).toEqual({ reg: 40, vip: 7 });
  });
});
