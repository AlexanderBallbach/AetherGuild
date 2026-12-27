-- Aether Guild: separate witness accounts. Safe to run again. Run as the postgres role, after server/experiences.sql.
--
-- People who were at the same event each write what they remember, alone. The rules, all kept here and not in the page:
--   * Before the accounts open, nobody gets another person's words: not the one who runs it, not through any view or function.
--   * A sealed account cannot be changed, only taken back.
--   * They open by themselves, for everyone at once, when every person on the list has sealed (at least two).
--   * Once open, nobody can write or be added. So every account that can be read was finished before its writer read another.
-- Pages read two views and call functions. The tables take no direct reads or writes, and no view gives out an account id.
begin;

create or replace function guild_inner.witness_ok(w jsonb) returns boolean
language sql immutable parallel safe as $$
  select jsonb_typeof(w) = 'object' and not exists (
    select 1 from jsonb_each(case when jsonb_typeof(w) = 'object' then w else '{}' end) e
      left join (values ('story', 20000), ('spot', 3000), ('others', 3000), ('details', 5000), ('feel', 5000), ('causes', 3000), ('unsure', 3000), ('told', 5000), ('sure', 10), ('talked', 10)) k (part, most) on k.part = e.key
     where k.part is null or jsonb_typeof(e.value) <> 'string' or char_length(e.value #>> '{}') > k.most
        or (e.key = 'sure' and e.value #>> '{}' not in ('clear', 'partly', 'faint')) or (e.key = 'talked' and e.value #>> '{}' not in ('no', 'some', 'lots')))
$$;

create table if not exists public.guild_witness_events (
  id         uuid primary key,                          -- made by the app, so a retry cannot start two
  run_by     uuid references auth.users (id) on delete set null,
  run_name   text not null check (run_name = btrim(run_name) and char_length(run_name) between 1 and 60),
  run_there  boolean not null,                          -- everyone is told if the one who runs it was not there
  title      text not null check (title = btrim(title) and char_length(title) between 3 and 120),
  happened   text not null default '' check (char_length(happened) <= 200),
  place      text not null default '' check (char_length(place) <= 200),
  code       text not null default replace(gen_random_uuid()::text, '-', ''),     -- the secret in the invitation link
  opened_at  timestamptz,
  called_off boolean not null default false,
  created_at timestamptz not null default now(),
  check (opened_at is null or not called_off)
);
create index if not exists guild_witness_events_user on public.guild_witness_events (run_by);
create table if not exists public.guild_witness_seats (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.guild_witness_events (id) on delete cascade,
  name       text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  user_id    uuid references auth.users (id) on delete cascade,      -- null: nobody has taken this name yet, or they left
  words      jsonb not null default '{}' check (guild_inner.witness_ok(words)),
  sealed_at  timestamptz,
  gone       boolean not null default false,            -- took their account back
  added_at   timestamptz not null default clock_timestamp(),
  unique (event_id, user_id),
  check (user_id is not null or (words = '{}' and sealed_at is null)),
  check (not gone or user_id is null)
);
create unique index if not exists guild_witness_seats_name on public.guild_witness_seats (event_id, lower(name));
create index if not exists guild_witness_seats_user on public.guild_witness_seats (user_id);

-- The one place where accounts open.
create or replace function guild_inner.witness_open() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.guild_witness_events e set opened_at = now()
   where e.id = old.event_id and e.opened_at is null and not e.called_off
     and (select count(*) from public.guild_witness_seats s where s.event_id = e.id and s.sealed_at is not null) >= 2
     and not exists (select 1 from public.guild_witness_seats s where s.event_id = e.id and s.sealed_at is null and not s.gone);
  return null;
end $$;
drop trigger if exists guild_witness_open on public.guild_witness_seats;
create trigger guild_witness_open after update or delete on public.guild_witness_seats for each row execute function guild_inner.witness_open();

-- ---- what pages read ----
drop view if exists public.guild_witness_list, public.guild_witness_accounts;
create view public.guild_witness_list with (security_barrier) as
  select e.id, e.title, e.happened, e.place, e.run_name, e.run_there, e.run_by is not null as run, e.created_at, e.opened_at, e.called_off,
         e.run_by is not distinct from auth.uid() as i_run,
         case when e.run_by = auth.uid() and e.opened_at is null and not e.called_off then e.code end as code,
         n.people, n.sealed, m.id is not null as i_write, m.sealed_at is not null as i_sealed
    from public.guild_witness_events e
    left join public.guild_witness_seats m on m.event_id = e.id and m.user_id = auth.uid()
   cross join lateral (select count(*) filter (where not s.gone)::int as people, count(s.sealed_at)::int as sealed from public.guild_witness_seats s where s.event_id = e.id) n
   where auth.uid() is not null and (e.run_by = auth.uid() or m.id is not null);

-- Everyone in it sees who is on the list and how far they are. The words come with their own row, or once it is open.
create view public.guild_witness_accounts with (security_barrier) as
  select s.id, s.event_id, s.name, coalesce(s.user_id = auth.uid(), false) as mine, s.added_at,
         case when s.gone then 'gone' when s.sealed_at is not null then 'sealed' when s.user_id is not null then 'writing' else 'asked' end as state,
         case when s.user_id = auth.uid() or (e.opened_at is not null and s.sealed_at is not null) then s.words end as words,
         case when s.user_id = auth.uid() or e.opened_at is not null then s.sealed_at end as sealed_at
    from public.guild_witness_seats s join public.guild_witness_events e on e.id = s.event_id
   where auth.uid() is not null
     and (e.run_by = auth.uid() or exists (select 1 from public.guild_witness_seats m where m.event_id = e.id and m.user_id = auth.uid()));

-- ---- what pages do ----
-- Every change first locks the event, so sealing, adding and opening cannot cross.
create or replace function guild_inner.witness_event(event uuid, running boolean) returns public.guild_witness_events
language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.me(); e public.guild_witness_events;
begin
  select * into e from public.guild_witness_events where id = event for update;
  if e.id is null or not (coalesce(e.run_by = me, false) or (not running and exists (select 1 from public.guild_witness_seats where event_id = event and user_id = me))) then
    raise exception 'Nothing there' using errcode = 'PT404';
  end if;
  return e;
end $$;
create or replace function guild_inner.witness_waiting(e public.guild_witness_events) returns void
language plpgsql set search_path = '' as $$
begin
  if e.opened_at is not null then raise exception 'Already open' using errcode = 'GU002'; end if;
  if e.called_off then raise exception 'Called off' using errcode = 'GU003'; end if;
end $$;

-- names is a list of the others who were there. If the one who starts it was there too, they come first on the list.
create or replace function public.guild_witness_start(id_ uuid, title_ text, happened_ text, place_ text, me_ text, there boolean, names jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.me();
begin
  if exists (select 1 from public.guild_witness_events where id = id_ and run_by = me) then return; end if;          -- a retry
  if jsonb_typeof(names) <> 'array' or jsonb_array_length(names) + there::int not between 2 and 30 then raise exception 'List two to thirty people' using errcode = '22023'; end if;
  perform guild_inner.limit('witness', 10, '1 day');
  if pg_total_relation_size('public.guild_witness_seats') > 1073741824 then raise exception 'Storage limit reached' using errcode = 'PT507'; end if;
  insert into public.guild_witness_events (id, run_by, run_name, run_there, title, happened, place) values (id_, me, btrim(me_), there, btrim(title_), btrim(happened_), btrim(place_));
  if there then insert into public.guild_witness_seats (event_id, name, user_id) values (id_, btrim(me_), me); end if;
  insert into public.guild_witness_seats (event_id, name) select id_, btrim(n) from jsonb_array_elements_text(names) with ordinality x (n, i) order by i;
end $$;

-- What somebody holding the link sees before taking a name.
create or replace function public.guild_witness_peek(event uuid, code_ text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := guild_inner.me(); e public.guild_witness_events;
begin
  select * into e from public.guild_witness_events where id = event and code = code_;
  if e.id is null then raise exception 'Nothing there' using errcode = 'PT404'; end if;
  return jsonb_build_object('title', e.title, 'happened', e.happened, 'place', e.place, 'run_name', e.run_name, 'run_there', e.run_there,
    'closed', e.opened_at is not null or e.called_off,
    'in', exists (select 1 from public.guild_witness_seats where event_id = event and user_id = me),
    'free', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by added_at) from public.guild_witness_seats where event_id = event and user_id is null and not gone), '[]'));
end $$;
create or replace function public.guild_witness_join(event uuid, code_ text, seat uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.me(); e public.guild_witness_events;
begin
  select * into e from public.guild_witness_events where id = event and code = code_ for update;
  if e.id is null then raise exception 'Nothing there' using errcode = 'PT404'; end if;
  if exists (select 1 from public.guild_witness_seats where event_id = event and user_id = me) then return; end if;
  perform guild_inner.witness_waiting(e);
  perform guild_inner.limit('join', 30);
  update public.guild_witness_seats set user_id = me where id = seat and event_id = event and user_id is null and not gone;
  if not found then raise exception 'That name is taken' using errcode = 'GU004'; end if;
end $$;

-- Keeps a draft, or seals it. Gives back whether the accounts are now open.
create or replace function public.guild_witness_save(event uuid, words_ jsonb, seal boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.me(); e public.guild_witness_events := guild_inner.witness_event(event, false); s public.guild_witness_seats;
begin
  select * into s from public.guild_witness_seats where event_id = event and user_id = me;
  if s.id is null then raise exception 'Not a witness here' using errcode = '42501'; end if;
  if s.sealed_at is not null then
    if seal and s.words = words_ then return e.opened_at is not null; end if;                                        -- a retry
    raise exception 'Already sealed' using errcode = 'GU005';
  end if;
  perform guild_inner.witness_waiting(e);
  if seal and (btrim(coalesce(words_ ->> 'story', ''), E' \n\r\t') = '' or words_ ->> 'talked' is null) then raise exception 'Not finished' using errcode = '22023'; end if;
  perform guild_inner.limit('witness-save', 200);
  update public.guild_witness_seats set words = words_, sealed_at = case when seal then now() end where id = s.id;
  return (select opened_at is not null from public.guild_witness_events where id = event);
end $$;

-- Takes the caller's account back and them off the list, at any time. The one who runs it, with no account in it, can
-- leave once it is open or called off. When nobody is left, all of it is deleted.
create or replace function public.guild_witness_leave(event uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.me(); e public.guild_witness_events := guild_inner.witness_event(event, false);
begin
  update public.guild_witness_seats set user_id = null, words = '{}', sealed_at = null, gone = true where event_id = event and user_id = me;
  if not found and e.opened_at is null and not e.called_off then raise exception 'Call it off first' using errcode = '42501'; end if;
  if e.run_by = me and (e.opened_at is not null or e.called_off) then update public.guild_witness_events set run_by = null where id = event; end if;
  delete from public.guild_witness_events x where x.id = event and x.run_by is null and not exists (select 1 from public.guild_witness_seats where event_id = event and user_id is not null);
end $$;

-- For the one who runs it, until it opens.
create or replace function public.guild_witness_add(event uuid, name_ text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform guild_inner.witness_waiting(guild_inner.witness_event(event, true));
  if (select count(*) from public.guild_witness_seats where event_id = event) >= 40 then raise exception 'List is full' using errcode = '22023'; end if;
  perform guild_inner.limit('witness-add', 60);
  insert into public.guild_witness_seats (event_id, name) values (event, btrim(name_));
end $$;
-- Off the list: somebody who will not write. Not after they sealed.
create or replace function public.guild_witness_drop(event uuid, seat uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform guild_inner.witness_waiting(guild_inner.witness_event(event, true));
  delete from public.guild_witness_seats where id = seat and event_id = event and sealed_at is null and not gone and user_id is distinct from auth.uid();
  if not found then raise exception 'Cannot do that' using errcode = '42501'; end if;
end $$;
-- The wrong person took a name: what they wrote is deleted unread, the name is free again, and the old link stops working.
create or replace function public.guild_witness_free(event uuid, seat uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform guild_inner.witness_waiting(guild_inner.witness_event(event, true));
  update public.guild_witness_seats set user_id = null, words = '{}', sealed_at = null where id = seat and event_id = event and user_id <> auth.uid();
  if not found then raise exception 'Cannot do that' using errcode = '42501'; end if;
  update public.guild_witness_events set code = replace(gen_random_uuid()::text, '-', '') where id = event;
end $$;
create or replace function public.guild_witness_call_off(event uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform guild_inner.witness_waiting(guild_inner.witness_event(event, true));
  update public.guild_witness_events set called_off = true where id = event;
end $$;

-- ---- who may touch what ----
do $$
declare t text; f record;
begin
  foreach t in array array['guild_witness_events', 'guild_witness_seats'] loop
    execute format('alter table public.%I enable row level security', t);      -- no policy means nobody
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
  end loop;
  foreach t in array array['guild_witness_list', 'guild_witness_accounts'] loop
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  for f in select p.oid::regprocedure as sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'guild_inner' and p.proname like 'witness\_%') or (n.nspname = 'public' and p.proname like 'guild\_witness\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
