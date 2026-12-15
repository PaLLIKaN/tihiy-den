import { test, expect, type Page } from '@playwright/test'

async function open(page: Page) {
  await page.route('https://**', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Календарь' })).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    await document.fonts.ready
  })
  await expect(page.locator('.agenda')).toBeVisible()
}
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function nav(page: Page, name: string) {
  const menu = btn(page, 'Меню')
  if (page.viewportSize()!.width <= 1010) await menu.click()
  await btn(page, name).first().click()
}
async function checkWidth(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width
  )
}
test('responsive calendar, offline shell and installed app icons', async ({ page, context }, info) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await open(page)
  for (const [width, height] of [
    [1376, 900],
    [390, 844],
    [320, 760],
    [768, 1024],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height })
    await checkWidth(page)
    await page.screenshot({ path: info.outputPath(width + '.png'), fullPage: true, animations: 'disabled' })
  }
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.agenda')).toBeVisible()
  await btn(page, 'Следующий месяц').click()
  await btn(page, 'Сегодня').click()
  expect(errors).toEqual([])
})

test('plans, events, filtering, preview, offline edit and deletion', async ({ page, context }) => {
  await open(page)
  await context.setOffline(true)
  await btn(page, 'Добавить').click()
  await page.getByLabel('Название').fill('Важная задача')
  await page.getByLabel('Дата начала').fill('2027-01-30')
  await page.getByLabel('Время начала').fill('16:30')
  await page.getByLabel('Срок выполнения').fill('2027-02-02')
  await page.getByLabel('Приоритет').selectOption('HIGH')
  await btn(page, 'Сохранить').click()
  await btn(page, 'Следующий месяц').click()
  const day = page.locator('[data-day="2027-02-01"]')
  await day.click()
  await expect(page.locator('.entryBody')).toContainText('Важная задача')
  await day.hover()
  await page.mouse.down()
  await expect(page.getByRole('dialog', { name: 'Задачи дня' })).toContainText('16:30')
  await page.mouse.up()
  await btn(page, 'Закрыть').click()
  await btn(page, 'Добавить').click()
  await btn(page, 'Событие').click()
  await page.getByLabel('Название').fill('Событие месяца')
  await btn(page, 'Сохранить').click()
  await expect(day.locator('b.taskDot')).toHaveCount(1)
  await expect(day.locator('b.eventDot')).toHaveCount(1)
  await btn(page, 'Выполнить задачу').click()
  await btn(page, 'Фильтры задач').click()
  await btn(page, 'В работе').click()
  await btn(page, 'Готово').click()
  await expect(page.locator('.entryBody')).toHaveCount(1)
  await expect(page.locator('.entryBody')).toContainText('Событие месяца')
  await page.getByText('Сбросить фильтры').click()
  await page.locator('.entryBody').first().click({ button: 'right' })
  await btn(page, 'Удалить').click()
  await expect(page.locator('.entryBody')).toHaveCount(1)
  await page.reload()
  await expect(page.locator('.month')).toBeVisible()
})

test('mobile notes, theme, quotes, gallery, file export and merge', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await nav(page, 'Цвет приложения')
  await page.getByLabel('Выбрать цвет').fill('#823647')
  await btn(page, 'Применить цвет').click()
  await btn(page, 'О приложении и настройки').click()
  await btn(page, 'Цитаты').click()
  await page.getByText('Цитаты личностей', { exact: true }).click()
  await btn(page, 'Готово').click()
  await expect(page.locator('.verse small')).toBeVisible()
  await nav(page, 'Заметки')
  await btn(page, 'Новая заметка').click()
  await page.getByLabel('Заголовок').fill('Новая идея')
  await page.getByLabel('Текст заметки').fill('Для проверки копии')
  await btn(page, 'Сохранить').click()
  await expect(page.locator('.note h3')).toHaveText('Новая идея')
  await page.reload()
  await nav(page, 'Заметки')
  await expect(page.locator('.note h3')).toHaveText('Новая идея')
  expect(
    await page.locator('.shell').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--seed'))
  ).toBe('#823647')
  await nav(page, 'Развлечения')
  await btn(page, 'Сериалы').click()
  await btn(page, 'Добавить').click()
  await page.getByLabel('Название').fill('Большой экран')
  await page.getByLabel('Изображение обложки').setInputFiles('public/icon-180.png')
  await expect(page.locator('.cover-current')).toBeVisible()
  await btn(page, 'Сохранить').click()
  await expect(page.locator('.film img')).toBeVisible()
  await nav(page, 'Резервная копия')
  await checkWidth(page)
  await btn(page, 'Подготовить копию').click()
  const file = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Скачать' }).click()
  const dest = info.outputPath('backup.json')
  await (await file).saveAs(dest)
  await btn(page, 'Закрыть').click()
  await page.locator('input[type=file]').setInputFiles(dest)
  await btn(page, 'Добавить').click()
  await expect(page.getByText('Все записи уже есть')).toBeVisible()
  await nav(page, 'Заметки')
  await expect(page.locator('.note')).toHaveCount(1)
})

test('import Android JSON, encrypted restore and guarded replacement', async ({ page }, info) => {
  await open(page)
  await nav(page, 'Резервная копия')
  const fixture = {
    format: 'ru.tihiyden.diary.backup',
    version: 4,
    exportedAt: '2026-10-10T18:09:00.123456789Z',
    thoughts: [
      { id: 'one', title: 'Из телефона', text: 'Заметка с Android', createdAt: 1000, updatedAt: 1000 },
    ],
    entries: [],
    media: [],
  }
  const picker = page.locator('input[type=file]')
  await picker.setInputFiles({
    name: 'android.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  })
  await btn(page, 'Добавить').click()
  await expect(page.getByText('Добавлено записей — 1')).toBeVisible()
  await page.getByRole('switch', { name: 'Защитить паролем' }).click()
  await page.getByLabel('Пароль', { exact: true }).fill('проверка-пароля')
  await page.getByLabel('Повторите пароль').fill('проверка-пароля')
  await btn(page, 'Подготовить копию').click()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Скачать' }).click()
  const path = info.outputPath('restore.tdenc')
  await (await download).saveAs(path)
  await btn(page, 'Закрыть').click()
  await nav(page, 'Заметки')
  await page.getByText('Из телефона').click()
  await page.getByLabel('Заголовок').fill('Новая версия')
  await btn(page, 'Сохранить').click()
  await expect(page.locator('.note h3')).toHaveText('Новая версия')
  await nav(page, 'Резервная копия')
  await picker.setInputFiles(path)
  await page.getByLabel('Пароль от копии').fill('проверка-пароля')
  await btn(page, 'Открыть копию').click()
  await page.getByText('Заменить все данные', { exact: true }).click()
  await btn(page, 'Продолжить').click()
  await expect(page.getByRole('dialog', { name: 'Заменить все данные?' })).toBeVisible()
  await btn(page, 'Заменить всё').click()
  await expect(page.getByText('Восстановлено записей — 1')).toBeVisible()
  await nav(page, 'Заметки')
  await expect(page.locator('.note h3')).toHaveText('Из телефона')
})
