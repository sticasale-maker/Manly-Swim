-- Save the sea conditions with each sea lice report (2 Jan 2027, per owner), so we can
-- look later for a pattern. Collected only: nothing here is shown to swimmers.
--
-- Water temperature, wind, swell and tide are copied here on the server from the hourly
-- log (forecast_history, pruned after 60 days, which is why they are copied). The current
-- is not in that log, so the phone sends it (Open-Meteo marine, an ~8 km model); it can
-- be looked up again by time from Open-Meteo, as can days with no reports.
-- Directions: wind and swell are where they come FROM, the current is where it goes TO.
--
-- Safe to re-run. Phones on the older app keep working: the new arguments are optional.

begin;

alter table public.sea_lice_reports
  add column if not exists conditions_at       timestamptz,
  add column if not exists water_temp_model    float8,
  add column if not exists water_temp_swimmers numeric,
  add column if not exists wind_kmh            float8,
  add column if not exists wind_dir            float8,
  add column if not exists swell_h             float8,
  add column if not exists swell_dir           float8,
  add column if not exists tide_m              float8,
  add column if not exists current_kmh         float8,
  add column if not exists current_dir         float8;

-- Dropped first: two versions side by side would make the old two-argument call ambiguous.
drop function if exists public.report_sea_lice(text, text);

create or replace function public.report_sea_lice(
  p_level        text,
  p_device       text default null,
  p_current_kmh  float8 default null,
  p_current_dir  float8 default null
)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_ip     text;
  v_iph    text;
  v_dev    text;
  v_mine   int;
  v_ip_all int;
  h        public.forecast_history%rowtype;
  v_swim   numeric;
begin
  if p_level is null or p_level not in ('few', 'lots') then
    raise exception 'invalid level' using errcode = 'P0001';
  end if;

  v_ip := coalesce(
    nullif(split_part(nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip', ',', 1), ''),
    nullif(split_part(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ',', 1), ''),
    'unknown'
  );
  v_iph := md5(trim(v_ip) || '|sea-lice');
  v_dev := md5(v_iph || '|' || left(coalesce(p_device, ''), 64));

  -- Serialise per IP so two taps in the same instant cannot both pass the check.
  perform pg_advisory_xact_lock(hashtext(v_iph));

  select count(*) filter (where device_hash = v_dev), count(*)
    into v_mine, v_ip_all
    from public.sea_lice_reports
   where ip_hash = v_iph and reported_at > now() - interval '4 hours';

  if v_mine > 0 or v_ip_all >= 10 then
    raise exception 'cooldown_active' using errcode = 'P0001';
  end if;

  -- The sea at the time. Anything missing stays null: it never stops a report.
  select * into h from public.forecast_history
   where forecast_dt <= now() and forecast_dt > now() - interval '3 hours'
   order by forecast_dt desc limit 1;
  -- The swimmers' own reading, only while it is current (the app's one-day rule).
  select temp_c into v_swim from public.water_temp_now
   where id = 1 and day >= (now() at time zone 'Australia/Sydney')::date - 1;

  insert into public.sea_lice_reports (
    level, ip_hash, device_hash, conditions_at, water_temp_model, water_temp_swimmers,
    wind_kmh, wind_dir, swell_h, swell_dir, tide_m, current_kmh, current_dir)
  values (
    p_level, v_iph, v_dev, h.forecast_dt, h.sea_temp, v_swim,
    h.wind_kmh, h.wind_dir, h.swell1_h, h.swell1_dir, h.tide_m,
    case when p_current_kmh between 0 and 20  then p_current_kmh end,
    case when p_current_dir between 0 and 360 then p_current_dir end);
  return 'ok';
end;
$function$;

revoke all on function public.report_sea_lice(text, text, float8, float8) from public;
grant execute on function public.report_sea_lice(text, text, float8, float8) to anon, authenticated;
notify pgrst, 'reload schema';

commit;
