import { DatabaseSync } from 'node:sqlite'
import webPush from 'web-push'

const GRACE = 10 * 60_000
const CAPACITY = 200_000
const BATCH = 16

// Each installation owns one subscription. Keep only the alarms that still
// need delivery; the link between opaque IDs and diary records stays on-device.
export function openQueue(path, subject, send = webPush.sendNotification, clock = Date.now) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA secure_delete=ON;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS vapid (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), publicKey TEXT NOT NULL, privateKey TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS devices (
      owner TEXT PRIMARY KEY, endpoint TEXT UNIQUE NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS alarms (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL REFERENCES devices ON DELETE CASCADE,
      id TEXT NOT NULL, due INTEGER NOT NULL, next INTEGER NOT NULL, attempts INTEGER DEFAULT 0,
      UNIQUE(owner,id)
    );
    CREATE INDEX IF NOT EXISTS by_next ON alarms(next);
  `)

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  const keys = transaction(() => {
    const stored = db.prepare('SELECT publicKey,privateKey FROM vapid').get()
    if (stored) return stored
    const created = webPush.generateVAPIDKeys()
    db.prepare('INSERT INTO vapid VALUES (1,?,?)').run(created.publicKey, created.privateKey)
    return created
  })

  const byEndpoint = db.prepare('SELECT owner FROM devices WHERE endpoint=?')
  const byOwner = db.prepare('SELECT * FROM devices WHERE owner=?')
  const addDevice = db.prepare('INSERT INTO devices VALUES(?,?,?,?)')
  const removeDevice = db.prepare('DELETE FROM devices WHERE owner=?')
  const current = db.prepare('SELECT seq,id,due FROM alarms WHERE owner=?')
  const count = db.prepare('SELECT count(*) AS total FROM alarms')
  const cancel = db.prepare('DELETE FROM alarms WHERE seq=?')
  const enqueue = db.prepare('INSERT INTO alarms(owner,id,due,next) VALUES(?,?,?,?)')
  const retry = db.prepare('UPDATE alarms SET next=?,attempts=attempts+1 WHERE seq=?')
  const prune = db.prepare(
    'DELETE FROM devices WHERE owner=? AND NOT EXISTS (SELECT 1 FROM alarms WHERE owner=?)'
  )
  const due = db.prepare(`SELECT seq,owner,id,due,attempts,endpoint,p256dh,auth
    FROM alarms JOIN devices USING(owner) WHERE next<=? ORDER BY next LIMIT ?`)

  function replace(
    owner,
    {
      subscription: {
        endpoint,
        keys: { p256dh, auth },
      },
      alarms,
    }
  ) {
    return transaction(() => {
      const binding = byEndpoint.get(endpoint)
      if (binding && binding.owner !== owner) return 'subscription_conflict'
      const old = byOwner.get(owner)
      const unchanged = old?.endpoint === endpoint && old.p256dh === p256dh && old.auth === auth
      const now = clock()
      const pending = current.all(owner)
      const wanted = new Map(alarms.map((a) => [a.id, a.at]))
      const cancelled = []
      for (const alarm of pending) {
        // Preserve retry state and any in-flight sends on idempotent resync.
        if (unchanged && wanted.get(alarm.id) === alarm.due) wanted.delete(alarm.id)
        else cancelled.push(alarm.seq)
      }
      const fresh = [...wanted].filter(([, at]) => at > now)
      if (fresh.length > cancelled.length && count.get().total + fresh.length - cancelled.length > CAPACITY) {
        return 'queue_full'
      }
      if (!unchanged) {
        removeDevice.run(owner)
        addDevice.run(owner, endpoint, p256dh, auth)
      } else {
        for (const seq of cancelled) cancel.run(seq)
      }
      for (const [id, at] of fresh) enqueue.run(owner, id, at, at)
      prune.run(owner, owner)
    })
  }

  async function deliver({ seq, owner, id, due, endpoint, p256dh, auth, attempts }) {
    const ttl = Math.ceil((due + GRACE - clock()) / 1000)
    if (ttl > 0) {
      try {
        await send({ endpoint, keys: { p256dh, auth } }, JSON.stringify({ id }), {
          vapidDetails: { subject, ...keys },
          TTL: ttl,
          urgency: 'high',
          timeout: 10_000,
          topic: id,
        })
      } catch (error) {
        const status = error.statusCode
        // A replacement may have rotated the endpoint during the network call.
        // The never-reused seq prevents a stale response touching its successor.
        if (status === 404 || status === 410) {
          db.prepare('DELETE FROM devices WHERE owner=(SELECT owner FROM alarms WHERE seq=?)').run(seq)
          return
        }
        if (!status || status >= 500 || status === 408 || status === 429) {
          const delay = Math.max(15 * 2 ** attempts, Number(error.headers?.['retry-after']) || 0)
          const next = clock() + delay * 1000
          if (next < due + GRACE) {
            retry.run(next, seq)
            return
          }
        }
        console.warn('Push could not be delivered', status || 'network')
      }
    }
    transaction(() => {
      cancel.run(seq)
      prune.run(owner, owner)
    })
  }

  let dispatching = false
  async function dispatch() {
    if (dispatching) return false
    dispatching = true
    try {
      const alarms = due.all(clock(), BATCH)
      await Promise.all(alarms.map(deliver))
      return alarms.length === BATCH
    } finally {
      dispatching = false
    }
  }

  return {
    publicKey: keys.publicKey,
    replace,
    remove: (owner) => removeDevice.run(owner),
    dispatch,
    close: () => db.close(),
  }
}
