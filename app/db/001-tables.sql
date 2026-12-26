-- Open Watershed: every table. Nothing here can be reached by anyone but our own server.
create schema if not exists wd;
create extension if not exists postgis;

-- the time, in one place, so tests can turn the clock
create function wd.now() returns timestamptz language sql stable as 'select clock_timestamp()';
-- a random number for every person and thing, so nobody can count or guess them
create function wd.rid() returns bigint language sql volatile as $$ select ('x' || substr(replace(gen_random_uuid()::text, '-', ''), 20, 13))::bit(52)::bigint $$;
-- every refusal: a short code, and the numbers its sentence needs
create function wd.no(code text, info jsonb default '{}') returns void language plpgsql as $$ begin raise exception using errcode = 'WD000', message = code, detail = info::text; end $$;

-- One inbox is one person: whatever comes after a plus, and the dots at Gmail, all lead to the same place.
create function wd.inbox(email text) returns text language sql immutable as $$ select lower(email) $$;

create table wd.config (key text primary key, value jsonb not null);
create table wd.watershed (
  id int primary key, key text unique not null, name text unique not null, color smallint not null check (color between 0 and 7), area int not null,
  lng double precision not null, lat double precision not null, box double precision[] not null);
create table wd.watershed_part (watershed_id int not null references wd.watershed on delete cascade, geom geometry(Geometry, 4326) not null);
create index on wd.watershed_part using gist (geom);
create table wd.country (code text not null, currency text not null, geom geometry(Geometry, 4326) not null);
create index on wd.country using gist (geom);

create table wd.member (
  id bigint primary key default wd.rid(),
  state text not null default 'joining' check (state in ('joining', 'active', 'suspended', 'kicked', 'banned', 'deleted')),
  why text, email text check (email = lower(email)), inbox text generated always as (wd.inbox(email)) stored unique,
  terms text,                                                                -- the version of the terms they agreed to when they joined
  username text check (username ~ '^[A-Za-z0-9_]{3,20}$'), username_key text generated always as (lower(username)) stored unique,
  emoji text, watershed_id int references wd.watershed, bio text not null default '' check (char_length(bio) <= 200), link text not null default '' check (link = '' or link ~ '^https://'),
  leads_as text check (leads_as in ('m', 'f', 'n')),
  founding boolean not null default false, letter_seen boolean not null default false,
  upvotes int not null default 0, away boolean not null default false, last_seen timestamptz not null default wd.now(), joined_at timestamptz,
  news boolean not null default false, quiet text[] not null default '{}', renamed_at timestamptz, bad_flags int not null default 0,
  made_at timestamptz not null default wd.now(),
  check (state <> 'active' or (username is not null and emoji is not null and watershed_id is not null and email is not null)));
create index on wd.member (username_key text_pattern_ops);
create index on wd.member (watershed_id) where state = 'active';
create table wd.old_username (key text primary key);
-- What people gave. It belongs to no account: joining is free, and nothing in the app depends on it.
create table wd.payment (
  id text primary key, attempt text unique not null, amount int not null, currency text not null, terms text not null,
  state text not null default 'started' check (state in ('started', 'paid', 'canceled', 'refunded', 'disputed', 'lost')),
  made_at timestamptz not null default wd.now(), paid_at timestamptz);
create index on wd.payment (made_at) where state = 'started';
create table wd.stripe_event (id text primary key, at timestamptz not null default wd.now());
create table wd.session (
  hash text primary key, id bigint unique not null default wd.rid(), member_id bigint not null references wd.member on delete cascade, joining boolean not null default false,
  device text not null default '', made_at timestamptz not null default wd.now(), seen_at timestamptz not null default wd.now(), ends_at timestamptz not null, strong_until timestamptz);
create index on wd.session (member_id);
create table wd.pin (
  id bigint primary key default wd.rid(), who text not null, member_id bigint references wd.member on delete cascade, use text not null check (use in ('in', 'delete')),
  email text, code_hash text not null, browser text not null, tries int not null default 0, made_at timestamptz not null default wd.now(), ends_at timestamptz not null, state text not null default 'open');
create index on wd.pin (who, made_at);
create table wd.tally (key text not null, slot bigint not null, n int not null, ends_at timestamptz not null, primary key (key, slot));
create index on wd.tally (ends_at);

-- tribes at every level are the same thing
create table wd.tribe (
  id bigint primary key default wd.rid(), level smallint not null check (level between 1 and 6), name text not null check (char_length(name) between 1 and 30), emoji text not null,
  watershed_id int not null references wd.watershed, lat double precision not null, lng double precision not null, founder_id bigint references wd.member,
  open_door boolean not null default false, reached boolean not null default false, asleep boolean not null default false, life_at timestamptz not null default wd.now(),
  made_at timestamptz not null default wd.now(), gone_at timestamptz, name_hidden boolean not null default false, counted_at timestamptz);
create index on wd.tribe (level) where gone_at is null and not asleep;
create index on wd.tribe (lat, lng) where gone_at is null and not asleep;
create table wd.tribe_spot (tribe_id bigint primary key references wd.tribe on delete cascade, lat double precision not null, lng double precision not null);
create table wd.membership (
  tribe_id bigint not null references wd.tribe on delete cascade, member_id bigint not null references wd.member, level smallint not null check (level between 1 and 6), joined_at timestamptz not null default wd.now(),
  primary key (tribe_id, member_id), unique (member_id, level));
create table wd.seat (
  tribe_id bigint not null references wd.tribe on delete cascade, kind text not null check (kind in ('m', 'f')), member_id bigint not null, since timestamptz not null default wd.now(), renewed_at timestamptz not null default wd.now(), neutral boolean not null default false, opened boolean not null default false,
  primary key (tribe_id, kind), unique (tribe_id, member_id),
  constraint leader_is_member foreign key (tribe_id, member_id) references wd.membership deferrable initially deferred);
create table wd.ballot (
  tribe_id bigint not null, voter_id bigint not null, kind text not null check (kind in ('m', 'f')), candidate_id bigint not null, renewed_at timestamptz not null default wd.now(),
  primary key (tribe_id, voter_id, kind),
  foreign key (tribe_id, voter_id) references wd.membership on delete cascade, foreign key (tribe_id, candidate_id) references wd.membership on delete cascade);
create index on wd.ballot (tribe_id, candidate_id);
create table wd.shown (tribe_id bigint not null references wd.tribe on delete cascade, member_id bigint not null, kind text not null, n int not null, primary key (tribe_id, member_id, kind));
create table wd.ahead (tribe_id bigint not null, kind text not null, member_id bigint not null, since timestamptz not null, primary key (tribe_id, kind), foreign key (tribe_id, member_id) references wd.membership on delete cascade);
create index on wd.ahead (since);
-- a place in the tribe above that waits for whoever fills an empty seat below
create table wd.waiting_place (below_id bigint not null references wd.tribe on delete cascade, kind text not null, tribe_id bigint not null references wd.tribe on delete cascade, at timestamptz not null default wd.now(), primary key (below_id, kind));
create table wd.application (
  id bigint primary key default wd.rid(), tribe_id bigint not null references wd.tribe on delete cascade, member_id bigint not null references wd.member, level smallint not null, made_at timestamptz not null default wd.now(), ends_at timestamptz not null,
  state text not null default 'open' check (state in ('open', 'in', 'ended', 'canceled')));
create unique index one_open_application on wd.application (member_id, level) where state = 'open';
create index on wd.application (tribe_id) where state = 'open';
create index on wd.application (ends_at) where state = 'open';
create table wd.yes (application_id bigint not null references wd.application on delete cascade, member_id bigint not null, at timestamptz not null default wd.now(), primary key (application_id, member_id));
create table wd.invite (tribe_id bigint not null references wd.tribe on delete cascade, member_id bigint not null references wd.member, by_id bigint not null references wd.member, at timestamptz not null default wd.now(), primary key (tribe_id, member_id, by_id));
create table wd.invite_link (hash text primary key, id bigint unique not null default wd.rid(), tribe_id bigint not null references wd.tribe on delete cascade, by_id bigint not null references wd.member, made_at timestamptz not null default wd.now(), ends_at timestamptz not null);
create table wd.removed (tribe_id bigint not null references wd.tribe on delete cascade, member_id bigint not null references wd.member, at timestamptz not null default wd.now(), primary key (tribe_id, member_id));
create table wd.concern (tribe_id bigint not null, member_id bigint not null, by_id bigint not null, at timestamptz not null default wd.now(), primary key (tribe_id, member_id, by_id),
  foreign key (tribe_id, member_id) references wd.membership on delete cascade, foreign key (tribe_id, by_id) references wd.membership on delete cascade);
create table wd.question (tribe_id bigint not null, member_id bigint not null, opened_at timestamptz not null default wd.now(), asked_at timestamptz, primary key (tribe_id, member_id), foreign key (tribe_id, member_id) references wd.membership on delete cascade);
create table wd.season (id int primary key, word text not null, starts_at timestamptz unique not null, ends_at timestamptz not null, done_at timestamptz);

-- Words without signs and pictures. The signs are named one by one, so letters of every language stay whole on every kind of database.
create or replace function wd.bare(t text) returns text language sql immutable as $$ select regexp_replace(lower(t), '[\u0001-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00a9\u00ab-\u00b4\u00b6-\u00b9\u00bb-\u00bf\u00d7\u00f7\u2000-\u200a\u2010-\u2bff\u3000-\u3004\u3008-\u3020\u3030\ufe00-\ufe0f\uff01-\uff0f\U0001f000-\U0001faff]', ' ', 'g') $$;
-- What search looks through, and what someone types into it, cut the same way: a web address, a price or left/right are found by each of their words.
-- Chinese and Japanese are written without spaces, so there every letter counts as a word. The two ways to write the Greek s are one, and accents do not matter: cafe finds café.
create or replace function wd.search_words(t text) returns text language sql immutable as $$ select regexp_replace(translate(wd.bare(normalize(regexp_replace(normalize(t, NFD), '[\u0300-\u036f]', '', 'g'), NFC)), 'ς', 'σ'), '([\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff])', ' \1 ', 'g') $$;

-- posts, comments and votes
create table wd.post (
  id bigint primary key default wd.rid(), author_id bigint not null references wd.member, kind text not null default 'text' check (kind in ('text', 'gathering')), body text not null check (char_length(body) <= 10000),
  made_at timestamptz not null default wd.now(), edited_at timestamptz, state text not null default 'up' check (state in ('up', 'hidden', 'removed', 'deleted')), restored boolean not null default false,
  ups int not null default 0, downs int not null default 0, score int generated always as (ups - downs) stored, comments int not null default 0, nonce text,
  words tsvector generated always as (to_tsvector('simple', wd.search_words(body))) stored, unique (author_id, nonce));
create index on wd.post using gin (words) where state = 'up';
create index on wd.post (author_id, made_at desc);
create index post_new on wd.post (made_at desc) where state = 'up';
create table wd.placement (
  post_id bigint not null references wd.post on delete cascade, place text not null check (place in ('g', 'w', 't')), place_id bigint not null default 0, author_id bigint not null references wd.member, made_at timestamptz not null, score int not null default 0, live boolean not null default true,
  primary key (post_id, place, place_id));
create index placement_new on wd.placement (place, place_id, made_at desc, post_id desc) where live;
create index placement_top on wd.placement (place, place_id, score desc, made_at desc, post_id desc) where live;
create index placement_who on wd.placement (author_id, place, made_at desc);
create table wd.post_vote (post_id bigint not null references wd.post on delete cascade, member_id bigint not null references wd.member, v smallint not null check (v in (-1, 1)), at timestamptz not null default wd.now(), primary key (post_id, member_id));
create index on wd.post_vote (member_id);
create index on wd.post_vote (at) where v = 1;
create table wd.comment (
  id bigint primary key default wd.rid(), post_id bigint not null references wd.post on delete cascade, parent_id bigint references wd.comment on delete cascade, author_id bigint not null references wd.member, body text not null check (char_length(body) <= 2000),
  made_at timestamptz not null default wd.now(), state text not null default 'up' check (state in ('up', 'hidden', 'removed', 'deleted')), restored boolean not null default false,
  ups int not null default 0, downs int not null default 0, score int generated always as (ups - downs) stored, replies int not null default 0, nonce text, unique (author_id, nonce));
create index comment_rank on wd.comment (post_id, parent_id, score desc, made_at, id);
create index on wd.comment (parent_id);
create table wd.comment_vote (comment_id bigint not null references wd.comment on delete cascade, member_id bigint not null references wd.member, v smallint not null check (v in (-1, 1)), at timestamptz not null default wd.now(), primary key (comment_id, member_id));
create index on wd.comment_vote (member_id);
-- video comes later. This table waits for it and nothing uses it yet.
create table wd.media (id bigint primary key default wd.rid(), post_id bigint not null references wd.post on delete cascade, kind text not null, key text not null, made_at timestamptz not null default wd.now());
create table wd.follow (follower_id bigint not null references wd.member on delete cascade, followed_id bigint not null references wd.member on delete cascade, at timestamptz not null default wd.now(), primary key (follower_id, followed_id), check (follower_id <> followed_id));
create table wd.block (by_id bigint not null references wd.member on delete cascade, who_id bigint not null references wd.member on delete cascade, at timestamptz not null default wd.now(), primary key (by_id, who_id), check (by_id <> who_id));
create index on wd.block (who_id);
create table wd.seen_at (member_id bigint not null references wd.member on delete cascade, place text not null, at timestamptz not null, primary key (member_id, place));

create table wd.gathering (
  post_id bigint primary key references wd.post on delete cascade, title text not null check (char_length(title) between 1 and 60), goal text not null check (char_length(goal) <= 1000), starts_at timestamptz not null, ends_at timestamptz not null, zone text not null,
  lat double precision not null, lng double precision not null, watershed_id int not null references wd.watershed, place text not null check (place in ('g', 'w', 't')), place_id bigint not null default 0,
  going int not null default 0, canceled_at timestamptz, decided text check (char_length(decided) <= 2000), asked boolean not null default false, check (ends_at > starts_at));
create index on wd.gathering (ends_at) where canceled_at is null;
create table wd.gathering_spot (post_id bigint primary key references wd.gathering on delete cascade, lat double precision not null, lng double precision not null);
create table wd.going (post_id bigint not null references wd.gathering on delete cascade, member_id bigint not null references wd.member, at timestamptz not null default wd.now(), out boolean not null default false, primary key (post_id, member_id));

create table wd.item (
  id bigint primary key default wd.rid(), seller_id bigint not null references wd.member, title text not null check (char_length(title) between 1 and 60), emoji text not null, body text not null default '' check (char_length(body) <= 2000),
  price text not null check (price in ('amount', 'free', 'trade')), amount numeric(12, 2) check (amount > 0), currency text check (currency ~ '^[A-Z]{3}$'), lat double precision not null, lng double precision not null, watershed_id int not null references wd.watershed,
  made_at timestamptz not null default wd.now(), kept_at timestamptz not null default wd.now(), edited_at timestamptz, state text not null default 'up' check (state in ('up', 'hidden', 'sold', 'removed', 'deleted')), uses_spot boolean not null default true, restored boolean not null default false,
  nonce text, words tsvector generated always as (to_tsvector('simple', wd.search_words(title || ' ' || body))) stored, unique (seller_id, nonce), check ((price = 'amount') = (amount is not null and currency is not null)));
create index on wd.item (lat, lng) where state = 'up';
create index on wd.item (made_at desc) where state = 'up';
create index on wd.item (seller_id);
create index on wd.item using gin (words) where state = 'up';

create table wd.chat (id bigint primary key default wd.rid(), kind text not null check (kind in ('two', 'group', 'item')), key text unique, name text check (char_length(name) between 1 and 30), emoji text, name_hidden boolean not null default false, owner_id bigint references wd.member, item_id bigint references wd.item, made_at timestamptz not null default wd.now(), last_at timestamptz not null default wd.now());
create table wd.chat_person (
  chat_id bigint not null references wd.chat on delete cascade, member_id bigint not null references wd.member, state text not null default 'in' check (state in ('in', 'asked', 'out')), settled boolean not null default true, asked_by bigint, since timestamptz not null default wd.now(),
  seen_at timestamptz not null default wd.now(), cleared_at timestamptz, gone boolean not null default false, muted boolean not null default false, primary key (chat_id, member_id));
create index on wd.chat_person (member_id);
create table wd.message (id bigint primary key default wd.rid(), chat_id bigint not null references wd.chat on delete cascade, author_id bigint not null references wd.member, body text not null check (char_length(body) between 1 and 2000), made_at timestamptz not null default wd.now(), deleted_at timestamptz, hidden boolean not null default false, nonce text, unique (author_id, nonce));
create index on wd.message (chat_id, made_at desc);
create table wd.asked (from_id bigint not null references wd.member, to_id bigint not null references wd.member, at timestamptz not null default wd.now(), waiting boolean not null default true, primary key (from_id, to_id));
create table wd.first_words (from_id bigint not null references wd.member, to_id bigint not null references wd.member, at timestamptz not null default wd.now(), primary key (from_id, to_id));

-- safety
create table wd.flag (id bigint primary key default wd.rid(), kind text not null check (kind in ('post', 'comment', 'person', 'item', 'tribe', 'message', 'group')), target_id bigint not null, by_id bigint not null references wd.member, reason text not null check (reason in ('spam', 'harassment', 'fake', 'illegal', 'under18', 'other')),
  queue text not null check (queue in ('owner', 'tribe')), tribe_id bigint, at timestamptz not null default wd.now(), state text not null default 'open' check (state in ('open', 'right', 'wrong', 'lapsed')),
  author_id bigint, copy jsonb not null default '{}');     -- who had written it, and the words as they were when it was flagged
-- one open flag for each person, and room for a worse one: a post called spam first can still be called illegal
create unique index one_flag_each on wd.flag (kind, target_id, by_id, (case when reason in ('illegal', 'under18') then reason else 'other' end), (coalesce(author_id, 0))) where state = 'open';
create index on wd.flag (by_id, reason) where state = 'open';
create table wd.review (id bigint primary key default wd.rid(), kind text not null, target_id bigint not null, author_id bigint references wd.member, queue text not null check (queue in ('owner', 'tribe')), tribe_id bigint, watershed_id int, reason text not null, hides boolean not null default false, opened_at timestamptz not null default wd.now(),
  state text not null default 'open' check (state in ('open', 'restored', 'removed', 'lapsed')), copy jsonb not null default '{}', done_at timestamptz, locked boolean not null default false);
-- a name can be changed by somebody else, so each one is about what one person wrote
create unique index one_open_review on wd.review (kind, target_id, queue, (coalesce(author_id, 0))) where state = 'open';
create table wd.report (id bigint primary key default wd.rid(), kind text not null, body text not null check (char_length(body) <= 4000), place text not null default '', email text not null default '', made_at timestamptz not null default wd.now(), due_at timestamptz, told_at timestamptz, done_at timestamptz, note text);
create table wd.admin (member_id bigint primary key references wd.member, kind text not null check (kind in ('owner', 'reviewer')), watershed_id int references wd.watershed, secret text, last_step bigint not null default 0, made_at timestamptz not null default wd.now());
create table wd.backup_code (member_id bigint not null references wd.admin on delete cascade, hash text not null, used_at timestamptz, primary key (member_id, hash));
create table wd.admin_log (id bigserial primary key, by_id bigint, what text not null, data jsonb not null default '{}', at timestamptz not null default wd.now());
create function wd.never() returns trigger language plpgsql as $$ begin raise exception 'the log of admin actions is never changed'; end $$;
create trigger never before update or delete or truncate on wd.admin_log for each statement execute function wd.never();

-- telling people, and work for later
create table wd.notice (id bigint primary key default wd.rid(), member_id bigint not null references wd.member on delete cascade, kind text not null, data jsonb not null default '{}', at timestamptz not null default wd.now(), seen boolean not null default false, buzz boolean not null default false, sent boolean not null default false);
create index on wd.notice (member_id, at desc);
create index on wd.notice (at) where buzz and not sent;
create table wd.phone (id bigint primary key default wd.rid(), member_id bigint not null references wd.member on delete cascade, session_hash text references wd.session on delete cascade, address text unique not null, key text not null, auth text not null, made_at timestamptz not null default wd.now());
create table wd.job (id bigint primary key default wd.rid(), kind text not null, data jsonb not null, once text unique, tries int not null default 0, next_at timestamptz not null default wd.now(), done_at timestamptz, made_at timestamptz not null default wd.now());
create index on wd.job (next_at) where done_at is null;

-- refuse everything by default: security on every table, no rights for anyone but our server
do $$ declare t record; begin
  if not exists (select from pg_roles where rolname = 'wd_server') then create role wd_server nologin; end if;
  for t in select tablename from pg_tables where schemaname = 'wd' loop
    execute format('alter table wd.%I enable row level security', t.tablename);
    execute format('create policy only_our_server on wd.%I to wd_server using (true) with check (true)', t.tablename);
  end loop;
end $$;
revoke all on schema wd from public;
grant usage on schema wd to wd_server;
grant select, insert, update, delete on all tables in schema wd to wd_server;
revoke update, delete on wd.admin_log from wd_server;
grant usage, select on all sequences in schema wd to wd_server;
revoke execute on all functions in schema wd from public;

insert into wd.config values ('joining', 'false'), ('founder_welcome', 'true'), ('min_cents', '300'), ('max_cents', '100000'), ('posts_a_day', '3'), ('posting', 'true'), ('market', 'true'), ('video', 'false'), ('least', '12'), ('letter', 'null');
