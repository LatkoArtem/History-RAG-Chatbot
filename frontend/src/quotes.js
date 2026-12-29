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

/** Відповідь для буфера обміну: замість номера [1] назва розділу. */
export const plain = (answer, sources) =>
  answer.replace(/ ?\[(\d+)\]/g, (_, n) => (sources[n - 1].section ? ` (${sources[n - 1].section})` : ''))

/** Запитання, на які точно є відповідь у знайдених уривках, по одному на уривок. */
export function suggest(questions, sources, count = 3) {
  const found = sources.map(({ text }) => questions.find(({ fact }) => text.includes(fact))?.question)
  return [...new Set(found)].filter(Boolean).slice(0, count)
}
