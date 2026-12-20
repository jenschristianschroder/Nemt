import { aiReady, db, fail, identity, json, trusted } from '../../../lib/server'
import { calendarInput, parsePlans, planRequest } from '../../../lib/read-plans'

export const maxDuration = 60
export async function POST(r: Request) {
  if (!trusted(r, 4000000)) return fail('Tjek adgang og filstørrelse.', 403)
  let id
  try {
    const u = await identity()
    if (!u) return fail('Log ind først.', 401)
    if (!u.ai || !aiReady()) return fail('AI er ikke aktiveret.')
    const parsed = calendarInput.safeParse(await r.json())
    if (!parsed.success) return fail('Tjek teksten eller filformatet.', 400)
    const v = parsed.data
    const model =
      v.action === 'transcribe' ? 'gpt-4o-mini-transcribe' : process.env.OPENAI_MODEL || 'gpt-4.1-mini'
    id = (
      await db.query('insert into ai_usage(household,action,model) values($1,$2,$3) returning id', [
        u.household,
        'calendar-' + v.action,
        model,
      ])
    ).rows[0].id
    const options = {
      method: 'POST',
      signal: AbortSignal.timeout(44000),
      headers: { Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
    }
    let result
    if (v.action === 'transcribe') {
      const [prefix, data] = v.audio.split(',')
      const type = prefix.slice(5).split(';')[0]
      const form = new FormData()
      form.set('file', new Blob([Buffer.from(data, 'base64')], { type }), 'plan.' + type.split('/')[1])
      form.set('model', model)
      form.set('language', 'da')
      result = await fetch('https://api.openai.com/v1/audio/transcriptions', { ...options, body: form })
    } else {
      result = await fetch('https://api.openai.com/v1/responses', {
        ...options,
        headers: { ...options.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, ...planRequest(v) }),
      })
    }
    if (!result.ok) throw Error()
    const payload = await result.json()
    const answer =
      v.action === 'transcribe'
        ? { text: String(payload.text || '').slice(0, 6000) }
        : { rows: parsePlans(payload.output) }
    await db.query("update ai_usage set status='ok',input_tokens=$1,output_tokens=$2 where id=$3", [
      payload.usage?.input_tokens,
      payload.usage?.output_tokens,
      id,
    ])
    return json(answer)
  } catch {
    if (id) await db.query("update ai_usage set status='failed' where id=$1", [id]).catch(() => {})
    return fail('Kunne ikke læse planen. Prøv en mindre del eller skriv den selv.')
  }
}
