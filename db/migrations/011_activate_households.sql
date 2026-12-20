-- Serialize cutover with registrations, profile edits and old invitation issuance.
lock table households, accounts, invitations, dinner_access in share row exclusive mode;
update accounts a set is_owner=(
  select count(*)=1 from accounts b where b.household=a.household
) where a.household is not null;

-- Ambiguous links need explicit reassignment. Keep all profiles, meals and history.
update accounts a set person_id=null
where person_id is not null and (
  exists (select 1 from accounts b where a.household=b.household
    and a.person_id=b.person_id and a.id<>b.id)
  or not exists (select 1 from households h where h.id=a.household
    and h.data->'people'->a.person_id->>'type' in ('home','guest'))
);
update dinner_access k set reply_person=null,reply_digest=null,reply_expires=null
from accounts a where a.id=k.account and a.person_id is distinct from k.reply_person;
create unique index account_profile on accounts(household,person_id);

-- Codes issued before roles existed cannot identify a recipient profile.
delete from invitations where person_id is null or issuer is null or is_owner is null;
alter table invitations
  alter column person_id set not null,
  alter column is_owner set not null,
  alter column issuer set not null,
  add unique(household,person_id);
