import { headers } from 'next/headers'
import { appOrigin, authorizeRequest, requestsShopping } from '../../../lib/dinner-oauth'
import { identity } from '../../../lib/server'
import { SignIn } from '../../sign-in'
import { DinnerConsent } from './consent'

export default async function Authorize({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(await searchParams))
    for (const value of Array.isArray(v) ? v : [v]) if (value !== undefined) params.append(k, value)
  const origin = appOrigin((await headers()).get('host'))
  const request = params.toString()
  const auth = authorizeRequest(origin, request)
  if (!auth)
    return (
      <main className="accountPage">
        <div className="accountBody">
          <h1>Ugyldigt link</h1>
          <p>Start forbindelsen igen fra ChatGPT.</p>
          <a href="/">Åbn Nemt</a>
        </div>
      </main>
    )

  try {
    const user = await identity()
    if (!user) return <SignIn authorize />
    return (
      <DinnerConsent
        request={request}
        handle={user.handle}
        shopping={requestsShopping(auth.scope)}
        offline={auth.scope.includes('offline_access')}
      />
    )
  } catch {
    return <SignIn unavailable />
  }
}
