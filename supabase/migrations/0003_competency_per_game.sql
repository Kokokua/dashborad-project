-- Each game has its own skill set (D-28, R-28): a scam-awareness game and an anaesthesia game
-- share no skills. Skill codes are unique within a game, not across games.
alter table competency add column game_id text references game(id) on delete cascade;
alter table competency drop constraint competency_code_key;
create unique index competency_game_code_idx on competency (game_id, code);
-- Runs before any seed, so the table is empty here. On a database that already has skills,
-- backfill game_id first (e.g. update competency set game_id = 'anest_sim').
alter table competency alter column game_id set not null;
