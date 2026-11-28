-- ============================================================================
-- analytics_speedup — stop ?stats=1 timing out on 90 days (29 Nov 2026)
-- ============================================================================
-- Owner, 29 Nov 2026: "when i select 90 days i get: Could not load (HTTP 500)".
-- The 500 is Postgres code 57014, "canceling statement due to statement timeout".
-- Timings before this file, on about 143 days of history:
--   analytics_summary       30 d 7-15 s (close to the limit), 90 d and 143 d time out
--   analytics_active_daily  90 d and 143 d time out
-- The Reach card already asks analytics_summary for the whole history on every
-- range, so it has been showing a dash for a while.
--
-- 1. Two indexes on analytics_events. Every stats RPC filters on created_at and
--    groups or joins on device_id.
-- 2. analytics_active_daily rewritten without per-day subqueries. The old version
--    re-scanned the window once per day per column, so the cost grew with the square
--    of the range. This one expands each device-day over the 14 days it counts toward
--    and counts once. Same signature, same columns, same numbers.
-- 3. The last statement PRINTS the source of analytics_summary, which is not in this
--    repo. Copy that output back to Claude so it can be sped up the same way and
--    saved here.
--
-- HOW TO RUN: paste this whole file into the Supabase SQL editor and Run.
-- The result grid shows one row, the function source. Copy it all.
-- ============================================================================

create index if not exists analytics_events_created_at_idx on public.analytics_events (created_at);
create index if not exists analytics_events_device_created_idx on public.analytics_events (device_id, created_at);

create or replace function public.analytics_active_daily(p_token text, p_days int default 60)
returns table(day date, dau int, wau int, bau int, bau_browser int)
language plpgsql
security definer
set search_path = public
as $function$
#variable_conflict use_column
begin
  if not coalesce(intro_is_admin(p_token), false) then
    raise exception 'not authorised';
  end if;

  return query
  with ever as (                                -- installed status is a device's whole history
    select ae.device_id, bool_or(coalesce(ae.pwa, false)) as ever_pwa
    from analytics_events ae
    group by ae.device_id
  ),
  e as (                                         -- one row per device per local day
    select distinct ae.device_id,
           (ae.created_at at time zone 'Australia/Sydney')::date as d
    from analytics_events ae
    -- Reach back an extra 14 days (the widest rolling window) so the earliest
    -- day's window is complete rather than silently short.
    where ae.created_at >= now() - ((p_days + 14) * interval '1 day')
  ),
  x as (                                         -- a device-day counts toward the 14 days ending on it or after it
    select e.device_id, e.d + k as on_day, k
    from e cross join generate_series(0, 13) as k
  ),
  days as (
    select generate_series(
             (now() at time zone 'Australia/Sydney')::date - (p_days - 1),
             (now() at time zone 'Australia/Sydney')::date,
             interval '1 day'
           )::date as on_day
  )
  select days.on_day,
         (count(distinct x.device_id) filter (where x.k = 0))::int,            -- dau
         (count(distinct x.device_id) filter (where x.k <= 6))::int,           -- wau
         (count(distinct x.device_id))::int,                                    -- bau: real 14-day distinct
         (count(distinct x.device_id) filter (where not ever.ever_pwa))::int    -- bau_browser
  from days
  left join x on x.on_day = days.on_day
  left join ever on ever.device_id = x.device_id
  group by days.on_day
  order by days.on_day;
end
$function$;

grant execute on function public.analytics_active_daily(text, int) to anon;

-- 3. Print the analytics_summary source (copy this output back).
select pg_get_functiondef(p.oid) as analytics_summary_source
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'analytics_summary';
