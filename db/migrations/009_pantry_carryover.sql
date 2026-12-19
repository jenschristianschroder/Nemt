-- Suggestions are personal. Only reviewed amounts are shared with the household.
alter table accounts add column carryover boolean not null default false;
