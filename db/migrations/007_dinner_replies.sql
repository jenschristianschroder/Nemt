-- A grant may answer for one explicitly approved profile. Existing grants
-- remain read-only. Keep only the digest of the latest short-lived preview.
alter table dinner_access
  add column reply_person text,
  add column reply_digest text,
  add column reply_expires timestamptz,
  add column last_reply timestamptz;
