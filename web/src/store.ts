import Dexie, { type Table } from 'dexie'
import type { Diary, Entry, Media, Thought } from './models.ts'
import type { HolidayKind, QuoteMode } from './almanac/index.ts'
import type { LocalAlarm } from './schedule.ts'

export type Settings = {
  accent: string
  colors: Record<HolidayKind, string>
  show: Record<HolidayKind, boolean>
  production: boolean
  quotes: QuoteMode
  tasks: boolean
  lead: 1 | 2
  weekend: boolean
}
export const defaults: Settings = {
  accent: '#386951',
  colors: { STATE: '#d86760', MEMORIAL: '#7197d5', PROFESSIONAL: '#e6a14b' },
  show: { STATE: true, MEMORIAL: true, PROFESSIONAL: true },
  production: true,
  quotes: 'DAILY',
  tasks: false,
  lead: 1,
  weekend: false,
}
type Option = { key: string; value: unknown }
class DiaryDB extends Dexie {
  entries!: Table<Entry, string>
  thoughts!: Table<Thought, string>
  media!: Table<Media, string>
  options!: Table<Option, string>
  alarms!: Table<LocalAlarm, string>
  constructor() {
    super('tihiy-den')
    this.version(1).stores({ entries: 'id', thoughts: 'id', media: 'id', options: 'key', alarms: 'id' })
  }
}
export const db = new DiaryDB()
export async function option<T>(key: string, fallback: T): Promise<T> {
  return ((await db.options.get(key))?.value as T) ?? fallback
}
export function setOption(key: string, value: unknown) {
  return db.options.put({ key, value })
}
export function settings() {
  return option('settings', defaults)
}
export function configure(change: Partial<Settings>) {
  return db.transaction('rw', db.options, async () =>
    setOption('settings', { ...(await settings()), ...change })
  )
}
export function snapshot(): Promise<Diary> {
  return db.transaction('r', db.entries, db.thoughts, db.media, async () => ({
    entries: await db.entries.toArray(),
    thoughts: await db.thoughts.toArray(),
    media: await db.media.toArray(),
  }))
}
export function restore(data: Diary, replace: boolean) {
  return db.transaction('rw', db.entries, db.thoughts, db.media, async () => {
    async function add<T extends { id: string }>(table: Table<T, string>, values: T[]) {
      if (replace) await table.clear()
      const keys = new Set(await table.toCollection().primaryKeys())
      const items = values.filter((item) => !keys.has(item.id))
      if (items.length) await table.bulkAdd(items)
      return items.length
    }
    return (
      (await add(db.entries, data.entries)) +
      (await add(db.thoughts, data.thoughts)) +
      (await add(db.media, data.media))
    )
  })
}
