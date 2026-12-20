// Preload only in a local Next production build. Discard publications before
// they reach Vercel. The integration test exercises the delivery worker itself.
const assert = require('node:assert/strict')
assert(!process.env.VERCEL && process.env.NEMT_LOCAL_PUSH === '1')
assert(['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL).hostname))
const { registerHooks } = require('node:module')
const { pathToFileURL } = require('node:url')
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@vercel/queue')
      return { url: pathToFileURL(__filename).href, shortCircuit: true }
    return next(specifier, context)
  },
})
exports.handleCallback = () => () => new Response(null, { status: 404 })
exports.send = async (topic, message, options) => {
  assert.equal(topic, 'nemt-reminders')
  assert.deepEqual(Object.keys(message), ['job'])
  assert.equal(options.idempotencyKey, message.job)
  assert(
    options.delaySeconds >= 0 &&
      options.retentionSeconds > options.delaySeconds &&
      options.retentionSeconds <= 604800,
  )
  return { messageId: 'synthetic' }
}
