/** Текст уривка частинами [частина, чи це речення з відповіді]. */
export function split(text, quotes) {
  let parts = [[text, false]]
  for (const quote of new Set(quotes)) {
    const at = parts.findIndex(([part, used]) => !used && part.includes(quote))
    if (at < 0) continue
    const [part] = parts[at]
    const start = part.indexOf(quote)
    parts.splice(at, 1, [part.slice(0, start), false], [quote, true], [part.slice(start + quote.length), false])
  }
  return parts.filter(([part]) => part)
}

/** Перші слова тексту, не довше за length знаків. */
export function cut(text, length) {
  if (text.length <= length) return text
  return `${text.slice(0, text.lastIndexOf(' ', length) + 1 || length).replace(/[\s,;:.–-]+$/, '')}…`
}

/** Уривок для картки: починається незадовго до речення з відповіді, щоб воно було видно одразу. */
export function around(text, quote, before = 60) {
  const at = quote ? text.indexOf(quote) : 0
  if (at <= before) return text
  return `… ${text.slice(text.indexOf(' ', at - before) + 1)}`
}

/** Текст для показу: один вигляд апострофа, прийменник і число не відриваються від наступного слова, а «Article 5» не розпадається. Довжина та сама. */
export const nice = (text) => text
  .replace(/(?<=\p{L})'(?=\p{L})/gu, '’')
  .replace(/(?<![\p{L}\d’])([а-яіїєґ]{1,2}) /giu, '$1\u00a0')
  .replace(/(\d) (?=\p{L})/gu, '$1\u00a0')
  .replace(/(\p{Lu}\p{L}{2,}) (?=\d{1,3}(?!\d))/gu, '$1\u00a0')

/** Назви уривків однієї відповіді. Без розділу або з того самого розділу їх розрізняє номер уривка, якщо індекс його має. */
export const titles = (sources, passage) => sources.map(({ section, part }) => {
  if (!section) return passage(part)
  return part && sources.filter((other) => other.section === section).length > 1 ? `${section}, ${part}` : section
})

/** Відповідь для буфера обміну: замість номера [1] назва розділу. */
export const plain = (answer, sources) =>
  answer.replace(/ ?\[(\d+)\]/g, (_, n) => (sources[n - 1].section ? ` (${sources[n - 1].section})` : ''))

/** Запитання, на які точно є відповідь у знайдених уривках, по одному на уривок. Позначку advise має лише те, на що зменшені моделі демо відповіли правильно й упевнено. */
export function suggest(questions, sources, count = 3) {
  const found = sources.map(({ text }) => questions.find(({ fact, advise }) => advise && text.includes(fact))?.question)
  return [...new Set(found)].filter(Boolean).slice(0, count)
}
