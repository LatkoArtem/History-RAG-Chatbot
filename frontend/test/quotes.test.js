import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { around, cut, nice, plain, split, suggest, titles } from '../src/quotes.js'

const demo = (name) => readFileSync(new URL(`../../backend/demo/${name}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')

test('the sentences of the answer are marked in the passage, each once', () => {
  const text = 'One. Two. Three. Two.'
  assert.deepEqual(split(text, ['Three.', 'Two.', 'Two.']), [['One. ', false], ['Two.', true], [' ', false], ['Three.', true], [' Two.', false]])
  assert.deepEqual(split(text, []), [[text, false]])
  assert.deepEqual(split(text, ['Four.']), [[text, false]])
})

test('long text is cut after a whole word', () => {
  assert.equal(cut('The space race', 28), 'The space race')
  assert.equal(cut('The civil rights movement in the USA', 28), 'The civil rights movement in…')
  assert.equal(cut('On 1 December, 1991', 14), 'On 1 December…')
  assert.equal(cut('a'.repeat(40), 28), `${'a'.repeat(28)}…`)
})

test('the card starts shortly before the quoted sentence', () => {
  const text = `${'Word '.repeat(60)}Quoted sentence.`
  assert.match(around(text, 'Quoted sentence.'), /^… (Word ){11,13}Quoted sentence\.$/)
  assert.equal(around('Short. Quoted.', 'Quoted.'), 'Short. Quoted.')
  assert.equal(around(text), text)
})

test('short words and numbers stay with the next word, and the apostrophe is one everywhere', () => {
  assert.equal(nice("Війна у В'єтнамі й 15 грудня 2000 року"), 'Війна у\u00a0В’єтнамі й\u00a015\u00a0грудня 2000\u00a0року')
  assert.equal(nice("On 20 July the 'Eagle' landed"), "On 20\u00a0July the 'Eagle' landed")
  assert.equal(nice('about 50 thousand'), 'about 50\u00a0thousand')
  assert.equal(nice('Article 5 was used in May 1949 once'), 'Article\u00a05\u00a0was used in May 1949\u00a0once')
})

test('passages of one section and passages without a section can be told apart', () => {
  const passage = (n) => `Passage ${n}`
  assert.deepEqual(titles([{ section: 'NATO', part: 2 }, { section: 'Korea', part: 1 }, { section: 'NATO', part: 1 }], passage), ['NATO, 2', 'Korea', 'NATO, 1'])
  assert.deepEqual(titles([{ section: '', part: 3 }], passage), ['Passage 3'])
  assert.deepEqual(titles([{ section: 'NATO' }, { section: 'NATO' }], passage), ['NATO', 'NATO']) // індекс, збудований раніше
})

test('a copied answer names the section and not the number', () => {
  assert.equal(plain('“Yes.” [1] “No.” [2]', [{ section: 'NATO' }, { section: '' }]), '“Yes.” (NATO) “No.”')
})

test('every advised question is answered by one of the passages found', () => {
  const questions = JSON.parse(demo('questions.json'))
  for (const lang of ['uk', 'en']) {
    const passages = demo(`${lang}.md`).split('\n\n').map((text) => ({ text }))
    const advised = suggest(questions[lang].tune.answered, passages, 99)
    assert.ok(advised.length >= 12, `${lang}: ${advised.length}`)
    assert.equal(suggest(questions[lang].tune.answered, passages).length, 3)
  }
  assert.deepEqual(suggest(questions.en.tune.answered, [{ text: 'Another text.' }]), [])
})
