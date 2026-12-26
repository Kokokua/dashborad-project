-- Who changed the scoring criteria of a game, why, and every value before and after. Rows are only added, never edited.
create table criteria_change (
  id          serial primary key,
  game_id     text not null references game(id) on delete cascade,
  user_id     int  not null references app_user(id),
  reason      text not null check (char_length(reason) between 1 and 300),
  changes     jsonb not null,                    -- [{ "what": "NPO time · max", "from": "3", "to": "2" }]
  changed_at  timestamptz not null default now()
);
create index criteria_change_game_idx on criteria_change (game_id, changed_at desc);
alter table criteria_change enable row level security;
