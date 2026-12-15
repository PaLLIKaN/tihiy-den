import { createHash, ECDH } from 'node:crypto'
import { createServer } from 'node:http'

const BODY_LIMIT = 256 * 1024
const ALARM_LIMIT = 2_000

// Only send to browser push services. Never accept arbitrary URLs, ports,
// userinfo, or paths on other APIs hosted on the same origin.
function allowedEndpoint(value) {
  if (typeof value !== 'string' || value.length > 4096 || /[^\x21-\x7e]/.test(value)) return false
  const url = URL.parse(value)
  if (
    !url ||
    url.href !== value ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    value.includes('#')
  )
    return false
  if (/^([a-z0-9-]+\.)+notify\.windows\.com$/.test(url.hostname)) {
    return url.pathname === '/w/' && /^\?token=[\w+/%=-]+$/.test(url.search)
  }
  if (value.includes('?')) return false
  switch (url.hostname) {
    case 'web.push.apple.com':
      return /^\/[\w-]+={0,2}$/.test(url.pathname)
    case 'fcm.googleapis.com':
      return /^\/(fcm\/send|wp)\/[\w:-]+$/.test(url.pathname)
    case 'updates.push.services.mozilla.com':
      return /^\/wpush\/v[12]\/[\w-]+={0,2}$/.test(url.pathname)
    default:
      return false
  }
}

function exactFields(value, fields) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => fields.includes(key))
  )
}

function validKey(value, size) {
  if (typeof value !== 'string' || value.length !== Math.ceil((size * 4) / 3)) return false
  const bytes = Buffer.from(value, 'base64url')
  if (bytes.length !== size || bytes.toString('base64url') !== value) return false
  if (size === 16) return true
  try {
    return ECDH.convertKey(bytes, 'prime256v1').equals(bytes)
  } catch {
    return false
  }
}

function validSchedule(data) {
  if (!exactFields(data, ['subscription', 'alarms'])) return false
  const { subscription, alarms } = data
  if (
    !exactFields(subscription, ['endpoint', 'expirationTime', 'keys']) ||
    !allowedEndpoint(subscription.endpoint) ||
    (subscription.expirationTime != null && !Number.isSafeInteger(subscription.expirationTime)) ||
    !exactFields(subscription.keys, ['p256dh', 'auth']) ||
    !validKey(subscription.keys.p256dh, 65) ||
    !validKey(subscription.keys.auth, 16) ||
    !Array.isArray(alarms) ||
    alarms.length > ALARM_LIMIT
  )
    return false
  const seen = new Set()
  for (const alarm of alarms) {
    if (
      !exactFields(alarm, ['id', 'at']) ||
      typeof alarm.id !== 'string' ||
      !/^[0-9a-f]{32}$/.test(alarm.id) ||
      seen.has(alarm.id) ||
      !Number.isSafeInteger(alarm.at) ||
      alarm.at < 0 ||
      alarm.at > 253402300799999
    )
      return false
    seen.add(alarm.id)
  }
  return true
}

async function handle(request, response, queue) {
  function reply(status, data) {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    response.end(JSON.stringify(data))
  }
  const { method, url, headers } = request
  if (method === 'GET' && url === '/api/push/key') return reply(200, { publicKey: queue.publicKey })
  if (method === 'GET' && url === '/api/push/health') return reply(200, { ok: true })
  if (url !== '/api/push/schedule' || !['PUT', 'DELETE'].includes(method)) {
    return reply(404, { error: 'not_found' })
  }
  if (
    !/^Bearer [0-9a-f]{64}$/.test(headers.authorization) ||
    request.headersDistinct.authorization.length !== 1
  )
    return reply(401, { error: 'unauthorized' })
  const owner = createHash('sha256').update(headers.authorization.slice(7)).digest('hex')
  if (method === 'DELETE') {
    queue.remove(owner)
    return reply(200, { ok: true })
  }
  if (headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply(415, { error: 'json_required' })
  }
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > BODY_LIMIT) return reply(413, { error: 'too_large' })
    chunks.push(chunk)
  }
  let data
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return reply(400, { error: 'invalid_json' })
  }
  if (!validSchedule(data)) return reply(400, { error: 'invalid_schedule' })
  const result = queue.replace(owner, data)
  if (result === 'subscription_conflict') return reply(409, { error: result })
  if (result === 'queue_full') return reply(503, { error: result })
  reply(200, { ok: true })
}

export function pushServer(queue) {
  return createServer({ requestTimeout: 15_000 }, (request, response) => {
    handle(request, response, queue).catch(() => {
      // Neither request bodies, authorization headers nor push endpoints may enter logs.
      if (response.destroyed) return
      console.error('Push request failed')
      response.writeHead(500, { 'Content-Type': 'application/json' })
      response.end('{"error":"server_error"}')
    })
  })
}
