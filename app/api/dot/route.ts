import { z } from 'zod'
import {
  appOrigin,
  authorizeRequest,
  checkChatGPT,
  requestsShopping,
  returnToChatGPT,
} from '../../../lib/dinner-oauth'
import { allow, db, fail, hash, identity, json, random, trusted } from '../../../lib/server'

const handle = z.string().max(80)
const command = z.union([
  z.strictObject({ action: z.enum(['status', 'revoke']), handle }),
  z.strictObject({ action: z.enum(['approve', 'deny']), handle, request: z.string().max(6000) }),
])

// Only a signed-in Nemt user can consent or manage their own connection.
export async function POST(request: Request) {
  try {
    const origin = appOrigin(request.headers.get('host'))
    if (!trusted(request, 8192) || request.headers.get('origin') !== origin)
      return fail('Ingen adgang.', 403)
    const user = await identity()
    if (!user) return fail('Log ind først.', 401)
    const parsed = command.safeParse(await request.json().catch(() => null))
    if (!parsed.success || parsed.data.handle !== user.handle) return fail('Tjek dit login.', 403)
    const ids = [user.id, user.household]
    const cmd = parsed.data
    if (cmd.action === 'revoke') {
      await db.query('delete from dinner_access where account=$1 and household=$2', ids)
      return json({ active: false })
    }
    if ('request' in cmd) {
      const auth = authorizeRequest(origin, cmd.request)
      if (!auth) return fail('Ugyldig anmodning. Start igen i ChatGPT.', 400)
      if (cmd.action === 'deny') return json({ redirect: returnToChatGPT(origin, auth.state) })
      if (!(await allow('dot-consent:' + user.id, 12, 3600)))
        return fail('Vent lidt, før du prøver igen.', 429)
      if (!(await checkChatGPT())) return fail('Kunne ikke bekræfte ChatGPT. Prøv igen senere.')
      const code = 'nemt_code_' + random()
      // One row per login. Reconnecting invalidates the previous grant and
      // revocation also cancels a code that has not yet been exchanged.
      await db.query(
        `insert into dinner_access(account,household,digest,expires,resource,code_challenge,offline,shopping)
         values($1,$2,$3,now()+interval '2 minutes',$4,$5,$6,$7)
         on conflict(account) do update set digest=excluded.digest,household=excluded.household,
           expires=excluded.expires,resource=excluded.resource,code_challenge=excluded.code_challenge,
           shopping=excluded.shopping,offline=excluded.offline,access_expires=null,refresh_digest=null,previous_refresh=null,
           last_read=null,last_change_check=null`,
        [
          ...ids,
          hash(code),
          auth.resource,
          auth.code_challenge,
          auth.scope.includes('offline_access'),
          requestsShopping(auth.scope),
        ],
      )
      return json({ redirect: returnToChatGPT(origin, auth.state, code) })
    }
    const result = await db.query(
      `select expires,shopping,last_read as "lastRead",last_change_check as "lastChangeCheck",code_challenge is not null as pending
       from dinner_access where account=$1 and household=$2 and resource=$3 and expires>now()`,
      [...ids, origin + '/api/mcp'],
    )
    return json(result.rowCount ? { active: true, ...result.rows[0] } : { active: false })
  } catch {
    return fail('Kunne ikke bekræfte forbindelsen. Prøv igen.')
  }
}
