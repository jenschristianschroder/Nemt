import { useEffect, useState } from 'react'
import { ChevronRight, Plus, Users, Copy } from 'lucide-react'
import { type Data, type Person, profile, uid, today, setAttendance } from '../lib/model'
import { Avatar, tick } from './ui'
import { useFamily, post } from './session'
export function ProfileForm({ initial, submit }: { initial: Person; submit: (p: Person) => void }) {
  const [p, set] = useState(initial)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit({ ...p, name: p.name.trim() })
      }}
    >
      <label>
        Navn
        <input
          required
          maxLength={52}
          value={p.name}
          onChange={(e) => set({ ...p, name: e.target.value })}
        />
      </label>
      <label>
        Kost
        <select value={p.diet} onChange={(e) => set({ ...p, diet: e.target.value as Person['diet'] })}>
          {['Uafklaret', 'Vegetar', 'Spiser kød og fisk', 'Veganer', 'Pescetar'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label>
        Allergier og udelukkelser
        <input
          maxLength={200}
          value={p.allergy}
          placeholder="Fx mælk, soja"
          onChange={(e) => set({ ...p, allergy: e.target.value })}
        />
      </label>
      <small>
        Adskil med komma. Skriv “ingen” ved bekræftet fravær af allergier. Tomt betyder uafklaret.
      </small>
      <label>
        Spiser helst ikke
        <input maxLength={180} value={p.avoid} onChange={(e) => set({ ...p, avoid: e.target.value })} />
      </label>
      <label>
        Livretter
        <input maxLength={180} value={p.likes} onChange={(e) => set({ ...p, likes: e.target.value })} />
      </label>
      <div className="pair">
        <label>
          Portion
          <select value={p.portion} onChange={(e) => set({ ...p, portion: Number(e.target.value) })}>
            <option value=".5">Lille (½)</option>
            <option value="1">Almindelig</option>
            <option value="1.5">Stor (1½)</option>
            <option value="2">Dobbelt</option>
          </select>
        </label>
        <label>
          Madlavning
          <select value={p.confidence} onChange={(e) => set({ ...p, confidence: e.target.value })}>
            <option value="">Ikke valgt</option>
            <option>Nybegynder</option>
            <option>Øvet</option>
            <option>Rutineret</option>
          </select>
        </label>
      </div>
      {initial.type === 'once' && (
        <button
          type="button"
          className="row wide"
          onClick={() => set({ ...p, type: p.type === 'guest' ? 'once' : 'guest' })}
        >
          {tick(p.type === 'guest')}Gem som fast gæst
        </button>
      )}
      <button className="primary wide sticky" disabled={!p.name.trim()}>
        Gem profil
      </button>
    </form>
  )
}
export function Settings({
  family,
  save,
  tell,
}: {
  family: ReturnType<typeof useFamily>
  save: (v: Data) => boolean
  tell: (v: string) => void
}) {
  const { s, base } = family.local!
  const expired = !!base && family.status.startsWith('Log ind igen')
  const [key, edit] = useState(''),
    [mode, set] = useState(''),
    [code, invite] = useState(''),
    [err, say] = useState(''),
    [theme, appearance] = useState('auto'),
    [busy, wait] = useState(false)
  useEffect(() => appearance(localStorage.theme || 'auto'), [])
  if (key)
    return (
      <>
        <button className="line" onClick={() => edit('')}>
          ‹ Tilbage til oversigt
        </button>
        <ProfileForm
          initial={s.people[key] || profile('', key === 'home' ? 'home' : 'guest')}
          submit={(p) => {
            const id = s.people[key] ? key : uid()
            const data = { ...s, people: { ...s.people, [id]: p } }
            if (key === 'home') {
              data.meals = { ...s.meals }
              for (const [d, m] of Object.entries(s.meals))
                if (d >= today() && !m.party) data.meals[d] = setAttendance(m, [...m.people, id])
            }
            if (save(data)) edit('')
          }}
        />
      </>
    )
  async function perform(task: () => Promise<void>) {
    wait(true)
    say('')
    try {
      await task()
    } catch (e) {
      say(
        (e as { status: number }).status
          ? (e as Error).message
          : 'Kunne ikke gennemføre handlingen. Tjek forbindelsen og prøv igen.',
      )
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <p>
        {base
          ? 'Logget ind som ' + base.handle
          : 'Din plan ligger på denne enhed. Tilpas profilerne, og opret et login for at dele den.'}
      </p>
      {!base && family.configured && (
        <div className="pair">
          <button className="outline" onClick={() => set('login')}>
            Log ind
          </button>
          <button className="primary" onClick={() => set('register')}>
            Opret login
          </button>
        </div>
      )}
      {!base && !family.configured && <p className="hint">Familiedeling er ikke tilsluttet.</p>}
      {base && !expired && (
        <>
          <button
            className="outline wide"
            disabled={busy}
            onClick={() => perform(async () => invite((await post({ action: 'invite' })).code))}
          >
            <Users />
            Invitér til husstanden
          </button>
          {code && (
            <>
              <p>
                Del engangskoden privat. Den giver adgang til hele husstanden og udløber efter 48 timer.
                Vælg Opret login på den anden enhed.
              </p>
              <input readOnly value={code} onFocus={(e) => e.target.select()} />
              <button
                className="row"
                onClick={() =>
                  perform(async () => {
                    await navigator.clipboard.writeText(code)
                    tell('Koden er kopieret')
                  })
                }
              >
                <Copy />
                Kopiér kode
              </button>
            </>
          )}
        </>
      )}
      {((!base && mode) || expired) && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const fields = Object.fromEntries(new FormData(e.currentTarget))
            perform(async () => {
              family.accept(
                await post({
                  action: expired ? 'login' : mode,
                  ...fields,
                  data: mode === 'register' ? s : undefined,
                }),
              )
              set('')
            })
          }}
        >
          <label>
            Brugernavn
            <input
              required
              name="handle"
              defaultValue={base?.handle}
              readOnly={expired}
              autoComplete="username"
              minLength={3}
            />
          </label>
          <label>
            Adgangskode (mindst 10 tegn)
            <input
              required
              type="password"
              autoComplete={expired || mode === 'login' ? 'current-password' : 'new-password'}
              name="password"
              minLength={10}
            />
          </label>
          {mode === 'register' && (
            <label>
              Invitationskode (valgfri)
              <input name="invite" placeholder="Tomt felt opretter en ny husstand" />
            </label>
          )}
          {!expired && <p>Login eller brug af kode erstatter den lokale plan med husstandens plan.</p>}
          <button className="primary wide" disabled={busy}>
            {expired || mode === 'login' ? 'Log ind nu' : 'Opret konto'}
          </button>
        </form>
      )}
      {err && <p className="warn">{err}</p>}
      {['home', 'guest'].map((type, i) => (
        <div key={type}>
          <h2>{i ? 'Faste gæster' : 'Husstand'}</h2>
          {Object.entries(s.people)
            .filter(([, p]) => p.type === type)
            .map(([id, p]) => (
              <button className="wide row" key={id} onClick={() => edit(id)}>
                <Avatar id={id} name={p.name} />
                <span className="grow">
                  {p.name}
                  <small>
                    {p.diet} · {p.allergy || 'Allergier uafklaret'}
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
          <button className="wide row" onClick={() => edit(type)}>
            <Plus />
            Tilføj {i ? 'fast gæst' : 'medlem'}
          </button>
        </div>
      ))}
      <label>
        Udseende
        <select
          value={theme}
          onChange={(e) => {
            appearance(e.target.value)
            localStorage.theme = e.target.value
            document.documentElement.dataset.theme = e.target.value
          }}
        >
          <option value="auto">Følg enheden</option>
          <option value="light">Lyst</option>
          <option value="dark">Mørkt</option>
        </select>
      </label>
      <p>
        {base?.ai
          ? 'AI er tilsluttet med en daglig grænse. Kun valgte forespørgsler sendes til OpenAI.'
          : 'AI er ikke aktiv. Du kan planlægge med de indbyggede opskrifter.'}
      </p>
      <details>
        <summary>Føj til hjemmeskærmen</summary>
        <p>Åbn i Safari på iPhone, tryk på Del, og vælg Føj til hjemmeskærm.</p>
      </details>
      {base && (
        <button className="outline wide" onClick={() => perform(family.logout)}>
          Log ud
        </button>
      )}
    </>
  )
}
