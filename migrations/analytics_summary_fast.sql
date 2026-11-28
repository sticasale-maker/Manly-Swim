-- ============================================================================
-- analytics_summary_fast — the ?stats=1 summary, fast enough for All time (29 Nov 2026)
-- ============================================================================
-- Owner, 29 Nov 2026: 90 days gave "Could not load (HTTP 500)" (statement timeout),
-- and he wants an "All time" range. After analytics_speedup.sql (indexes) the old
-- function still took about 7 s for 90 days and timed out over the whole history.
--
-- Same signature, same JSON, same numbers. What changed:
--   * ev is now NARROW. The old one was `select *`, so the whole row, props and utm
--     jsonb included, was copied for every event and then scanned eight times. Now
--     each row carries only the local day, ids, event name, and the three props the
--     report reads (metric, mode, source), extracted once.
--   * firsts takes min(created_at) and converts afterwards, which the
--     (device_id, created_at) index answers. Same date, because local date never
--     goes backwards as time goes forwards, DST included.
--   * (second pass, after the timing probe) the window-wide distinct counts use
--     GROUP BY instead of count(distinct). See the comment at 'totals'.
-- The source as it was before this file is kept at the bottom, commented, for rollback.
--
-- HOW TO RUN: paste this whole file into the Supabase SQL editor and Run.
-- "Success. No rows returned" means it is installed.
-- ============================================================================

create or replace function public.analytics_summary(p_token text, p_days integer default 30, p_since date default '2026-07-10'::date)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  -- Sydney midnight on the floor date, as a real timestamptz.
  v_floor   timestamptz := (p_since::timestamp at time zone 'Australia/Sydney');
  v_today   date        := (now() at time zone 'Australia/Sydney')::date;
  -- Requested window, then clamped so it can never reach behind the floor.
  v_from    timestamptz := greatest(now() - make_interval(days => p_days), v_floor);
  v_fromday date        := greatest(v_today - p_days, p_since);
  result    jsonb;
begin
  if not intro_is_admin(p_token) then return '{}'::jsonb; end if;

  with ev as materialized (
    select (created_at at time zone 'Australia/Sydney')::date as day,
           session_id, device_id, event,
           case when event = 'view_metric' then props->>'metric' end as metric,
           case when event = 'mode_change' then props->>'mode'   end as mode,
           case when event = 'app_open'
                then coalesce(utm->>'source', nullif(referrer, ''), '(direct)') end as source
    from analytics_events
    where created_at >= v_from
  ),
  -- firsts spans ALL time on purpose: a device first seen during testing in
  -- June is a returning device today, not a new one.  Only the windows move.
  firsts as materialized (
    select device_id, (min(created_at) at time zone 'Australia/Sydney')::date as first_day
    from analytics_events group by device_id
  ),
  daily as (
    select e.day,
           count(distinct e.session_id) as sessions,
           count(distinct e.device_id)  as devices,
           count(distinct e.device_id) filter (where f.first_day = e.day) as new_devices,
           count(*) as events
    from ev e join firsts f on f.device_id = e.device_id
    group by e.day
  )
  select jsonb_build_object(
    'range_days', p_days,
    'since',      p_since,                 -- the floor actually applied
    'from_day',   v_fromday,               -- first day the numbers below cover
    -- Distinct counts over the whole window go through GROUP BY (an in-memory hash)
    -- rather than count(distinct), which sorts: 111k sessions took 8.4 s that way
    -- against the anon role's 3 s statement_timeout (probe, 29 Nov 2026).
    'totals', jsonb_build_object(
                 'events',      (select count(*) from ev),
                 'sessions',    (select count(*) from (select session_id from ev where session_id is not null group by session_id) x),
                 'devices',     (select count(*) from (select device_id from ev where device_id is not null group by device_id) x),
                 'new_devices', (select count(*) from firsts where first_day >= v_fromday)
               ),
    'stickiness', jsonb_build_object(
        'dau', (select count(distinct device_id) from analytics_events
                 where created_at >= greatest(now() - interval '1 day',  v_floor)),
        'wau', (select count(distinct device_id) from analytics_events
                 where created_at >= greatest(now() - interval '7 days', v_floor)),
        'mau', (select count(distinct device_id) from analytics_events
                 where created_at >= greatest(now() - interval '30 days', v_floor))
      ),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object(
                 'day', day, 'sessions', sessions, 'devices', devices,
                 'new_devices', new_devices, 'events', events) order by day), '[]'::jsonb)
              from daily),
    'top_events', (select coalesce(jsonb_agg(jsonb_build_object('event', event, 'n', n) order by n desc), '[]'::jsonb)
              from (select event, count(*) n from ev group by event) t),
    'metrics', (select coalesce(jsonb_agg(jsonb_build_object('metric', metric, 'n', n) order by n desc), '[]'::jsonb)
              from (select metric, count(*) n from ev where metric is not null group by 1) t),
    'modes', (select coalesce(jsonb_agg(jsonb_build_object('mode', mode, 'n', n) order by n desc), '[]'::jsonb)
              from (select mode, count(*) n from ev where mode is not null group by 1) t),
    'sources', (select coalesce(jsonb_agg(jsonb_build_object('source', source, 'devices', devices) order by devices desc), '[]'::jsonb)
              from (select source, count(*) devices
                    from (select source, device_id from ev
                          where event = 'app_open' and device_id is not null
                          group by source, device_id) sd
                    group by source) t)
  ) into result;

  return result;
end;
$function$;

-- ----------------------------------------------------------------------------
-- ROLLBACK: the function as it was before 29 Nov 2026 (from pg_get_functiondef).
-- Uncomment and run to restore it.
-- ----------------------------------------------------------------------------
-- CREATE OR REPLACE FUNCTION public.analytics_summary(p_token text, p_days integer DEFAULT 30, p_since date DEFAULT '2026-07-10'::date)
--  RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
-- AS $function$
-- declare
--   v_floor   timestamptz := (p_since::timestamp at time zone 'Australia/Sydney');
--   v_today   date        := (now() at time zone 'Australia/Sydney')::date;
--   v_from    timestamptz := greatest(now() - make_interval(days => p_days), v_floor);
--   v_fromday date        := greatest(v_today - p_days, p_since);
--   result    jsonb;
-- begin
--   if not intro_is_admin(p_token) then return '{}'::jsonb; end if;
--   with ev as (select * from analytics_events where created_at >= v_from),
--   firsts as (select device_id, min(created_at at time zone 'Australia/Sydney')::date as first_day
--              from analytics_events group by device_id),
--   daily as (
--     select (e.created_at at time zone 'Australia/Sydney')::date as day,
--            count(distinct e.session_id) as sessions, count(distinct e.device_id) as devices,
--            count(distinct e.device_id) filter (where f.first_day = (e.created_at at time zone 'Australia/Sydney')::date) as new_devices,
--            count(*) as events
--     from ev e join firsts f on f.device_id = e.device_id group by 1)
--   select jsonb_build_object(
--     'range_days', p_days, 'since', p_since, 'from_day', v_fromday,
--     'totals', (select jsonb_build_object('events', count(*), 'sessions', count(distinct session_id),
--                  'devices', count(distinct device_id),
--                  'new_devices', (select count(*) from firsts where first_day >= v_fromday)) from ev),
--     'stickiness', jsonb_build_object(
--         'dau', (select count(distinct device_id) from analytics_events where created_at >= greatest(now() - interval '1 day', v_floor)),
--         'wau', (select count(distinct device_id) from analytics_events where created_at >= greatest(now() - interval '7 days', v_floor)),
--         'mau', (select count(distinct device_id) from analytics_events where created_at >= greatest(now() - interval '30 days', v_floor))),
--     'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'sessions', sessions, 'devices', devices,
--                  'new_devices', new_devices, 'events', events) order by day), '[]'::jsonb) from daily),
--     'top_events', (select coalesce(jsonb_agg(jsonb_build_object('event', event, 'n', n) order by n desc), '[]'::jsonb)
--               from (select event, count(*) n from ev group by event) t),
--     'metrics', (select coalesce(jsonb_agg(jsonb_build_object('metric', metric, 'n', n) order by n desc), '[]'::jsonb)
--               from (select props->>'metric' metric, count(*) n from ev where event = 'view_metric' and props->>'metric' is not null group by 1) t),
--     'modes', (select coalesce(jsonb_agg(jsonb_build_object('mode', mode, 'n', n) order by n desc), '[]'::jsonb)
--               from (select props->>'mode' mode, count(*) n from ev where event = 'mode_change' and props->>'mode' is not null group by 1) t),
--     'sources', (select coalesce(jsonb_agg(jsonb_build_object('source', source, 'devices', devices) order by devices desc), '[]'::jsonb)
--               from (select coalesce(utm->>'source', nullif(referrer,''), '(direct)') source, count(distinct device_id) devices
--                     from ev where event = 'app_open' group by 1) t)
--   ) into result;
--   return result;
-- end;
-- $function$;
