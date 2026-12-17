const { randomUUID } = require('node:crypto')
const credentials = () => ({ handle: 'test' + randomUUID(), password: 'test-' + randomUUID() })
const button = (p, name) => p.getByRole('button', { name, exact: true })
async function signIn(p, { handle, password }, create = false, invite = '') {
  if (!p.url().startsWith('http://127.0.0.1:')) throw Error('Use a local test database')
  if (create) await button(p, 'Opret login').click()
  await p.locator('[name=handle]').fill(handle)
  await p.locator('[name=password]').fill(password)
  if (invite) await p.locator('[name=invite]').fill(invite)
  await button(p, create ? 'Opret konto' : 'Log ind').click()
}
async function register(p, invite = '') {
  const user = credentials()
  await signIn(p, user, true, invite)
  await p.locator('.hero').waitFor()
  return user
}
module.exports = { register, signIn, credentials }
