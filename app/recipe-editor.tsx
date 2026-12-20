import { useState, useRef, useEffect } from 'react'
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Pencil,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { date, day, details, format, savedRecipes, type Data, uid } from '../lib/model'
import { drainedPulses, foods } from '../lib/recipes'
import {
  foodFor,
  ownFood,
  toBase,
  unitsFor,
  writtenRecipe,
  type WrittenRecipe,
  type Unit,
  type OwnFood,
} from '../lib/written'
import {
  startRecipe,
  commitRecipe,
  cookingDates,
  changeLine,
  stepRequest,
  type RecipeTarget,
} from '../lib/recipe-edit'
import { matchesName, stockCatalog } from '../lib/pantry'
import { post } from './session'

type Line = WrittenRecipe['lines'][number]
export function Cookbook({ s, edit }: { s: Data; edit: (id?: number) => void }) {
  const ids = savedRecipes(s).sort((a, b) =>
    s.written![a].title.localeCompare(s.written![b].title, 'da'),
  )
  return (
    <>
      <button className="outline" onClick={() => edit()}>
        <Plus /> Skriv ny opskrift
      </button>
      {!ids.length && (
        <p>
          Her finder du familiens egne opskrifter. Gem en ny opskrift, eller tilpas en ret fra
          madplanen.
        </p>
      )}
      {ids.map((id) => {
        const r = s.written![id]
        return (
          <button key={id} className="row wide bookEntry" onClick={() => edit(id)}>
            <span className="grow">
              {r.title}
              <small>
                {r.portions} {r.portions === 1 ? 'portion' : 'portioner'} · {r.time} min.
              </small>
            </span>
            <Pencil />
          </button>
        )
      })}
    </>
  )
}

function IngredientFinder({
  s,
  lines,
  index,
  choose,
  cancel,
}: {
  s: Data
  lines: Line[]
  index: number
  choose: (item: Line, food?: OwnFood) => void
  cancel: () => void
}) {
  const [query, search] = useState('')
  const [custom, create] = useState(false)
  const [unit, setUnit] = useState<Unit>('g')
  const [diet, setDiet] = useState<OwnFood['diet']>('vegetarian')
  const current = lines[index]
  const [optional, setOptional] = useState(!!current?.optional)
  const name = query.trim()
  const catalogue = stockCatalog(s).filter((v) => foods[v.id] || s.ownFoods?.[v.id])
  const term = name.toLowerCase()
  const score = (label: string) =>
    label.toLowerCase() === term ? 0 : label.toLowerCase().startsWith(term) ? 1 : 2
  const matches = catalogue
    .filter((v) => matchesName(v, name))
    .sort((a, b) => score(a.name) - score(b.name))
  const existing = matches.some((v) => v.name.toLowerCase() === term)
  const own = ownFood.safeParse({ name, unit, diet })
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'center' })
  }, [custom])
  function pick(key: string, base: Unit, item?: OwnFood) {
    const keep = current && toBase(1, current.unit)[1] === base
    choose({ key, amount: keep ? current.amount : 1, unit: keep ? current.unit : base, optional }, item)
  }
  return (
    <div ref={ref} className="findIngredient">
      <div className="spread">
        <b>{current ? 'Erstat ' + foodFor(s, current.key)[0] : 'Tilføj ingrediens'}</b>
        <button className="icon" aria-label="Luk råvaresøgning" onClick={cancel}>
          <X />
        </button>
      </div>
      <div className="searchFood">
        <Search />
        <input
          type="search"
          autoFocus
          aria-label="Søg efter ingrediens"
          placeholder="Søg eller skriv et nyt navn"
          maxLength={70}
          value={query}
          onChange={(e) => {
            search(e.target.value)
            create(false)
          }}
        />
      </div>
      <label className="line recipeCheck">
        <input type="checkbox" checked={optional} onChange={(e) => setOptional(e.target.checked)} />
        Valgfri ingrediens
      </label>
      {current && (
        <button className="line" onClick={() => choose({ ...current, optional })}>
          <Check />
          Behold {foodFor(s, current.key)[0]}
        </button>
      )}
      {custom ? (
        <>
          <div className="pair">
            <label>
              Enhed
              <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
                {['g', 'ml', 'stk.', 'fed', 'bundt', 'skive'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Kost
              <select value={diet} onChange={(e) => setDiet(e.target.value as OwnFood['diet'])}>
                <option value="vegetarian">Vegetarisk</option>
                <option value="vegan">Vegansk</option>
                <option value="fish">Fisk</option>
                <option value="meat">Kød</option>
              </select>
            </label>
          </div>
          <small>Tjek selv allergener i nye råvarer.</small>
          <button
            className="outline"
            disabled={!own.success}
            onClick={() => pick('own-' + uid().replaceAll('-', ''), unit, own.data)}
          >
            Brug råvaren
          </button>
        </>
      ) : (
        <>
          {matches.slice(0, name ? 8 : 4).map((v) => {
            const used = lines.some((l) => l.key === v.id)
            return (
              <button
                className="row wide"
                key={v.id}
                disabled={used}
                onClick={() => pick(v.id, v.unit as Unit)}
              >
                <span className="grow">{v.name}</span>
                <small>{used ? 'Valgt' : v.unit}</small>
              </button>
            )
          })}
          {name && !existing && (
            <button className="line newFood" onClick={() => create(true)}>
              <Plus />
              Opret “{name}”
            </button>
          )}
        </>
      )}
    </div>
  )
}

function Amount({ name, line, update }: { name: string; line: Line; update: (line: Line) => void }) {
  const [value, setValue] = useState(() => String(line.amount).replace('.', ','))
  const unitChoices = unitsFor(toBase(1, line.unit)[1])
  return (
    <div className="amountField">
      <input
        aria-label={'Mængde for ' + name}
        inputMode="decimal"
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const raw = e.target.value
          setValue(raw)
          update({ ...line, amount: /^\d*([.,]\d*)?$/.test(raw) ? Number(raw.replace(',', '.')) : 0 })
        }}
      />
      {unitChoices.length > 1 ? (
        <select
          aria-label={'Enhed for ' + name}
          value={line.unit}
          onChange={(e) => {
            const unit = e.target.value as Unit
            const amount = Number(
              (toBase(line.amount, line.unit)[0] / toBase(1, unit)[0]).toPrecision(12),
            )
            setValue(String(amount).replace('.', ','))
            update({ ...line, amount, unit })
          }}
        >
          {unitChoices.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      ) : (
        <span>{line.unit}</span>
      )}
    </div>
  )
}

type Props = {
  s: Data
  ai: boolean
  target: RecipeTarget
  cancel: () => void
  commit: (s: Data, message: string) => boolean
}
export function RecipeEditor({ s, ai, target, cancel, commit }: Props) {
  const [opening] = useState(s)
  const [draft, set] = useState(() => ({ ...startRecipe(s, target.id), saved: !target.date }))
  const [additions, add] = useState<NonNullable<Data['ownFoods']>>({})
  const [editing, select] = useState<number>()
  const [method, show] = useState(false)
  const [added, setAdded] = useState<string[]>([])
  const [suggestion, suggest] = useState<WrittenRecipe['steps']>()
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed'>('idle')
  const request = useRef(0)
  const [error, warn] = useState('')
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (error) root.current?.querySelector('[role=alert]')?.scrollIntoView({ block: 'center' })
  }, [error])
  const local = { ...opening, ownFoods: { ...opening.ownFoods, ...additions } }
  const dates = cookingDates(opening, target.date)
  const count = dates.length ? details(opening, dates[0]).portionsMain : draft.portions
  const updating = target.id !== undefined && opening.written?.[target.id]?.saved
  const title = target.date ? day(dates[0]) + ' ' + date(dates[0]) : ''
  const { lines } = draft
  const steps = suggestion ?? draft.steps
  const offer = ai && target.id !== undefined && added.length > 0 && !suggestion
  const patch = (change: Partial<WrittenRecipe>) => {
    warn('')
    if (change.steps) {
      // Manual edits become the new baseline. Undo must never erase them.
      suggest(undefined)
      setAdded([])
      setStatus('idle')
    }
    set({ ...draft, ...change })
  }
  function ingredient(index: number, item?: Line, state = local) {
    const previous = lines[index]
    warn('')
    set(changeLine(state, draft, index, item))
    if (previous && item?.key === previous.key && !!item.optional === !!previous.optional) return
    // Replacements already update exact names locally. Keep tracking a new
    // ingredient if it is replaced before the cook moves on to the method.
    if (!previous || added.includes(previous.key)) {
      const keep = added.filter((key) => key !== previous?.key)
      setAdded(item ? [...keep, item.key] : keep)
    }
    suggest(undefined)
  }
  function stop() {
    request.current++
    setStatus('idle')
  }
  function go(toMethod: boolean) {
    stop()
    warn('')
    show(toMethod)
    root.current?.closest('dialog')?.scrollTo(0, 0)
  }
  async function adapt() {
    const current = ++request.current
    setStatus('loading')
    try {
      const result = await post(stepRequest(local, draft, added), 'chef')
      if (current !== request.current) return
      const updated = writtenRecipe.shape.steps.parse(result.steps)
      if (updated.length !== draft.steps.length) throw Error()
      suggest(updated)
      setStatus('idle')
    } catch {
      if (current === request.current) setStatus('failed')
    }
  }
  function next(withAI: boolean) {
    if (method) return
    if (!draft.title.trim() || /[{}<>]/.test(draft.title))
      return warn('Giv opskriften et navn uden specialtegn.')
    if (!Number.isInteger(draft.portions) || draft.portions < 1 || draft.portions > 100)
      return warn('Vælg mellem 1 og 100 portioner.')
    if (!Number.isInteger(draft.time) || draft.time < 1 || draft.time > 720)
      return warn('Angiv tiden i hele minutter fra 1 til 720.')
    if (!lines.some((l) => !l.optional)) return warn('Tilføj mindst én fast ingrediens.')
    const issue = lines.find((l) => !(l.amount > 0) || toBase(l.amount, l.unit)[0] > 100000)
    if (issue) return warn('Tjek mængden af ' + foodFor(local, issue.key)[0] + '.')
    go(true)
    if (withAI) void adapt()
  }
  function save() {
    if (
      steps.some(
        (t) =>
          !t.title.trim() ||
          /[{}<>]/.test(t.title) ||
          !Number.isInteger(t.minutes) ||
          t.minutes < 0 ||
          t.minutes > 720,
      )
    )
      return warn('Tjek trinenes overskrifter og timere.')
    if (steps.some((t) => !t.body.trim() || /[{}<>]/.test(t.body)))
      return warn('Udfyld alle trin uden specialtegn, eller fjern tomme trin.')
    const result = commitRecipe(s, opening, target, { ...draft, steps }, additions)
    if ('error' in result) return warn(result.error)
    if (!commit(result.data, draft.saved ? 'Gemt i Egne opskrifter' : 'Middagen er opdateret'))
      warn('Kunne ikke gemme. Tjek opskriften og familiens lagerplads.')
  }
  function finder(index: number) {
    return (
      <IngredientFinder
        key={index}
        s={local}
        lines={lines}
        index={index}
        cancel={() => select(undefined)}
        choose={(item, own) => {
          const ownFoods = own ? { ...additions, [item.key]: own } : additions
          add(ownFoods)
          ingredient(index, item, { ...local, ownFoods: { ...local.ownFoods, ...ownFoods } })
          select(undefined)
          requestAnimationFrame(() =>
            root.current?.querySelector<HTMLInputElement>('[data-line="' + index + '"] input')?.focus(),
          )
        }}
      />
    )
  }
  function step(index: number, change: Partial<WrittenRecipe['steps'][number]>) {
    patch({ steps: steps.map((t, i) => (i === index ? { ...t, ...change } : t)) })
  }
  return (
    <div className="recipeEditor" ref={root}>
      <div className="editProgress">
        <button aria-pressed={!method} onClick={() => go(false)}>
          1 · Ingredienser
        </button>
        <button aria-pressed={method} onClick={() => next(offer)} disabled={editing !== undefined}>
          {offer && !method ? '2 · Trin med AI' : '2 · Sådan gør du'}
        </button>
      </div>
      {dates.length > 0 && (
        <p>
          {title} · {format(count)} {count === 1 ? 'portion' : 'portioner'}
          {dates.length === 2 ? ' inkl. rester til ' + day(dates[1]).toLowerCase() : ''}
        </p>
      )}
      {!method ? (
        <>
          <label>
            Navn på retten
            <input
              placeholder="Fx Mormors kartoffelsuppe"
              maxLength={90}
              value={draft.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          <div className="pair">
            <label>
              {target.date ? 'Opskrift til' : 'Portioner'}
              <input
                aria-label="Portioner"
                type="number"
                min={1}
                max={100}
                value={draft.portions || ''}
                onChange={(e) => patch({ portions: Number(e.target.value) })}
              />
            </label>
            <label>
              Minutter
              <input
                type="number"
                min={1}
                max={720}
                value={draft.time || ''}
                onChange={(e) => {
                  const time = Number(e.target.value)
                  patch({
                    time,
                    active: draft.active === draft.time ? time : Math.min(draft.active, time) || time,
                  })
                }}
              />
            </label>
          </div>
          <h3>
            Mængder til {draft.portions || '…'} {draft.portions === 1 ? 'portion' : 'portioner'}
          </h3>
          <small>
            {lines.length ? 'Tryk på en råvare for at erstatte den. ' : ''}
            {target.date && count !== draft.portions
              ? 'Nemt regner om til ' +
                format(count) +
                (count === 1 ? ' portion' : ' portioner') +
                ' til middagen.'
              : 'Mængderne tilpasses automatisk i madplanen.'}
          </small>
          {lines.map((l, i) => {
            const name = foodFor(local, l.key)[0]
            if (editing === i) return finder(i)
            return (
              <div className="writeLine" key={l.key} data-line={i}>
                <button className="editFood" aria-label={'Erstat ' + name} onClick={() => select(i)}>
                  <span>
                    {name}
                    {l.optional && <small>Valgfri</small>}
                    {drainedPulses[l.key] && <small>Drænet vægt</small>}
                  </span>
                  <ChevronRight />
                </button>
                <Amount name={name} line={l} update={(item) => ingredient(i, item)} />
                <button
                  className="icon"
                  aria-label={'Fjern ' + name}
                  onClick={() => {
                    ingredient(i)
                    select(undefined)
                  }}
                >
                  <X />
                </button>
              </div>
            )
          })}
          {editing === lines.length
            ? finder(lines.length)
            : lines.length < 60 && (
                <button className="line addPart" onClick={() => select(lines.length)}>
                  <Plus /> Tilføj ingrediens
                </button>
              )}
        </>
      ) : status === 'loading' ? (
        <p className="line hint" role="status">
          <Sparkles /> AI tilpasser trinene til de nye ingredienser …
        </p>
      ) : (
        <>
          <details className="editSummary">
            <summary>
              {draft.title} · {format(count)} {count === 1 ? 'portion' : 'portioner'}
            </summary>
            {lines.map((l) => {
              const [n, u] = toBase(l.amount, l.unit)
              return (
                <div className="spread ingredientLine" key={l.key}>
                  <span>
                    {foodFor(local, l.key)[0]}
                    {l.optional ? ' (valgfri)' : ''}
                  </span>
                  <b>
                    {format(
                      ['egg', 'taco'].includes(l.key)
                        ? Math.ceil((n * count) / draft.portions)
                        : (n * count) / draft.portions,
                    )}{' '}
                    {u}
                  </b>
                </div>
              )
            })}
          </details>
          {suggestion ? (
            <div className="stepAdvice hint">
              <div className="spread">
                <b className="line" role="status">
                  <Sparkles /> Trin tilpasset med AI
                </b>
                <button onClick={() => suggest(undefined)}>Fortryd</button>
              </div>
              <small>Tjek de markerede trin og tiderne, før du gemmer.</small>
            </div>
          ) : status === 'failed' ? (
            <div className="stepAdvice hint">
              <span role="alert">AI kunne ikke tilpasse trinene. Du kan selv rette dem her.</span>
              <button onClick={adapt}>Prøv igen</button>
            </div>
          ) : (
            <p>
              {target.id === undefined
                ? 'Skriv ét trin ad gangen.'
                : 'Tjek, at alle trin passer til ingredienserne. Ret selv tilberedning og tider.'}{' '}
              Brug ingrediensnavne, så opskriften kan skaleres.
            </p>
          )}
          {steps.map((t, i) => (
            <div className="writeStep" key={i}>
              <div className="spread">
                <b className="line">
                  Trin {i + 1}
                  {suggestion && t.body !== draft.steps[i].body && (
                    <span className="stepUpdated">
                      <Sparkles /> Tilpasset
                    </span>
                  )}
                </b>
                {steps.length > 1 && (
                  <button
                    className="icon"
                    aria-label={'Fjern trin ' + (i + 1)}
                    onClick={() =>
                      patch({
                        steps: steps
                          .filter((_, k) => i !== k)
                          .map((t, k) =>
                            /^Trin \d+$/.test(t.title) ? { ...t, title: 'Trin ' + (k + 1) } : t,
                          ),
                      })
                    }
                  >
                    <Minus />
                  </button>
                )}
              </div>
              <textarea
                aria-label={'Trin ' + (i + 1)}
                placeholder="Beskriv, hvad du gør…"
                rows={Math.max(3, Math.ceil(t.body.length / 36))}
                value={t.body}
                maxLength={1000}
                onChange={(e) => step(i, { body: e.target.value })}
              />
              <details>
                <summary>
                  {/^Trin \d+$/.test(t.title) ? 'Overskrift og timer' : t.title}
                  {t.minutes ? ' · ' + t.minutes + ' min.' : ''} <Pencil />
                </summary>
                <label>
                  Overskrift
                  <input
                    maxLength={100}
                    value={t.title}
                    onChange={(e) => step(i, { title: e.target.value })}
                  />
                </label>
                <label>
                  Timer i minutter
                  <input
                    type="number"
                    min="0"
                    max="720"
                    value={t.minutes || ''}
                    onChange={(e) => step(i, { minutes: Number(e.target.value) })}
                  />
                </label>
              </details>
            </div>
          ))}
          {steps.length < 40 && (
            <button
              className="line addPart"
              onClick={() =>
                patch({
                  steps: [...steps, { title: 'Trin ' + (steps.length + 1), body: '', minutes: 0 }],
                })
              }
            >
              <Plus /> Tilføj trin
            </button>
          )}
          {target.date ? (
            <fieldset className="editScope">
              <legend>Hvor skal ændringen gælde?</legend>
              {[false, true].map((saved) => (
                <label key={String(saved)} className="line recipeCheck">
                  <input
                    type="radio"
                    name="saveScope"
                    checked={draft.saved === saved}
                    onChange={() => patch({ saved })}
                  />
                  <span>
                    {saved
                      ? updating
                        ? 'Opdatér egen opskrift'
                        : 'Gem som egen opskrift'
                      : dates.length === 2
                        ? 'Kun denne middag og rester'
                        : 'Kun denne middag'}
                    <small>
                      {saved
                        ? 'Ændr middagen og gem til næste gang. Andre planlagte middage beholder deres version.'
                        : 'Den oprindelige opskrift bevares.'}
                    </small>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : (
            <p>
              {updating
                ? 'Andre planlagte middage beholder deres version.'
                : 'Opskriften gemmes i Egne opskrifter og Favoritter.'}
            </p>
          )}
        </>
      )}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      <div className="editFooter">
        {offer && !method && (
          <small>OpenAI bruger rettens navn, tid, portioner, ingredienser og trin.</small>
        )}
        <button
          className="line"
          onClick={method ? () => go(false) : offer ? () => next(false) : cancel}
          disabled={offer && editing !== undefined}
        >
          {method ? (
            <>
              <ChevronLeft />
              Tilbage
            </>
          ) : offer ? (
            'Uden AI'
          ) : (
            'Annuller'
          )}
        </button>
        {status === 'loading' ? (
          <button className="outline" onClick={stop}>
            Fortsæt uden AI
          </button>
        ) : method ? (
          <button className="primary" onClick={save}>
            {target.date ? 'Gem ændringer' : 'Gem opskrift'}
            <Check />
          </button>
        ) : (
          <button className="primary" disabled={editing !== undefined} onClick={() => next(offer)}>
            {offer ? (
              <>
                <Sparkles /> Tilpas trin med AI
              </>
            ) : (
              <>
                Næste <ArrowRight />
              </>
            )}
          </button>
        )}
      </div>
    </div>
  )
}
