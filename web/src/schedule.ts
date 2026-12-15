import type { Entry, Media } from './models.ts'

export type LocalAlarm = {
  id: string
  at: number
  phase: 'early' | 'start' | 'weekend' | 'probe'
  item?: string
  start?: number
}
export function randomHex(n: number) {
  return [...crypto.getRandomValues(new Uint8Array(n))].map((i) => i.toString(16).padStart(2, '0')).join('')
}
export function plan(
  entries: Entry[],
  media: Media[],
  prefs: { tasks: boolean; lead: 1 | 2; weekend: boolean },
  previous: LocalAlarm[],
  now: number,
  probe = false
) {
  const alarms: LocalAlarm[] = []
  const key = (a: Omit<LocalAlarm, 'id'>) => JSON.stringify([a.phase, a.start, a.item])
  const old = new Map(previous.map((a) => [key(a), a]))
  function add(data: Omit<LocalAlarm, 'id'>) {
    const same = old.get(key(data))
    // Preserve elapsed phases across edits, launches and interval changes.
    if (same && (same.at <= now || (data.at <= now && same.at <= now + 10000))) alarms.push(same)
    else alarms.push({ ...data, at: data.at <= now ? now + 5000 : data.at, id: same?.id ?? randomHex(16) })
  }
  if (prefs.tasks)
    for (const e of entries) {
      if (e.done || e.kind !== 'TASK' || !e.time) continue
      const start = Date.parse(e.date + 'T' + e.time)
      if (!Number.isFinite(start) || start <= now) continue
      const common = { item: e.id, start }
      if (start > now + 7000) add({ ...common, phase: 'early', at: start - prefs.lead * 3600000 })
      add({ ...common, phase: 'start', at: start })
    }
  if (prefs.weekend) {
    const available = media.filter((m) => m.status !== 'DONE')
    if (available.length) {
      const d = new Date(now)
      d.setHours(11, 0, 0, 0)
      d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7))
      if (+d <= now) d.setDate(d.getDate() + 7)
      for (let i = 0; i < 52; i++) {
        add({
          phase: 'weekend',
          at: +d,
          start: +d,
          item: available[Math.floor(+d / 604800000) % available.length].id,
        })
        d.setDate(d.getDate() + 7)
      }
    }
  }
  if (probe) alarms.push({ id: randomHex(16), phase: 'probe', at: now + 60000 })
  else if (prefs.tasks || prefs.weekend)
    alarms.push(...previous.filter((a) => a.phase === 'probe' && a.at > now))
  // An incoming message may be in transit when the app returns to the foreground.
  // Retain its lookup briefly, without scheduling it again.
  const kept = new Set(alarms.map((a) => a.id))
  const active = new Map(
    entries.filter((e) => !e.done && e.kind === 'TASK').map((e) => [e.id, Date.parse(e.date + 'T' + e.time)])
  )
  const openMedia = new Set(media.filter((m) => m.status !== 'DONE').map((m) => m.id))
  alarms.push(
    ...previous.filter((a) => {
      if (a.at > now || now - a.at >= 600000 || kept.has(a.id)) return false
      if (a.phase === 'weekend') return prefs.weekend && openMedia.has(a.item!)
      if (a.phase === 'probe') return prefs.tasks || prefs.weekend
      return prefs.tasks && active.get(a.item!) === a.start
    })
  )
  return alarms.sort((a, b) => a.at - b.at)
}
// Only this projection crosses the network boundary.
export function wireSchedule(alarms: LocalAlarm[], now: number) {
  // The server ignores past times for new schedules but keeps any retry in flight.
  return alarms.filter((a) => a.at > now - 600000).map(({ id, at }) => ({ id, at }))
}
