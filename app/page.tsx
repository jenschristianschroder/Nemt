import { identity } from '../lib/server'
import { SignIn } from './sign-in'
import App from './planner'

export const dynamic = 'force-dynamic'

export default async function Page() {
  if (!process.env.DATABASE_URL) return <SignIn unavailable />
  try {
    const user = await identity()
    if (!user) return <SignIn />
    return <App expiresAt={user.expires.getTime()} />
  } catch {
    return <SignIn unavailable />
  }
}
