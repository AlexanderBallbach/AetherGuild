-- Aether Guild web app: tables, limits and access rules on the homelab Supabase (Postgres).
-- Safe to run again. Run as the postgres role.
--
-- Who may do what:
--   anyone            read reports and articles
--   signed-in account add a report under its own name, change or delete its own reports, add an article that is not there yet
--   nobody            change or delete another account's report, or any article, through the API. Moderate from Supabase Studio or psql.
begin;

create table if not exists public.guild_reports (
  id         uuid primary key default gen_random_uuid(),          -- made by the app, so a retry cannot send twice
  user_id    uuid default auth.uid() references auth.users (id) on delete set null,
  title      text not null check (title = btrim(title) and char_length(title) between 1 and 120),
  color      text not null check (color in ('#00aaff', '#ffaa00', '#ff0000')),
  lat        double precision not null check (lat between -90 and 90),       -- NaN sorts above 90, so it fails too
  lng        double precision not null check (lng between -180 and 180),
  details    text not null default '' check (char_length(details) <= 5000),
  emf        double precision check (emf between 0 and 1e9),
  temp       double precision check (temp between -300 and 1e6),
  sound      double precision check (sound between -1000 and 1000),
  status     text not null default 'pending_review' check (char_length(status) between 1 and 40),
  created_at timestamptz not null default now()
);
alter table public.guild_reports add column if not exists edited_at timestamptz;     -- when its owner last changed it
create index if not exists guild_reports_new  on public.guild_reports (created_at desc);
create index if not exists guild_reports_user on public.guild_reports (user_id, created_at);

create table if not exists public.guild_articles (
  id           text generated always as (regexp_replace(title, '[ /]', '_', 'g')) stored primary key,
  title        text not null check (title = btrim(title) and char_length(title) between 1 and 300),
  html         text not null check (octet_length(html) between 1 and 1000000),
  source       text not null default 'wikipedia' check (source in ('wikipedia', 'guild')),
  source_title text check (char_length(source_title) <= 300),
  imported_at  timestamptz not null default now(),
  added_by     uuid default auth.uid() references auth.users (id) on delete set null
);
create index if not exists guild_articles_user on public.guild_articles (added_by, imported_at);

-- Sets who, when and status itself, whatever the client sent, and holds the write limits.
-- An insert without an account (Studio, psql, a restore) passes through untouched.
create or replace function public.guild_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  n  integer;
begin
  if me is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('guild:' || me::text, 0));
  if tg_table_name = 'guild_reports' then
    new.user_id := me; new.created_at := now(); new.edited_at := null; new.status := 'pending_review';
    select count(*) into n from public.guild_reports where user_id = me and created_at > now() - interval '1 hour';
    if n >= 30 then raise exception 'Hourly report limit reached' using errcode = 'PT429'; end if;
  else
    new.added_by := me; new.imported_at := now(); new.source := 'wikipedia';
    select count(*) into n from public.guild_articles where added_by = me and imported_at > now() - interval '1 hour';
    if n >= 20 then raise exception 'Hourly article limit reached' using errcode = 'PT429'; end if;
  end if;
  -- The database is shared with other sites, so this app may not fill its disk.
  if pg_total_relation_size(tg_relid) > 2147483648 then
    raise exception 'Storage limit reached' using errcode = 'PT507';
  end if;
  return new;
end $$;
revoke all on function public.guild_before_insert() from public, anon, authenticated;

drop trigger if exists guild_before_insert on public.guild_reports;
create trigger guild_before_insert before insert on public.guild_reports for each row execute function public.guild_before_insert();
drop trigger if exists guild_before_insert on public.guild_articles;
create trigger guild_before_insert before insert on public.guild_articles for each row execute function public.guild_before_insert();

-- A report its owner has changed says so, and has to be reviewed again. Moderating it (no account) passes through.
create or replace function public.guild_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then new.edited_at := now(); new.status := 'pending_review'; end if;
  return new;
end $$;
revoke all on function public.guild_before_update() from public, anon, authenticated;
drop trigger if exists guild_before_update on public.guild_reports;
create trigger guild_before_update before update on public.guild_reports for each row execute function public.guild_before_update();

-- Supabase grants everything on a new table to the API roles, so take it all back first.
revoke all on public.guild_reports, public.guild_articles from public, anon, authenticated;
grant select on public.guild_reports to anon, authenticated;
grant insert (id, title, color, lat, lng, details, emf, temp, sound) on public.guild_reports to authenticated;
grant update (title, color, lat, lng, details, emf, temp, sound), delete on public.guild_reports to authenticated;
grant select (id, title, html, source, source_title, imported_at) on public.guild_articles to anon, authenticated;
grant insert (title, html, source_title) on public.guild_articles to authenticated;

alter table public.guild_reports  enable row level security;
alter table public.guild_articles enable row level security;
drop policy if exists guild_reports_read on public.guild_reports;
create policy guild_reports_read on public.guild_reports for select to anon, authenticated using (true);
drop policy if exists guild_reports_add on public.guild_reports;
create policy guild_reports_add on public.guild_reports for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists guild_reports_change on public.guild_reports;
create policy guild_reports_change on public.guild_reports for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists guild_reports_delete on public.guild_reports;
create policy guild_reports_delete on public.guild_reports for delete to authenticated using (user_id = (select auth.uid()));
drop policy if exists guild_articles_read on public.guild_articles;
create policy guild_articles_read on public.guild_articles for select to anon, authenticated using (true);
drop policy if exists guild_articles_add on public.guild_articles;
create policy guild_articles_add on public.guild_articles for insert to authenticated with check (added_by = (select auth.uid()));

commit;
notify pgrst, 'reload schema';
