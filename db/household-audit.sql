-- Read-only. Run before expansion and again before activation. Never export
-- the results to CI. No names, usernames, credentials or plan data are returned.
with links as (
  select a.household, a.person_id,
    h.data->'people'->a.person_id->>'type' as profile_type,
    count(*) over (partition by a.household, a.person_id) as linked
  from accounts a join households h on a.household=h.id
)
select household, count(*) as logins,
  count(*) filter (where person_id is null) as unassigned,
  count(*) filter (where person_id is not null and linked>1) as conflicting,
  count(*) filter (where person_id is not null and
    coalesce(profile_type, '') not in ('home','guest')) as invalid
from links
group by household
having count(*)>1 or bool_or(person_id is null or coalesce(profile_type,'') not in ('home','guest'))
order by household;
