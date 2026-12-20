-- A login may have one personal, single-use recovery code. Existing logins opt in.
alter table accounts add column recovery_digest text;
