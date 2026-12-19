-- User preferences and write permission are independent of shopping read access.
alter table accounts add column reorders boolean not null default false;
alter table dinner_access
  add column shopping_write boolean not null default false,
  add column shopping_digest text,
  add column shopping_expires timestamptz,
  add column last_addition timestamptz;

-- A receipt contains no item text. It only recognizes a retry of the same
-- confirmed batch by the same account, even after an access token refresh.
create table shopping_receipts (
  digest text primary key,
  account uuid not null references accounts on delete cascade,
  expires timestamptz not null default now() + interval '1 day'
);
create index shopping_receipts_expiry on shopping_receipts(expires);
