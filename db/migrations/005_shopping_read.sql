-- Existing dinner-only connections must opt in on a new OAuth consent.
alter table dinner_access add column shopping boolean not null default false;
