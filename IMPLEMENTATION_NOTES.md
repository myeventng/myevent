# Commission, staff, physical tickets, share thumbnails — implementation notes

## Setup
1. `npx prisma migrate deploy` (applies `20261105000000_commission_staff_physical_tickets`; it seeds the general commission (10%, only if no row exists) and the six ticket-pricing tiers idempotently).
2. `npm run seed:ticket-pricing` (optional, only seeds when the tier table is empty).
3. Env vars: `TICKET_TOKEN_SECRET` (HMAC for ticket codes + scan sessions), `CRON_SECRET`, `UPLOADTHING_TOKEN`, `NEXT_PUBLIC_APP_URL`, `PAYSTACK_SECRET_KEY` (+ existing keys).
4. Vercel (Hobby-compatible): `vercel.json` runs `/api/cron/ticket-generation` once daily (03:30 UTC), the most Hobby allows. It is only a safety net. Generation is driven by the Paystack webhook and by the open Generate / History page, which resumes any unfinished batch on load, so a batch left half-done is finished the next time the organizer opens the page (or at the daily run).
5. Tests: `TEST_DATABASE_URL=postgresql://… npm test` (needs a scratch Postgres).

## Codes-only option
In *Generate physical tickets* choose **Codes only (for your designer)**: the PDF contains only the QR/barcode (+ optional serial). Completed codes-only batches also offer **SVG** downloads: a ZIP per part with one vector file per ticket (named by serial) and `manifest.csv`.

## File storage: UploadThing or Cloudflare R2 (super-admin switch)

**Admin → Settings → Storage** (Super Admin only) selects the provider for *new* uploads. Default is UploadThing, so nothing changes until you switch.

- Existing files are never migrated or broken. Image URLs are stored as full URLs, so old `utfs.io` / `*.ufs.sh` URLs keep working; new ones are on your R2 domain. The delete route inspects the URL and deletes from the right provider.
- Ticket PDFs: new parts go to the selected provider. R2 keys are prefixed `r2/`; every other key is treated as UploadThing, so batches generated before the switch still download.
- If R2 is selected but `R2_PRIVATE_BUCKET` is missing, generation pauses with a clear error (no silent fallback). If R2 image env vars are incomplete the switch cannot be saved, and uploaders fall back to UploadThing.
- Images upload browser → R2 with a server-issued presigned PUT (`/api/storage/presign`): signed-in users only, rate limited, server picks the key, content type (JPG/PNG/WebP/GIF/AVIF, no SVG) and the exact size, per-endpoint limits in `src/lib/storage/rules.ts`.

### Environment variables (Vercel)
```
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_PUBLIC_BUCKET=myevent-public
R2_PUBLIC_BASE_URL=https://files.myevent.com.ng
R2_PRIVATE_BUCKET=myevent-private
```
`R2_PUBLIC_BASE_URL` is read at build time for `next/image`, so redeploy after setting it.

### Cloudflare setup
1. R2 → create two buckets: `myevent-public` and `myevent-private`.
2. `myevent-public` → Settings → Custom Domain (e.g. `files.myevent.com.ng`). Do NOT make `myevent-private` public.
3. `myevent-public` → Settings → CORS policy:
```json
[{"AllowedOrigins":["https://myevent.com.ng","https://www.myevent.com.ng","http://localhost:3000"],
  "AllowedMethods":["PUT"],"AllowedHeaders":["content-type"],"MaxAgeSeconds":3600}]
```
4. R2 → Manage API tokens → Create token with *Object Read & Write*, scoped to those two buckets. Copy the Access Key ID / Secret into Vercel.
5. Redeploy, open Settings → Storage, press **Test connection**, then choose Cloudflare R2 and Save.

## "Event has ended" rule

One shared check, `src/lib/event-status.ts` (`hasEventEnded`: now > end time, falling back to start time if the end is missing/earlier). Enforced **server-side** in:
- physical ticket batch creation (`prepareBatch`), for owners, staff and admins; the Generate page also shows a banner and disables the button;
- creating invitations (single and bulk) and sending invitation emails for invite-only events.

Intentionally NOT blocked: completing a payment already taken, batches already created/paid (they finish), re-sending or re-downloading tickets already issued, refunds. Online sales were already closed at event start by `initiateOrder`. Events in progress (started, not yet ended) can still print door tickets.

## Online vs physical ticket stock; physical tickets are not sales

- `TicketType.quantity` = ONLINE stock (reduced by online sales, as before). New `TicketType.physicalQuantity` = PHYSICAL stock, set per ticket type in the create/edit ticket form ("Physical quantity (optional)", default 0). Generating a batch reserves from `physicalQuantity` only; cancelling a batch returns it there. The two pools never touch each other.
- Editing a ticket type only sends `physicalQuantity` if the organizer changed it, so saving online details can't overwrite stock a batch just reserved.
- Scanning a physical ticket marks it USED (same atomic scanner path as online tickets).
- Sales and revenue exclude physical tickets everywhere (`src/lib/ticket-stats.ts`: `ONLINE_SOLD_WHERE`). Event stats show physical issued/used separately. Revenue per ticket type is now `online sold × price`; order-based revenue was already correct.
- The batch records the scanner mode at generation time (`TicketGenerationBatch.scannerMode`). Branded tickets print an "Entry" line, e.g. "QR code · Any scanner" or "Barcode · MyEvent app scanner only". Codes-only PDFs stay clean for designers; their options appear in the batch list and in a README.txt inside the SVG zip.
- Migration `20261107000000_physical_quantity_and_batch_scanner_mode` is additive. `prisma/optional-restore-online-stock.sql` (manual, optional) returns online stock consumed by batches generated before the split.

## Offline (physical) sales inventory

Physical tickets sold outside the platform are recorded per batch ("Record sales" on the Generate page's batch list; sold / correct-or-returned, optional price and note). Append-only ledger `OfflineSale`; the atomic counter `TicketGenerationBatch.offlineSold` can never go below 0 or above the batch size, even under concurrent clicks. Permission = same as generating (owner, admin, or staff with GENERATE_TICKETS on that event).

Shown in: batch list (sold offline / unsold / scanned), ticket-type cards when editing an event, event analytics (per-type "Physical / offline tickets" block + overview line), organizer dashboard (Tickets Sold card + per-event rows), organizer events table, admin ticket stats (`physical`). A scanned physical ticket counts as sold even if never recorded.

Offline figures are inventory + organizer-recorded revenue only: they never feed online sales, platform revenue, commission or payouts. All numbers come from one place (`src/lib/ticket-generation/offline-sales.ts`).

Also fixed: the organizer events table computed revenue/sold from ALL tickets (so printed tickets inflated it); it now uses online tickets only. Scanner overview cards still count online + physical (both are scannable).
Migration: `20261107120000_offline_sales` (additive).

## Online vs offline (physical) visibility audit
- Scanner page + analytics attendance use `stats.door` (online + physical, everything scannable). `overview` stays online-only (sales).
- Admin tickets table: Source filter (Online/Physical), Physical badge; physical tickets are never "Guest", get no email actions, and are excluded from the revenue card. `getFilteredAdminTickets` accepts `source`.
- Event preview (form) and preview modal show online stock plus "reserved for physical" stock; admin/featured events tables show `N online · M physical`.
- Admin dashboard: Tickets Sold stays online-only and now also shows physical issued / sold offline (ledger sum).
- Public/customer pages remain online-only; physical stock is never exposed.

## Dynamic commission shown everywhere (dashboard audit)
- Organizer dashboard no longer applies the *general* rate to everything (and no longer overwrites server fee figures client-side). It shows the effective rate from real order snapshots; with no revenue yet it shows the rate that applies now (`getMyEffectiveCommissionPercent`). Per-event views use the event's own rate. Rate/fee lines respect the admin "hide commission" flag. Offline revenue is shown separately (no fee, not in payouts).
- `getEventTicketStats` / `getOrganizerStats` return the applicable rate when there is no revenue yet (was 0 → UI fell back to a hardcoded 5%).
- Admin dashboard "Revenue This Month / Platform Fee Collected" use real order data (was tickets × ₦2,500 × general %). Admin revenue analytics: real fees per event, net of refunds, effective rate. Top events now ranks across all events (was first 20).
- Event preview and voting-contest setup estimate fees with the organizer's/event's real rate; hardcoded 5%/10% fallbacks removed.
- Recent orders: a stored 0 fee is kept as 0 (`??` not `||`).

## Resend email provider
- `email.activeProvider` now accepts `resend` (Settings → Email, third card). Keys: `email.resend.apiKey` (secret, masked, kept when left blank) and `email.resend.fromAddress`; env fallbacks `RESEND_API_KEY`, `RESEND_FROM_ADDRESS`. Sender name = shared "From Name".
- Supports attachments (PDF tickets). Resend returns `{data,error}` — errors are converted to failures with actionable messages.
- Test Connection sends a test mail to the signed-in admin's email.
- Everything now goes through `sendEmail()`: ticket/invitation/notification mail (already did), auth mail (verification, reset — `send-email.action.ts` previously used Gmail directly), the legacy verification helper, and `email-service-notification.ts` (had a placeholder sender). The old `lib/nodemailer.ts` shims are no longer used by app code.

## ZeptoMail email provider
- Fourth option in Settings → Email (`email.activeProvider = zeptomail`). Keys: `email.zeptomail.apiToken` (Send Mail Token, secret/masked, kept when blank; pasting with the `Zoho-enczapikey` prefix is fine), `email.zeptomail.region` (com/eu/in/com.au/jp/ca/sa → `api.zeptomail.<region>`, whitelisted), `email.zeptomail.fromAddress`. Env fallbacks: `ZEPTOMAIL_TOKEN`, `ZEPTOMAIL_REGION`, `ZEPTOMAIL_FROM_ADDRESS`.
- Plain `fetch` to `/v1.1/email` (no new package): html/text, reply-to, base64 PDF attachments. Test Connection mails the signed-in admin.

## Contact page, FAQs and newsletter (Nov 2026)

- Public pages: `/contact`, `/faqs` (content lives in `src/lib/faqs.ts`), `/newsletter/unsubscribe`.
- Admin pages: `/admin/dashboard/messages` (contact inbox) and `/admin/dashboard/subscribers` (newsletter), under the sidebar group "Inbox". Available to ADMIN with STAFF or SUPER_ADMIN sub-role.
- New tables: `ContactMessage`, `NewsletterSubscriber`, `NewsletterCampaign`
  (migration `20261116000000_contact_newsletter`). Run `npx prisma migrate deploy` and `npx prisma generate`.
- New contact messages email the address in Settings > General > Support email
  (fallback: `CONTACT_NOTIFY_EMAIL` env var, then info@myevent.com.ng). Emails go through the
  provider chosen in admin settings.
- Both public forms are rate limited per IP (5 per hour) and the contact form has a honeypot field.

---

## Persisted data cache, full-screen hero, traced logo loader

### Persisted cache (TanStack Query + localStorage)
- `src/components/providers/query-provider.tsx` wraps the app (root layout). `src/lib/query-cache.ts` holds the
  settings: key `myevent-cache`, `CACHE_VERSION`, 10 minute freshness, 24 hour max age.
- `src/lib/queries/index.ts` has the hooks: `useFeaturedEvents`, `useHomeEvents`, `useEventFilterOptions`,
  `useEventsInfinite`, `usePublishedBlogs`, `useCategories`, `useTags`, `useCities`, `useVenues`.
  A query is saved to localStorage only when it sets `meta: PERSIST_META` (opt-in).
- Behaviour: first visit asks the server; every later visit/refresh renders saved data instantly and
  re-checks quietly in the background once the data is older than 10 minutes. Inside `/admin` and `/dashboard` the
  saved copy is shown instantly but always re-checked, so edited lists are never stale.
- Never saved: orders, users, subscribers, contact messages or any other private data.
- After a deploy that changes the shape of cached data, bump `CACHE_VERSION`.
- Wired into: home page, `/events` (infinite scroll, each filter combination cached), event form
  (categories + tags), venue modal (cities). Admin tables are server-rendered pages and were not changed.

### Hero and loader
- `src/components/homepage/hero.tsx`: full-bleed featured-event slider (poster as background, cross-fade, progress
  bars that advance the slide, arrows on desktop, swipe on mobile). The header floats over it
  (`main-header.tsx`: transparent at the top of `/`, solid after scrolling).
- Loader: `public/assets/brand/logo-loader.svg` is the logo traced to SVG and animated (ribbons draw in, fill, then the
  wordmark rises). `BrandLoader fullScreen` covers the whole screen and is shown only until the first data arrives.
- `public/assets/brand/logo-myevent.svg` is the static traced logo. `crowd-lines.svg` is the line-art crowd used by
  `CrowdBackdrop` (events page title, newsletter, footer).

### Hydration warning
`suppressHydrationWarning` on `<html>` and `<body>` in `src/app/layout.tsx`: browser extensions (Grammarly,
ColorZilla) add attributes before React loads and caused the repeated "tree hydrated but some attributes" error.

## Major categories, slide-right buttons, hero fixes, more line art

**Major categories** (same set as Shoobs: Clubbing, Comedy, Culture, Festivals, Live Music, Meet-ups, Online)
- New `MajorCategory` model; `Category.majorCategoryId` (nullable). Events keep their `categoryId`; the major category is read through it, so no event data changes.
- Migration: `prisma/migrations/20261117000000_major_categories`. Run `npx prisma migrate deploy` (production) or `npx prisma migrate dev`, then `npx prisma generate`.
- Assign existing categories: `npm run categories:assign` (add `-- --dry-run` to preview, `-- --force` to re-assign ones that already have a major). The placement table is `CATEGORY_TO_MAJOR` in `src/lib/major-categories.ts`; unknown future names fall back to keyword rules, then to "no match" (reported, left unassigned). The script also adds an "Online Events" category under Online so that group is usable.
- Used in: home Explore events pills, /events pills + filter sheet ("Type of event", and the Category list narrows to it), event create/edit form (pick type, then a category inside it), Admin > Categories (Major category column + selector in add/edit).
- Cached lists are invalidated after any category change in admin. `CACHE_VERSION` is now '2' because the cached filter options changed shape.

**Buttons**: `.me-slide-right` in globals.css (violet fill slides in from the left on hover/focus). Used on Get tickets (hero) and Host event (header desktop + mobile menu, hero empty state).

**Hero**: long titles are shortened in JS (80 characters) instead of CSS line-clamp, which was clipping letter tails (g, y, p). Date and place icons are white.

**Line art**: `hall-lines.svg` (Explore events background) and `audience-lines.svg` (spare, not placed yet), traced from the venue and conference photos.

## Mobile feature image for events

Before this change an event had only a cover image, an optional social share image and a gallery. There was no phone-specific image.

- **Schema:** `Event.mobileImageUrl`, `mobileImageWidth`, `mobileImageHeight` (all optional). Migration `20261118000000_event_mobile_image`.
- **Upload:** UploadThing route `eventMobileImage` (4 MB, 1 file), also registered in `src/lib/storage/rules.ts` for R2.
- **Server checks** (`validateAndMeasureMobileImage`): own storage host only, JPG/PNG/WebP, under 4 MB, at least 720x900, portrait ratio between 0.55 and 1.0. Create and update follow the share-image rules (undefined = keep, empty = remove, new URL = validate and replace).
- **Forms:** new "Mobile Feature Image (optional)" field in the Event Media step (create and edit), with directions and a phone / laptop preview with a safe-area overlay (`mobile-image-guide.tsx`).
- **Public site:** `EventImage` (`src/components/brand/event-image.tsx`) renders a `<picture>`: below 640px it uses the mobile image, otherwise the normal image. Used in the home slider, event tiles, event cards and the top of the event page. Only the matching file is downloaded.
- `CACHE_VERSION` is now `'3'` so browsers drop cached events without the new field.

Deploy: `npx prisma migrate deploy` then `npx prisma generate`.

## Darker background and readable small text

`.me-theme` palette: bg `#160a26`, bg-deep `#0e0618`, surface `#211040`, raised `#2d1752` (posters stand out more). New `--me-red-text` (`#ff5273`) and `--me-violet-text` (`#b98aff`) for small text (4.5:1+); `--me-red` and `--me-violet` stay for buttons, fills and large text. Used on event tile/card date lines and the create-event page.

## "For organisers" pinned scroll showcase

`src/components/homepage/organizer-showcase.tsx`, mounted in `homepage-client.tsx` between Explore events and the blog (lazy loaded, client only).

- **Behaviour (RomTech style):** a tall track with a sticky frame. The frame stays pinned while the page scrolls through five features: left panel (icon, title, text, bullets that fade in one by one like the Starlink feature cards, clickable 01-05 list), right panel (the screens), and a "01 /05" badge across the seam. Uses framer-motion `useScroll`.
- **Shuffle cards:** features with more than one card (online and physical tickets, three kinds of event, door scanning) show a card stack. The cards are driven directly by scroll position (framer-motion values), so they move only while the user scrolls and stop where the user stops. Each feature holds on its first and last card for `HOLD` (20%) of its scroll, so card flips never coincide with the switch to the next or previous feature. Single-screen features (analytics, staff) show one screen.
- **Mockups match the real UI:** light dashboard with the real organiser sidebar, Analytics tabs and cards (Total Revenue, Tickets Sold, Available Payout, Active Events, Revenue Breakdown, Performance Summary), Generate physical tickets form, event type cards (text from the create flow), Scanner mode card, Your team table. All numbers and names are sample data and the panel says so. On phones the sidebar is hidden, like the real app.
- **Using real screenshots instead:** save images in `public/showcase/` and set `images: ['/showcase/analytics.webp']` on a feature in `FEATURES` (same count as its cards). The images replace that feature's mockups.
- Reduced-motion visitors get no spring or fade (stack still changes). Wording, bullets and order: edit `FEATURES`. Scroll length per feature: `WEIGHTS` / `VH_PER_UNIT`.

## Inbuilt scanner is now the default

New events (and any event without an explicit setting) use `INBUILT_ONLY`: camera scanner in the app, hardware scanners and manual entry blocked until the organiser switches to Universal. Changed: Prisma defaults for `EventScannerSettings.mode` and `TicketGenerationBatch.scannerMode`, the code fallbacks (`validate.ts`, `service.ts`, `scanner-settings.actions.ts`, the ticket preview route, the `TicketScanner` prop), the "(default)" label in the Scanner mode form, and the homepage showcase.

Migration `20261118120000_scanner_default_inbuilt` first pins every existing event that has no setting to `UNIVERSAL` (so live events keep working with hardware scanners), then changes the column defaults. Deploy: `npx prisma migrate deploy` then `npx prisma generate`.

## Staff invitation flow (invite link → account → team events)

1. Organizer invites by email (**Dashboard → Staff**). The email links to `/staff/accept?token=…`.
2. **Not signed in:** the page does *not* bounce to a generic login. It shows who invited you, the role and scope, and one clear next step: a new person picks a name + password right there (email locked to the invited address); someone who already has an account is sent to sign-in with the email pre-filled and a return to this invitation.
3. **Invited sign-up needs no verification email.** `signUpWithInviteAction` only works with a live, single-use token, creates the account for exactly the invited address and stores it as verified (the invitation email already proved the mailbox) via `src/lib/auth-invite-context.ts`. Normal sign-ups are unchanged. Covered by `tests/invite-signup-auth.test.ts`.
4. **Signed in as the invited address:** the team is joined automatically, then scanners land on `/dashboard/scanner` and managers on `/dashboard/events`. Signed in as a different address: a clear message with "Sign out and continue".
5. `?redirectTo=` is now honoured end to end (login, register, verification link, magic link, Google/Facebook, and the middleware for already-signed-in users) and is validated by `src/lib/safe-redirect.ts` (same-origin paths only — this also closes an open redirect that existed on the login form).
6. **Team members stay ORDINARY** (`User.role`/`subRole` never change, by design — authority comes only from `OrganizerStaff`). The UI no longer keys off `subRole` for them: the sidebar shows *Team Events* (+ *Scanner* / *Physical Tickets* when a membership allows it), the dashboard home shows a *Your teams* card, and `/dashboard/events` lists the events they were assigned (`listStaffEvents`, no sales/buyer data). Managers with `MANAGE_EVENTS` can open the edit page; order/buyer/rating data is stripped from what is sent to them.

Known limitation: a person who registered earlier but never verified their email still goes through "Resend verification" once; the link they receive returns them to the invitation.


## Gate sales notice and team-member edit rules

**Deploy:** one new column, so run `npx prisma migrate deploy` (migration `20261218120000_event_gate_sales`, adds `Event.gateSalesEnabled BOOLEAN NOT NULL DEFAULT false`). `npm run dev`/`build` already run `prisma generate`. Existing events are unaffected (default off).

**"Buy tickets at the gate" (organizer opt-in, per event, default off)**
- Online sales still close the moment the event starts (`initiateOrder`, unchanged rule; its message now says so instead of "past events").
- Owner/admin toggle: *Scanner & gate settings* page (`/dashboard/events/:id/scanner-settings`), ticketed events only, audit-logged (`EVENT_GATE_SALES`).
- When ON, from the start until the end the event page shows "Tickets at the gate" instead of "online ticket sales have closed", including when online stock is sold out (the "Sold Out" card is suppressed then). After the end it says the event ended. It is display only: to actually sell at the door, generate physical tickets (allowed until the event ends).
- The booking card no longer says "This event has already ended" during a live show.

**Team members (staff Managers with MANAGE_EVENTS)** - rules live in `src/lib/staff/event-edit-policy.ts` and are enforced server-side:
- Small edits (description, images, venue text...) on a PUBLISHED event keep it PUBLISHED.
- Changing the date/time, or a ticket price, or adding/removing a ticket type, sends a live event back to PENDING_REVIEW (it leaves the public site until an admin approves it).
- Once the event has started: date/time, prices and the set of ticket types are locked for staff. Name and quantity can still be changed. The edit form shows the fields as locked.
- Organizers (owners) and admins are not affected by any of this; an owner's own edits still go to review as before.
- Fixes found on the way: ticket-type actions previously rejected team members outright, so a manager's price edits were silently dropped while the form said "updated successfully". They are now allowed under the rules above, and the form reports any ticket change that was refused. A user who is an organizer in their own right but also a team member on someone else's event can now edit it as a team member.

Not verified: DB-backed integration tests and a browser run (no database or browser in the build sandbox). The unit tests mock the database and auth.


## Large paid orders (100+ tickets): fulfilment fix, recovery, and pagination

### What went wrong
A guest paid for 100 tickets. Paystack took the money, but ticket creation failed and the order was left
`FAILED` with no tickets and the stock untouched. In `completeOrder` all 100 tickets (each with a nested
include) were created inside ONE database transaction with a 15 second limit, which is very likely what timed out
(check Vercel logs for "Transaction already closed" / Prisma P2028 to confirm). The error handler then marked the
order FAILED even though the customer had paid. A single email with 100 inline QR codes and 100 PDF attachments
was also too heavy to build and send.

### What changed
* `src/lib/orders/fulfillment.ts` (new): tickets are created in batches of 50. Each batch is its own short
  transaction that also takes that many off the ticket type's stock (guarded, so stock can never go negative).
  It is resumable: tickets already created for the order are counted and only the remainder is created, so
  running it again never duplicates tickets or double-deducts stock.
* `completeOrder`: uses the above; the order is marked COMPLETED only after every ticket exists; once Paystack has
  confirmed the payment, a failure leaves the order PENDING and retryable instead of FAILED; a processing lock
  older than 3 minutes (a killed serverless run) is taken over instead of blocking the order forever; emails for
  big orders are sent after the response.
* `email-service.ts`: more than 10 tickets are emailed in parts of 10 ("part 2 of 10"). A failed part does not
  stop the rest.
* Payment webhook and callback: `maxDuration = 60`; a retryable failure now answers HTTP 503 so Paystack retries.
* `recoverPaidOrder(orderId)` (admin only) and an "Issue tickets (recover paid order)" button in the order
  detail modal. It re-verifies the payment with Paystack (status and exact amount), creates the missing tickets,
  deducts stock, completes the order, emails the tickets and writes an audit log entry. It refuses refunded
  orders and never creates tickets for an unpaid one. The modal's "Email Customer" now works for guest orders.

### Fixing order hx7dl7ui
Deploy, open Admin > Orders > the order, click "Issue tickets (recover paid order)" and confirm. Expect 100 tickets,
Regular stock 255 to 155, status Completed, and the tickets emailed to ekundayodennisbolu@gmail.com in 10 emails.

### Pagination
Shared `usePagination` + `<TablePagination>` (`src/lib/pagination.ts`, `src/components/ui/table-pagination.tsx`):
page numbers, rows per page (10/25/50/100), "Showing 51-75 of 101". Added to admin orders, organizer orders,
users, notifications (also a working "Load older notifications"; it was capped at 100 with a placeholder button),
payouts, blog posts, blog categories and invite-only guest lists. Tables that already page on the server (events,
contact messages, subscribers, email logs, etc.) were left alone. This is client-side paging over the loaded list:
search, filters, stats and CSV export still see every row. The order lists are still fetched in full.

### Tests
`order-fulfillment`, `complete-order-large`, `pagination`, `table-pagination-render`. Not run: database-backed
tests and a real browser.


### Buyer guidance for large orders (follow-up)
* Booking form: from 10 tickets a notice explains that tickets are created after payment (can take minutes), arrive
  as N emails of up to 10, to pay only once, and to double-check the email address.
* Payment success page: if the order is not yet COMPLETED with all its tickets it shows "Payment received, preparing
  your tickets" (do not pay again, order reference, contact support after 30 minutes) and refreshes itself; large
  completed orders say how many emails to expect.
* Payment callback: a paid order that is only delayed now lands on that success page instead of the error page.
