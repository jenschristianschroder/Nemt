-- Expansion only. The previous application can still register logins, set
-- profiles and issue three-column invitations until activation.
alter table accounts
  alter column household drop not null,
  add column membership_id uuid not null default gen_random_uuid(),
  add column is_owner boolean not null default false,
  add column owner_vote uuid references accounts(id) on delete set null,
  add column preferences jsonb not null default '{}';

alter table invitations
  add column id uuid not null default gen_random_uuid() unique,
  add column person_id text,
  add column is_owner boolean,
  add column issuer uuid references accounts(id) on delete cascade;

-- No creator history exists. Only a sole login is unambiguous. Recheck at activation.
update accounts set is_owner=true
where household in (select household from accounts group by household having count(*)=1);
