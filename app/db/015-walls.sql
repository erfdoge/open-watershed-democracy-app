-- The walls against machines and made up people. This copy starts with none that would stop anybody, so choose your own before strangers can join.
-- how often everything may be done: a minute, an hour, a day. what is the name of a door in 099-doors.sql, or what the server counts: search it for wd.slow
create or replace function wd.how_often(what text) returns int[] language sql immutable as $$ select array[600, null, null] $$;
update wd.door d set (a_minute, an_hour, a_day) = (select l[1], l[2], l[3] from wd.how_often(d.name) l);
-- how many it takes. k says of what: search the other files for wd.wall
create or replace function wd.wall(k text) returns int language sql immutable as $$ select 10 $$;
-- Somebody new, right before they become a member. Answer with the code of a refusal in src/words.ts to keep them out.
create or replace function wd.join_wall(p_net text, p_house text, p_print text) returns text language sql immutable as $$ select null::text $$;
-- names that nobody may take
create or replace function wd.name_trick(k text) returns boolean language sql immutable as $$ select k in ('admin', 'moderator', 'support') $$;
