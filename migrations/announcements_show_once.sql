-- Announcements: store "Once only" (show_once), and hand quiet + show_once back to the editor.
-- Run once in the Supabase SQL editor (owner, 5 Dec 2026).
--
-- Why: the editor has sent p_show_once since it was built, but admin_save_announcement never had
-- that parameter, so the app retried without it and the setting was dropped. And
-- admin_list_announcements never returned quiet or show_once, so reopening a post for editing
-- always showed "Mandatory" and "Once a day", whatever was saved; saving it again then wrote those back.
-- get_active_announcement returns a.*, so the new column reaches phones with no change there.
-- Function bodies below are the live 5 Dec 2026 definitions with only these additions.

begin;

alter table public.announcements
  add column if not exists show_once boolean not null default false;

-- Save: one new parameter. Drop the old 9-argument signature first so PostgREST sees one function.
drop function if exists public.admin_save_announcement(text, uuid, text, text, text, timestamptz, timestamptz, text, boolean);

create function public.admin_save_announcement(
  p_token text, p_id uuid default null, p_title text default null, p_body_html text default null,
  p_image_url text default null, p_starts timestamptz default null, p_ends timestamptz default null,
  p_app text default null, p_quiet boolean default false, p_show_once boolean default false)
returns public.announcements
language plpgsql security definer set search_path to 'public'
as $function$
declare
  r public.announcements;
  v_app  text := coalesce(p_app, 'swim');
  v_sort int;
begin
  if not intro_is_admin(p_token) then
    raise exception 'not authorised' using errcode = 'P0001';
  end if;
  if p_id is null then
    select coalesce(min(sort_order), 1) - 1
      into v_sort
      from public.announcements
     where app = v_app;
    insert into public.announcements
      (title, body_html, image_url, starts_at, ends_at, app, sort_order, quiet, show_once)
    values
      (p_title, p_body_html, p_image_url, p_starts, p_ends, v_app, v_sort,
       coalesce(p_quiet, false), coalesce(p_show_once, false))
    returning * into r;
  else
    update public.announcements
       set title = p_title, body_html = p_body_html, image_url = p_image_url,
           starts_at = p_starts, ends_at = p_ends,
           app = coalesce(p_app, app),
           quiet = coalesce(p_quiet, quiet),
           show_once = coalesce(p_show_once, show_once),
           updated_at = now()
     where id = p_id
    returning * into r;
  end if;
  return r;
end;
$function$;

grant execute on function public.admin_save_announcement(text, uuid, text, text, text, timestamptz, timestamptz, text, boolean, boolean) to anon, authenticated;

-- List: the return table gains quiet and show_once (a changed return type needs drop + create).
drop function if exists public.admin_list_announcements(text, text);

create function public.admin_list_announcements(p_token text, p_app text default null)
returns table(id uuid, title text, image_url text, body_html text,
              starts_at timestamptz, ends_at timestamptz, status text, app text, sort_order integer,
              quiet boolean, show_once boolean)
language plpgsql security definer set search_path to 'public'
as $function$
begin
  if not intro_is_admin(p_token) then
    raise exception 'not authorised' using errcode = 'P0001';
  end if;

  return query
    select a.id, a.title, a.image_url, a.body_html, a.starts_at, a.ends_at,
           case when now() <  a.starts_at then 'scheduled'
                when now() >= a.ends_at   then 'past'
                else 'live' end as status,
           a.app, a.sort_order, a.quiet, a.show_once
    from public.announcements a
    where (p_app is null or a.app is null or a.app = p_app)
    order by a.app nulls first,
             a.sort_order asc nulls last,
             a.starts_at desc;
end;
$function$;

grant execute on function public.admin_list_announcements(text, text) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
