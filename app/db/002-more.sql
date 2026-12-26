-- the doors of the server: who may knock, and how often
create table wd.door (name text primary key, who text not null check (who in ('any', 'join', 'in', 'admin')), a_minute int, an_hour int, a_day int);
-- who may not come back: for 30 days after being kicked out, for good after a ban. Only a fingerprint of their inbox is kept.
create table wd.shut_out (print text primary key, how text not null check (how in ('kicked', 'banned')), why text not null, ends_at timestamptz);
create table wd.alert (id bigint primary key default wd.rid(), kind text not null, body text not null, at timestamptz not null default wd.now(), done_at timestamptz);
create index on wd.placement (post_id);
create index on wd.application (member_id);
create index on wd.invite (member_id);
create index on wd.gathering (lat, lng) where canceled_at is null;
create index on wd.old_username (key);
do $$ declare t text; begin foreach t in array array['door', 'shut_out', 'alert'] loop execute format('alter table wd.%I enable row level security', t); execute format('create policy only_our_server on wd.%I to wd_server using (true) with check (true)', t); end loop; end $$;
alter table wd.member add column restored boolean not null default false;
alter table wd.tribe add column restored boolean not null default false;
alter table wd.chat add column restored boolean not null default false;
alter table wd.item add column seller_ok boolean not null default true;
-- a message someone wrote to a person who blocked them. Only its writer ever sees it, so nobody learns they were blocked.
alter table wd.message add column alone boolean not null default false;
create index item_map on wd.item (lat, lng) where state = 'up' and seller_ok;
create index item_new on wd.item (made_at desc, id desc) where state = 'up' and seller_ok;
alter table wd.pin add column typed text not null default '';
create index on wd.pin (typed, made_at);
create index on wd.pin (browser, use) where state in ('open', 'locked');
-- who chose the name that people see: a flag about a name is about them, not about whoever started it
alter table wd.tribe add column named_by bigint references wd.member;
alter table wd.chat add column named_by bigint references wd.member;
