-- Who may knock on each door. How often is in 015-walls.sql.
delete from wd.door;
insert into wd.door (name, who, a_minute, an_hour, a_day) select name, who, l[1], l[2], l[3] from (values
 ('joining', 'join'), ('join_name', 'join'), ('where', 'join'), ('join_done', 'join'), ('letter', 'in'), ('letter_seen', 'in'),
 ('me', 'in'), ('quiet', 'in'), ('feed', 'in'), ('feed_new', 'in'), ('seen_place', 'in'), ('post', 'in'), ('post_one', 'in'), ('post_delete', 'in'), ('vote', 'in'),
 ('comments', 'in'), ('comment', 'in'), ('comment_delete', 'in'), ('comment_vote', 'in'), ('profile', 'in'), ('profile_posts', 'in'), ('follow', 'in'), ('following', 'in'), ('block', 'in'), ('blocked', 'in'), ('search', 'in'),
 ('map', 'in'), ('closest', 'in'), ('tribe_card', 'in'), ('tribe_start', 'in'), ('tribe_apply', 'in'), ('tribe_cancel', 'in'), ('tribe_yes', 'in'), ('tribe_leave', 'in'), ('leads_as', 'in'), ('tribe', 'in'), ('tribe_edit', 'in'), ('voting', 'in'), ('ballot', 'in'), ('renew', 'in'),
 ('concern', 'in'), ('stay', 'in'), ('may_remove', 'in'), ('invite', 'in'), ('link_make', 'in'), ('link_off', 'in'), ('link_look', 'any'), ('link_use', 'in'), ('tribe_reviews', 'in'), ('tribe_judge', 'in'), ('tribe_post_remove', 'in'),
 ('gather', 'in'), ('going', 'in'), ('gathering_spot', 'in'), ('gathering_out', 'in'), ('gathering_edit', 'in'), ('gathering_cancel', 'in'), ('gathering_decided', 'in'), ('next_gathering', 'in'),
 ('market', 'in'), ('market_list', 'in'), ('item', 'in'), ('item_new', 'in'), ('item_edit', 'in'), ('item_end', 'in'), ('my_items', 'in'), ('item_keep', 'in'), ('currency', 'in'),
 ('chats', 'in'), ('chat', 'in'), ('chat_new', 'in'), ('chat_with', 'in'), ('message', 'in'), ('message_delete', 'in'), ('chat_set', 'in'), ('group_new', 'in'), ('group_edit', 'in'),
 ('flag', 'in'), ('notices', 'in'), ('phone_on', 'in'), ('phone_off', 'in'), ('settings', 'in'), ('settings_save', 'in'), ('device_out', 'in'), ('out', 'join'), ('my_data', 'in'),
 ('admin', 'admin'), ('admin_judge', 'admin'), ('admin_find', 'admin'), ('admin_person', 'admin'), ('admin_name', 'admin'), ('admin_set', 'admin'), ('admin_done', 'admin'), ('admin_reviewer', 'admin'), ('admin_all_out', 'admin')) d(name, who), wd.how_often(name) l;
do $$ begin if exists (select from wd.door where a_minute is null) then raise exception 'a door without a limit: %', (select string_agg(name, ', ') from wd.door where a_minute is null); end if; end $$;
