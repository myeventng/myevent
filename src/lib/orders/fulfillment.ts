// Ticket creation for a paid order, built to survive large orders (100+ tickets) and to be re-run safely.
//
//  * Tickets are created in small batches. Each batch is its own short transaction that also takes the
//    matching stock off the ticket type, so "tickets created" and "stock deducted" can never disagree.
//  * It is resumable: tickets that already exist for the order (from an attempt that died part-way) are
//    counted and only the remainder is created. Running it twice never double-issues.
//  * Pure planning helpers are exported separately so they can be tested without a database.

import crypto from 'crypto';

export const TICKET_BATCH_SIZE = 50;
/** A processing lock older than this is treated as abandoned (the function that took it was killed). */
export const LOCK_STALE_MS = 3 * 60_000;
export const MAX_TICKETS_PER_SELECTION = 5000;

export type TicketSelection = { ticketTypeId: string; quantity: number; name?: string };
export type PlanItem = { ticketTypeId: string; name?: string; wanted: number; have: number; missing: number };

export class InsufficientStockError extends Error {
  constructor(public readonly ticketName: string) {
    super(`Insufficient tickets available for ${ticketName}`);
    this.name = 'InsufficientStockError';
  }
}

/** Sums selections per ticket type and drops anything that is not a positive whole number. */
export function mergeSelections(input: unknown): TicketSelection[] {
  if (!Array.isArray(input)) return [];
  const byType = new Map<string, TicketSelection>();
  for (const raw of input) {
    const s = raw as Partial<TicketSelection> | null;
    const qty = Number(s?.quantity);
    if (!s || typeof s.ticketTypeId !== 'string' || !s.ticketTypeId) continue;
    if (!Number.isInteger(qty) || qty <= 0) continue;
    const prev = byType.get(s.ticketTypeId);
    const quantity = Math.min((prev?.quantity ?? 0) + qty, MAX_TICKETS_PER_SELECTION);
    byType.set(s.ticketTypeId, { ticketTypeId: s.ticketTypeId, quantity, name: prev?.name ?? s.name });
  }
  return Array.from(byType.values());
}

/** What still has to be created, given how many tickets of each type already exist for the order. */
export function planMissing(selections: TicketSelection[], have: Map<string, number>): PlanItem[] {
  return selections
    .map((s) => {
      const h = have.get(s.ticketTypeId) ?? 0;
      return { ticketTypeId: s.ticketTypeId, name: s.name, wanted: s.quantity, have: h, missing: Math.max(0, s.quantity - h) };
    })
    .filter((p) => p.missing > 0);
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Same `TKT-<time>-<random>` shape as before, but with cryptographic randomness so a big batch cannot collide. */
export function newTicketId(): string {
  return `TKT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

export function lockIsStale(lockAt: Date | null | undefined, now: Date = new Date()): boolean {
  return !!lockAt && now.getTime() - new Date(lockAt).getTime() >= LOCK_STALE_MS;
}

// Minimal structural types so this module does not depend on the generated Prisma client.
export interface FulfillTx {
  ticketType: { updateMany(args: any): Promise<{ count: number }> };
  ticket: { createMany(args: any): Promise<{ count: number }> };
}
export interface FulfillDb {
  ticket: { groupBy(args: any): Promise<Array<{ ticketTypeId: string; _count: { _all: number } }>> };
  $transaction<T>(fn: (tx: FulfillTx) => Promise<T>, opts?: { maxWait?: number; timeout?: number }): Promise<T>;
}

export type CreateTicketsInput = {
  orderId: string;
  eventId: string;
  buyerId: string | null;
  selections: TicketSelection[];
  isGuestPurchase: boolean;
  guestEmail?: string;
  guestName?: string;
  /** Names for error messages; falls back to the selection's own name. */
  ticketTypeNames?: Map<string, string>;
};

/**
 * Creates whatever tickets the order is still missing. Throws InsufficientStockError if a ticket type has
 * run out (nothing for that batch is written). Returns how many were created in this run.
 */
export async function createMissingTickets(db: FulfillDb, p: CreateTicketsInput): Promise<{ created: number }> {
  const existing = await db.ticket.groupBy({ by: ['ticketTypeId'], where: { orderId: p.orderId }, _count: { _all: true } });
  const have = new Map(existing.map((g) => [g.ticketTypeId, g._count._all]));
  const plan = planMissing(p.selections, have);

  let created = 0;
  for (const item of plan) {
    const name = p.ticketTypeNames?.get(item.ticketTypeId) ?? item.name ?? 'selected type';
    for (const size of chunkSizes(item.missing, TICKET_BATCH_SIZE)) {
      await db.$transaction(
        async (tx) => {
          // Guarded decrement: succeeds only if enough stock is left, so stock can never go negative.
          const dec = await tx.ticketType.updateMany({
            where: { id: item.ticketTypeId, quantity: { gte: size } },
            data: { quantity: { decrement: size } },
          });
          if (dec.count !== 1) throw new InsufficientStockError(name);

          const now = new Date();
          const rows = Array.from({ length: size }, () => {
            const ticketId = newTicketId();
            return {
              ticketId,
              userId: p.buyerId || null,
              ticketTypeId: item.ticketTypeId,
              orderId: p.orderId,
              status: 'UNUSED' as const,
              purchasedAt: now,
              qrCodeData: JSON.stringify({
                type: 'EVENT_TICKET',
                ticketId,
                eventId: p.eventId,
                userId: p.buyerId || null,
                orderId: p.orderId,
                isGuestPurchase: p.isGuestPurchase,
                guestEmail: p.guestEmail,
                guestName: p.guestName,
                issuedAt: Date.now(),
              }),
            };
          });
          await tx.ticket.createMany({ data: rows });
        },
        { maxWait: 10_000, timeout: 20_000 },
      );
      created += size;
    }
  }
  return { created };
}

function chunkSizes(total: number, size: number): number[] {
  const out: number[] = [];
  for (let left = total; left > 0; left -= size) out.push(Math.min(size, left));
  return out;
}
