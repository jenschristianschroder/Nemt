import { cookies } from 'next/headers'
import { z } from 'zod'
import { allow, db, fail, hash, identity, json, trusted } from '../../../lib/server'
import {
  encodePassword,
  handleSchema,
  matchesPassword,
  newRecoveryCode,
  passwordSchema,
  recoveryCode,
} from '../../../lib/password'

const signedIn = { handle: handleSchema, current: passwordSchema }
const request = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['issue', 'replace', 'revoke']), ...signedIn }),
  z.strictObject({ action: z.literal('change'), ...signedIn, password: passwordSchema }),
  z.strictObject({
    action: z.literal('reset'),
    handle: handleSchema,
    code: recoveryCode,
    password: passwordSchema,
  }),
])
const digest = (code: string) => hash('nemt-recovery:' + recoveryCode.parse(code))
const invalid = () => fail('Tjek brugernavn og gendannelseskode. Koden kan kun bruges én gang.', 400)
const stale = () => fail('Dit login er ændret. Hent siden igen.', 409)

export async function POST(r: Request) {
  try {
    if (!trusted(r, 4096)) return fail('Ugyldig anmodning.', 403)
    const body = await r.json().catch(() => null)
    const parsed = request.safeParse(body)
    if (!parsed.success)
      return body?.action === 'reset' ? invalid() : fail('Tjek oplysningerne i formularen.', 400)
    const cmd = parsed.data
    const user = cmd.action === 'reset' ? undefined : await identity()
    if (cmd.action !== 'reset') {
      if (!user) return fail('Log ind igen.', 401)
      if (user.handle !== cmd.handle) return fail('Tjek dit login.', 403)
    }
    // Keep recovery attempts separate from normal sign-in and signed-in settings.
    const scope = cmd.action === 'reset' ? 'reset:' : 'password:'
    if (
      !(await allow(scope + 'ip:' + r.headers.get('x-real-ip'), 40, 900)) ||
      !(await allow(scope + 'handle:' + cmd.handle, 8, 900))
    )
      return fail('For mange forsøg. Vent 15 minutter.', 429)

    let previous: string | undefined
    if (cmd.action !== 'reset') {
      const {
        rows: [account],
      } = await db.query('select hash,recovery_digest from accounts where id=$1 and household=$2', [
        user!.id,
        user!.household,
      ])
      if (!(await matchesPassword(cmd.current, account?.hash)))
        return fail('Tjek din nuværende adgangskode.', 403)
      previous = account.hash
      if (cmd.action !== 'change') {
        if ((cmd.action === 'issue') !== (account.recovery_digest === null)) return stale()
        const code = cmd.action === 'revoke' ? undefined : newRecoveryCode()
        const updated = await db.query(
          `update accounts set recovery_digest=$1 where id=$2 and household=$3 and hash=$4
           and recovery_digest is not distinct from $5`,
          [code ? digest(code) : null, user!.id, user!.household, previous, account.recovery_digest],
        )
        return updated.rowCount ? json({ code, recoveryEnabled: !!code }) : stale()
      }
      if (cmd.password === cmd.current) return fail('Vælg en anden adgangskode.', 400)
    }

    // Do the expensive work before taking the account lock, including for unknown usernames.
    const encoded = await encodePassword(cmd.password)
    const c = await db.connect()
    let committed = false
    try {
      await c.query('begin')
      // The conditional update consumes a matching code exactly once, even on concurrent requests.
      const updated =
        cmd.action === 'reset'
          ? await c.query(
              'update accounts set hash=$1,recovery_digest=null where handle=$2 and recovery_digest=$3 returning id',
              [encoded, cmd.handle, digest(cmd.code)],
            )
          : await c.query(
              'update accounts set hash=$1,recovery_digest=null where id=$2 and household=$3 and hash=$4 returning id',
              [encoded, user!.id, user!.household, previous],
            )
      if (!updated.rowCount) return cmd.action === 'reset' ? invalid() : stale()
      const id = updated.rows[0].id
      await c.query('delete from sessions where account=$1', [id])
      await c.query('delete from dinner_access where account=$1', [id])
      await c.query('delete from connections where account=$1', [id])
      await c.query('delete from invitations where issuer=$1', [id])
      // Prior failed attempts should not block sign-in with the new password.
      await c.query('delete from limits where bucket=$1', [hash('login' + cmd.handle)])
      await c.query('commit')
      committed = true
    } finally {
      if (!committed) await c.query('rollback').catch(() => {})
      c.release()
    }
    if (cmd.action === 'change') {
      const jar = await cookies()
      jar.delete('nemt')
      jar.delete('aftensmad')
    }
    return json({ changed: true })
  } catch {
    return fail()
  }
}
