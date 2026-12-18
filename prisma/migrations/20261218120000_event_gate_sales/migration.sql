-- Organizer opt-in: show "buy tickets at the gate" on the event page once online sales have closed.
-- Default false = behaviour unchanged for every existing event.
ALTER TABLE "Event" ADD COLUMN "gateSalesEnabled" BOOLEAN NOT NULL DEFAULT false;
