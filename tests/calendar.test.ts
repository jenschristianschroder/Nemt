import { test } from 'node:test'
import assert from 'node:assert/strict'
import { day, week, plus, seed, schema, dinner, type Data } from '../lib/model'
import { activity, emptyEvent, redact } from '../lib/activity'
import { occurs, eventsOn, suggestDinner } from '../lib/calendar'
import { readCsv, readCalendar, reviewRows, sheetRows } from '../lib/calendar-import'
import { applyPlan, planDay, propose, withDiners, planChanged } from '../lib/planning'
import { reconcile } from '../lib/sync'
import { chefRequest } from '../lib/clientChef'
import { calendarInput, parsePlans, planRequest } from '../lib/read-plans'
import { feedURL, publicAddress } from '../lib/feed'

const w = '2026-03-23',
  sat = '2026-03-28',
  sun = '2026-03-29'
const event = { ...emptyEvent(sat, ['a']), title: 'Håndbold', start: '17:00', finish: '20:00' }
const base = () => seed(plus(w, -7))
test('seven equal days and inclusive multi-day / weekly exceptions', () => {
  const trip = { ...event, end: sun }
  const s = { ...base(), calendar: { trip } }
  assert.deepEqual(
    week(w)
      .filter((d) => eventsOn(s, d).length)
      .map((d) => day(d)),
    ['Lørdag', 'Søndag'],
  )
  const series = { ...event, weekly: true, exceptions: [plus(sat, 7)], until: plus(sat, 14) }
  assert.deepEqual(
    [-7, 0, 1, 7, 14, 21].map((n) => occurs(series, plus(sat, n))),
    [false, true, false, false, true, false],
  )
  assert(!activity.safeParse({ ...trip, weekly: true }).success)
  assert(!activity.safeParse({ ...event, finish: '12:00' }).success)
})
test('privacy enforced before sync and validated on server', () => {
  const hidden = {
    ...event,
    notes: 'Følsom',
    location: 'Adresse',
    sharing: 'dinner' as const,
    dinner: 'late' as const,
  }
  assert(!activity.safeParse(hidden).success)
  const a = redact(hidden)
  assert.equal(a.title, 'Spiser sent')
  assert.equal(a.notes + a.location + a.start + a.finish, '')
  assert(activity.safeParse(a).success)
  const b = redact({ ...hidden, sharing: 'busy' })
  assert.equal(b.title, 'Optaget')
  assert.equal(b.start, '17:00')
  const s = base()
  assert(!schema.safeParse({ ...s, calendar: { bad: { ...a, people: ['missing'] } } }).success)
  const result = reconcile(s, { ...s, calendar: { a } }, { ...s, calendar: { b } })
  assert(!result.conflict)
  assert.deepEqual(result.data.calendar, { a, b })
})
test('attendance, guests, dinner roles, overrides and protected meals', () => {
  const s: Data = {
    ...base(),
    calendar: {
      a: { ...event, dinner: 'out' },
      b: { ...event, people: ['b'], dinner: 'late' },
      guest: { ...event, people: ['d'], dinner: 'home', cook: 'yes' },
    },
  }
  const plan = planDay(s, sat)
  assert.deepEqual(plan.meal.people, ['b', 'c', 'd'])
  assert.equal(plan.meal.roles[0], 'd')
  const hint = suggestDinner(s, sat, dinner(s, 0))!
  assert(hint.late && hint.busy)
  const request = chefRequest(s, [plan.meal], '', 'week', [sat])
  assert(!JSON.stringify(request).includes(event.title))
  assert.equal(request.days[0].reheat, true)
  assert.equal(request.days[0].quick, true)
  const manual = withDiners(plan, ['a', 'b'])
  const saved = applyPlan(s, propose(s, { [sat]: manual }, ''))
  assert.deepEqual(saved.meals[sat].people, ['a', 'b'])
  assert(!s.meals[sat])
  assert(schema.safeParse(saved).success)
  assert(planChanged(s, base(), { [sat]: plan }))
  const locked = { ...dinner(s, 0), locked: true }
  s.meals[sat] = locked
  assert.deepEqual(planDay(s, sat), { mode: 'keep', meal: locked })
  assert.equal(applyPlan(s, { [sat]: plan }).meals[sat], locked)
})
test('empty dinners can be skipped, conflicting attendance is left for review', () => {
  const s: Data = { ...base(), calendar: { all: { ...event, people: ['a', 'b', 'c'], dinner: 'out' } } }
  assert.equal(planDay(s, sat).mode, 'skip')
  const saved = applyPlan(s, { [sat]: planDay(s, sat) })
  assert(saved.skipped?.[sat])
  s.calendar!.also = { ...event, dinner: 'home' }
  const hint = suggestDinner(s, sat, dinner(s, 0))!
  assert.deepEqual(hint.meal.people, ['a'])
  assert(hint.notes.includes('Tjek Far'))
})
test('Danish CSV and spreadsheet weekend dates, uncertain members, duplicates and edits', async () => {
  const s = base()
  const rows = await readCsv(
    'Dato;Person;Aktivitet;Start;Slut;Aftensmad\nLørdag;Far;Kamp;9.30;11:00;hjemme\n29/03/2026;Ukendt;Frokost;;;ude',
    s,
    w,
    [],
  )
  assert.equal(rows[0].event.date, sat)
  assert.equal(rows[0].event.start, '09:30')
  assert.equal(rows[1].event.date, sun)
  assert.deepEqual(
    reviewRows([...rows, rows[0]], s).map((r) => r.selected),
    [true, false, false],
  )
  const calendar = { a: rows[0].event }
  assert(reviewRows(rows, { ...s, calendar })[0].duplicate)
  const change = reviewRows([{ event: { ...rows[0].event, finish: '12:00' } }], { ...s, calendar })[0]
  assert(!change.selected && change.existing === 'a')
  const excel = sheetRows(
    [
      ['Dato', 'Aktivitet'],
      [new Date(sun), 'Besøg'],
    ],
    s,
    w,
    ['b'],
  )
  assert.equal(excel[0].event.date, sun)
})
test('iCal weekly recurrence handles Copenhagen DST and exceptions, all-day end is exclusive', async () => {
  const data = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:123',
    'DTSTART:20260322T150000Z',
    'DTEND:20260322T170000Z',
    'RRULE:FREQ=WEEKLY;COUNT=5',
    'EXDATE:20260405T150000Z',
    'SUMMARY:Håndbold',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:124',
    'DTSTART;VALUE=DATE:20260328',
    'DTEND;VALUE=DATE:20260330',
    'SUMMARY:Tur',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  const rows = await readCalendar(data, w, ['a'])
  assert.deepEqual(
    rows.map((r) => r.event.date),
    [sat, sun, '2026-04-12', '2026-04-19'],
  )
  assert.equal(rows[0].event.end, sun)
  assert.equal(rows[1].event.start, '17:00')
  assert.equal(rows[1].event.finish, '19:00')
  assert(rows.every((r) => activity.safeParse(r.event).success))
  const s = { ...base(), calendar: { a: rows[1].event } }
  const changes = reviewRows(await readCalendar(data.replace('Håndbold', 'Kamp'), w, ['a']), s)
  assert.equal(changes[1].existing, 'a')
  assert(!changes[1].selected)
})
test('calendar import validates content and includes weekends for the selected week', () => {
  const request = planRequest({ action: 'extract', week: w, names: ['Far'], text: 'Far har kamp' })
  assert.equal(request.store, false)
  assert.match(JSON.stringify(request), /Søndag/)
  assert.match(JSON.stringify(request), /Lørdag/)
  assert(
    !calendarInput.safeParse({
      action: 'extract',
      week: w,
      names: [],
      text: '',
      file: 'https://example.com',
    }).success,
  )
  assert.throws(() => parsePlans([{ content: [{ type: 'output_text', text: '{"events":[{}]}' }] }]))
})
test('iCal link input requires HTTPS, no private addresses or credentials', () => {
  assert.equal(feedURL('webcal://example.com/calendar.ics').protocol, 'https:')
  for (const link of ['http://example.com', 'https://a:b@example.com/', 'https://example.com:8000/'])
    assert.throws(() => feedURL(link))
  for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '169.254.2.4', 'fc00::2', '192.168.1.1'])
    assert.equal(publicAddress(ip), false)
})
