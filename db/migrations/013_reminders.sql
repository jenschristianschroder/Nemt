-- One stable application-server identity per database. Never return the private
-- key, subscription keys, or device list in a family snapshot.
create table push_identity (
  singleton boolean primary key default true check(singleton),
  public_key text not null,
  private_key text not null
);
create table push_devices (
  id uuid primary key default gen_random_uuid(),
  session_digest text not null unique references sessions(digest) on delete cascade,
  membership_id uuid not null,
  person_id text not null,
  endpoint text not null unique,
  keys jsonb not null,
  created_at timestamptz not null default now()
);
create table push_jobs (
  id uuid primary key default gen_random_uuid(),
  device uuid not null references push_devices on delete cascade,
  fingerprint text not null,
  due timestamptz not null,
  expires timestamptz not null,
  queued_at timestamptz,
  sent_at timestamptz,
  unique(device,fingerprint)
);
create index push_cleanup on push_jobs(expires);
revoke all on push_identity, push_devices, push_jobs from public;
