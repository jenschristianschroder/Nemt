import { cookies } from 'next/headers'
import { identity } from '../lib/server'
import { SignIn } from './sign-in'
import App from './planner'

export const dynamic = 'force-dynamic'

export default async function Page() {
  if (!process.env.DATABASE_URL) return <SignIn unavailable />
  try {
    const user = await identity()
    if (!user) {
      const jar = await cookies()
      return <SignIn invalidCookie={jar.has('nemt') || jar.has('aftensmad')} />
    }
    return <App expiresAt={user.expires.getTime()} />
  } catch {
    return <SignIn unavailable />
  }
}
