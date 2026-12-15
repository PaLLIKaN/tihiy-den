import { bundled } from './bundled.ts'

type ProductionDay = { date: string; type: number; holiday?: string; from?: string }
export type ProductionData = { published: string; days: ProductionDay[] }

const hour = 3_600_000
const maxBytes = 256 * 1024
const cacheKey = (year: number) => 'tihiy-den:production:' + year
const inFlight = new Map<number, Promise<boolean>>()

type Cache = { data?: ProductionData; success: number; attempted: number }
const memory = new Map<number, Cache>()

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Проверьте данные производственного календаря.')
}

function isDay(value: string) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

export function validate(data: ProductionData, year: number, previous?: ProductionData) {
  check(isDay(data.published) && (!previous || data.published >= previous.published))
  check(Array.isArray(data.days) && data.days.length <= 366)
  const seen = new Set<string>()
  const matchesYear = (item: string) => isDay(item) && Number(item.slice(0, 4)) === year
  for (const { date, type, from, holiday } of data.days) {
    check(matchesYear(date) && !seen.has(date) && [1, 2, 3].includes(type))
    seen.add(date)
    if (from !== undefined) check(type === 1 && matchesYear(from))
    if (holiday !== undefined) {
      check(type === 1 && typeof holiday === 'string' && holiday.trim() && holiday.length <= 200)
    }
  }
  check(data.days.some(day => day.holiday))
}

function load(year: number): Cache {
  const known = memory.get(year)
  if (known) return known
  const result: Cache = { data: bundled[year], success: 0, attempted: 0 }
  try {
    const saved = typeof window !== 'undefined' && window.localStorage.getItem(cacheKey(year))
    if (saved) {
      const parsed = JSON.parse(saved) as Cache
      if (parsed.data) {
        validate(parsed.data, year, result.data)
        result.data = parsed.data
        if (Number.isSafeInteger(parsed.success)) result.success = parsed.success
      }
      if (Number.isSafeInteger(parsed.attempted)) result.attempted = parsed.attempted
    }
  } catch {
    // A corrupt or inaccessible replaceable cache must not affect the diary.
  }
  memory.set(year, result)
  return result
}

export function getCalendar(year: number) {
  if (Number.isInteger(year) && year >= 1900 && year <= 2100) return load(year).data
}

const transferDate = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long' })

export function productionForDay(day: string): string {
  const calendar = getCalendar(Number(day.slice(0, 4)))
  if (!calendar || !isDay(day)) return ''
  const item = calendar.days.find(it => it.date === day)
  if (!item) return [0, 6].includes(new Date(day).getUTCDay()) ? 'Выходной день' : 'Рабочий день'
  if (item.from) return 'Перенос выходного с ' + transferDate.format(new Date(item.from))
  if (item.holiday) return 'Нерабочий праздничный день'
  if (item.type === 2) return 'Сокращённый рабочий день'
  if (item.type === 3) return 'Рабочий день по производственному календарю'
  return 'Выходной день'
}

function parse(xml: string, year: number): ProductionData {
  check(!/<!DOCTYPE|<!ENTITY/i.test(xml))
  const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement
  check(root.tagName === 'calendar' && !root.textContent?.trim() && root.childElementCount === 2)
  check(root.getAttribute('year') === String(year) && root.getAttribute('country') === 'ru'
    && root.getAttribute('lang') === 'ru')
  const holidays = [...root.children].find(el => el.tagName === 'holidays')
  const days = [...root.children].find(el => el.tagName === 'days')
  check(holidays && days && holidays.childElementCount <= 64 && days.childElementCount <= 366)

  const titles = new Map<string, string>()
  for (const el of holidays.children) {
    const id = el.getAttribute('id') ?? ''
    const title = el.getAttribute('title')
    check(el.tagName === 'holiday' && !el.childElementCount && /^\d{1,4}$/.test(id)
      && !titles.has(id) && title && title.trim() && title.length <= 200)
    titles.set(id, title)
  }
  function date(value: string | null) {
    check(value && /^\d{2}\.\d{2}$/.test(value))
    return year + '-' + value.replace('.', '-')
  }

  return {
    published: root.getAttribute('date')?.replaceAll('.', '-') ?? '',
    days: [...days.children].map(el => {
      const day = el.getAttribute('d')
      const type = el.getAttribute('t')
      const from = el.getAttribute('f')
      const id = el.getAttribute('h')
      check(el.tagName === 'day' && !el.childElementCount && type && /^[123]$/.test(type)
        && (id === null || titles.has(id)))
      return {
        date: date(day), type: Number(type),
        holiday: id === null ? undefined : titles.get(id),
        from: from === null ? undefined : date(from),
      }
    }),
  }
}

async function download(url: string, year: number) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    const response = await fetch(url, {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      cache: 'no-store', redirect: 'error',
    })
    check(response.status === 200 && response.body)
    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let xml = ''
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      check(size <= maxBytes)
      xml += decoder.decode(value, { stream: true })
    }
    return parse(xml + decoder.decode(), year)
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

async function update(year: number, cached: Cache) {
  cached.attempted = Date.now()
  let updated = false
  // Both mirrors of XMLCalendar allow browser access from self-hosted origins.
  for (const url of [
    'https://raw.githubusercontent.com/xmlcalendar/data/master/ru/' + year + '/calendar.xml',
    'https://cdn.jsdelivr.net/gh/xmlcalendar/data@master/ru/' + year + '/calendar.xml',
  ]) {
    try {
      const data = await download(url, year)
      validate(data, year, cached.data)
      cached.data = data
      cached.success = Date.now()
      updated = true
      break
    } catch {
      // A stale or broken response is no reason to replace the last usable calendar.
    }
  }
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(cacheKey(year), JSON.stringify(cached))
  } catch {
    // Storage can be full or disabled. Keep the calendar for this session.
  }
  return updated
}

export async function refreshCalendar(year: number, force = false): Promise<boolean> {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return false
  const running = inFlight.get(year)
  if (running) return running
  const cached = load(year)
  const now = Date.now()
  const recent = (stamp: number, duration: number) => stamp > 0 && stamp <= now && now - stamp < duration
  if (!force && (recent(cached.success, 168 * hour) || recent(cached.attempted, hour))) return false
  const request = update(year, cached).finally(() => inFlight.delete(year))
  inFlight.set(year, request)
  return request
}
