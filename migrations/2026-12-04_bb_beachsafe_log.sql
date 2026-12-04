-- bb_beachsafe_log: PRIVATE daily log of BeachSafe's (SLSA / UNSW Bluebottle Watch)
-- bluebottle forecast for Manly, for offline benchmarking of the app's BBF model.
--
-- BeachSafe's terms forbid copying, redistributing or displaying its content without
-- SLSA's written consent. This table is research logging only: it must NEVER be read
-- by the app or shown on any public page. Hence RLS on with no policies: anon and
-- authenticated can neither read nor write. The logger Worker (bb-beachsafe-logger)
-- writes with the service_role key, which bypasses RLS.
--
-- Run once in the Supabase SQL editor (project gkspukabnfbzrvjoewpc).

create table if not exists public.bb_beachsafe_log (
  id           bigint generated always as identity primary key,
  captured_at  timestamptz not null default now(),
  captured_day date        not null default (now() at time zone 'Australia/Sydney')::date,
  beach_id     int         not null,
  beach_name   text,
  http_status  int,
  covered      boolean,
  today_band   text,
  today_state  text,
  predictions  jsonb,       -- full predictions array (today + outlook), as returned
  raw          jsonb,       -- the weather slice, kept so the exact schema is never lost
  unique (beach_id, captured_day)
);

alter table public.bb_beachsafe_log enable row level security;

-- Belt and braces on top of RLS: no table privileges for the public roles at all.
revoke all on table public.bb_beachsafe_log from anon, authenticated;
