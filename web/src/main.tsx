import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Bell,
  CalendarDays,
  ChevronRight,
  Clapperboard,
  CloudOff,
  DatabaseBackup,
  Feather,
  Menu,
  NotebookText,
  Palette,
  Quote,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react'
import { Calendar } from './Calendar.tsx'
import { Collection, Editor } from './Records.tsx'
import { BackupView } from './BackupView.tsx'
import { SettingsPanel, readable } from './Settings.tsx'
import { Landscape, Logo } from './Art.tsx'
import { ConfirmDelete, tableFor, type Item, type Panel, type View } from './common.tsx'
import { iso } from './dates.ts'
import { db, defaults, option, settings, snapshot } from './store.ts'
import type { Entry, MediaKind } from './models.ts'
import { quoteForDay, refreshCalendar } from './almanac/index.ts'
import { syncPush } from './push.ts'
import './styles.css'
import './forms.css'

const views = { calendar: 'Календарь', notes: 'Заметки', media: 'Развлечения', backup: 'Резервная копия' }
const icons = { calendar: CalendarDays, notes: NotebookText, media: Clapperboard, backup: DatabaseBackup }
const failed = 'Не удалось сохранить изменения. Проверьте свободное место на устройстве.'
const iphoneBrowser =
  /iPhone|iPad|iPod/.test(navigator.userAgent) &&
  !(navigator as Navigator & { standalone?: boolean }).standalone &&
  !matchMedia('(display-mode:standalone)').matches
const resetPush = () => {
  void syncPush()
}
const root = createRoot(document.getElementById('root')!)
function App() {
  const [view, setView] = useState<View>('calendar')
  const [menu, showMenu] = useState(false)
  const [panel, show] = useState<Panel>(null)
  const [kind, setKind] = useState<MediaKind>('BOOK')
  const [today, setToday] = useState(iso())
  const [day, select] = useState(today)
  const [editor, open] = useState<{ item: Item; create: boolean } | null>(null)
  const [deleting, remove] = useState<Item | null>(null)
  const [message, setMessage] = useState('')
  const [pushError, pushState] = useState('')
  const [offline, setOffline] = useState(!navigator.onLine)
  const [installHint, hint] = useState(iphoneBrowser)
  const [, bump] = useState(0)
  const redraw = () => bump((n) => n + 1)
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const prefs = useLiveQuery(settings, [], defaults)
  const data = useLiveQuery(snapshot, [])
  const lastBackup = useLiveQuery(() => option('lastBackup', 0), [], 0)
  const year = Number(day.slice(0, 4))
  const quote = quoteForDay(today, prefs.quotes)
  function notify(s: string) {
    clearTimeout(timeout.current)
    setMessage(s)
    timeout.current = setTimeout(() => setMessage(''), 3800)
  }
  function navigate(v: View) {
    setView(v)
    showMenu(false)
    window.scrollTo(0, 0)
  }
  function edit(item: Item, create = false) {
    open({ item, create })
  }
  function saved(e: Item) {
    if ('date' in e && (editor?.create || day < e.date || day > (e.dueDate || e.date))) select(e.date)
    if ('cover' in e) setKind(e.kind)
    open(null)
    notify('Сохранено')
    if (!('text' in e)) resetPush()
  }
  async function erase() {
    if (!deleting) return
    try {
      await tableFor(deleting).delete(deleting.id)
      remove(null)
      open(null)
      notify('Запись удалена')
      resetPush()
    } catch {
      notify(failed)
    }
  }
  async function toggle(e: Entry) {
    try {
      await db.entries.update(e.id, { done: !e.done })
      resetPush()
    } catch {
      notify(failed)
    }
  }
  useEffect(() => {
    const tick = () => setToday(iso())
    const interval = setInterval(tick, 30000)
    const online = () => {
      setOffline(false)
      resetPush()
      refreshCalendar(year).then(redraw)
    }
    const offline = () => setOffline(true)
    const visible = () => {
      if (!document.hidden) {
        tick()
        resetPush()
      }
    }
    const state = (e: Event) => pushState((e as CustomEvent).detail)
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') showMenu(false)
    }
    window.addEventListener('keydown', esc)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    window.addEventListener('pushstate', state)
    document.addEventListener('visibilitychange', visible)
    refreshCalendar(year).then(redraw)
    resetPush()
    return () => {
      clearInterval(interval)
      window.removeEventListener('keydown', esc)
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      window.removeEventListener('pushstate', state)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [year, today])
  useEffect(() => {
    async function jump(value: { entry?: string; media?: string }) {
      if (value.entry) {
        const e = await db.entries.get(value.entry)
        if (e) {
          navigate('calendar')
          select(e.date)
          edit(e)
        }
      } else if (value.media) {
        const m = await db.media.get(value.media)
        if (m) {
          setKind(m.kind)
          navigate('media')
          edit(m)
        }
      }
    }
    const receive = (e: MessageEvent) => {
      if (e.data && !document.querySelector('dialog[open]')) void jump(e.data)
    }
    navigator.serviceWorker?.addEventListener('message', receive)
    if (location.hash) {
      void jump(Object.fromEntries(new URLSearchParams(location.hash.slice(1))))
      history.replaceState(null, '', '/')
    }
    return () => navigator.serviceWorker?.removeEventListener('message', receive)
  }, [])
  const touch = useRef([0, 0])
  const reminder =
    data &&
    data.entries.length + data.thoughts.length + data.media.length > 0 &&
    Date.now() - lastBackup > 7 * 86400000
  return (
    <div
      className="shell"
      style={{ '--seed': prefs.accent, '--primary': readable(prefs.accent) } as CSSProperties}
      onTouchStart={(e) => {
        touch.current = [e.touches[0].clientX, e.touches[0].clientY]
      }}
      onTouchEnd={(e) => {
        const t = e.changedTouches[0],
          x = touch.current[0]
        if (Math.abs(t.clientY - touch.current[1]) < 40 && !document.querySelector('dialog[open]')) {
          if (menu && x - t.clientX > 60) showMenu(false)
          else if (!menu && x < 22 && t.clientX - x > 60) showMenu(true)
        }
      }}
    >
      {menu && <div className="shade navShade" onClick={() => showMenu(false)} />}
      <aside className={menu ? 'open' : ''}>
        <div className="brand">
          <Feather />
          Тихий день
          <button className="icon mobile" aria-label="Закрыть меню" onClick={() => showMenu(false)}>
            <X />
          </button>
        </div>
        <button
          className="appearance"
          onClick={() => {
            showMenu(false)
            show('theme')
          }}
        >
          <Palette />
          Цвет приложения
          <i style={{ background: prefs.accent }} />
        </button>
        <nav>
          {(Object.keys(views) as View[]).map((v) => {
            const Icon = icons[v]
            return (
              <button
                aria-label={views[v]}
                aria-current={view === v ? 'page' : undefined}
                key={v}
                onClick={() => navigate(v)}
              >
                <Icon />
                {views[v]}
                {v === 'backup' && reminder && <i className="reminder" aria-label="Пора сохранить копию" />}
              </button>
            )
          })}
        </nav>
        <div className="sideBottom">
          <button
            className="navSettings"
            onClick={() => {
              showMenu(false)
              show('about')
            }}
          >
            <Settings2 />
            Настройки
            <ChevronRight />
          </button>
          <button className="private" onClick={() => navigate('backup')}>
            <ShieldCheck />
            <span>{reminder ? 'Пора сохранить копию' : 'Данные на устройстве'}</span>
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="row">
          <button className="mobile icon" aria-label="Меню" onClick={() => showMenu(true)}>
            <Menu />
          </button>
          <h1>{views[view]}</h1>
          <div className="tools">
            {offline && (
              <span className="offline" title="Автономный режим">
                <CloudOff />
              </span>
            )}
            <button className="icon bell" aria-label="Уведомления" onClick={() => show('push')}>
              <Bell />
              {(prefs.tasks || prefs.weekend) && <i />}
            </button>
            <button
              className="logo"
              title="О приложении и настройки"
              aria-label="О приложении и настройки"
              onClick={() => show('about')}
            >
              <Logo />
            </button>
          </div>
        </header>
        {installHint && (
          <div className="installHint row">
            <p>
              Для установки в Safari выберите «Поделиться» → «На экран Домой». Начните вести дневник и
              перенесите записи с Android уже в приложении, открытом с иконки. У вкладки Safari отдельные
              данные.
            </p>
            <button className="icon" aria-label="Скрыть подсказку" onClick={() => hint(false)}>
              <X />
            </button>
          </div>
        )}
        {pushError && (
          <button className="warning" onClick={() => show('push')}>
            {pushError}
          </button>
        )}
        {view === 'calendar' && (
          <button className="quote" onClick={() => show('quotes')} aria-label={'Цитаты. ' + quote.text}>
            <Landscape />
            <span className="fade" />
            <div className="verse">
              <Quote className="quoteMark" fill="currentColor" />
              <span>
                {quote.text}
                {quote.author && <small>{quote.author}</small>}
              </span>
            </div>
          </button>
        )}
        {data &&
          (view === 'calendar' ? (
            <Calendar
              day={day}
              select={select}
              today={today}
              prefs={prefs}
              entries={data.entries}
              edit={edit}
              remove={remove}
              toggle={toggle}
            />
          ) : view === 'backup' ? (
            <BackupView data={data} notify={notify} refresh={resetPush} />
          ) : (
            <Collection
              key={view}
              media={view === 'media' ? data.media : undefined}
              notes={data.thoughts}
              kind={kind}
              setKind={setKind}
              edit={edit}
              remove={remove}
            />
          ))}
      </div>
      {panel && (
        <SettingsPanel
          panel={panel}
          open={show}
          prefs={prefs}
          notify={notify}
          year={year}
          redraw={redraw}
          pushError={pushError}
        />
      )}
      {editor && (
        <Editor
          initial={editor.item}
          create={editor.create}
          close={() => open(null)}
          saved={saved}
          remove={() => remove(editor.item)}
          prefs={prefs}
        />
      )}
      {deleting && <ConfirmDelete item={deleting} remove={erase} close={() => remove(null)} />}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </div>
  )
}

async function start() {
  if (!window.isSecureContext || !crypto.randomUUID) {
    root.render(<p>Для безопасного хранения записей откройте «Тихий день» по HTTPS.</p>)
    return
  }
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then(() => navigator.serviceWorker.ready)
      .then(resetPush)
      .catch(() => console.warn('Автономная загрузка недоступна'))
  }
  try {
    await db.open()
    root.render(<App />)
  } catch {
    root.render(<p>Не удалось открыть хранилище. Проверьте доступ к данным сайта и свободное место.</p>)
  }
}
void start()
