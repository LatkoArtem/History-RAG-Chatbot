import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { around, cut, plain, split, suggest } from '../src/quotes.js'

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
