import { useState, useRef } from 'react'
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Heart,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { reasonFor, recommendations } from '../lib/suggestions'
import { attendees } from '../lib/clientChef'
import {
  generatedRecipe,
  nextRecipeId,
  vegetarianKeys,
  publicLink,
  type Generated,
  type Citation,
} from '../lib/generated'
import {
  day,
  date,
  details,
  elapsed,
  format,
  quantity,
  recipeFor,
  restrictions,
  type Data,
  type Meal,
} from '../lib/model'
import { foods, photo } from '../lib/recipes'
import { foodFor, dietLabel } from '../lib/written'
import { post } from './session'

type Pick = (id: number, recipe?: Generated, favourite?: boolean) => void
type Props = { s: Data; meal: Meal; d: string; choose: Pick }
export function Sources({ sources }: { sources?: Citation[] }) {
  if (!sources?.length) return null
  return (
    <div className="sources">
      <small>Inspiration fra</small>
      {sources.map((c) => (
        <a key={c.url} href={c.url} target="_blank" rel="noopener noreferrer">
          <ExternalLink />
          {c.title}
        </a>
      ))}
    </div>
  )
}

import { screenshot } from '../lib/image'

export function NewRecipe({ s, meal, d, choose, saveOnly = false }: Props & { saveOnly?: boolean }) {
  const [prompt, write] = useState(''),
    [images, setImages] = useState<string[]>([])
  const [query, setQuery] = useState(''),
    [required, requireKeys] = useState<string[]>([])
  const [maxTime, limit] = useState(25),
    [busy, setBusy] = useState(''),
    [error, warn] = useState('')
  const [extra, setExtra] = useState('')
  const [result, setResult] = useState<{ summary: string; sources: Citation[] }>()
  const [draft, setDraft] = useState<{ id: number; recipe: Generated }>()
  const [like, toggle] = useState(false)

  const input = useRef<HTMLInputElement>(null)
  const link = prompt.match(/https?:\/\/\S+/i)?.[0]
  const clean = link && publicLink(link)
  const description = link ? prompt.replace(link, '').trim() : prompt.trim()
  const search = clean || description.slice(0, 1000)
  const candidates = vegetarianKeys
    .filter(
      (k) => !required.includes(k) && foods[k][0].toLowerCase().includes(query.toLowerCase().trim()),
    )
    .sort((a, b) => foods[a][0].localeCompare(foods[b][0], 'da'))
  const scroll = () => {
    const dialog = input.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  }
  async function add(files: File[]) {
    if (busy || !files.length) return
    if (images.length + files.length > 2) {
      warn('Vælg højst to billeder.')
      return
    }
    setBusy('Klargør billeder …')
    warn('')
    try {
      setImages([...images, ...(await Promise.all(files.map((file) => screenshot(file))))])
    } catch {
      warn('Billedet kunne ikke åbnes. Prøv et skærmbillede i PNG eller JPEG.')
    } finally {
      setBusy('')
    }
  }
  async function run(find: boolean) {
    setBusy(find ? 'Søger efter opskrifter …' : 'Skriver opskriften …')
    warn('')
    try {
      if (find) {
        setResult(await post({ action: 'search', query: search }, 'chef'))
        requestAnimationFrame(() =>
          input.current
            ?.closest('dialog')
            ?.querySelector('.found')
            ?.scrollIntoView({ block: 'center' }),
        )
        return
      }
      const question = [description, result && extra, result?.summary].filter(Boolean).join('\n')
      const answer = await post(
        { action: 'recipe', question, images, required, maxTime, attendees: attendees(s, meal) },
        'chef',
      )
      const recipe = generatedRecipe.parse({ ...answer.recipe, sources: result?.sources })
      if (recipe.time > maxTime || required.some((k) => !recipe.ingredients[k])) throw Error()
      setDraft({ id: nextRecipeId(), recipe })
      scroll()
    } catch (e) {
      warn(
        (e as { status?: number }).status
          ? (e as Error).message
          : 'Kunne ikke få svar. Tjek forbindelsen og prøv igen.',
      )
    } finally {
      setBusy('')
    }
  }
  if (draft) {
    const { id, recipe } = draft
    const data = { ...s, custom: { ...s.custom, [id]: recipe } },
      candidate = { ...meal, recipe: id }
    const { blocks } = restrictions(data, candidate)
    const info = details(data, d, candidate)
    const issue =
      blocks[0] || (meal.party && info.time > meal.party.allow ? 'Menuen tager for lang tid.' : '')
    return (
      <div className="recipePreview">
        <button
          className="planLink"
          onClick={() => {
            setDraft(undefined)
            toggle(false)
          }}
        >
          <ChevronLeft />
          Ret ønsker
        </button>
        <small>
          AI-opskrift · {info.time} min. · {format(info.portionsMain)} portioner
        </small>
        <h2>{recipe.title}</h2>
        <p>{recipe.description}</p>
        <Sources sources={recipe.sources} />
        <h3>Ingredienser</h3>
        {Object.entries(info.ingredients).map(([k, n]) => (
          <div key={k} className="spread ingredientLine">
            <span>{foods[k][0]}</span>
            <b>{quantity(n, foods[k][2])}</b>
          </div>
        ))}
        <h3>Sådan gør du</h3>
        {info.steps.map(([title, body], i) => (
          <p key={i}>
            <b>
              {i + 1}. {title}
            </b>
            <br />
            {body}
          </p>
        ))}
        <small className="warn">
          {issue || 'AI kan tage fejl. Tjek allergener, mængder og tilberedning før brug.'}
        </small>
        {!saveOnly && (
          <button aria-pressed={like} className="planLink" onClick={() => toggle(!like)}>
            <Heart fill={like ? 'currentColor' : 'none'} />
            Gem også som favorit
          </button>
        )}
        <button disabled={!!issue} className="primary" onClick={() => choose(id, recipe, like)}>
          {saveOnly ? (
            <>
              <Heart />
              Gem som favorit
            </>
          ) : (
            <>
              Vælg ret <ChevronRight />
            </>
          )}
        </button>
      </div>
    )
  }
  return (
    <div
      className="newRecipe"
      onPaste={(e) => {
        const files = Array.from(e.clipboardData.files)
        if (files.length) {
          e.preventDefault()
          void add(files)
        }
      }}
    >
      <fieldset disabled={!!busy}>
        <label>
          Hvad har du lyst til?
          <textarea
            value={prompt}
            maxLength={1150}
            onChange={(e) => {
              write(e.target.value)
              setExtra('')
              setResult(undefined)
              warn('')
            }}
            placeholder="Beskriv en ret, eller indsæt et link, en tekst eller et billede fra en reel …"
            rows={3}
          />
        </label>
        <div className="inspire">
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            hidden
            style={{ display: 'none' }}
            onChange={(e) => {
              void add(Array.from(e.target.files || []))
              e.target.value = ''
            }}
          />
          <button
            className="planLink"
            disabled={images.length >= 2}
            onClick={() => input.current?.click()}
          >
            <Camera />
            Tilføj billede
          </button>
          <button
            className="planLink"
            disabled={search.length < 3 || (!!link && !clean)}
            onClick={() => run(true)}
          >
            <Search />
            Søg på nettet
          </button>
        </div>
        {images.map((src, i) => (
          <button
            key={i}
            className="screenShot"
            aria-label={'Fjern billede ' + (i + 1)}
            onClick={() => setImages(images.filter((_, n) => n !== i))}
          >
            <img src={src} alt={'Billede ' + (i + 1)} />
            <X />
          </button>
        ))}
        {link && (
          <p className="sourceHint">
            {!clean ? 'Brug et offentligt https-link. ' : ''}Vælg Søg på nettet for at bruge linket.
            Hvis en reel kræver login, kan du bruge teksten eller op til to skærmbilleder i stedet.
          </p>
        )}
        {result && (
          <div className="found">
            <div className="spread">
              <b>Fra nettet</b>
              <button
                aria-label="Fjern søgeresultat"
                className="icon"
                onClick={() => setResult(undefined)}
              >
                <X />
              </button>
            </div>
            {clean && !result.sources.some((source) => source.url === clean) && (
              <small className="warn">Opslaget kunne ikke bekræftes. Her er beslægtede kilder.</small>
            )}
            <p>{result.summary}</p>
            <Sources sources={result.sources} />
            <label>
              Tilpas opskriften
              <input
                value={extra}
                placeholder="Fx mindre stærk, uden ovn"
                maxLength={200}
                onChange={(e) => setExtra(e.target.value)}
              />
            </label>
            <small>Bruges som inspiration. Tjek om kilden er den rigtige.</small>
          </div>
        )}
        <label>
          Skal indeholde
          <input
            type="search"
            maxLength={55}
            placeholder="Søg fx broccoli eller tofu"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            disabled={required.length >= 6}
          />
        </label>
        <div className="mustHave">
          {required.map((k) => (
            <button
              key={k}
              aria-pressed="true"
              onClick={() => requireKeys(required.filter((n) => n !== k))}
            >
              {foods[k][0]}
              <X />
            </button>
          ))}
          {required.length < 6 &&
            (query
              ? candidates.slice(0, 6)
              : ['broc', 'tofu', 'chick'].filter((k) => !required.includes(k))
            ).map((k) => (
              <button
                key={k}
                onClick={() => {
                  requireKeys([...required, k])
                  setQuery('')
                }}
              >
                <Plus />
                {foods[k][0]}
              </button>
            ))}
          {!!query && !candidates.length && (
            <small>Ingen match. Skriv evt. ønsket i beskrivelsen.</small>
          )}
        </div>
        <label className="spread">
          Maks. tid
          <select value={maxTime} onChange={(e) => limit(Number(e.target.value))}>
            {[15, 20, 25, 30, 45, 60, 90].map((n) => (
              <option key={n} value={n}>
                {n} min.
              </option>
            ))}
          </select>
        </label>
        <small>
          Ved søgning deles linket eller teksten med OpenAI og søgetjenester. Ved oprettelse sendes
          tekst, billeder og kosthensyn til OpenAI. Undgå private oplysninger.
        </small>
      </fieldset>
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
      {link && !result && !images.length && !description ? (
        <button className="primary" disabled={!!busy || !clean} onClick={() => run(true)}>
          {busy || 'Find opskrift fra link'}
        </button>
      ) : (
        <button className="primary" disabled={!!busy} onClick={() => run(false)}>
          <Sparkles />
          {busy || 'Lav opskrift'}
        </button>
      )}
    </div>
  )
}

export function RecipePicker({
  personal,
  togglePrivate,
  s,
  meal,
  d,
  ai,
  choose,
  like,
  favourites = false,
  exclude = true,
  used = [],
}: Props & {
  ai: boolean
  personal: Record<string, true>
  togglePrivate: (id: number) => void
  like: (id: number) => void
  favourites?: boolean
  exclude?: boolean
  used?: number[]
}) {
  const [mine, scope] = useState(false)
  const [tab, show] = useState(favourites ? 1 : 0)
  const [offset, more] = useState(0),
    [term, search] = useState('')
  const available = recommendations(s, d, meal, '', used).filter(
    (id) =>
      (!exclude || id !== meal.recipe) &&
      (!meal.party || elapsed(s, { ...meal, recipe: id }) <= meal.party.allow),
  )
  const privateList = tab === 1 && mine
  const hearts = privateList ? personal : s.likes
  const options = available.filter((id) => {
    const r = recipeFor(s, id)
    return (
      (tab !== 1 || hearts[id] || (mine && !!term.trim())) &&
      [r.title, ...Object.keys(r.ingredients).map((k) => foodFor(s, k)[0])]
        .join(' ')
        .toLowerCase()
        .includes(term.toLowerCase().trim())
    )
  })
  const list = tab === 1 || term ? options : options.slice(offset, offset + 3)
  return (
    <div className="recipePicker">
      <small>
        {day(d)} {date(d)} · {meal.people.length} pers.
      </small>
      <div className="recipeTabs">
        {['Forslag', 'Favoritter', 'Ny med AI'].map((v, i) => (
          <button
            key={v}
            aria-pressed={tab === i}
            onClick={() => {
              show(i)
              more(0)
              search('')
            }}
          >
            {i === 1 ? <Heart /> : i === 2 ? <Sparkles /> : null}
            {v}
          </button>
        ))}
      </div>
      {tab === 2 ? (
        ai ? (
          <NewRecipe s={s} d={d} meal={meal} choose={choose} />
        ) : (
          <p>Log ind med AI aktiveret for at lave opskrifter fra ønsker, links og billeder.</p>
        )
      ) : (
        <>
          {tab === 1 && (
            <label>
              Vis favoritter
              <select
                value={mine ? 'personal' : 'family'}
                onChange={(e) => {
                  scope(e.target.value === 'personal')
                  search('')
                }}
              >
                <option value="family">Familiens favoritter</option>
                <option value="personal">Mine favoritter</option>
              </select>
              {mine && <small>Søg i alle retter, og tryk på hjertet for at gemme til dig selv.</small>}
            </label>
          )}
          <input
            aria-label="Søg efter ret eller råvare"
            placeholder="Søg efter ret eller råvare"
            type="search"
            value={term}
            onChange={(e) => {
              search(e.target.value)
              more(0)
            }}
          />
          {list.map((id) => {
            const r = recipeFor(s, id)
            const reason =
              tab === 0 && !term && !meal.party ? reasonFor(s, d, { ...meal, recipe: id }, s.meals) : ''
            return (
              <div className="pickRow" key={id}>
                <button className="row grow" onClick={() => choose(id)}>
                  <img className="thumb" src={photo(id)} alt="" />
                  <span className="grow">
                    {r.title}
                    <small>
                      {elapsed(s, { ...meal, recipe: id })} min. · {dietLabel(s, r)}
                      {s.written?.[id] ? ' · Egen' : s.custom?.[id] ? ' · AI' : ''}
                    </small>
                    {reason && <small>{reason}</small>}
                  </span>
                </button>
                <button
                  className="icon"
                  aria-pressed={!!hearts[id]}
                  aria-label={(hearts[id] ? 'Fjern favorit ' : 'Gem favorit ') + r.title}
                  onClick={() => (privateList ? togglePrivate(id) : like(id))}
                >
                  <Heart fill={hearts[id] ? 'currentColor' : 'none'} />
                </button>
              </div>
            )
          })}
          {!list.length && (
            <p>
              {term
                ? 'Ingen passende retter. Prøv en anden søgning.'
                : privateList
                  ? 'Søg efter en ret for at gemme din egen favorit.'
                  : tab === 1
                    ? 'Ingen andre favoritter passer til denne middag. Tryk på hjertet ved et forslag for at gemme det.'
                    : 'Ingen andre retter passer. Tjek profiler og tilvalg.'}
            </p>
          )}
          {tab === 0 && !term && options.length > 3 && (
            <button
              className="outline"
              onClick={() => more(offset + 3 >= options.length ? 0 : offset + 3)}
            >
              <RefreshCw />
              Vis tre andre
            </button>
          )}
          {tab === 1 && <small>Favoritter, der passer til dagens deltagere og tidsramme.</small>}
        </>
      )}
    </div>
  )
}
