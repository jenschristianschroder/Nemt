import { cookies } from 'next/headers'
import { Pool } from 'pg'
import { createHash, randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
export const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 3,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 7000,
})
db.on('error', () => {})
export const hash = (s: string) => createHash('sha256').update(s).digest('hex')
export const random = () => randomBytes(32).toString('base64url')
export const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
export const fail = (error = 'Kunne ikke oprette forbindelse. Prøv igen senere.', status = 503) =>
  json({ error }, status)
export async function identity() {
  const jar = await cookies()
  const token = jar.get('nemt')?.value ?? jar.get('aftensmad')?.value
  if (!token || !process.env.DATABASE_URL) return
  return (
    await db.query(
      'select a.id,a.household,a.handle,s.expires from sessions s join accounts a on a.id=s.account where s.digest=$1 and s.expires>now()',
      [hash(token)],
    )
  ).rows[0] as { id: string; household: string; handle: string; expires: Date } | undefined
}
export function trusted(r: Request) {
  const origin = r.headers.get('origin')
  return (
    !!origin &&
    new URL(origin).host === r.headers.get('host') &&
    r.headers.get('content-type')?.split(';')[0] === 'application/json' &&
    Number(r.headers.get('content-length') || 0) < 600000
  )
}
export async function allow(key: string, count: number, seconds: number) {
  const result = await db.query(
    "insert into limits values($1,1,now()+$2*interval '1 second') on conflict(bucket) do update set count=case when limits.expires<=now() then 1 else limits.count+1 end, expires=case when limits.expires<=now() then excluded.expires else limits.expires end returning count",
    [hash(key), seconds],
  )
  return result.rows[0].count <= count
}
const maxDailyAttempts = 30
export const aiLimit = () =>
  Math.min(
    maxDailyAttempts,
    Math.max(0, Number(process.env.OPENAI_DAILY_LIMIT ?? maxDailyAttempts) || 0),
  )
export const aiReady = () => !!process.env.OPENAI_API_KEY && !!aiLimit()
export async function reserveAiAttempt(household: string, day: string) {
  const limit = aiLimit()
  return (
    (await allow('ai' + household + day, limit, 172800)) &&
    (await allow('deployment-ai' + day, limit, 172800))
  )
}
