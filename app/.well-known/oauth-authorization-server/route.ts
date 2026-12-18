import { appOrigin, scopes } from '../../../lib/dinner-oauth'
import { json } from '../../../lib/server'

export function GET(request: Request) {
  const issuer = appOrigin(request.headers.get('host'))
  return json({
    issuer,
    authorization_endpoint: issuer + '/oauth/authorize',
    token_endpoint: issuer + '/oauth/token',
    revocation_endpoint: issuer + '/oauth/revoke',
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true,
    code_challenge_methods_supported: ['S256'],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: scopes,
  })
}
