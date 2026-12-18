import { appOrigin, scopes } from '../../../lib/dinner-oauth'
import { json } from '../../../lib/server'

export function GET(request: Request) {
  const issuer = appOrigin(request.headers.get('host'))
  return json({
    resource: issuer + '/api/mcp',
    authorization_servers: [issuer],
    bearer_methods_supported: ['header'],
    scopes_supported: scopes,
    resource_name: 'Nemt',
  })
}
