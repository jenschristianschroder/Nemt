import { headers } from 'next/headers'
import {
  appOrigin,
  authorizeRequest,
  requestsReply,
  requestsShopping,
  requestsWrite,
} from '../../../lib/dinner-oauth'
import { db, identity } from '../../../lib/server'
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
    if (!user.connections)
      return (
        <main className="accountPage">
          <p>
            Forbindelser er slået fra for husstanden. <a href="/">Åbn Nemt</a>
          </p>
        </main>
      )
    const reply = requestsReply(auth.scope)
    const profile = reply
      ? (
          await db.query(
            `select a.person_id as id,h.data->'people'->a.person_id->>'name' as name
       from accounts a join households h on h.id=a.household
       where a.id=$1 and h.id=$2 and h.data->'people'->a.person_id->>'type' in ('home','guest')`,
            [user.id, user.household],
          )
        ).rows[0]
      : undefined
    return (
      <DinnerConsent
        request={request}
        handle={user.handle}
        shopping={requestsShopping(auth.scope)}
        write={requestsWrite(auth.scope)}
        reply={reply}
        profile={profile}
        offline={auth.scope.includes('offline_access')}
      />
    )
  } catch {
    return <SignIn unavailable />
  }
}
