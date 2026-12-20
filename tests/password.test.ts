import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scryptSync } from 'node:crypto'
import {
  encodePassword,
  matchesPassword,
  handleSchema,
  passwordSchema,
  newRecoveryCode,
  recoveryCode,
} from '../lib/password'

test('sign-in, change and recovery use the existing password format and limits', async () => {
  const password = '  en lang adgangskode  '
  const stored = 'salt:' + scryptSync(password, 'salt', 64).toString('hex')
  assert(await matchesPassword(password, stored))
  assert(!(await matchesPassword(password.trim(), stored)))
  assert(!(await matchesPassword(password, undefined)))
  const encoded = await encodePassword(password)
  assert.notEqual(encoded, await encodePassword(password))
  assert(await matchesPassword(password, encoded))
  assert.equal(handleSchema.parse('  Øster-Å  '), 'øster-å')
  for (const n of [9, 10, 150, 151])
    assert.equal(passwordSchema.safeParse('x'.repeat(n)).success, n >= 10 && n <= 150)
})

test('single-use codes accept spacing and case changes without accepting missing characters', () => {
  const code = newRecoveryCode()
  assert.match(code, /^[0-9A-F]{4}(-[0-9A-F]{4}){7}$/)
  assert.notEqual(code, newRecoveryCode())
  assert.equal(recoveryCode.parse(code.toLowerCase().replaceAll('-', ' ')), code.replaceAll('-', ''))
  for (const invalid of ['', code.slice(1), code + '1', 'Z'.repeat(32)])
    assert(!recoveryCode.safeParse(invalid).success)
})
