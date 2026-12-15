import { useState } from 'react'
import { BookOpen, Film, Plus, Search, Trash2, Tv, X } from 'lucide-react'
import { Cover } from './Cover.tsx'
import { db, type Settings } from './store.ts'
import {
  Dialog,
  kinds,
  newMedia,
  newNote,
  Segments,
  singular,
  statuses,
  Toggle,
  useHold,
  type Item,
} from './common.tsx'
import { human, iso, pad, priority } from './dates.ts'
import type { Entry, Media, MediaKind, MediaStatus, Thought } from './models.ts'
import { StillLife } from './Art.tsx'

const kindsIcons = { BOOK: BookOpen, MOVIE: Film, SERIES: Tv }
const noteTime = (t: number) =>
  new Date(t).toLocaleString('ru-RU', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
type Actions = { edit: (e: Item, create?: boolean) => void; remove: (e: Item) => void }
function RecordCard({ item, edit, remove }: { item: Media | Thought } & Actions) {
  const hold = useHold(() => remove(item))
  if ('text' in item)
    return (
      <button className="card note" {...hold} onClick={() => edit(item)}>
        {item.title && <h3>{item.title}</h3>}
        <span>{item.text}</span>
        <time>{noteTime(item.createdAt)}</time>
      </button>
    )
  const Icon = kindsIcons[item.kind]
  return (
    <button className="card film" {...hold} onClick={() => edit(item)}>
      {item.cover ? (
        <img className="poster" alt="" src={'data:image/jpeg;base64,' + item.cover} />
      ) : (
        <div className="poster">
          <Icon />
        </div>
      )}
      <div>
        <small>{statuses(item.kind)[item.status]}</small>
        <h3>{item.title}</h3>
        {item.creator && <span>{item.creator}</span>}
        {item.thoughts && <span className="excerpt">{item.thoughts}</span>}
      </div>
    </button>
  )
}
export function Collection({
  media,
  notes,
  edit,
  remove,
  kind,
  setKind,
}: {
  media?: Media[]
  notes: Thought[]
  kind: MediaKind
  setKind: (k: MediaKind) => void
} & Actions) {
  const [query, search] = useState('')
  const [status, setStatus] = useState<MediaStatus | 'ALL'>('ALL')
  const rows: (Thought | Media)[] = media
    ? media.filter((m) => m.kind === kind && (m.status === status || status === 'ALL'))
    : notes
  const filtered = rows
    .filter((m) =>
      [m.title, 'text' in m ? m.text : m.creator + ' ' + m.thoughts]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    )
    .sort((a, b) => b.updatedAt - a.updatedAt)
  const add = () => edit(media ? newMedia(kind) : newNote(), true)
  return (
    <>
      {media && (
        <div className="kindBar">
          {(Object.keys(kinds) as MediaKind[]).map((k) => {
            const Icon = kindsIcons[k]
            return (
              <button
                key={k}
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k)
                  setStatus('ALL')
                  search('')
                }}
              >
                <Icon />
                {kinds[k]}
              </button>
            )
          })}
        </div>
      )}
      <div className="collectionTools">
        <label className="search">
          <Search />
          <input
            placeholder={media ? 'Поиск в коллекции' : 'Поиск по заметкам'}
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {media && (
          <select
            aria-label="Статус"
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
          >
            <option value="ALL">Все статусы</option>
            {Object.entries(statuses(kind)).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        )}
        <button className="btn primary" onClick={add}>
          <Plus />
          {media ? 'Добавить' : 'Новая заметка'}
        </button>
      </div>
      {filtered.length > 0 ? (
        <div className={'records ' + (media ? 'shelf' : '')}>
          {filtered.map((m) => (
            <RecordCard key={m.id} item={m} edit={edit} remove={remove} />
          ))}
        </div>
      ) : (
        <div className="empty card">
          <StillLife />
          <strong>
            {query || status !== 'ALL'
              ? 'Ничего не найдено'
              : media
                ? 'В этом разделе пока пусто'
                : 'Здесь будут ваши заметки'}
          </strong>
          <span>
            {query || status !== 'ALL'
              ? 'Попробуйте изменить условия поиска'
              : media
                ? 'Сохраните, что хотите прочитать или посмотреть'
                : 'Запишите идею, наблюдение или пару слов о дне'}
          </span>
        </div>
      )}
    </>
  )
}
function PlanFields({
  item: e,
  change,
  prefs,
}: {
  item: Entry
  change: (val: Entry) => void
  prefs: Settings
}) {
  const early = new Date(Date.parse(e.date + 'T' + e.time) - prefs.lead * 3600000)
  return (
    <>
      <Segments
        value={e.kind}
        choices={{ TASK: 'Задача', EVENT: 'Событие' }}
        change={(kind) =>
          change(
            kind === 'TASK'
              ? { ...e, kind }
              : { ...e, kind, done: false, priority: 'NORMAL', dueDate: '', dueTime: '' }
          )
        }
      />
      <label>
        Название
        <input
          required
          placeholder={e.kind === 'TASK' ? 'Что нужно сделать?' : 'Что запланировано?'}
          value={e.title}
          onChange={(ev) => change({ ...e, title: ev.target.value })}
        />
      </label>
      <div className="pair">
        <label>
          Дата начала
          <input
            type="date"
            min="1900-01-01"
            max="2100-12-31"
            required
            value={e.date}
            onChange={(ev) => change({ ...e, date: ev.target.value })}
          />
        </label>
        <label>
          Время начала
          <input type="time" value={e.time} onChange={(ev) => change({ ...e, time: ev.target.value })} />
        </label>
      </div>
      {e.time && (
        <button type="button" className="textBtn" onClick={() => change({ ...e, time: '' })}>
          Без времени <X size={14} />
        </button>
      )}
      {e.kind === 'TASK' && (
        <>
          {prefs.tasks && (
            <p className="hint">
              {Number.isFinite(+early)
                ? +early + prefs.lead * 3600000 <= Date.now()
                  ? 'Время начала прошло'
                  : (+early <= Date.now()
                      ? 'Напоминание после сохранения'
                      : 'Напоминание ' +
                        human(iso(early)) +
                        ' в ' +
                        pad(early.getHours()) +
                        ':' +
                        pad(early.getMinutes())) + ' и в момент начала'
                : 'Укажите время начала для напоминаний'}
            </p>
          )}
          <div className="pair">
            <label>
              Срок выполнения
              <input
                type="date"
                min={e.date}
                max="2100-12-31"
                value={e.dueDate}
                onChange={(ev) => change({ ...e, dueDate: ev.target.value, dueTime: '' })}
              />
            </label>
            <label>
              Приоритет
              <select
                value={e.priority}
                onChange={(ev) => change({ ...e, priority: ev.target.value as Entry['priority'] })}
              >
                {Object.entries(priority).map(([v, k]) => (
                  <option key={v} value={v}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {e.dueDate && (
            <button
              type="button"
              className="textBtn"
              onClick={() => change({ ...e, dueDate: '', dueTime: '' })}
            >
              Убрать срок <X size={14} />
            </button>
          )}
        </>
      )}
      <label>
        Подробности
        <textarea rows={3} value={e.details} onChange={(ev) => change({ ...e, details: ev.target.value })} />
      </label>
      {e.kind === 'TASK' && (
        <Toggle label="Задача выполнена" checked={e.done} set={(done) => change({ ...e, done })} />
      )}
    </>
  )
}
export function Editor({
  initial,
  create,
  close,
  saved,
  remove,
  prefs,
}: {
  initial: Item
  create: boolean
  close: () => void
  saved: (e: Item) => void
  remove: () => void
  prefs: Settings
}) {
  const [item, change] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const name =
    'date' in item
      ? create
        ? 'Новый план'
        : 'Редактировать план'
      : 'text' in item
        ? create
          ? 'Новая заметка'
          : 'Заметка'
        : singular[item.kind]
  async function save() {
    const title = item.title.trim()
    if (!title && (!('text' in item) || !item.text.trim()))
      return setError('text' in item ? 'Введите заголовок или текст заметки' : 'Введите название')
    setBusy(true)
    try {
      if ('date' in item) await db.entries.put({ ...item, title })
      else if ('text' in item) await db.thoughts.put({ ...item, title, updatedAt: Date.now() })
      else await db.media.put({ ...item, title, updatedAt: Date.now() })
      saved(item)
    } catch {
      setError('Сохранить не удалось. Проверьте свободное место на устройстве.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog title={name} close={close}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        {'date' in item ? (
          <PlanFields item={item} change={change} prefs={prefs} />
        ) : 'text' in item ? (
          <>
            <label>
              Заголовок
              <input value={item.title} onChange={(e) => change({ ...item, title: e.target.value })} />
            </label>
            <label>
              Текст заметки
              <textarea
                rows={9}
                placeholder="О чём вы думаете?"
                value={item.text}
                onChange={(e) => change({ ...item, text: e.target.value })}
              />
            </label>
            <p className="hint">{noteTime(item.createdAt)} · Для диктовки нажмите микрофон на клавиатуре.</p>
          </>
        ) : (
          <>
            <Segments value={item.kind} choices={singular} change={(kind) => change({ ...item, kind })} />
            <label>
              Название
              <input
                required
                value={item.title}
                onChange={(e) => change({ ...item, title: e.target.value })}
              />
            </label>
            <label>
              {item.kind === 'BOOK' ? 'Автор' : 'Режиссёр или год'}
              <input value={item.creator} onChange={(e) => change({ ...item, creator: e.target.value })} />
            </label>
            <Segments
              choices={statuses(item.kind)}
              value={item.status}
              change={(status) => change({ ...item, status })}
            />
            <Cover
              item={item}
              onBusyChange={setBusy}
              onChange={(cover) => change((prev) => ('cover' in prev ? { ...prev, cover } : prev))}
            />
            <label>
              Впечатления
              <textarea
                rows={4}
                value={item.thoughts}
                onChange={(e) => change({ ...item, thoughts: e.target.value })}
              />
            </label>
            <p className="hint">Для диктовки нажмите микрофон на клавиатуре.</p>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          {!create && (
            <button type="button" aria-label="Удалить" className="icon trash" onClick={remove}>
              <Trash2 />
            </button>
          )}
          <button className="btn" type="button" onClick={close}>
            Отмена
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            Сохранить
          </button>
        </div>
      </form>
    </Dialog>
  )
}
