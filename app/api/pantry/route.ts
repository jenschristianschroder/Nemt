import { aiReady, db, fail, identity, json, trusted } from '../../../lib/server'
import { parseScan, photoInput, photoRequest } from '../../../lib/read-pantry'

export const maxDuration = 60

// This endpoint can suggest names but has no write access to the shopping state.
export async function POST(r: Request) {
  if (!trusted(r, 1850000)) return fail('Tjek adgang og filstørrelse.', 403)
  let id
  try {
    const user = await identity()
    if (!user) return fail('Log ind først.', 401)
    if (!aiReady()) return fail('Foto kræver AI. Brug listen eller skriv varerne.')
    const parsed = photoInput.safeParse(await r.json().catch(() => null))
    if (!parsed.success) return fail('Billedet kunne ikke læses.', 400)
    const model = process.env.OPENAI_MODEL || 'gpt-4.1-mini'
    id = (
      await db.query('insert into ai_usage(household,action,model) values($1,$2,$3) returning id', [
        user.household,
        'pantry-photo',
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
      body: JSON.stringify({ model, ...photoRequest(parsed.data.image) }),
    })
    if (!result.ok) throw Error()
    const payload = await result.json()
    const scan = parseScan(payload.output)
    await db.query("update ai_usage set status='ok',input_tokens=$1,output_tokens=$2 where id=$3", [
      payload.usage?.input_tokens,
      payload.usage?.output_tokens,
      id,
    ])
    return json(scan)
  } catch {
    if (id) await db.query("update ai_usage set status='failed' where id=$1", [id]).catch(() => {})
    return fail('Kunne ikke læse billedet. Prøv igen, vælg fra listen eller skriv varerne.')
  }
}
