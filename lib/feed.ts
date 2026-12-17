import { lookup } from 'node:dns/promises'
import { get } from 'node:https'
import ipaddr from 'ipaddr.js'

export function feedURL(value: string) {
  const u = new URL(value.replace(/^webcal:/i, 'https:'))
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    !u.hostname.includes('.') ||
    u.hostname.includes(':') ||
    u.hostname.endsWith('.local')
  )
    throw Error()
  return u
}
export const publicAddress = (address: string) => ipaddr.parse(address).range() === 'unicast'

// Never forward cookies, follow redirects or make a second DNS resolution after validation.
export async function fetchFeed(value: string) {
  const u = feedURL(value)
  const addresses = await lookup(u.hostname, { all: true })
  if (!addresses.length || !addresses.every((a) => publicAddress(a.address))) throw Error()
  const pinned = addresses.find((a) => a.family === 4) || addresses[0]
  return new Promise<string>((resolve, reject) => {
    const req = get(
      u,
      {
        agent: false,
        signal: AbortSignal.timeout(9000),
        family: pinned.family,
        lookup: (_host, _options, cb) => cb(null, pinned.address, pinned.family),
        headers: { Accept: 'text/calendar' },
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.destroy()
          reject(Error())
          return
        }
        let size = 0
        const buffers: Buffer[] = []
        res.on('error', reject)
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > 2000000) {
            res.destroy()
            reject(Error())
            return
          }
          buffers.push(chunk)
        })
        res.on('end', () => {
          const text = Buffer.concat(buffers).toString('utf8').trim()
          if (!text.startsWith('BEGIN:VCALENDAR') || !text.endsWith('END:VCALENDAR')) reject(Error())
          else resolve(text)
        })
      },
    )
    req.on('error', reject)
  })
}
