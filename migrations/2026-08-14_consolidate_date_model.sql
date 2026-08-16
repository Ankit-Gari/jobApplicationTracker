-- ─────────────────────────────────────────────────────────────────────────
-- Consolidate to a single date model (defects 6.3 / 6.4).
--
--   applications.deadline_at        = the ONE registration deadline
--   application_stages.scheduled_at = the date/time of a specific round
--
-- Retires (data only — columns are deliberately NOT dropped here):
--   application_stages.stage_date
--   applications.deadline
--
-- Backfill only. Every statement is guarded by `<new> is null`, so rows that
-- already carry a new-model value are never touched and re-running is a no-op.
--
-- REVIEW BEFORE RUNNING. Not applied.
-- ─────────────────────────────────────────────────────────────────────────

begin;

-- 1. Rounds: legacy calendar date → 00:00 IST, time not confirmed.
--    `date::timestamp` yields midnight; `at time zone 'Asia/Kolkata'` reads
--    that wall-clock as IST and returns the correct timestamptz.
update application_stages
   set scheduled_at   = (stage_date::timestamp at time zone 'Asia/Kolkata'),
       time_confirmed = false
 where scheduled_at is null
   and stage_date is not null;

-- 2. Applications: legacy deadline date → 23:59 IST.
update applications
   set deadline_at = ((deadline + time '23:59') at time zone 'Asia/Kolkata')
 where deadline_at is null
   and deadline is not null;

commit;


-- ── verification (run after) ──────────────────────────────────────────────
-- Both counts must be 0.
--
-- select count(*) from application_stages
--  where scheduled_at is null and stage_date is not null;
--
-- select count(*) from applications
--  where deadline_at is null and deadline is not null;
--
-- Spot-check the IST conversion (expect 00:00 / 23:59 in the IST column):
--
-- select label, stage_date, scheduled_at,
--        scheduled_at at time zone 'Asia/Kolkata' as ist
--   from application_stages
--  where stage_date is not null
--  order by scheduled_at desc limit 10;
