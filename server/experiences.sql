-- Aether Guild: experiences, the talk around them, circles and gatherings. Safe to run again. Run as the postgres role.
-- Needs, in this order: Merino's schema (sql/merino.sql in the merino repository, from the version with "held records"),
-- then server/guild.sql.
--
-- The rule everything here follows (Merino SPEC 11): what a person wrote sits in guild_experiences, which only that
-- account can read. What everyone may read is a separate row, made by a trigger from the parts the person chose.
-- Pages read views, and no view gives out an account id. A person who shares without a name stays without one, also
-- when they answer comments on their own story.
begin;

-- Inner parts live in a schema the API does not serve, so they cannot be called from outside.
create schema if not exists guild_inner;

-- ---- names ----
create table if not exists public.guild_people (
  user_id  uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name     text not null check (name = btrim(name) and char_length(name) between 2 and 40 and name !~ '[[:cntrl:]@]'),
  moderator boolean not null default false           -- set by hand in psql
);
create unique index if not exists guild_people_name on public.guild_people (lower(name));

create or replace function guild_inner.moderates() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select moderator from public.guild_people where user_id = auth.uid()), false)
$$;

-- ---- limits: one small log of recent writes per account, kept a day ----
create table if not exists public.guild_writes (user_id uuid not null references auth.users (id) on delete cascade, what text not null, at timestamptz not null default now());
create index if not exists guild_writes_user on public.guild_writes (user_id, what, at);
create or replace function guild_inner.limit(what_ text, most integer, per interval default '1 hour') returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('guild:' || me::text, 0));
  delete from public.guild_writes where user_id = me and at < now() - interval '1 day';
  if (select count(*) from public.guild_writes where user_id = me and what = what_ and at > now() - per) >= most then
    raise exception 'Limit reached' using errcode = 'PT429';
  end if;
  insert into public.guild_writes (user_id, what) values (me, what_);
end $$;

-- ---- circles ----
create table if not exists public.guild_circles (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (name = btrim(name) and char_length(name) between 3 and 80),
  about      text not null default '' check (char_length(about) <= 2000),
  area       text not null default '' check (char_length(area) <= 100),
  joining    text not null default 'open' check (joining in ('open', 'ask')),
  held_back  boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.guild_members (
  circle_id uuid not null references public.guild_circles (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  role      text not null check (role in ('asked', 'member', 'keeper', 'removed')),
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);
create index if not exists guild_members_user on public.guild_members (user_id);
create or replace function guild_inner.role(circle uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.guild_members m join public.guild_circles c on c.id = m.circle_id and not c.held_back where m.circle_id = circle and m.user_id = auth.uid()
$$;

-- ---- experiences: the private record ----
-- words and pub hold the same parts. pub is what the person chose to show, in the words they chose to show it in.
create or replace function guild_inner.words_ok(w jsonb) returns boolean
language sql immutable parallel safe as $$
  select jsonb_typeof(w) = 'object' and not exists (
    select 1 from jsonb_each(case when jsonb_typeof(w) = 'object' then w else '{}' end) e
      left join (values ('title', 120), ('story', 20000), ('feel', 5000), ('scared', 5000), ('curious', 5000), ('mean', 5000), ('hope', 5000), ('dread', 5000),
                        ('more', 10000), ('happened', 200), ('place', 200), ('people', 1000), ('causes', 2000)) k (part, most) on k.part = e.key
     where k.part is null or jsonb_typeof(e.value) <> 'string' or char_length(e.value #>> '{}') > k.most)
$$;
create table if not exists public.guild_experiences (
  id         uuid primary key default gen_random_uuid(),       -- made by the app, so a retry cannot save twice
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  words      jsonb not null check (guild_inner.words_ok(words)),
  kind       text check (kind in ('presence', 'dream', 'voice', 'object', 'creature', 'sky', 'healing', 'knowing', 'other')),
  sure       text check (sure in ('clear', 'partly', 'faint')),
  compared   text check (compared in ('no', 'some', 'lots')),  -- talked it over with others who were there
  lat        double precision check (lat between -90 and 90),
  lng        double precision check (lng between -180 and 180),
  shared     boolean not null default false,
  pub        jsonb not null default '{}' check (guild_inner.words_ok(pub)),
  pub_kind   boolean not null default false,
  pub_memory boolean not null default false,                   -- sure and compared
  pub_area   integer check (pub_area in (5000, 25000)),        -- size in meters of the area shown, null for none
  signed     boolean not null default false,                   -- show the person's name
  talk       text not null default 'first' check (talk in ('open', 'first', 'none')),       -- first: the owner sees a comment before others do
  circle_id  uuid references public.guild_circles (id) on delete set null,
  held_back  boolean not null default false,                   -- a moderator took the public part down; the record itself is untouched
  created_at timestamptz not null default now(),
  edited_at  timestamptz,
  check ((lat is null) = (lng is null)),
  check (not shared or btrim(coalesce(pub ->> 'title', '')) <> '')
);
create index if not exists guild_experiences_user on public.guild_experiences (user_id, created_at desc);

-- ---- the public part ----
create table if not exists public.guild_experiences_public (
  id         uuid primary key references public.guild_experiences (id) on delete cascade,
  body       jsonb not null,
  nonce      text not null,
  hash       text not null,              -- the subject in Merino's ledger: anyone can check that this version is unaltered
  shared_on  date not null default current_date,        -- days, not times, so this cannot be matched to a report the same person sent
  changed_on date
);
create index if not exists guild_experiences_public_new on public.guild_experiences_public (shared_on desc, id);

create or replace function guild_inner.experience_before() returns trigger
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  -- By hand in psql, by a deleted circle, or by a keeper or moderator acting on somebody else's: not an edit.
  if me is null or pg_trigger_depth() > 1 or (tg_op = 'UPDATE' and (me <> old.user_id or new.held_back is distinct from old.held_back)) then return new; end if;
  if tg_op = 'INSERT' then
    new.user_id := me; new.created_at := now(); new.edited_at := null; new.held_back := false;
  else
    new.edited_at := now();
    if old.shared and not new.shared then return new; end if;             -- taking something back is never held up by a limit
  end if;
  if new.circle_id is not null and (tg_op = 'INSERT' or new.circle_id is distinct from old.circle_id)
     and coalesce(guild_inner.role(new.circle_id), '') not in ('member', 'keeper') then
    raise exception 'Not a member of that circle' using errcode = '42501';
  end if;
  if new.signed and not exists (select 1 from public.guild_people where user_id = me) then
    raise exception 'Choose a name first' using errcode = 'GU001';
  end if;
  perform guild_inner.limit('experience', 60);
  if pg_total_relation_size('public.guild_experiences') > 2147483648 then raise exception 'Storage limit reached' using errcode = 'PT507'; end if;
  return new;
end $$;

-- Makes the public part again in the same transaction and records it in Merino's ledger.
-- A change to something private leaves no public trace, not even a date.
create or replace function guild_inner.experience_publish() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  was public.guild_experiences_public;
  b jsonb;
  n text := replace(gen_random_uuid()::text, '-', '');
  h text;
  t bigint := merino.minute(now(), 15);
  moved boolean;
begin
  select * into was from public.guild_experiences_public where id = new.id;
  if new.shared and not new.held_back then
    select coalesce(jsonb_object_agg(key, btrim(value, E' \n\r\t')), '{}') into b from jsonb_each_text(new.pub) where btrim(value, E' \n\r\t') <> '';
    b := b || jsonb_strip_nulls(jsonb_build_object('kind', case when new.pub_kind then new.kind end,
      'sure', case when new.pub_memory then new.sure end, 'compared', case when new.pub_memory then new.compared end,
      'geo', merino.held_geo(new.lat, new.lng, new.pub_area)));
  end if;
  if b is not distinct from was.body then return null; end if;
  moved := was.id is not null and b is not null and (b -> 'geo') is distinct from (was.body -> 'geo');
  if was.id is not null and (b is null or moved) then perform merino.ledger_append('aether', 'delete', was.hash, t, 'sys:guild'); end if;
  if b is null then delete from public.guild_experiences_public where id = was.id; return null; end if;
  h := merino.held_subject('guild.experience', new.id::text, n, b);
  perform merino.ledger_append('aether', case when was.id is null or moved then 'report' else 'supersede' end, h, t, 'sys:guild');
  insert into public.guild_experiences_public (id, body, nonce, hash) values (new.id, b, n, h)
    on conflict (id) do update set body = excluded.body, nonce = excluded.nonce, hash = excluded.hash, changed_on = current_date;
  return null;
end $$;
create or replace function guild_inner.experience_unpublish() returns trigger
language plpgsql security definer set search_path = '' as $$
declare gone text;
begin
  delete from public.guild_experiences_public where id = old.id returning hash into gone;
  if gone is not null then perform merino.ledger_append('aether', 'delete', gone, merino.minute(now(), 15), 'sys:guild'); end if;
  return old;
end $$;
drop trigger if exists guild_experience_before on public.guild_experiences;
create trigger guild_experience_before before insert or update on public.guild_experiences for each row execute function guild_inner.experience_before();
drop trigger if exists guild_experience_publish on public.guild_experiences;
create trigger guild_experience_publish after insert or update on public.guild_experiences for each row execute function guild_inner.experience_publish();
drop trigger if exists guild_experience_unpublish on public.guild_experiences;
create trigger guild_experience_unpublish before delete on public.guild_experiences for each row execute function guild_inner.experience_unpublish();

-- ---- reactions, comments, blocks, reports ----
-- These hang on the public part, so taking a story back takes the talk about it down with it.
create table if not exists public.guild_reactions (
  experience_id uuid not null references public.guild_experiences_public (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  kind          text not null check (kind in ('with', 'same', 'thanks', 'wonder')),
  primary key (experience_id, user_id, kind)
);
create table if not exists public.guild_comments (
  id            uuid primary key default gen_random_uuid(),
  experience_id uuid references public.guild_experiences_public (id) on delete cascade,
  circle_id     uuid references public.guild_circles (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  words         text not null check (btrim(words) <> '' and char_length(words) <= 4000),
  state         text not null check (state in ('shown', 'waiting', 'down')),
  reviewed      boolean not null default false,         -- a moderator looked and kept it, so reports no longer hide it
  created_at    timestamptz not null default now(),
  check (num_nonnulls(experience_id, circle_id) = 1)
);
create index if not exists guild_comments_story on public.guild_comments (experience_id, created_at);
create index if not exists guild_comments_circle on public.guild_comments (circle_id, created_at);
create table if not exists public.guild_blocks (
  user_id uuid not null references auth.users (id) on delete cascade,
  other   uuid not null references auth.users (id) on delete cascade,
  primary key (user_id, other)
);
create table if not exists public.guild_flags (
  user_id       uuid not null references auth.users (id) on delete cascade,
  what          text not null check (what in ('story', 'comment', 'circle')),
  id            uuid not null,
  why           text not null check (why in ('unkind', 'private', 'closed', 'danger', 'spam')),
  settled       boolean not null default false,
  created_at    timestamptz not null default now(),
  primary key (user_id, what, id)
);

create or replace function guild_inner.owner(story uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select user_id from public.guild_experiences where id = story $$;
create or replace function guild_inner.blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.guild_blocks where user_id = a and other = b) $$;
create or replace function guild_inner.hides(them uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.guild_blocks where user_id = auth.uid() and other = them) $$;

-- ---- gatherings ----
create table if not exists public.guild_gatherings (
  id         uuid primary key default gen_random_uuid(),
  circle_id  uuid not null references public.guild_circles (id) on delete cascade,
  user_id    uuid references auth.users (id) on delete set null,
  title      text not null check (title = btrim(title) and char_length(title) between 3 and 120),
  starts_at  timestamptz not null,
  place      text not null default '' check (char_length(place) <= 300),
  details    text not null default '' check (char_length(details) <= 3000),
  called_off boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists guild_gatherings_when on public.guild_gatherings (circle_id, starts_at);
create table if not exists public.guild_going (
  gathering_id uuid not null references public.guild_gatherings (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  primary key (gathering_id, user_id)
);

-- ---- what pages read ----
-- Views run as their owner and so see past the row rules below. Each one names exactly what it gives out, and to whom.
drop view if exists public.guild_stories, public.guild_talk, public.guild_circle_list, public.guild_circle_people, public.guild_gathering_list, public.guild_reported, public.guild_blocked_people;
create view public.guild_stories with (security_barrier) as
  select p.id, p.body, p.nonce, p.hash, p.shared_on, p.changed_on,
         e.talk <> 'none' as talk,           -- not which kind: somebody blocked could work out from it who wrote the story
         c.id as circle_id, c.name as circle,
         case when e.signed then w.name end as name,
         (select count(*) from public.guild_comments k where k.experience_id = p.id and k.state = 'shown')::int as comments,
         coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) n from public.guild_reactions r where r.experience_id = p.id group by kind) x), '{}') as reactions,
         coalesce((select jsonb_agg(kind) from public.guild_reactions r where r.experience_id = p.id and r.user_id = auth.uid()), '[]') as my_reactions
    from public.guild_experiences_public p join public.guild_experiences e on e.id = p.id
    left join public.guild_circles c on c.id = e.circle_id and not c.held_back
    left join public.guild_people w on w.user_id = e.user_id
   where not (e.signed and guild_inner.hides(e.user_id));

create view public.guild_talk with (security_barrier) as
  select k.id, k.experience_id, k.circle_id, k.words, k.state, k.created_at, k.user_id is not distinct from auth.uid() as mine,
         k.experience_id is not null and k.user_id = e.user_id as by_owner,
         case when k.experience_id is not null and k.user_id = e.user_id and not e.signed then null else coalesce(w.name, 'A member') end as name,
         coalesce(e.user_id = auth.uid(), false) as my_story
    from public.guild_comments k
    left join public.guild_experiences e on e.id = k.experience_id
    left join public.guild_people w on w.user_id = k.user_id
   where (k.user_id is not distinct from auth.uid()
          or (k.state = 'shown' or (k.state = 'waiting' and e.user_id = auth.uid()))
             -- Blocking someone never hides their unnamed answers on their own story: that would tell who wrote it.
             and (not guild_inner.hides(k.user_id) or (k.experience_id is not null and k.user_id = e.user_id and not e.signed)))
     and (k.circle_id is null or guild_inner.role(k.circle_id) in ('member', 'keeper'));

create view public.guild_circle_list with (security_barrier) as
  select c.id, c.name, c.about, c.area, c.joining, c.created_at::date as created_on, guild_inner.role(c.id) as my_role,
         (select count(*) from public.guild_members m where m.circle_id = c.id and m.role in ('member', 'keeper'))::int as members,
         case when guild_inner.role(c.id) = 'keeper' then (select count(*) from public.guild_members m where m.circle_id = c.id and m.role = 'asked')::int else 0 end as asking,
         (select count(*) from public.guild_experiences_public p join public.guild_experiences e on e.id = p.id where e.circle_id = c.id)::int as stories
    from public.guild_circles c where not c.held_back;

-- Members see who else is in. Someone asking to join is seen by the keepers only.
create view public.guild_circle_people with (security_barrier) as
  select m.circle_id, coalesce(w.name, 'A member') as name, m.role, m.user_id = auth.uid() as me
    from public.guild_members m left join public.guild_people w on w.user_id = m.user_id
   where (m.role in ('member', 'keeper') and guild_inner.role(m.circle_id) in ('member', 'keeper'))
      or (m.role in ('asked', 'removed') and guild_inner.role(m.circle_id) = 'keeper');

-- Anyone sees that a gathering is planned and on which day. Where, when exactly and the rest are for members.
create view public.guild_gathering_list with (security_barrier) as
  select g.id, g.circle_id, c.name as circle, g.title, g.called_off, g.starts_at::date as day,
         case when x.inside then g.starts_at end as starts_at, case when x.inside then g.place end as place, case when x.inside then g.details end as details,
         (select count(*) from public.guild_going o where o.gathering_id = g.id)::int as going,
         exists (select 1 from public.guild_going o where o.gathering_id = g.id and o.user_id = auth.uid()) as i_go,
         coalesce(g.user_id = auth.uid(), false) or guild_inner.role(g.circle_id) = 'keeper' as i_run
    from public.guild_gatherings g join public.guild_circles c on c.id = g.circle_id and not c.held_back
   cross join lateral (select coalesce(guild_inner.role(g.circle_id) in ('member', 'keeper'), false) as inside) x
   where g.starts_at > now() - interval '1 day';

-- For moderators: what was reported, why and how often. Never by whom, and never anything private.
create view public.guild_reported with (security_barrier) as select * from (
  select f.what, f.id, count(*)::int as reports, array_agg(distinct f.why) as why, min(f.created_at) as since,
         case f.what when 'story' then (select body ->> 'title' from public.guild_experiences_public where id = f.id)
                     when 'circle' then (select name from public.guild_circles where id = f.id) else 'Comment' end as title,
         case f.what when 'story' then (select concat_ws(E'\n\n', body ->> 'story', body ->> 'feel', body ->> 'scared', body ->> 'curious', body ->> 'mean', body ->> 'hope', body ->> 'dread', body ->> 'more', body ->> 'happened', body ->> 'place', body ->> 'people', body ->> 'causes') from public.guild_experiences_public where id = f.id)
                     when 'circle' then (select about from public.guild_circles where id = f.id) else (select words from public.guild_comments where id = f.id) end as words
    from public.guild_flags f where not f.settled and guild_inner.moderates() group by f.what, f.id) x where words is not null;

create view public.guild_blocked_people with (security_barrier) as
  select w.name from public.guild_blocks b join public.guild_people w on w.user_id = b.other where b.user_id = auth.uid();

-- ---- what pages do ----
-- Each function checks the account itself. The tables behind them take no direct writes.
create or replace function guild_inner.me() returns uuid language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return auth.uid();
end $$;
create or replace function guild_inner.named() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.guild_people where user_id = guild_inner.me()) then raise exception 'Choose a name first' using errcode = 'GU001'; end if;
  return auth.uid();
end $$;

create or replace function public.guild_whoami() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', (select name from public.guild_people where user_id = auth.uid()), 'moderator', guild_inner.moderates(),
    'waiting', (select count(*) from public.guild_comments k join public.guild_experiences e on e.id = k.experience_id
                 where e.user_id = auth.uid() and k.state = 'waiting' and not guild_inner.hides(k.user_id)),
    'reported', case when guild_inner.moderates() then (select count(*) from public.guild_reported) else 0 end)
$$;
create or replace function public.guild_set_name(name_ text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform guild_inner.limit('name', 5, '1 day');
  insert into public.guild_people (user_id, name) values (guild_inner.me(), btrim(name_)) on conflict (user_id) do update set name = excluded.name;
end $$;

create or replace function public.guild_react(story uuid, kind_ text, on_ boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.me();
begin
  if not on_ then delete from public.guild_reactions where experience_id = story and user_id = me and kind = kind_; return; end if;
  perform guild_inner.limit('react', 200);
  if guild_inner.blocked(guild_inner.owner(story), me) then return; end if;
  insert into public.guild_reactions values (story, me, kind_) on conflict do nothing;
end $$;

-- Gives back the state. Someone the owner has blocked is told "waiting", like anybody whose comment has to be let in:
-- a refusal would tell them who wrote an unnamed story.
create or replace function public.guild_say(id_ uuid, story uuid, circle uuid, words_ text) returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := guild_inner.me();
  owner_ uuid; talk_ text; state_ text := 'shown';
begin
  if story is not null then
    select e.user_id, e.talk into owner_, talk_ from public.guild_experiences e join public.guild_experiences_public p on p.id = e.id where e.id = story;
    if owner_ is null then raise exception 'That story is gone' using errcode = 'PT404'; end if;
    if owner_ <> me then
      perform guild_inner.named();
      if talk_ = 'none' then raise exception 'Comments are off' using errcode = '42501'; end if;
      if talk_ = 'first' or guild_inner.blocked(owner_, me) then state_ := 'waiting'; end if;
    end if;
  else
    perform guild_inner.named();
    if coalesce(guild_inner.role(circle), '') not in ('member', 'keeper') then raise exception 'Members only' using errcode = '42501'; end if;
  end if;
  if exists (select 1 from public.guild_comments where id = id_ and user_id = me) then return state_; end if;      -- a retry
  perform guild_inner.limit('comment', 40);
  insert into public.guild_comments (id, experience_id, circle_id, user_id, words, state) values (id_, story, circle, me, btrim(words_, E' \n\r\t'), state_);
  return state_;
end $$;
-- The owner of a story lets a comment in.
create or replace function public.guild_let_in(comment uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.guild_comments k set state = 'shown' from public.guild_experiences e
   where k.id = comment and k.state = 'waiting' and e.id = k.experience_id and e.user_id = guild_inner.me();
  if not found then raise exception 'Not yours' using errcode = '42501'; end if;
end $$;
-- Whoever wrote it, whose story it is on, or a keeper of the circle.
create or replace function public.guild_unsay(comment uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.me();
begin
  delete from public.guild_comments k where k.id = comment
     and (k.user_id = me or guild_inner.owner(k.experience_id) = me or guild_inner.role(k.circle_id) = 'keeper');
  if not found then raise exception 'Not yours' using errcode = '42501'; end if;
end $$;
create or replace function public.guild_block(comment uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.me(); them uuid; unnamed boolean;
begin
  select k.user_id, coalesce(k.user_id = e.user_id and not e.signed, false) into them, unnamed
    from public.guild_comments k left join public.guild_experiences e on e.id = k.experience_id
   where k.id = comment and exists (select 1 from public.guild_talk t where t.id = comment);
  if them is null or them = me or unnamed then raise exception 'Cannot block' using errcode = '42501'; end if;
  insert into public.guild_blocks values (me, them) on conflict do nothing;
  delete from public.guild_comments k using public.guild_experiences e where e.id = k.experience_id and e.user_id = me and k.user_id = them;
end $$;
create or replace function public.guild_unblock(name_ text) returns void language sql security definer set search_path = '' as $$
  delete from public.guild_blocks b using public.guild_people w where b.user_id = guild_inner.me() and w.user_id = b.other and w.name = name_
$$;
-- Three people reporting a comment take it down until a moderator looks. A story is never hidden by reports alone:
-- it would let three strangers silence somebody.
create or replace function public.guild_report(what_ text, id_ uuid, why_ text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.me();
begin
  if not (case what_ when 'story' then exists (select 1 from public.guild_experiences_public where id = id_)
                    when 'comment' then exists (select 1 from public.guild_talk where id = id_)
                    when 'circle' then exists (select 1 from public.guild_circle_list where id = id_) else false end) then
    raise exception 'Nothing there' using errcode = 'PT404';
  end if;
  perform guild_inner.limit('report', 30);
  insert into public.guild_flags (user_id, what, id, why) values (me, what_, id_, why_) on conflict do nothing;
  if what_ = 'comment' and (select count(*) from public.guild_flags where what = 'comment' and id = id_ and not settled) >= 3 then
    update public.guild_comments set state = 'down' where id = id_ and not reviewed;
  end if;
end $$;
create or replace function public.guild_settle(what_ text, id_ uuid, keep boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not guild_inner.moderates() then raise exception 'Moderators only' using errcode = '42501'; end if;
  if what_ = 'comment' then
    if keep then update public.guild_comments set state = case when state = 'down' then 'shown' else state end, reviewed = true where id = id_;
    else update public.guild_comments set state = 'down', reviewed = true where id = id_; end if;
  elsif what_ = 'story' and not keep then update public.guild_experiences set held_back = true where id = id_;
  elsif what_ = 'circle' and not keep then update public.guild_circles set held_back = true where id = id_;
  end if;
  update public.guild_flags set settled = true where what = what_ and id = id_;
end $$;

create or replace function public.guild_circle_start(id_ uuid, name_ text, about_ text, area_ text, joining_ text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.named();
begin
  if exists (select 1 from public.guild_members where circle_id = id_ and user_id = me) then return; end if;        -- a retry
  perform guild_inner.limit('circle', 5, '1 day');
  insert into public.guild_circles (id, name, about, area, joining) values (id_, btrim(name_), btrim(about_), btrim(area_), joining_);
  insert into public.guild_members (circle_id, user_id, role) values (id_, me, 'keeper');
end $$;
create or replace function public.guild_circle_join(circle uuid) returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.named(); how text; now_ text := guild_inner.role(circle);
begin
  select joining into how from public.guild_circles where id = circle and not held_back;
  if how is null then raise exception 'No such circle' using errcode = 'PT404'; end if;
  if now_ = 'removed' then raise exception 'Removed' using errcode = '42501'; end if;
  if now_ is not null then return now_; end if;
  perform guild_inner.limit('join', 30);
  insert into public.guild_members (circle_id, user_id, role) values (circle, me, case how when 'open' then 'member' else 'asked' end) returning role into now_;
  return now_;
end $$;
-- Leaving also takes the person's stories out of the circle and them off its gatherings. The last person to leave closes
-- it. If the last keeper leaves, whoever has been there longest keeps it.
create or replace function guild_inner.circle_out(circle uuid, them uuid, role_ text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('guild-circle:' || circle::text, 0));
  if role_ is null then delete from public.guild_members where circle_id = circle and user_id = them;
  else update public.guild_members set role = role_ where circle_id = circle and user_id = them; end if;
  delete from public.guild_going o using public.guild_gatherings g where g.id = o.gathering_id and g.circle_id = circle and o.user_id = them;
  update public.guild_experiences set circle_id = null where circle_id = circle and user_id = them;
  if not exists (select 1 from public.guild_members where circle_id = circle and role = 'keeper') then
    update public.guild_members set role = 'keeper' where circle_id = circle and user_id = (select user_id from public.guild_members where circle_id = circle and role = 'member' order by joined_at, user_id limit 1);
    if not found then delete from public.guild_circles where id = circle; end if;
  end if;
end $$;
create or replace function public.guild_circle_leave(circle uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(guild_inner.role(circle), 'removed') = 'removed' then return; end if;
  perform guild_inner.circle_out(circle, guild_inner.me(), null);
end $$;
-- A keeper lets someone in, or removes them. A name is unique, and members already see it.
create or replace function public.guild_circle_set(circle uuid, name_ text, role_ text) returns void language plpgsql security definer set search_path = '' as $$
declare them uuid; was text;
begin
  if guild_inner.role(circle) is distinct from 'keeper' then raise exception 'Keepers only' using errcode = '42501'; end if;
  select m.user_id, m.role into them, was from public.guild_members m join public.guild_people w on w.user_id = m.user_id where m.circle_id = circle and w.name = name_;
  if them is null or them = auth.uid() or was = 'keeper' or role_ not in ('member', 'keeper', 'removed') then raise exception 'Cannot do that' using errcode = '42501'; end if;
  if role_ = 'removed' then perform guild_inner.circle_out(circle, them, 'removed'); else update public.guild_members set role = role_ where circle_id = circle and user_id = them; end if;
end $$;
create or replace function public.guild_gather(id_ uuid, circle uuid, title_ text, starts timestamptz, place_ text, details_ text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.named();
begin
  if coalesce(guild_inner.role(circle), '') not in ('member', 'keeper') then raise exception 'Members only' using errcode = '42501'; end if;
  if starts < now() or starts > now() + interval '2 years' then raise exception 'Choose a time to come' using errcode = '22023'; end if;
  if exists (select 1 from public.guild_gatherings where id = id_ and user_id = me) then return; end if;
  perform guild_inner.limit('gather', 10, '1 day');
  insert into public.guild_gatherings (id, circle_id, user_id, title, starts_at, place, details) values (id_, circle, me, btrim(title_), starts, btrim(place_), btrim(details_));
  insert into public.guild_going values (id_, me);
end $$;
create or replace function public.guild_go(gathering uuid, on_ boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := guild_inner.named();
begin
  if not on_ then delete from public.guild_going where gathering_id = gathering and user_id = me; return; end if;
  if not exists (select 1 from public.guild_gatherings g where g.id = gathering and not g.called_off and guild_inner.role(g.circle_id) in ('member', 'keeper')) then raise exception 'Members only' using errcode = '42501'; end if;
  insert into public.guild_going values (gathering, me) on conflict do nothing;
end $$;
create or replace function public.guild_call_off(gathering uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.guild_gatherings set called_off = true where id = gathering and (user_id = guild_inner.me() or guild_inner.role(circle_id) = 'keeper');
  if not found then raise exception 'Not yours' using errcode = '42501'; end if;
end $$;

-- ---- who may touch what ----
-- Supabase grants everything on new things to the API roles, so take it all back first, then give out by name.
do $$
declare t text; f record;
begin
  foreach t in array array['guild_people', 'guild_writes', 'guild_circles', 'guild_members', 'guild_experiences', 'guild_experiences_public', 'guild_reactions', 'guild_comments', 'guild_blocks', 'guild_flags', 'guild_gatherings', 'guild_going'] loop
    execute format('alter table public.%I enable row level security', t);      -- no policy means nobody
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
  end loop;
  foreach t in array array['guild_stories', 'guild_talk', 'guild_circle_list', 'guild_circle_people', 'guild_gathering_list', 'guild_reported', 'guild_blocked_people'] loop
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  for f in select p.oid::regprocedure as sig, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'guild_inner' or (n.nspname = 'public' and p.proname in
    ('guild_whoami', 'guild_set_name', 'guild_react', 'guild_say', 'guild_let_in', 'guild_unsay', 'guild_block', 'guild_unblock', 'guild_report', 'guild_settle',
     'guild_circle_start', 'guild_circle_join', 'guild_circle_leave', 'guild_circle_set', 'guild_gather', 'guild_go', 'guild_call_off')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
-- A view checks the functions in it against whoever reads it, and a check constraint against whoever writes.
grant usage on schema guild_inner to anon, authenticated;
grant execute on function guild_inner.role(uuid), guild_inner.hides(uuid) to anon, authenticated;
grant execute on function guild_inner.moderates(), guild_inner.words_ok(jsonb) to authenticated;
grant select on public.guild_stories, public.guild_talk, public.guild_circle_list, public.guild_gathering_list to anon;

grant select, delete on public.guild_experiences to authenticated;
grant insert (id, words, kind, sure, compared, lat, lng, shared, pub, pub_kind, pub_memory, pub_area, signed, talk, circle_id) on public.guild_experiences to authenticated;
grant update (words, kind, sure, compared, lat, lng, shared, pub, pub_kind, pub_memory, pub_area, signed, talk, circle_id) on public.guild_experiences to authenticated;
drop policy if exists guild_experiences_own on public.guild_experiences;
create policy guild_experiences_own on public.guild_experiences for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

commit;
notify pgrst, 'reload schema';
