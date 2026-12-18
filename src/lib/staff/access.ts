// Server-side organizer-scoped authorization.
//
// Every check validates, from the database on every call (so revocation is
// immediate): the authenticated user, the organizer relationship, the assigned
// role/permissions, the event ownership or assignment, and the requested
// permission. Hiding menu items is never relied upon.

import { prisma } from '@/lib/prisma';
import type { Prisma, PrismaClient, StaffPermission, StaffRole } from '@/generated/prisma';
import { ALL_STAFF_PERMISSIONS } from '@/lib/staff/permissions';

type Db = PrismaClient | Prisma.TransactionClient;

export type AccessVia = 'ADMIN' | 'OWNER' | 'STAFF';

export interface EventAccess {
  eventId: string;
  organizerId: string | null;
  via: AccessVia;
  staffId: string | null;
  permissions: ReadonlySet<StaffPermission>;
}

export interface ActorLike {
  id: string;
  role?: string | null;
}

/** Full-access marker for owners and platform admins. */
const FULL = new Set<StaffPermission>(ALL_STAFF_PERMISSIONS);

/**
 * Resolve what `actor` may do on `eventId`. Returns null when the event does
 * not exist or the actor has no relationship to it. Staff are only ever
 * granted access through an ACTIVE membership of the event's own organizer.
 */
export async function resolveEventAccess(
  actor: ActorLike,
  eventId: string,
  db: Db = prisma,
): Promise<EventAccess | null> {
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: { id: true, userId: true },
  });
  if (!event) return null;

  if (actor.role === 'ADMIN') {
    return { eventId, organizerId: event.userId, via: 'ADMIN', staffId: null, permissions: FULL };
  }
  if (event.userId && event.userId === actor.id) {
    return { eventId, organizerId: event.userId, via: 'OWNER', staffId: null, permissions: FULL };
  }
  if (!event.userId) return null;

  const membership = await db.organizerStaff.findFirst({
    where: {
      organizerId: event.userId, // scoped to THIS event's organizer only
      userId: actor.id,
      status: 'ACTIVE',
      OR: [{ allEvents: true }, { events: { some: { eventId } } }],
    },
    select: { id: true, permissions: true },
  });
  if (!membership) return null;

  return {
    eventId,
    organizerId: event.userId,
    via: 'STAFF',
    staffId: membership.id,
    permissions: new Set(membership.permissions ?? []),
  };
}

export function can(access: EventAccess | null, permission: StaffPermission): boolean {
  return !!access && access.permissions.has(permission);
}

/** Owner or platform admin only (financials, payouts, commission, staff, ownership). */
export function isOwnerOrAdmin(access: EventAccess | null): boolean {
  return !!access && (access.via === 'OWNER' || access.via === 'ADMIN');
}

export class AccessDeniedError extends Error {
  constructor(message = 'You do not have permission to perform this action') {
    super(message);
    this.name = 'AccessDeniedError';
  }
}

export async function requireEventPermission(
  actor: ActorLike,
  eventId: string,
  permission: StaffPermission,
  db: Db = prisma,
): Promise<EventAccess> {
  const access = await resolveEventAccess(actor, eventId, db);
  if (!can(access, permission)) throw new AccessDeniedError();
  return access as EventAccess;
}

export async function requireEventOwnerOrAdmin(
  actor: ActorLike,
  eventId: string,
  db: Db = prisma,
): Promise<EventAccess> {
  const access = await resolveEventAccess(actor, eventId, db);
  if (!isOwnerOrAdmin(access)) throw new AccessDeniedError();
  return access as EventAccess;
}

export interface StaffEventRow {
  event: {
    id: string;
    title: string;
    slug: string | null;
    startDateTime: Date;
    endDateTime: Date;
    publishedStatus: string;
    coverImageUrl: string | null;
    venueName: string | null;
  };
  organizer: { id: string; name: string };
  staffId: string;
  role: StaffRole;
  permissions: StaffPermission[];
}

/**
 * Every event the user can see as ACTIVE staff, with the role and permissions that apply to it.
 * Authority is read from the database on each call (revoking a membership removes the events at
 * once). No financial data is selected — staff screens only ever need identity + schedule.
 */
export async function listStaffEvents(userId: string, db: Db = prisma): Promise<StaffEventRow[]> {
  const memberships = await db.organizerStaff.findMany({
    where: { userId, status: 'ACTIVE', permissions: { has: 'VIEW_EVENTS' } },
    select: {
      id: true,
      organizerId: true,
      role: true,
      permissions: true,
      allEvents: true,
      organizer: { select: { id: true, name: true, email: true } },
      events: { select: { eventId: true } },
    },
  });
  const scoped = memberships.filter((m) => m.allEvents || m.events.length > 0);
  if (scoped.length === 0) return [];

  const events = await db.event.findMany({
    where: {
      OR: scoped.map((m) => ({
        userId: m.organizerId,
        ...(m.allEvents ? {} : { id: { in: m.events.map((e) => e.eventId) } }),
      })),
    },
    select: {
      id: true,
      title: true,
      slug: true,
      userId: true,
      startDateTime: true,
      endDateTime: true,
      publishedStatus: true,
      coverImageUrl: true,
      venue: { select: { name: true } },
    },
    orderBy: { startDateTime: 'desc' },
    take: 500,
  });

  const rows: StaffEventRow[] = [];
  for (const ev of events) {
    const m = scoped.find((s) => s.organizerId === ev.userId && (s.allEvents || s.events.some((e) => e.eventId === ev.id)));
    if (!m) continue;
    rows.push({
      event: {
        id: ev.id,
        title: ev.title,
        slug: ev.slug,
        startDateTime: ev.startDateTime,
        endDateTime: ev.endDateTime,
        publishedStatus: String(ev.publishedStatus),
        coverImageUrl: ev.coverImageUrl,
        venueName: ev.venue?.name ?? null,
      },
      organizer: { id: m.organizer.id, name: m.organizer.name || m.organizer.email },
      staffId: m.id,
      role: m.role,
      permissions: m.permissions,
    });
  }
  return rows;
}

export interface StaffSummary {
  teams: { organizerId: string; organizerName: string; role: StaffRole }[];
  can: { scan: boolean; generate: boolean; manage: boolean };
}

/** Lightweight "am I on someone's team, and what can I do" for navigation. */
export async function getStaffSummary(userId: string, db: Db = prisma): Promise<StaffSummary> {
  const memberships = await db.organizerStaff.findMany({
    where: { userId, status: 'ACTIVE' },
    select: { organizerId: true, role: true, permissions: true, organizer: { select: { name: true, email: true } } },
  });
  const has = (p: StaffPermission) => memberships.some((m) => m.permissions.includes(p));
  return {
    teams: memberships.map((m) => ({ organizerId: m.organizerId, organizerName: m.organizer.name || m.organizer.email, role: m.role })),
    can: { scan: has('SCAN_TICKETS'), generate: has('GENERATE_TICKETS'), manage: has('MANAGE_EVENTS') },
  };
}

/** Event ids a user can act on through staff memberships (owner events excluded). */
export async function listStaffEventIds(
  userId: string,
  permission: StaffPermission,
  db: Db = prisma,
): Promise<{ organizerId: string; eventIds: string[] }[]> {
  const memberships = await db.organizerStaff.findMany({
    where: { userId, status: 'ACTIVE', permissions: { has: permission } },
    select: { organizerId: true, allEvents: true, events: { select: { eventId: true } } },
  });
  const out: { organizerId: string; eventIds: string[] }[] = [];
  for (const m of memberships) {
    if (m.allEvents) {
      const evs = await db.event.findMany({ where: { userId: m.organizerId }, select: { id: true } });
      out.push({ organizerId: m.organizerId, eventIds: evs.map((e) => e.id) });
    } else {
      out.push({ organizerId: m.organizerId, eventIds: m.events.map((e) => e.eventId) });
    }
  }
  return out;
}
