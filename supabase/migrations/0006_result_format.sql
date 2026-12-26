-- Each section chooses how a round's result is shown: letter grade, satisfactory/unsatisfactory, or the score only.
-- pass_mark is the lowest total score that counts as S.
alter table course add column result_format text not null default 'grade' check (result_format in ('grade', 'su', 'score'));
alter table course add column pass_mark int not null default 60 check (pass_mark between 1 and 100);
