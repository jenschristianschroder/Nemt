-- Server-owned dates and timestamps only. No reply or calendar history.
alter table households add column dinner_changes jsonb not null default '{}';
alter table dinner_access add column last_change_check timestamptz;
