-- The score a student needs to pass a learning outcome. Each course sets its own; 60 is the same line as "ควรติดตาม".
alter table learning_outcome add column pass_mark int not null default 60 check (pass_mark between 1 and 100);
