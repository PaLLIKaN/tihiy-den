import { fixed, moving } from './observances.ts'
import { daily, people } from './quotes.ts'
import { getCalendar } from './production.ts'

export { productionForDay, refreshCalendar } from './production.ts'

export type QuoteMode = 'DAILY' | 'PEOPLE' | 'MIXED'
export type CalendarQuote = {
  text: string
  author?: string
  work?: string
  sourceUrl?: string
  translation?: string
}

export type HolidayKind = 'STATE' | 'MEMORIAL' | 'PROFESSIONAL'
export type Holiday = { title: string; kind: HolidayKind }

const mod = (value: number, base: number) => ((value % base) + base) % base

export function quoteForDay(day: string, mode: QuoteMode): CalendarQuote {
  // Interpret a local calendar date as a whole day, independent of DST and UTC offset.
  const epochDay = Date.parse(day + 'T00:00:00Z') / 86_400_000
  const sequence = mode === 'MIXED' ? Math.floor(epochDay / 2) : epochDay
  const personal = mode === 'PEOPLE' || (mode === 'MIXED' && mod(epochDay, 2) === 1)
  return personal
    ? people[mod(sequence, people.length)]
    : { text: daily[mod(sequence, daily.length)] }
}

const observances = new Map<number, Map<string, Holiday[]>>()

function observancesForYear(year: number) {
  const cached = observances.get(year)
  if (cached) return cached

  const result = new Map<string, Holiday[]>()
  function add(day: string, kind: HolidayKind, title: string) {
    const list = result.get(day) ?? []
    list.push({ kind, title })
    result.set(day, list)
  }

  for (const [day, kind, title] of fixed) add(year + '-' + day, kind, title)
  for (const [month, weekday, ordinal, kind, title] of moving) {
    const reverse = ordinal < 0
    const base = new Date(Date.UTC(year, month - (reverse ? 0 : 1), reverse ? 0 : 1))
    const direction = reverse ? -1 : 1
    const offset = mod(direction * (weekday - base.getUTCDay()), 7) + (Math.abs(ordinal) - 1) * 7
    base.setUTCDate(base.getUTCDate() + direction * offset)
    add(base.toISOString().slice(0, 10), kind, title)
  }
  add(new Date(Date.UTC(year, 0, 256)).toISOString().slice(0, 10), 'PROFESSIONAL', 'День программиста')
  if (year >= 2029) add(year + '-10-18', 'PROFESSIONAL', 'День биотехнолога')
  for (const list of result.values()) {
    list.sort((a, b) => a.kind === b.kind
      ? (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)
      : (a.kind === 'MEMORIAL' ? -1 : 1))
  }
  observances.set(year, result)
  return result
}

// Fallback public holidays in the absence of an authoritative production calendar.
const stateDays = new Map<string, string>([
  ['02-23', 'День защитника Отечества'],
  ['03-08', 'Международный женский день'],
  ['05-01', 'Праздник Весны и Труда'],
  ['05-09', 'День Победы'],
  ['06-12', 'День России'],
  ['11-04', 'День народного единства'],
])
for (let d = 1; d <= 8; d++) {
  stateDays.set('01-0' + d, d === 7 ? 'Рождество Христово' : 'Новогодние каникулы')
}

export function holidaysForDay(day: string): Holiday[] {
  const year = Number(day.slice(0, 4))
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return []
  const calendar = getCalendar(year)
  const title = calendar
    ? calendar.days.find(item => item.date === day)?.holiday
    : year >= 2013 ? stateDays.get(day.slice(5)) : undefined
  const list = year >= 2026 ? observancesForYear(year).get(day) ?? [] : []
  return title ? [{ title, kind: 'STATE' }, ...list] : [...list]
}
