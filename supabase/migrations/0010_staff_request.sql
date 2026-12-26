-- What an instructor asks staff to do. Not a chat: one message, a status, and at most one answer.
create table staff_request (
  id          serial primary key,
  user_id     int  not null references app_user(id) on delete cascade,
  course_id   int  references course(id) on delete set null,
  body        text not null check (char_length(body) between 1 and 1000),
  status      text not null default 'waiting' check (status in ('waiting', 'doing', 'done')),
  answer      text check (char_length(answer) <= 1000),
  handled_by  int  references app_user(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz
);
alter table staff_request enable row level security;
