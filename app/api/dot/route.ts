import { z } from 'zod'
import {
  appOrigin,
  authorizeRequest,
  checkChatGPT,
  requestsShopping,
  requestsWrite,
  requestsReply,
  returnToChatGPT,
} from '../../../lib/dinner-oauth'
import { allow, db, fail, hash, identity, json, random, trusted } from '../../../lib/server'

const handle = z.string().max(80)
const command = z.union([
  z.strictObject({ action: z.enum(['status', 'revoke', 'stopReplies', 'stopShoppingWrite']), handle }),
  z.strictObject({
    action: z.enum(['approve', 'deny']),
    handle,
    request: z.string().max(6000),
    replyAs: z.string().min(1).max(60).optional(),
    shoppingWrite: z.boolean().optional(),
  }),
])

// Only a signed-in Nemt user can consent or manage their own connection.
export async function POST(request: Request) {
  try {
    const origin = appOrigin(request.headers.get('host'))
    if (!trusted(request, 8192) || request.headers.get('origin') !== origin)
      return fail('Ingen adgang.', 403)
    const user = await identity()
    if (!user) return fail('Log ind først.', 401)
    if (!user.connections) return fail('Forbindelser er slået fra for husstanden.', 403)
    const parsed = command.safeParse(await request.json().catch(() => null))
    if (!parsed.success || parsed.data.handle !== user.handle) return fail('Tjek dit login.', 403)
    const ids = [user.id, user.household]
    const cmd = parsed.data
    if (cmd.action === 'revoke') {
      await db.query('delete from dinner_access where account=$1 and household=$2', ids)
      return json({ active: false })
    }
    if (cmd.action === 'stopReplies') {
      await db.query(
        'update dinner_access set reply_person=null,reply_digest=null,reply_expires=null where account=$1 and household=$2',
        ids,
      )
    }
    if (cmd.action === 'stopShoppingWrite') {
      await db.query(
        'update dinner_access set shopping_write=false,shopping_digest=null,shopping_expires=null where account=$1 and household=$2',
        ids,
      )
    }
    if ('request' in cmd) {
      const auth = authorizeRequest(origin, cmd.request)
      if (!auth) return fail('Ugyldig anmodning. Start igen i ChatGPT.', 400)
      if (cmd.action === 'deny') return json({ redirect: returnToChatGPT(origin, auth.state) })
      if (cmd.replyAs && !requestsReply(auth.scope))
        return fail('Adgang til svar er ikke anmodet.', 400)
      if (cmd.shoppingWrite && !requestsWrite(auth.scope))
        return fail('Der er ikke bedt om adgang til at tilføje varer.', 400)
      if (!(await allow('dot-consent:' + user.id, 12, 3600)))
        return fail('Vent lidt, før du prøver igen.', 429)
      if (!(await checkChatGPT())) return fail('Kunne ikke bekræfte ChatGPT. Prøv igen senere.')
      const code = 'nemt_code_' + random()
      // One row per login. Reconnecting invalidates the previous grant and
      // revocation also cancels a code that has not yet been exchanged.
      const approved = await db.query(
        `insert into dinner_access(account,household,digest,expires,resource,code_challenge,offline,shopping,reply_person,shopping_write)
         select a.id,h.id,$3,now()+interval '2 minutes',$4,$5,$6,$7,$8,$9
         from accounts a join households h on h.id=a.household join sessions s on s.account=a.id
         where a.id=$1 and h.id=$2 and s.digest=$10 and s.expires>now()
         and (h.data->'settings'->>'allowConnections') is distinct from 'false'
         and ($8::text is null or
           (a.person_id=$8 and h.data->'people'->a.person_id->>'type' in ('home','guest')))
         for share of h,a,s
         on conflict(account) do update set digest=excluded.digest,household=excluded.household,
           expires=excluded.expires,resource=excluded.resource,code_challenge=excluded.code_challenge,
           shopping=excluded.shopping,offline=excluded.offline,access_expires=null,refresh_digest=null,previous_refresh=null,
           last_read=null,last_change_check=null,reply_person=excluded.reply_person,
           shopping_write=excluded.shopping_write,shopping_digest=null,shopping_expires=null,last_addition=null,
           reply_digest=null,reply_expires=null,last_reply=null`,
        [
          ...ids,
          hash(code),
          auth.resource,
          auth.code_challenge,
          auth.scope.includes('offline_access'),
          requestsShopping(auth.scope),
          cmd.replyAs ?? null,
          cmd.shoppingWrite === true,
          user.sessionDigest,
        ],
      )
      if (!approved.rowCount) return fail('Din profil er ændret. Genindlæs siden, og prøv igen.', 409)
      return json({ redirect: returnToChatGPT(origin, auth.state, code) })
    }
    const result = await db.query(
      `select expires,shopping,last_read as "lastRead",last_change_check as "lastChangeCheck",code_challenge is not null as pending,
        reply_person is not null as replies,last_reply as "lastReply",
        shopping_write as "shoppingWrite",last_addition as "lastAddition",
        case when a.person_id=k.reply_person and h.data->'people'->a.person_id->>'type' in ('home','guest')
          then h.data->'people'->a.person_id->>'name' end as "replyName"
       from dinner_access k join accounts a on a.id=k.account and a.household=k.household
       join households h on h.id=k.household
       where k.account=$1 and k.household=$2 and resource=$3 and expires>now()`,
      [...ids, origin + '/api/mcp'],
    )
    return json(result.rowCount ? { active: true, ...result.rows[0] } : { active: false })
  } catch {
    return fail('Kunne ikke bekræfte forbindelsen. Prøv igen.')
  }
}
