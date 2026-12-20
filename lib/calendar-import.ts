import { type Activity, activity, emptyEvent, redact } from './activity'
import { day, plus, week, type Data } from './model'
import { same } from './sync'
import { occurs } from './calendar'

export type Candidate = { event: Activity; warning?: string }
export type Review = Candidate & { selected: boolean; existing?: string; duplicate?: boolean }

const key = (v: string) => v.toLocaleLowerCase('da').trim().replace(/\s+/g, ' ')
const identity = (e: Activity) => [key(e.title), e.date, [...e.people].sort().join(',')].join('|')
export function reviewRows(rows: Candidate[], s: Data): Review[] {
  const seen = new Set<string>()
  return rows.map(({ event, warning }) => {
    let clean = redact(event)
    const entries = Object.entries(s.calendar || {})
    const sourceMatch = clean.source && entries.find(([, a]) => a.source === clean.source)
    if (sourceMatch) {
      // A refreshed feed supplies times and public details. Preserve local dinner choices and privacy.
      const previous = sourceMatch[1]
      event = redact({
        ...event,
        sharing: previous.sharing,
        notes: previous.notes,
        dinner: previous.dinner,
        cook: previous.cook,
      })
      clean = event
    }
    const id = identity(clean)
    const exact = entries.find(([, a]) => a.start === clean.start && identity(a) === id)
    const match = sourceMatch || exact
    const possible = entries.some(
      ([, a]) =>
        identity(a) === id ||
        (a.weekly && occurs(a, event.date) && identity({ ...a, date: event.date }) === id),
    )
    const batchKey = clean.source || id + '|' + clean.start
    const duplicate =
      seen.has(batchKey) ||
      !!(match && same({ ...match[1], source: undefined }, { ...clean, source: undefined }))
    seen.add(batchKey)
    const problem =
      warning ||
      (!activity.safeParse(clean).success ? 'Tjek felterne' : possible && !match ? 'Mulig dublet' : '')
    return {
      event,
      warning: problem,
      existing: match?.[0],
      duplicate,
      selected: !duplicate && !problem && !match,
    }
  })
}

export function matchNames(s: Data, list: string[], fallback: string[]) {
  if (!list.length) {
    const people = fallback.filter((id) => s.people[id]?.type !== 'archived')
    return { people, warning: people.length ? '' : 'Vælg person' }
  }
  const people: string[] = [],
    unknown: string[] = []
  for (const name of list) {
    const ids = Object.keys(s.people).filter(
      (k) => s.people[k].type !== 'archived' && key(s.people[k].name) === key(name),
    )
    if (ids.length === 1) people.push(ids[0])
    else unknown.push(name)
  }
  return {
    people: [...new Set(people)],
    warning: unknown.length ? 'Tjek navn · ' + unknown.join(', ').slice(0, 100) : '',
  }
}
const parseDate = (v: string, w: string) => {
  const weekday = week(w).find((d) => key(day(d)) === key(v))
  if (weekday) return weekday
  const local = v.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/)
  return local ? [local[3], local[2].padStart(2, '0'), local[1].padStart(2, '0')].join('-') : v
}
const time = (v: string) =>
  v
    .replace(/^(\d)[.:]/, '0$1:')
    .replace('.', ':')
    .replace(/:\d\d:\d\d$/, (m) => m.slice(0, 3))
export function sheetRows(rows: unknown[][], s: Data, w: string, fallback: string[]): Candidate[] {
  const [header, ...items] = rows
  const headers = header?.map((v) => key(String(v))) || []
  if (!headers.some((k) => ['dato', 'date', 'dag'].includes(k)))
    throw Error('Brug kolonneoverskrifter som i CSV-skabelonen.')
  const dinners: Record<string, Activity['dinner']> = {
    hjemme: 'home',
    ude: 'out',
    sent: 'late',
    normalt: 'normal',
    uafklaret: 'ask',
    home: 'home',
    out: 'out',
    late: 'late',
  }
  return items
    .filter((row) => row.some(Boolean))
    .map((row) => {
      const field = (...keys: string[]) => {
        const value = row[headers.findIndex((k) => keys.includes(k))]
        if (typeof value === 'number' && value >= 0 && value < 1 && ['start', 'slut'].includes(keys[0]))
          return new Date(Math.round(value * 1440) * 60000).toISOString().slice(11, 16)
        if (value instanceof Date)
          return keys[0] === 'dato' || keys[0] === 'slutdato'
            ? value.toISOString().slice(0, 10)
            : value.toISOString().slice(11, 16)
        return String(value ?? '').trim()
      }
      const { people, warning } = matchNames(
        s,
        field('person', 'navn', 'personer', 'name', 'who')
          .split(/[,+&;]/)
          .filter(Boolean),
        fallback,
      )
      const date = parseDate(field('dato', 'dag', 'date'), w)
      const dinner = key(field('mad', 'middag', 'aftensmad', 'dinner'))
      const cook = key(field('kok', 'cook', 'madlavning'))
      const event: Activity = {
        ...emptyEvent(date, people),
        title: field('aktivitet', 'title', 'titel', 'event', 'plan', 'activity'),
        location: field('sted', 'location'),
        notes: field('note', 'noter', 'notes'),
        weekly: /^(ja|yes|1|ugentligt|true)$/i.test(field('ugentlig', 'ugentligt', 'weekly')),
        end: parseDate(field('slutdato', 'end date'), w) || date,
        start: time(field('start', 'fra', 'tid')),
        finish: time(field('slut', 'til', 'end')),
        dinner: Object.hasOwn(dinners, dinner) ? dinners[dinner] : 'normal',
        cook: ['ja', 'yes'].includes(cook) ? 'yes' : ['nej', 'no'].includes(cook) ? 'no' : 'auto',
      }
      return {
        event,
        warning: warning || (dinner && !Object.hasOwn(dinners, dinner) ? 'Tjek aftensmad' : ''),
      }
    })
}
export async function readCsv(text: string, s: Data, w: string, people: string[]) {
  const { default: papa } = await import('papaparse')
  const csv = papa.parse<string[]>(text, {
    skipEmptyLines: 'greedy',
    delimitersToGuess: [';', ',', '\t'],
  })
  if (csv.errors.length) throw Error('Tjek skilletegn og anførselstegn i CSV-filen.')
  return sheetRows(csv.data, s, w, people)
}

export async function readCalendar(text: string, w: string, people: string[]): Promise<Candidate[]> {
  const { default: ICAL } = await import('ical.js')
  const root = new ICAL.Component(ICAL.parse(text))
  const last = plus(w, 55),
    rows: Candidate[] = []
  const danish = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Copenhagen',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  function local(t: InstanceType<typeof ICAL.Time>, tz?: string) {
    let value = t.toString()
    if (!t.isDate) {
      if (t.zone.tzid !== 'floating') value = danish.format(t.toJSDate())
      else if (tz && tz !== 'Europe/Copenhagen') {
        // Resolve a named IANA zone even if the file omits VTIMEZONE.
        const formatter = new Intl.DateTimeFormat('sv-SE', {
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        })
        const target = Date.parse(value.slice(0, 16) + 'Z')
        let utc = target
        for (let i = 0; i < 2; i++)
          utc += target - Date.parse(formatter.format(utc).replace(' ', 'T') + 'Z')
        value = danish.format(utc)
      }
    }
    return [value.slice(0, 10), value.slice(11, 16)]
  }
  let iterations = 0
  for (const component of root.getAllSubcomponents('vevent')) {
    const ev = new ICAL.Event(component)
    if (
      ev.isRecurrenceException() ||
      component.getFirstPropertyValue('status') === 'CANCELLED' ||
      !component.hasProperty('dtstart')
    )
      continue
    const it = ev.iterator()
    for (let t = it.next(); t; t = it.next()) {
      if (++iterations > 20000 || rows.length >= 150)
        throw Error('Kalenderen er for stor. Vælg en mindre fil.')
      const { item, startDate, endDate } = ev.getOccurrenceDetails(t)
      if (t.toString().slice(0, 10) > plus(last, 2)) break
      if (item.component.getFirstPropertyValue('status') === 'CANCELLED') continue
      const zone = String(item.component.getFirstProperty('dtstart')?.getParameter('tzid') || '')
      const [date, start] = local(startDate, zone)
      const [until, finish] = local(
        endDate,
        String(item.component.getFirstProperty('dtend')?.getParameter('tzid') || zone),
      )
      const end = endDate.isDate && until > date ? plus(until, -1) : until
      if (end < w || date > last) continue
      const uid =
        ev.uid && [ev.uid, ev.isRecurring() ? t.toString() : '', [...people].sort().join(',')].join('|')
      const source = uid
        ? Array.from(
            new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid))),
            (x) => x.toString(16).padStart(2, '0'),
          ).join('')
        : undefined
      const event = {
        ...emptyEvent(date, people),
        title: (item.summary || 'Optaget').slice(0, 100),
        location: (item.location || '').slice(0, 150),
        end,
        start,
        finish: start === finish && date === end ? '' : finish,
        source,
      }
      rows.push({ event, warning: people.length ? '' : 'Vælg person' })
    }
  }
  return rows.sort((a, b) => a.event.date.localeCompare(b.event.date))
}
