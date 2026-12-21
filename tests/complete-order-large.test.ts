// The incident: a guest paid for 100 tickets, Paystack took the money, ticket creation failed and the order
// was left FAILED with no tickets and the stock untouched. These tests pin the fixed behaviour.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, any>;
const st = vi.hoisted(() => ({
  order: null as any,
  stock: 255,
  tickets: [] as any[],
  session: null as any,
  paystack: { ok: true, amount: 70000000 } as { ok: boolean; amount: number },
  failBatchAt: 0,
  batches: 0,
  emails: [] as any[],
  audits: [] as any[],
  afterQueue: [] as Array<() => Promise<void> | void>,
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('next/server', () => ({ after: (fn: () => Promise<void> | void) => { st.afterQueue.push(fn); } }));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: async () => st.session } } }));
vi.mock('@/lib/platform-settings', () => ({ getCachedSetting: async () => 'sk_test' }));
vi.mock('@/lib/commission-service', () => ({ calculateCommissionForAmount: () => ({}), orderCommissionSnapshot: () => ({}) }));
vi.mock('@/lib/commission-visibility', () => ({ getCommissionVisibility: async () => ({}) }));
vi.mock('@/actions/notification.actions', () => ({ createTicketNotification: async () => {} }));
vi.mock('@/lib/email-service', () => ({
  TICKET_EMAIL_BATCH_SIZE: 10,
  emailService: { sendTicketEmail: async (o: any, t: any[]) => { st.emails.push({ order: o, count: t.length }); } },
}));

function fullOrder() {
  const o = st.order;
  return {
    ...o,
    buyer: null,
    event: {
      id: 'ev1', isFree: false, title: 'HAMMERBOI LIVE IN CONCERT',
      ticketTypes: [{ id: 'reg', name: 'Regular', quantity: st.stock }],
      venue: { city: {} },
    },
    tickets: st.tickets,
    _count: { tickets: st.tickets.length },
  };
}

vi.mock('@/lib/prisma', () => {
  const prisma: any = {
    order: {
      updateMany: async ({ where }: any) => {
        const lock = st.order.processingLockAt as Date | null;
        const lt = where.OR?.find((c: any) => c.processingLockAt?.lt)?.processingLockAt.lt as Date | undefined;
        const free = lock === null || (lt && lock < lt);
        if (!free) return { count: 0 };
        st.order.processingLockAt = new Date();
        return { count: 1 };
      },
      findUnique: async () => fullOrder(),
      update: async ({ data }: any) => { Object.assign(st.order, data); return fullOrder(); },
    },
    ticket: {
      groupBy: async () => {
        const m = new Map<string, number>();
        for (const t of st.tickets) m.set(t.ticketTypeId, (m.get(t.ticketTypeId) ?? 0) + 1);
        return [...m].map(([ticketTypeId, n]) => ({ ticketTypeId, _count: { _all: n } }));
      },
      findMany: async () => st.tickets.map((t) => ({ ...t, ticketType: {}, user: null })),
    },
    auditLog: { create: async ({ data }: any) => { st.audits.push(data); return {}; } },
    $transaction: async (fn: any) => {
      const snap = { stock: st.stock, tickets: [...st.tickets] };
      try {
        return await fn({
          ticketType: {
            updateMany: async ({ where, data }: any) => {
              if (st.stock >= where.quantity.gte) { st.stock -= data.quantity.decrement; return { count: 1 }; }
              return { count: 0 };
            },
          },
          ticket: {
            createMany: async ({ data }: any) => {
              st.batches++;
              if (st.failBatchAt && st.batches === st.failBatchAt) throw new Error('Transaction already closed');
              st.tickets.push(...data);
              return { count: data.length };
            },
          },
        });
      } catch (e) { st.stock = snap.stock; st.tickets = snap.tickets; throw e; }
    },
  };
  return { prisma };
});

import { completeOrder, recoverPaidOrder } from '@/actions/order.actions';

const NOTES = JSON.stringify({
  note: '', isGuestPurchase: true, guestEmail: 'ekundayodennisbolu@gmail.com', guestName: 'Dennis Ekundayo', guestPhone: '08141606986',
  selections: [{ ticketTypeId: 'reg', quantity: 100, price: 7000, name: ' Regular. (Admits 1 guest) ' }],
});

beforeEach(() => {
  st.order = {
    id: 'ord1', paystackId: 'order_1797608366278_tsg491ol5', paymentStatus: 'FAILED', totalAmount: 700000, quantity: 100,
    purchaseNotes: NOTES, processingLockAt: null, buyerId: null, eventId: 'ev1',
  };
  st.stock = 255; st.tickets = []; st.paystack = { ok: true, amount: 70000000 };
  st.failBatchAt = 0; st.batches = 0; st.emails = []; st.audits = []; st.afterQueue = [];
  st.session = { user: { id: 'adm1', role: 'ADMIN', subRole: 'STAFF' } };
  vi.stubGlobal('fetch', async () => ({
    json: async () => ({ status: true, data: { status: st.paystack.ok ? 'success' : 'failed', amount: st.paystack.amount } }),
  }));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function flushAfter() { for (const f of st.afterQueue.splice(0)) await f(); }

describe('completeOrder with a 100-ticket paid order', () => {
  it('creates all 100 tickets, takes 100 off the stock, completes the order and emails them in one go', async () => {
    st.order.paymentStatus = 'PENDING';
    const r = await completeOrder('ord1', st.order.paystackId);
    await flushAfter();
    expect(r.success).toBe(true);
    expect(st.tickets).toHaveLength(100);
    expect(st.stock).toBe(155);
    expect(st.order.paymentStatus).toBe('COMPLETED');
    expect(st.order.processingLockAt).toBeNull();
    expect(st.emails).toHaveLength(1);
    expect(st.emails[0].count).toBe(100);
    expect(st.emails[0].order.buyer.email).toBe('ekundayodennisbolu@gmail.com');
  });

  it('the email for a big order is deferred until after the response, not awaited inline', async () => {
    st.order.paymentStatus = 'PENDING';
    await completeOrder('ord1', st.order.paystackId);
    expect(st.emails).toHaveLength(0);
    expect(st.afterQueue).toHaveLength(1);
  });

  it('a database failure after payment is confirmed leaves the order PENDING and retryable, never FAILED', async () => {
    st.order.paymentStatus = 'PENDING';
    st.failBatchAt = 2;
    const r = await completeOrder('ord1', st.order.paystackId);
    expect(r.success).toBe(false);
    expect(r.retryable).toBe(true);
    expect(st.order.paymentStatus).toBe('PENDING');
    expect(st.order.processingLockAt).toBeNull();
    expect(st.tickets).toHaveLength(50);
    expect(st.stock).toBe(205);
    // The next attempt (Paystack webhook retry) finishes only the rest.
    const again = await completeOrder('ord1', st.order.paystackId);
    expect(again.success).toBe(true);
    expect(st.tickets).toHaveLength(100);
    expect(st.stock).toBe(155);
  });

  it('does not issue anything when Paystack says the payment was not successful', async () => {
    st.order.paymentStatus = 'PENDING';
    st.paystack.ok = false;
    const r = await completeOrder('ord1', st.order.paystackId);
    expect(r.success).toBe(false);
    expect(st.tickets).toHaveLength(0);
    expect(st.stock).toBe(255);
  });

  it('does not issue anything when the amount paid differs from the order total', async () => {
    st.order.paymentStatus = 'PENDING';
    st.paystack.amount = 7000000; // 10 tickets worth
    const r = await completeOrder('ord1', st.order.paystackId);
    expect(r.success).toBe(false);
    expect(st.tickets).toHaveLength(0);
  });

  it('refuses when the stock cannot cover the order, creating nothing', async () => {
    st.order.paymentStatus = 'PENDING';
    st.stock = 60;
    const r = await completeOrder('ord1', st.order.paystackId);
    expect(r.success).toBe(false);
    expect(r.message).toMatch(/Insufficient/);
    expect(st.tickets).toHaveLength(0);
    expect(st.stock).toBe(60);
  });

  it('respects a fresh processing lock but takes over one abandoned by a killed run', async () => {
    st.order.paymentStatus = 'PENDING';
    vi.useFakeTimers();
    try {
      st.order.processingLockAt = new Date();
      const p = completeOrder('ord1', st.order.paystackId);
      await vi.advanceTimersByTimeAsync(2500);
      const blocked = await p;
      expect(blocked.success).toBe(false);
      expect(blocked.message).toMatch(/being processed/);
      expect(st.tickets).toHaveLength(0);

      st.order.processingLockAt = new Date(Date.now() - 10 * 60_000);
      const r = await completeOrder('ord1', st.order.paystackId);
      expect(r.success).toBe(true);
      expect(st.tickets).toHaveLength(100);
    } finally { vi.useRealTimers(); }
  });
});

describe('recoverPaidOrder (the admin fix for the stuck order)', () => {
  it('recovers the FAILED order from the incident: 100 tickets, stock 255 to 155, audit entry written', async () => {
    const r = await recoverPaidOrder('ord1');
    await flushAfter();
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ ticketsCreated: 100, ticketsTotal: 100, status: 'COMPLETED' });
    expect(st.stock).toBe(155);
    expect(st.emails[0].count).toBe(100);
    expect(st.audits).toHaveLength(1);
    expect(st.audits[0]).toMatchObject({ userId: 'adm1', entity: 'ORDER_RECOVERY', entityId: 'ord1' });
  });

  it('is idempotent: a second click issues nothing more and does not touch the stock', async () => {
    await recoverPaidOrder('ord1');
    const again = await recoverPaidOrder('ord1');
    expect(again.success).toBe(true);
    expect(again.data?.ticketsCreated).toBe(0);
    expect(st.tickets).toHaveLength(100);
    expect(st.stock).toBe(155);
  });

  it('clears a stuck lock first', async () => {
    st.order.processingLockAt = new Date();
    const r = await recoverPaidOrder('ord1');
    expect(r.success).toBe(true);
    expect(st.tickets).toHaveLength(100);
  });

  it('never mints tickets for an order Paystack does not confirm, and puts it back to FAILED', async () => {
    st.paystack.ok = false;
    const r = await recoverPaidOrder('ord1');
    expect(r.success).toBe(false);
    expect(st.tickets).toHaveLength(0);
    expect(st.order.paymentStatus).toBe('FAILED');
  });

  it('is admin-only', async () => {
    st.session = { user: { id: 'u1', role: 'USER', subRole: 'ORDINARY' } };
    const r = await recoverPaidOrder('ord1');
    expect(r.success).toBe(false);
    expect(st.tickets).toHaveLength(0);
    st.session = null;
    expect((await recoverPaidOrder('ord1')).success).toBe(false);
  });

  it('will not issue tickets for a refunded order', async () => {
    st.order.paymentStatus = 'REFUNDED';
    const r = await recoverPaidOrder('ord1');
    expect(r.success).toBe(false);
    expect(st.tickets).toHaveLength(0);
  });
});
