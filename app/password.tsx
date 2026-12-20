import { useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, KeyRound, LockKeyhole } from 'lucide-react'
import type { useFamily } from './session'

const mismatch = 'De to adgangskoder er ikke ens.'
const offline = 'Tjek forbindelsen, og prøv igen.'
function NewPassword() {
  return (
    <>
      <label>
        Ny adgangskode (mindst 10 tegn)
        <input
          type="password"
          autoComplete="new-password"
          name="password"
          minLength={10}
          maxLength={150}
          required
        />
      </label>
      <label>
        Gentag ny adgangskode
        <input
          type="password"
          autoComplete="new-password"
          name="repeat"
          minLength={10}
          maxLength={150}
          required
        />
      </label>
      <p className="passwordNote">
        Du bliver logget ud på alle enheder. Dine forbindelser lukkes, og dine ubrugte invitationer og
        din gendannelseskode bliver ugyldige.
      </p>
    </>
  )
}

export function PasswordReset({ onClose }: { onClose: (done: boolean) => void }) {
  const [busy, wait] = useState(false)
  const [error, say] = useState('')
  return (
    <>
      <button className="line planLink" disabled={busy} onClick={() => onClose(false)}>
        <ChevronLeft /> Tilbage til login
      </button>
      <h1>Ny adgangskode</h1>
      <p>Brug den personlige engangskode, du har gemt fra Indstillinger.</p>
      <form
        method="post"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const { handle, code, password, repeat } = Object.fromEntries(new FormData(e.currentTarget))
          if (password !== repeat) return say(mismatch)
          wait(true)
          say('')
          try {
            const response = await fetch('/api/password', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'reset', handle, code, password }),
              signal: AbortSignal.timeout(26000),
            })
            const result = await response.json()
            if (response.ok && result.changed) onClose(true)
            else say(result.error || offline)
          } catch {
            say(offline)
          } finally {
            wait(false)
          }
        }}
      >
        <label>
          Brugernavn
          <input
            name="handle"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            required
            minLength={3}
            maxLength={80}
          />
        </label>
        <label>
          Gendannelseskode
          <input
            name="code"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            maxLength={80}
          />
        </label>
        <NewPassword />
        {error && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}
        <button className="primary wide" disabled={busy}>
          {busy ? 'Vent et øjeblik …' : 'Gem ny adgangskode'}
        </button>
      </form>
      <details className="passwordHelp">
        <summary>Har du ingen gendannelseskode?</summary>
        <p>
          Du kan kun nulstille adgangskoden med en kode, du har gemt på forhånd. Tjek gemte adgangskoder
          i din browser eller på din telefon. En invitation kan ikke bruges til at ændre din
          adgangskode.
        </p>
      </details>
    </>
  )
}

type Submit = ReturnType<typeof useFamily>['password']
type Action = Parameters<Submit>[0]
const actions = {
  issue: 'Opret gendannelseskode',
  replace: 'Erstat gendannelseskode',
  revoke: 'Slet gendannelseskode',
  change: 'Skift adgangskode',
}
export function PasswordSettings({
  handle,
  enabled,
  submit,
}: {
  handle: string
  enabled: boolean
  submit: Submit
}) {
  const [action, choose] = useState<Action>()
  const [busy, wait] = useState(false)
  const [error, say] = useState('')
  const [code, show] = useState('')
  const [copied, mark] = useState(false)
  const [notice, report] = useState('')
  function open(next?: Action) {
    choose(next)
    say('')
    report('')
    mark(false)
    show('')
  }
  function button(next: Action) {
    return (
      <button className={'row wide' + (next === 'revoke' ? ' danger' : '')} onClick={() => open(next)}>
        {next === 'change' ? <LockKeyhole /> : <KeyRound />}
        <span className="grow">{actions[next]}</span>
        <ChevronRight />
      </button>
    )
  }
  return (
    <div className="passwordSettings">
      <small>Logget ind som {handle}</small>
      {code ? (
        <>
          <h3>Gem din gendannelseskode</h3>
          <p>
            Du ser kun koden denne gang. Gem den et sikkert sted, fx i en adgangskodeapp. Del den ikke
            med andre.
          </p>
          <code className="recoveryCode">{code}</code>
          <button
            className="outline wide"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code)
                mark(true)
                say('')
              } catch {
                say('Markér koden, og kopiér den selv.')
              }
            }}
          >
            {copied ? <Check /> : <Copy />} {copied ? 'Kopieret' : 'Kopiér kode'}
          </button>
          <button className="primary wide" onClick={() => open()}>
            Jeg har gemt koden
          </button>
        </>
      ) : action ? (
        <form
          method="post"
          key={action}
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy) return
            const fields = new FormData(e.currentTarget)
            const password = fields.get('password')
            if (password !== fields.get('repeat')) return say(mismatch)
            say('')
            wait(true)
            try {
              const result = await submit(
                action,
                String(fields.get('current')),
                password ? String(password) : undefined,
              )
              open()
              if (result) show(result)
              if (action === 'revoke') report('Gendannelseskoden er slettet.')
            } catch (e) {
              say((e as { status?: number }).status ? (e as Error).message : offline)
            } finally {
              wait(false)
            }
          }}
        >
          <h3>{actions[action]}</h3>
          {action === 'issue' && <p>Koden vises én gang. Hav et sikkert sted klar til at gemme den.</p>}
          {action === 'replace' && <p>Den gamle kode stopper med at virke med det samme.</p>}
          {action === 'revoke' && <p>Du kan ikke længere gendanne dit login med den gemte kode.</p>}
          <input type="hidden" name="username" autoComplete="username" value={handle} />
          <label>
            Nuværende adgangskode
            <input
              name="current"
              type="password"
              autoComplete="current-password"
              minLength={10}
              maxLength={150}
              required
            />
          </label>
          {action === 'change' && <NewPassword />}
          <button className="primary wide" disabled={busy}>
            {busy ? 'Vent et øjeblik …' : actions[action]}
          </button>
          <button className="planLink" type="button" disabled={busy} onClick={() => open()}>
            Annuller
          </button>
        </form>
      ) : (
        <>
          {notice && (
            <p className="hint" role="status">
              {notice}
            </p>
          )}
          {button('change')}
          <h3>{enabled ? 'Din gendannelseskode er aktiv' : 'Hvis du glemmer adgangskoden'}</h3>
          <p>
            {enabled
              ? 'Brug din gemte kode én gang under “Glemt adgangskoden?” på loginsiden. Hvis du har mistet koden, kan du erstatte den her.'
              : 'Gem en personlig engangskode nu, så du kan vælge en ny adgangskode, hvis du glemmer den. Nemt sender ikke en kode på mail.'}
          </p>
          {button(enabled ? 'replace' : 'issue')}
          {enabled && button('revoke')}
        </>
      )}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
