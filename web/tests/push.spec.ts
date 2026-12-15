import { test, expect } from '@playwright/test'
import { createECDH, randomBytes } from 'node:crypto'

// Use a test subscription. Never contact an actual phone or push service.
test('only opaque reminders leave the client, completion cancels, disable deletes', async ({
  page,
  context,
  browserName,
}) => {
  const writes: { method: string; body: any; auth: string }[] = []
  await page.exposeFunction('recordSchedule', (write: (typeof writes)[number]) => { writes.push(write) })
  await page.addInitScript((keys) => {
    const request = window.fetch
    window.fetch = async (input, init) => {
      if (input === '/api/push/schedule' && init) {
        await (window as any).recordSchedule({
          method: init.method,
          body: init.body ? JSON.parse(String(init.body)) : null,
          auth: new Headers(init.headers).get('authorization'),
        })
      }
      return request(input, init)
    }
    Object.defineProperty(window, 'Notification', { value: { permission: 'granted' }, configurable: true })
    if (!('PushManager' in window)) Object.defineProperty(window, 'PushManager', { value: class {} })
    const sub = {
      toJSON: () => ({
        endpoint: 'https://web.push.apple.com/ExampleSubscription',
        keys,
      }),
      unsubscribe: async () => true,
    }
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
      configurable: true,
      get: () => ({ getSubscription: async () => sub, subscribe: async () => sub }),
    })
  }, {
    auth: randomBytes(16).toString('base64url'),
    p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
  })
  await page.route('https://**', (route) => route.abort())
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const enabled = page.getByRole('switch', { name: 'Напоминания о задачах' })
  await click('Уведомления')
  await enabled.click()
  await expect(enabled).toBeChecked()
  await expect(page.getByText('Настройки сохранены.')).toBeVisible()
  await click('Готово')
  await click('Добавить')
  await page.getByLabel('Название').fill('Личное название')
  await page.getByLabel('Подробности').fill('Секретные заметки')
  await page.getByLabel('Дата начала').fill('2036-06-08')
  await page.getByLabel('Время начала').fill('16:30')
  await page.getByLabel('Срок выполнения').fill('2036-06-11')
  await click('Сохранить')
  await expect.poll(() => writes.at(-1)?.body?.alarms?.length).toBe(2)
  const target = Date.parse('2036-06-08T16:30:00+05:00')
  const times = () => writes.at(-1)?.body?.alarms?.map((a: { at: number }) => a.at)
  expect(times()).toEqual([target - 3600000, target])
  // Chromium exposes service workers to Playwright. Dispatch a test push into the
  // built worker and capture the message just before the platform would show it.
  if (browserName === 'chromium') {
    const worker = context.serviceWorkers()[0]
    const result = await worker.evaluate(async (id) => {
      let output: unknown
      let done: Promise<unknown> | undefined
      const scope = self as any
      scope.registration.showNotification = async (title: string, options: any) => {
        output = { title, body: options.body }
      }
      const event = Object.assign(new Event('push'), {
        data: { json: () => ({ id }) },
        waitUntil: (p: Promise<unknown>) => {
          done = p
        },
      })
      scope.dispatchEvent(event)
      await done
      return output
    }, writes.at(-1)?.body.alarms[0].id)
    expect(result).toEqual({ title: 'Личное название', body: 'Начало в 16:30' })
  }
  await click('Уведомления')
  await click('За 2 часа')
  await expect.poll(times).toEqual([target - 7200000, target])
  await click('Готово')
  await click('Выполнить задачу')
  await expect.poll(times).toEqual([])
  await click('Уведомления')
  await click('Проверить через минуту')
  await expect.poll(() => writes.at(-1)?.body?.alarms?.length).toBe(1)
  await enabled.click()
  await expect(enabled).not.toBeChecked()
  await expect.poll(() => writes.at(-1)?.method).toBe('DELETE')
  for (const w of writes) {
    expect(w.auth).toMatch(/^Bearer [a-f0-9]{64}$/)
    if (w.method === 'PUT') {
      expect(Object.keys(w.body).sort()).toEqual(['alarms', 'subscription'])
      for (const alarm of w.body.alarms) {
        expect(Object.keys(alarm).sort()).toEqual(['at', 'id'])
        expect(alarm.id).toMatch(/^[a-f0-9]{32}$/)
        expect(Number.isInteger(alarm.at)).toBe(true)
      }
    }
  }
  expect(JSON.stringify(writes)).not.toMatch(/Личное название|Секретные заметки/)
})
