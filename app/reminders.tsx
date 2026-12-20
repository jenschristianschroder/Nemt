import { useEffect, useMemo, useState } from 'react'
import { Bell, ChevronRight, Smartphone } from 'lucide-react'
import { defaults, quiet, reminders, type Reminders, type Reminder, type Kind } from '../lib/reminders'
import { post, type useFamily } from './session'

type Family = ReturnType<typeof useFamily>
type DeviceState = {
  status: 'loading' | 'install' | 'unsupported' | 'unavailable' | 'blocked' | 'ready' | 'on' | 'error'
  key?: string
  endpoint?: string
}

function Device({ membershipId, personId }: { membershipId: string; personId: string }) {
  const [device, set] = useState<DeviceState>({ status: 'loading' })
  const [busy, wait] = useState(false)
  const [notice, report] = useState('')
  const [error, warn] = useState('')
  const [refresh, reload] = useState(0)
  const { status } = device
  const on = status === 'on'
  useEffect(() => {
    let current = true
    async function check(): Promise<DeviceState> {
      const ios =
        /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
      if (
        ios &&
        !matchMedia('(display-mode: standalone)').matches &&
        !(navigator as Navigator & { standalone?: boolean }).standalone
      )
        return { status: 'install' }
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
        return { status: 'unsupported' }
      if (Notification.permission === 'denied') return { status: 'blocked' }
      const worker = await navigator.serviceWorker.getRegistration('/')
      const sub = await worker?.pushManager.getSubscription()
      const endpoint = sub?.endpoint || ''
      const result = await post({ action: 'status', membershipId, personId, endpoint }, 'push')
      if (!result.available) return { status: 'unavailable' }
      return {
        status: result.enabled && sub && Notification.permission === 'granted' ? 'on' : 'ready',
        key: result.publicKey,
        endpoint,
      }
    }
    check()
      .then((v) => {
        if (current) set(v)
      })
      .catch(() => {
        if (current) set({ status: 'error' })
      })
    return () => {
      current = false
    }
  }, [membershipId, personId, refresh])

  async function change(action: 'enable' | 'disable' | 'test') {
    wait(true)
    warn('')
    report('')
    const user = { action, membershipId, personId }
    try {
      if (action === 'test') {
        const result = await post({ ...user, endpoint: device.endpoint }, 'push')
        if (!result.queued) throw Error()
        report('Testen er sendt til køen. Se efter en notifikation på denne enhed.')
      } else if (action === 'disable') {
        await post(user, 'push')
        set({ status: 'ready', key: device.key })
        const worker = await navigator.serviceWorker.getRegistration('/')
        await (await worker?.pushManager.getSubscription())?.unsubscribe()
        worker?.active?.postMessage('clear-notifications')
      } else {
        // iOS requires the permission prompt to follow a deliberate tap.
        const permission = await Notification.requestPermission()
        if (permission === 'denied') {
          set({ status: 'blocked' })
          return
        }
        if (permission !== 'granted') {
          report('Du har ikke givet tilladelse.')
          return
        }
        const worker = await navigator.serviceWorker.register('/sw.js')
        const manager = (worker.active ? worker : await navigator.serviceWorker.ready).pushManager
        const previous = await manager.getSubscription()
        if (previous) await previous.unsubscribe()
        const sub = await manager.subscribe({ userVisibleOnly: true, applicationServerKey: device.key })
        try {
          const result = await post({ ...user, subscription: sub.toJSON() }, 'push')
          if (!result.enabled) throw Error()
          set({ status: 'on', endpoint: sub.endpoint, key: device.key })
        } catch (e) {
          await sub.unsubscribe().catch(() => {})
          throw e
        }
      }
    } catch (e) {
      warn(
        (e as { status: number }).status
          ? (e as Error).message
          : 'Kunne ikke opdatere notifikationer. Tjek forbindelsen og enhedens tilladelser.',
      )
    } finally {
      wait(false)
    }
  }
  return (
    <section className="pushDevice">
      <strong className="line">
        <Smartphone />
        Denne enhed
      </strong>
      <small>
        {
          {
            loading: 'Tjekker notifikationer …',
            install:
              'Åbn Nemt i Safari. Vælg Del → Føj til hjemmeskærm, og åbn derefter appen fra hjemmeskærmen. Kræver iOS 16.4 eller nyere.',
            unsupported: 'Denne browser understøtter ikke push. Du kan stadig se påmindelser i Nemt.',
            unavailable: 'Push er ikke aktiv her. Dine påmindelser vises stadig i Nemt.',
            blocked:
              'Notifikationer er blokeret. Tillad dem i enhedens indstillinger for Nemt, og prøv igen.',
            ready:
              'Få besked, også når Nemt er lukket. Du skal tilmelde hver enhed, du vil have beskeder på.',
            on: 'Du får de valgte beskeder her, indtil du logger ud, eller dit login udløber.',
            error: 'Enhedens status kunne ikke hentes.',
          }[status]
        }
      </small>
      {status === 'ready' && (
        <button className="primary wide" disabled={busy} onClick={() => change('enable')}>
          <Bell />
          Slå push til
        </button>
      )}
      {on && (
        <>
          <button className="outline wide" disabled={busy} onClick={() => change('test')}>
            Send testnotifikation
          </button>
          <button className="planLink" disabled={busy} onClick={() => change('disable')}>
            Slå push fra på denne enhed
          </button>
        </>
      )}
      {['error', 'blocked'].includes(status) && (
        <button className="planLink" onClick={() => reload((v) => v + 1)}>
          Prøv igen
        </button>
      )}
      {notice && <small role="status">{notice}</small>}
      {error && <small role="alert">{error}</small>}
    </section>
  )
}

const labels = {
  reply: 'Jeg mangler at svare',
  cooking: 'Jeg laver mad',
  tasks: 'Hjælp og opvask',
  shopping: 'Manglende indkøb',
  changes: 'Ændringer i madplanen',
  discreet: 'Skjul detaljer på låseskærmen',
}
export function ReminderSettings({
  family,
  busy,
  update,
}: {
  family: Family
  busy: boolean
  update: (value: Reminders) => void
}) {
  const { base } = family.local!
  const p = base.preferences.reminders ?? defaults
  function toggle(key: Kind | 'discreet', detail?: string) {
    return (
      <button
        className="row wide"
        role="switch"
        aria-label={labels[key]}
        aria-checked={p[key]}
        disabled={busy}
        onClick={() => update({ ...p, [key]: !p[key] })}
      >
        <span className="grow">
          {labels[key]}
          {detail && <small>{detail}</small>}
        </span>
        <span className="preferenceToggle" aria-hidden="true" />
      </button>
    )
  }
  function time(key: 'quietFrom' | 'quietUntil' | 'replyAt' | 'shopAt', title: string) {
    return (
      <label>
        {title}
        <select
          disabled={busy}
          value={p[key]}
          onChange={(e) => update({ ...p, [key]: e.target.value })}
        >
          {Array.from({ length: 96 }, (_, i) => {
            const t =
              String(Math.floor(i / 4)).padStart(2, '0') + ':' + String((i % 4) * 15).padStart(2, '0')
            return <option key={t}>{t}</option>
          })}
        </select>
      </label>
    )
  }
  if (!base.personId)
    return <p>En ejer skal tilknytte din profil, før du kan få personlige påmindelser.</p>
  return (
    <div className="reminderSettings">
      <p>
        Vælg, hvad du vil se i <b>I aften</b>. Dine valg gælder kun dit login.
      </p>
      <Device
        key={base.membershipId + base.personId}
        membershipId={base.membershipId}
        personId={base.personId}
      />
      <h3>Mine beskeder</h3>
      {toggle('reply', 'Dagen før en middag, hvor jeg er med')}
      {p.reply && time('replyAt', 'Mind mig om at svare kl.')}
      {toggle('cooking', 'Før jeg skal starte på maden')}
      {toggle('tasks', 'Når jeg skal hjælpe eller vaske op')}
      {(p.cooking || p.tasks) && (
        <>
          <label>
            Varsel før start
            <select
              disabled={busy}
              value={p.lead}
              onChange={(e) => update({ ...p, lead: Number(e.target.value) })}
            >
              {[0, 5, 10, 15, 20, 30, 45, 60, 90, 120].map((v) => (
                <option key={v} value={v}>
                  {v ? v + ' minutter' : 'Ved start'}
                </option>
              ))}
            </select>
          </label>
          <small>Kræver en spisetid på middagen eller i husstandens indstillinger.</small>
        </>
      )}
      {toggle('shopping', 'Hvis der mangler varer til min middag i dag')}
      {p.shopping && time('shopAt', 'Tjek indkøb kl.')}
      {toggle('changes', 'Push, når en ny ændring kræver en beslutning')}
      <h3>Forstyr ikke</h3>
      <small>
        Dansk tid. Påmindelser i denne periode springes over. Vælg samme tidspunkt for at slå pausen
        fra.
      </small>
      <div className="quietHours">
        {time('quietFrom', 'Fra')}
        {time('quietUntil', 'Til')}
      </div>
      {toggle('discreet', 'Vis kun, at der er en besked fra Nemt')}
    </div>
  )
}

export function PersonalReminders({
  family,
  time,
  show,
}: {
  family: Family
  time: number
  show: (r: Reminder) => void
}) {
  const { s, base } = family.local!
  const p = base.preferences.reminders
  const minute = Math.floor(time / 60000) * 60000
  const mine = useMemo(
    () =>
      !p || quiet(p, minute)
        ? []
        : reminders(s, base.personId, p, minute).filter((r) => r.due <= minute),
    [p, minute, s, base.personId],
  )
  if (!mine.length) return null
  return (
    <aside className="dinnerAlerts personalAlerts" aria-label="Mine påmindelser">
      {mine.map((r) => (
        <button key={r.kind + r.day} className="line wide" onClick={() => show(r)}>
          <Bell />
          <span className="grow">
            <b>{r.title}</b>
            <small>{r.body}</small>
          </span>
          <ChevronRight />
        </button>
      ))}
    </aside>
  )
}
