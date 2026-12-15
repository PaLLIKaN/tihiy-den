import { db, option, settings, setOption } from './store.ts'
import { plan, randomHex, wireSchedule } from './schedule.ts'

export const supportMessage =
  'Для уведомлений на iPhone откройте сайт через Safari, добавьте его на экран «Домой» и запустите с иконки. Нужна iOS 16.4 или новее и HTTPS.'
export const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && isSecureContext
const noPermission = 'Разрешите уведомления в настройках устройства и откройте приложение снова.'
export async function prepareSubscription() {
  if (!pushSupported()) throw Error(supportMessage)
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg?.active) throw Error('Перезапустите установленное приложение после загрузки.')
  const response = await request('key')
  if (!response.ok) throw Error()
  const { publicKey } = await response.json()
  return async () => {
    // Called synchronously by the toggle: WebKit requires a direct user gesture.
    if (Notification.permission === 'denied') throw Error(noPermission)
    if (Notification.permission !== 'granted') {
      try {
        await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
        await setOption('vapid', publicKey)
      } catch {
        throw Error(noPermission)
      }
    }
  }
}
async function request(path: string, options?: RequestInit) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    return await fetch('/api/push/' + path, {
      ...options,
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}
async function sync(probe: boolean) {
  const prefs = await settings()
  const active = prefs.tasks || prefs.weekend
  let token = await option('device', '')
  if (!active && !token) return
  if (!token) {
    token = randomHex(32)
    await setOption('device', token)
  }
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
  if (!active || !pushSupported() || Notification.permission !== 'granted') {
    await db.alarms.clear()
    const result = await request('schedule', { method: 'DELETE', headers })
    if (!result.ok) throw Error()
    if (pushSupported()) {
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = await reg?.pushManager.getSubscription()
      await sub?.unsubscribe()
    }
    await db.options.delete('device')
    if (active) throw Error(pushSupported() ? noPermission : supportMessage)
    return
  }
  const keyResponse = await request('key')
  if (!keyResponse.ok) throw Error()
  const { publicKey } = await keyResponse.json()
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg?.active) throw Error('Для уведомлений откройте установленную версию после загрузки приложения.')
  let sub = await reg.pushManager.getSubscription()
  const lastKey = await option('vapid', '')
  if (sub && lastKey !== publicKey) {
    await sub.unsubscribe()
    sub = null
  }
  const subscribe = () =>
    reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
  if (!sub) sub = await subscribe()
  await setOption('vapid', publicKey)
  const now = Date.now()
  const alarms = await db.transaction('rw', db.alarms, db.entries, db.media, async () => {
    const items = plan(
      await db.entries.toArray(),
      await db.media.toArray(),
      prefs,
      await db.alarms.toArray(),
      now,
      probe
    )
    await db.alarms.clear()
    await db.alarms.bulkPut(items)
    return wireSchedule(items, now)
  })
  // Never send the local alarm object, which has the diary id.
  const send = (subscription: PushSubscription) =>
    request('schedule', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ subscription: subscription.toJSON(), alarms: alarms.slice(0, 2000) }),
    })
  let result = await send(sub)
  if (result.status === 409) {
    await sub.unsubscribe()
    result = await send(await subscribe())
  }
  if (!result.ok) throw Error()
  if (alarms.length > 2000) throw Error('Запланированы только 2 000 ближайших напоминаний.')
}
let running = Promise.resolve()
export function syncPush(probe = false) {
  const run = () => sync(probe)
  const next = running.then(() => (navigator.locks ? navigator.locks.request('tihiy-den-push', run) : run()))
  running = next.catch(() => {})
  return next.then(
    () => {
      window.dispatchEvent(new CustomEvent('pushstate', { detail: '' }))
      return true
    },
    (err) => {
      const message =
        (err?.constructor === Error && err.message) ||
        'Расписание не обновлено. Проверьте сеть и сервер уведомлений. Повторим при подключении.'
      window.dispatchEvent(new CustomEvent('pushstate', { detail: message }))
      return false
    }
  )
}
