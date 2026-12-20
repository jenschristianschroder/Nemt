import { useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, Link2, RefreshCw, ShieldCheck, Unlink } from 'lucide-react'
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

type Access = {
  active: boolean
  expires?: string
  lastRead?: string
  lastChangeCheck?: string
  pending?: boolean
  shopping?: boolean
  shoppingWrite?: boolean
  lastAddition?: string | null
  replies?: boolean
  replyName?: string | null
  lastReply?: string | null
}
const stamp = (time: string) =>
  new Date(time).toLocaleString('da-DK', {
    timeZone: 'Europe/Copenhagen',
    dateStyle: 'medium',
    timeStyle: 'medium',
  })

export function DotSettings({ s, person, handle }: Omit<CopyProps, 'd'> & { handle: string }) {
  const [open, expand] = useState(false)
  const [d, select] = useState(today)
  return (
    <details className="dotSettings" onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>
        <Link2 />
        ChatGPT og Dot
      </summary>
      {open && (
        <>
          <p>Kopiér én middag uden at forbinde en konto.</p>
          <DateField label="Middag" value={d} change={select} />
          {dinnerDate.safeParse(d).success && <DinnerCopy s={s} person={person} d={d} />}
          <Connection key={person} handle={handle} />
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
  async function perform(action: 'status' | 'revoke' | 'stopReplies' | 'stopShoppingWrite') {
    wait(true)
    warn('')
    show('')
    select('')
    confirm(false)
    try {
      const data = await post({ action, handle }, 'dot')
      set(data)
      if (action === 'stopReplies') show('Middagssvar er slået fra. Læseadgangen fortsætter.')
      if (action === 'stopShoppingWrite') show('Tilføjelse af varer er slået fra.')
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
        {access?.active
          ? access.pending
            ? 'Afventer ChatGPT'
            : 'Forbundet med ChatGPT'
          : 'Forbind med ChatGPT'}
      </strong>
      {access?.active ? (
        <>
          <p>
            {access.pending
              ? 'Afslut forbindelsen i ChatGPT.'
              : (access.replyName || access.shoppingWrite ? 'Læseadgang' : 'Kun læseadgang') +
                (access.shopping
                  ? ' til madplanen og indkøb til de gemte middage.'
                  : ' til madplanen.')}
          </p>
          {!access.pending && (
            <details className="replyAccess">
              <summary>
                {access.replyName ? 'Middagssvar som ' + access.replyName : 'Svar på aftensmad'}
              </summary>
              {access.replyName ? (
                <>
                  <p>Prøv “Jeg kommer sent i morgen”. Tjek forslaget, og bekræft dit svar.</p>
                  {access.lastReply && <small>Seneste svar · {stamp(access.lastReply)}</small>}
                </>
              ) : (
                <p>
                  {access.replies ? 'Din profil er ændret. ' : ''}
                  Tjek din tilknytning under Min profil i Nemt, opdatér Nemt under Plugins i ChatGPT, og
                  forbind igen. Sæt flueben ved dine egne middagssvar.
                </p>
              )}
              {access.replies && (
                <button className="row wide" disabled={busy} onClick={() => perform('stopReplies')}>
                  Slå middagssvar fra
                </button>
              )}
            </details>
          )}
          {!access.pending && (
            <details className="replyAccess">
              <summary>Tilføj varer · {access.shoppingWrite ? 'Til' : 'Fra'}</summary>
              {access.shoppingWrite ? (
                <>
                  <p>
                    Prøv “Tilføj tandpasta og to pakker servietter”. Bekræft varerne og ugen, før de
                    gemmes.
                  </p>
                  {access.lastAddition && <small>Sidst tilføjet · {stamp(access.lastAddition)}</small>}
                  <button
                    className="row wide"
                    disabled={busy}
                    onClick={() => perform('stopShoppingWrite')}
                  >
                    Slå tilføjelse af varer fra
                  </button>
                </>
              ) : (
                <p>
                  Opdatér Nemt under Plugins i ChatGPT, og forbind igen. Sæt flueben ved “Tillad at
                  tilføje varer”.
                </p>
              )}
            </details>
          )}
          {!access.pending && !access.shopping && (
            <>
              <small>
                Vil du også dele indkøb? Opdatér Nemt under Plugins i ChatGPT, og forbind igen for at
                give adgang.
              </small>
              <a className="line" href="https://chatgpt.com/plugins" rel="noreferrer" target="_blank">
                <ExternalLink /> Åbn Plugins i ChatGPT
              </a>
            </>
          )}
          <div className="dotState">
            <b>{access.lastRead ? 'Seneste opslag' : 'Ingen opslag endnu'}</b>
            {access.lastRead && <small>{stamp(access.lastRead)}</small>}
            {!access.pending && (
              <small>
                {access.lastChangeCheck
                  ? 'Seneste tjek af ændringer · ' + stamp(access.lastChangeCheck)
                  : 'Ingen tjek af ændringer endnu'}
              </small>
            )}
            {access.expires && <small>Udløber {stamp(access.expires)}</small>}
          </div>
          {!access.pending && (
            <details>
              <summary>Tjek ændringer med Dot</summary>
              <p>
                Opdatér Nemt under Plugins i ChatGPT. Spørg din Dot, om der er middage, I skal tage
                stilling til.
              </p>
              <small>
                Nemt sender ingen automatiske beskeder. Test først, om din Dot kan tjekke på et aftalt
                tidspunkt. Tryk på Tjek status bagefter, og sammenlign tidspunktet ovenfor med svaret
                fra Dot.
              </small>
              <button
                className="row wide"
                onClick={() =>
                  copy(
                    'Lav én test om fem minutter. Kald Nemt get_dinner_changes uden since på det tidspunkt. Fortæl mig, om opslaget lykkedes, og angiv checkedAt. Hvis du ikke kan slå op, så sig det. Opret ingen gentagelser.',
                    'Testen er kopieret. Indsæt den i Dot.',
                  )
                }
              >
                <Copy /> Kopiér test til Dot
              </button>
            </details>
          )}
        </>
      ) : (
        access && (
          <>
            <p>
              Spørg ChatGPT eller din Dot, hvad I skal spise, og hvad I mangler at købe. Du kan også
              vælge at svare for din egen profil og tilføje varer efter bekræftelse.
            </p>
            <ol>
              <li>Kopiér serveradressen nedenfor.</li>
              <li>
                Åbn Plugins i ChatGPT på nettet. Vælg + og derefter <b>Add custom MCP server</b>.
              </li>
              <li>
                Kald den Nemt, indsæt adressen, og vælg OAuth med CIMD. Log ind i Nemt, og godkend
                læseadgang. Installér Nemt i ChatGPT.
              </li>
            </ol>
            <button
              className="row wide"
              disabled={busy}
              onClick={() => copy(url, 'Serveradressen er kopieret.')}
            >
              <Copy /> Kopiér serveradresse
            </button>
            <a className="line" href="https://chatgpt.com/plugins" rel="noreferrer" target="_blank">
              <ExternalLink /> Åbn Plugins i ChatGPT
            </a>
            <small>
              Mulighederne afhænger af din ChatGPT-konto. Du kan altid kopiere en middag her.
            </small>
          </>
        )
      )}
      {copied && <small role="status">{copied}</small>}
      {manual && (
        <label>
          Markér og kopiér teksten
          <textarea
            className="dotCopy"
            readOnly
            rows={4}
            value={manual}
            onFocus={(e) => e.target.select()}
          />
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
          <p>
            ChatGPT og din Dot kan ikke længere hente madplan, se indkøb, tilføje varer eller svare for
            dig. Det, de allerede har set, kan stadig være gemt.
          </p>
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
          <button className="line" onClick={() => perform('status')}>
            <RefreshCw />
            Tjek status
          </button>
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
