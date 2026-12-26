-- The rules engine: tribes, seats, votes, levels and seasons.
-- One piece of code for every level. After any change it rebuilds the tribes it touches, from level 1 upward, in one
-- transaction. One lock lets one change through at a time, so two changes can never clash. That is the simplest way
-- that cannot break, and a change takes a few thousandths of a second.

create or replace function wd.least() returns int language sql stable as $$ select value::text::int from wd.config where key = 'least' $$;
create or replace function wd.level_emoji(l int) returns text language sql immutable as $$ select (array[null, '🦫', '🐟', '🦩', '🐋', '🌍'])[l] $$;
-- active members of tribes: good standing and not away
create or replace view wd.present as select m.tribe_id, m.member_id, m.level, m.joined_at, p.leads_as from wd.membership m join wd.member p on p.id = m.member_id where p.state = 'active' and not p.away;
create or replace function wd.present_in(t bigint) returns int language sql stable as $$ select count(*)::int from wd.present where tribe_id = t $$;
-- votes that count: from an active member, for an active member who still wants that seat
create or replace view wd.counted as
  select b.tribe_id, b.kind, b.candidate_id as member_id, count(*)::int as n from wd.ballot b
  join wd.present v on v.tribe_id = b.tribe_id and v.member_id = b.voter_id join wd.present c on c.tribe_id = b.tribe_id and c.member_id = b.candidate_id and c.leads_as = b.kind group by 1, 2, 3;
create or replace function wd.votes_for(t bigint, who bigint) returns int language sql stable as $$ select coalesce(sum(n), 0)::int from wd.counted where tribe_id = t and member_id = who $$;

create or replace function wd.tell(who bigint, what text, info jsonb default '{}', buzz boolean default true) returns void language sql as $$
  insert into wd.notice (member_id, kind, data, at, buzz) select who, what, info, wd.now(), buzz from wd.member where id = who and state in ('active', 'suspended') $$;
-- who a notice is about. The number is kept with it, so a new username shows, and nobody's name stays in other people's notices after they are gone.
create or replace function wd.told_by(p bigint) returns jsonb language sql stable as $$ select jsonb_build_object('who', username, 'who_id', id::text) from wd.member where id = p $$;
create or replace function wd.tribe_words(t bigint) returns jsonb language sql stable as $$ select jsonb_build_object('tribe', id::text, 'name', case when name_hidden then null else name end, 'emoji', case when name_hidden then null else emoji end, 'level', level) from wd.tribe where id = t $$;

create or replace function wd.lock_tribes() returns void language sql as $$ select pg_advisory_xact_lock(774001) $$;

-- the most is 150, checked by the database itself at the very moment someone comes in
create or replace function wd.room_check() returns trigger language plpgsql as $$ declare l int; begin
  select level into l from wd.tribe where id = new.tribe_id and gone_at is null for update; if l is null then perform wd.no('tribe_gone'); end if;
  new.level := l;
  if (select state = 'active' and not away from wd.member where id = new.member_id) and wd.present_in(new.tribe_id) >= 150 then perform wd.no('full'); end if;
  return new; end $$;
drop trigger if exists room_check on wd.membership;
create trigger room_check before insert on wd.membership for each row execute function wd.room_check();

create or replace function wd.close_tribe(t bigint) returns void language plpgsql as $$ declare who bigint; begin
  update wd.tribe set gone_at = wd.now() where id = t;
  delete from wd.seat where tribe_id = t; delete from wd.waiting_place where below_id = t or tribe_id = t; delete from wd.invite where tribe_id = t; delete from wd.invite_link where tribe_id = t; delete from wd.tribe_spot where tribe_id = t;
  for who in update wd.application set state = 'ended', ends_at = wd.now() where tribe_id = t and state = 'open' returning member_id loop perform wd.tell(who, 'not_let_in', wd.tribe_words(t)); end loop;
end $$;

-- one tribe, made right again. Answers with the tribes above that it touched.
create or replace function wd.rebuild_one(p bigint, p_renew timestamptz, p_before timestamptz) returns bigint[] language plpgsql as $$
declare
  tr wd.tribe; here int; low int := wd.least(); k text; oldm bigint; oldf bigint; was bigint[]; newm bigint; newf bigint; now_in bigint[]; touched bigint[] := '{}';
  a bigint; b bigint; u bigint; best record; clock record; holder bigint; lost record; pick record; sleeps boolean := false; others bigint[];
begin
  select * into tr from wd.tribe where id = p for update; if not found or tr.gone_at is not null then return '{}'; end if;
  select max(member_id) filter (where kind = 'm'), max(member_id) filter (where kind = 'f') into oldm, oldf from wd.seat where tribe_id = p; was := array_remove(array[oldm, oldf], null);
  here := wd.present_in(p);
  if here >= low and not tr.reached then
    update wd.tribe set reached = true where id = p; tr.reached := true;
    perform wd.tell(member_id, 'voting_open', wd.tribe_words(p)) from wd.present where tribe_id = p;
  end if;
  -- votes that were not renewed, and votes for a seat someone no longer wants
  if p_renew is not null then delete from wd.ballot where tribe_id = p and renewed_at < p_renew; end if;
  delete from wd.ballot x using wd.member c where x.tribe_id = p and c.id = x.candidate_id and c.leads_as is distinct from x.kind;
  -- someone shown only as "Leader" has now chosen a seat
  update wd.seat s set neutral = false, kind = c.leads_as from wd.member c where s.tribe_id = p and s.neutral and c.id = s.member_id and c.leads_as in ('m', 'f') and (s.kind = c.leads_as or not exists (select from wd.seat o where o.tribe_id = p and o.kind = c.leads_as));
  -- seats that are lost: the person left, is away or suspended, gave the seat up, or did not say "I'm still in"
  for lost in delete from wd.seat s using wd.member c where s.tribe_id = p and c.id = s.member_id and (not exists (select from wd.present x where x.tribe_id = p and x.member_id = s.member_id)
      or (p_renew is not null and s.renewed_at < p_renew) or (not s.neutral and c.leads_as is distinct from s.kind) or (s.neutral and c.leads_as in ('m', 'f'))) returning s.kind, s.member_id loop
    if p_renew is not null and tr.reached and here >= low then                 -- the next in line takes it right away
      select x.member_id, x.n into best from wd.counted x join wd.present q on q.tribe_id = p and q.member_id = x.member_id where x.tribe_id = p and x.kind = lost.kind and x.member_id <> lost.member_id and not exists (select from wd.seat o where o.tribe_id = p and o.member_id = x.member_id) order by x.n desc, q.joined_at, x.member_id limit 1;
      if best.member_id is not null then insert into wd.seat (tribe_id, kind, member_id, since, renewed_at) values (p, lost.kind, best.member_id, wd.now(), wd.now()); end if;
    end if;
  end loop;
  -- the 72 hour clocks
  if tr.reached then
    foreach k in array array['m', 'f'] loop
      select member_id into holder from wd.seat where tribe_id = p and kind = k;
      select x.member_id, x.n, coalesce((select y.n from wd.counted y where y.tribe_id = p and y.kind = k and y.member_id <> x.member_id order by y.n desc limit 1), 0) as second into best from wd.counted x where x.tribe_id = p and x.kind = k order by x.n desc, x.member_id limit 1;
      select * into clock from wd.ahead where tribe_id = p and kind = k;
      if best.member_id is null or best.n <= best.second or best.member_id is not distinct from holder then delete from wd.ahead where tribe_id = p and kind = k;
      elsif clock.member_id = best.member_id then
        if clock.since <= wd.now() - interval '72 hours' then
          delete from wd.ahead where tribe_id = p and kind = k; delete from wd.seat where tribe_id = p and (kind = k or member_id = best.member_id);
          insert into wd.seat (tribe_id, kind, member_id, since, renewed_at) values (p, k, best.member_id, wd.now(), wd.now());
        end if;
      else
        delete from wd.ahead where tribe_id = p and kind = k;
        if here >= low then                                                    -- while voting is paused no new clock starts, but one that runs keeps running
          insert into wd.ahead values (p, k, best.member_id, wd.now());
          if holder is not null then perform wd.tell(holder, 'clock_started', wd.tribe_words(p)); end if;
        end if;
      end if;
    end loop;
  end if;
  -- a tribe with an active member always has a leader
  if here > 0 and not exists (select from wd.seat where tribe_id = p) then
    select x.member_id, x.leads_as into pick from wd.present x left join (select member_id, sum(c.n) as n from wd.counted c where c.tribe_id = p group by 1) v on v.member_id = x.member_id
      where x.tribe_id = p order by coalesce(x.leads_as, 'n') = 'n', case when tr.reached and here >= low then coalesce(v.n, 0) else 0 end desc, x.member_id is not distinct from tr.founder_id desc, x.joined_at, x.member_id limit 1;
    insert into wd.seat (tribe_id, kind, member_id, since, renewed_at, neutral) values (p, case when pick.leads_as in ('m', 'f') then pick.leads_as else 'f' end, pick.member_id, wd.now(), wd.now(), coalesce(pick.leads_as, 'n') = 'n');
    delete from wd.ahead h where h.tribe_id = p and h.member_id = pick.member_id;
  end if;
  select max(member_id) filter (where kind = 'm'), max(member_id) filter (where kind = 'f') into newm, newf from wd.seat where tribe_id = p; now_in := array_remove(array[newm, newf], null);
  if p_renew is not null and tr.life_at < p_before and tr.made_at < p_before and not tr.asleep then sleeps := true; update wd.tribe set asleep = true where id = p; perform wd.tell(member_id, 'tribe_asleep', wd.tribe_words(p)) from wd.membership where tribe_id = p; end if;
  sleeps := sleeps or tr.asleep;
  -- the place above belongs to the seat
  if tr.level < 6 then
    foreach k in array array['m', 'f'] loop
      a := case k when 'm' then oldm else oldf end; b := case k when 'm' then newm else newf end;
      if a is not null and not a = any(now_in) then
        update wd.application set state = 'canceled' where member_id = a and level = tr.level + 1 and state = 'open';
        select tribe_id into u from wd.membership where member_id = a and level = tr.level + 1;
        if u is not null then
          delete from wd.membership where tribe_id = u and member_id = a; touched := touched || u;
          if b is null then insert into wd.waiting_place values (p, k, u, wd.now()) on conflict (below_id, kind) do update set tribe_id = excluded.tribe_id, at = excluded.at;
          elsif not b = any(was) and not exists (select from wd.membership where member_id = b and level = tr.level + 1) and wd.present_in(u) < 150 and not exists (select from wd.removed where tribe_id = u and member_id = b) then
            insert into wd.membership (tribe_id, member_id, level, joined_at) values (u, b, tr.level + 1, wd.now()); perform wd.tell(b, 'place_above', wd.tribe_words(u));
          end if;
        end if;
      end if;
    end loop;
    foreach k in array array['m', 'f'] loop
      b := case k when 'm' then newm else newf end;
      if b is not null and not b = any(was) then
        delete from wd.waiting_place where below_id = p and kind = k returning tribe_id into u;
        if u is not null and exists (select from wd.tribe where id = u and gone_at is null) and not exists (select from wd.membership where member_id = b and level = tr.level + 1) and wd.present_in(u) < 150 and not exists (select from wd.removed where tribe_id = u and member_id = b) then
          insert into wd.membership (tribe_id, member_id, level, joined_at) values (u, b, tr.level + 1, wd.now()); perform wd.tell(b, 'place_above', wd.tribe_words(u)); touched := touched || u;
        end if;
      end if;
    end loop;
    if p_renew is not null then
      if here < low or sleeps then
        for u in delete from wd.membership where member_id = any(now_in) and level = tr.level + 1 returning tribe_id loop touched := touched || u; end loop;
        update wd.application set state = 'canceled' where member_id = any(now_in) and level = tr.level + 1 and state = 'open';
        delete from wd.waiting_place where below_id = p;
      else delete from wd.waiting_place w where w.below_id = p and not exists (select from wd.seat s where s.tribe_id = p and s.kind = w.kind); end if;
    end if;
    -- a level opens for the leaders of a tribe of 12 or more
    if here >= low and not sleeps then for b in update wd.seat set opened = true where tribe_id = p and not opened returning member_id loop perform wd.tell(b, 'level_open', jsonb_build_object('level', tr.level + 1)); end loop; end if;
  end if;
  foreach a in array was loop if not a = any(now_in) then perform wd.tell(a, 'seat_lost', wd.tribe_words(p)); end if; end loop;
  foreach b in array now_in loop if not b = any(was) and (here > 1) then perform wd.tell(b, 'seat_won', wd.tribe_words(p)); end if; end loop;
  if not exists (select from wd.membership where tribe_id = p) then perform wd.close_tribe(p); end if;
  return touched;
end $$;

create or replace function wd.rebuild(p_tribes bigint[], p_renew timestamptz default null, p_before timestamptz default null) returns void language plpgsql as $$
declare l int; t bigint; todo bigint[] := coalesce(p_tribes, '{}'); begin
  for l in 1..6 loop
    for t in select id from wd.tribe where level = l and gone_at is null and (p_renew is not null or id = any(todo)) order by id loop todo := todo || wd.rebuild_one(t, p_renew, p_before); end loop;
  end loop;
end $$;

-- the end of a renewal, every step in order
create or replace function wd.renew_if_due() returns boolean language plpgsql as $$ declare s wd.season; before timestamptz; any_done boolean := false; begin
  loop
    select * into s from wd.season where done_at is null and ends_at <= wd.now() order by starts_at limit 1; exit when not found;
    select ends_at into before from wd.season where starts_at < s.starts_at order by starts_at desc limit 1; before := coalesce(before, s.ends_at - interval '91 days');
    update wd.member set away = true where state = 'active' and not away and last_seen < before;
    perform wd.rebuild('{}', s.starts_at, before);
    update wd.item set state = 'removed', uses_spot = false where state = 'up' and kept_at < s.starts_at;
    update wd.season set done_at = wd.now() where id = s.id; any_done := true;
  end loop; return any_done; end $$;

-- every change starts here: one at a time, with what is already due done first, so nobody loses a seat they had won
create or replace function wd.begin_change(p_tribes bigint[] default '{}') returns void language plpgsql as $$ declare due bigint[]; begin
  perform wd.lock_tribes(); perform wd.renew_if_due();
  select array_agg(tribe_id) into due from wd.ahead where tribe_id = any(p_tribes) and since <= wd.now() - interval '72 hours';
  if due is not null then perform wd.rebuild(due); end if; end $$;
create or replace function wd.my_tribes(me bigint) returns bigint[] language sql stable as $$ select coalesce(array_agg(tribe_id), '{}') from wd.membership where member_id = me $$;

-- any sign of life keeps a tribe awake, or wakes it
create or replace function wd.life(t bigint) returns void language plpgsql as $$ declare s record; begin
  select asleep, life_at into s from wd.tribe where id = t;
  if s.asleep then perform wd.lock_tribes(); update wd.tribe set asleep = false, life_at = wd.now() where id = t; perform wd.rebuild(array[t]);
  elsif s.life_at < wd.now() - interval '1 hour' then update wd.tribe set life_at = wd.now() where id = t; end if; end $$;

-- a level is open to whoever holds a seat right below it, in a tribe of 12 or more
create or replace function wd.level_open(me bigint, l int) returns boolean language sql stable as $$
  select l = 1 or exists (select from wd.seat s join wd.tribe t on t.id = s.tribe_id where s.member_id = me and t.level = l - 1 and t.gone_at is null and not t.asleep and wd.present_in(t.id) >= wd.least()) $$;

create or replace function wd.good(me bigint) returns void language plpgsql as $$ begin if not exists (select from wd.member where id = me and state = 'active') then perform wd.no('not_member'); end if; end $$;
create or replace function wd.in_tribe(me bigint, t bigint) returns void language plpgsql as $$ begin if not exists (select from wd.present where tribe_id = t and member_id = me) then perform wd.no('not_yours'); end if; end $$;
create or replace function wd.leads(me bigint, t bigint) returns boolean language sql stable as $$ select exists (select from wd.seat s join wd.present p on p.tribe_id = s.tribe_id and p.member_id = s.member_id where s.tribe_id = t and s.member_id = me) $$;

create or replace function wd.rough(lat double precision, lng double precision) returns double precision[] language sql immutable as $$
  select array[round((round(lat * 111.32) / 111.32)::numeric, 5)::float8, round((round(lng * 111.32 * greatest(0.02, cos(radians(round(lat * 111.32) / 111.32)))) / (111.32 * greatest(0.02, cos(radians(round(lat * 111.32) / 111.32)))))::numeric, 5)::float8] $$;
create or replace function wd.watershed_at(lat double precision, lng double precision) returns int language sql stable as $$
  select coalesce((select watershed_id from wd.watershed_part where geom && st_setsrid(st_makepoint(lng, lat), 4326) and st_intersects(geom, st_setsrid(st_makepoint(lng, lat), 4326)) limit 1),
    (select watershed_id from (select watershed_id, geom from wd.watershed_part order by geom <-> st_setsrid(st_makepoint(lng, lat), 4326) limit 12) q
     where st_dwithin(geom::geography, st_setsrid(st_makepoint(lng, lat), 4326)::geography, 25000) order by st_distance(geom::geography, st_setsrid(st_makepoint(lng, lat), 4326)::geography) limit 1)) $$;
create or replace function wd.spot_check(lat double precision, lng double precision) returns void language plpgsql as $$ begin if lat is null or lng is null or not (lat between -85 and 85 and lng between -180 and 180) then perform wd.no('bad_spot'); end if; end $$;

-- coming into a tribe. The person moves from the one they were in at that level.
create or replace function wd.admit(who bigint, t bigint) returns void language plpgsql as $$ declare l int; old bigint; begin
  select level into l from wd.tribe where id = t and gone_at is null; if l is null then perform wd.no('tribe_gone'); end if;
  if not wd.level_open(who, l) then perform wd.no('level_closed', jsonb_build_object('level', l)); end if;
  if wd.present_in(t) >= 150 then perform wd.no('full'); end if;
  delete from wd.membership where member_id = who and level = l returning tribe_id into old;
  insert into wd.membership (tribe_id, member_id, level, joined_at) values (t, who, l, wd.now());
  update wd.application set state = 'in', ends_at = wd.now() where member_id = who and tribe_id = t and state = 'open'; update wd.application set state = 'canceled', ends_at = wd.now() where member_id = who and level = l and state = 'open';
  delete from wd.removed where tribe_id = t and member_id = who; delete from wd.invite where tribe_id = t and member_id = who;
  update wd.tribe set life_at = wd.now(), asleep = false where id = t;
  perform wd.rebuild(array_remove(array[old, t], null)); end $$;

create or replace function wd.try_admit(app bigint) returns boolean language plpgsql as $$ declare x wd.application; ok boolean; begin
  select * into x from wd.application where id = app and state = 'open'; if not found then return false; end if;
  if exists (select from wd.removed where tribe_id = x.tribe_id and member_id = x.member_id) then ok := exists (select from wd.yes y where y.application_id = app and wd.leads(y.member_id, x.tribe_id));
  else ok := (select count(*) from wd.yes y join wd.present p on p.tribe_id = x.tribe_id and p.member_id = y.member_id where y.application_id = app) >= case when wd.present_in(x.tribe_id) >= wd.least() then 3 else 1 end; end if;
  if ok then perform wd.admit(x.member_id, x.tribe_id); perform wd.tell(x.member_id, 'let_in', wd.tribe_words(x.tribe_id)); end if; return ok; end $$;

create or replace function wd.tribe_start(me bigint, l int, p_name text, p_emoji text, p_lat double precision, p_lng double precision, p_seat text) returns bigint language plpgsql as $$ declare t bigint; w int; old bigint; r double precision[]; begin
  perform wd.good(me); perform wd.begin_change(wd.my_tribes(me)); perform wd.spot_check(p_lat, p_lng);
  if l not between 1 and 6 or not wd.level_open(me, l) then perform wd.no('level_closed', jsonb_build_object('level', l)); end if;
  p_name := btrim(regexp_replace(p_name, '\s+', ' ', 'g')); if p_name = '' or char_length(p_name) > 30 then perform wd.no('bad_name'); end if;
  if l = 1 and p_emoji = any(array['🦫', '🐟', '🦩', '🐋', '🌍']) then perform wd.no('emoji_taken'); end if;
  w := wd.watershed_at(p_lat, p_lng); if w is null then perform wd.no('in_the_sea'); end if;
  -- the seat is one choice for the whole person, so starting a tribe higher up never costs the seat below
  if p_seat in ('m', 'f') and (l = 1 or coalesce((select leads_as from wd.member where id = me), 'n') = 'n') then update wd.member set leads_as = p_seat where id = me; end if;
  delete from wd.membership where member_id = me and level = l returning tribe_id into old; update wd.application set state = 'canceled', ends_at = wd.now() where member_id = me and level = l and state = 'open';
  r := wd.rough(p_lat, p_lng);
  insert into wd.tribe (level, name, emoji, watershed_id, lat, lng, founder_id, made_at, life_at) values (l, p_name, coalesce(wd.level_emoji(l), p_emoji), w, r[1], r[2], me, wd.now(), wd.now()) returning id into t;
  insert into wd.tribe_spot values (t, p_lat, p_lng); insert into wd.membership (tribe_id, member_id, level, joined_at) values (t, me, l, wd.now());
  perform wd.rebuild(array_remove(wd.my_tribes(me) || old, null)); return t; end $$;

create or replace function wd.tribe_apply(me bigint, t bigint, p_leading text default null) returns text language plpgsql as $$ declare tr wd.tribe; app bigint; begin
  perform wd.good(me); perform wd.begin_change(wd.my_tribes(me) || t);
  select * into tr from wd.tribe where id = t and gone_at is null and not asleep; if not found then perform wd.no('tribe_gone'); end if;
  if exists (select from wd.membership where tribe_id = t and member_id = me) then return 'in'; end if;
  if not wd.level_open(me, tr.level) then perform wd.no('level_closed', jsonb_build_object('level', tr.level)); end if;
  if p_leading in ('m', 'f', 'n') and (select leads_as from wd.member where id = me) is null then update wd.member set leads_as = p_leading where id = me; end if;
  if wd.present_in(t) >= 150 then perform wd.no('full'); end if;
  if tr.open_door and not exists (select from wd.removed where tribe_id = t and member_id = me) then perform wd.admit(me, t); return 'in'; end if;
  select id into app from wd.application where member_id = me and tribe_id = t and state = 'open'; if app is not null then return 'waiting'; end if;
  if exists (select from wd.application where member_id = me and level = tr.level and state = 'open') then perform wd.no('one_application'); end if;
  if exists (select from wd.application where member_id = me and tribe_id = t and state = 'ended' and ends_at > wd.now() - interval '7 days') then perform wd.no('try_next_week'); end if;
  insert into wd.application (tribe_id, member_id, level, made_at, ends_at) values (t, me, tr.level, wd.now(), wd.now() + interval '48 hours') returning id into app;
  -- an invite counts as one yes, except for someone who was removed
  insert into wd.yes select app, i.by_id, wd.now() from wd.invite i join wd.present p on p.tribe_id = t and p.member_id = i.by_id where i.tribe_id = t and i.member_id = me and not exists (select from wd.removed where tribe_id = t and member_id = me) on conflict do nothing;
  if wd.try_admit(app) then return 'in'; end if;
  perform wd.tell(member_id, 'someone_applied', wd.tribe_words(t) || wd.told_by(me)) from wd.present where tribe_id = t; return 'waiting'; end $$;
create or replace function wd.tribe_cancel(me bigint, t bigint) returns void language sql as $$ update wd.application set state = 'canceled', ends_at = wd.now() where member_id = me and tribe_id = t and state = 'open' $$;
create or replace function wd.tribe_yes(me bigint, app bigint) returns boolean language plpgsql as $$ declare x wd.application; begin
  perform wd.good(me); select * into x from wd.application where id = app; if not found then perform wd.no('gone'); end if;
  perform wd.begin_change(wd.my_tribes(me) || wd.my_tribes(x.member_id)); perform wd.in_tribe(me, x.tribe_id); select * into x from wd.application where id = app;
  if x.state = 'in' then return true; end if; if x.state <> 'open' or x.ends_at <= wd.now() or not exists (select from wd.member where id = x.member_id and state = 'active') then perform wd.no('application_over'); end if;
  insert into wd.yes values (app, me, wd.now()) on conflict do nothing; perform wd.life(x.tribe_id); return wd.try_admit(app); end $$;
create or replace function wd.tribe_invite(me bigint, t bigint, who bigint) returns void language plpgsql as $$ begin
  perform wd.good(me); perform wd.lock_tribes(); perform wd.in_tribe(me, t);
  if not exists (select from wd.member where id = who and state = 'active') or exists (select from wd.block where (by_id, who_id) in ((me, who), (who, me))) then perform wd.no('gone'); end if;
  if exists (select from wd.membership where tribe_id = t and member_id = who) then perform wd.no('already_in'); end if;
  insert into wd.invite values (t, who, me, wd.now()) on conflict do nothing;
  if found then perform wd.tell(who, 'invited', wd.tribe_words(t) || wd.told_by(me)); end if;
  declare app bigint; begin select id into app from wd.application where tribe_id = t and member_id = who and state = 'open'; if app is not null and not exists (select from wd.removed where tribe_id = t and member_id = who) then insert into wd.yes values (app, me, wd.now()) on conflict do nothing; perform wd.try_admit(app); end if; end; end $$;
create or replace function wd.tribe_leave(me bigint, t bigint) returns void language plpgsql as $$ begin
  perform wd.begin_change(wd.my_tribes(me)); delete from wd.membership where tribe_id = t and member_id = me; if not found then return; end if; perform wd.rebuild(array[t]); end $$;

create or replace function wd.tribe_vote(me bigint, t bigint, p_kind text, who bigint) returns void language plpgsql as $$ declare j timestamptz; begin
  perform wd.good(me); perform wd.begin_change(array[t]); perform wd.in_tribe(me, t); if p_kind not in ('m', 'f') then perform wd.no('bad_request'); end if;
  if not (select reached from wd.tribe where id = t) or wd.present_in(t) < wd.least() then perform wd.no('voting_closed'); end if;
  select joined_at into j from wd.membership where tribe_id = t and member_id = me; if j > wd.now() - interval '7 days' then perform wd.no('vote_after', jsonb_build_object('at', j + interval '7 days')); end if;
  if who is null then delete from wd.ballot where tribe_id = t and voter_id = me and kind = p_kind;
  else
    if not exists (select from wd.present where tribe_id = t and member_id = who and leads_as = p_kind) then perform wd.no('not_open_to_it'); end if;
    insert into wd.ballot values (t, me, p_kind, who, wd.now()) on conflict (tribe_id, voter_id, kind) do update set candidate_id = excluded.candidate_id, renewed_at = excluded.renewed_at;
  end if; perform wd.life(t); perform wd.rebuild(array[t]); end $$;
create or replace function wd.set_leading(me bigint, choice text) returns void language plpgsql as $$ begin
  perform wd.good(me); if choice not in ('m', 'f', 'n') then perform wd.no('bad_request'); end if; perform wd.begin_change(wd.my_tribes(me)); update wd.member set leads_as = choice where id = me; perform wd.rebuild(wd.my_tribes(me)); end $$;
create or replace function wd.renew(me bigint, votes boolean, seats boolean) returns void language plpgsql as $$ declare t bigint; begin
  perform wd.good(me); perform wd.begin_change(wd.my_tribes(me));
  if votes then update wd.ballot set renewed_at = wd.now() where voter_id = me; end if; if seats then update wd.seat set renewed_at = wd.now() where member_id = me; end if;
  foreach t in array wd.my_tribes(me) loop perform wd.life(t); end loop; end $$;

-- removing someone. What may this leader do about this person right now?
create or replace function wd.may_remove(leader bigint, t bigint, who bigint) returns text language plpgsql stable as $$ declare here int := wd.present_in(t); low int := wd.least(); tr wd.tribe; they_lead boolean; others int; q timestamptz; begin
  if leader = who or not wd.leads(leader, t) or not exists (select from wd.membership where tribe_id = t and member_id = who) then return null; end if;
  select * into tr from wd.tribe where id = t; they_lead := exists (select from wd.seat where tribe_id = t and member_id = who);
  if here < low and not tr.reached then return case when they_lead then null else 'alone' end; end if;
  -- never about someone who is ahead of them in the voting. That waits, but never more than 72 hours.
  if wd.votes_for(t, who) > wd.votes_for(t, leader) then
    select opened_at into q from wd.question where tribe_id = t and member_id = who;
    if they_lead or q is null or q > wd.now() - interval '72 hours' or exists (select from wd.ahead where tribe_id = t and member_id = who) then return null; end if;
  end if;
  if here < low and not they_lead and not exists (select from wd.present where tribe_id = t and member_id not in (leader, who)) then return 'alone'; end if;
  select count(*) into others from wd.concern where tribe_id = t and member_id = who and by_id not in (leader, who) and at > wd.now() - interval '30 days';
  return case when others >= case when here >= low then 3 else 1 end then 'asked' end; end $$;
create or replace function wd.enough_concern(t bigint, who bigint) returns boolean language sql stable as $$
  select (select reached from wd.tribe where id = t) and exists (select from wd.seat s where s.tribe_id = t and s.member_id <> who and
    (select count(*) from wd.concern c where c.tribe_id = t and c.member_id = who and c.by_id not in (s.member_id, who) and c.at > wd.now() - interval '30 days') >= case when wd.present_in(t) >= wd.least() then 3 else 1 end) $$;
create or replace function wd.ask_leaders(t bigint, who bigint) returns void language plpgsql as $$ declare s bigint; asked boolean := false; begin
  if not wd.enough_concern(t, who) then return; end if;
  insert into wd.question values (t, who, wd.now()) on conflict do nothing;
  if (select asked_at from wd.question where tribe_id = t and member_id = who) is not null then return; end if;
  for s in select member_id from wd.seat where tribe_id = t loop if wd.may_remove(s, t, who) is not null then asked := true; perform wd.tell(s, 'can_they_stay', wd.tribe_words(t) || wd.told_by(who)); end if; end loop;
  if asked then update wd.question set asked_at = wd.now() where tribe_id = t and member_id = who; end if; end $$;
create or replace function wd.raise_concern(me bigint, t bigint, who bigint) returns void language plpgsql as $$ begin
  perform wd.good(me); perform wd.begin_change(array[t]); perform wd.in_tribe(me, t); if me = who or not exists (select from wd.membership where tribe_id = t and member_id = who) then perform wd.no('gone'); end if;
  insert into wd.concern values (t, who, me, wd.now()) on conflict (tribe_id, member_id, by_id) do update set at = excluded.at; perform wd.ask_leaders(t, who); end $$;
create or replace function wd.put_out(t bigint, who bigint) returns void language plpgsql as $$ begin
  delete from wd.membership where tribe_id = t and member_id = who; insert into wd.removed values (t, who, wd.now()) on conflict (tribe_id, member_id) do update set at = excluded.at; delete from wd.invite where tribe_id = t and member_id = who;
  perform wd.tell(who, 'put_out', wd.tribe_words(t)); perform wd.rebuild(array[t]); end $$;
create or replace function wd.decide_person(me bigint, t bigint, who bigint, stay boolean) returns void language plpgsql as $$ declare how text; begin
  perform wd.good(me); perform wd.begin_change(wd.my_tribes(me) || wd.my_tribes(who)); how := wd.may_remove(me, t, who); if how is null then perform wd.no('not_yours_to_decide'); end if;
  if stay then delete from wd.question where tribe_id = t and member_id = who; delete from wd.concern where tribe_id = t and member_id = who; else perform wd.put_out(t, who); end if; end $$;

-- people going and coming
-- from the lowest level up, so every place above passes on with its seat before the person is gone
create or replace function wd.out_everywhere(who bigint) returns void language plpgsql as $$ declare t bigint; begin
  perform wd.lock_tribes(); update wd.application set state = 'canceled', ends_at = wd.now() where member_id = who and state = 'open'; delete from wd.invite where member_id = who or by_id = who; delete from wd.invite_link where by_id = who; 
  loop select tribe_id into t from wd.membership where member_id = who order by level limit 1; exit when t is null; delete from wd.membership where member_id = who and tribe_id = t; perform wd.rebuild(array[t]); end loop; end $$;
create or replace function wd.come_back(who bigint) returns void language plpgsql as $$ declare t bigint; begin
  perform wd.lock_tribes(); if not exists (select from wd.member where id = who and state = 'active') then return; end if;
  for t in select m.tribe_id from wd.membership m where m.member_id = who and wd.present_in(m.tribe_id) - (exists (select from wd.present p where p.tribe_id = m.tribe_id and p.member_id = who))::int >= 150 loop delete from wd.membership where tribe_id = t and member_id = who; perform wd.tell(who, 'full_while_away', wd.tribe_words(t)); end loop;
  update wd.member set away = false, last_seen = wd.now() where id = who; perform wd.rebuild(wd.my_tribes(who)); end $$;
create or replace function wd.seen(who bigint) returns void language plpgsql as $$ declare m record; begin
  select away, last_seen, state into m from wd.member where id = who; if m.state <> 'active' then return; end if;
  if m.away then perform wd.come_back(who); elsif m.last_seen < wd.now() - interval '6 hours' then update wd.member set last_seen = wd.now() where id = who; end if; end $$;

-- the clock work, once a minute
create or replace function wd.tick_tribes() returns void language plpgsql as $$ declare due bigint[]; q record; begin
  perform wd.lock_tribes(); perform wd.renew_if_due();
  select array_agg(distinct tribe_id) into due from wd.ahead where since <= wd.now() - interval '72 hours'; if due is not null then perform wd.rebuild(due); end if;
  for q in update wd.application set state = 'ended' where state = 'open' and ends_at <= wd.now() returning tribe_id, member_id loop perform wd.tell(q.member_id, 'not_let_in', wd.tribe_words(q.tribe_id)); end loop;
  -- a question that had nobody to answer it is asked as soon as there is a leader who may
  for q in select distinct c.tribe_id, c.member_id from wd.concern c where not exists (select from wd.question x where x.tribe_id = c.tribe_id and x.member_id = c.member_id and x.asked_at is not null) loop perform wd.ask_leaders(q.tribe_id, q.member_id); end loop;
  for q in delete from wd.question where asked_at <= wd.now() - interval '7 days' or (asked_at is null and opened_at <= wd.now() - interval '10 days') returning * loop delete from wd.concern where tribe_id = q.tribe_id and member_id = q.member_id; end loop;
  delete from wd.invite_link where ends_at <= wd.now(); end $$;

-- vote totals are shown as they were at most an hour ago
create or replace function wd.show_votes(t bigint) returns void language plpgsql as $$ begin
  update wd.tribe set counted_at = wd.now() where id = t and (counted_at is null or counted_at < wd.now() - interval '1 hour'); if not found then return; end if;
  delete from wd.shown where tribe_id = t; insert into wd.shown select tribe_id, member_id, kind, n from wd.counted where tribe_id = t; end $$;
