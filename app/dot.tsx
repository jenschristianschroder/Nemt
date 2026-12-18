import { useEffect, useState } from 'react'
import { Check, Copy, KeyRound, Link2, RefreshCw, ShieldCheck, Unlink } from 'lucide-react'
import { type Data, today } from '../lib/model'
import { dinnerDate } from '../lib/dinner-link'
import { dinnerSummary, dinnerText } from '../lib/dinner-summary'
import { post } from './session'
import { DateField } from './ui'

type CopyProps = { s: Data; person?: string | null; d: string }
export function DinnerCopy({ s, person, d }: CopyProps) {
  const [result, set] = useState('')
  useEffect(() => set(''), [d])
  return (
    <>
      <button
        className="row wide"
        onClick={async () => {
          const text = dinnerText(dinnerSummary(s, d, person, location.origin))
          try {
            await navigator.clipboard.writeText(text)
            set('ok')
          } catch {
            set(text)
          }
        }}
      >
        {result === 'ok' ? <Check /> : <Copy />} Kopiér middagsplan
      </button>
      {result === 'ok' && <small role="status">Middagsplanen er kopieret.</small>}
      {result && result !== 'ok' && (
        <label>
          Markér og kopiér teksten
          <textarea
            className="dotCopy"
            readOnly
            rows={5}
            value={result}
            onFocus={(e) => e.target.select()}
          />
        </label>
      )}
    </>
  )
}

type Access = { active: boolean; expires?: string; lastRead?: string; key?: string }
const stamp = (time: string) =>
  new Date(time).toLocaleString('da-DK', {
    timeZone: 'Europe/Copenhagen',
    dateStyle: 'medium',
    timeStyle: 'short',
  })

export function DotSettings({ s, person, handle }: Omit<CopyProps, 'd'> & { handle: string }) {
  const [open, expand] = useState(false)
  const [d, select] = useState(today)
  return (
    <details className="dotSettings" onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>
        <Link2 />
        Aftensmad i Dot
      </summary>
      {open && (
        <>
          <p>Del en enkelt middag, eller giv Dot læseadgang til din husstands madplan.</p>
          <DateField label="Middag" value={d} change={select} />
          {dinnerDate.safeParse(d).success && <DinnerCopy s={s} person={person} d={d} />}
          <Connection handle={handle} />
        </>
      )}
    </details>
  )
}

function Connection({ handle }: { handle: string }) {
  const [access, set] = useState<Access>()
  const [busy, wait] = useState(true),
    [error, warn] = useState(''),
    [confirmation, confirm] = useState(false)
  const [copied, show] = useState(''),
    [manual, select] = useState('')
  const url = location.origin + '/api/mcp'
  useEffect(() => {
    let current = true
    post({ action: 'status', handle }, 'dot')
      .then((v) => {
        if (current) set(v)
      })
      .catch(() => {
        if (current) warn('Kunne ikke hente status. Tjek forbindelsen.')
      })
      .finally(() => {
        if (current) wait(false)
      })
    return () => {
      current = false
    }
  }, [handle])
  async function perform(action: 'status' | 'create' | 'revoke') {
    wait(true)
    warn('')
    show('')
    select('')
    confirm(false)
    try {
      const data = await post({ action, handle }, 'dot')
      set(data)
    } catch (e) {
      set(undefined)
      warn(
        (e as { status: number }).status
          ? (e as Error).message
          : 'Kunne ikke bekræfte ændringen. Tjek status igen.',
      )
    } finally {
      wait(false)
    }
  }
  async function copy(value: string, message: string) {
    try {
      await navigator.clipboard.writeText(value)
      select('')
      show(message)
    } catch {
      show('')
      select(value)
    }
  }
  return (
    <div className="dotAccess">
      <strong className="line">
        <ShieldCheck />
        Kun læseadgang
      </strong>
      <p>
        Dot kan hente én dato ad gangen fra alle uger. Du deler retten, spisetiden, dine opgaver og om
        planen skal tjekkes. Dot kan ikke ændre noget.
      </p>
      <small>
        Brug kun en app, der understøtter MCP med Streamable HTTP og en Bearer-nøgle. Sæt nøglen i
        appens godkendelsesfelt. Del den aldrig i en chat.
      </small>
      {access && (
        <button
          className="row wide"
          disabled={busy}
          onClick={() => copy(url, 'Serveradressen er kopieret.')}
        >
          <Copy />
          Kopiér serveradresse
        </button>
      )}
      {access?.active ? (
        <>
          {access.key && (
            <>
              <button
                className="primary"
                disabled={busy}
                onClick={() => copy(access.key!, 'Nøglen er kopieret.')}
              >
                <KeyRound />
                Kopiér nøgle
              </button>
              <small>
                Du kan kun kopiere nøglen nu. Den skjules, når du lukker eller tjekker status.
              </small>
            </>
          )}
          <div className="dotState">
            <b>{access.lastRead ? 'Seneste opslag' : 'Ingen opslag endnu'}</b>
            {access.lastRead && <small>{stamp(access.lastRead)}</small>}
            {access.expires && <small>Nøglen udløber {stamp(access.expires)}</small>}
          </div>
        </>
      ) : (
        access && (
          <>
            <button className="primary" disabled={busy} onClick={() => perform('create')}>
              <KeyRound />
              Opret nøgle
            </button>
            <small>Nøglen gælder i 90 dage. Du kan til enhver tid afbryde adgangen her.</small>
          </>
        )
      )}
      {copied && <small role="status">{copied}</small>}
      {manual && (
        <label>
          Markér og kopiér privat
          <input readOnly value={manual} onFocus={(e) => e.target.select()} />
        </label>
      )}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      {busy ? (
        <small role="status">Vent et øjeblik …</small>
      ) : confirmation ? (
        <>
          <p>Den nuværende nøgle stopper med at virke med det samme.</p>
          <div className="spread">
            <button onClick={() => confirm(false)}>Annuller</button>
            <button className="line" onClick={() => perform('revoke')}>
              <Unlink />
              Afbryd nu
            </button>
          </div>
        </>
      ) : (
        <div className="spread">
          {(access?.active || !access) && (
            <button className="line" onClick={() => perform('status')}>
              <RefreshCw />
              Tjek status
            </button>
          )}
          {access?.active && (
            <button className="line" onClick={() => confirm(true)}>
              <Unlink />
              Afbryd adgang
            </button>
          )}
        </div>
      )}
    </div>
  )
}
