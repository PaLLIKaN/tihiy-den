import { useState, useEffect, type PointerEvent } from 'react'
import {
  Bell,
  BookOpenText,
  CalendarDays,
  Check,
  ChevronRight,
  ExternalLink,
  Palette,
  RefreshCw,
  RotateCcw,
  Send,
} from 'lucide-react'
import { quoteForDay, refreshCalendar, type HolidayKind, type QuoteMode } from './almanac/index.ts'
import { configure, defaults, type Settings } from './store.ts'
import { Dialog, Segments, Toggle, type Panel } from './common.tsx'
import { categories } from './Calendar.tsx'
import { iso } from './dates.ts'
import { Logo } from './Art.tsx'
import { prepareSubscription, pushSupported, supportMessage, syncPush } from './push.ts'

export function readable(hex: string) {
  const values = hex
    .slice(1)
    .match(/../g)!
    .map((x) => parseInt(x, 16))
  const linear = (v: number) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4)
  while (values.reduce((a, v, i) => a + linear(v) * [0.2126, 0.7152, 0.0722][i], 0) > 0.176)
    values.forEach((v, i) => {
      values[i] = Math.floor(v * 0.94)
    })
  return '#' + values.map((v) => v.toString(16).padStart(2, '0')).join('')
}
function hsv(hex: string) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)!
    .map((x) => parseInt(x, 16) / 255)
  const v = Math.max(r, g, b),
    d = v - Math.min(r, g, b)
  const h = !d ? 0 : ((v === r ? (g - b) / d : v === g ? (b - r) / d + 2 : (r - g) / d + 4) + 6) % 6
  return { h: h * 60, s: v ? d / v : 0, v }
}
function hexOf({ h, s, v }: ReturnType<typeof hsv>) {
  return (
    '#' +
    [5, 3, 1]
      .map((n) => {
        const k = (n + h / 60) % 6
        return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))))
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
}
function ColorPicker({ value, reset, done }: { value: string; reset: string; done: (c: string) => void }) {
  const [color, set] = useState(hsv(value))
  const hex = hexOf(color)
  const a = (color.h * Math.PI) / 180
  function move(e: PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * 2 - 1,
      y = ((e.clientY - r.top) / r.height) * 2 - 1
    set({ ...color, h: ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360, s: Math.min(1, Math.hypot(x, y)) })
  }
  return (
    <div className="picker">
      <div
        className="wheel"
        style={{ filter: 'brightness(' + color.v + ')' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          move(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
        }}
      >
        <span
          style={{ left: 50 + 50 * color.s * Math.sin(a) + '%', top: 50 - 50 * color.s * Math.cos(a) + '%' }}
        />
      </div>
      <input
        type="range"
        min="0"
        max="1"
        step=".01"
        aria-label="Яркость"
        value={color.v}
        onChange={(e) => set({ ...color, v: Number(e.target.value) })}
      />
      <div className="row">
        <label className="colorInput">
          <input
            type="color"
            aria-label="Выбрать цвет"
            value={hex}
            onChange={(e) => set(hsv(e.target.value))}
          />
          {hex.toUpperCase()}
        </label>
        <button className="textBtn" onClick={() => set(hsv(reset))}>
          <RotateCcw size={16} />
          По умолчанию
        </button>
      </div>
      <button className="btn primary" style={{ background: readable(hex) }} onClick={() => done(hex)}>
        <Check />
        Применить цвет
      </button>
    </div>
  )
}
const names = {
  about: 'О приложении',
  theme: 'Цвет приложения',
  holidays: 'Праздники России',
  quotes: 'Цитаты',
  push: 'Уведомления',
  filters: 'Фильтры',
}
const quoteOptions: Record<QuoteMode, string> = {
  DAILY: 'Цитаты дня',
  PEOPLE: 'Цитаты личностей',
  MIXED: 'Вперемешку',
}
function PushSettings({
  prefs,
  error,
  notify,
}: {
  prefs: Settings
  error: string
  notify: (s: string) => void
}) {
  const [connect, setConnect] = useState<null | (() => Promise<void>)>(null)
  const [pending, setPending] = useState(false)
  const [info, setInfo] = useState('')
  const [retry, again] = useState(0)
  useEffect(() => {
    let live = true
    prepareSubscription()
      .then((fn) => {
        if (live) setConnect(() => fn)
      })
      .catch((e) => {
        if (live)
          setInfo(
            !pushSupported()
              ? supportMessage
              : (e.constructor === Error && e.message) || 'Сервер уведомлений пока недоступен.'
          )
      })
    return () => {
      live = false
    }
  }, [retry])
  async function update(change: Partial<Settings>) {
    setPending(true)
    try {
      if (change.tasks || change.weekend) await connect?.()
      await configure(change)
      setInfo('')
      if (await syncPush()) setInfo('Настройки сохранены.')
    } catch (e) {
      setInfo(e instanceof Error ? e.message : 'Не удалось включить уведомления.')
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="form">
      <p>
        На сервер уходят только время отправки, случайные коды и данные push-подписки. Текст подставляется на
        устройстве. Для доставки нужен интернет.
      </p>
      <Toggle
        label="Напоминания о задачах"
        disabled={pending || (!prefs.tasks && !connect)}
        checked={prefs.tasks}
        set={(tasks) => update({ tasks })}
      />
      {prefs.tasks && (
        <>
          <Segments
            choices={{ one: 'За 1 час', two: 'За 2 часа' }}
            value={prefs.lead === 1 ? 'one' : 'two'}
            change={(v) => {
              if (!pending) void update({ lead: v === 'one' ? 1 : 2 })
            }}
          />
          <p className="hint">
            Второе уведомление придёт в момент начала. Для задач без времени напоминаний нет.
          </p>
        </>
      )}
      <Toggle
        label="Идея на выходные"
        disabled={pending || (!prefs.weekend && !connect)}
        checked={prefs.weekend}
        set={(weekend) => update({ weekend })}
      />
      <p className="hint">В субботу в 11:00 предложим одну книгу, фильм или сериал из незавершённых.</p>
      {(prefs.weekend || prefs.tasks) && (
        <button
          className="btn"
          disabled={pending || !connect}
          onClick={async () => {
            setPending(true)
            if (await syncPush(true)) {
              setInfo('Проверочное уведомление запланировано через минуту.')
              notify('Проверка через минуту')
            }
            setPending(false)
          }}
        >
          <Send />
          Проверить через минуту
        </button>
      )}
      {info && <p role="status">{info}</p>}
      {error && <p className="error">{error}</p>}
      {(error || (!connect && info && pushSupported())) && (
        <button
          className="textBtn"
          onClick={() => {
            setInfo('')
            again((n) => n + 1)
            void syncPush()
          }}
        >
          Повторить подключение
        </button>
      )}
    </div>
  )
}
export function SettingsPanel({
  panel,
  open,
  prefs,
  notify,
  year,
  redraw,
  pushError,
}: {
  panel: NonNullable<Panel>
  open: (p: Panel) => void
  prefs: Settings
  notify: (s: string) => void
  year: number
  redraw: () => void
  pushError: string
}) {
  const [color, choose] = useState<HolidayKind | null>(null)
  const [updating, loading] = useState(false)
  const quote = quoteForDay(iso(), prefs.quotes)
  function change(p: Partial<Settings>) {
    return configure(p).catch(() => notify('Не удалось сохранить настройки'))
  }
  return (
    <Dialog
      title={color ? categories[color] : names[panel]}
      close={() => (color ? choose(null) : open(null))}
    >
      {panel === 'about' && (
        <>
          <div className="identity">
            <Logo />
            <div>
              <h3>Тихий день</h3>
              <span>Веб-версия 1.0.0</span>
            </div>
          </div>
          {(
            [
              ['theme', Palette],
              ['holidays', CalendarDays],
              ['quotes', BookOpenText],
              ['push', Bell],
            ] as const
          ).map(([v, Icon]) => (
            <button className="menuLine" key={v} onClick={() => open(v)}>
              <Icon />
              {names[v]}
              <ChevronRight />
            </button>
          ))}
          <a
            className="menuLine"
            href="https://github.com/PaLLIKaN/tihiy-den/tree/main/web"
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink />
            Проект на GitHub
            <ChevronRight />
          </a>
          <p>
            Записи хранятся на этом устройстве. Сохраняйте резервную копию перед удалением приложения или
            сменой телефона.
          </p>
        </>
      )}
      {panel === 'theme' && (
        <ColorPicker
          value={prefs.accent}
          reset={defaults.accent}
          done={(accent) => {
            void change({ accent })
            open(null)
          }}
        />
      )}
      {panel === 'push' && <PushSettings prefs={prefs} error={pushError} notify={notify} />}
      {panel === 'holidays' &&
        (color ? (
          <ColorPicker
            value={prefs.colors[color]}
            reset={defaults.colors[color]}
            done={(hex) => {
              void change({ colors: { ...prefs.colors, [color]: hex } })
              choose(null)
            }}
          />
        ) : (
          <div className="form">
            {(Object.keys(categories) as HolidayKind[]).map((k) => (
              <div key={k} className="row">
                <Toggle
                  label={categories[k]}
                  checked={prefs.show[k]}
                  set={(checked) => change({ show: { ...prefs.show, [k]: checked } })}
                />
                <button
                  className="swatch"
                  aria-label={'Цвет · ' + categories[k]}
                  style={{ background: prefs.colors[k] }}
                  onClick={() => choose(k)}
                />
              </div>
            ))}
            <Toggle
              label="Переносы и сокращённые дни"
              checked={prefs.production}
              set={(production) => change({ production })}
            />
            <p>Производственный календарь на {year} год автоматически проверяется раз в неделю.</p>
            <button
              className="btn"
              disabled={updating}
              onClick={async () => {
                loading(true)
                const ok = await refreshCalendar(year, true)
                loading(false)
                redraw()
                notify(ok ? 'Календарь обновлён' : 'Обновление недоступно. Сохранены прежние даты.')
              }}
            >
              <RefreshCw />
              {updating ? 'Обновляем…' : 'Обновить сейчас'}
            </button>
          </div>
        ))}
      {panel === 'quotes' && (
        <>
          {(Object.keys(quoteOptions) as QuoteMode[]).map((k) => (
            <label key={k} className="radio">
              <input
                type="radio"
                name="quote"
                checked={prefs.quotes === k}
                onChange={() => change({ quotes: k })}
              />
              {quoteOptions[k]}
            </label>
          ))}
          <div className="quoteExample">
            «{quote.text}»
            {quote.author && (
              <p>
                {quote.author} · {quote.work}
              </p>
            )}
            {quote.translation && <p>{quote.translation}</p>}
            {quote.sourceUrl && (
              <a href={quote.sourceUrl} target="_blank" rel="noreferrer">
                Источник
              </a>
            )}
          </div>
        </>
      )}
      {panel !== 'about' && (
        <div className="actions">
          <button className="btn" onClick={() => (color ? choose(null) : open('about'))}>
            К настройкам
          </button>
          {panel !== 'theme' && !color && (
            <button className="btn primary" onClick={() => open(null)}>
              Готово
            </button>
          )}
        </div>
      )}
    </Dialog>
  )
}
