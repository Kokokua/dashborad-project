-- On Supabase a table of schema public without row level security can be read and written with the public key,
-- so a student could make themselves the instructor of a section. The app reads and writes these through the server,
-- so they stay closed: no policy = nobody gets in directly. Checked by `pnpm check:rls`.
alter table game              enable row level security;
alter table phase             enable row level security;
alter table topic             enable row level security;
alter table competency        enable row level security;
alter table topic_competency  enable row level security;
alter table grade_scale       enable row level security;
alter table activity          enable row level security;
alter table course            enable row level security;
alter table course_instructor enable row level security;
