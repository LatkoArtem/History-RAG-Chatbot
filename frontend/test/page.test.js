// Зібрана сторінка (npm run build) у Chrome. Замість сервера відповіді в його форматі, див. backend/models.py
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const MOON = 'On 20 July 1969 Armstrong was the first to step onto the Moon.'
const race = { section: 'The space race', text: `The USA answered with Apollo. ${MOON} Collins waited in orbit.`, quotes: [MOON] }
const korea = { section: 'The Korean War', text: 'On 27 July 1953 an armistice was signed. There is still no peace treaty.', quotes: [] }
const REPLIES = {
  'Who was the first to step on the Moon?': { answer: `“${MOON}” [1]`, sources: [race, korea] },
  'When did the Vietnam War begin?': { answer: null, sources: [korea, { ...race, quotes: [] }], unknown: ['Vietnam'] },
  'Did North and South Korea sign a peace treaty?': { answer: '“There is still no peace treaty.” [1]', sources: [{ ...korea, quotes: ['There is still no peace treaty.'] }] },
}
const DEMO = { book: null, model: null, passages: 24, sections: ['The space race', 'The Korean War'] }

let server, browser
before(async () => {
  server = await preview({ preview: { port: 4166, strictPort: false }, logLevel: 'error' })
  browser = await chromium.launch({ channel: 'chrome' })
})
after(async () => { await browser?.close(); await server?.close() })

async function open(t, size, reply = {}) {
  const context = await browser.newContext({ viewport: size, locale: 'en-GB', reducedMotion: 'reduce' })
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  await page.route('http://127.0.0.1:8000/**', async (route) => {
    const request = route.request()
    const name = `${request.method()} ${new URL(request.url()).pathname}`
    const [status, body] = (await reply[name]?.(request)) ?? [200, name === 'POST /chat' ? REPLIES[request.postDataJSON().question] : DEMO]
    await route.fulfill({ status, json: body, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' } })
  })
  await page.goto(server.resolvedUrls.local[0])
  const field = page.getByLabel('Ask the text', { exact: true })
  return { page, field, ask: async (question) => { await field.fill(question); await field.press('Enter') } }
}
const WIDE = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
const focusIn = (page, selector) => page.evaluate((selector) => !!document.activeElement.closest(selector), selector)

test('a source label opens the quoted sentence next to the conversation', async (t) => {
  const { page, field, ask } = await open(t, WIDE)
  await page.getByRole('button', { name: 'Who was the first to step on the Moon?' }).click()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Copy the answer' }).click()
  await page.getByRole('button', { name: 'Copied' }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `“${MOON}” (The space race)`)
  const label = page.getByRole('button', { name: 'Source 1 The space race' })
  await label.hover()
  assert.equal(await page.getByRole('tooltip').locator('mark').innerText(), MOON)
  await label.click()
  const panel = page.getByRole('dialog', { name: 'Sources' })
  assert.equal(await panel.locator('mark').innerText(), MOON)
  assert.equal(await panel.locator('details[open]').count(), 1)
  assert.ok(await field.isEnabled()) // розмова поруч лишається доступною
  await ask('Did North and South Korea sign a peace treaty?') // відкрита панель переходить до нової відповіді
  await panel.getByText('There is still no peace treaty.', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Close the sources' }).click()
  assert.equal(await panel.count(), 0)
})

test('on a phone the sources are a sheet that keeps the focus and gives it back', async (t) => {
  const { page, ask } = await open(t, PHONE)
  await ask('Who was the first to step on the Moon?')
  const label = page.getByRole('button', { name: 'Source 1 The space race' })
  await label.click()
  const sheet = page.getByRole('dialog', { name: 'Sources' })
  await sheet.locator('mark').waitFor()
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab')
    assert.ok(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest('dialog')))
  }
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' }).catch(() => sheet.waitFor({ state: 'hidden' }))
  assert.ok(await focusIn(page, '.cite'))
  await label.click()
  await page.mouse.click(200, 30) // повз панель
  await sheet.waitFor({ state: 'hidden' })
})

test('without an answer the page says what is missing and what to ask instead', async (t) => {
  const { page, ask } = await open(t, WIDE)
  await ask('When did the Vietnam War begin?')
  await page.getByText('This text does not have the answer. It never mentions “Vietnam”.').waitFor()
  await page.getByRole('button', { name: '1 The Korean War' }).click()
  assert.equal(await page.getByRole('dialog').locator('details[open] p').innerText(), korea.text)
  await page.getByRole('button', { name: 'Did North and South Korea sign a peace treaty?' }).click()
  await page.getByText('“There is still no peace treaty.”').waitFor()
})

test('questions wait in a queue, and a failed one can be repeated', async (t) => {
  let broken = true
  const { page, field, ask } = await open(t, WIDE, {
    'POST /chat': async (request) => {
      const { question } = request.postDataJSON()
      if (question.includes('Moon')) await pause(600)
      return question.includes('Vietnam') && broken ? [502, { detail: 'groq_failed' }] : undefined
    },
  })
  await ask('Who was the first to step on the Moon?')
  await ask('When did the Vietnam War begin?')
  assert.equal(await field.inputValue(), '')
  await page.getByText('Searching the text').waitFor()
  await page.getByText('The language model did not answer.').waitFor()
  await page.getByText(`“${MOON}”`).waitFor()
  broken = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByText('It never mentions “Vietnam”.').waitFor()
  assert.equal(await page.getByRole('heading', { level: 2, name: 'When did the Vietnam War begin?' }).count(), 1)
})

test('the page waits for a server that is still starting', async (t) => {
  let started = false
  const { page } = await open(t, WIDE, { 'GET /status': () => (started ? undefined : [503, {}]) })
  const example = page.getByRole('button', { name: 'Who was the first to step on the Moon?' })
  await page.getByRole('alert').getByText('No connection to the server.').waitFor()
  assert.ok(await example.isDisabled())
  const privacy = page.locator('footer').getByText('Nothing leaves this computer') // правда лише без ключа Groq, а це знає сервер
  assert.equal(await privacy.count(), 0)
  started = true
  await page.getByRole('alert').waitFor({ state: 'detached' })
  assert.ok(await example.isEnabled())
  await privacy.waitFor()
})

test('a file of your own replaces the text, a broken one changes nothing', async (t) => {
  let bad = false
  const own = { book: 'castles.md', model: null, passages: 1, sections: [] }
  const { page } = await open(t, PHONE, { 'PUT /text': () => (bad ? [422, { detail: 'bad_file' }] : [200, own]) })
  const choose = (name) => page.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('A castle.') })
  await page.getByRole('heading', { name: 'Ask about the world after 1945' }).waitFor()
  await page.getByRole('button', { name: 'Open your own text' }).and(page.locator(':enabled')).waitFor()
  await choose('castles.md')
  await page.getByRole('heading', { name: 'Ask about “castles.md”' }).waitFor()
  await page.getByText('1 passage', { exact: true }).waitFor()
  bad = true
  await choose('broken.md')
  await page.getByRole('alert').getByText('The file could not be read.').waitFor()
  await page.getByRole('heading', { name: 'Ask about “castles.md”' }).waitFor()
  await page.getByRole('button', { name: 'Back to the demo text' }).click()
  await page.getByRole('heading', { name: 'Ask about the world after 1945' }).waitFor()
  assert.equal(await page.getByRole('alert').count(), 0)
  bad = false // той самий файл, перетягнутий на сторінку
  const dataTransfer = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File(['A castle.'], 'castles.md'))
    return data
  })
  await page.dispatchEvent('main', 'dragover', { dataTransfer })
  await page.getByText('Drop to open this text').waitFor()
  await page.dispatchEvent('main', 'drop', { dataTransfer })
  await page.getByRole('heading', { name: 'Ask about “castles.md”' }).waitFor()
  assert.equal(await page.getByText('Drop to open this text').count(), 0)
})
