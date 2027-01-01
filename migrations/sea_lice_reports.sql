-- Sea lice reports (2 Jan 2027). New and additive: touches no existing table or function.
-- Apply BEFORE the app change goes live; until then the strip says "Couldn't load".
-- Undo: drop function public.report_sea_lice(text, text);
--       drop function public.sea_lice_recent();
--       drop table public.sea_lice_reports;

begin;

create table if not exists public.sea_lice_reports (
  id          bigint generated always as identity primary key,
  reported_at timestamptz not null default now(),
  level       text not null check (level in ('few', 'lots')),
  ip_hash     text not null,
  device_hash text not null
);
create index if not exists sea_lice_reports_at on public.sea_lice_reports (reported_at desc);

-- No direct access: reads and writes go through the two functions below, so the
-- hashes are never readable from a phone.
alter table public.sea_lice_reports enable row level security;
revoke all on public.sea_lice_reports from anon, authenticated;

-- One report per phone per 4 h. Keyed on the phone as well as the IP, because swimmers
-- on the same mobile carrier or cafe wifi can share an IP. The device id is whatever the
-- caller sends, so a cap of 10 per IP per 4 h bounds a script that invents new ones.
create or replace function public.report_sea_lice(p_level text, p_device text default null)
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

  insert into public.sea_lice_reports (level, ip_hash, device_hash) values (p_level, v_iph, v_dev);
  return 'ok';
end;
$function$;

create or replace function public.sea_lice_recent()
returns table (reported_at timestamptz, level text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select r.reported_at, r.level
    from public.sea_lice_reports r
   where r.reported_at > now() - interval '48 hours'
   order by r.reported_at asc
   limit 500;
$function$;

revoke all on function public.report_sea_lice(text, text) from public;
revoke all on function public.sea_lice_recent() from public;
grant execute on function public.report_sea_lice(text, text) to anon, authenticated;
grant execute on function public.sea_lice_recent() to anon, authenticated;

commit;
