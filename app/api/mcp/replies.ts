import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { PoolClient } from 'pg'
import { onlyMyReplies } from '../../../lib/attendance'
import { trackChanges } from '../../../lib/dinner-changes'
import { challenge, replyChallenge } from '../../../lib/dinner-oauth'
import { prepareReply, replyOutput, replyText, type ReplyRequest } from '../../../lib/dinner-reply'
import { schema, today } from '../../../lib/model'
import { db, hash, random } from '../../../lib/server'
import { refreshReminders } from '../../../lib/reminder-queue'

const error = (text: string, auth?: string): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text }],
  ...(auth && { _meta: { 'mcp/www_authenticate': [auth] } }),
})

// Keep the grant, selected profile and family version stable until COMMIT.
// The only family field the SQL below can replace is attendance.
async function apply(
  c: PoolClient,
  origin: string,
  digest: string,
  input: ReplyRequest,
  confirmation?: string,
  changed?: (household: string) => void,
): Promise<CallToolResult> {
  const { date, reply } = input
  const {
    rows: [row],
  } = await c.query(
    `with locked as materialized (
      select k.account,k.household,k.reply_person,k.shopping,a.person_id,h.version,
        h.updated_at,h.dinner_changes,case when k.reply_person=a.person_id then h.data end as data,
        k.expires,k.access_expires
      from dinner_access k join accounts a on a.id=k.account and a.household=k.household
      join households h on h.id=k.household
      where h.data->'settings'->>'allowConnections' is distinct from 'false' and k.digest=$1 and k.resource=$2 and k.code_challenge is null
      for update of k,a,h
    ) select *,greatest(clock_timestamp(),updated_at) + interval '1 millisecond' as stamp
      from locked where expires>clock_timestamp() and access_expires>clock_timestamp()`,
    [digest, origin + '/api/mcp'],
  )
  if (!row) return error('Forbind Nemt igen i ChatGPT.', challenge(origin, true))
  if (!row.reply_person)
    return error('Forbind Nemt igen, og giv adgang til dine egne middagssvar.', replyChallenge(origin))
  const me = row.person_id
  if (!row.data || !['home', 'guest'].includes(row.data.people?.[me]?.type))
    return error('Tjek din profil i Nemt, og forbind igen. Intet svar er gemt.')
  const now = today()
  if (date < now) return error('Du kan kun svare for i dag eller en kommende dag.')
  const s = schema.parse(row.data)
  const { answered, summary, unchanged } = prepareReply(s, me, input, row.shopping, origin)
  if (
    !onlyMyReplies(s.attendance, answered.attendance, me) ||
    !schema.safeParse(answered).success ||
    JSON.stringify(answered).length > 480000
  )
    return error('Svaret kan ikke gemmes. Tjek familien i Nemt.')

  // A new preview supersedes the last one. Neither the answer nor the
  // confirmation value is stored in the grant.
  const bind = (id: string) =>
    hash(JSON.stringify([id, row.account, row.household, me, row.version, date, reply]))
  const previewId = !confirmation && !unchanged ? random() : null
  if (confirmation) {
    const claimed = await c.query(
      `update dinner_access set reply_digest=null,reply_expires=null,last_reply=clock_timestamp()
       where digest=$1 and reply_digest=$2 and reply_expires>clock_timestamp()
         and access_expires>clock_timestamp() and expires>clock_timestamp()`,
      [digest, bind(confirmation)],
    )
    if (!claimed.rowCount || unchanged)
      return error(
        'Forslaget er udløbet, brugt eller ændret. Hent et nyt forslag og bed om bekræftelse igen.',
      )
    const times = trackChanges(s, answered, row.dinner_changes, row.stamp, now)
    const saved = await c.query(
      `update households set data=jsonb_set(data,'{attendance}',$1::jsonb),version=version+1,
         updated_at=$2,dinner_changes=$3 where id=$4 and version=$5`,
      [answered.attendance ?? {}, row.stamp, times, row.household, row.version],
    )
    if (!saved.rowCount) throw Error('Stale family version')
    changed?.(row.household)
  } else {
    await c.query(
      `update dinner_access set last_read=clock_timestamp(),reply_digest=$2,
         reply_expires=case when $2::text is not null then clock_timestamp()+interval '10 minutes' end
       where digest=$1`,
      [digest, previewId ? bind(previewId) : null],
    )
  }
  const info = replyOutput.parse({
    ...summary,
    previewId,
    status: confirmation ? 'saved' : unchanged ? 'unchanged' : 'preview',
  })
  return { content: [{ type: 'text', text: replyText(info) }], structuredContent: info }
}

export async function dinnerReply(
  origin: string,
  digest: string,
  input: ReplyRequest,
  confirmation?: string,
): Promise<CallToolResult> {
  let c: PoolClient | undefined
  try {
    c = await db.connect()
    await c.query('begin')
    let updated: string | undefined
    const result = await apply(c, origin, digest, input, confirmation, (id) => {
      updated = id
    })
    await c.query(result.isError ? 'rollback' : 'commit')
    if (updated && !result.isError) refreshReminders(updated)
    return result
  } catch {
    await c?.query('rollback').catch(() => {})
    return error(
      confirmation
        ? 'Svaret kunne ikke bekræftes. Tjek dit svar i Nemt, før du prøver igen.'
        : 'Forslaget kunne ikke hentes. Intet svar er gemt.',
    )
  } finally {
    c?.release()
  }
}
