-- a name that B gave a watershed in the admin area stays, also when a newer map comes
alter table wd.watershed add column own_name boolean not null default false;
