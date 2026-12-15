import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { holidaysForDay, productionForDay, quoteForDay, refreshCalendar } from './index.ts'
import { bundled } from './bundled.ts'
import { validate } from './production.ts'

const isoDay = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10)

test('two 60-day cycles match the Android 1.0.0 texts, sources and shuffled order', () => {
  const dates = Array.from({ length: 60 }, (_, i) => isoDay(i))
  const daily = dates.map(day => quoteForDay(day, 'DAILY').text)
  const people = dates.map(day => quoteForDay(day, 'PEOPLE'))
  assert.equal(new Set([...daily, ...people.map(q => q.text)]).size, 120)
  assert.equal(new Set(people.map(q => q.author)).size, 10)
  assert.equal(people.filter(q => q.translation).length, 42)
  for (const quote of people) assert.ok(quote.author && quote.work && quote.sourceUrl?.startsWith('https://'))
  const rows = [...daily, ...people.map(q => [q.text, q.author, q.work, q.sourceUrl, q.translation].join('\t'))]
  // Reference generated with DailyQuotesKt.getDailyQuotes() and getPersonalityQuotes().
  assert.equal(createHash('sha256').update(rows.join('\n') + '\n').digest('hex'),
    '7d8242710e70536792fa07ce11fe806957a6290730444200b88c073052aeacfc')
})

test('mixed mode alternates without skipping or repeating quotes before or after 1970', () => {
  for (let i = -61; i <= 61; i++) {
    assert.deepEqual(quoteForDay(isoDay(2 * i), 'MIXED'), quoteForDay(isoDay(i), 'DAILY'))
    assert.deepEqual(quoteForDay(isoDay(2 * i + 1), 'MIXED'), quoteForDay(isoDay(i), 'PEOPLE'))
  }
  assert.equal(quoteForDay('2026-11-19', 'PEOPLE').text, 'Люди учатся, пока учат.')
})

test('all dates and categories for 2013–2100 agree with the Android holiday rules', () => {
  const digest = createHash('sha256')
  // Reference generated from HolidayRules.holidays(year) with PUBLIC mapped to STATE.
  for (let n = Date.UTC(2013, 0, 1) / 86_400_000; n < Date.UTC(2101, 0, 1) / 86_400_000; n++) {
    const day = isoDay(n)
    const list = holidaysForDay(day)
    assert.equal(new Set(list.map(item => item.title)).size, list.length)
    for (const item of list) digest.update(day + '|' + item.kind + '|' + item.title + '\n')
  }
  assert.equal(digest.digest('hex'), 'e592c5899679f72607c58cf811500501005cf43001ff9aede1ec4e6764880b87')
})

test('moving observances use ISO weekdays, reverse ordinals and leap years', () => {
  function has(day: string, title: string) {
    return holidaysForDay(day).some(item => item.title === title)
  }
  assert.ok(has('2026-07-06', 'День архитектора'))
  assert.ok(has('2027-06-26', 'День молодёжи'))
  assert.ok(has('2030-06-23', 'День народных художественных промыслов'))
  assert.ok(has('2028-09-12', 'День программиста'))
  assert.ok(has('2100-09-13', 'День программиста'))
  assert.ok(!has('2028-10-18', 'День биотехнолога'))
  assert.ok(has('2029-10-18', 'День биотехнолога'))
  assert.deepEqual(holidaysForDay('2026-03-08').map(item => item.kind), ['STATE', 'PROFESSIONAL'])
})

test('offline production calendar distinguishes shifted, short and normal days', () => {
  assert.equal(productionForDay('2026-01-09'), 'Перенос выходного с 3 января')
  assert.equal(productionForDay('2027-02-20'), 'Сокращённый рабочий день')
  assert.equal(productionForDay('2027-02-22'), 'Перенос выходного с 20 февраля')
  assert.equal(productionForDay('2026-05-01'), 'Нерабочий праздничный день')
  assert.equal(productionForDay('2026-01-12'), 'Рабочий день')
  assert.equal(productionForDay('2026-01-11'), 'Выходной день')
  assert.equal(productionForDay('2028-01-11'), '')
})

test('rejects stale, corrupt, duplicate and foreign-year production records', () => {
  const data = bundled[2026]
  validate(data, 2026)
  assert.throws(() => validate(data, 2027))
  assert.throws(() => validate({ ...data, published: '2025-01-01' }, 2026, data))
  assert.throws(() => validate({ ...data, days: [] }, 2026))
  for (const bad of [data.days[0], { date: '2026-02-29', type: 1 },
    { date: '2026-01-20', type: 4 }, { date: '2026-01-20', type: 2, from: '2026-01-19' }]) {
    assert.throws(() => validate({ ...data, days: [...data.days, bad] }, 2026))
  }
})

test('refresh coalesces requests, retries the mirror and keeps bundled data on failure', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('<!DOCTYPE broken>'))
  assert.equal(await refreshCalendar(2101), false)
  assert.equal(mock.mock.callCount(), 0)
  assert.deepEqual(await Promise.all([refreshCalendar(2026), refreshCalendar(2026)]), [false, false])
  assert.equal(mock.mock.callCount(), 2)
  assert.equal(await refreshCalendar(2026), false)
  assert.equal(mock.mock.callCount(), 2)
  assert.equal(await refreshCalendar(2026, true), false)
  assert.equal(mock.mock.callCount(), 4)
  assert.equal(productionForDay('2026-01-09'), 'Перенос выходного с 3 января')
})
