'use client'

import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { post } from '../../session'
import { photo } from '../../../lib/recipes'

export function DinnerConsent({
  request,
  handle,
  shopping,
  write,
  reply,
  profile,
  offline,
}: {
  request: string
  handle: string
  shopping: boolean
  write: boolean
  reply: boolean
  profile?: { id: string; name: string }
  offline: boolean
}) {
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [enabled, setEnabled] = useState(false)
  const [adding, setAdding] = useState(false)
  async function respond(action: 'approve' | 'deny') {
    if (busy) return
    wait(true)
    warn('')
    try {
      const result = await post(
        {
          action,
          handle,
          request,
          replyAs: action === 'approve' && enabled ? profile?.id : undefined,
          shoppingWrite: (action === 'approve' && adding) || undefined,
        },
        'dot',
      )
      location.replace(result.redirect)
    } catch (e) {
      if ((e as { status: number }).status === 401) return location.reload()
      warn((e as { status: number }).status ? (e as Error).message : 'Tjek forbindelsen, og prøv igen.')
      wait(false)
    }
  }

  return (
    <main className="accountPage consentPage">
      <div className="accountCard">
        <img className="accountPhoto" src={photo(0)} alt="" />
        <div className="accountBody dotConsent">
          <div className="brand">
            <img src="/mark.svg" alt="" />
            Nemt
          </div>
          <h1>{shopping ? 'Del madplan og indkøb?' : 'Del madplanen med ChatGPT?'}</h1>
          <p>
            Logget ind som <b>{handle}</b>.
          </p>
          <div className="dotAccess">
            <strong className="line">
              <ShieldCheck /> {enabled || adding ? 'Læseadgang' : 'Kun læseadgang'}
            </strong>
            <p>
              ChatGPT og din Dot kan se retten, spisetiden, dine opgaver og hvilke middage der skal
              tjekkes, fx hvis der mangler en kok eller skal laves flere portioner.
            </p>
            {shopping && (
              <p>
                For gemte middage kan de også se ingredienser, mængder, pakkestørrelser og hvad der
                mangler.
              </p>
            )}
            <small>Ekstra varer, kalenderaftaler, allergier og familiens profiler deles ikke.</small>
          </div>
          {reply &&
            (profile ? (
              <label className="replyConsent">
                <input
                  type="checkbox"
                  checked={enabled}
                  disabled={busy}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                <span>
                  <b>Tillad mine middagssvar som {profile.name}</b>
                  <small>
                    ChatGPT og Dot kan vise dit svar, antal deltagere og portioner og gemme dit eget
                    svar efter din bekræftelse. Familien kan se svaret.
                  </small>
                </span>
              </label>
            ) : (
              <small>
                Vil du svare via ChatGPT eller Dot? Få først en ejer til at tilknytte din profil i Nemt,
                og forbind igen.
              </small>
            ))}
          {write && (
            <label className="replyConsent">
              <input
                type="checkbox"
                checked={adding}
                disabled={busy}
                onChange={(e) => setAdding(e.target.checked)}
              />
              <span>
                <b>Tillad at tilføje varer</b>
                <small>
                  ChatGPT og Dot kan føje varer til familiens indkøbsliste, når du har bekræftet dem. De
                  får ikke adgang til at læse, rette eller fjerne dine ekstra varer.
                </small>
              </span>
            </label>
          )}
          <p>
            Adgangen gælder i {offline ? '90 dage' : 'én time'} og erstatter en tidligere forbindelse.
            Du kan afbryde den under Indstillinger → Forbindelser.
          </p>
          <small>
            Din Dot kan selv slå op og huske tidligere svar, også efter du afbryder forbindelsen.
          </small>
          {error && (
            <p role="alert" className="warn">
              {error}
            </p>
          )}
          <button className="primary wide" disabled={busy} onClick={() => respond('approve')}>
            {busy
              ? 'Vent et øjeblik …'
              : adding
                ? 'Tillad den valgte adgang'
                : enabled
                  ? 'Tillad læsning og mine svar'
                  : 'Tillad læseadgang'}
          </button>
          <button className="wide" disabled={busy} onClick={() => respond('deny')}>
            Annuller
          </button>
        </div>
      </div>
    </main>
  )
}
