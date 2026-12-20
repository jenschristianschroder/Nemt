import { aiReady, db, fail, identity, json, trusted } from '../../../lib/server'
import { parseScan, photoInput, photoRequest } from '../../../lib/read-pantry'
import { shoppingInput, shoppingRequest, parseShopping } from '../../../lib/read-extras'

export const maxDuration = 60

// Return suggestions only. All additions happen after review in the app.
export async function POST(r: Request) {
  if (!trusted(r, 1850000)) return fail('Tjek adgang og filstørrelse.', 403)
  let id
  try {
    const user = await identity()
    if (!user) return fail('Log ind først.', 401)
    if (!user.ai || !aiReady()) return fail('Foto og tale kræver AI. Brug listen eller skriv varerne.')
    const parsed = photoInput.or(shoppingInput).safeParse(await r.json().catch(() => null))
    if (!parsed.success) return fail('Tjek billedet eller teksten.', 400)
    const input = parsed.data
    const shopping = 'shopping' in input
    const model = process.env.OPENAI_MODEL || 'gpt-4.1-mini'
    id = (
      await db.query('insert into ai_usage(household,action,model) values($1,$2,$3) returning id', [
        user.household,
        shopping ? ('image' in input ? 'shopping-photo' : 'shopping-voice') : 'pantry-photo',
        model,
      ])
    ).rows[0].id
    const result = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + process.env.OPENAI_API_KEY,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.any([r.signal, AbortSignal.timeout(44000)]),
      body: JSON.stringify({
        model,
        ...(shopping ? shoppingRequest(input) : photoRequest(input.image)),
      }),
    })
    if (!result.ok) throw Error()
    const payload = await result.json()
    const scan = shopping ? parseShopping(payload.output) : parseScan(payload.output)
    await db.query("update ai_usage set status='ok',input_tokens=$1,output_tokens=$2 where id=$3", [
      payload.usage?.input_tokens,
      payload.usage?.output_tokens,
      id,
    ])
    return json(scan)
  } catch {
    if (id) await db.query("update ai_usage set status='failed' where id=$1", [id]).catch(() => {})
    return fail('Kunne ikke finde varer. Prøv igen eller skriv varerne.')
  }
}
