import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { challenge, shoppingWriteChallenge } from '../../../lib/dinner-oauth'
import { addExtras, describeExtra, extras } from '../../../lib/extras'
import { monday, schema } from '../../../lib/model'
import { shoppingPath } from '../../../lib/shopping-link'
import { wholeWeek } from '../../../lib/trip'
import { db, hash, random } from '../../../lib/server'

export const shoppingPreview = z.strictObject({
  date: z.iso
    .date()
    .describe(
      'En dato i den ønskede uge i Danmark, YYYY-MM-DD. Brug i dag medmindre brugeren vælger en anden uge.',
    ),
  items: extras.describe(
    'Kun de ønskede varer. Udelad mængde og enhed, hvis brugeren ikke har angivet dem.',
  ),
})
const previewId = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const shoppingConfirm = shoppingPreview.extend({ previewId, confirmed: z.literal(true) })
export const additionOutput = z.strictObject({
  status: z.enum(['preview', 'added', 'already_added']),
  start: z.iso.date(),
  end: z.iso.date(),
  items: extras,
  url: z.string(),
  previewId: previewId.nullable(),
})
type Input = z.infer<typeof shoppingPreview> | z.infer<typeof shoppingConfirm>
const error = (text: string, auth?: string): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text }],
  ...(auth && { _meta: { 'mcp/www_authenticate': [auth] } }),
})

async function apply(
  c: PoolClient,
  origin: string,
  digest: string,
  input: Input,
): Promise<CallToolResult> {
  const {
    rows: [row],
  } = await c.query(
    `select k.account,k.household,k.shopping_write,h.version,
   case when k.shopping_write then h.data end as data
   from dinner_access k join accounts a on a.id=k.account and a.household=k.household
   join households h on h.id=k.household
   where h.data->'settings'->>'allowConnections' is distinct from 'false' and k.digest=$1 and k.resource=$2 and k.code_challenge is null
   and k.expires>clock_timestamp() and k.access_expires>clock_timestamp()
   for update of k,a,h`,
    [digest, origin + '/api/mcp'],
  )
  if (!row) return error('Forbind Nemt igen i ChatGPT.', challenge(origin, true))
  if (!row.shopping_write)
    return error(
      'Forbind Nemt igen, og giv adgang til at tilføje varer.',
      shoppingWriteChallenge(origin),
    )
  const { date, items } = input
  const week = wholeWeek(monday(date))
  const url = new URL(shoppingPath(week), origin).href
  const id = 'previewId' in input ? input.previewId : random()
  const receipt = hash(JSON.stringify([id, origin, row.account, row.household, date, items]))
  const bind = hash(JSON.stringify([receipt, row.version]))
  const result = (status: 'preview' | 'added' | 'already_added'): CallToolResult => {
    // Only echo this request. A shopping writer cannot enumerate other manual items.
    const info = additionOutput.parse({
      start: week.start,
      end: week.end,
      status,
      items,
      url,
      previewId: status === 'preview' ? id : null,
    })
    const lines = [
      status === 'preview'
        ? 'Tilføj til familiens indkøbsliste?'
        : status === 'added'
          ? 'Tilføjet til familiens indkøbsliste'
          : 'Allerede tilføjet. Ingen nye varer gemt.',
      week.start + ' – ' + week.end,
      ...items.map(describeExtra),
      url,
    ]
    return { content: [{ type: 'text', text: lines.join('\n') }], structuredContent: info }
  }
  const confirming = 'previewId' in input
  if (confirming) {
    // The grant lock serializes simultaneous retries. Check the receipt before
    // comparing versions because the original addition changed the version.
    if (
      (
        await c.query(
          'select 1 from shopping_receipts where account=$1 and digest=$2 and expires>now()',
          [row.account, receipt],
        )
      ).rowCount
    )
      return result('already_added')
    const claimed = await c.query(
      `update dinner_access set shopping_digest=null,shopping_expires=null,last_addition=clock_timestamp()
    where digest=$1 and shopping_write and shopping_digest=$2 and shopping_expires>clock_timestamp()
    and expires>clock_timestamp() and access_expires>clock_timestamp()`,
      [digest, bind],
    )
    if (!claimed.rowCount)
      return error(
        'Forslaget er ændret eller udløbet. Hent et nyt forslag, og bed om bekræftelse igen.',
      )
  }
  const next = addExtras(schema.parse(row.data), week.start, items)
  if (!schema.safeParse(next).success || JSON.stringify(next).length > 480000)
    return error('Der er ikke plads til varerne. Tjek listen i Nemt.')
  if (!confirming) {
    await c.query(
      `update dinner_access set shopping_digest=$2,shopping_expires=clock_timestamp()+interval '10 minutes' where digest=$1`,
      [digest, bind],
    )
    return result('preview')
  }
  const saved = await c.query(
    `update households set data=jsonb_set(data,'{manual}',$1::jsonb),version=version+1,
   updated_at=greatest(clock_timestamp(),updated_at)+interval '1 millisecond' where id=$2 and version=$3`,
    [next.manual, row.household, row.version],
  )
  if (!saved.rowCount) throw Error('Stale family version')
  await c.query('delete from shopping_receipts where expires<=now()')
  await c.query('insert into shopping_receipts(digest,account) values($1,$2)', [receipt, row.account])
  return result('added')
}

export async function shoppingAddition(
  origin: string,
  digest: string,
  input: Input,
): Promise<CallToolResult> {
  let c: PoolClient | undefined
  try {
    c = await db.connect()
    await c.query('begin')
    const result = await apply(c, origin, digest, input)
    await c.query(result.isError ? 'rollback' : 'commit')
    return result
  } catch {
    await c?.query('rollback').catch(() => {})
    return error(
      'previewId' in input
        ? 'Tilføjelsen kunne ikke bekræftes. Prøv igen med samme bekræftelse.'
        : 'Kunne ikke vise varerne. Tjek navn og mængde.',
    )
  } finally {
    c?.release()
  }
}
