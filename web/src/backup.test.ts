import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeBackup, encodeBackup, isEncrypted } from './backup.ts'
import type { Diary } from './models.ts'

// 1 × 1 black JPEG.
const cover =
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q=='

function fixture(): Diary {
  return {
    entries: [
      {
        id: 'task',
        title: 'Книга 📚',
        details: 'Строка 1\n"Строка 2"',
        date: '2028-02-29',
        time: '23:59',
        kind: 'TASK',
        done: true,
        priority: 'HIGH',
        dueDate: '2028-03-02',
        dueTime: '19:45',
      },
      {
        id: 'event',
        title: 'Встреча',
        details: '',
        date: '2026-10-27',
        time: '',
        kind: 'EVENT',
        done: false,
        priority: 'NORMAL',
        dueDate: '',
        dueTime: '',
      },
    ],
    thoughts: [
      {
        id: 'note',
        text: 'Мысль\nс новой строкой и ё',
        title: 'Заголовок',
        createdAt: 1234,
        updatedAt: 9876,
      },
      { id: 'title', text: '', title: 'Короткая заметка', createdAt: 1234, updatedAt: 2345 },
    ],
    media: [
      {
        id: 'book',
        title: 'Книга',
        creator: 'Автор',
        kind: 'BOOK',
        status: 'DONE',
        thoughts: '🎉',
        updatedAt: 1234,
        cover,
      },
      {
        id: 'movie',
        title: 'Фильм',
        creator: 'Режиссёр',
        kind: 'MOVIE',
        status: 'PLANNED',
        thoughts: '',
        updatedAt: 2345,
        cover: '',
      },
      {
        id: 'show',
        title: 'Сериал',
        creator: '',
        kind: 'SERIES',
        status: 'IN_PROGRESS',
        thoughts: 'Сезон 2',
        updatedAt: 3456,
        cover: '',
      },
    ],
  }
}

function backup(data = fixture(), version = 4) {
  return {
    format: 'ru.tihiyden.diary.backup',
    version,
    exportedAt: '2026-10-27T00:00:00.123456789Z',
    ...data,
  }
}

const file = (data: unknown) => new Blob(['\ufeff', JSON.stringify(data)])

test('Android v4 JSON with JPEG, UTF-8, titled notes and a legacy deadline time', async () => {
  const original = fixture()
  assert.deepEqual(await decodeBackup(file(backup(original))), original)
  const blob = await encodeBackup(original)
  assert.equal(await isEncrypted(blob), false)
  assert.equal(blob.type, 'application/json')
  const json = JSON.parse(await blob.text())
  assert.deepEqual(json, { ...backup(original), exportedAt: json.exportedAt })
  assert.deepEqual(await decodeBackup(blob), original)
})

test('v1–v3 use the same defaults as Android for missing fields', async () => {
  for (const version of [1, 2, 3]) {
    const data = fixture()
    data.thoughts.pop()
    data.thoughts[0].title = ''
    if (version < 2) data.media[0].cover = ''
    if (version < 3) Object.assign(data.entries[0], { priority: 'NORMAL', dueDate: '' })
    data.entries[0].dueTime = ''
    const historical = backup(structuredClone(data), version)
    for (const entry of historical.entries) {
      Reflect.deleteProperty(entry, 'dueTime')
      if (version < 3) {
        Reflect.deleteProperty(entry, 'priority')
        Reflect.deleteProperty(entry, 'dueDate')
      }
    }
    Reflect.deleteProperty(historical.thoughts[0], 'title')
    if (version < 2) for (const media of historical.media) Reflect.deleteProperty(media, 'cover')
    assert.deepEqual(await decodeBackup(file(historical)), data)
  }
})

test('only diary fields travel in either direction', async () => {
  const extra = { ...fixture(), pushSecret: 'not-for-export' }
  Object.assign(extra.entries[0], { localOnly: true })
  assert.deepEqual(await decodeBackup(file(backup(extra))), fixture())
  assert.doesNotMatch(await (await encodeBackup(extra)).text(), /pushSecret|localOnly/)
})

test('invalid headers, schedules, duplicates, types, timestamps and UTF-8 are rejected', async () => {
  const invalid = [
    { format: 'unknown' },
    { version: 5 },
    { version: '4' },
    { exportedAt: '1970-02-31T00:00:00Z' },
    { exportedAt: '1969-12-31T23:59:59Z' },
    { thoughts: null },
    { entries: [fixture().entries[0], fixture().entries[0]] },
    ...[
      { id: ' ' },
      { title: '' },
      { date: '2027-02-29' },
      { time: '24:00' },
      { kind: 'X' },
      { kind: 'EVENT' },
      { done: 'true' },
      { priority: 'X' },
      { dueDate: '2028-02-28' },
      { dueTime: '18:00:30' },
      { dueDate: '' },
      { details: null },
    ].map((fields) => ({ entries: [{ ...fixture().entries[0], ...fields }] })),
    { thoughts: [{ ...fixture().thoughts[0], title: '', text: ' ' }] },
    { thoughts: [{ ...fixture().thoughts[0], updatedAt: 1.25 }] },
    { media: [{ ...fixture().media[0], status: 'X' }] },
  ]
  for (const change of invalid) await assert.rejects(decodeBackup(file({ ...backup(), ...change })))
  await assert.rejects(decodeBackup(new Blob([file(backup()), 'garbage'])))
  await assert.rejects(decodeBackup(new Blob([new Uint8Array([0xc3, 0x28])])))
})

test('covers reject invalid base64, remote images, non-JPEG, truncated and oversized JPEG', async () => {
  const tooWide = atob(cover).replace(
    '\xff\xc0\x00\x11\x08\x00\x01\x00\x01',
    '\xff\xc0\x00\x11\x08\x00\x01\x03\x21'
  )
  assert.notEqual(tooWide, atob(cover))
  for (const bad of [
    '!',
    'https://example.org/a.jpg',
    btoa('raw'),
    '/9j/2Q==',
    cover.slice(0, -4),
    btoa(tooWide),
    'A'.repeat(131073),
  ]) {
    const data = fixture()
    data.media[0].cover = bad
    await assert.rejects(decodeBackup(file(backup(data))), /JPEG/)
    await assert.rejects(encodeBackup(data), /JPEG/)
  }
})

test('web backups can round-trip diaries larger than the Android 20 MiB limit', async () => {
  const data = fixture()
  data.thoughts[0].text = 'я'.repeat(11 * 1024 * 1024)
  const blob = await encodeBackup(data)
  assert.ok(blob.size > 20 * 1024 * 1024)
  assert.deepEqual(await decodeBackup(blob), data)
})

test('encrypted backups use a fresh salt and IV and reject a wrong password or modified file', async () => {
  const password = 'Случайный секрет 🎛️'
  const data = fixture()
  const encrypted = await encodeBackup(data, password)
  const bytes = new Uint8Array(await encrypted.arrayBuffer())
  const other = new Uint8Array(await (await encodeBackup(data, password)).arrayBuffer())
  assert.notDeepEqual(bytes.subarray(15, 31), other.subarray(15, 31))
  assert.notDeepEqual(bytes.subarray(31, 43), other.subarray(31, 43))
  assert.equal(await isEncrypted(encrypted), true)
  assert.doesNotMatch(await encrypted.text(), /Книга|Случайный|tihiyden.diary.backup/)
  assert.deepEqual(await decodeBackup(encrypted, password), data)
  await assert.rejects(decodeBackup(encrypted), /Введите пароль/)
  await assert.rejects(decodeBackup(encrypted, 'другой'), /Неверный пароль/)
  bytes[bytes.length - 1] ^= 1
  await assert.rejects(decodeBackup(new Blob([bytes]), password), /повреждён/)
  await assert.rejects(decodeBackup(encrypted.slice(0, 32), password), /повреждена/)
})
