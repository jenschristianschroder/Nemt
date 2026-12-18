import { z } from 'zod'
import { allow, db, fail, hash, identity, json, random, trusted } from '../../../lib/server'

const command = z.strictObject({
  action: z.enum(['status', 'create', 'revoke']),
  handle: z.string().max(80),
})

// Access management uses a signed-in Nemt session. A dinner token cannot
// manage itself, select a profile, or request the family's sync document.
export async function POST(request: Request) {
  if (!trusted(request, 2048)) return fail('Ingen adgang.', 403)
  try {
    const user = await identity()
    if (!user) return fail('Log ind først.', 401)
    const parsed = command.safeParse(await request.json().catch(() => null))
    if (!parsed.success || parsed.data.handle !== user.handle) return fail('Tjek dit login.', 403)
    const ids = [user.id, user.household]
    if (parsed.data.action === 'revoke') {
      await db.query('delete from dinner_access where account=$1 and household=$2', ids)
      return json({ active: false })
    }
    if (parsed.data.action === 'create') {
      if (!(await allow('dot-create:' + user.id, 10, 3600)))
        return fail('Vent lidt, før du laver en ny nøgle.', 429)
      const key = 'nemt_dinner_' + random()
      const result = await db.query(
        `insert into dinner_access(account,household,digest,expires)
         values($1,$2,$3,now()+interval '90 days')
         on conflict(account) do update set digest=excluded.digest,household=excluded.household,
           expires=excluded.expires,last_read=null
         where dinner_access.expires<=now() or dinner_access.household<>excluded.household
         returning expires`,
        [...ids, hash(key)],
      )
      if (!result.rowCount)
        return fail('Du har allerede en nøgle. Tjek status, før du laver en ny.', 409)
      return json({ active: true, key, expires: result.rows[0].expires })
    }
    const result = await db.query(
      'select expires,last_read as "lastRead" from dinner_access where account=$1 and household=$2 and expires>now()',
      ids,
    )
    return json(result.rowCount ? { active: true, ...result.rows[0] } : { active: false })
  } catch {
    return fail('Adgangen til Dot kunne ikke opdateres. Tjek forbindelsen.')
  }
}
