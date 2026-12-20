import { useEffect, useRef, useState } from 'react'
import { type Data, schema } from '../lib/model'
import { onlyMyReplies } from '../lib/attendance'
import { reconcile, same } from '../lib/sync'
import { canEditProfile, type Membership, type Preferences } from '../lib/household'
import { clearSnapshot, notifyTabs } from './sign-in'
type Snapshot = Membership & {
  preferences: Preferences
  recoveryEnabled: boolean
  aiConfigured: boolean
  data: Data
  id: string
  version: number
  handle: string
  personId?: string | null
  ai: boolean
  reorders?: boolean
  carryover?: boolean
}
type Saved = { s: Data; base: Snapshot }
const personalEdits = ({ s, base }: Saved) =>
  !same(s.attendance, base.data.attendance) || !same(s.ratings, base.data.ratings)
const expiredEvent = 'nemt-session-expired'
const waiting = 'Venter på synkronisering'

// Application API requests use 401 exclusively for loss of the Nemt session.
// The public sign-in form handles incorrect credentials separately.
export async function sessionFetch(path: string, init?: RequestInit) {
  const r = await fetch(path, init)
  if (r.status === 401) window.dispatchEvent(new Event(expiredEvent))
  return r
}
export async function post(body: unknown, api = 'family') {
  const r = await sessionFetch('/api/' + api, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(api === 'calendar' || api === 'pantry' ? 52000 : 26000),
  })
  const v = await r.json()
  if (!r.ok) throw Object.assign(Error(v.error || 'Forbindelsen blev afbrudt.'), { status: r.status })
  return v
}

// Restore pending changes only after the server identifies the same account and household.
function pending(row: Snapshot): Saved | undefined {
  try {
    const previous = JSON.parse(
      localStorage.getItem('nemt-v1') ?? localStorage.getItem('aftensmad-v1') ?? 'null',
    )
    if (
      previous?.base?.id === row.id &&
      previous.base.handle === row.handle &&
      previous.base.membershipId === row.membershipId &&
      schema.safeParse(previous.s).success &&
      schema.safeParse(previous.base.data).success &&
      !same(previous.s, previous.base.data)
    )
      return previous
  } catch {}
}
export function useFamily(expiresAt: number) {
  const [local, set] = useState<Saved>(),
    ref = useRef<Saved | undefined>(undefined),
    busy = useRef(false),
    [status, message] = useState(''),
    [slow, showWaiting] = useState(false),
    [conflict, ask] = useState<Snapshot>(),
    [locked, setLocked] = useState(false),
    [passwordChanged, setPasswordChanged] = useState(false)
  const blocked = useRef(false),
    stopped = useRef(false)
  function lock() {
    if (stopped.current) return
    const base = ref.current?.base
    if (base) clearSnapshot(base.membershipId)
    stopped.current = true
    ref.current = undefined
    set(undefined)
    ask(undefined)
    setLocked(true)
  }
  function save(next: Saved) {
    if (stopped.current) return
    ref.current = next
    set(next)
    try {
      localStorage.setItem('nemt-v1', JSON.stringify(next))
      localStorage.removeItem('aftensmad-v1')
    } catch {
      message('Lagerplads mangler. Ændringer kan gå tabt.')
    }
  }
  function update(s: Data) {
    if (!ref.current) return
    if (Date.now() >= expiresAt) return lock()
    // A quick undo can restore the saved plan before the debounced write starts.
    const pending = busy.current || !same(s, ref.current.base.data)
    save({ ...ref.current, s })
    message(pending ? waiting : '')
  }

  async function sync() {
    if (stopped.current) return
    if (Date.now() >= expiresAt) return lock()
    if (busy.current || document.hidden) return
    busy.current = true
    let denied = false
    try {
      const current = ref.current
      if (current && !blocked.current && !same(current.base.data, current.s)) {
        const { s, base } = current
        try {
          const { version } = await post({
            action: 'save',
            id: base.id,
            version: base.version,
            membershipId: base.membershipId,
            personId: base.personId ?? null,
            data: s,
          })
          if (ref.current?.base.version === base.version)
            save({ ...ref.current, base: { ...ref.current.base, version, data: s } })
          if (same(ref.current?.s, s)) message('')
          return
        } catch (e) {
          const status = (e as { status: number }).status
          if (status === 401) return lock()
          denied = status === 403
          if (!denied && status !== 409) throw e
        }
      }
      const res = await sessionFetch('/api/family', {
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      })
      if (!res.ok) throw Error()
      const row: Snapshot = await res.json()
      if (stopped.current) return
      if (!row.id || !row.handle || !row.data || Date.now() >= expiresAt) return lock()
      if (
        current &&
        (row.id !== current.base.id ||
          row.handle !== current.base.handle ||
          row.membershipId !== current.base.membershipId)
      )
        return lock()
      if (blocked.current || ref.current?.base !== current?.base) return
      let previous = ref.current ?? pending(row)
      // An owner may have connected a different profile during setup.
      // Keep shared edits, but never replay another person's pending answers.
      const changedProfile =
        previous && previous.base.personId !== row.personId && personalEdits(previous)
      if (previous && changedProfile) {
        previous = {
          base: previous.base,
          s: {
            ...previous.s,
            attendance: previous.base.data.attendance,
            ratings: previous.base.data.ratings,
          },
        }
      }
      if (previous) {
        // Keep shared offline work if a profile was claimed or an owner was demoted.
        const { s, base } = previous
        const safe = { ...s, people: { ...s.people }, suggest: { ...s.suggest } }
        if (!row.owner) safe.settings = base.data.settings
        safe.dismissed = base.data.dismissed
        if (!onlyMyReplies(base.data.attendance, s.attendance, row.personId ?? null))
          safe.attendance = base.data.attendance
        if (!onlyMyReplies(base.data.ratings, s.ratings, row.personId ?? null))
          safe.ratings = base.data.ratings
        for (const id of Object.keys({
          ...s.people,
          ...base.data.people,
          ...s.suggest,
          ...base.data.suggest,
        })) {
          const old = base.data.people[id]
          if (
            canEditProfile(row, id) &&
            row.data.people[id]?.type !== 'archived' &&
            !(id === base.personId && row.personId !== base.personId) &&
            (!old ||
              old.type === s.people[id]?.type ||
              (row.owner && old.type === 'once' && s.people[id]?.type === 'guest'))
          )
            continue
          if (base.data.people[id]) safe.people[id] = base.data.people[id]
          else if (s.people[id]?.type !== 'once') delete safe.people[id]
          if (base.data.suggest[id] === undefined) delete safe.suggest[id]
          else safe.suggest[id] = base.data.suggest[id]
        }
        if (!same(s, safe)) denied = true
        previous = { s: safe, base }
      }
      if (previous) {
        const { data, conflict } = reconcile(previous.base.data, previous.s, row.data)
        if (conflict) {
          blocked.current = true
          if (!ref.current || changedProfile || denied)
            save({
              ...previous,
              base: { ...row, data: previous.base.data, version: previous.base.version },
            })
          ask(row)
          message('Samtidige ændringer')
          return
        }
        save({ s: data, base: row })
      } else save({ s: row.data, base: row })
      message(
        denied
          ? 'Din adgang er ændret. Tjek familiens indstillinger.'
          : changedProfile
            ? 'Profilen er ændret. Dine svar blev ikke delt. Tjek Min profil.'
            : '',
      )
    } catch (e) {
      if (stopped.current) return
      message((e as { status?: number }).status ? (e as Error).message : 'Offline · Gemt på enheden')
    } finally {
      busy.current = false
    }
  }
  useEffect(() => {
    window.addEventListener(expiredEvent, lock)
    sync()
    const tick = setInterval(sync, 30000)
    // Session lifetime can exceed the browser's maximum single timeout.
    let timer: number
    const checkExpiry = () => {
      const remaining = expiresAt - Date.now()
      if (remaining <= 0) lock()
      else timer = window.setTimeout(checkExpiry, Math.min(remaining, 2_000_000_000))
    }
    checkExpiry()
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      clearInterval(tick)
      clearTimeout(timer)
      window.removeEventListener(expiredEvent, lock)
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [expiresAt])
  useEffect(() => {
    if (!local || same(local.base.data, local.s)) return
    const t = setTimeout(sync, 450)
    return () => clearTimeout(t)
  }, [local])
  // Avoid shifting the entire calendar under the user's finger on every tap.
  useEffect(() => {
    if (status !== waiting) {
      showWaiting(false)
      return
    }
    const timer = setTimeout(() => showWaiting(true), 1200)
    return () => clearTimeout(timer)
  }, [status])
  return {
    local,
    locked,
    passwordChanged,
    status: status === waiting && !slow ? '' : status,
    update,
    conflict,
    async setShoppingPreference(action: 'reorders' | 'carryover', enabled: boolean) {
      const handle = ref.current?.base.handle
      if (!handle) return
      await post({ action, handle, enabled })
      const latest = ref.current
      if (latest?.base.handle === handle)
        save({ ...latest, base: { ...latest.base, [action]: enabled } })
    },
    async manage(command: Record<string, unknown>) {
      const current = ref.current
      if (!current) return
      const { handle, id } = current.base
      const changesPlan =
        command.action === 'profileType' || command.action === 'relink' || !!command.archiveId
      if (changesPlan && (blocked.current || !same(current.s, current.base.data)))
        throw Object.assign(Error('Synkronisér dine ændringer, og prøv igen.'), { status: 409 })
      const result = await post({
        ...command,
        handle,
        membershipId: current.base.membershipId,
        ...(changesPlan && { version: current.base.version }),
      })
      const latest = ref.current
      if (
        latest &&
        latest.base.handle === handle &&
        latest.base.id === id &&
        latest.base.membershipId === result.membershipId
      ) {
        const { code, ...row } = result
        if (changesPlan || latest.base.personId !== row.personId) {
          // Don't relabel a pending offline draft with a different person's ID.
          if (
            latest.base.version <= row.version &&
            !blocked.current &&
            same(latest.s, latest.base.data)
          )
            save({ base: row, s: row.data })
          else void sync()
        } else if (latest.base.version <= row.version)
          save({ ...latest, base: { ...row, version: latest.base.version, data: latest.base.data } })
        return code as string | undefined
      }
    },
    async password(
      action: 'issue' | 'replace' | 'revoke' | 'change',
      current: string,
      password?: string,
    ) {
      const local = ref.current
      if (!local) return
      if (action === 'change' && (blocked.current || !same(local.s, local.base.data)))
        throw Object.assign(Error('Synkronisér dine ændringer før du skifter adgangskode.'), {
          status: 409,
        })
      const { handle, membershipId } = local.base
      const result = await post({ action, handle, current, password }, 'password')
      const latest = ref.current
      if (!latest || latest.base.membershipId !== membershipId) return
      if (action === 'change') {
        setPasswordChanged(true)
        lock()
        notifyTabs()
        return
      }
      // Only the status may enter the offline snapshot. Display the code once in the form.
      save({ ...latest, base: { ...latest.base, recoveryEnabled: result.recoveryEnabled } })
      return result.code as string | undefined
    },
    async logout() {
      if (!same(ref.current?.s, ref.current?.base.data))
        throw Object.assign(Error('Synkronisér dine ændringer før du logger ud.'), { status: 409 })
      await post({ action: 'logout' })
      lock()
      notifyTabs()
      location.replace('/')
    },
    resolve(mine: boolean) {
      if (!conflict || !local) return
      const s = mine ? reconcile(local.base.data, local.s, conflict.data).data : conflict.data
      save({ base: conflict, s })
      blocked.current = false
      ask(undefined)
      message('')
    },
  }
}
