import { useMemo, useState } from 'react'
import {
  Camera,
  Check,
  ChevronRight,
  ListChecks,
  Pencil,
  Plus,
  Search,
  TextCursorInput,
} from 'lucide-react'
import { type Data, quantity, uid, weeklyPantry } from '../lib/model'
import {
  applyStock,
  carryOptions,
  matchesName,
  matchStock,
  parseBatch,
  resolveStock,
  stockCatalog,
  stockGroups,
  type StockItem,
  type StockEdit,
  type UndoStock,
} from '../lib/pantry'
import type { Scan } from '../lib/read-pantry'
import { type TripItem, wholeWeek } from '../lib/trip'
import { tripLabel } from './trip'
import { Sheet, tick } from './ui'
import { PantryPhoto } from './pantry-photo'
import { ShoppingSwitch } from './quick-shopping'

const tabs = [
  { name: 'Liste', Icon: ListChecks },
  { name: 'Skriv', Icon: TextCursorInput },
  { name: 'Foto', Icon: Camera },
]
type Row = {
  key: string
  source: 'manual' | 'likely' | 'maybe'
  options: StockItem[]
  choice?: StockItem
  value: string
  hint?: string
  add?: boolean
  rename?: string
}
const decimal = (n?: number) => (n === undefined ? '' : String(Number(n.toFixed(5))).replace('.', ','))
const selected = (rows: Row[]) => rows.filter((r) => r.choice)
const equalItem = (x: StockItem, y: StockItem) =>
  x.id === y.id || (x.unit === y.unit && x.name.toLowerCase() === y.name.toLowerCase())

export function Pantry({
  s,
  enabled,
  update,
  weeks,
  items,
  ai,
  finish,
  close,
}: {
  s: Data
  enabled: boolean
  update: (value: boolean) => Promise<void>
  weeks: string[]
  items: TripItem[]
  ai: boolean
  finish: (next: Data, undo: UndoStock) => boolean
  close: () => void
}) {
  const [opening] = useState(s)
  const [w, setWeek] = useState(weeks[0]),
    [tab, show] = useState(0)
  const [query, search] = useState(''),
    [text, type] = useState(''),
    [rows, setRows] = useState<Row[]>([])
  const [error, warn] = useState('')
  const [inStock, filterStock] = useState(false)
  const catalog = useMemo(() => stockCatalog(opening), [opening])
  const stock = useMemo(() => weeklyPantry(opening, w), [opening, w])
  const options = useMemo(
    () => (enabled ? carryOptions(opening, w, catalog) : []),
    [enabled, opening, w, catalog],
  )
  const destination = tripLabel(wholeWeek(w))
  const count = selected(rows).length
  const amounts = new Map<string, number>()
  for (const item of items) {
    const part = item.parts.find((p) => p.item.key === w + ':' + item.k)
    if (!part) continue
    const n = part.selected.reduce((a, x) => a + (x.date === 'manual' ? 0 : x.remaining), 0)
    if (n > 1e-8) amounts.set(item.k, n)
  }
  const groups = tab === 0 ? stockGroups(opening, w, catalog, [...amounts.keys()], stock) : []
  const keyOf = (i: StockItem) => w + ':' + i.id
  const stored = catalog.filter((i) => stock[keyOf(i)] > 0 || opening.pantryLabels?.[keyOf(i)])
  function go(index: number) {
    warn('')
    show(index)
  }
  function draft(item: StockItem, value?: number, hint?: string): Row {
    return {
      key: uid(),
      source: 'manual',
      options: [item],
      choice: item,
      value: decimal(value ?? (stock[keyOf(item)] || undefined)),
      hint,
    }
  }
  function addTyped() {
    const entries = parseBatch(text)
    if (!entries.length || entries.some((v) => !v.name || v.name.length > 70)) {
      warn('Skriv korte varenavne, og adskil varerne med komma eller linjeskift.')
      return
    }
    const next = entries.map((v) => {
      const { item, amount, hint } = resolveStock(catalog, v)
      return draft(item, amount, hint)
    })
    setRows([...next, ...rows])
    type('')
    go(3)
  }
  function addScan(scan: Scan) {
    // A jar may be visible on two adjoining shelves. Keep the existing review
    // row, including any selection or amount, instead of counting it twice.
    const seen = rows.flatMap((r) => r.options)
    const create = (names: string[], source: Row['source']): Row[] => {
      const options: StockItem[] = []
      for (const name of names) {
        const { item } = resolveStock(catalog, { name })
        if (seen.some((other) => equalItem(other, item))) continue
        options.push(item)
        seen.push(item)
      }
      return options.length ? [{ source, key: uid(), value: '', options }] : []
    }
    const next = [
      ...scan.likely.flatMap((name) => create([name], 'likely')),
      ...scan.maybe.flatMap((names) => create(names, 'maybe')),
    ]
    setRows([...next, ...rows])
    go(3)
  }
  function pick(item: StockItem) {
    const old = rows.find((r) => r.choice && equalItem(r.choice, item))
    if (old) setRows(rows.filter((r) => r !== old))
    else setRows([...rows, draft(item)])
  }
  function confirm() {
    if (rows.some((r) => r.choice && r.rename !== undefined))
      return warn('Bekræft det nye varenavn med fluebenet først.')
    const edits = rows.flatMap((row) => {
      if (!row.choice) return []
      const val = row.value.trim()
      const amount = !val
        ? undefined
        : /^\d+(?:[.,]\d+)?$/.test(val)
          ? Number(val.replace(',', '.'))
          : NaN
      return [{ ...row.choice, amount, add: row.add }]
    })
    if (!edits.length) return
    const names = new Set(edits.map((e) => e.name.toLowerCase() + '|' + e.unit))
    if (names.size !== edits.length)
      return warn('Vælg kun hver vare én gang, og angiv den samlede mængde.')
    const result = applyStock(s, opening, w, edits)
    if (!result.data) return warn(result.error)
    if (!finish(result.data, result.undo))
      warn('Lageret kunne ikke gemmes. Tjek varerne, og prøv igen.')
  }
  const source = inStock ? stored : catalog
  const found = query.trim() ? source.filter((i) => matchesName(i, query)) : source
  const visible =
    query.trim() || inStock
      ? [{ title: inStock ? 'På lager' : 'Søgeresultater', items: found }]
      : groups
  const rowList = (source: Row['source']) =>
    rows
      .filter((r) => r.source === source)
      .map((r) => (
        <ReviewItem
          key={r.key}
          row={r}
          catalog={catalog}
          stock={stock}
          opening={opening}
          w={w}
          missing={r.choice && amounts.get(r.choice.id)}
          change={(v) => {
            warn('')
            setRows(rows.map((x) => (x.key === r.key ? { ...x, ...v } : x)))
          }}
        />
      ))
  const photo = rows.some((r) => r.source !== 'manual')
  const maybe = rows.filter((r) => r.source === 'maybe')
  if (tab === 4 && enabled)
    return (
      <CarryReview
        destination={destination}
        options={options.slice().sort((a, b) => Number(amounts.has(b.id)) - Number(amounts.has(a.id)))}
        amounts={amounts}
        back={() => go(0)}
        confirm={(edits) => {
          const result = applyStock(s, opening, w, edits)
          if (!result.data) return result.error
          if (!finish(result.data, result.undo)) return 'Lageret kunne ikke gemmes. Prøv igen.'
        }}
      />
    )
  return (
    <Sheet
      key={tab === 3 ? 'review' : 'input'}
      title={tab === 3 ? 'Tjek varer' : 'Det har jeg'}
      back={close}
    >
      <div className="pantry">
        {weeks.length > 1 && !rows.length ? (
          <label className="pantryWeek">
            Gem på lager i
            <select
              value={w}
              onChange={(e) => {
                setWeek(e.target.value)
                filterStock(false)
              }}
            >
              {weeks.map((dt) => (
                <option key={dt} value={dt}>
                  {tripLabel(wholeWeek(dt))}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <small className="stockDate">Lager for {destination}</small>
        )}
        {tab !== 3 && (
          <div className="periodChoices">
            {tabs.map(({ name, Icon }, i) => (
              <button key={name} aria-pressed={tab === i} onClick={() => go(i)}>
                <Icon />
                {name}
              </button>
            ))}
          </div>
        )}
        {tab === 0 && (
          <>
            {!rows.length && (
              <CarrySetting
                enabled={enabled}
                update={update}
                count={options.length}
                review={() => go(4)}
              />
            )}
            <div className="line">
              <div className="stockSearch grow">
                <Search />
                <input
                  type="search"
                  aria-label="Søg efter en vare"
                  placeholder={stored.length ? 'Søg vare' : 'Søg efter en vare'}
                  value={query}
                  maxLength={70}
                  onChange={(e) => search(e.target.value)}
                />
              </div>
              {!!stored.length && (
                <button
                  className="filterStock"
                  aria-pressed={inStock}
                  onClick={() => {
                    filterStock(!inStock)
                    search('')
                  }}
                >
                  På lager · {stored.length}
                </button>
              )}
            </div>
            {inStock && !found.length && <p>Ingen varer på lager passer til din søgning.</p>}
            {!inStock && query.trim() && !matchStock(catalog, query) && (
              <button
                className="row wide"
                onClick={() => {
                  pick(resolveStock(catalog, { name: query.trim() }).item)
                  search('')
                }}
              >
                <Plus />
                Tilføj “{query.trim()}”
              </button>
            )}
            {visible.map(
              (group) =>
                group.items.length > 0 && (
                  <div key={group.title}>
                    <h2>{group.title}</h2>
                    {group.items.map((i) => {
                      const n = amounts.get(i.id)
                      const saved = stock[keyOf(i)]
                      const checked = rows.some((r) => r.choice && equalItem(i, r.choice))
                      return (
                        <button
                          key={i.id}
                          className="row wide stockPick"
                          aria-pressed={checked}
                          aria-label={i.name}
                          onClick={() => pick(i)}
                        >
                          {tick(checked)}
                          <span className="grow">
                            {i.name}
                            {!!saved ? (
                              <small>
                                {opening.carry?.[keyOf(i)] ? 'Overført' : 'På lager'} ·{' '}
                                {quantity(saved, i.unit)}
                              </small>
                            ) : (
                              opening.pantryLabels?.[keyOf(i)] && (
                                <small>Har hjemme · mængde ukendt</small>
                              )
                            )}
                          </span>
                          {!!n && <small>{quantity(n, i.unit)}</small>}
                        </button>
                      )
                    })}
                  </div>
                ),
            )}
          </>
        )}
        {tab === 1 && (
          <div className="stockText">
            <label>
              Skriv eller dikter varerne
              <textarea
                maxLength={1800}
                rows={4}
                value={text}
                onChange={(e) => {
                  type(e.target.value)
                  warn('')
                }}
                placeholder="Fx seks æg, en halv liter mælk og to dåser tomater"
              />
            </label>
            <small>
              Brug mikrofonen på tastaturet til at diktere. Adskil varerne med komma eller linjeskift.
            </small>
          </div>
        )}
        {tab === 2 && <PantryPhoto ai={ai} review={addScan} skip={() => go(rows.length ? 3 : 0)} />}
        {tab === 3 && (
          <>
            <p>Kun valgte varer gemmes. Uden mængde husker vi varen, men indkøbslisten ændres ikke.</p>
            {rows.some((r) => r.source === 'manual') && (
              <>
                {photo && <h2>Dine varer</h2>}
                {rowList('manual')}
              </>
            )}
            {rows.some((r) => r.source === 'likely') && (
              <>
                <h2>Ser ud til</h2>
                {rowList('likely')}
              </>
            )}
            {maybe.length > 0 && (
              <details className="stockGuesses">
                <summary>
                  Måske · {maybe.length}{' '}
                  <small>
                    {selected(maybe).length ? selected(maybe).length + ' valgt' : 'Valgfrit'}
                  </small>
                </summary>
                {rowList('maybe')}
              </details>
            )}
            <div className="stockMore">
              <button
                className="line"
                onClick={() => {
                  search('')
                  filterStock(false)
                  go(0)
                }}
              >
                <Plus />
                Vælg flere
              </button>
              {ai && (
                <button className="line" onClick={() => go(2)}>
                  <Camera />
                  Nyt foto
                </button>
              )}
            </div>
          </>
        )}
        {(tab !== 2 || (count > 0 && !ai)) && (
          <div className="planFooter">
            {error && (
              <p className="warn" role="alert">
                {error}
              </p>
            )}
            {weeks.length > 1 && <small>Kun for {destination}</small>}
            {tab === 3 ? (
              <button className="primary" aria-label="Færdig" disabled={!count} onClick={confirm}>
                <Check />
                Færdig{count ? ' · ' + count : ''}
              </button>
            ) : (
              <button
                className="primary"
                disabled={!count && !(tab === 1 && text.trim())}
                onClick={() => (tab === 1 && text.trim() ? addTyped() : go(3))}
              >
                Gennemgå{count && !(tab === 1 && text.trim()) ? ' · ' + count : ''}
                <ChevronRight />
              </button>
            )}
          </div>
        )}
      </div>
    </Sheet>
  )
}

function ReviewItem({
  row,
  stock,
  opening,
  w,
  catalog,
  missing,
  change,
}: {
  row: Row
  stock: Data['pantry']
  opening: Data
  w: string
  catalog: StockItem[]
  missing?: number
  change: (v: Partial<Row>) => void
}) {
  const { rename } = row
  const i = row.choice
  const key = w + ':' + i?.id
  const previous = stock[key] || 0
  const known = i && !i.freeUnit
  const remove = !!row.value.trim() && Number(row.value.replace(',', '.')) === 0
  function choose(choice?: StockItem) {
    change({
      choice,
      rename: undefined,
      value: choice ? decimal(stock[w + ':' + choice.id] || undefined) : '',
      add: false,
    })
  }
  return (
    <div className="stockRow">
      <div className="stockOptions">
        {row.options.map((item) => {
          const on = i?.id === item.id
          return (
            <button
              className="line grow"
              key={item.id}
              aria-pressed={on}
              onClick={() => choose(on ? undefined : item)}
            >
              {tick(on, row.options.length > 1)}
              <span>
                {item.name}
                {row.hint && <small>{row.hint}</small>}
              </span>
            </button>
          )
        })}
        {i && (
          <button
            className="icon"
            aria-label={'Ret navn på ' + i.name}
            onClick={() => change({ rename: rename === undefined ? i.name : undefined })}
          >
            <Pencil />
          </button>
        )}
      </div>
      {i && rename !== undefined && (
        <form
          className="line"
          onSubmit={(e) => {
            e.preventDefault()
            if (!rename.trim()) return
            const { item } = resolveStock(catalog, { name: rename.trim(), unit: i.unit })
            change({
              choice: item,
              options: [item],
              hint: undefined,
              rename: undefined,
              value: item.unit === i.unit ? row.value : '',
              add: false,
            })
          }}
        >
          <input
            aria-label="Varenavn"
            maxLength={70}
            value={rename}
            onChange={(e) => change({ rename: e.target.value })}
          />
          <button className="icon subtle" aria-label="Brug navn">
            <Check />
          </button>
        </form>
      )}
      {i && (
        <div className="stockAmount">
          <div className="spread">
            {previous > 0 ? (
              <select
                aria-label={'Opdater ' + i.name}
                value={row.add ? 'add' : 'total'}
                onChange={(e) =>
                  change({
                    add: e.target.value === 'add',
                    value: e.target.value === 'add' ? '' : decimal(previous),
                  })
                }
              >
                <option value="total">I alt</option>
                <option value="add">Læg til</option>
              </select>
            ) : (
              <small>Mængde i alt</small>
            )}
            <div className="line">
              <input
                aria-label={'Mængde · ' + i.name}
                inputMode="decimal"
                maxLength={12}
                placeholder={row.add ? 'Ekstra' : 'Valgfri'}
                value={row.value}
                onChange={(e) => change({ value: e.target.value })}
              />
              {known ? (
                <span>{i.unit}</span>
              ) : (
                <select
                  aria-label={'Enhed · ' + i.name}
                  value={i.unit}
                  onChange={(e) => {
                    const choice = { ...i, unit: e.target.value }
                    change({ choice, options: [choice] })
                  }}
                >
                  {['g', 'ml', 'stk.', 'fed'].map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              )}
            </div>
          </div>
          {remove ? (
            <small>Varen fjernes fra lageret.</small>
          ) : (
            previous > 0 && <small>På lager nu · {quantity(previous, i.unit)}</small>
          )}
          <div className="stockLinks">
            {(previous > 0 || opening.pantryLabels?.[key]) && !remove && (
              <button className="stockCover" onClick={() => change({ value: '0', add: false })}>
                Fjern fra lager
              </button>
            )}
            {!!missing && (
              <button
                className="stockCover"
                onClick={() => change({ value: decimal((row.add ? 0 : previous) + missing) })}
              >
                {row.add ? 'Læg til' : 'Sæt til'} {quantity((row.add ? 0 : previous) + missing, i.unit)}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function CarrySetting({
  enabled,
  update,
  count,
  review,
}: {
  enabled: boolean
  update: (value: boolean) => Promise<void>
  count: number
  review: () => void
}) {
  return (
    <div className="carrySetting">
      <ShoppingSwitch label="Husk lager fra uge til uge" enabled={enabled} update={update} />
      {enabled ? (
        count ? (
          <button className="row wide carryOpen" onClick={review}>
            <span className="grow">
              Tjek tidligere lager
              <small>
                {count} {count === 1 ? 'vare' : 'varer'} kan være tilbage
              </small>
            </span>
            <ChevronRight />
          </button>
        ) : (
          <small>Ingen varer at overføre til denne uge.</small>
        )
      ) : (
        <small>Kun for din konto. Vælg selv, hvilke varer du vil overføre.</small>
      )}
    </div>
  )
}

function CarryReview({
  destination,
  options,
  amounts,
  back,
  confirm,
}: {
  destination: string
  options: ReturnType<typeof carryOptions>
  amounts: Map<string, number>
  back: () => void
  confirm: (edits: StockEdit[]) => string | undefined
}) {
  const [values, set] = useState<Record<string, string>>({})
  const [error, warn] = useState('')
  const chosen = options.filter((item) => values[item.id] !== undefined)
  function change(id: string, value?: string) {
    warn('')
    const next = { ...values }
    if (value === undefined) delete next[id]
    else next[id] = value
    set(next)
  }
  function save() {
    const edits: StockEdit[] = []
    for (const { id, name, unit, amount } of chosen) {
      const raw = values[id].trim()
      const n = Number(raw.replace(',', '.'))
      if (!/^\d+(?:[.,]\d+)?$/.test(raw) || n > amount + 0.000005)
        return warn(
          'Angiv 0–' + quantity(amount, unit) + ' for ' + name + '. Tilføj ekstra via listen.',
        )
      edits.push({ id, name, unit, amount: n, transfer: true })
    }
    if (edits.length) warn(confirm(edits) || '')
  }
  return (
    <Sheet title="Tidligere lager" back={back} prev>
      <div className="pantry carryReview">
        <b>Lager for {destination}</b>
        <p>
          Vælg det, I stadig har. Tjek mængde og holdbarhed. Vi har trukket tidligere ugers planlagte
          forbrug fra.
        </p>
        {options.map(({ id, name, amount, unit, from }) => {
          const active = values[id] !== undefined
          const missing = amounts.get(id)
          return (
            <div className="stockRow" key={id}>
              <button
                className="row wide carryPick"
                aria-label={name}
                aria-pressed={active}
                onClick={() => change(id, active ? undefined : decimal(amount))}
              >
                {tick(active)}
                <span className="grow">
                  {name}
                  <small>Ugen fra {tripLabel({ start: from, end: from })}</small>
                  {!!missing && <small>Mangler {quantity(missing, unit)}</small>}
                </span>
                <span className="carryEstimate">
                  <small>Anslået</small>
                  <b>{quantity(amount, unit)}</b>
                </span>
              </button>
              {active && (
                <div className="stockAmount">
                  <div className="spread">
                    <button
                      className="stockCover"
                      onClick={() => change(id, values[id] === '0' ? decimal(amount) : '0')}
                    >
                      {values[id] === '0' ? 'Gendan' : 'Brugt op'}
                    </button>
                    <div className="line">
                      <input
                        aria-label={'Tilbage · ' + name}
                        inputMode="decimal"
                        maxLength={12}
                        value={values[id]}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => change(id, e.target.value)}
                      />
                      <span>{unit}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )
        })}
        <div className="planFooter">
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          <small>Kun bekræftede varer tæller på familiens indkøbsliste.</small>
          <button className="primary wide" disabled={!chosen.length} onClick={save}>
            <Check /> Bekræft lager{chosen.length ? ' · ' + chosen.length : ''}
          </button>
        </div>
      </div>
    </Sheet>
  )
}
