-- Optional personal credential for get_dinner only. Never save a bearer
-- token, a session cookie or a copy of the dinner plan in this table.
create table dinner_access (
  account uuid primary key references accounts on delete cascade,
  household uuid not null references households on delete cascade,
  digest text not null unique,
  expires timestamptz not null,
  last_read timestamptz
);
