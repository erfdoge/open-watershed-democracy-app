-- Posts, votes, comments, profiles, following and search (sections 6 and 13)
-- who answers for the words of something
create or replace function wd.author_of(k text, i bigint) returns bigint language sql stable as $$ select case k when 'post' then (select author_id from wd.post where id = i) when 'comment' then (select author_id from wd.comment where id = i) when 'item' then (select seller_id from wd.item where id = i) when 'person' then i when 'message' then (select author_id from wd.message where id = i) when 'group' then (select coalesce(named_by, owner_id) from wd.chat where id = i) when 'tribe' then (select coalesce(named_by, founder_id) from wd.tribe where id = i) end $$;

-- limits the database holds by itself, whatever the server asks for
create or replace function wd.placement_check() returns trigger language plpgsql as $$ declare most int := wd.conf('posts_a_day')::int; begin
  if new.place = 't' then return new; end if; perform 1 from wd.member where id = new.author_id for no key update;
  -- Global and Watershed count together, and one post shared in both is one. Counted back from the post's own time, not from now: a post that waited its turn must not slip past the edge of the day
  if (select count(distinct post_id) from wd.placement where author_id = new.author_id and place in ('g', 'w') and post_id <> new.post_id and made_at > new.made_at - interval '24 hours') >= most then perform wd.no('posts_full', jsonb_build_object('most', most)); end if; return new; end $$;
drop trigger if exists placement_check on wd.placement; create trigger placement_check before insert on wd.placement for each row execute function wd.placement_check();
create or replace function wd.post_moved() returns trigger language plpgsql as $$ begin
  update wd.placement l set score = new.ups - new.downs, live = z.live from (select new.state = 'up' and not exists (select from wd.member m where m.id = new.author_id and m.state in ('kicked', 'banned', 'deleted')) as live) z where post_id = new.id and (score <> new.ups - new.downs or l.live <> z.live); return new; end $$;
drop trigger if exists post_moved on wd.post; create trigger post_moved after update of ups, downs, state on wd.post for each row execute function wd.post_moved();

create or replace function wd.gathering_card(me bigint, p bigint) returns jsonb language sql stable as $$
  select jsonb_build_object('title', g.title, 'goal', g.goal, 'starts', g.starts_at, 'ends', g.ends_at, 'zone', g.zone, 'at', jsonb_build_array(g.lng, g.lat), 'watershed', wd.shed_name(g.watershed_id), 'going', g.going, 'canceled', g.canceled_at is not null, 'over', g.ends_at <= wd.now(), 'decided', g.decided,
    'in', exists (select from wd.going x where x.post_id = p and x.member_id = me and not x.out), 'out', exists (select from wd.going x where x.post_id = p and x.member_id = me and x.out), 'mine', a.author_id = me)
  from wd.gathering g join wd.post a on a.id = g.post_id where g.post_id = p $$;
create or replace function wd.places(p bigint) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(case l.place when 'g' then '{"kind": "g"}'::jsonb when 'w' then jsonb_build_object('kind', 'w', 'name', wd.shed_name(l.place_id::int)) else jsonb_build_object('kind', 't') || coalesce(wd.tribe_name(l.place_id), '{}') end order by l.place), '[]') from wd.placement l where l.post_id = p $$;
create or replace function wd.has_blocks(me bigint) returns boolean language sql stable as $$ select exists (select from wd.block where by_id = me) or exists (select from wd.block where who_id = me) $$;
create or replace function wd.fold_here(me bigint, p bigint) returns boolean language sql stable as $$ select exists (select from wd.placement l join wd.membership m on m.tribe_id = l.place_id and m.member_id = me where l.post_id = p and l.place = 't') $$;
-- the number under a post counts only the comments this person can read
create or replace function wd.comments_for(me bigint, x wd.post) returns int language sql stable as $$ select case when x.comments = 0 or not wd.has_blocks(me) or wd.fold_here(me, x.id) then x.comments else (select greatest(0, x.comments - count(*)::int) from wd.comment c where c.post_id = x.id and c.state = 'up' and c.author_id in (select who_id from wd.block where by_id = me union all select by_id from wd.block where who_id = me)) end $$;
create or replace function wd.post_card(me bigint, x wd.post, folded boolean, whole boolean default false) returns jsonb language sql stable as $$
  select jsonb_build_object('id', x.id::text, 'at', x.made_at, 'by', wd.who(x.author_id), 'mine', x.author_id = me, 'shed', wd.shed_name(coalesce((select place_id::int from wd.placement where post_id = x.id and place = 'w'), (select watershed_id from wd.member where id = x.author_id))),
    'places', wd.places(x.id), 'kind', x.kind, 'comments', wd.comments_for(me, x)) || case when folded then jsonb_build_object('folded', true, 'text', case when whole then x.body else left(x.body, 700) end, 'more', not whole and char_length(x.body) > 700) else
    jsonb_build_object('text', case when whole then x.body else left(x.body, 700) end, 'more', not whole and char_length(x.body) > 700, 'score', x.score, 'vote', coalesce((select v from wd.post_vote where post_id = x.id and member_id = me), 0), 'gathering', case when x.kind = 'gathering' then wd.gathering_card(me, x.id) end) end $$;

create or replace function wd.span(p text) returns timestamptz language sql stable as $$ select case p when 'week' then wd.now() - interval '7 days' when 'month' then wd.now() - interval '1 month' when 'year' then wd.now() - interval '1 year' else '-infinity'::timestamptz end $$;
-- one place of a feed: {"kind": "g"} or {"kind": "w"} or {"kind": "t", "id": ...}
create or replace function wd.place_of(me bigint, p jsonb, out kind text, out id bigint) language plpgsql stable as $$ begin kind := p->>'kind';
  if kind = 'g' then id := 0; elsif kind = 'w' then select watershed_id into id from wd.member m where m.id = me; elsif kind = 't' then id := (p->>'id')::bigint; if not exists (select from wd.membership m where m.tribe_id = place_of.id and m.member_id = me) then perform wd.no('not_yours'); end if; else perform wd.no('bad_request'); end if; end $$;

create or replace function wd.api_feed(me bigint, p jsonb) returns jsonb language plpgsql stable as $$ declare k text; i bigint; r jsonb; top text := p->>'top'; upto timestamptz := coalesce((p->'after'->>'at')::timestamptz, 'infinity'); aid bigint := coalesce((p->'after'->>'id')::bigint, 9223372036854775807); s int := (p->'after'->>'score')::int; many int := 15; since timestamptz := wd.span(p->>'top'); shed int; begin
  if p->>'kind' = 'f' then
    select watershed_id into shed from wd.member where id = me;
    with mine as (select tribe_id from wd.membership where member_id = me), c as (
      select distinct on (q.post_id) q.post_id, q.made_at, q.score from wd.follow f cross join lateral (
        select l.post_id, l.made_at, l.score from wd.placement l where l.author_id = f.followed_id and l.live and (l.place = 'g' or (l.place = 'w' and l.place_id = shed) or (l.place = 't' and l.place_id in (select tribe_id from mine)))
          and case when top is null then (l.made_at, l.post_id) < (upto, aid) else l.made_at > since and (s is null or (l.score, l.made_at, l.post_id) < (s, upto, aid)) end
        order by case when top is not null then l.score end desc, l.made_at desc, l.post_id desc limit many + 1) q where f.follower_id = me)
    select jsonb_agg(j order by case when top is not null then sc end desc, ma desc, pid desc) into r from (select wd.post_card(me, x, wd.may_see(me, x.id) = 'folded') as j, c.score as sc, c.made_at as ma, c.post_id as pid from c join wd.post x on x.id = c.post_id where wd.may_see(me, x.id) is not null
      order by case when top is not null then c.score end desc, c.made_at desc, c.post_id desc limit many + 1) z;
  else
    select * into k, i from wd.place_of(me, p);
    if top is null then
      select jsonb_agg(j order by made_at desc, post_id desc) into r from (select wd.post_card(me, x, wd.apart(me, x.author_id)) as j, l.made_at, l.post_id from wd.placement l join wd.post x on x.id = l.post_id where l.place = k and l.place_id = i and l.live and (l.made_at, l.post_id) < (upto, aid) and (k = 't' or not wd.apart(me, l.author_id)) order by l.made_at desc, l.post_id desc limit many + 1) z;
    else
      select jsonb_agg(j order by score desc, made_at desc, post_id desc) into r from (select wd.post_card(me, x, wd.apart(me, x.author_id)) as j, l.score, l.made_at, l.post_id from wd.placement l join wd.post x on x.id = l.post_id where l.place = k and l.place_id = i and l.live and l.made_at > since and (s is null or (l.score, l.made_at, l.post_id) < (s, upto, aid)) and (k = 't' or not wd.apart(me, l.author_id)) order by l.score desc, l.made_at desc, l.post_id desc limit many + 1) z;
    end if;
  end if;
  r := coalesce(r, '[]'); return jsonb_build_object('posts', case when jsonb_array_length(r) > many then r - many else r end, 'more', jsonb_array_length(r) > many); end $$;
-- is there anything newer than what this phone shows? Answers yes or no, never how many.
create or replace function wd.api_feed_new(me bigint, p jsonb) returns jsonb language plpgsql stable as $$ declare k text; i bigint; a timestamptz := (p->>'since')::timestamptz; begin
  if p->>'kind' = 'f' then return jsonb_build_object('new', exists (select from wd.follow f join wd.placement l on l.author_id = f.followed_id and l.live and l.made_at > a where f.follower_id = me and wd.may_see(me, l.post_id) is not null)); end if;
  select * into k, i from wd.place_of(me, p); return jsonb_build_object('new', exists (select from wd.placement l where l.place = k and l.place_id = i and l.live and l.made_at > a and l.author_id <> me and not wd.apart(me, l.author_id))); end $$;
create or replace function wd.api_seen_place(me bigint, p jsonb) returns jsonb language sql as $$ insert into wd.seen_at values (me, left(p->>'place', 20), wd.now()) on conflict (member_id, place) do update set at = excluded.at returning '{}'::jsonb $$;

create or replace function wd.silenced(me bigint, t bigint default null) returns boolean language sql stable as $$ select case when t is null then (select count(*) from wd.review where author_id = me and queue = 'owner' and state = 'open' and hides and kind in ('post', 'comment', 'item')) >= wd.wall('silenced') else (select count(*) from wd.review where author_id = me and queue = 'tribe' and tribe_id = t and state = 'open' and hides) >= wd.wall('silenced') end $$;
-- What the owner shares in Global, everybody hears about. Who does not want that turns it off in Settings.
-- Words are never changed here, only deleted and written again, so a post that takes the place of one just deleted makes no phone buzz a second time.
create or replace function wd.tell_everyone(me bigint, p_post bigint) returns void language sql as $$
  insert into wd.notice (member_id, kind, data, at, buzz) select m.id, 'owner_post', n.data, wd.now(), n.first and exists (select from wd.phone where member_id = m.id) from wd.member m,
    (select wd.told_by(me) || jsonb_build_object('post', p_post::text) as data, not exists (select from wd.post x join wd.placement l on l.post_id = x.id and l.place = 'g' where x.author_id = me and x.state = 'deleted' and x.made_at > wd.now() - interval '1 hour') as first) n
  where m.state = 'active' and m.id <> me and not wd.apart(me, m.id) $$;
create or replace function wd.place_post(me bigint, p_post bigint, p_places jsonb, p_at timestamptz) returns void language plpgsql as $$ declare x jsonb; k text; i bigint; n int := 0; begin
  if jsonb_typeof(p_places) <> 'array' or jsonb_array_length(p_places) not between 1 and 8 then perform wd.no('pick_a_place'); end if;
  for x in select distinct v from jsonb_array_elements(p_places) v order by v loop select * into k, i from wd.place_of(me, x);
    if k = 't' then perform wd.in_tribe(me, i); if wd.silenced(me, i) then perform wd.no('silenced_tribe'); end if; perform wd.life(i); end if;
    insert into wd.placement (post_id, place, place_id, author_id, made_at) values (p_post, k, i, me, p_at); if k = 'g' and wd.is_owner(me) then perform wd.tell_everyone(me, p_post); end if; end loop; end $$;
create or replace function wd.api_post(me bigint, p jsonb) returns jsonb language plpgsql as $$ declare x wd.post; b text := wd.words(p->>'text', 10000); t timestamptz; begin
  select * into x from wd.post where author_id = me and nonce = p->>'nonce'; if found then return jsonb_build_object('post', wd.post_card(me, x, false)); end if;      -- sent twice, made once
  if wd.conf('posting') <> 'true' then perform wd.no('posting_off'); end if; if wd.silenced(me) then perform wd.no('silenced'); end if;
  perform wd.life(tribe_id) from wd.membership where member_id = me and tribe_id::text in (select v->>'id' from jsonb_array_elements(p->'places') v);
  t := wd.now(); begin insert into wd.post (author_id, body, nonce, made_at) values (me, b, p->>'nonce', t) returning * into x; exception when unique_violation then select * into x from wd.post where author_id = me and nonce = p->>'nonce'; return jsonb_build_object('post', wd.post_card(me, x, false)); end;
  perform wd.place_post(me, x.id, p->'places', t); return jsonb_build_object('post', wd.post_card(me, x, false)); end $$;
create or replace function wd.api_post_one(me bigint, p jsonb) returns jsonb language plpgsql stable as $$ declare x wd.post; s text; begin
  select * into x from wd.post where id = (p->>'id')::bigint; s := wd.may_see(me, x.id);
  if s is null then
    if x.state in ('hidden', 'removed') and x.author_id = me then return jsonb_build_object('own', jsonb_build_object('state', x.state, 'text', x.body, 'rule', (select wd.rule_of(r) from wd.review r where r.kind = 'post' and r.target_id = x.id order by r.opened_at desc limit 1), 'secret', exists (select from wd.review where kind = 'post' and target_id = x.id and locked))); end if;
    perform wd.no('gone'); end if; return jsonb_build_object('post', wd.post_card(me, x, s = 'folded', true)); end $$;
-- Nobody changes what is already said: whoever wrote it can delete it and write it again. The owner can take down what anyone wrote.
create or replace function wd.api_post_delete(me bigint, p jsonb) returns jsonb language plpgsql as $$ declare x wd.post; begin
  select * into x from wd.post where id = (p->>'id')::bigint and (author_id = me or (state = 'up' and wd.is_owner(me))) for update; if not found or x.state = 'deleted' then return '{}'; end if; if x.author_id <> me then return wd.owner_removes(me, 'post', x.id); end if;
  perform wd.keep_copy('post', x.id); if x.kind = 'gathering' then perform wd.cancel_gathering(x.id); end if; update wd.post set state = 'deleted' where id = x.id; return '{}'; end $$;

-- an upvote is a sign of life for a tribe of theirs that can see the post
create or replace function wd.life_of(me bigint, p_post bigint) returns void language plpgsql as $$ declare t bigint; begin for t in select l.place_id from wd.placement l join wd.membership m on m.tribe_id = l.place_id and m.member_id = me where l.post_id = p_post and l.place = 't' order by 1 loop perform wd.life(t); end loop; end $$;
create or replace function wd.api_vote(me bigint, p jsonb) returns jsonb language plpgsql as $$ declare x wd.post; o int; n int := (p->>'v')::int; begin
  if n not in (-1, 0, 1) then perform wd.no('bad_request'); end if; if n = 1 then perform wd.life_of(me, (p->>'id')::bigint); end if; select * into x from wd.post where id = (p->>'id')::bigint for no key update; perform wd.must_see(me, x.id); if x.author_id = me then perform wd.no('own_vote'); end if; if wd.who(x.author_id) ? 'gone' then perform wd.no('gone'); end if;
  select v into o from wd.post_vote where post_id = x.id and member_id = me; o := coalesce(o, 0);
  if o <> n then
    if n = 0 then delete from wd.post_vote where post_id = x.id and member_id = me; else insert into wd.post_vote values (x.id, me, n, wd.now()) on conflict (post_id, member_id) do update set v = excluded.v, at = excluded.at; end if;
    update wd.post set ups = ups + (n = 1)::int - (o = 1)::int, downs = downs + (n = -1)::int - (o = -1)::int where id = x.id returning * into x;
    if (n = 1) <> (o = 1) then update wd.member set upvotes = greatest(0, upvotes + case when n = 1 then 1 else -1 end) where id = x.author_id; end if;
  end if; return jsonb_build_object('score', x.score, 'vote', n); end $$;

-- Comments, ranked by votes at every step
create or replace function wd.comment_card(me bigint, c wd.comment, fold boolean) returns jsonb language sql stable as $$ select jsonb_build_object('id', c.id::text, 'parent', c.parent_id::text, 'at', c.made_at, 'replies', c.replies) ||
  case when c.state = 'deleted' or a.state = 'deleted' then '{"state": "deleted"}'::jsonb when c.state = 'removed' or a.state in ('kicked', 'banned') then '{"state": "removed"}' when c.state = 'hidden' then '{"state": "hidden"}'
    when wd.apart(me, c.author_id) then case when fold then jsonb_build_object('state', 'folded', 'by', wd.who(c.author_id), 'text', c.body) else '{"state": "away"}' end
    else jsonb_build_object('state', 'up', 'by', wd.who(c.author_id), 'mine', c.author_id = me, 'text', c.body, 'score', c.score, 'vote', coalesce((select v from wd.comment_vote where comment_id = c.id and member_id = me), 0)) end from wd.member a where a.id = c.author_id $$;
-- whether someone can see this comment, or anything under it. Blocking works both ways, so it is different for each person.
create or replace function wd.comment_shows(me bigint, x wd.comment) returns boolean language sql stable as $$ with recursive t as (select x.id, x.author_id, x.state, x.replies union all select c.id, c.author_id, c.state, c.replies from wd.comment c join t on c.parent_id = t.id where t.replies > 0)
  select exists (select from t join wd.member a on a.id = t.author_id where t.state = 'up' and a.state not in ('deleted', 'kicked', 'banned') and not wd.apart(me, t.author_id)) $$;
-- how many answers this person sees, so nothing is offered that is not there
create or replace function wd.replies_for(me bigint, x wd.comment, fold boolean) returns int language sql stable as $$ select case when x.replies = 0 or fold or not wd.has_blocks(me) then x.replies else (select count(*)::int from wd.comment c where c.parent_id = x.id and (c.state = 'up' or c.replies > 0) and wd.comment_shows(me, c)) end $$;
create or replace function wd.branch(me bigint, p_post bigint, p_parent bigint, deep int, many int, fold boolean, p_after jsonb default null) returns jsonb language plpgsql stable as $$ declare c wd.comment; r jsonb := '[]'; j jsonb; n int := 0; s int := (p_after->>'score')::int; a timestamptz := (p_after->>'at')::timestamptz; i bigint := (p_after->>'id')::bigint; begin
  for c in select * from wd.comment where post_id = p_post and parent_id is not distinct from p_parent and (s is null or score < s or (score = s and (made_at, id) > (a, i))) order by score desc, made_at, id loop
    c.replies := wd.replies_for(me, c, fold); j := wd.comment_card(me, c, fold); if j->>'state' not in ('up', 'folded') and c.replies = 0 then continue; end if;
    n := n + 1; if n > many then return jsonb_build_object('list', r, 'more', true); end if;
    if c.replies > 0 and j->>'state' <> 'folded' and deep > 1 then j := j || jsonb_build_object('under', wd.branch(me, p_post, c.id, deep - 1, 3, fold)); end if;
    r := r || jsonb_build_array(j || jsonb_build_object('rank', c.score)); end loop; return jsonb_build_object('list', r, 'more', false); end $$;
create or replace function wd.api_comments(me bigint, p jsonb) returns jsonb language plpgsql stable as $$ declare x bigint := (p->>'post')::bigint; u bigint := (p->>'under')::bigint; c wd.comment; f boolean; r jsonb; begin
  perform wd.must_see(me, x); f := wd.fold_here(me, x); if u is not null and not exists (select from wd.comment where id = u and post_id = x) then perform wd.no('gone'); end if;
  r := wd.branch(me, x, u, least(greatest(coalesce((p->>'deep')::int, 4), 1), 4), case when u is null then 20 else 8 end, f, p->'after');
  if u is not null and p->'after' is null then select * into c from wd.comment where id = u; c.replies := wd.replies_for(me, c, f); r := r || jsonb_build_object('top', wd.comment_card(me, c, f)); end if; return r; end $$;
create or replace function wd.api_comment(me bigint, p jsonb) returns jsonb language plpgsql as $$ declare x wd.post; c wd.comment; par wd.comment; b text := wd.words(p->>'text', 2000); s text; t bigint; begin
  select * into c from wd.comment where author_id = me and nonce = p->>'nonce'; if found then return jsonb_build_object('comment', wd.comment_card(me, c, false)); end if;
  if wd.conf('posting') <> 'true' then perform wd.no('posting_off'); end if; if wd.silenced(me) then perform wd.no('silenced'); end if;
  for t in select l.place_id from wd.placement l join wd.membership m on m.tribe_id = l.place_id and m.member_id = me where l.post_id = (p->>'post')::bigint and l.place = 't' loop if wd.silenced(me, t) then perform wd.no('silenced_tribe'); end if; perform wd.life(t); end loop;
  select * into x from wd.post where id = (p->>'post')::bigint for update; s := wd.may_see(me, x.id); if s is null then perform wd.no('gone'); end if;
  if p->>'parent' is not null then select * into par from wd.comment where id = (p->>'parent')::bigint and post_id = x.id and state = 'up'; if not found or (wd.apart(me, par.author_id)) then perform wd.no('gone'); end if; end if;
  begin insert into wd.comment (post_id, parent_id, author_id, body, nonce, made_at) values (x.id, par.id, me, b, p->>'nonce', wd.now()) returning * into c; exception when unique_violation then select * into c from wd.comment where author_id = me and nonce = p->>'nonce'; return jsonb_build_object('comment', wd.comment_card(me, c, false)); end;
  update wd.post set comments = comments + 1 where id = x.id; if par.id is not null then update wd.comment set replies = replies + 1 where id = par.id; end if;
  declare who bigint := coalesce(par.author_id, x.author_id); begin if who <> me and wd.may_see(who, x.id) is not null and not wd.apart(me, who) then perform wd.tell(who, 'reply', wd.told_by(me) || jsonb_build_object('post', x.id::text, 'comment', c.id::text, 'under', par.id::text)); end if; end;
  return jsonb_build_object('comment', wd.comment_card(me, c, false)); end $$;
-- "replies" counts only what people can see. A comment that is gone and has nothing under it is not there anymore, all the way up.
create or replace function wd.count_replies() returns trigger language plpgsql as $$ declare was boolean := old.state = 'up' or old.replies > 0; is_ boolean := new.state = 'up' or new.replies > 0; begin
  if was <> is_ and new.parent_id is not null then update wd.comment set replies = greatest(0, replies + case when is_ then 1 else -1 end) where id = new.parent_id; end if; return null; end $$;
drop trigger if exists count_replies on wd.comment; create trigger count_replies after update of state, replies on wd.comment for each row execute function wd.count_replies();
create or replace function wd.api_comment_delete(me bigint, p jsonb) returns jsonb language plpgsql as $$ declare c wd.comment; begin
  select * into c from wd.comment where id = (p->>'id')::bigint and (author_id = me or (state = 'up' and wd.is_owner(me))); if not found or c.state = 'deleted' then return '{}'; end if; if c.author_id <> me then return wd.owner_removes(me, 'comment', c.id); end if; perform 1 from wd.post where id = c.post_id for no key update; select * into c from wd.comment where id = c.id for update; if c.state = 'deleted' then return '{}'; end if;
  perform wd.keep_copy('comment', c.id); update wd.comment set state = 'deleted' where id = c.id; if c.state = 'up' then update wd.post set comments = greatest(0, comments - 1) where id = c.post_id; end if; return '{}'; end $$;
create or replace function wd.api_comment_vote(me bigint, p jsonb) returns jsonb language plpgsql as $$ declare c wd.comment; o int; n int := (p->>'v')::int; begin
  if n not in (-1, 0, 1) then perform wd.no('bad_request'); end if; if n = 1 then perform wd.life_of(me, (select post_id from wd.comment where id = (p->>'id')::bigint)); end if; select * into c from wd.comment where id = (p->>'id')::bigint for no key update; if not found or c.state <> 'up' or wd.apart(me, c.author_id) then perform wd.no('gone'); end if; perform wd.must_see(me, c.post_id); if c.author_id = me then perform wd.no('own_vote'); end if;
  select v into o from wd.comment_vote where comment_id = c.id and member_id = me; o := coalesce(o, 0);
  if o <> n then
    if n = 0 then delete from wd.comment_vote where comment_id = c.id and member_id = me; else insert into wd.comment_vote values (c.id, me, n, wd.now()) on conflict (comment_id, member_id) do update set v = excluded.v, at = excluded.at; end if;
    update wd.comment set ups = ups + (n = 1)::int - (o = 1)::int, downs = downs + (n = -1)::int - (o = -1)::int where id = c.id returning * into c;
    if (n = 1) <> (o = 1) then update wd.member set upvotes = greatest(0, upvotes + case when n = 1 then 1 else -1 end) where id = c.author_id; end if;
  end if; return jsonb_build_object('score', c.score, 'vote', n); end $$;

-- people
-- a bio that waits for a reviewer is shown to nobody, on any screen
create or replace function wd.bio(p bigint) returns text language sql stable as $$ select case when m.state <> 'active' or exists (select from wd.review where kind = 'person' and target_id = m.id and state = 'open' and hides) then '' else m.bio end from wd.member m where m.id = p $$;
create or replace function wd.api_profile(me bigint, p jsonb) returns jsonb language plpgsql stable as $$ declare m wd.member; t bigint; mine bigint; begin
  select * into m from wd.member where case when p->>'id' is not null then id = (p->>'id')::bigint else username_key = lower(p->>'name') end;
  if not found or m.state <> 'active' or (m.id <> me and wd.apart(me, m.id)) then perform wd.no('person_gone'); end if;
  t := wd.my_level(m.id, 1); mine := wd.my_level(me, 1);
  return wd.who(m.id) || jsonb_build_object('founding', m.founding, 'shed', wd.shed_name(m.watershed_id), 'place', wd.shed(m.watershed_id), 'tribe', wd.tribe_name(t), 'leads', (select coalesce(jsonb_agg(distinct l.level + 0), '[]') from wd.seat s join wd.tribe l on l.id = s.tribe_id where s.member_id = m.id and l.level > 1),
    'bio', wd.bio(m.id), 'link', case when exists (select from wd.review where kind = 'person' and target_id = m.id and state = 'open' and hides) then '' else m.link end,
    'upvotes', m.upvotes, 'me', m.id = me, 'followed', exists (select from wd.follow where follower_id = me and followed_id = m.id), 'invite', m.id <> me and mine is not null and t is distinct from mine,
    'items', (select coalesce(jsonb_agg(wd.item_row(i) order by i.made_at desc), '[]') from wd.item i where i.seller_id = m.id and i.state = 'up')); end $$;
create or replace function wd.api_profile_posts(me bigint, p jsonb) returns jsonb language plpgsql stable as $$ declare w bigint := (p->>'id')::bigint; at timestamptz := coalesce((p->'after'->>'at')::timestamptz, 'infinity'); aid bigint := coalesce((p->'after'->>'id')::bigint, 9223372036854775807); r jsonb; begin
  if not exists (select from wd.member where id = w and state = 'active') or (w <> me and wd.apart(me, w)) then perform wd.no('person_gone'); end if;
  select coalesce(jsonb_agg(j order by made_at desc, post_id desc), '[]') into r from (select wd.post_card(me, x, false) as j, l.made_at, l.post_id from wd.placement l join wd.post x on x.id = l.post_id where l.author_id = w and l.place = 'g' and l.live and (l.made_at, l.post_id) < (at, aid) order by l.made_at desc, l.post_id desc limit 16) z;
  return jsonb_build_object('posts', case when jsonb_array_length(r) > 15 then r - 15 else r end, 'more', jsonb_array_length(r) > 15); end $$;
create or replace function wd.api_follow(me bigint, p jsonb) returns jsonb language plpgsql as $$ declare w bigint := (p->>'id')::bigint; begin
  if (p->>'on')::boolean then if w = me or not exists (select from wd.member where id = w and state = 'active') or wd.apart(me, w) then perform wd.no('person_gone'); end if; if (select count(*) from wd.follow where follower_id = me) >= 2000 then perform wd.no('follow_full'); end if; insert into wd.follow values (me, w, wd.now()) on conflict do nothing;
  else delete from wd.follow where follower_id = me and followed_id = w; end if; return jsonb_build_object('on', (p->>'on')::boolean); end $$;
create or replace function wd.api_following(me bigint, p jsonb) returns jsonb language sql stable as $$ select jsonb_build_object('people', coalesce(jsonb_agg(wd.who(m.id) || jsonb_build_object('shed', wd.shed_name(m.watershed_id), 'bio', wd.bio(m.id)) order by m.username_key), '[]')) from wd.follow f join wd.member m on m.id = f.followed_id and m.state = 'active' where f.follower_id = me $$;
create or replace function wd.api_block(me bigint, p jsonb) returns jsonb language plpgsql as $$ declare w bigint := (p->>'id')::bigint; begin
  if w = me then perform wd.no('bad_request'); end if;
  if (p->>'on')::boolean then insert into wd.block select me, id, wd.now() from wd.member where id = w on conflict do nothing; delete from wd.follow where (follower_id, followed_id) in ((me, w), (w, me)); delete from wd.invite where (member_id, by_id) in ((me, w), (w, me));
    delete from wd.going g using wd.post x where x.id = g.post_id and ((x.author_id = me and g.member_id = w) or (x.author_id = w and g.member_id = me)) and not g.out; update wd.gathering g set going = (select count(*) from wd.going z where z.post_id = g.post_id and not z.out) where g.post_id in (select id from wd.post where author_id in (me, w) and kind = 'gathering') and ends_at > wd.now();
  else delete from wd.block where by_id = me and who_id = w; end if; return '{}'; end $$;
create or replace function wd.api_blocked(me bigint, p jsonb) returns jsonb language sql stable as $$ select jsonb_build_object('people', coalesce(jsonb_agg(wd.who(m.id) order by m.username_key), '[]')) from wd.block f join wd.member m on m.id = f.who_id and m.state in ('active', 'suspended') where f.by_id = me $$;

-- search: words in posts, usernames, tribes and watersheds. Only ever what this person may see anyway.
create or replace function wd.asks(t text) returns tsquery language sql stable as $$ select coalesce(to_tsquery('simple', nullif(array_to_string(array(select '''' || replace(w, '''', '''''') || ''':*' from regexp_split_to_table(wd.search_words(left(t, 80)), '\s+') w where w <> '' limit 16), ' & '), '')), ''::tsquery) $$;
-- A common word is found among the newest posts at once. Only a rare word needs the whole search, and then few posts match.
create or replace function wd.find_posts(me bigint, q tsquery) returns bigint[] language plpgsql stable as $$ declare r bigint[]; begin
  r := array(select y.id from (select id, words, body, made_at from wd.post where state = 'up' order by made_at desc limit 3000) y where y.words @@ q and y.body <> 'deleted' and wd.may_see(me, y.id) = 'yes' order by y.made_at desc limit 20); if cardinality(r) = 20 then return r; end if;
  return array(with m as materialized (select id, made_at from wd.post where words @@ q and state = 'up' and body <> 'deleted') select y.id from (select * from m order by made_at desc limit 400) y where wd.may_see(me, y.id) = 'yes' order by y.made_at desc limit 20); end $$;
create or replace function wd.api_search(me bigint, p jsonb) returns jsonb language plpgsql stable as $$ declare s text := btrim(left(p->>'text', 80)); k text := replace(replace(replace(lower(ltrim(btrim(left(p->>'text', 80)), '@')), '\', '\\'), '_', '\_'), '%', '\%'); q tsquery := wd.asks(p->>'text'); begin
  if char_length(s) < 2 then return '{"people": [], "tribes": [], "sheds": [], "posts": []}'; end if;
  return jsonb_build_object(
    'people', case when p->>'only' in ('map', 'posts') then '[]' else (select coalesce(jsonb_agg(wd.who(id) || jsonb_build_object('shed', wd.shed_name(watershed_id), 'bio', wd.bio(id))), '[]') from (select * from wd.member where username_key like k || '%' and state = 'active' and not wd.apart(me, id) order by char_length(username_key), username_key limit 8) z) end,
    'tribes', case when p->>'only' in ('people', 'posts') then '[]' else (select coalesce(jsonb_agg(wd.tribe_name(id) || jsonb_build_object('shed', wd.shed_name(watershed_id), 'at', jsonb_build_array(lng, lat))), '[]') from (select * from wd.tribe where lower(name) like '%' || k || '%' and gone_at is null and not asleep and not name_hidden order by lower(name) not like k || '%', char_length(name), id limit 8) z) end,
    'sheds', case when p->>'only' in ('people', 'posts') then '[]' else (select coalesce(jsonb_agg(wd.shed(id)), '[]') from (select * from wd.watershed where lower(name) like '%' || k || '%' order by lower(name) not like k || '%', area desc limit 6) z) end,
    'posts', case when p->>'only' in ('people', 'map') or q = ''::tsquery then '[]' else (select coalesce(jsonb_agg(wd.post_card(me, x, false) order by x.made_at desc), '[]') from wd.post x where x.id = any(wd.find_posts(me, q))) end); end $$;
