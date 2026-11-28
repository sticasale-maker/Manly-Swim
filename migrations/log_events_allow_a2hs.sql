-- ============================================================================
-- log_events_allow_a2hs — let the install-prompt events through (29 Nov 2026)
-- ============================================================================
-- log_events() is the only door into analytics_events: the Worker's /log route hands
-- it every batch, and it keeps only event names on its allow-list, dropping the rest
-- silently (one "raise log" line). Since 10 Aug 2026 index.html has sent a2hs_shown,
-- a2hs_dismissed, a2hs_cta and a2hs_choice for the install funnel, but none was on the
-- list, so the stats panel's Install funnel card showed 0 seen / 0 dismissed / 0 tapped.
--
-- Its source was not in this repo before. It is copied here from pg_get_functiondef
-- (29 Nov 2026) with only the four a2hs_* names added. Volume is small: a2hs_shown fires
-- at most once per visit, and only on devices that have not installed.
--
-- Still dropped, on purpose until the owner chooses (index.html sends them):
--   bars_tip, board_view, habit_set, metric_names, open_air, open_more, oracle_speak,
--   share_qr, tab_view, time_poll_vote, time_style
--
-- HOW TO RUN: paste this whole file into the Supabase SQL editor and Run.
-- "Success. No rows returned" means it is installed. New events count from then on;
-- the ones dropped since August are gone.
-- ============================================================================

create or replace function public.log_events(p_rows jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  r       jsonb;
  n       int := 0;
  skipped int := 0;
  allowed text[] := array[
    'app_open',
    'session_end',
    'view_metric',
    'open_timeline',
    'open_news',
    'mode_change',
    'install_pwa',
    'submit_intro',
    'share',
    'feedback',
    'error',
    'rail_style',
    'view_mode',
    'open_custom',
    'guide_open',
    'ns_degraded',
    'failover_vecchio',
    'forecast_rating',
    -- install funnel (29 Nov 2026)
    'a2hs_shown',
    'a2hs_dismissed',
    'a2hs_cta',
    'a2hs_choice'
  ];
begin
  if jsonb_typeof(p_rows) <> 'array' then
    return 0;
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    if (r->>'event') = any(allowed)
       and (r->>'device_id')  is not null
       and (r->>'session_id') is not null
    then
      insert into public.analytics_events
        (device_id, session_id, event, props, referrer, utm, app_build, pwa)
      values (
        (r->>'device_id')::uuid,
        (r->>'session_id')::uuid,
        r->>'event',
        coalesce(r->'props', '{}'::jsonb),
        left(r->>'referrer', 500),
        coalesce(r->'utm', '{}'::jsonb),
        r->>'app_build',
        coalesce((r->>'pwa')::boolean, false)
      );
      n := n + 1;
    else
      skipped := skipped + 1;
    end if;
  end loop;

  if skipped > 0 then
    raise log 'log_events: skipped % of % rows (unknown event name or missing id)',
      skipped, skipped + n;
  end if;

  return n;
end;
$function$;
