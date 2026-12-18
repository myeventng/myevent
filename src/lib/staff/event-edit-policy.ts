// Rules for what a team member (staff Manager) may change on an event they do not own.
// Pure functions so the server actions, the edit page and the tests all share one definition.
//
//  * Small edits (description, images, venue text, ...) never take a published event offline.
//  * Changing the date/time, or ticket prices / the set of ticket types, sends it back to review.
//  * Once the event has started, staff cannot change the date/time, prices or ticket types at all.
//
// Organizers and admins are not governed by this module.

export const SCHEDULE_LOCKED_MESSAGE =
  'This event has started, so only the organizer can change its date or time.';
export const PRICING_LOCKED_MESSAGE =
  'This event has started, so only the organizer can change ticket prices or add or remove ticket types.';

type DateLike = Date | string | number | null | undefined;

// Compared to the minute: the edit form works in minutes, and a stored value with seconds must not
// count as "changed" just because it round-tripped through a time picker.
const minute = (d: DateLike): number | null => {
  if (d === null || d === undefined || d === '') return null;
  const t = new Date(d).getTime();
  return Number.isNaN(t) ? null : Math.floor(t / 60_000);
};

/** True when a submitted start or end differs from what is stored. A field that is not submitted is unchanged. */
export function scheduleChanged(
  existing: { startDateTime: DateLike; endDateTime: DateLike },
  next: { startDateTime?: DateLike; endDateTime?: DateLike },
): boolean {
  const differs = (a: DateLike, b: DateLike) => {
    if (b === undefined) return false;
    return minute(a) !== minute(b);
  };
  return differs(existing.startDateTime, next.startDateTime) || differs(existing.endDateTime, next.endDateTime);
}

export type StaffEventStatus = 'PUBLISHED' | 'PENDING_REVIEW' | 'DRAFT';

/** Publish status after a staff save of the event details. */
export function staffEventStatus(p: {
  existing: string;
  requested?: string | null;
  scheduleChanged: boolean;
}): StaffEventStatus {
  if (p.requested === 'DRAFT') return 'DRAFT';
  if (p.existing === 'PUBLISHED' && !p.scheduleChanged) return 'PUBLISHED';
  return 'PENDING_REVIEW';
}

export type StaffTicketChange =
  | { kind: 'create' }
  | { kind: 'delete' }
  | { kind: 'update'; priceChanged: boolean };

export type StaffTicketDecision =
  | { allowed: true; needsReview: boolean }
  | { allowed: false; message: string };

/** Whether a staff member may make this ticket-type change now, and whether it sends the event back to review. */
export function staffTicketChangeDecision(started: boolean, change: StaffTicketChange): StaffTicketDecision {
  const touchesPricing = change.kind !== 'update' || change.priceChanged;
  if (!touchesPricing) return { allowed: true, needsReview: false }; // name / quantity only
  if (started) return { allowed: false, message: PRICING_LOCKED_MESSAGE };
  return { allowed: true, needsReview: true };
}
