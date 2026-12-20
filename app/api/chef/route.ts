import { chefInput, openAIRequest, readResult } from '../../../lib/chef'
import { trusted, db, json, fail, aiReady, identity } from '../../../lib/server'
export const maxDuration = 30
export async function POST(r: Request) {
  if (!trusted(r)) return fail('Ingen adgang.', 403)
  let id, action
  try {
    const u = await identity()
    if (!u) return fail('Log ind først.', 401)
    if (!u.ai || !aiReady()) return fail('AI er ikke aktiveret.')
    const parsed = chefInput.safeParse(await r.json())
    if (!parsed.success) return fail('Tjek oplysningerne.', 400)
    action = parsed.data.action
    const request = openAIRequest(parsed.data)
    const model = process.env.OPENAI_MODEL || 'gpt-4.1-mini'
    id = (
      await db.query('insert into ai_usage(household,action,model) values($1,$2,$3) returning id', [
        u.household,
        action,
        model,
      ])
    ).rows[0].id
    const result = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + process.env.OPENAI_API_KEY,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        model,
        store: false,
        ...request,
      }),
    })
    if (!result.ok) throw Error()
    const payload = await result.json()
    await db.query('update ai_usage set input_tokens=$1, output_tokens=$2 where id=$3', [
      payload.usage?.input_tokens,
      payload.usage?.output_tokens,
      id,
    ])
    const answer = readResult(parsed.data, payload.output)
    await db.query("update ai_usage set status='ok' where id=$1", [id])
    return json(answer)
  } catch {
    if (id) await db.query("update ai_usage set status='failed' where id=$1", [id]).catch(() => {})
    if (action === 'search')
      return fail(
        'Ingen brugbare kilder fundet. Prøv en beskrivelse, et skærmbillede eller teksten fra opslaget.',
      )
    if (action === 'steps') return fail('Kunne ikke tilpasse trinene. Prøv igen, eller ret dem selv.')
    if (action === 'recipe')
      return fail(
        'Kunne ikke lave en opskrift, der opfylder kravene. Tjek råvarer og kost, eller prøv igen.',
      )
    return fail('AI er ikke tilgængelig. Brug opskrifterne i madplanen.')
  }
}
