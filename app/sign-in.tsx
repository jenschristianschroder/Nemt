'use client'

import { useEffect, useState } from 'react'
import { linkedShopping, shoppingPath } from '../lib/shopping-link'
import { linkedDinner } from '../lib/dinner-link'
import { photo } from '../lib/recipes'
import { ArrowRight, ChevronLeft, Eye, EyeOff, RefreshCw } from 'lucide-react'
import { PasswordReset } from './password'
import { type AccessStep, SignupChoices, SetupHousehold } from './onboarding'
import type { HouseholdSetup } from '../lib/onboarding'

export const authChange = 'nemt-auth-change'
export function clearSnapshot(membershipId?: string) {
  try {
    const cached = JSON.parse(localStorage.getItem('nemt-v1') || 'null')?.base
    if (membershipId && membershipId !== cached?.membershipId) return
    localStorage.removeItem('nemt-v1')
    localStorage.removeItem('aftensmad-v1')
    if (cached) {
      sessionStorage.removeItem('nemt-store:' + cached.accountId)
      sessionStorage.removeItem('nemt-shopping:' + cached.id + ':' + cached.handle)
    }
  } catch {}
}
export function notifyTabs() {
  try {
    localStorage.setItem(authChange, crypto.randomUUID())
  } catch {}
  try {
    navigator.serviceWorker?.controller?.postMessage('clear-notifications')
  } catch {}
}

export function Setup() {
  useEffect(() => {
    try {
      document.documentElement.dataset.theme = localStorage.theme || 'auto'
    } catch {}
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator)
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    const changed = (event: StorageEvent) => {
      if (event.key === authChange || event.key === null) {
        document.body.hidden = true
        location.replace('/')
      }
    }
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload()
    }
    const hide = () => {
      document.body.hidden = true
    }
    window.addEventListener('storage', changed)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', resume)
    return () => {
      window.removeEventListener('storage', changed)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', resume)
    }
  }, [])
  return null
}

export function SignIn({
  invalidCookie = false,
  unavailable = false,
  expired = false,
  authorize = false,
  passwordChanged = false,
}: {
  invalidCookie?: boolean
  unavailable?: boolean
  expired?: boolean
  authorize?: boolean
  passwordChanged?: boolean
}) {
  const [step, setStep] = useState<AccessStep>('login')
  const [setup, remember] = useState<HouseholdSetup>()
  const register = step !== 'login'
  const [reset, recover] = useState(false)
  const [changed, report] = useState(passwordChanged)
  const [rejoin, allowRejoin] = useState(false)
  const [visible, reveal] = useState(false)
  const [busy, wait] = useState(false)
  const [error, say] = useState('')
  function go(next: AccessStep) {
    if (next !== 'new' && next !== 'setup') remember(undefined)
    setStep(next)
    report(false)
    allowRejoin(false)
    reveal(false)
    say('')
    document.querySelector('.accountPage')?.scrollTo(0, 0)
  }
  // A direct reload after revocation can skip the mounted app's 401 handler.
  useEffect(() => {
    if (invalidCookie) clearSnapshot()
  }, [invalidCookie])

  return (
    <main className="accountPage">
      <div className="accountCard">
        <img className="accountPhoto" src={photo(0)} alt="" />
        <div className="accountBody">
          <div className="brand">
            <img src="/mark.svg" alt="" />
            Nemt
          </div>
          {unavailable ? (
            <>
              <h1>Ingen forbindelse</h1>
              <p role="alert">Vi kan ikke bekræfte dit login lige nu. Prøv igen om lidt.</p>
              <button className="primary wide" onClick={() => location.reload()}>
                <RefreshCw />
                Prøv igen
              </button>
            </>
          ) : reset ? (
            <PasswordReset
              onClose={(done) => {
                recover(false)
                report(done)
              }}
            />
          ) : step === 'choose' ? (
            <SignupChoices go={go} />
          ) : step === 'setup' ? (
            <SetupHousehold
              initial={setup}
              back={() => go('choose')}
              next={(details) => {
                remember(details)
                go('new')
              }}
            />
          ) : (
            <>
              {register && (
                <button
                  className="line planLink"
                  disabled={busy}
                  onClick={() => go(step === 'new' ? 'setup' : 'choose')}
                >
                  <ChevronLeft /> {step === 'new' ? 'Ret husstand' : 'Tilbage'}
                </button>
              )}
              <h1>{register ? 'Opret login' : 'Log ind'}</h1>
              <p role={changed ? 'status' : undefined}>
                {changed ? (
                  'Adgangskoden er ændret. Log ind med din nye adgangskode, og opret en ny gendannelseskode i Indstillinger.'
                ) : step === 'new' && setup ? (
                  <>
                    {setup.owner.name} bliver ejer af <b>{setup.name || 'Min husstand'}</b>. Kun du får
                    login nu.
                  </>
                ) : step === 'sample' ? (
                  'Du opretter en husstand med en eksempeluge, som du selv kan ændre.'
                ) : step === 'join' ? (
                  'Brug koden fra en ejer. Du får den profil, der er valgt til dig.'
                ) : expired ? (
                  'Din session er udløbet. Log ind igen for at fortsætte.'
                ) : authorize ? (
                  'Log ind i Nemt for at vælge, om ChatGPT og din Dot må se madplanen.'
                ) : (
                  'Se familiens madplan, opskrifter og indkøb.'
                )}
              </p>
              <form
                method="post"
                key={step}
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (busy) return
                  const fields = Object.fromEntries(new FormData(e.currentTarget))
                  wait(true)
                  say('')
                  try {
                    const response = await fetch('/api/family', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(
                        register
                          ? {
                              ...fields,
                              action: 'register',
                              registration: step,
                              setup: step === 'new' ? setup : undefined,
                            }
                          : { ...fields, action: 'login' },
                      ),
                      signal: AbortSignal.timeout(26000),
                    })
                    const result = await response.json()
                    if (!response.ok || !result.id) {
                      if (!register && response.status === 403) allowRejoin(true)
                      say(result.error || 'Login mislykkedes. Prøv igen.')
                      wait(false)
                      return
                    }
                    notifyTabs()
                    if (authorize) return location.reload()
                    const linked = linkedDinner(location.search)
                    const trip = linkedShopping(location.search)
                    location.replace(linked ? '/?middag=' + linked : trip ? shoppingPath(trip) : '/')
                  } catch {
                    say('Tjek din forbindelse, og prøv igen.')
                    wait(false)
                  }
                }}
              >
                <label>
                  Brugernavn
                  <input
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    required
                    minLength={3}
                    maxLength={80}
                    name="handle"
                  />
                </label>
                <div className="passwordField">
                  <label htmlFor="password">Adgangskode{register ? ' (mindst 10 tegn)' : ''}</label>
                  <input
                    id="password"
                    autoComplete={register ? 'new-password' : 'current-password'}
                    name="password"
                    required
                    type={visible ? 'text' : 'password'}
                    minLength={10}
                    maxLength={150}
                  />
                  <button
                    type="button"
                    className="icon"
                    aria-label={visible ? 'Skjul adgangskode' : 'Vis adgangskode'}
                    onClick={() => reveal(!visible)}
                  >
                    {visible ? <EyeOff /> : <Eye />}
                  </button>
                </div>
                {(step === 'join' || rejoin) && (
                  <label>
                    {register ? 'Invitationskode' : 'Ny invitationskode'}
                    <input
                      name="invite"
                      required={register}
                      pattern=".*\S.*"
                      autoCapitalize="none"
                      autoCorrect="off"
                      autoComplete="off"
                      maxLength={100}
                    />
                    {register && <small>Koden kan bruges én gang inden for 48 timer.</small>}
                  </label>
                )}
                {step === 'sample' && (
                  <label>
                    Min eksempelprofil
                    <select name="personId" defaultValue="" required>
                      <option value="" disabled>
                        Vælg din profil
                      </option>
                      <option value="a">Far</option>
                      <option value="b">Mor</option>
                      <option value="c">Datter</option>
                    </select>
                    <small>Du kan ændre navn og kost under Min profil.</small>
                  </label>
                )}
                {error && (
                  <p className="warn" role="alert">
                    {error}
                  </p>
                )}
                <button className="primary wide" disabled={busy}>
                  {busy ? 'Vent et øjeblik …' : register ? 'Opret konto' : 'Log ind'}
                  <ArrowRight />
                </button>
              </form>
              {!register && (
                <button
                  className="planLink forgotPassword"
                  disabled={busy}
                  onClick={() => {
                    say('')
                    allowRejoin(false)
                    reveal(false)
                    recover(true)
                  }}
                >
                  Glemt adgangskoden?
                </button>
              )}
              <div className="accountSwitch">
                {register ? 'Har du allerede et login?' : 'Ny i Nemt?'}{' '}
                <button disabled={busy} onClick={() => go(register ? 'login' : 'choose')}>
                  {register ? 'Log ind' : 'Opret login'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  )
}
