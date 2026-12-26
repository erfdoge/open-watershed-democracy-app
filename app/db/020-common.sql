-- The one front door. Every request comes through here: who is asking, may they, and is it too often?
create or replace function wd.conf(k text) returns text language sql stable as $$ select value #>> '{}' from wd.config where key = k $$;
-- counts one more, and says how many that makes in this minute, hour or day
create or replace function wd.count_up(k text, seconds int) returns int language sql as $$ insert into wd.tally select k || ':' || seconds, s, 1, to_timestamp((s + 1) * seconds) from (select floor(extract(epoch from wd.now()) / seconds)::bigint as s) x on conflict (key, slot) do update set n = wd.tally.n + 1 returning n $$;
create or replace function wd.often(k text, seconds int, most int) returns void language plpgsql as $$ begin if wd.count_up(k, seconds) > most then perform wd.no('slow_down', jsonb_build_object('seconds', seconds)); end if; end $$;
create or replace function wd.limits(k text, a_minute int, an_hour int, a_day int) returns void language plpgsql as $$ begin if a_minute is not null then perform wd.often(k, 60, a_minute); end if; if an_hour is not null then perform wd.often(k, 3600, an_hour); end if; if a_day is not null then perform wd.often(k, 86400, a_day); end if; end $$;
create or replace function wd.slow(what text, who text) returns void language plpgsql as $$ declare l int[] := wd.how_often(what); begin if l is null then raise exception 'there is no limit for %', what; end if; perform wd.limits(what || ':' || who, l[1], l[2], l[3]); end $$;

-- the only place that decides whether a session is good. who = 'in' means a member in good standing right now.
create or replace function wd.enter(p_session text, p_who text) returns bigint language plpgsql as $$ declare s record; begin
  if p_who = 'any' then return null; end if;
  select x.member_id, x.joining, x.ends_at, x.seen_at, x.strong_until, m.state, m.why into s from wd.session x join wd.member m on m.id = x.member_id where x.hash = p_session;
  if not found then perform wd.no('signed_out'); end if;
  -- suspending, kicking out and banning end every session at once. The phone still hears why, and nothing else.
  if s.state in ('suspended', 'banned', 'kicked') then perform wd.no('stopped', jsonb_build_object('state', s.state, 'why', s.why)); end if;
  if s.ends_at <= wd.now() then perform wd.no('signed_out'); end if;
  if s.state = 'deleted' then perform wd.no('signed_out'); end if;
  if s.seen_at < wd.now() - interval '1 hour' then update wd.session set seen_at = wd.now() where hash = p_session; end if;
  if s.state = 'joining' or s.joining then if p_who <> 'join' then perform wd.no('joining'); end if; return s.member_id; end if;
  perform wd.seen(s.member_id);
  if p_who = 'admin' then
    if not exists (select from wd.admin where member_id = s.member_id) then perform wd.no('not_yours'); end if;
    if coalesce(s.strong_until, '-infinity') <= wd.now() then perform wd.no('admin_code'); end if;
  end if;
  return s.member_id; end $$;

create or replace function wd.call(p_name text, p_session text, p_net text, p jsonb) returns jsonb language plpgsql as $$ declare d wd.door; me bigint; k text; r jsonb; begin
  select * into d from wd.door where name = p_name; if not found then perform wd.no('no_such_thing'); end if;
  me := wd.enter(p_session, d.who); k := p_name || ':' || coalesce(me::text, 'net:' || p_net); perform set_config('wd.session', coalesce(p_session, ''), true);
  perform wd.limits(k, d.a_minute, d.an_hour, d.a_day);
  execute format('select wd.%I($1, $2)', 'api_' || p_name) into r using me, p; return coalesce(r, '{}'::jsonb); end $$;

create or replace function wd.apart(a bigint, b bigint) returns boolean language sql stable as $$ select exists (select from wd.block where (by_id = a and who_id = b) or (by_id = b and who_id = a)) $$;
create or replace function wd.near_kin(a bigint, b bigint) returns boolean language sql stable as $$ select exists (select from wd.present x join wd.present y on y.tribe_id = x.tribe_id where x.member_id = a and y.member_id = b) $$;

-- text people write: no hidden characters, no empty posts, never cut off
create or replace function wd.words(t text, most int, may_be_empty boolean default false, one_line boolean default false) returns text language plpgsql immutable as $$ begin
  t := regexp_replace(coalesce(t, ''), '[\x01-\x08\x0b-\x1f\x7f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]', '', 'g');
  if one_line then t := regexp_replace(t, '\s+', ' ', 'g'); else t := regexp_replace(t, '\n{4,}', E'\n\n\n', 'g'); end if; t := btrim(t, E' \n\t');
  if t = '' and not may_be_empty then perform wd.no('empty'); end if; if char_length(t) > most then perform wd.no('too_long', jsonb_build_object('most', most)); end if; return t; end $$;
create or replace function wd.name_ok(p text) returns void language plpgsql as $$ declare k text := lower(p); begin
  if p is null or p !~ '^[A-Za-z0-9_]{3,20}$' then perform wd.no('name_shape'); end if;
  if wd.name_trick(k) then perform wd.no('name_blocked'); end if;
  if exists (select from wd.member where username_key = k) or exists (select from wd.old_username where key = k) then perform wd.no('name_taken'); end if; end $$;

create or replace function wd.is_owner(me bigint) returns boolean language sql stable as $$ select exists (select from wd.admin where member_id = me and kind = 'owner') $$;
create or replace function wd.who(p bigint) returns jsonb language sql stable as $$ select case when state in ('active', 'suspended') then jsonb_build_object('id', id::text, 'name', username, 'emoji', emoji) else jsonb_build_object('gone', true) end from wd.member where id = p $$;
create or replace function wd.shed(p int) returns jsonb language sql stable as $$ select jsonb_build_object('id', id, 'name', name, 'color', color, 'box', box, 'at', jsonb_build_array(lng, lat)) from wd.watershed where id = p $$;
create or replace function wd.shed_name(p int) returns text language sql stable as $$ select name from wd.watershed where id = p $$;
create or replace function wd.tribe_name(p bigint) returns jsonb language sql stable as $$ select jsonb_build_object('id', id::text, 'name', case when name_hidden then null else name end, 'emoji', case when name_hidden then null else emoji end, 'level', level) from wd.tribe where id = p $$;
create or replace function wd.season_now() returns wd.season language sql stable as $$ select * from wd.season where starts_at <= wd.now() and ends_at > wd.now() limit 1 $$;
create or replace function wd.season_start() returns timestamptz language sql stable as $$ select coalesce(max(starts_at), '-infinity') from wd.season where starts_at <= wd.now() $$;
create or replace function wd.log(me bigint, what text, info jsonb default '{}') returns void language sql as $$ insert into wd.admin_log (by_id, what, data, at) values (me, what, info, wd.now()) $$;
create or replace function wd.later(kind text, data jsonb, once text default null) returns void language sql as $$ insert into wd.job (kind, data, once, next_at) values (kind, data, once, wd.now()) on conflict (once) do nothing $$;
create or replace function wd.warn_owner(kind text, body text) returns void language plpgsql as $$ begin insert into wd.alert (kind, body, at) values (kind, body, wd.now()); perform wd.later('mail_owner', jsonb_build_object('subject', kind, 'body', body)); end $$;

-- THE check for posts. Everything that shows a post asks here: feeds, search, profiles, notices, maps, the download.
-- 'yes', 'folded' (written by someone I blocked or who blocked me, in a tribe we share), or null.
create or replace function wd.may_see(me bigint, p bigint) returns text language sql stable as $$
  select case when x.state <> 'up' or a.state in ('kicked', 'banned') then null
    when exists (select from wd.placement l where l.post_id = x.id and l.place = 't' and exists (select from wd.membership m where m.tribe_id = l.place_id and m.member_id = me)) then case when wd.apart(me, x.author_id) then 'folded' else 'yes' end
    when wd.apart(me, x.author_id) then null
    when exists (select from wd.placement l where l.post_id = x.id and (l.place = 'g' or (l.place = 'w' and l.place_id = (select watershed_id from wd.member where id = me)))) then 'yes' end
  from wd.post x join wd.member a on a.id = x.author_id where x.id = p and exists (select from wd.member where id = me and state = 'active') $$;
create or replace function wd.must_see(me bigint, p bigint) returns void language plpgsql as $$ begin if p is null or wd.may_see(me, p) is null then perform wd.no('gone'); end if; end $$;
create or replace function wd.my_level(me bigint, l int) returns bigint language sql stable as $$ select tribe_id from wd.membership where member_id = me and level = l $$;
-- whole squares of the map, never smaller than 20 kilometers
create or replace function wd.square(p jsonb) returns double precision[] language plpgsql immutable as $$ declare z int := (p->>'z')::int; x int := (p->>'x')::int; y int := (p->>'y')::int; n float8; a float8; b float8; begin
  if z is null or x is null or y is null or z not between 0 and 9 or x < 0 or y < 0 or x >= 2 ^ z or y >= 2 ^ z then perform wd.no('bad_square'); end if; n := 2 ^ z;
  a := degrees(atan(sinh(pi() * (1 - 2 * y / n)))); b := degrees(atan(sinh(pi() * (1 - 2 * (y + 1) / n))));
  if 40075 / n * cos(radians(greatest(abs(a), abs(b)))) < 20 and z > 6 then perform wd.no('bad_square'); end if;
  return array[x / n * 360 - 180, b, (x + 1) / n * 360 - 180, a]; end $$;
