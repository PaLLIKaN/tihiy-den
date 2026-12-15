import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Flag, Plus, SlidersHorizontal, X } from 'lucide-react'
import { holidaysForDay, productionForDay, type HolidayKind } from './almanac/index.ts'
import { capital, forDay, human, monthGrid, moveMonth, priority } from './dates.ts'
import { Dialog, newEntry, Segments, useHold } from './common.tsx'
import type { Entry, Priority } from './models.ts'
import type { Settings } from './store.ts'
import { StillLife } from './Art.tsx'

export const categories: Record<HolidayKind, string> = {
  STATE: 'Государственные',
  MEMORIAL: 'Памятные',
  PROFESSIONAL: 'Профессиональные',
}
const days = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const states = { ALL: 'Все', OPEN: 'В работе', DONE: 'Выполнены' }
type Filter = { state: keyof typeof states; priority: Priority | 'ALL' }
const any: Filter = { state: 'ALL', priority: 'ALL' }
type Preview = { date: string; rect: DOMRect }
type Props = {
  today: string
  day: string
  select: (day: string) => void
  prefs: Settings
  entries: Entry[]
  edit: (e: Entry, isNew?: boolean) => void
  remove: (e: Entry) => void
  toggle: (e: Entry) => void
}
const marksFor = (d: string, p: Settings) => holidaysForDay(d).filter((h) => p.show[h.kind])
function Day({
  date,
  day,
  today,
  select,
  items,
  prefs,
  peek,
}: { date: string; items: Entry[]; peek: (p: Preview) => void } & Pick<
  Props,
  'day' | 'today' | 'select' | 'prefs'
>) {
  const hold = useHold((rect) => peek({ date, rect }))
  const hues = [...new Set(marksFor(date, prefs).map((h) => prefs.colors[h.kind]))]
  const task = items.some((e) => e.kind === 'TASK')
  const event = items.some((e) => e.kind === 'EVENT')
  const other = date.slice(0, 7) !== day.slice(0, 7)
  const unavailable = date < '1900-01-01' || date > '2100-12-31'
  return (
    <button
      className={'day' + (other ? ' other' : '') + (date === today ? ' today' : '')}
      data-day={date}
      {...hold}
      aria-pressed={date === day}
      disabled={unavailable}
      aria-label={
        human(date, { day: 'numeric', month: 'long', year: 'numeric' }) +
        (items.length ? ', дел ' + items.length : '')
      }
      onClick={() => select(date)}
    >
      <span>{Number(date.slice(8))}</span>
      <i className="dots">
        {task && <b className="taskDot" />}
        {event && <b className="eventDot" />}
        {hues.map((h) => (
          <b style={{ background: h }} key={h} />
        ))}
      </i>
    </button>
  )
}
function Peek({
  preview,
  entries,
  close,
  edit,
}: { preview: Preview; close: () => void } & Pick<Props, 'entries' | 'edit'>) {
  const ref = useRef<HTMLDivElement>(null)
  const list = forDay(entries, preview.date).filter((i) => i.kind === 'TASK')
  useLayoutEffect(() => {
    const el = ref.current!
    const r = preview.rect
    const left = Math.max(
      10,
      Math.min(innerWidth - el.offsetWidth - 10, r.left + r.width / 2 - el.offsetWidth / 2)
    )
    const above = r.top >= el.offsetHeight + 12
    el.style.left = left + 'px'
    el.style.top =
      (above
        ? r.top - el.offsetHeight - 8
        : Math.max(8, Math.min(innerHeight - el.offsetHeight - 8, r.bottom + 8))) + 'px'
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', escape)
    window.addEventListener('scroll', close)
    return () => {
      window.removeEventListener('keydown', escape)
      window.removeEventListener('scroll', close)
    }
  }, [close, preview])
  return (
    <div
      className="shade peekShade"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="peek" role="dialog" aria-label="Задачи дня" ref={ref}>
        <div className="row">
          <strong>Задачи · {human(preview.date)}</strong>
          <button className="icon" onClick={close} aria-label="Закрыть">
            <X />
          </button>
        </div>
        {!list.length && <p>На этот день задач нет</p>}
        {list.map((e) => (
          <button
            className="peekItem"
            key={e.id}
            onClick={() => {
              close()
              edit(e)
            }}
          >
            <time>{e.time || '—'}</time>
            <span className={e.done ? 'done' : ''}>{e.title}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
function AgendaRow({
  item: e,
  edit,
  toggle,
  remove,
}: { item: Entry } & Pick<Props, 'edit' | 'toggle' | 'remove'>) {
  const hold = useHold(() => remove(e))
  return (
    <div className={'agendaRow ' + e.kind} {...hold}>
      {e.kind === 'TASK' ? (
        <button
          className="tick"
          aria-label={e.done ? 'Вернуть в работу' : 'Выполнить задачу'}
          aria-pressed={e.done}
          onClick={() => toggle(e)}
        >
          <span>{e.done && <Check size={15} />}</span>
        </button>
      ) : (
        <i className="eventDot" />
      )}
      <button className="entryBody" onClick={() => edit(e)}>
        <strong className={e.done ? 'done' : ''}>{e.title}</strong>
        {e.details && <span className="excerpt">{e.details}</span>}
        <span className="meta">
          {e.time && <time>{e.time}</time>}
          {e.kind === 'EVENT' ? 'Событие' : !e.time && 'Без времени'}
          {e.dueDate && <span>До {human(e.dueDate)}</span>}
          {e.priority !== 'NORMAL' && (
            <span className={e.priority}>
              <Flag size={13} />
              {priority[e.priority]}
            </span>
          )}
        </span>
      </button>
    </div>
  )
}

export function Calendar({ today, day, prefs, select, entries, edit, remove, toggle }: Props) {
  const [filter, setFilter] = useState(any)
  const [filters, openFilters] = useState(false)
  const [preview, peek] = useState<Preview | null>(null)
  const active = filter.state !== 'ALL' || filter.priority !== 'ALL'
  const all = forDay(entries, day)
  const visible = all.filter(
    (e) =>
      e.kind === 'EVENT' ||
      ((filter.priority === 'ALL' || filter.priority === e.priority) &&
        (filter.state === 'ALL' || e.done === (filter.state === 'DONE')))
  )
  const holidays = marksFor(day, prefs)
  const prod = prefs.production ? productionForDay(day) : ''
  const year = day.slice(0, 4)
  const touch = useRef([0, 0])
  const go = (n: number) => {
    const date = moveMonth(day, n)
    if (date >= '1900-01-01' && date <= '2100-12-31') select(date)
  }
  useEffect(() => {
    peek(null)
  }, [day])
  return (
    <div className="columns">
      <section className="card month" aria-label="Календарь месяца">
        <div className="row monthTitle">
          <h2>
            {capital(human(day, { month: 'long' }))} <span>{year}</span>
          </h2>
          <div className="tools">
            <button className="todayBtn" onClick={() => select(today)}>
              Сегодня
            </button>
            <button
              className="icon"
              aria-label="Предыдущий месяц"
              disabled={day.startsWith('1900-01')}
              onClick={() => go(-1)}
            >
              <ChevronLeft />
            </button>
            <button
              className="icon"
              aria-label="Следующий месяц"
              disabled={day.startsWith('2100-12')}
              onClick={() => go(1)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
        <div
          className="grid"
          onTouchStart={(e) => {
            touch.current = [e.touches[0].clientX, e.touches[0].clientY]
          }}
          onTouchEnd={(e) => {
            const t = e.changedTouches[0],
              dx = t.clientX - touch.current[0]
            if (!preview && Math.abs(dx) > 65 && Math.abs(t.clientY - touch.current[1]) < 35)
              go(dx < 0 ? 1 : -1)
          }}
        >
          {days.map((d) => (
            <div key={d} className="weekday">
              {d}
            </div>
          ))}
          {monthGrid(day).map((d) => (
            <Day
              key={d}
              date={d}
              day={day}
              today={today}
              prefs={prefs}
              items={forDay(entries, d)}
              select={select}
              peek={peek}
            />
          ))}
        </div>
        <div className="legend">
          <span>
            <b className="taskDot" />
            Задачи
          </span>
          <span>
            <b className="eventDot" />
            События
          </span>
          {(Object.keys(categories) as HolidayKind[])
            .filter((k) => prefs.show[k])
            .map((k) => (
              <span key={k}>
                <b style={{ background: prefs.colors[k] }} />
                {categories[k]}
              </span>
            ))}
        </div>
      </section>
      <section className="card agenda">
        <div className="row">
          <h2>{human(day)}</h2>
          <button
            className={'icon filter' + (active ? ' active' : '')}
            aria-label="Фильтры задач"
            onClick={() => openFilters(true)}
          >
            <SlidersHorizontal />
          </button>
        </div>
        <div className="subday">
          {capital(human(day, { weekday: 'long' }))}
          {day === today ? ' · Сегодня' : ''}
          {prod && !['Выходной день', 'Рабочий день'].includes(prod) ? ' · ' + prod : ''}
        </div>
        {holidays.length > 0 && (
          <div className="holidays">
            {holidays.map((h) => (
              <div key={h.title}>
                <b style={{ background: prefs.colors[h.kind] }} />
                {h.title}
              </div>
            ))}
          </div>
        )}
        {active && (
          <button className="textBtn" onClick={() => setFilter(any)}>
            Сбросить фильтры <X size={14} />
          </button>
        )}
        {visible.length ? (
          <div className="list">
            {visible.map((e) => (
              <AgendaRow key={e.id} item={e} edit={edit} remove={remove} toggle={toggle} />
            ))}
          </div>
        ) : (
          <div className="empty small">
            <StillLife />
            <strong>{all.length ? 'Нет подходящих задач' : 'Планов пока нет'}</strong>
            <span>{all.length ? 'Попробуйте другие фильтры' : 'Добавьте задачу или событие'}</span>
          </div>
        )}
        <button className="btn primary addPlan" onClick={() => edit(newEntry(day), true)}>
          <Plus />
          Добавить
        </button>
      </section>
      {preview && <Peek preview={preview} entries={entries} close={() => peek(null)} edit={edit} />}
      {filters && (
        <Dialog close={() => openFilters(false)} title="Фильтры задач">
          <h3>Статус</h3>
          <Segments
            choices={states}
            value={filter.state}
            change={(state) => setFilter({ ...filter, state })}
          />
          <h3>Приоритет</h3>
          <Segments
            choices={{ ALL: 'Все', ...priority }}
            value={filter.priority}
            change={(priority) => setFilter({ ...filter, priority })}
          />
          <p>События и праздники видны при любых фильтрах.</p>
          <div className="actions">
            <button className="btn" onClick={() => setFilter(any)}>
              Сбросить
            </button>
            <button className="btn primary" onClick={() => openFilters(false)}>
              Готово
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
