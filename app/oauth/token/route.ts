import {
  appOrigin,
  callback,
  clientId,
  form,
  pkce,
  grantedScopes,
  requestsShopping,
  requestsWrite,
  requestsReply,
  validScopes,
} from '../../../lib/dinner-oauth'
import { db, hash, json, random } from '../../../lib/server'

const bad = (error: string, status = 400) => json({ error }, status)
const membership = `and resource=$2 and expires>now()
  and exists(select 1 from accounts a join households h on h.id=a.household where h.data->'settings'->>'allowConnections' is distinct from 'false' and a.id=k.account and a.household=k.household)`

export async function POST(request: Request) {
  try {
    const fields = await form(request)
    if (!fields) return bad('invalid_request')
    if (
      fields.client_id !== clientId ||
      fields.client_secret ||
      fields.client_assertion ||
      request.headers.has('authorization')
    )
      return bad('invalid_client')
    const resource = appOrigin(request.headers.get('host')) + '/api/mcp'
    if (fields.resource !== undefined && fields.resource !== resource) return bad('invalid_target')

    const access = 'nemt_dinner_' + random()
    const refresh = 'nemt_refresh_' + random()
    let row
    if (fields.grant_type === 'authorization_code') {
      if (!fields.resource) return bad('invalid_target')
      if (
        fields.redirect_uri !== callback ||
        !/^nemt_code_[\w-]{43}$/.test(fields.code || '') ||
        !/^[a-zA-Z0-9._~-]{43,128}$/.test(fields.code_verifier || '')
      )
        return bad('invalid_grant')
      // Compare and consume the bound code in a single update. There is no
      // interval in which a concurrent request can exchange the same code.
      const result = await db.query(
        `update dinner_access k set digest=$3, code_challenge=null, access_expires=now()+interval '1 hour',
          refresh_digest=case when offline then $4::text end,
          expires=now()+case when offline then interval '90 days' else interval '1 hour' end
         where digest=$1 and code_challenge=$5 ${membership}
         returning offline,shopping,shopping_write,reply_person,3600 as seconds`,
        [hash(fields.code), resource, hash(access), hash(refresh), pkce(fields.code_verifier)],
      )
      row = result.rows[0]
    } else if (fields.grant_type === 'refresh_token') {
      if (!/^nemt_refresh_[\w-]{43}$/.test(fields.refresh_token || '')) return bad('invalid_grant')
      if (fields.scope !== undefined && !validScopes(fields.scope)) return bad('invalid_scope')
      const digest = hash(fields.refresh_token)
      // A refresh may keep or reduce the approved permissions. A new
      // scope requires another trip through the Nemt consent screen.
      const shopping = fields.scope === undefined ? null : requestsShopping(fields.scope)
      const reply = fields.scope === undefined ? null : requestsReply(fields.scope)
      const write = fields.scope === undefined ? null : requestsWrite(fields.scope)
      const result = await db.query(
        `update dinner_access k set previous_refresh=refresh_digest,refresh_digest=$4,digest=$3,
          shopping=coalesce($5::boolean,shopping),access_expires=least(expires,now()+interval '1 hour'),
          reply_person=case when $6::boolean is not false then reply_person end,
          shopping_write=coalesce($7::boolean,shopping_write),
          shopping_digest=case when $7::boolean is not false then shopping_digest end,
          shopping_expires=case when $7::boolean is not false then shopping_expires end,
          reply_digest=null,reply_expires=null
         where refresh_digest=$1 and offline and code_challenge is null
          and ($5::boolean is not true or shopping) and ($6::boolean is not true or reply_person is not null)
          and ($7::boolean is not true or shopping_write) ${membership}
         returning offline,shopping,shopping_write,reply_person, floor(extract(epoch from access_expires-now()))::integer as seconds`,
        [digest, resource, hash(access), hash(refresh), shopping, reply, write],
      )
      row = result.rows[0]
      if (!row) {
        // A replay of the previous refresh token invalidates that connection.
        await db.query('delete from dinner_access where previous_refresh=$1 and resource=$2', [
          digest,
          resource,
        ])
      }
    } else return bad('unsupported_grant_type')
    if (!row) return bad('invalid_grant')
    const response = json({
      access_token: access,
      token_type: 'Bearer',
      expires_in: row.seconds,
      scope: grantedScopes(row.shopping, row.offline, !!row.reply_person, row.shopping_write),
      ...(row.offline && { refresh_token: refresh }),
    })
    response.headers.set('Pragma', 'no-cache')
    return response
  } catch {
    return bad('temporarily_unavailable', 503)
  }
}
