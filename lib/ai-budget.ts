import { db, hash } from './server'

function limit(value: string | undefined, fallback: number) {
  if (value === undefined) return fallback
  const n = Number(value)
  return Number.isSafeInteger(n) && n >= 0 && n <= 2147483647 ? n : 0
}

// Lock counters in the same order in every worker. Commit the usage record
// and all three reservations together, before sending anything to OpenAI.
export async function reserveAI(
  user: { id: string; household: string },
  action: string,
  model: string,
) {
  const budgets = [
    ['global', limit(process.env.AI_GLOBAL_DAILY_LIMIT, 40)],
    ['household:' + user.household, limit(process.env.AI_HOUSEHOLD_DAILY_LIMIT, 20)],
    ['account:' + user.id, limit(process.env.AI_ACCOUNT_DAILY_LIMIT, 10)],
  ] as const
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    for (const [scope, max] of budgets) {
      const result = await client.query(
        `insert into limits(bucket,count,expires)
         select $1,1,(date_trunc('day',now() at time zone 'UTC') + interval '1 day') at time zone 'UTC'
         where $2::int > 0
         on conflict(bucket) do update set
           count=case when limits.expires <= now() then 1 else limits.count+1 end,
           expires=excluded.expires
         where limits.expires <= now() or limits.count < $2
         returning count`,
        [hash('ai:' + scope), max],
      )
      if (!result.rows.length) {
        await client.query('ROLLBACK')
        return undefined
      }
    }
    const usage = await client.query(
      'insert into ai_usage(household,action,model) values($1,$2,$3) returning id',
      [user.household, action, model],
    )
    await client.query('COMMIT')
    return usage.rows[0].id as string
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
