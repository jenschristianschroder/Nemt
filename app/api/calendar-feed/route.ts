import { fail, identity, json, trusted } from '../../../lib/server'
import { fetchFeed } from '../../../lib/feed'
export async function POST(r: Request) {
  if (!trusted(r, 5000)) return fail('Ingen adgang.', 403)
  try {
    const user = await identity()
    if (!user) return fail('Log ind først.', 401)
    const { url } = await r.json()
    if (typeof url !== 'string' || url.length > 3000) throw Error()
    return json({ text: await fetchFeed(url) })
  } catch {
    return fail('Brug et direkte HTTPS-link til en iCal-kalender, eller hent og åbn ICS-filen.', 400)
  }
}
