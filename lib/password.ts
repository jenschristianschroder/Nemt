import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'

export const handleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9æøå@._+-]{3,80}$/)
export const passwordSchema = z.string().min(10).max(150)
const derive = promisify(scrypt)
const newSalt = () => randomBytes(32).toString('base64url')

// Keep the existing salt:hex format and do the same work for an unknown login.
export async function encodePassword(password: string) {
  const salt = newSalt()
  const key = (await derive(password, salt, 64)) as Buffer
  return salt + ':' + key.toString('hex')
}

export async function matchesPassword(password: string, stored?: string) {
  const [salt, value] = stored?.split(':') || [newSalt(), '']
  const key = (await derive(password, salt, 64)) as Buffer
  const expected = Buffer.from(value || '', 'hex')
  return key.length === expected.length && timingSafeEqual(key, expected)
}

export const recoveryCode = z
  .string()
  .max(80)
  .transform((value) => value.replace(/[\s-]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[A-F0-9]{32}$/))

export function newRecoveryCode() {
  return randomBytes(16).toString('hex').toUpperCase().match(/.{4}/g)!.join('-')
}
