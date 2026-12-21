import { describe, expect, it } from 'vitest';
import { EMAIL_BATCH_SIZE, LARGE_ORDER_THRESHOLD, emailPartsFor, isLargeOrder, ticketsStillProcessing } from '@/lib/orders/large-order';

describe('large-order guidance helpers', () => {
  it('only orders of 10+ tickets are treated as large', () => {
    expect(isLargeOrder(LARGE_ORDER_THRESHOLD - 1)).toBe(false);
    expect(isLargeOrder(LARGE_ORDER_THRESHOLD)).toBe(true);
    expect(isLargeOrder(100)).toBe(true);
  });
  it('tells the buyer how many emails to expect', () => {
    expect(emailPartsFor(100)).toBe(10);
    expect(emailPartsFor(101)).toBe(11);
    expect(emailPartsFor(10)).toBe(1);
    expect(emailPartsFor(0)).toBe(0);
    expect(EMAIL_BATCH_SIZE).toBe(10);
  });
  it('the number promised on screen matches what the email service really sends', async () => {
    const { TICKET_EMAIL_BATCH_SIZE } = await import('@/lib/email-service');
    expect(TICKET_EMAIL_BATCH_SIZE).toBe(EMAIL_BATCH_SIZE);
  });
  it('a paid order is "processing" until it is COMPLETED and every ticket exists', () => {
    expect(ticketsStillProcessing({ paymentStatus: 'PENDING', quantity: 100, ticketCount: 0 })).toBe(true);
    expect(ticketsStillProcessing({ paymentStatus: 'FAILED', quantity: 100, ticketCount: 0 })).toBe(true);
    expect(ticketsStillProcessing({ paymentStatus: 'COMPLETED', quantity: 100, ticketCount: 50 })).toBe(true);
    expect(ticketsStillProcessing({ paymentStatus: 'COMPLETED', quantity: 100, ticketCount: 100 })).toBe(false);
  });
});
