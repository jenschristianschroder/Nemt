'use client'

import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { post } from '../../session'

export function DinnerConsent({
  request,
  handle,
  shopping,
  offline,
}: {
  request: string
  handle: string
  shopping: boolean
  offline: boolean
}) {
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  async function respond(action: 'approve' | 'deny') {
    if (busy) return
    wait(true)
    warn('')
    try {
      const result = await post({ action, handle, request }, 'dot')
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
        <img className="accountPhoto" src="/food/0.webp" alt="" />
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
              <ShieldCheck /> Kun læseadgang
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
          <p>
            Adgangen gælder i {offline ? '90 dage' : 'én time'} og erstatter en tidligere forbindelse.
            Du kan afbryde den under Husstand og gæster.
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
            {busy ? 'Vent et øjeblik …' : 'Tillad læseadgang'}
          </button>
          <button className="wide" disabled={busy} onClick={() => respond('deny')}>
            Annuller
          </button>
        </div>
      </div>
    </main>
  )
}
