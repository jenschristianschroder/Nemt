const { randomUUID } = require('node:crypto')
const credentials = () => ({ handle: 'test' + randomUUID(), password: 'test-' + randomUUID() })
const button = (p, name) => p.getByRole('button', { name, exact: true })
async function signIn(p, { handle, password }, create = false, invite = '', person = 'a') {
  if (!p.url().startsWith('http://127.0.0.1:')) throw Error('Use a local test database')
  if (create) {
    await button(p, 'Opret login').click()
    await button(p, invite ? 'Brug en invitation' : 'Prøv en eksempeluge').click()
  }
  await p.locator('[name=handle]').fill(handle)
  await p.locator('[name=password]').fill(password)
  if (create && !invite) await p.locator('[name=personId]').selectOption(person)
  if (invite) await p.locator('[name=invite]').fill(invite)
  await button(p, create ? 'Opret konto' : 'Log ind').click()
}
async function register(p, invite = '', person = 'a') {
  const user = credentials()
  await signIn(p, user, true, invite, person)
  await p.locator('.hero').waitFor()
  return user
}
async function inviteFor(p, id = 'b') {
  await button(p, 'Medlemmer og gæster').click()
  await button(p, 'Invitér til husstanden').click()
  await p.getByLabel('Hvem får adgang?').selectOption(id)
  await button(p, 'Opret invitationskode').click()
  return p.getByLabel('Invitationskode', { exact: true }).inputValue()
}
module.exports = { register, signIn, credentials, inviteFor }
