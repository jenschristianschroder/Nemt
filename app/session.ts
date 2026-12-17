import { useEffect, useRef, useState } from 'react'
import { type Data, seed, today, schema } from '../lib/model'
import { reconcile, same } from '../lib/sync'
type Snapshot = { data: Data; id: string; version: number; handle: string; ai: boolean }
type Saved = { s: Data; base?: Snapshot }
export async function post(body: unknown, api = 'family') {
  const r = await fetch('/api/' + api, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(26000),
  })
  const v = await r.json()
  if (!r.ok) throw Object.assign(Error(v.error || 'Forbindelsen blev afbrudt.'), { status: r.status })
  return v
}
export function useFamily() {
  const [local, set] = useState<Saved>(),
    ref = useRef<Saved | undefined>(undefined),
    busy = useRef(false),
    [status, message] = useState(''),
    [conflict, ask] = useState<Snapshot>(),
    [configured, setup] = useState(false)
  const blocked = useRef(false)
  function save(next: Saved) {
    ref.current = next
    set(next)
    try {
      localStorage.setItem('nemt-v1', JSON.stringify(next))
    } catch {
      message('Lagerplads mangler. Ændringer kan gå tabt.')
    }
  }
  function update(s: Data) {
    if (!ref.current) return
    save({ ...ref.current, s })
    if (ref.current.base) message('Venter på synkronisering')
  }
  function accept(base: Snapshot) {
    const previous = ref.current
    if (previous?.base?.id === base.id) {
      const combined = reconcile(previous.base.data, previous.s, base.data)
      if (combined.conflict) {
        blocked.current = true
        ask(base)
        message('Samtidige ændringer')
        return
      }
      save({ base, s: combined.data })
    } else save({ base, s: base.data })
    message('')
    ask(undefined)
    blocked.current = false
  }
  async function sync() {
    if (busy.current || blocked.current || !ref.current || document.hidden) return
    busy.current = true
    try {
      const { base, s } = ref.current
      if (base && !same(base.data, s)) {
        try {
          const { version } = await post({
            action: 'save',
            id: base.id,
            version: base.version,
            data: s,
          })
          if (ref.current.base === base) save({ ...ref.current, base: { ...base, version, data: s } })
          if (same(ref.current.s, s)) message('')
          return
        } catch (e) {
          if ((e as { status: number }).status !== 409) throw e
        }
      }
      const res = await fetch('/api/family', { cache: 'no-store', signal: AbortSignal.timeout(10000) })
      if (!res.ok) throw Error()
      const row = await res.json()
      setup(!!(row.configured || row.id))
      if (ref.current.base !== base) return
      if (base && row.id !== base.id) {
        message('Log ind igen for at synkronisere.')
        return
      }
      if (!row.id) {
        if (navigator.onLine) message('')
        return
      }
      if (!base) {
        accept(row)
        return
      }
      const { data, conflict } = reconcile(base.data, ref.current.s, row.data)
      if (conflict) {
        blocked.current = true
        ask(row)
        message('Samtidige ændringer')
        return
      }
      save({ s: data, base: row })
      message('')
    } catch (e) {
      message((e as { status?: number }).status ? (e as Error).message : 'Offline · Gemt på enheden')
    } finally {
      busy.current = false
    }
  }
  useEffect(() => {
    try {
      const current = localStorage.getItem('nemt-v1')
      const v = JSON.parse(current ?? localStorage.getItem('aftensmad-v1') ?? 'null')
      if (v && schema.safeParse(v.s).success) {
        ref.current = v
        set(v)
        if (!current) {
          localStorage.setItem('nemt-v1', JSON.stringify(v))
          localStorage.removeItem('aftensmad-v1')
        }
      }
    } catch {}
    try {
      document.documentElement.dataset.theme = localStorage.theme || 'auto'
    } catch {}
    if (!ref.current) save({ s: seed(today()) })
    sync()
    const tick = setInterval(() => {
      if (ref.current?.base) sync()
    }, 30000)
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator)
      navigator.serviceWorker.register('/sw.js').catch(() => message('Offlinevisning er ikke klar.'))
    return () => {
      clearInterval(tick)
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])
  useEffect(() => {
    if (!local?.base || same(local.base.data, local.s)) return
    const t = setTimeout(sync, 450)
    return () => clearTimeout(t)
  }, [local])
  return {
    local,
    status,
    update,
    accept,
    conflict,
    configured,
    async logout() {
      if (!same(ref.current?.s, ref.current?.base?.data))
        throw Error('Synkronisér dine ændringer før du logger ud.')
      await post({ action: 'logout' })
      localStorage.removeItem('nemt-v1')
      localStorage.removeItem('aftensmad-v1')
      location.reload()
    },
    resolve(mine: boolean) {
      if (!conflict || !local?.base) return
      const s = mine ? reconcile(local.base.data, local.s, conflict.data).data : conflict.data
      save({ base: conflict, s })
      blocked.current = false
      ask(undefined)
      message('')
    },
  }
}
