import { useState, useEffect, useRef } from 'react'
import {
  Camera,
  Check,
  ChevronRight,
  FileSpreadsheet,
  Link2,
  Mic,
  Pencil,
  Plus,
  Sparkles,
  Square,
  Text,
} from 'lucide-react'
import { date, day, plus, uid, type Data } from '../lib/model'
import { type Activity, activity, redact } from '../lib/activity'
import { eventInfo, names, timing } from '../lib/calendar'
import {
  type Candidate,
  type Review,
  matchNames,
  readCalendar,
  readCsv,
  reviewRows,
  sheetRows,
} from '../lib/calendar-import'
import { same } from '../lib/sync'
import { screenshot } from '../lib/image'
import { post } from './session'
import { PersonChoices, ActivityEditor } from './activity-editor'
import { Sheet, tick } from './ui'

function dataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('Filen kunne ikke åbnes.'))
    reader.readAsDataURL(blob)
  })
}
function Voice({ onText }: { onText: (text: string) => void }) {
  const recorder = useRef<MediaRecorder | null>(null)
  const mounted = useRef(true)
  const [clip, set] = useState(''),
    [status, show] = useState(''),
    [busy, wait] = useState(false),
    [recording, record] = useState(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      recorder.current?.stream.getTracks().forEach((t) => t.stop())
    }
  }, [])
  async function start() {
    let stream: MediaStream | undefined
    try {
      wait(true)
      show('')
      set('')
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mounted.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const type = ['audio/mp4', 'audio/webm', 'audio/ogg'].find((t) =>
        MediaRecorder.isTypeSupported(t),
      )
      if (!type) throw Error()
      const r = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 48000 })
      recorder.current = r
      const parts: Blob[] = []
      r.ondataavailable = (e) => parts.push(e.data)
      r.onstop = async () => {
        r.stream.getTracks().forEach((t) => t.stop())
        if (!mounted.current) return
        record(false)
        const audio = new Blob(parts, { type })
        if (audio.size > 2800000 || !audio.size) show('Prøv en kortere optagelse.')
        else set(await dataURL(audio))
      }
      r.start()
      record(true)
      setTimeout(() => {
        if (r.state === 'recording') r.stop()
      }, 60000)
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      show('Giv adgang til mikrofonen, eller brug diktering på tastaturet.')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <button
        className="outline"
        disabled={busy}
        onClick={() => (recording ? recorder.current?.stop() : void start())}
      >
        {recording ? (
          <>
            <Square />
            Stop optagelsen
          </>
        ) : (
          <>
            <Mic />
            {clip ? 'Optag igen' : 'Start optagelse'}
          </>
        )}
      </button>
      {clip && (
        <>
          <audio controls src={clip} />
          <button
            className="outline"
            disabled={busy}
            onClick={async () => {
              wait(true)
              show('')
              try {
                const { text } = await post({ action: 'transcribe', audio: clip }, 'calendar')
                if (!text) throw Error()
                onText(text)
              } catch {
                show('Kunne ikke høre en plan. Prøv igen.')
              } finally {
                wait(false)
              }
            }}
          >
            {busy ? 'Lytter …' : 'Send lyd til OpenAI og vis tekst'}
          </button>
        </>
      )}
      <small role="status">
        {status || 'Op til ét minut på dansk. Du kan lytte og rette teksten først.'}
      </small>
    </>
  )
}

const modes = [
  ['manual', Pencil, 'Skriv en plan', 'Vælg dato, personer og aftensmad'],
  ['photo', Camera, 'Foto eller skærmbillede', 'Fx papirkalender, Howbout eller PDF'],
  ['voice', Mic, 'Indtal planer', 'Fortæl om hele ugen på dansk'],
  ['text', Text, 'Indsæt tekst', 'Fx en besked eller flere aftaler'],
  ['file', FileSpreadsheet, 'Importér fil', 'CSV, Excel eller iCal (.ics)'],
  ['feed', Link2, 'Hent fra kalenderlink', 'Direkte iCal-link fra din kalender'],
] as const
type Mode = (typeof modes)[number][0]
export function ImportPlans({
  s,
  w,
  filter,
  ai,
  close,
  manual,
  initialPhoto,
  save,
}: {
  s: Data
  w: string
  filter: string
  ai: boolean
  close: () => void
  initialPhoto?: File
  manual: () => void
  save: (s: Data, date: string, count: number) => boolean
}) {
  const [mode, choose] = useState<Mode | undefined>(initialPhoto ? 'photo' : undefined),
    [people, select] = useState<string[]>(filter ? [filter] : [])
  const [text, write] = useState(''),
    [file, attach] = useState<File | undefined>(initialPhoto),
    [url, link] = useState('')
  const [error, show] = useState(''),
    [busy, wait] = useState(false)
  const [rows, set] = useState<Review[]>([]),
    [editing, edit] = useState(-1)
  const [initial] = useState(s)
  const usesAI = mode === 'voice' || mode === 'photo' || mode === 'text'
  const count = rows.filter((r) => r.selected).length
  function back() {
    show('')
    if (editing !== -1) edit(-1)
    else if (rows.length) set([])
    else if (initialPhoto) close()
    else if (mode) {
      choose(undefined)
      attach(undefined)
      write('')
      link('')
    } else close()
  }
  async function read() {
    wait(true)
    show('')
    try {
      let candidates: Candidate[]
      if (file && file.size > (usesAI ? 16000000 : 2000000))
        throw Error('Filen er for stor. Prøv en mindre fil.')
      if (usesAI) {
        let data: string | undefined
        if (file) {
          if (file.type === 'application/pdf') {
            if (file.size > 2800000) throw Error('Vælg en PDF på højst 2,8 MB.')
            data = await dataURL(file)
          } else data = await screenshot(file, true)
        }
        const labels = Object.entries(s.people)
          .filter(([k, p]) => p.type === 'home' || people.includes(k))
          .map(([, p]) => p.name)
        const { rows } = await post(
          { action: 'extract', week: w, names: labels, text, file: data },
          'calendar',
        )
        candidates = rows.map((r: Candidate & { names: string[] }) => {
          const match = matchNames(s, r.names, people)
          return { event: { ...r.event, people: match.people }, warning: r.warning || match.warning }
        })
      } else if (mode === 'feed') {
        const { text } = await post({ url: url.trim() }, 'calendar-feed')
        candidates = await readCalendar(text, w, people)
      } else if (file?.name.toLowerCase().endsWith('.ics')) {
        candidates = await readCalendar(await file.text(), w, people)
      } else if (file?.name.toLowerCase().endsWith('.xlsx')) {
        const { readSheet } = await import('read-excel-file/browser')
        candidates = sheetRows(await readSheet(file), s, w, people)
      } else if (file) candidates = await readCsv(await file.text(), s, w, people)
      else return
      if (!candidates.length) throw Error('Ingen planer fundet. Tjek den valgte uge og kilden.')
      if (candidates.length > 150) throw Error('Vælg højst 150 planer ad gangen.')
      set(reviewRows(candidates, s))
    } catch (e) {
      show(
        e instanceof Error && /^[A-ZÆØÅ][a-zæøå ]+/.test(e.message) && e.message.length < 150
          ? e.message
          : 'Kunne ikke læse filen. Tjek format og størrelse.',
      )
    } finally {
      wait(false)
    }
  }
  const update = (i: number, v: Partial<Review>) => {
    set(rows.map((r, j) => (i === j ? { ...r, ...v } : r)))
    show('')
  }
  function commit() {
    if (!same(initial.calendar, s.calendar) || !same(initial.people, s.people))
      return show('Familien har ændret kalenderen. Luk og start importen igen.')
    const calendar = { ...s.calendar }
    const selected = rows.filter((r) => r.selected)
    const targets = new Set<string>()
    for (const r of selected) {
      const id = r.existing || uid()
      const event = redact(r.event)
      if (targets.has(id) || !activity.safeParse(event).success)
        return show('Tjek de valgte planer. Vælg kun én ændring pr. aktivitet.')
      targets.add(id)
      calendar[id] = event
    }
    if (!save({ ...s, calendar }, selected.map((r) => r.event.date).sort()[0], count))
      show('Tjek oplysningerne, eller vælg færre planer.')
  }
  const current = modes.find(([k]) => k === mode)
  return (
    <Sheet
      key={editing >= 0 ? 'edit' : rows.length ? 'review' : mode || 'intro'}
      title={
        editing >= 0 ? 'Ret plan' : rows.length ? 'Gennemgå planer' : current?.[2] || 'Tilføj planer'
      }
      back={back}
      prev={!!mode && (!initialPhoto || !!rows.length || editing >= 0)}
    >
      {editing >= 0 ? (
        <ActivityEditor
          s={s}
          initial={rows[editing].event}
          review
          onSave={(event) => {
            const check = reviewRows([{ event }], s)[0]
            update(editing, {
              ...check,
              existing: rows[editing].existing || check.existing,
              selected: !check.duplicate,
            })
            edit(-1)
          }}
        />
      ) : rows.length ? (
        <div className="calendarReview">
          <small>
            Kun markerede planer gemmes. Ret usikre forslag og tjek ændringer. Din madplan bevares.
          </small>
          <button
            className="planLink"
            onClick={() =>
              set(
                rows.map((row) => ({
                  ...row,
                  selected: count === 0 && !row.warning && !row.existing && !row.duplicate,
                })),
              )
            }
          >
            {count ? 'Fravælg alle' : 'Vælg sikre forslag'}
          </button>
          {rows.map(({ event: a, selected, duplicate, existing, warning }, i) => {
            const valid = activity.safeParse(redact(a)).success
            const old = existing && s.calendar?.[existing]
            return (
              <div className="row reviewActivity" key={i}>
                <button
                  className="line grow"
                  disabled={duplicate}
                  aria-pressed={selected}
                  onClick={() => (valid ? update(i, { selected: !selected }) : edit(i))}
                >
                  {tick(selected)}
                  <span className="grow">
                    <small>
                      {/^\d{4}-\d\d-\d\d$/.test(a.date) && Number.isFinite(Date.parse(a.date))
                        ? day(a.date) + ' ' + date(a.date)
                        : a.date}{' '}
                      {timing(a)} {a.weekly ? '· Hver uge' : ''}
                    </small>
                    <b>{a.title || 'Mangler titel'}</b>
                    <small>{[names(s, a), a.location, eventInfo(a)].filter(Boolean).join(' · ')}</small>
                    {duplicate ? (
                      <small>Findes allerede</small>
                    ) : (
                      <>
                        {old && (
                          <small className="warn">
                            Erstatter {old.title} · {date(old.date)} {timing(old)}
                          </small>
                        )}
                        {(warning || !valid) && (
                          <small className="warn">{warning || 'Tjek oplysninger'}</small>
                        )}
                      </>
                    )}
                  </span>
                </button>
                <button className="icon" aria-label={'Ret ' + a.title} onClick={() => edit(i)}>
                  <Pencil />
                </button>
              </div>
            )
          })}
          <button className="primary sticky" disabled={!count} onClick={commit}>
            <Check />
            Gem {count} {count === 1 ? 'plan' : 'planer'}
          </button>
        </div>
      ) : !mode ? (
        <div className="calendarMethods">
          {modes.map(([k, Icon, title, hint]) => {
            const disabled = !ai && ['text', 'photo', 'voice'].includes(k)
            return (
              <button
                className="line"
                key={k}
                disabled={disabled}
                onClick={() => (k === 'manual' ? manual() : choose(k))}
              >
                <span className="methodIcon">
                  <Icon />
                </span>
                <span className="grow">
                  {title}
                  <small>
                    {hint}
                    {disabled ? ' · Kræver AI' : ''}
                  </small>
                </span>
                <ChevronRight />
              </button>
            )
          })}
        </div>
      ) : (
        <div
          className="calendarSource"
          onPaste={(e) => {
            if (mode === 'photo' && e.clipboardData.files[0]) attach(e.clipboardData.files[0])
          }}
        >
          <b>
            {date(w)} – {date(plus(w, 6))}
          </b>
          <small>Fra mandag til søndag. Datoer i planen har forrang.</small>
          {(mode === 'file' || mode === 'photo') && (
            <>
              <label>
                {mode === 'photo' ? 'Vælg foto eller PDF' : 'Vælg fil'}
                <input
                  type="file"
                  accept={mode === 'photo' ? 'image/*,application/pdf' : '.csv,.ics,.xlsx'}
                  onChange={(e) => attach(e.target.files?.[0])}
                />
              </label>
              {mode === 'photo' && (
                <>
                  <label className="outline">
                    <Camera />
                    Tag et billede
                    <input
                      hidden
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => attach(e.target.files?.[0])}
                    />
                  </label>
                  <small>
                    {file
                      ? file.name
                      : 'Du kan også indsætte et skærmbillede. Beskær private detaljer først.'}
                  </small>
                </>
              )}
              {mode === 'file' && (
                <a className="planLink" href="/familie.csv" download>
                  Hent CSV-skabelon
                </a>
              )}
            </>
          )}
          {mode === 'feed' && (
            <label>
              iCal-link
              <input
                type="url"
                value={url}
                placeholder="https://… eller webcal://…"
                onChange={(e) => link(e.target.value)}
              />
              <small>
                Brug kun links, du må dele. Nemt henter kalenderen én gang uden at gemme linket.
              </small>
            </label>
          )}
          {(mode === 'feed' || mode === 'file') && (
            <small>
              iCal henter otte uger fra den valgte mandag. Importér igen for at tjekke ændringer.
              Slettede aftaler fjernes manuelt.
            </small>
          )}
          {mode === 'voice' && <Voice onText={write} />}
          {usesAI && (
            <label>
              {mode === 'photo' ? 'Tilføj evt. en forklaring' : 'Dine planer'}
              <textarea
                value={text}
                rows={4}
                maxLength={6000}
                placeholder="Mor spiser ude fredag. Far henter lørdag kl. 17. Søndag spiser vi alle hjemme."
                onChange={(e) => write(e.target.value)}
              />
            </label>
          )}
          <b>Hvem gælder det?</b>
          <small>Bruges når der mangler navne.</small>
          <PersonChoices s={s} value={people} change={select} optional />
          <small>
            {usesAI
              ? 'Ved aflæsning sendes teksten, evt. billede eller PDF, ugen og profilnavne til OpenAI. Originalen gemmes ikke i Nemt.'
              : 'Filen læses på din enhed. Du vælger selv, hvad der skal deles med familien.'}
          </small>
          <button
            disabled={
              busy ||
              (mode === 'feed'
                ? !url.trim()
                : mode === 'text' || mode === 'voice'
                  ? !text.trim()
                  : !file)
            }
            className="primary"
            onClick={read}
          >
            {usesAI ? <Sparkles /> : <Plus />}
            {busy ? 'Læser …' : usesAI ? 'Læs med OpenAI' : 'Vis forslag'}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
    </Sheet>
  )
}
