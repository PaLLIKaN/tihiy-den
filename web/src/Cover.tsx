import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ImagePlus, Search, Trash2 } from 'lucide-react'
import type { Media, MediaKind } from './models.ts'
import { compressCover, searchCovers, uploadCover, yandexImages, type Candidate } from './coverTools.ts'
import './cover.css'

function Option({ item, choose }: { item: Candidate; choose: (image: HTMLImageElement) => void }) {
  const image = useRef<HTMLImageElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  return (
    <div className="cover-option">
      {state === 'error' ? (
        <a href={item.image} target="_blank" rel="noreferrer" className="cover-error-link">
          Открыть картинку <ArrowUpRight size={14} />
        </a>
      ) : (
        <button
          type="button"
          disabled={state !== 'ready'}
          onClick={() => image.current && choose(image.current)}
          aria-label={'Выбрать обложку «' + item.title + '»'}
        >
          <img
            ref={image}
            alt={item.title}
            crossOrigin="anonymous"
            referrerPolicy="no-referrer"
            src={item.image}
            onLoad={() => setState('ready')}
            onError={() => setState('error')}
          />
        </button>
      )}
      <strong>{item.title}</strong>
      {item.description && <span>{item.description}</span>}
      <a href={item.sourceUrl} target="_blank" rel="noreferrer">
        {item.source} <ArrowUpRight size={13} />
      </a>
    </div>
  )
}

type SearchProps = { kind: MediaKind; title: string; onUse: (cover: string) => void }

function CoverSearch({ kind, title, onUse }: SearchProps) {
  const [year, setYear] = useState('')
  const [items, setItems] = useState<Candidate[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const active = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    []
  )
  const validYear = !year || /^(18[89]\d|19\d\d|20\d\d)$/.test(year)
  const enabled = !!title && validYear

  async function search() {
    if (!enabled || busy) return
    const request = new AbortController()
    active.current = request
    const timeout = setTimeout(() => request.abort(), 15000)
    setBusy(true)
    setItems([])
    setMessage('')
    try {
      const options = await searchCovers(kind, title, year, request.signal)
      if (active.current !== request) return
      setItems(options)
      if (!options.length) setMessage('Обложек не нашлось. Попробуйте другое название.')
    } catch (error) {
      if (active.current === request) setMessage(error instanceof Error ? error.message : 'Поиск недоступен.')
    } finally {
      clearTimeout(timeout)
      if (active.current === request) setBusy(false)
    }
  }

  function choose(image: HTMLImageElement) {
    try {
      onUse(compressCover(image))
    } catch {
      setMessage('Не удалось сохранить обложку. Попробуйте другую картинку.')
    }
  }

  return (
    <div className="cover-search">
      <p>
        {!title
          ? 'Сначала заполните название.'
          : 'По кнопке «Найти» отправим ' +
            (kind === 'BOOK' ? 'в Википедию и Open Library' : 'в Википедию') +
            ' запрос «' +
            title +
            (year ? ' ' + year : '') +
            '».'}
      </p>
      <div className="cover-actions">
        {kind !== 'BOOK' && (
          <input
            type="text"
            inputMode="numeric"
            enterKeyHint="search"
            maxLength={4}
            placeholder="Год"
            aria-label="Год выпуска для поиска"
            aria-invalid={!validYear}
            value={year}
            disabled={busy}
            onChange={(event) => {
              setYear(event.target.value.replace(/\D/g, ''))
              setMessage('')
              setItems([])
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void search()
              }
            }}
          />
        )}
        <button type="button" className="btn primary" disabled={!enabled || busy} onClick={search}>
          <Search size={16} />
          {busy ? 'Ищем…' : 'Найти'}
        </button>
      </div>
      {!validYear && <p>Укажите год с 1880 по 2099 или оставьте поле пустым.</p>}
      {message && <p role="status">{message}</p>}
      {!!items.length && (
        <>
          <p>Нажмите на картинку, чтобы выбрать её.</p>
          <div className="cover-results">
            {items.map((item) => (
              <Option item={item} key={item.image} choose={choose} />
            ))}
          </div>
        </>
      )}
      {enabled && (
        <>
          <a target="_blank" rel="noreferrer" href={yandexImages(kind, title, year)}>
            Искать в Яндекс Картинках <ArrowUpRight size={15} />
          </a>
          <p>Картинку из браузера можно сохранить в «Фото» и выбрать из галереи.</p>
        </>
      )}
    </div>
  )
}

type CoverProps = { item: Media; onChange: (cover: string) => void; onBusyChange?: (busy: boolean) => void }

export function Cover({ item, onChange, onBusyChange }: CoverProps) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const selection = useRef<File | null>(null)
  useEffect(
    () => () => {
      selection.current = null
    },
    [item.id]
  )

  async function upload(file: File) {
    selection.current = file
    setOpen(false)
    setBusy(true)
    onBusyChange?.(true)
    setError('')
    try {
      const data = await uploadCover(file)
      if (selection.current === file) onChange(data)
    } catch (cause) {
      if (selection.current === file)
        setError(cause instanceof Error ? cause.message : 'Не удалось прочитать файл.')
    } finally {
      selection.current = null
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  function apply(cover: string) {
    setError('')
    setOpen(false)
    onChange(cover)
  }

  return (
    <div className="cover-picker">
      <div className="cover-heading">
        <span>Обложка</span>
        {item.cover && (
          <button type="button" disabled={busy} onClick={() => apply('')}>
            <Trash2 size={15} />
            Убрать
          </button>
        )}
      </div>
      {item.cover && (
        <img className="cover-current" alt="Выбранная обложка" src={'data:image/jpeg;base64,' + item.cover} />
      )}
      <input
        type="file"
        accept="image/*"
        hidden
        ref={input}
        aria-label="Изображение обложки"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void upload(file)
        }}
      />
      <div className="cover-actions">
        <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
          <ImagePlus size={17} />
          {busy ? 'Загрузка…' : item.cover ? 'Заменить' : 'Из галереи'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          aria-expanded={open}
          onClick={() => {
            setOpen(!open)
            setError('')
          }}
        >
          <Search size={17} />
          {open ? 'Скрыть поиск' : 'Подобрать'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {open && (
        <CoverSearch
          key={item.kind + item.title}
          kind={item.kind}
          title={item.title.trim().slice(0, 160)}
          onUse={apply}
        />
      )}
    </div>
  )
}
