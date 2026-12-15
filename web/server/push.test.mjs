import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import webPush from 'web-push'
import { pushServer } from './api.mjs'
import { openQueue } from './queue.mjs'

const subject = 'mailto:test@example.org'
const subscription = {
  endpoint: 'https://web.push.apple.com/Qabc_123',
  expirationTime: null,
  keys: { p256dh: webPush.generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') },
}
const first = { id: 'a'.repeat(32), at: 100_000 }
const second = { id: 'b'.repeat(32), at: first.at + 3600_000 }
const data = { subscription, alarms: [first, second] }
const token = randomBytes(32).toString('hex')

async function service(t) {
  let now = 0
  const sent = []
  const queue = openQueue(
    ':memory:',
    subject,
    async (...args) => sent.push(args),
    () => now
  )
  const server = pushServer(queue)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    queue.close()
  })
  const request = (path, opts) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/push/' + path, opts)
  const schedule = (body, key = token) =>
    request('schedule', {
      method: body === undefined ? 'DELETE' : 'PUT',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const dispatch = (at) => {
    now = at
    return queue.dispatch()
  }
  return { request, schedule, sent, dispatch }
}

test('authenticated full replacement, isolated cancellation, two encrypted deliveries', async (t) => {
  const { request, schedule, sent, dispatch } = await service(t)
  assert.deepEqual(await (await request('health')).json(), { ok: true })
  const keys = await (await request('key')).json()
  assert.deepEqual(Object.keys(keys), ['publicKey'])
  assert.equal(keys.publicKey.length, 87)
  assert.equal((await schedule(data, '')).status, 401)
  assert.equal((await schedule(data)).status, 200)
  const stranger = '0'.repeat(64)
  assert.equal((await schedule(data, stranger)).status, 409)
  assert.equal((await schedule(undefined, stranger)).status, 200)
  await dispatch(first.at - 1)
  assert.equal(sent.length, 0)
  await dispatch(first.at)
  assert.equal(sent.length, 1)
  assert.equal((await schedule(data)).status, 200)
  await dispatch(second.at)
  await dispatch(second.at + 1)
  assert.deepEqual(
    sent.map(([, body]) => JSON.parse(body)),
    [{ id: first.id }, { id: second.id }]
  )
  const encrypted = webPush.generateRequestDetails(...sent[0])
  assert.match(encrypted.headers.Authorization, /^vapid /)
  assert.equal(encrypted.headers['Content-Encoding'], 'aes128gcm')
  assert.equal(encrypted.body.includes(first.id), false)
  assert.equal(encrypted.headers.TTL, 600)
  const next = { ...second, at: second.at + 60_000 }
  assert.equal((await schedule({ subscription, alarms: [next] })).status, 200)
  assert.equal((await schedule(undefined)).status, 200)
  await dispatch(next.at)
  assert.equal(sent.length, 2)
})

test('only valid browser subscriptions, IDs and times can enter the queue', async (t) => {
  const { schedule, dispatch, sent } = await service(t)
  const withEndpoint = (endpoint) => ({ ...data, subscription: { ...subscription, endpoint } })
  for (const endpoint of [
    'https://fcm.googleapis.com/fcm/send/abc:xyz',
    'https://updates.push.services.mozilla.com/wpush/v2/a-bc123==',
    'https://wns2-bl2p.notify.windows.com/w/?token=abc%2F123',
  ])
    assert.equal((await schedule(withEndpoint(endpoint))).status, 200)
  for (const endpoint of [
    'https://127.0.0.1/abc',
    'http://web.push.apple.com/abc',
    'https://web.push.apple.com@localhost/abc',
    'https://web.push.apple.com.example.org/abc',
    'https://web.push.apple.com:444/abc',
    'https://web.push.apple.com/abc?title=test',
    'https://user@web.push.apple.com/abc',
    'https://fcm.googleapis.com/other',
    'https://notnotify.windows.com/w/?token=abc',
  ])
    assert.equal((await schedule(withEndpoint(endpoint))).status, 400)
  for (const body of [
    { ...data, entries: [] },
    { ...data, alarms: [{ ...first, title: 'Private' }] },
    { ...data, subscription: { ...subscription, text: 'Private' } },
    {
      ...data,
      subscription: { ...subscription, keys: { p256dh: 'A'.repeat(87), auth: subscription.keys.auth } },
    },
    { subscription, alarms: [first, first] },
    { subscription, alarms: [{ id: '123', at: first.at }] },
    { subscription, alarms: [{ ...first, at: '15:30' }] },
    { subscription, alarms: [null] },
  ])
    assert.equal((await schedule(body)).status, 400)
  assert.equal((await schedule({ body: 'a'.repeat(256 * 1024) })).status, 413)
  assert.equal((await schedule({ subscription, alarms: [] })).status, 200)
  await dispatch(first.at)
  assert.equal(sent.length, 0)
})

test('persistent VAPID keys and alarms survive restarts, secrets never appear in payload', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tihiy-den-push-'))
  const path = join(dir, 'push.sqlite')
  const sent = []
  let now = 0
  const reopen = () =>
    openQueue(
      path,
      subject,
      async (_, body) => sent.push(JSON.parse(body)),
      () => now
    )
  let queue = reopen()
  t.after(() => {
    queue.close()
    unlinkSync(path)
    rmdirSync(dir)
  })
  const key = queue.publicKey
  queue.replace('device', data)
  queue.close()
  queue = reopen()
  assert.equal(key, queue.publicKey)
  now = first.at
  await queue.dispatch()
  queue.close()
  queue = reopen()
  await queue.dispatch()
  now = second.at
  await queue.dispatch()
  assert.deepEqual(sent, [{ id: first.id }, { id: second.id }])
})

test('transient failures retry within grace, expired subscriptions lose remaining alarms', async (t) => {
  let now = 0
  const attempts = []
  const queue = openQueue(
    ':memory:',
    subject,
    async () => {
      attempts.push(now)
      throw Object.assign(new Error(), { statusCode: attempts.length === 1 ? 503 : 410 })
    },
    () => now
  )
  t.after(() => queue.close())
  queue.replace('device', data)
  now = first.at
  await queue.dispatch()
  queue.replace('device', data)
  now += 10_000
  await queue.dispatch()
  now += 5_000
  await queue.dispatch()
  now = second.at
  await queue.dispatch()
  assert.deepEqual(attempts, [first.at, first.at + 15_000])
})

test('a late response for a cancelled alarm cannot cancel a new one', async (t) => {
  let now = 0
  const sent = []
  const pending = Promise.withResolvers()
  const queue = openQueue(
    ':memory:',
    subject,
    async (_, body) => {
      sent.push(JSON.parse(body))
      if (sent.length === 1) return pending.promise
    },
    () => now
  )
  t.after(() => queue.close())
  queue.replace('device', data)
  now = first.at
  const started = queue.dispatch()
  await queue.dispatch()
  queue.remove('device')
  queue.replace('device', { subscription, alarms: [{ ...first, at: second.at }] })
  pending.reject({ statusCode: 410 })
  await started
  now = second.at
  await queue.dispatch()
  assert.deepEqual(sent, [{ id: first.id }, { id: first.id }])
})

test('late restarts skip stale notifications, rescheduling replaces earlier time', async (t) => {
  let now = 0
  const sent = []
  const queue = openQueue(
    ':memory:',
    subject,
    async (_, body) => sent.push(JSON.parse(body)),
    () => now
  )
  t.after(() => queue.close())
  queue.replace('device', data)
  queue.replace('device', { subscription, alarms: [{ ...first, at: first.at + 60_000 }, second] })
  now = first.at
  await queue.dispatch()
  assert.equal(sent.length, 0)
  now += 60_000
  await queue.dispatch()
  now = second.at + 600_000
  await queue.dispatch()
  assert.deepEqual(sent, [{ id: first.id }])
})
