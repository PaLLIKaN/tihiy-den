import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Download, FileCheck2, FolderOpen, HardDrive, Share, ShieldCheck, Smartphone } from 'lucide-react'
import { decodeBackup, encodeBackup, isEncrypted } from './backup.ts'
import { Dialog, Toggle } from './common.tsx'
import { iso, pad } from './dates.ts'
import type { Diary } from './models.ts'
import { option, restore, setOption } from './store.ts'
import './backup-view.css'

type Props = { data: Diary; notify: (message: string) => void; refresh: () => void }

function Summary({ data }: { data: Diary }) {
  return (
    <dl className="backup-counts">
      <div>
        <dt>Планы</dt>
        <dd>{data.entries.length}</dd>
      </div>
      <div>
        <dt>Заметки</dt>
        <dd>{data.thoughts.length}</dd>
      </div>
      <div>
        <dt>Коллекция</dt>
        <dd>{data.media.length}</dd>
      </div>
    </dl>
  )
}

function fileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? Math.ceil(bytes / 1024) + ' КБ'
    : (bytes / (1024 * 1024)).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' МБ'
}

// Prepare the file first so native sharing is initiated directly by the next tap.
function Prepared({ file, close }: { file: File; close: () => void }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const supported = typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })

  useEffect(() => {
    const href = URL.createObjectURL(file)
    setUrl(href)
    return () => URL.revokeObjectURL(href)
  }, [file])

  function exported(status: string) {
    setMessage(status)
    void setOption('lastBackup', Date.now()).catch(() =>
      setMessage(status + ' Дату экспорта сохранить не удалось.')
    )
  }

  async function share() {
    setBusy(true)
    try {
      await navigator.share({ files: [file] })
      exported('Файл передан. Проверьте копию в выбранном приложении.')
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setMessage('Не удалось поделиться файлом. Скачайте его на устройство.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="Копия готова" close={close}>
      <div className="backup-file">
        <FileCheck2 />
        <div>
          {file.name}
          <small>{fileSize(file.size)}</small>
        </div>
      </div>
      {file.type === 'application/json' && (
        <p className="hint">
          Любой, у кого есть этот JSON, может прочитать записи.
          {file.size > 20 * 1024 * 1024 &&
            ' На Android лимит в 20 МБ превышен. Копию можно открыть в веб-версии.'}
        </p>
      )}
      <p className="hint" role="status">
        {message ||
          (supported
            ? 'Скачайте файл или отправьте его на свой диск через «Поделиться».'
            : 'Скачайте копию. Поделиться файлом можно из папки загрузок.')}
      </p>
      <div className="actions backup-actions">
        {supported && (
          <button className="btn" disabled={busy} onClick={share}>
            <Share />
            Поделиться
          </button>
        )}
        {url && (
          <a
            className="btn primary"
            href={url}
            download={file.name}
            onClick={() => exported('Скачивание началось. Проверьте файл в загрузках.')}
          >
            <Download />
            Скачать
          </a>
        )}
      </div>
    </Dialog>
  )
}

function ExportCard({ data }: { data: Diary }) {
  const last = useLiveQuery(() => option('lastBackup', 0))
  const [secure, setSecure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [file, setFile] = useState<File | null>(null)

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const password = secure ? String(values.get('password') ?? '') : ''
    if (secure && !password.trim()) return setError('Введите пароль.')
    if (secure && password.length < 8) return setError('Выберите пароль из 8 или более символов.')
    if (secure && password !== values.get('repeat')) return setError('Пароли не совпадают.')
    setBusy(true)
    setError('')
    try {
      const blob = await encodeBackup(data, password)
      const now = new Date()
      const name = 'tihiy-den-' + iso(now) + '_' + pad(now.getHours()) + '-' + pad(now.getMinutes())
      setFile(new File([blob], name + (secure ? '.tdenc' : '.json'), { type: blob.type }))
      form.reset()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось создать копию.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card backup-card">
      <h2>
        <HardDrive />
        Сохранить копию
      </h2>
      <Summary data={data} />
      <p className="hint">
        {last
          ? 'Последний экспорт · ' +
            new Date(last).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })
          : 'В копию войдут все записи и обложки. Настройки останутся на этом устройстве.'}
      </p>
      <form className="form" onSubmit={prepare}>
        <Toggle
          label="Защитить паролем"
          checked={secure}
          disabled={busy}
          set={(enabled) => {
            setSecure(enabled)
            setError('')
          }}
        />
        {secure && (
          <>
            <label>
              Пароль
              <input
                type="password"
                placeholder="Не меньше 8 символов"
                autoComplete="new-password"
                name="password"
                disabled={busy}
                required
              />
            </label>
            <label>
              Повторите пароль
              <input type="password" autoComplete="new-password" name="repeat" disabled={busy} required />
            </label>
            <p className="hint">
              Файл TDENC откроется только в веб-версии. Восстановить забытый пароль нельзя.
            </p>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? 'Готовим файл…' : 'Подготовить копию'}
        </button>
      </form>
      {file && <Prepared file={file} close={() => setFile(null)} />}
    </section>
  )
}

function ImportCard({ notify, refresh }: Pick<Props, 'notify' | 'refresh'>) {
  const picker = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [incoming, setIncoming] = useState<Diary | null>(null)
  const [replace, setReplace] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function reset() {
    setFile(null)
    setIncoming(null)
    setReplace(false)
    setConfirm(false)
    setError('')
  }

  async function read(selected: File, password?: string) {
    setBusy(true)
    setError('')
    try {
      if (password !== undefined || !(await isEncrypted(selected)))
        setIncoming(await decodeBackup(selected, password))
      setFile(selected)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось открыть копию.')
    } finally {
      setBusy(false)
    }
  }

  async function apply() {
    if (!incoming || busy || (replace && !confirm)) return
    setBusy(true)
    let count: number
    try {
      count = await restore(incoming, replace)
    } catch {
      setError('Не удалось восстановить записи. Проверьте свободное место на устройстве.')
      return
    } finally {
      setBusy(false)
    }
    reset()
    refresh()
    notify(
      replace
        ? 'Восстановлено записей — ' + count
        : count
          ? 'Добавлено записей — ' + count
          : 'Все записи уже есть'
    )
  }

  const alert = error && (
    <p className="error" role="alert">
      {error}
    </p>
  )
  return (
    <section className="card backup-card">
      <h2>
        <FolderOpen />
        Восстановить данные
      </h2>
      <p className="hint">
        Выберите JSON из приложения на Android или веб-версии. Подойдёт и зашифрованная копия TDENC.
      </p>
      <div className="backup-tip">
        <Smartphone />
        <p>
          На iPhone сначала добавьте сайт на экран «Домой». Откройте его с иконки и выберите файл уже там.
        </p>
      </div>
      {/* iOS may hide files with custom extensions when accept is set. Check the header instead. */}
      <input
        type="file"
        hidden
        ref={picker}
        aria-label="Резервная копия"
        onChange={(event) => {
          const selected = event.target.files?.[0]
          event.target.value = ''
          if (selected) void read(selected)
        }}
      />
      {!file && alert}
      <button className="btn" disabled={busy} onClick={() => picker.current?.click()}>
        {busy ? 'Читаем файл…' : 'Выбрать файл'}
      </button>

      {file && (
        <Dialog
          title={!incoming ? 'Зашифрованная копия' : confirm ? 'Заменить все данные?' : 'Восстановление'}
          close={() => {
            if (!busy) reset()
          }}
        >
          <p className="hint backup-name">
            {file.name} · {fileSize(file.size)}
          </p>
          {!incoming ? (
            <form
              className="form"
              onSubmit={(event) => {
                event.preventDefault()
                void read(file, String(new FormData(event.currentTarget).get('password') ?? ''))
              }}
            >
              <label>
                Пароль от копии
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  disabled={busy}
                  required
                />
              </label>
              {alert}
              <button className="btn primary" disabled={busy}>
                {busy ? 'Открываем…' : 'Открыть копию'}
              </button>
            </form>
          ) : (
            <>
              <Summary data={incoming} />
              {confirm ? (
                <p>
                  Все текущие записи будут удалены. Останутся только записи из выбранной копии. Отменить
                  замену нельзя.
                </p>
              ) : (
                <div className="backup-modes">
                  <label>
                    <input
                      type="radio"
                      name="restore"
                      checked={!replace}
                      onChange={() => setReplace(false)}
                      disabled={busy}
                    />
                    Добавить недостающие
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="restore"
                      checked={replace}
                      onChange={() => setReplace(true)}
                      disabled={busy}
                    />
                    Заменить все данные
                  </label>
                  <p className="hint">
                    {replace
                      ? 'Перед заменой сохраните копию текущих записей.'
                      : 'Существующие записи и ваши правки сохранятся.'}
                  </p>
                </div>
              )}
              {alert}
              <div className="actions backup-actions">
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    if (confirm) {
                      setConfirm(false)
                      setError('')
                    } else reset()
                  }}
                >
                  {confirm ? 'Назад' : 'Отмена'}
                </button>
                <button
                  className={'btn ' + (confirm ? 'danger' : 'primary')}
                  disabled={busy}
                  onClick={() => {
                    if (replace && !confirm) setConfirm(true)
                    else void apply()
                  }}
                >
                  {busy ? 'Загрузка…' : confirm ? 'Заменить всё' : replace ? 'Продолжить' : 'Добавить'}
                </button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </section>
  )
}

function LocalStorage() {
  const [state, setState] = useState<'checking' | 'active' | 'available' | 'denied' | 'unsupported'>(
    'checking'
  )

  useEffect(() => {
    let current = true
    async function check() {
      try {
        const active = await navigator.storage?.persisted?.()
        if (current)
          setState(
            active ? 'active' : typeof navigator.storage?.persist === 'function' ? 'available' : 'unsupported'
          )
      } catch {
        if (current) setState('unsupported')
      }
    }
    void check()
    return () => {
      current = false
    }
  }, [])

  async function request() {
    setState('checking')
    try {
      setState((await navigator.storage.persist()) ? 'active' : 'denied')
    } catch {
      setState('denied')
    }
  }

  return (
    <section className="card backup-card backup-storage">
      <h2>
        <ShieldCheck />
        На этом устройстве
      </h2>
      <p className="hint">
        Записи хранятся локально. При удалении приложения или очистке данных сайта их можно потерять. Храните
        копию отдельно.
      </p>
      <div className="backup-status">
        <span role="status">
          {
            {
              checking: 'Проверяем хранилище…',
              active: 'Постоянное хранение включено',
              available: 'При нехватке места браузер может удалить данные.',
              denied: 'Браузер не разрешил постоянное хранение.',
              unsupported: 'Браузер не поддерживает запрос постоянного хранения.',
            }[state]
          }
        </span>
        {(state === 'available' || state === 'denied') && (
          <button className="textBtn" onClick={request}>
            {state === 'denied' ? 'Повторить запрос' : 'Запросить постоянное хранение'}
          </button>
        )}
      </div>
    </section>
  )
}

export function BackupView({ data, notify, refresh }: Props) {
  return (
    <div className="backup-grid">
      <ExportCard data={data} />
      <ImportCard notify={notify} refresh={refresh} />
      <LocalStorage />
    </div>
  )
}
