import type { MediaKind } from './models.ts'

export type Candidate = {
  title: string
  description: string
  image: string
  source: 'Википедия' | 'Open Library'
  sourceUrl: string
  ratio: number
}

// Canvas honours the browser's image orientation. A fresh JPEG strips metadata
// and matches the Android import limits without cropping portrait or wide art.
export function compressCover(image: HTMLImageElement): string {
  const { naturalWidth: width, naturalHeight: height } = image
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!width || !height || !context) throw new Error('Изображение недоступно.')
  const edge = Math.max(width, height)
  try {
    for (let size = Math.min(edge, 800); size >= 1; size = Math.floor(size * 0.75)) {
      canvas.width = Math.max(1, Math.round((width * size) / edge))
      canvas.height = Math.max(1, Math.round((height * size) / edge))
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.88, 0.74, 0.6, 0.46]) {
        const url = canvas.toDataURL('image/jpeg', quality)
        const data = url.split(',')[1]
        if (url.startsWith('data:image/jpeg;base64,') && data && data.length <= 131072) return data
      }
    }
    throw new Error('Не удалось уменьшить изображение.')
  } finally {
    canvas.width = canvas.height = 0
  }
}

export async function uploadCover(file: File) {
  if (file.size > 64 * 1024 * 1024) throw new Error('Выберите изображение до 64 МБ.')
  if (file.type === 'image/svg+xml')
    throw new Error('Выберите фотографию или картинку в формате JPEG или PNG.')
  const image = new Image()
  image.src = URL.createObjectURL(file)
  try {
    await image.decode()
    return compressCover(image)
  } catch {
    throw new Error('Не удалось прочитать картинку. Попробуйте JPEG или PNG.')
  } finally {
    URL.revokeObjectURL(image.src)
  }
}

type Page = {
  index: number
  title: string
  terms?: { description?: string[] }
  thumbnail?: { source: string; width: number; height: number }
  imageinfo?: { thumburl?: string; url: string; width: number; height: number; mime: string }[]
}

type Book = {
  key: string
  title: string
  cover_i: number
  author_name?: string[]
  first_publish_year?: number
}

const series = /сериал|\b(?:tv|television|web|anime|streaming|mini) ?(?:\w+ )?series\b/i
const movie = /фильм|\b(?:film|movie)\b/i
const book = /роман|книг|повесть|сборник|рассказ|манга|комикс|\b(?:book|novel|novella|short story|manga)\b/i
const releaseYear = /\b(?:18[89]\d|19\d\d|20\d\d)\b/

function classify(description: string): MediaKind | undefined {
  if (series.test(description)) return 'SERIES'
  if (movie.test(description)) return 'MOVIE'
  if (book.test(description)) return 'BOOK'
}

function wikiImage(value?: string) {
  if (!value || !/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(value)) return
  return value.split('?')[0]
}

async function request(base: string, params: Record<string, string>, signal: AbortSignal) {
  const response = await fetch(base + '?' + new URLSearchParams(params), {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Каталог недоступен.')
  return response.json()
}

async function openLibrary(title: string, signal: AbortSignal): Promise<Candidate[]> {
  const result = await request(
    'https://openlibrary.org/search.json',
    {
      title,
      fields: 'key,title,author_name,first_publish_year,cover_i',
      limit: '12',
    },
    signal
  )
  const books: Book[] = result.docs
  return books
    .filter(
      (item) =>
        Number.isInteger(item.cover_i) &&
        item.cover_i > 0 &&
        /^\/works\/OL\d+W$/.test(item.key) &&
        typeof item.title === 'string'
    )
    .map((item) => ({
      image: 'https://covers.openlibrary.org/b/id/' + item.cover_i + '-L.jpg?default=false',
      title: item.title,
      description: [item.author_name?.[0], item.first_publish_year].filter(Boolean).join(' · '),
      source: 'Open Library',
      sourceUrl: 'https://openlibrary.org' + item.key,
      ratio: 0,
    }))
}

async function wikipedia(kind: MediaKind, title: string, year: string, signal: AbortSignal) {
  const lang = /[а-яё]/i.test(title) ? 'ru' : 'en'
  const host = 'https://' + lang + '.wikipedia.org'
  async function pages(parameters: Record<string, string>): Promise<Page[]> {
    const data = await request(
      host + '/w/api.php',
      {
        action: 'query',
        format: 'json',
        formatversion: '2',
        origin: '*',
        ...parameters,
      },
      signal
    )
    if (data.error) throw new Error('Википедия недоступна.')
    return data.query?.pages ?? []
  }
  const hits = await pages({
    generator: 'search',
    gsrsearch: ('intitle:"' + title.replace(/"/g, ' ') + '" ' + year).trim(),
    gsrlimit: '12',
    prop: 'pageimages|pageterms',
    wbptterms: 'description',
    piprop: 'thumbnail',
    pithumbsize: '640',
    pilicense: 'any',
  })
  const options: Candidate[] = []
  for (const page of hits.sort((a, b) => a.index - b.index)) {
    const qualifier = page.title.match(/\(([^()]*)\)$/)?.[1] ?? ''
    const detail = page.terms?.description?.[0] ?? ''
    if ((classify(qualifier) ?? classify(detail)) !== kind) continue
    if (kind === 'SERIES' && /сезон|эпизод|\b(?:season|episode)\b/i.test(qualifier + ' ' + detail)) continue
    const date = (qualifier + ' ' + detail).match(releaseYear)?.[0]
    if (year && year !== date) continue
    const thumb = page.thumbnail
    const image = wikiImage(thumb?.source)
    if (image && thumb)
      options.push({
        title: page.title,
        description: detail,
        image,
        ratio: thumb.width / thumb.height,
        source: 'Википедия',
        sourceUrl: host + '/wiki/' + encodeURIComponent(page.title),
      })
  }
  if (!options.length || kind === 'BOOK') return options

  // Find stills on the best-matching article. Poster choices remain usable
  // when the article has no wide stills or this additional request fails.
  const match = options[0]
  const images = await pages({
    titles: match.title,
    generator: 'images',
    gimlimit: '40',
    prop: 'imageinfo',
    iiprop: 'url|size|mime',
    iiurlwidth: '640',
  }).catch(() => [])
  const name = match.title.replace(/\s*\([^()]+\)$/, '').toLowerCase()
  const matchYear = (match.title + ' ' + match.description).match(releaseYear)?.[0]
  for (const file of images) {
    const info = file.imageinfo?.[0]
    const image = wikiImage(info?.thumburl || info?.url)
    if (!info || !image || !['image/jpeg', 'image/png', 'image/webp'].includes(info.mime)) continue
    const ratio = info.width / info.height
    if (info.width < 300 || ratio < 1.45) continue
    const filename = file.title
      .replace(/^[^:]*:/, '')
      .replaceAll('_', ' ')
      .toLowerCase()
    const date = filename.replace(name, '').match(releaseYear)?.[0]
    if (!filename.includes(name) || (date && matchYear && date !== matchYear)) continue
    if (/премьер|логотип|акт[её]ры|cast|logo|crew|director|premiere|trailer/.test(filename)) continue
    if (
      !image.includes('/wikipedia/' + lang + '/') &&
      !/кадр|скрин|still|scene|screenshot|backdrop/.test(filename)
    )
      continue
    options.push({ ...match, image, ratio, sourceUrl: host + '/wiki/' + encodeURIComponent(file.title) })
  }
  return options.sort(
    (a, b) =>
      Number(b.ratio >= 1.45) - Number(a.ratio >= 1.45) ||
      (a.ratio >= 1.45 ? Math.abs(a.ratio - 16 / 9) - Math.abs(b.ratio - 16 / 9) : 0)
  )
}

export async function searchCovers(kind: MediaKind, title: string, year: string, signal: AbortSignal) {
  const catalogs = [wikipedia(kind, title, year, signal)]
  if (kind === 'BOOK') catalogs.push(openLibrary(title, signal))
  const results = await Promise.allSettled(catalogs)
  const items = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  if (!items.length && results.some((result) => result.status === 'rejected')) {
    throw new Error('Не удалось открыть каталог. Проверьте подключение или выберите картинку из галереи.')
  }
  return items.filter((item, index) => items.findIndex((it) => it.image === item.image) === index).slice(0, 6)
}

export function yandexImages(kind: MediaKind, title: string, year: string) {
  const terms =
    kind === 'BOOK' ? 'обложка книги' : kind === 'MOVIE' ? 'кадр из фильма 16:9' : 'кадр из сериала 16:9'
  return (
    'https://yandex.ru/images/search?' +
    new URLSearchParams({ text: [title, year, terms].filter(Boolean).join(' ') })
  )
}
