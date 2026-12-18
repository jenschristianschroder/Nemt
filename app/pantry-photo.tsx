import { useEffect, useRef, useState } from 'react'
import { Camera, ImagePlus, ScanLine } from 'lucide-react'
import { screenshot } from '../lib/image'
import type { Scan } from '../lib/read-pantry'
import { sessionFetch } from './session'

export function PantryPhoto({
  ai,
  review,
  skip,
}: {
  ai: boolean
  review: (result: Scan) => void
  skip: () => void
}) {
  const [image, setImage] = useState(''),
    [error, warn] = useState(''),
    [busy, setBusy] = useState('')
  const camera = useRef<HTMLInputElement>(null),
    file = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  // Cancels both local decoding and remote work from the UI's perspective, even
  // if the device or provider finishes after the sheet has disappeared.
  useEffect(() => () => active.current?.abort(), [])
  function start(label: string) {
    active.current?.abort()
    const control = new AbortController()
    active.current = control
    warn('')
    setBusy(label)
    return control.signal
  }
  async function prepare(input: HTMLInputElement) {
    const original = input.files?.[0]
    if (!original) return
    input.value = ''
    const signal = start('Klargør foto …')
    setImage('')
    try {
      const jpeg = await screenshot(original, true)
      if (!signal.aborted) setImage(jpeg)
    } catch {
      if (!signal.aborted)
        warn(
          'Kan ikke åbne fotoet. Prøv et mindre JPG- eller PNG-billede, vælg fra listen eller skriv varerne.',
        )
    } finally {
      if (!signal.aborted) setBusy('')
    }
  }
  async function scan() {
    const signal = start('Leder efter varer …')
    try {
      const response = await sessionFetch('/api/pantry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(52000)]),
      })
      if (!response.ok) throw Error()
      const result: Scan = await response.json()
      if (signal.aborted) return
      if (result.likely.length || result.maybe.length) review(result)
      else warn('Ingen tydelige varer. Prøv et nærmere foto, eller skriv varerne.')
    } catch {
      if (!signal.aborted)
        warn('Kunne ikke læse fotoet. Prøv igen, vælg fra listen eller skriv varerne.')
    } finally {
      if (!signal.aborted) setBusy('')
    }
  }
  function cancel() {
    active.current?.abort()
    skip()
  }
  return (
    <div className="pantryPhoto">
      <h2>Køleskab, krydderier og køkkenskabe</h2>
      <p>Tag ét foto ad gangen. Sørg for godt lys, og vend etiketterne frem.</p>
      {!ai ? (
        <p className="hint">Foto kræver AI. Du kan stadig vælge fra listen eller skrive varerne.</p>
      ) : (
        <>
          {image && <img src={image} alt="Dit valgte foto" />}
          <input
            hidden
            ref={camera}
            aria-label="Kamera"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => prepare(e.currentTarget)}
          />
          <input
            hidden
            ref={file}
            aria-label="Billedbibliotek"
            type="file"
            accept="image/*"
            onChange={(e) => prepare(e.currentTarget)}
          />
          {!busy && (
            <div className="pair">
              <button className="outline" onClick={() => camera.current?.click()}>
                <Camera />
                Tag foto
              </button>
              <button className="outline" onClick={() => file.current?.click()}>
                <ImagePlus />
                Vælg foto
              </button>
            </div>
          )}
          <small>
            Når du vælger <b>Scan foto</b>, sendes en kopi uden billedmetadata til OpenAI. Nemt gemmer
            ikke fotoet. Du vælger selv, hvad der er på lager.
          </small>
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          <div className="planFooter">
            {busy ? (
              <p role="status">{busy}</p>
            ) : (
              image && (
                <button className="primary" onClick={scan}>
                  <ScanLine />
                  Scan foto
                </button>
              )
            )}
            <button className="skipPhoto wide" onClick={cancel}>
              Spring foto over
            </button>
          </div>
        </>
      )}
    </div>
  )
}
