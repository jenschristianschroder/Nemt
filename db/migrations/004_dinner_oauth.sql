-- A personal grant is pending while code_challenge is present. Its digest
-- first holds the single-use code hash and then the current access-token hash.
-- Older manual credentials have no resource and cannot authenticate.
alter table dinner_access
  add column resource text,
  add column code_challenge text,
  add column access_expires timestamptz,
  add column refresh_digest text unique,
  add column previous_refresh text unique,
  add column offline boolean not null default false;
