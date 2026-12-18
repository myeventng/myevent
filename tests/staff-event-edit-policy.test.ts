import { describe, it, expect } from 'vitest';
import { hasEventStarted } from '@/lib/event-status';
import {
  scheduleChanged,
  staffEventStatus,
  staffTicketChangeDecision,
  PRICING_LOCKED_MESSAGE,
} from '@/lib/staff/event-edit-policy';

const T = new Date('2026-12-20T18:00:00.000Z');
const END = new Date('2026-12-20T23:00:00.000Z');

describe('hasEventStarted', () => {
  it('is false before, true at and after the start', () => {
    expect(hasEventStarted({ startDateTime: T }, new Date(T.getTime() - 1))).toBe(false);
    expect(hasEventStarted({ startDateTime: T }, T)).toBe(true);
    expect(hasEventStarted({ startDateTime: T.toISOString() }, new Date(T.getTime() + 1))).toBe(true);
  });
});

describe('scheduleChanged', () => {
  const existing = { startDateTime: new Date('2026-12-20T18:00:30.000Z'), endDateTime: END };
  it('ignores seconds/milliseconds and string vs Date', () => {
    expect(scheduleChanged(existing, { startDateTime: T, endDateTime: END.toISOString() })).toBe(false);
  });
  it('treats an omitted field as unchanged', () => {
    expect(scheduleChanged(existing, {})).toBe(false);
    expect(scheduleChanged(existing, { startDateTime: undefined, endDateTime: undefined })).toBe(false);
  });
  it('detects a start or end moved by a minute or more', () => {
    expect(scheduleChanged(existing, { startDateTime: new Date(T.getTime() + 60_000) })).toBe(true);
    expect(scheduleChanged(existing, { endDateTime: new Date(END.getTime() - 3_600_000) })).toBe(true);
  });
  it('treats an unparseable submitted value as a change (never silently equal)', () => {
    expect(scheduleChanged(existing, { startDateTime: 'not a date' })).toBe(true);
  });
});

describe('staffEventStatus', () => {
  it('keeps a published event published for a small edit', () => {
    expect(staffEventStatus({ existing: 'PUBLISHED', requested: 'PUBLISHED', scheduleChanged: false })).toBe('PUBLISHED');
    expect(staffEventStatus({ existing: 'PUBLISHED', requested: undefined, scheduleChanged: false })).toBe('PUBLISHED');
  });
  it('sends a published event back to review when the schedule changes', () => {
    expect(staffEventStatus({ existing: 'PUBLISHED', requested: 'PUBLISHED', scheduleChanged: true })).toBe('PENDING_REVIEW');
  });
  it('never publishes something that was not already published', () => {
    expect(staffEventStatus({ existing: 'DRAFT', requested: 'PUBLISHED', scheduleChanged: false })).toBe('PENDING_REVIEW');
    expect(staffEventStatus({ existing: 'PENDING_REVIEW', requested: 'PUBLISHED', scheduleChanged: false })).toBe('PENDING_REVIEW');
    expect(staffEventStatus({ existing: 'REJECTED', requested: 'PUBLISHED', scheduleChanged: false })).toBe('PENDING_REVIEW');
  });
  it('honours an explicit draft request', () => {
    expect(staffEventStatus({ existing: 'PUBLISHED', requested: 'DRAFT', scheduleChanged: false })).toBe('DRAFT');
  });
});

describe('staffTicketChangeDecision', () => {
  it('lets staff edit name/quantity any time without review', () => {
    for (const started of [false, true]) {
      expect(staffTicketChangeDecision(started, { kind: 'update', priceChanged: false })).toEqual({ allowed: true, needsReview: false });
    }
  });
  it('before the start: price change, create and delete are allowed but need review', () => {
    expect(staffTicketChangeDecision(false, { kind: 'update', priceChanged: true })).toEqual({ allowed: true, needsReview: true });
    expect(staffTicketChangeDecision(false, { kind: 'create' })).toEqual({ allowed: true, needsReview: true });
    expect(staffTicketChangeDecision(false, { kind: 'delete' })).toEqual({ allowed: true, needsReview: true });
  });
  it('after the start: price change, create and delete are refused', () => {
    for (const c of [{ kind: 'update', priceChanged: true }, { kind: 'create' }, { kind: 'delete' }] as const) {
      expect(staffTicketChangeDecision(true, c)).toEqual({ allowed: false, message: PRICING_LOCKED_MESSAGE });
    }
  });
});
