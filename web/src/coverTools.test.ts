import { test } from 'node:test'
import assert from 'node:assert/strict'
import { searchCovers, yandexImages } from './coverTools.ts'

const signal = new AbortController().signal
const host = 'https://upload.wikimedia.org/wikipedia/ru/'
const poster = { source: host + 'poster.jpg', width: 361, height: 600 }

test('Wikipedia filters release year and non-films, gives precedence to 16:9 stills', async (t) => {
  const pages = [
    { title: 'Солярис (роман)', index: 1, thumbnail: poster },
    { title: 'Солярис (фильм, 2002)', index: 2, thumbnail: { ...poster, source: host + '2002.jpg' } },
    { title: 'Солярис (фильм, 1972)', index: 3, thumbnail: poster },
    {
      title: 'Солярис (фильм, 1972)',
      index: 4,
      thumbnail: { ...poster, source: 'https://other.invalid/file.jpg' },
    },
  ]
  const images = [
    'Солярис кадр',
    'Солярис 1972',
    'Солярис логотип',
    'Солярис 2002',
    'Кадр из другого фильма',
  ].map((name, i) => ({
    title: 'Файл:' + name + '.jpg',
    imageinfo: [{ width: i === 0 ? 720 : 640, height: 360, mime: 'image/jpeg', thumburl: host + i + '.jpg' }],
  }))
  t.mock.method(globalThis, 'fetch', (input: string, init: RequestInit) => {
    const url = new URL(input)
    assert.equal(url.host, 'ru.wikipedia.org')
    assert.equal(url.searchParams.get('origin'), '*')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.referrerPolicy, 'no-referrer')
    if (url.searchParams.get('generator') === 'images') {
      assert.equal(url.searchParams.get('titles'), pages[2].title)
      return Response.json({ query: { pages: images } })
    }
    assert.equal(url.searchParams.get('gsrsearch'), 'intitle:"Солярис" 1972')
    return Response.json({ query: { pages } })
  })
  const options = await searchCovers('MOVIE', 'Солярис', '1972', signal)
  assert.deepEqual(
    options.map((x) => x.image),
    [host + '1.jpg', host + '0.jpg', poster.source]
  )
})

test('TV series retain posters if still lookup fails and skip individual seasons', async (t) => {
  t.mock.method(globalThis, 'fetch', (input: string) => {
    const url = new URL(input)
    assert.equal(url.host, 'en.wikipedia.org')
    if (url.searchParams.get('generator') === 'images') return new Response(null, { status: 503 })
    return Response.json({
      query: {
        pages: [
          {
            title: 'Sherlock (TV series)',
            terms: { description: ['2010 British TV series'] },
            thumbnail: poster,
          },
          {
            title: 'Sherlock (season 1)',
            terms: { description: ['2010 British TV series'] },
            thumbnail: poster,
          },
          { title: 'Sherlock (film)', terms: { description: ['2010 film'] }, thumbnail: poster },
        ],
      },
    })
  })
  const options = await searchCovers('SERIES', 'Sherlock', '2010', signal)
  assert.deepEqual(
    options.map((x) => x.title),
    ['Sherlock (TV series)']
  )
})

test('Open Library works independently, deduplicates results and validates attribution links', async (t) => {
  const row = {
    title: 'Solaris',
    author_name: ['Stanisław Lem'],
    first_publish_year: 1961,
    cover_i: 123,
    key: '/works/OL345W',
  }
  t.mock.method(globalThis, 'fetch', (input: string) => {
    const url = new URL(input)
    if (url.host !== 'openlibrary.org') throw new Error('Offline')
    assert.equal(url.searchParams.get('title'), 'Solaris')
    return Response.json({ docs: [row, row, { ...row, key: 'http://example.org', cover_i: 456 }] })
  })
  const options = await searchCovers('BOOK', 'Solaris', '', signal)
  assert.equal(options.length, 1)
  assert.equal(options[0].description, 'Stanisław Lem · 1961')
  assert.equal(options[0].sourceUrl, 'https://openlibrary.org/works/OL345W')
  assert.equal(options[0].image, 'https://covers.openlibrary.org/b/id/123-L.jpg?default=false')
})

test('Yandex Images query keeps literal ampersands and includes year and media type', () => {
  const url = new URL(yandexImages('SERIES', 'А & Б', '2020'))
  assert.equal(url.host, 'yandex.ru')
  assert.equal(url.searchParams.get('text'), 'А & Б 2020 кадр из сериала 16:9')
})
