import { useEffect, useRef, type ReactNode, type PointerEvent, type MouseEvent } from 'react'
import { X, Trash2 } from 'lucide-react'
import type { Entry, Media, MediaKind, MediaStatus, Thought } from './models.ts'
import { db } from './store.ts'

export type Item = Entry | Media | Thought
export type View = 'calendar' | 'notes' | 'media' | 'backup'
export type Panel = 'about' | 'theme' | 'holidays' | 'quotes' | 'push' | 'filters' | null
export const kinds = { BOOK: 'Книги', MOVIE: 'Фильмы', SERIES: 'Сериалы' }
export const singular = { BOOK: 'Книга', MOVIE: 'Фильм', SERIES: 'Сериал' }
export const statuses = (k: MediaKind): Record<MediaStatus, string> => ({
  PLANNED: 'В планах',
  IN_PROGRESS: k === 'BOOK' ? 'Читаю' : 'Смотрю',
  DONE: k === 'BOOK' ? 'Прочитано' : 'Просмотрено',
})
export function newEntry(day: string): Entry {
  return {
    id: crypto.randomUUID(),
    date: day,
    title: '',
    details: '',
    kind: 'TASK',
    time: '',
    priority: 'NORMAL',
    done: false,
    dueDate: '',
    dueTime: '',
  }
}
export const newNote = (): Thought => ({
  id: crypto.randomUUID(),
  text: '',
  title: '',
  createdAt: Date.now(),
  updatedAt: Date.now(),
})
export const newMedia = (kind: MediaKind): Media => ({
  id: crypto.randomUUID(),
  kind,
  status: 'PLANNED',
  title: '',
  creator: '',
  thoughts: '',
  cover: '',
  updatedAt: Date.now(),
})
export const tableFor = (item: Item) =>
  'date' in item ? db.entries : 'text' in item ? db.thoughts : db.media
export function useHold(onHold: (r: DOMRect) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const start = useRef([0, 0])
  const held = useRef(false)
  const clear = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => clear, [])
  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0) return
      clear()
      held.current = false
      start.current = [e.clientX, e.clientY]
      const el = e.currentTarget
      timer.current = setTimeout(() => {
        held.current = true
        onHold(el.getBoundingClientRect())
      }, 480)
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      if (Math.hypot(start.current[0] - e.clientX, start.current[1] - e.clientY) > 9) clear()
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu(e: MouseEvent<HTMLElement>) {
      e.preventDefault()
      clear()
      if (!held.current) onHold(e.currentTarget.getBoundingClientRect())
      held.current = true
    },
    onClickCapture(e: MouseEvent<HTMLElement>) {
      if (held.current && e.detail) {
        e.preventDefault()
        e.stopPropagation()
        held.current = false
      }
    },
  }
}
export function Dialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialogBody">
        <div className="row dialogTitle">
          <h2>{title}</h2>
          <button className="icon" aria-label="Закрыть" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function ConfirmDelete({
  item,
  close,
  remove,
}: {
  item: Item
  close: () => void
  remove: () => void
}) {
  return (
    <Dialog title="Удалить запись?" close={close}>
      <p className="wrap">«{item.title || ('text' in item && item.text.slice(0, 100))}»</p>
      <p>Восстановить запись можно будет только из резервной копии.</p>
      <div className="actions">
        <button className="btn" onClick={close}>
          Отмена
        </button>
        <button className="btn danger" onClick={remove}>
          <Trash2 />
          Удалить
        </button>
      </div>
    </Dialog>
  )
}
export function Toggle({
  label,
  checked,
  set,
  disabled,
}: {
  label: string
  checked: boolean
  set: (b: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="toggle">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => set(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  )
}
export function Segments<T extends string>({
  choices,
  value,
  change,
}: {
  choices: Record<T, string>
  value: T
  change: (v: T) => void
}) {
  return (
    <div className="segments">
      {(Object.keys(choices) as T[]).map((k) => (
        <button type="button" key={k} aria-pressed={value === k} onClick={() => change(k)}>
          {choices[k]}
        </button>
      ))}
    </div>
  )
}
