import type { Entry, Priority } from './models.ts'
export const pad = (n: number) => String(n).padStart(2, '0')
export const iso = (date = new Date()) =>
  [String(date.getFullYear()).padStart(4, '0'), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
export const asDate = (day: string) => new Date(day + 'T12:00')
export const human = (day: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) =>
  asDate(day).toLocaleDateString('ru-RU', opts)
export const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)
export function moveMonth(day: string, by: number) {
  const d = asDate(day)
  const n = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + by)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(n, last))
  return iso(d)
}
export function monthGrid(day: string) {
  const first = asDate(day.slice(0, 7) + '-01')
  const last = new Date(first)
  last.setMonth(last.getMonth() + 1, 0)
  first.setDate(1 - ((first.getDay() + 6) % 7))
  const result: string[] = []
  while (first <= last || result.length % 7) {
    result.push(iso(first))
    first.setDate(first.getDate() + 1)
  }
  return result
}
export const priority = { HIGH: 'Высокий', NORMAL: 'Обычный', LOW: 'Низкий' }
const score: Record<Priority, number> = { HIGH: 2, NORMAL: 1, LOW: 0 }
export function forDay(entries: Entry[], day: string) {
  return entries
    .filter((e) => e.date <= day && day <= (e.dueDate || e.date))
    .sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        score[b.priority] - score[a.priority] ||
        (a.time || '99').localeCompare(b.time || '99') ||
        a.title.localeCompare(b.title, 'ru')
    )
}
