import type { Diary, Entry, Media, Thought } from './models.ts'

// Keep plain JSON compatible with Android's BackupCodec. Android accepts up to
// 20 MiB. Larger diaries can still be transferred between web installations.
const FORMAT = 'ru.tihiyden.diary.backup'
const VERSION = 4
const MAX_BYTES = 128 * 1024 * 1024
const MAX_RECORDS = 100_000
const INVALID = 'В копии есть некорректные записи. Данные не изменены.'
const TOO_LARGE = 'Размер копии превышает 128 МБ.'
const BAD_COVER = 'Проверьте обложки в копии. Нужны изображения JPEG до 800 пикселей и 96 КБ.'

function check(condition: unknown, message = INVALID): asserts condition {
  if (!condition) throw new Error(message)
}

type Fields = Record<string, unknown>

function isObject(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): string {
  check(typeof value === 'string')
  return value
}

function millis(value: unknown): number {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15)
  return value
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

function validTime(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
}

// Project onto the known fields. In particular, never put arbitrary keys from
// an imported file into IndexedDB or device-specific app state into a backup.
function records<T>(items: unknown[], parse: (item: Fields, id: string) => T): T[] {
  const ids = new Set<string>()
  return items.map((item) => {
    check(isObject(item))
    const id = text(item.id)
    check(id.trim() && id.length <= 128 && !ids.has(id))
    ids.add(id)
    return parse(item, id)
  })
}

function readData(data: Fields, version: number): Diary {
  const { entries, thoughts, media } = data
  check(Array.isArray(entries) && Array.isArray(thoughts) && Array.isArray(media))
  check(entries.length + thoughts.length + media.length <= MAX_RECORDS, 'В копии больше 100 000 записей.')
  return {
    entries: records<Entry>(entries, (item, id) => {
      const { kind, done } = item
      const title = text(item.title)
      const date = text(item.date)
      const time = text(item.time)
      const priority = version >= 3 ? item.priority : 'NORMAL'
      const dueDate = version >= 3 ? text(item.dueDate) : ''
      const dueTime = version >= 4 ? text(item.dueTime) : ''
      check(title.trim() && typeof done === 'boolean')
      check(kind === 'TASK' || kind === 'EVENT')
      check(priority === 'LOW' || priority === 'NORMAL' || priority === 'HIGH')
      check(kind === 'TASK' || (priority === 'NORMAL' && !dueDate))
      check(validDate(date) && (!time || validTime(time)))
      check(!dueDate || (validDate(dueDate) && dueDate >= date))
      check(!dueTime || (dueDate && validTime(dueTime)))
      return { id, title, details: text(item.details), date, time, kind, done, priority, dueDate, dueTime }
    }),
    thoughts: records<Thought>(thoughts, (item, id) => {
      const title = version >= 4 ? text(item.title) : ''
      const body = text(item.text)
      check(title.trim() || body.trim())
      return { id, title, text: body, createdAt: millis(item.createdAt), updatedAt: millis(item.updatedAt) }
    }),
    media: records<Media>(media, (item, id) => {
      const { kind, status } = item
      const title = text(item.title)
      check(title.trim())
      check(kind === 'BOOK' || kind === 'MOVIE' || kind === 'SERIES')
      check(status === 'PLANNED' || status === 'IN_PROGRESS' || status === 'DONE')
      return {
        id,
        title,
        kind,
        status,
        creator: text(item.creator),
        thoughts: text(item.thoughts),
        updatedAt: millis(item.updatedAt),
        cover: version >= 2 ? text(item.cover) : '',
      }
    }),
  }
}

// Bound JPEG dimensions before the browser reserves memory for decompression.
function checkJpeg(bytes: string) {
  check(bytes.startsWith('\xff\xd8') && bytes.endsWith('\xff\xd9'), BAD_COVER)
  function uint16(at: number) {
    return bytes.charCodeAt(at) * 256 + bytes.charCodeAt(at + 1)
  }
  let hasFrame = false
  let pos = 2
  while (pos < bytes.length - 2) {
    check(bytes.charCodeAt(pos) === 0xff, BAD_COVER)
    while (bytes.charCodeAt(pos) === 0xff) pos++
    const marker = bytes.charCodeAt(pos++)
    const length = uint16(pos)
    check(length >= 2 && pos + length < bytes.length - 2, BAD_COVER)
    if (marker === 0xda) {
      check(hasFrame, BAD_COVER)
      return
    }
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = uint16(pos + 3)
      const width = uint16(pos + 5)
      check(!hasFrame && length >= 11 && height > 0 && height <= 800 && width > 0 && width <= 800, BAD_COVER)
      hasFrame = true
    }
    pos += length
  }
  throw new Error(BAD_COVER)
}

async function validateCovers(media: Media[]) {
  // Decode one at a time so importing a large library works on a phone.
  for (const { cover } of media) {
    if (!cover) continue
    check(cover.length <= 131072 && /^[a-zA-Z0-9+/]+={0,2}$/.test(cover), BAD_COVER)
    try {
      checkJpeg(atob(cover))
      if (typeof Image !== 'undefined') {
        const image = new Image()
        image.src = 'data:image/jpeg;base64,' + cover
        await image.decode()
        check(image.naturalWidth <= 800 && image.naturalHeight <= 800, BAD_COVER)
      }
    } catch {
      throw new Error(BAD_COVER)
    }
  }
}

// .tdenc version 1 is binary so encryption does not add another base64 layer
// to covers. The header identifies the protocol and its fixed KDF parameters.
// Layout: magic | salt (16) | IV (12) | AES-GCM ciphertext | tag (16).
const utf8 = new TextEncoder()
const MAGIC = utf8.encode('TIHIYDEN-ENC-1\n')
const SALT_SIZE = 16
const IV_SIZE = 12
const HEADER_SIZE = MAGIC.length + SALT_SIZE + IV_SIZE
const TAG_SIZE = 16

export async function isEncrypted(file: Blob): Promise<boolean> {
  const prefix = new Uint8Array(await file.slice(0, MAGIC.length).arrayBuffer())
  return MAGIC.every((byte, i) => byte === prefix[i])
}

async function keyFor(password: string, salt: Uint8Array<ArrayBuffer>) {
  check(globalThis.crypto?.subtle, 'Для работы с зашифрованной копией откройте приложение по HTTPS.')
  const material = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export async function encodeBackup(data: Diary, password = ''): Promise<Blob> {
  const { entries, thoughts, media } = readData({ ...data }, VERSION)
  await validateCovers(media)
  const json = JSON.stringify({
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    entries,
    thoughts,
    media,
  })
  const plain = new Blob([json], { type: 'application/json' })
  check(plain.size <= MAX_BYTES, TOO_LARGE)
  if (!password) return plain
  const salt = crypto.getRandomValues(new Uint8Array(SALT_SIZE))
  const iv = crypto.getRandomValues(new Uint8Array(IV_SIZE))
  const key = await keyFor(password, salt)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: MAGIC },
    key,
    await plain.arrayBuffer()
  )
  return new Blob([MAGIC, salt, iv, ciphertext], { type: 'application/octet-stream' })
}

async function plaintext(file: Blob, password: string) {
  const encrypted = await isEncrypted(file)
  check(file.size <= MAX_BYTES + (encrypted ? HEADER_SIZE + TAG_SIZE : 0), TOO_LARGE)
  if (!encrypted) return file.arrayBuffer()
  check(password, 'Введите пароль от резервной копии.')
  check(file.size > HEADER_SIZE + TAG_SIZE, 'Зашифрованная копия повреждена.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const salt = bytes.subarray(MAGIC.length, MAGIC.length + SALT_SIZE)
  const iv = bytes.subarray(MAGIC.length + SALT_SIZE, HEADER_SIZE)
  const key = await keyFor(password, salt)
  try {
    return await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: MAGIC },
      key,
      bytes.subarray(HEADER_SIZE)
    )
  } catch {
    throw new Error('Неверный пароль или файл повреждён.')
  }
}

export async function decodeBackup(file: Blob, password = ''): Promise<Diary> {
  const bytes = await plaintext(file, password)
  let root: unknown
  try {
    root = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new Error('Не удалось прочитать файл. Выберите резервную копию «Тихого дня».')
  }
  check(isObject(root) && root.format === FORMAT, 'Это не резервная копия «Тихого дня».')
  const { version, exportedAt } = root
  check(
    typeof version === 'number' && Number.isInteger(version) && version >= 1 && version <= VERSION,
    'Версия копии не поддерживается. Обновите приложение.'
  )
  // Android's Instant.toString() can include nanoseconds. Browsers only
  // guarantee parsing milliseconds, so validate the UTC suffix directly.
  check(
    typeof exportedAt === 'string' &&
      exportedAt >= '1970-01-01' &&
      validDate(exportedAt.slice(0, 10)) &&
      /^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/.test(exportedAt.slice(10))
  )
  const data = readData(root, version)
  await validateCovers(data.media)
  return data
}
