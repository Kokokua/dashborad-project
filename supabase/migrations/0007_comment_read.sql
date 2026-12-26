-- When the learner pressed "อ่านแล้ว"; null = still new.
alter table comment add column read_at timestamptz;
