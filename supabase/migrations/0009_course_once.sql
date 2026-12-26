-- One row per section and term, so the same section cannot be created twice.
create unique index course_section_idx on course (code, section, term);
