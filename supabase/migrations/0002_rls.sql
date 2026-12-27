-- Row Level Security for Supabase (NOT applied in the PGlite prototype, which checks
-- permissions in server code instead). Apply after 0001 when moving to Supabase.
-- Writes go through the server (service role), so policies below cover reads only.

alter table app_user add column if not exists auth_user_id uuid unique;  -- = auth.users.id

create or replace function current_app_user() returns app_user
language sql stable security definer set search_path = public as $$
  select * from app_user where auth_user_id = auth.uid()
$$;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from current_app_user()), false)
$$;

-- participants the current user may see: self, or students in a course they teach
create or replace function visible_participants() returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from participant p where p.user_id = (select id from current_app_user())
  union
  select e.participant_id
  from enrollment e
  join course_instructor ci on ci.course_id = e.course_id
  where ci.user_id = (select id from current_app_user())
$$;

create or replace function taught_courses() returns setof int
language sql stable security definer set search_path = public as $$
  select course_id from course_instructor where user_id = (select id from current_app_user())
$$;

-- rounds the current user may see: own rounds, or rounds of a game they teach, played by their own students
create or replace function visible_attempts() returns setof uuid
language sql stable security definer set search_path = public as $$
  select a.id from attempt a join participant p on p.id = a.participant_id where p.user_id = (select id from current_app_user())
  union
  select a.id
  from attempt a
  join activity ac on ac.id = a.activity_id
  join enrollment e on e.participant_id = a.participant_id
  join course c on c.id = e.course_id and c.game_id = ac.game_id
  where c.id in (select taught_courses())
$$;

alter table participant        enable row level security;
alter table attempt            enable row level security;
alter table event              enable row level security;
alter table topic_result       enable row level security;
alter table competency_result  enable row level security;
alter table attempt_result     enable row level security;
alter table app_user           enable row level security;
alter table enrollment         enable row level security;
alter table ingest_log         enable row level security;

create policy participant_read on participant for select
  using (id in (select visible_participants()));

create policy attempt_read on attempt for select
  using (id in (select visible_attempts()));

create policy event_read on event for select
  using (attempt_id in (select id from attempt));   -- inherits attempt_read; staff check a round through the server, which hides codes

create policy topic_result_read on topic_result for select
  using (attempt_id in (select id from attempt));

create policy competency_result_read on competency_result for select
  using (attempt_id in (select id from attempt));

create policy attempt_result_read on attempt_result for select
  using (attempt_id in (select id from attempt));

-- names: yourself, your students (instructors), everyone (admin)
create policy app_user_read on app_user for select
  using (
    is_admin()
    or auth_user_id = auth.uid()
    or id in (select p.user_id from participant p where p.id in (select visible_participants()))
  );

-- nobody needs the login e-mail of someone else in a browser
revoke select on app_user from anon, authenticated;
grant select (id, student_code, display_name, role, can_edit_framework) on app_user to authenticated;

create policy enrollment_read on enrollment for select
  using (course_id in (select taught_courses())
    or participant_id in (select id from participant where user_id = (select id from current_app_user())));

create policy ingest_log_admin on ingest_log for select using (is_admin());

-- Cohort averages for students are served by the server (n >= 5 rule), never by
-- direct table access, so students cannot read other students' rows.
