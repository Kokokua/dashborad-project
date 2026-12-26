-- Course version: learning outcomes proposed by the game team and confirmed by the instructor, and comments to a learner.

-- course_id is null  = a draft that came with the game template; it is never used in a score.
-- course_id is set   = an outcome of that course, confirmed (or written) by one of its instructors.
create table learning_outcome (
  id            serial primary key,
  game_id       text not null references game(id) on delete cascade,
  course_id     int  references course(id) on delete cascade,
  from_id       int  references learning_outcome(id) on delete set null,  -- the draft it was confirmed from
  name          text not null check (char_length(name) between 1 and 300),
  sort          int  not null default 0,
  confirmed_by  int  references app_user(id),
  confirmed_at  timestamptz
);
create index learning_outcome_course_idx on learning_outcome (course_id);
create unique index learning_outcome_once_idx on learning_outcome (course_id, from_id);  -- a draft is confirmed once per course

create table outcome_topic (
  outcome_id  int not null references learning_outcome(id) on delete cascade,
  topic_id    int not null references topic(id) on delete cascade,
  primary key (outcome_id, topic_id)
);

create table comment (
  id              serial primary key,
  course_id       int  not null references course(id) on delete cascade,
  participant_id  uuid not null references participant(id) on delete cascade,
  author_id       int  not null references app_user(id),
  body            text not null check (char_length(body) between 1 and 1000),
  created_at      timestamptz not null default now()
);
create index comment_reader_idx on comment (participant_id, course_id);

-- On Supabase these tables stay closed until their policies are written; the demo checks access in code.
alter table learning_outcome enable row level security;
alter table outcome_topic    enable row level security;
alter table comment          enable row level security;
