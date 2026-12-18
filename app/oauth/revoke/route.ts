import { appOrigin, clientId, form } from '../../../lib/dinner-oauth'
import { db, hash, json } from '../../../lib/server'

export async function POST(request: Request) {
  try {
    const fields = await form(request)
    if (!fields?.token) return json({ error: 'invalid_request' }, 400)
    if (fields.client_id !== undefined && fields.client_id !== clientId)
      return json({ error: 'invalid_client' }, 400)
    const resource = appOrigin(request.headers.get('host')) + '/api/mcp'
    await db.query(
      'delete from dinner_access where resource=$1 and code_challenge is null and (digest=$2 or refresh_digest=$2)',
      [resource, hash(fields.token)],
    )
    return json({})
  } catch {
    return json({ error: 'temporarily_unavailable' }, 503)
  }
}
