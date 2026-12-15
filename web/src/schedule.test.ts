import test from 'node:test'
import assert from 'node:assert/strict'
import type { Entry, Media } from './models.ts'
import { plan, wireSchedule } from './schedule.ts'
import { forDay, monthGrid, moveMonth } from './dates.ts'
const start = Date.parse('2027-04-04T16:30')
const task: Entry = {
  id: 'my-private-id',
  title: 'Закрытая встреча',
  date: '2027-04-04',
  time: '16:30',
  dueDate: '2027-04-06',
  dueTime: '11:15',
  details: 'Личное',
  kind: 'TASK',
  done: false,
  priority: 'HIGH',
}
const book: Media = {
  id: 'my-book',
  kind: 'BOOK',
  title: 'Книга',
  creator: 'Автор',
  cover: '',
  thoughts: '',
  status: 'PLANNED',
  updatedAt: 1,
}
const prefs = { tasks: true, weekend: false, lead: 1 as const }

test('reminders always use the local start, never a multi-day deadline', () => {
  for (const lead of [1, 2] as const) {
    const now = start - 4 * 3600000
    const result = plan([task], [], { ...prefs, lead }, [], now)
    assert.deepEqual(
      result.map((a) => [a.phase, a.at]),
      [
        ['early', start - lead * 3600000],
        ['start', start],
      ]
    )
    assert.notEqual(result[0].id, result[1].id)
    assert.deepEqual(
      plan([{ ...task, title: 'Заменено', dueDate: '', dueTime: '' }], [], { ...prefs, lead }, result, now),
      result
    )
    assert.deepEqual(plan([{ ...task, done: true }], [], prefs, result, now), [])
    const sent = wireSchedule(result, now)
    for (const a of sent) {
      assert.deepEqual(Object.keys(a), ['id', 'at'])
      assert.match(a.id, /^[a-f0-9]{32}$/)
    }
  }
})
test('advance inside the window is immediate and app relaunch does not postpone it', () => {
  const now = start - 60000
  const result = plan([task], [], prefs, [], now)
  assert.equal(result[0].at, now + 5000)
  assert.deepEqual(plan([task], [], prefs, result, now + 2000), result)
  assert.deepEqual(plan([task], [], prefs, result, now + 12000), result)
  assert.equal(plan([task], [], prefs, result, start + 1000).at(-1)?.id, result[1].id)
  assert.deepEqual(plan([task], [], prefs, result, start + 600001), [])
})
test('untimed, finished and past tasks, events, disabled settings, do not produce reminders', () => {
  assert.deepEqual(
    plan(
      [
        { ...task, time: '' },
        { ...task, done: true },
        { ...task, kind: 'EVENT' },
      ],
      [],
      prefs,
      [],
      start - 1e7
    ),
    []
  )
  assert.deepEqual(plan([task], [], prefs, [], start + 1), [])
  assert.deepEqual(plan([task], [book], { ...prefs, tasks: false }, [], start - 1e7), [])
})
test('weekends include one pending title per Saturday and an independent 1 minute probe', () => {
  const p = { ...prefs, tasks: false, weekend: true }
  const out = plan([task], [book, { ...book, id: 'old', status: 'DONE' }], p, [], start, true)
  assert.equal(out[0].at, start + 60000)
  assert.equal(out.length, 53)
  for (const a of out.slice(1)) {
    assert.equal(new Date(a.at).getDay(), 6)
    assert.equal(new Date(a.at).getHours(), 11)
    assert.equal(a.item, book.id)
  }
  assert.deepEqual(plan([], [], p, out, start + 900000), [])
})
test('dates across leap months, Monday first, inclusive single task over three days', () => {
  assert.equal(moveMonth('2028-01-31', 1), '2028-02-29')
  assert.equal(moveMonth('2028-01-31', -1), '2027-12-31')
  assert.equal(monthGrid('2027-04-30')[0], '2027-03-29')
  assert.equal(monthGrid('2027-04-30').length, 35)
  assert.deepEqual(
    [3, 4, 5, 6, 7].map((n) => forDay([task], '2027-04-0' + n).length),
    [0, 1, 1, 1, 0]
  )
})
