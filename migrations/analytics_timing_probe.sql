-- analytics_timing_probe — read-only diagnosis, 29 Nov 2026. Changes nothing permanent.
-- Times each piece of analytics_summary over the whole history, so the slow one can be fixed.
-- HOW TO RUN: paste the whole file into the Supabase SQL editor and Run. Copy the result grid back.
create or replace function pg_temp.probe()
returns table(step text, ms numeric, n bigint)
language plpgsql as $$
declare t timestamptz; c bigint; v_from timestamptz := ('2026-07-10'::timestamp at time zone 'Australia/Sydney');
begin
  t := clock_timestamp(); select count(*) into c from analytics_events;
  step := 'rows in table'; ms := round(extract(epoch from clock_timestamp()-t)*1000); n := c; return next;
  t := clock_timestamp(); select count(*) into c from (select device_id, min(created_at) from analytics_events group by device_id) x;
  step := 'firsts (devices ever)'; ms := round(extract(epoch from clock_timestamp()-t)*1000); n := c; return next;
  t := clock_timestamp(); select count(*) into c from (select (created_at at time zone 'Australia/Sydney')::date d, count(distinct session_id), count(distinct device_id) from analytics_events where created_at >= v_from group by 1) x;
  step := 'daily distinct sessions+devices'; ms := round(extract(epoch from clock_timestamp()-t)*1000); n := c; return next;
  t := clock_timestamp(); select count(distinct session_id) into c from analytics_events where created_at >= v_from;
  step := 'total distinct sessions'; ms := round(extract(epoch from clock_timestamp()-t)*1000); n := c; return next;
  t := clock_timestamp(); select count(*) into c from (select coalesce(utm->>'source', nullif(referrer,''), '(direct)'), count(distinct device_id) from analytics_events where created_at >= v_from and event = 'app_open' group by 1) x;
  step := 'sources'; ms := round(extract(epoch from clock_timestamp()-t)*1000); n := c; return next;
  t := clock_timestamp(); select count(*) into c from (select props->>'metric', count(*) from analytics_events where created_at >= v_from and event = 'view_metric' group by 1) x;
  step := 'metrics'; ms := round(extract(epoch from clock_timestamp()-t)*1000); n := c; return next;
  t := clock_timestamp(); perform analytics_summary((select null::text), 143);
  step := 'gate only (no token)'; ms := round(extract(epoch from clock_timestamp()-t)*1000); n := null; return next;
  -- The SQL editor shows only the last result, so the settings come back as rows too.
  step := 'table size ' || pg_size_pretty(pg_total_relation_size('public.analytics_events')); ms := null; n := null; return next;
  step := 'anon settings ' || coalesce((select rolconfig::text from pg_roles where rolname = 'anon'), '-'); return next;
  step := 'authenticator settings ' || coalesce((select rolconfig::text from pg_roles where rolname = 'authenticator'), '-'); return next;
end $$;
select * from pg_temp.probe();
