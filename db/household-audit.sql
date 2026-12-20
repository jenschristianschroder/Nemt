-- Read-only. Run before expansion and again before activation. Never export
-- the results to CI. No names, usernames, credentials or plan data are returned.
with links as (
  select a.household, a.person_id,
    h.data->'people'->a.person_id->>'type' as profile_type,
    count(*) over (partition by a.household, a.person_id) as linked
  from accounts a join households h on a.household=h.id
), summary as (
  select household, count(*) as logins,
    count(*) filter (where person_id is null) as unassigned,
    count(*) filter (where person_id is not null and linked>1) as conflicting,
    count(*) filter (where person_id is not null and
      coalesce(profile_type, '') not in ('home','guest')) as invalid,
    count(*) filter (where linked=1 and profile_type='guest') as retained_guests
  from links
  group by household
)
-- Activation preserves unique regular-guest links. All other logins need
-- distinct residents, and every plan needs at least one resident of any ID.
select household, logins, unassigned, conflicting, invalid, residents,
  greatest(0, greatest(1, logins - retained_guests) - residents) as residents_needed
from summary join households h on h.id=household
cross join lateral (
  select count(*) as residents
  from jsonb_each(case when jsonb_typeof(h.data->'people')='object'
    then h.data->'people' else '{}'::jsonb end)
  where value->>'type'='home'
) roster
where logins>1 or unassigned>0 or invalid>0 or residents=0
order by household;
