-- print_log_events_source — read-only, 29 Nov 2026. Changes nothing.
-- The install-prompt events (a2hs_shown / a2hs_dismissed / a2hs_cta) have been sent by
-- the app since 10 Aug 2026 but none is in analytics_events. The Worker's /log route
-- forwards every event to log_events(), so the filter is likely in there.
-- HOW TO RUN: paste into the Supabase SQL editor, Run, and copy the result back.
select pg_get_functiondef(p.oid) as log_events_source
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'log_events';
