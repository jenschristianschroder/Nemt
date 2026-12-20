import { useRef, useState } from 'react'
import { Camera, Mic, Plus, RotateCw, CircleAlert } from 'lucide-react'
import { type Data } from '../lib/model'
import {
  addExtras,
  describeExtra,
  extras,
  parseLines,
  parseLine,
  suggestions,
  type Extra,
} from '../lib/extras'
import type { Proposal } from '../lib/read-extras'
import { type Trip, type TripItem, tripWeeks, wholeWeek, tripItems } from '../lib/trip'
import { PantryPhoto } from './pantry-photo'
import { Voice } from './voice'
import { Sheet, tick } from './ui'
import { tripLabel } from './trip'
import { post } from './session'

type Draft = { text: string; uncertain: boolean; selected: boolean; original?: Extra }
export function QuickShopping({
  s,
  scope,
  items,
  ai,
  enabled,
  dismiss,
  dismissed,
  save,
  added,
}: {
  s: Data
  scope: Trip
  items: TripItem[]
  ai: boolean
  enabled: boolean
  dismissed?: Data['dismissed']
  dismiss: (key: string, last: string) => Promise<void>
  save: (s: Data) => boolean
  added: (message: string) => void
}) {
  const weeks = tripWeeks(scope)
  const [week, choose] = useState(weeks[0])
  const [text, write] = useState('')
  const [mode, open] = useState<'' | 'voice' | 'photo'>('')
  const [rows, set] = useState<Draft[]>([])
  const [error, warn] = useState('')
  const request = useRef(0)
  const offers = enabled
    ? suggestions(
        { ...s, dismissed: { ...s.dismissed, ...dismissed } },
        scope.manual ? items : tripItems(s, { ...scope, manual: true }),
      )
    : []
  function close() {
    request.current++
    open('')
    set([])
    warn('')
  }
  function review(items: Proposal[]) {
    set(
      items.map(({ uncertain, ...v }) => ({
        text: describeExtra(v),
        uncertain,
        selected: !uncertain,
        original: v,
      })),
    )
  }
  function add(values: Extra[]) {
    warn('')
    if (!extras.safeParse(values).success) {
      warn('Tjek navn og mængde. Brug højst 70 tegn pr. vare og 40 varer ad gangen.')
      return
    }
    let data
    try {
      data = addExtras(s, week, values)
    } catch {
      warn('Tjek mængderne, og prøv igen.')
      return
    }
    if (!save(data)) {
      warn('Varerne kunne ikke gemmes. Tjek mængderne.')
      return
    }
    close()
    added(values.length === 1 ? values[0].name + ' er tilføjet' : values.length + ' varer er tilføjet')
    return true
  }
  function change(i: number, patch: Partial<Draft>) {
    set((old) => old.map((v, j) => (j === i ? { ...v, ...patch } : v)))
  }
  const selected = rows.filter((v) => v.selected)
  const alert = error && (
    <small role="alert" className="warn">
      {error}
    </small>
  )
  return (
    <>
      <form
        className="quickAdd"
        onSubmit={(e) => {
          e.preventDefault()
          if (add(parseLines(text))) write('')
        }}
      >
        <textarea
          rows={Math.min(4, text.split('\n').length)}
          aria-label="Skriv varer"
          placeholder="Skriv en vare …"
          value={text}
          enterKeyHint="send"
          onChange={(e) => {
            write(e.target.value)
            warn('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (text.trim()) e.currentTarget.form?.requestSubmit()
            }
          }}
        />
        {text.trim() ? (
          <button className="quickSubmit" aria-label="Tilføj skrevne varer">
            <Plus />
          </button>
        ) : (
          ai && (
            <>
              <button type="button" aria-label="Tilføj fra foto" onClick={() => open('photo')}>
                <Camera />
              </button>
              <button type="button" aria-label="Indtal varer" onClick={() => open('voice')}>
                <Mic />
              </button>
            </>
          )
        )}
      </form>
      {weeks.length > 1 && (
        <label className="quickWeek">
          Nye varer i
          <select aria-label="Uge til nye varer" value={week} onChange={(e) => choose(e.target.value)}>
            {weeks.map((w) => (
              <option key={w} value={w}>
                {tripLabel(wholeWeek(w))}
              </option>
            ))}
          </select>
        </label>
      )}
      {text.trim() && <small>Én vare pr. linje · Fx 2 pakker servietter</small>}
      {!mode && alert}
      {!!offers.length && (
        <aside className="repeatOffers">
          <b className="line">
            <RotateCw /> Tid til genkøb?
          </b>
          {offers.map((v) => {
            const age = v.days >= 7 ? Math.floor(v.days / 7) : v.days
            const unit = v.days >= 7 ? (age === 1 ? 'uge' : 'uger') : age === 1 ? 'dag' : 'dage'
            return (
              <div key={v.key}>
                <span className="grow">
                  {v.name}
                  <small>
                    Sidst købt for {age} {unit} siden
                  </small>
                </span>
                <button onClick={() => add([{ name: v.name }])}>Tilføj</button>
                <button
                  onClick={() =>
                    dismiss(v.key, v.last).catch(() => warn('Kunne ikke skjule forslaget. Prøv igen.'))
                  }
                >
                  Afvis
                </button>
              </div>
            )
          })}
        </aside>
      )}
      {mode && (
        <Sheet
          title={rows.length ? 'Tjek varerne' : mode === 'voice' ? 'Indtal varer' : 'Tilføj fra foto'}
          back={close}
        >
          {rows.length ? (
            <div className="extraReview">
              <p>
                Ret navn og mængde direkte i feltet. Kun valgte varer gemmes i ugen{' '}
                {tripLabel(wholeWeek(week))}.
              </p>
              {rows.map((row, i) => (
                <div key={i}>
                  {row.uncertain && (
                    <small className="line">
                      <CircleAlert /> Usikker · tjek varen
                    </small>
                  )}
                  <div className="line">
                    <button
                      aria-pressed={row.selected}
                      aria-label={'Vælg vare ' + (i + 1)}
                      onClick={() => change(i, { selected: !row.selected })}
                    >
                      {tick(row.selected)}
                    </button>
                    <input
                      aria-label={'Vare ' + (i + 1)}
                      value={row.text}
                      onChange={(e) => change(i, { text: e.target.value, original: undefined })}
                    />
                  </div>
                </div>
              ))}
              {alert}
              <div className="planFooter">
                <button
                  className="primary wide"
                  disabled={!selected.length}
                  onClick={() => add(selected.map((v) => v.original ?? parseLine(v.text)))}
                >
                  Tilføj valgte ({selected.length})
                </button>
                <button className="wide" onClick={close}>
                  Annuller
                </button>
              </div>
            </div>
          ) : mode === 'photo' ? (
            <PantryPhoto ai={ai} shopping review={review} skip={close} />
          ) : (
            <div className="shoppingVoice">
              <p>Sig fx “Tandpasta og to pakker servietter”. Tjek varerne, før du tilføjer dem.</p>
              <Voice
                shopping
                onText={async (text) => {
                  const id = ++request.current
                  const values: Proposal[] = await post({ shopping: true, text }, 'pantry')
                  if (request.current !== id) return
                  if (!values.length) throw Error()
                  review(values)
                }}
              />
              <button className="wide" onClick={close}>
                Annuller
              </button>
            </div>
          )}
        </Sheet>
      )}
    </>
  )
}

export function ShoppingSwitch({
  label,
  enabled,
  update,
}: {
  label: string
  enabled: boolean
  update: (enabled: boolean) => Promise<void>
}) {
  const [busy, wait] = useState(false)
  const [error, warn] = useState(false)
  return (
    <>
      <button
        className="row wide"
        role="switch"
        aria-checked={enabled}
        disabled={busy}
        onClick={async () => {
          wait(true)
          warn(false)
          try {
            await update(!enabled)
          } catch {
            warn(true)
          } finally {
            wait(false)
          }
        }}
      >
        <span className="grow">{label}</span>
        <span className="preferenceToggle" aria-hidden="true" />
      </button>
      {error && <p role="alert">Tjek forbindelsen, og prøv igen.</p>}
    </>
  )
}
