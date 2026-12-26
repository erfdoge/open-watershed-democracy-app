-- Joining, PINs, signing in, and the money people choose to give

/* ---------- money people choose to give. It opens nothing and closes nothing ---------- */
create or replace function wd.checkout_open() returns jsonb language sql stable as $$ select jsonb_build_object('open', wd.conf('joining') = 'true', 'min', wd.conf('min_cents')::int, 'max', wd.conf('max_cents')::int) $$;
create or replace function wd.pay_start(p_attempt text, p_amount int) returns jsonb language plpgsql stable as $$ declare x wd.payment; begin
  select * into x from wd.payment where attempt = p_attempt; if not found then return '{"new": true}'; end if;
  if x.amount <> p_amount or x.state <> 'started' then return '{"error": "try_again"}'; end if; return jsonb_build_object('id', x.id); end $$;
create or replace function wd.pay_save(p_id text, p_attempt text, p_amount int, p_terms text) returns boolean language plpgsql as $$ begin
  if wd.conf('joining') <> 'true' then return false; end if;
  insert into wd.payment (id, attempt, amount, currency, terms, made_at) values (p_id, p_attempt, p_amount, 'usd', p_terms, wd.now()) on conflict do nothing; return exists (select from wd.payment where id = p_id and attempt = p_attempt); end $$;
create or replace function wd.pay_known(p_id text) returns boolean language sql stable as $$ select exists (select from wd.payment where id = p_id) $$;
-- What Stripe says is true. The first time a payment is paid, one letter of thanks goes out.
create or replace function wd.pay_is(p_id text, p_state text) returns void language plpgsql as $$ declare was text; begin
  select state into was from wd.payment where id = p_id for update; if not found or was = p_state or (p_state = 'canceled' and was <> 'started') then return; end if;
  update wd.payment set state = p_state, paid_at = case when p_state <> 'canceled' then coalesce(paid_at, wd.now()) end where id = p_id;
  if p_state = 'paid' and was in ('started', 'canceled') then perform wd.later('mail_thanks', jsonb_build_object('payment', p_id), 'thanks:' || p_id); end if;
  if p_state = 'disputed' then perform wd.warn_owner('A payment is disputed', 'Someone asked their bank for their money back. Open this payment in Stripe and answer before the date it shows. Payment ' || p_id || '.'); end if; end $$;
create or replace function wd.pay_open(what text) returns jsonb language sql stable as $$ select coalesce(jsonb_agg(id), '[]') from (select id from wd.payment where state = 'started' and case what when 'old' then made_at < wd.now() - interval '24 hours' when 'all' then true else made_at between wd.now() - interval '3 hours' and wd.now() - interval '5 minutes' end order by made_at desc limit 40) q $$;
create or replace function wd.pay_failed() returns void language plpgsql as $$ begin if wd.count_up('failed_pay', 3600) = wd.wall('tell_pays') then perform wd.warn_owner('A jump in failed payments', wd.wall('tell_pays') || ' payments for Open Watershed failed within an hour. Someone may be testing stolen cards. If it goes on, pause joining for a while in your admin area.'); end if; end $$;
create or replace function wd.stripe_seen(p_id text) returns boolean language sql stable as $$ select exists (select from wd.stripe_event where id = p_id) $$;
create or replace function wd.stripe_done(p_id text) returns void language sql as $$ insert into wd.stripe_event values (p_id, wd.now()) on conflict do nothing $$;

/* ---------- PINs. The server makes the code and keeps only a keyed hash. Each try is counted before it is compared ---------- */
create or replace function wd.pin_who(p text) returns bigint language sql stable as $$ select id from wd.member where (inbox = wd.inbox(btrim(p)) or username_key = lower(btrim(p, ' @'))) and state in ('active', 'suspended', 'joining') $$;
-- What people can see (too many, stopped) follows the exact text they typed. The account's own limits hold in silence, so nobody can learn which email belongs to which username.
create or replace function wd.pin_full(k text, by_text boolean) returns text language sql stable as $$ select case when coalesce(sum(tries) filter (where state <> 'used'), 0) >= wd.wall('wrong_day') then 'pins_stopped' when count(*) filter (where made_at > wd.now() - interval '1 hour') >= wd.wall('pins_hour') then 'pins_hour' when count(*) >= wd.wall('pins_day') then 'pins_day' end from wd.pin where case when by_text then typed = k else who = k end and made_at > wd.now() - interval '24 hours' $$;
-- p_new: the email they typed, when somebody new may join with it. p_fake: it is a throwaway address.
create or replace function wd.pin_start(p_use text, p_text text, p_typed text, p_member bigint, p_new text, p_fake boolean, p_browser text, p_code text) returns jsonb language plpgsql as $$ declare m bigint := p_member; k text; e text; no text; full_ boolean; begin
  if p_use = 'in' then m := wd.pin_who(p_text); end if; select email into e from wd.member where id = m;
  if m is null and p_fake then return '{"error": "email_throwaway"}'; end if; if m is null and wd.conf('joining') = 'true' then e := p_new; end if;
  k := coalesce('m:' || m, 'e:' || wd.inbox(e), 'u:' || p_typed); perform pg_advisory_xact_lock(hashtextextended(p_typed, 6)); perform pg_advisory_xact_lock(hashtextextended(k, 7));
  no := wd.pin_full(p_typed, true); if no is not null then return jsonb_build_object('error', no); end if; no := wd.pin_full(k, false); full_ := no is not null; if full_ and p_use <> 'in' then return jsonb_build_object('error', no); end if;
  update wd.pin set state = 'old' where typed = p_typed and use = p_use and state = 'open';
  insert into wd.pin (who, typed, member_id, use, email, code_hash, browser, made_at, ends_at) values (k, p_typed, m, p_use, e, case when full_ then '' else p_code end, p_browser, wd.now(), wd.now() + interval '10 minutes');
  return jsonb_build_object('email', case when not full_ then e end); end $$;
create or replace function wd.pin_try(p_browser text, p_use text, p_code text, p_member bigint) returns jsonb language plpgsql as $$ declare x wd.pin; bad int; mine int; begin
  select * into x from wd.pin where browser = p_browser and use = p_use and state in ('open', 'locked') and (p_use = 'in' or member_id = p_member) order by made_at desc limit 1; if not found or x.ends_at <= wd.now() then return '{"error": "pin_old"}'; end if;
  perform pg_advisory_xact_lock(hashtextextended(x.who, 7)); select * into x from wd.pin where id = x.id; if x.state = 'locked' then return '{"error": "pin_locked", "left": 0}'; end if; if x.state <> 'open' then return '{"error": "pin_old"}'; end if;
  select coalesce(sum(tries), 0), coalesce(sum(tries) filter (where typed = x.typed), 0) into bad, mine from wd.pin where (who = x.who or typed = x.typed) and made_at > wd.now() - interval '24 hours' and state <> 'used'; if mine >= wd.wall('wrong_day') or (bad >= wd.wall('wrong_day') and x.code_hash = p_code and x.email is not null) then return '{"error": "pins_stopped"}'; end if;
  update wd.pin set tries = tries + 1, state = case when tries + 1 >= 5 then 'locked' else state end where id = x.id returning * into x;
  if x.code_hash <> p_code or x.email is null then
    if wd.count_up('wrong_pins', 3600) = wd.wall('tell_pins') then perform wd.warn_owner('Many wrong PINs', 'There were ' || wd.wall('tell_pins') || ' wrong PINs in one hour across the app. Someone may be guessing. The limits hold, and nobody can guess past them.'); end if;
    return jsonb_build_object('error', case when x.state = 'locked' then 'pin_locked' else 'pin_wrong' end, 'left', greatest(0, 5 - x.tries)); end if;
  update wd.pin set state = 'used' where id = x.id; return jsonb_build_object('member', x.member_id::text, 'email', x.email); end $$;

/* ---------- in ---------- */
create or replace function wd.join_step(m wd.member) returns text language sql stable as $$ select case when m.state = 'active' then case when m.founding and not m.letter_seen then 'letter' else 'done' end when m.username is null then 'name' else 'watershed' end $$;
create or replace function wd.sign_in(m bigint, p_session text, p_device text, keep boolean) returns jsonb language plpgsql as $$ declare x wd.member; begin
  select * into x from wd.member where id = m; if x.state not in ('active', 'joining') then return jsonb_build_object('error', 'stopped', 'info', jsonb_build_object('state', x.state, 'why', x.why)); end if;
  insert into wd.session (hash, member_id, joining, device, made_at, seen_at, ends_at) values (p_session, m, x.state = 'joining', left(p_device, 60), wd.now(), wd.now(), wd.now() + case when keep then interval '180 days' else interval '1 day' end);
  return jsonb_build_object('step', wd.join_step(x)); end $$;
-- Somebody new, right after their PIN worked: the only place that makes a member. The walls in front of it are in 015-walls.sql.
create or replace function wd.print(i text) returns text language sql immutable as $$ select encode(sha256(convert_to(i, 'UTF8')), 'hex') $$;
create or replace function wd.join(p_email text, p_house text, p_net text, p_terms text, p_session text, p_device text, keep boolean) returns jsonb language plpgsql as $$ declare i text := wd.inbox(p_email); f text := wd.print(i); m bigint; n int; no text; o wd.shut_out; begin
  select * into o from wd.shut_out where print = f and coalesce(ends_at, 'infinity') > wd.now(); if found then return jsonb_build_object('error', 'stopped', 'info', jsonb_build_object('state', o.how, 'why', o.why, 'until', o.ends_at)); end if;
  perform pg_advisory_xact_lock(hashtextextended(i, 8)); select id into m from wd.member where inbox = i; if found then return wd.sign_in(m, p_session, p_device, keep); end if;
  if wd.conf('joining') <> 'true' then return '{"error": "paused"}'; end if;
  no := wd.join_wall(p_net, p_house, f); if no is not null then return jsonb_build_object('error', no); end if;
  insert into wd.member (state, email, terms, made_at, last_seen) values ('joining', lower(p_email), p_terms, wd.now(), wd.now()) returning id into m;
  n := wd.count_up('new', 3600); if n in (wd.wall('tell_new'), wd.wall('tell_new_again')) then perform wd.warn_owner('Many new people', n || ' people joined within an hour. If you just shared it somewhere, wonderful. If not, someone may be making fake accounts: pause joining for a while in your admin area.'); end if;
  return wd.sign_in(m, p_session, p_device, keep); end $$;

create or replace function wd.api_joining(me bigint, p jsonb) returns jsonb language sql stable as $$ select jsonb_build_object('step', wd.join_step(m), 'name', m.username, 'emoji', m.emoji) from wd.member m where id = me $$;
create or replace function wd.api_join_name(me bigint, p jsonb) returns jsonb language plpgsql as $$ begin
  if not exists (select from wd.member where id = me and state = 'joining') then perform wd.no('gone'); end if;
  if lower(p->>'name') is distinct from (select username_key from wd.member where id = me) then perform wd.name_ok(p->>'name'); end if;
  begin update wd.member set username = p->>'name', emoji = p->>'emoji' where id = me; exception when unique_violation then perform wd.no('name_taken'); end; return '{}'; end $$;
create or replace function wd.api_where(me bigint, p jsonb) returns jsonb language plpgsql stable as $$ declare w int; begin perform wd.spot_check((p->>'lat')::float8, (p->>'lng')::float8); w := wd.watershed_at((p->>'lat')::float8, (p->>'lng')::float8); if w is null then perform wd.no('in_the_sea'); end if; return wd.shed(w); end $$;
create or replace function wd.api_join_done(me bigint, p jsonb) returns jsonb language plpgsql as $$ declare m wd.member; begin
  select * into m from wd.member where id = me for update; if m.state = 'active' then return jsonb_build_object('step', wd.join_step(m)); end if;
  if m.username is null or not exists (select from wd.watershed where id = (p->>'watershed')::int) then perform wd.no('gone'); end if;
  update wd.member set state = 'active', watershed_id = (p->>'watershed')::int, founding = wd.conf('founder_welcome') = 'true', joined_at = wd.now(), last_seen = wd.now() where id = me returning * into m;
  update wd.session set joining = false where member_id = me; perform wd.later('list_add', jsonb_build_object('email', m.email), 'list:' || me); return jsonb_build_object('step', wd.join_step(m)); end $$;
create or replace function wd.api_letter(me bigint, p jsonb) returns jsonb language sql stable as $$ select jsonb_build_object('letter', value) from wd.config where key = 'letter' $$;
create or replace function wd.api_letter_seen(me bigint, p jsonb) returns jsonb language sql as $$ update wd.member set letter_seen = true where id = me returning '{}'::jsonb $$;

/* ---------- work for later: each piece is taken by one worker only, and tried again later if it fails ---------- */
create or replace function wd.take_jobs() returns jsonb language sql as $$ with x as (update wd.job set tries = tries + 1, next_at = wd.now() + least(interval '6 hours', interval '2 minutes' * power(2, least(tries, 10))) where id in (select id from wd.job where done_at is null and next_at <= wd.now() order by next_at limit 20 for update skip locked) returning *) select coalesce(jsonb_agg(jsonb_build_object('id', id::text, 'kind', kind, 'data', data, 'tries', tries)), '[]') from x $$;
create or replace function wd.job_done(j bigint) returns void language sql as $$ update wd.job set done_at = wd.now(), data = '{}' where id = j $$;
create or replace function wd.mail_trouble() returns void language plpgsql as $$ begin if wd.count_up('mail_trouble', 3600) = 3 then insert into wd.alert (kind, body, at) values ('Emails are not going out', 'PINs may not be arriving. Check Brevo: its status page, the daily limit of your plan, and the setting called blocking of unknown IP addresses.', wd.now()); end if; end $$;
