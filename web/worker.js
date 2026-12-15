// The production build supplies CACHE and FILES. Never cache requests with diary data.
self.addEventListener('install', (event) => event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))))
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith('tihiy-') && name !== CACHE) await caches.delete(name)
      await self.clients.claim()
    })()
  )
)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  if (!FILES.includes(path)) return
  event.respondWith(caches.open(CACHE).then(async (c) => (await c.match(path)) || fetch(event.request)))
})

function lookup(db, table, key) {
  return new Promise((resolve, reject) => {
    const req = db.transaction(table).objectStore(table).get(key)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function localMessage(id) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('tihiy-den')
    req.onupgradeneeded = () => req.transaction.abort()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  try {
    const alarm = await lookup(db, 'alarms', id)
    const prefs = (await lookup(db, 'options', 'settings'))?.value
    if (!alarm || !prefs) return
    if (alarm.phase === 'probe') return { body: 'Уведомления работают. Хорошего дня!' }
    if (alarm.phase === 'weekend' && prefs.weekend) {
      const m = await lookup(db, 'media', alarm.item)
      if (m && m.status !== 'DONE')
        return {
          body: (m.kind === 'BOOK' ? 'Почитать' : 'Посмотреть') + ' на выходных · ' + m.title,
          media: m.id,
        }
    } else if (prefs.tasks && alarm.item) {
      const task = await lookup(db, 'entries', alarm.item)
      if (
        !task ||
        task.done ||
        task.kind !== 'TASK' ||
        Date.parse(task.date + 'T' + task.time) !== alarm.start
      )
        return
      return {
        title: task.title,
        body: (alarm.phase === 'start' ? 'Пора начинать · ' : 'Начало в ') + task.time,
        entry: task.id,
      }
    }
  } finally {
    db.close()
  }
}
self.addEventListener('push', (event) =>
  event.waitUntil(
    (async () => {
      let info, id
      try {
        id = event.data.json().id
        info = await localMessage(id)
      } catch {
        /* iOS requires a visible notification even after a storage reset. */
      }
      await self.registration.showNotification(info?.title || 'Тихий день', {
        body: info?.body || 'Проверьте планы в ежедневнике',
        icon: '/icon-192.png',
        tag: id,
        data: { entry: info?.entry, media: info?.media },
      })
    })()
  )
)
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const data = event.notification.data
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (list.length) {
        list[0].postMessage(data)
        await list[0].focus()
      } else {
        // The fragment never enters HTTP requests.
        const hash = data.entry
          ? 'entry=' + encodeURIComponent(data.entry)
          : data.media
            ? 'media=' + encodeURIComponent(data.media)
            : ''
        await self.clients.openWindow('/#' + hash)
      }
    })()
  )
})
