// Зібрана сторінка (npm run build) у Chrome. Замість сервера відповіді в його форматі, див. backend/models.py
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const MOON = 'On 20 July 1969 Armstrong was the first to step onto the Moon.'
const race = { section: 'The space race', part: 1, text: `The USA answered with Apollo. ${MOON} Collins waited in orbit.`, quotes: [MOON] }
const korea = { section: 'The Korean War', part: 2, text: 'On 27 July 1953 an armistice was signed. There is still no peace treaty. The UN troops were led by Douglas MacArthur.', quotes: [] }
const REPLIES = {
  'Who was the first to step on the Moon?': { answer: `“${MOON}” [1]`, sources: [race, korea] },
  'When did the Vietnam War begin?': { answer: null, sources: [korea, { ...race, quotes: [] }], unknown: ['Vietnam'] },
  'When was the armistice signed?': {
    answer: '“There is still no peace treaty.” [1]\n“Collins waited in orbit.” [2]', sure: false, context: ['On 27 July 1953 an armistice was signed.', ''],
    sources: [{ ...korea, quotes: ['There is still no peace treaty.'] }, { ...race, quotes: ['Collins waited in orbit.'] }],
  },
  'Who commanded the UN troops in Korea?': { answer: '“The UN troops were led by Douglas MacArthur.” [1]', sources: [{ ...korea, quotes: ['The UN troops were led by Douglas MacArthur.'] }] },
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
const seen = async (locator) => (await locator.innerText()).replaceAll('\u00a0', ' ') // сторінка ставить нерозривні пробіли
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
  assert.equal(await seen(page.getByRole('tooltip').locator('mark')), MOON)
  await label.click()
  const panel = page.getByRole('dialog', { name: 'Sources' })
  assert.equal(await seen(panel.locator('mark')), MOON)
  assert.equal(await panel.locator('details[open]').count(), 1)
  assert.ok(await field.isEnabled()) // розмова поруч лишається доступною
  await ask('Who commanded the UN troops in Korea?') // відкрита панель переходить до нової відповіді
  await panel.getByText('The UN troops were led by Douglas MacArthur.', { exact: true }).waitFor()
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
  await label.click()
  await sheet.waitFor()
  await page.goBack() // «назад» закриває панель, а не сторінку
  await sheet.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.entry').count(), 1)
})

test('without an answer the page says what is missing and what to ask instead', async (t) => {
  const { page, ask } = await open(t, WIDE)
  await ask('When did the Vietnam War begin?')
  await page.getByText('This text does not have the answer. It never mentions “Vietnam”.').waitFor()
  await page.getByRole('button', { name: '1 The Korean War' }).click()
  assert.equal(await seen(page.getByRole('dialog').locator('details[open] p')), korea.text)
  await page.getByRole('button', { name: 'Who commanded the UN troops in Korea?' }).click()
  await page.getByText('“The UN troops were led by Douglas MacArthur.”').waitFor()
})

test('two close sentences come with a warning, their context and other questions', async (t) => {
  const { page, ask } = await open(t, WIDE)
  await ask('When was the armistice signed?')
  await page.getByText('This may not be the answer. The closest sentences:').waitFor()
  assert.equal(await seen(page.locator('.context')), 'On 27 July 1953 an armistice was signed.')
  await page.getByRole('button', { name: 'Source 2 The space race' }).waitFor()
  await page.getByRole('button', { name: 'Who commanded the UN troops in Korea?' }).waitFor()
})

test('the sign after a label of the language model returns to its word', async (t) => {
  const { page, ask } = await open(t, WIDE, {
    'GET /status': () => [200, { ...DEMO, model: 'test-model' }],
    'POST /chat': () => [200, { answer: 'Armstrong stepped onto the Moon [1], and Korea has no peace treaty [2].', sources: [race, korea] }],
  })
  await page.getByText('A language model answers from passages').waitFor()
  await ask('What happened?')
  await page.getByRole('button', { name: 'Source 2 The Korean War' }).waitFor()
  assert.equal((await seen(page.locator('.answer > p'))).replace(/\s+/g, ' ').trim(), 'Armstrong stepped onto the Moon, Source 1 The space race and Korea has no peace treaty. Source 2 The Korean War')
  assert.deepEqual(await page.locator('.pill > :not(.hidden)').allInnerTexts(), ['1', '2']) // посеред тексту видно лише номер, назва для читалок
})

test('the button to the end of the conversation covers no text and leaves at the end', async (t) => {
  for (const size of [{ width: 360, height: 480 }, { width: 1440, height: 480 }]) {
    const { page, ask } = await open(t, size)
    await ask('When did the Vietnam War begin?')
    const button = page.getByRole('button', { name: 'To the end of the conversation' })
    await button.waitFor()
    const covered = await button.evaluate((element) => { // рядки під кнопкою, крім уривків, які й так обрізано трьома крапками
      const box = element.getBoundingClientRect()
      const found = []
      const walk = document.createTreeWalker(document.querySelector('.column'), NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) {
        if (walk.currentNode.parentElement.matches('.start')) continue
        const text = document.createRange()
        text.selectNodeContents(walk.currentNode)
        for (const line of text.getClientRects()) {
          if (line.right > box.left && line.left < box.right && line.bottom > box.top && line.top < box.bottom) found.push(walk.currentNode.data)
        }
      }
      return found
    })
    assert.deepEqual(covered, [], `${size.width}`)
    const edge = await page.locator('.what:not(:has(.start))').evaluateAll((texts) => Math.max(...texts.map((text) => text.getBoundingClientRect().right)))
    assert.ok((await button.boundingBox()).x >= edge, `${size.width}: порада сягає ${edge}`)
    await button.click()
    await button.waitFor({ state: 'detached' })
  }
  // Браузер може віддати кілька записів за раз: спершу «не видно», потім «видно»
  const { page, ask } = await open(t, WIDE)
  await page.evaluate(() => {
    window.IntersectionObserver = class {
      constructor(report) { this.report = report }
      observe() { this.report([{ isIntersecting: false }, { isIntersecting: true }]) }
      disconnect() {}
    }
  })
  await ask('Who was the first to step on the Moon?')
  await page.getByText(`“${MOON}”`).waitFor()
  assert.equal(await page.getByRole('button', { name: 'To the end of the conversation' }).count(), 0)
})

test('the bubble of a question is as wide as its text, also after a turn of the phone', async (t) => {
  const { page, ask } = await open(t, PHONE)
  await ask('When did the Vietnam War begin?')
  await page.getByText('It never mentions “Vietnam”.').waitFor()
  const bubble = page.getByRole('heading', { level: 2, name: 'When did the Vietnam War begin?' })
  const empty = () => bubble.evaluate((element) => { // порожнє місце праворуч від найдовшого рядка
    const text = document.createRange()
    text.selectNodeContents(element)
    return element.getBoundingClientRect().right - text.getBoundingClientRect().right
  })
  for (const width of [300, 390, 844, 300]) {
    await page.setViewportSize({ width, height: 700 })
    await page.waitForTimeout(100)
    assert.ok(Math.abs(await empty() - 18) < 2, `${width}: ${await empty()}`)
  }
})

test('a long question is not cut, it waits to be made shorter', async (t) => {
  const { page, field } = await open(t, WIDE)
  const long = 'When did the blockade end? '.repeat(30)
  await field.fill(long)
  await page.getByText('809 characters, and the limit is 500.').waitFor()
  await field.press('Enter')
  assert.equal(await field.inputValue(), long)
  assert.ok(await page.getByRole('button', { name: 'Ask', exact: true }).isDisabled())
})

test('the conversation survives a reload and a change of the language', async (t) => {
  const { page, ask } = await open(t, WIDE)
  await ask('When did the Vietnam War begin?')
  const advice = page.getByRole('button', { name: 'Who commanded the UN troops in Korea?' })
  await advice.waitFor()
  await page.reload()
  await advice.waitFor()
  await page.getByRole('button', { name: 'Українська' }).click()
  await page.getByText('Далі відповіді з українського демо-тексту').waitFor()
  await advice.waitFor() // поради лишаються мовою тієї відповіді
  await page.getByRole('button', { name: 'English' }).click()
  assert.equal(await page.locator('.switched').count(), 0)
  await page.getByRole('button', { name: 'New chat' }).click()
  await page.reload()
  await page.getByRole('heading', { name: 'Ask about the world after 1945' }).waitFor()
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
  await page.getByRole('alert').getByText('“broken.md” could not be read: it is empty, damaged or not saved as UTF‑8. The answers still come from “castles.md”.').waitFor()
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

test('while a file is being read, the page already speaks about it', async (t) => {
  let finish
  const read = new Promise((resolve) => { finish = resolve })
  const own = { book: 'castles.md', model: null, passages: 1, sections: [] }
  const { page, ask } = await open(t, WIDE, { 'PUT /text': async () => { await read; return [200, own] } })
  const example = page.getByRole('button', { name: 'Who was the first to step on the Moon?' }).and(page.locator(':enabled'))
  await example.click()
  await page.getByText(`“${MOON}”`).waitFor()
  await page.getByRole('button', { name: 'New chat' }).click()
  await example.waitFor()
  await page.locator('input[type=file]').setInputFiles({ name: 'castles.md', mimeType: 'text/plain', buffer: Buffer.from('A castle.') })
  await page.getByRole('heading', { name: 'Ask about “castles.md”' }).waitFor()
  assert.equal(await example.count(), 0) // приклади стосуються демо-тексту
  assert.equal(await page.locator('header .text span').innerText(), 'castles.md')
  await page.locator('header .text').click() // розділи демо-тексту вже не стосуються цієї назви
  assert.deepEqual(await page.locator('#about').locator('h2, li').allInnerTexts(), ['castles.md'])
  await page.keyboard.press('Escape')
  finish()
  await page.getByText('1 passage', { exact: true }).waitFor()
  await ask('Who was the first to step on the Moon?')
  await page.getByText(`“${MOON}”`).waitFor()
  assert.equal(await page.locator('.switched').count(), 0)
  await page.getByRole('button', { name: 'Back to the demo text' }).first().click()
  await page.getByText('From here on the answers come from the English demo text').waitFor()
})
