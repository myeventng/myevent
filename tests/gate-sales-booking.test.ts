// The booking card after the event has started: closed (default) vs "buy at the gate" (organizer opt-in).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/actions/order.actions', () => ({ initiateOrder: vi.fn() }));
vi.mock('@/lib/auth-client', () => ({ useSession: () => ({ data: null, refetch: vi.fn() }) }));
vi.mock('@/components/auth/auth-modal', () => ({ AuthModal: () => null }));

import { EventTicketBooking } from '@/components/events/clientside/event-ticket-booking';

const NOW = new Date('2026-12-20T20:00:00Z');
const ticketTypes = [{ id: 't1', name: 'Regular', price: 5000, quantity: 10 }] as never;

const card = (over: Record<string, unknown>) =>
  renderToStaticMarkup(
    createElement(EventTicketBooking, {
      event: { id: 'e1', title: 'Show', isFree: false, slug: 'show', startDateTime: '2026-12-20T18:00:00Z', endDateTime: '2026-12-20T23:00:00Z', ...over },
      ticketTypes,
    } as never),
  );

describe('booking card once the event has started', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());

  it('default (opt-in off): says online sales have closed, not "ended", and offers no purchase UI', () => {
    const html = card({});
    expect(html).toContain('online ticket sales have closed');
    expect(html).not.toContain('already ended');
    expect(html).not.toContain('gate');
  });

  it('opt-in on, event under way: tells visitors tickets are sold at the gate', () => {
    const html = card({ gateSalesEnabled: true });
    expect(html).toContain('Tickets at the gate');
    expect(html).toContain('available to buy at the gate');
  });

  it('opt-in on but the event has ended: no gate notice, says it ended', () => {
    const html = card({ gateSalesEnabled: true, endDateTime: '2026-12-20T19:00:00Z' });
    expect(html).toContain('already ended');
    expect(html).not.toContain('Tickets at the gate');
  });

  it('before the start: the normal purchase card, no closed/gate messaging, whatever the opt-in', () => {
    const html = card({ gateSalesEnabled: true, startDateTime: '2026-12-21T18:00:00Z', endDateTime: '2026-12-21T23:00:00Z' });
    expect(html).not.toContain('Tickets at the gate');
    expect(html).not.toContain('online ticket sales have closed');
    expect(html).toContain('Regular');
  });
});
