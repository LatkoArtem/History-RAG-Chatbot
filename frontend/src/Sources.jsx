import { useEffect, useRef } from 'react'

/** Текст уривка, у якому підсвічено речення з відповіді. */
function Marked({ text, quotes }) {
  const parts = [text]
  for (const quote of new Set(quotes)) {
    const at = parts.findIndex((part) => typeof part === 'string' && part.includes(quote))
    if (at < 0) continue
    const start = parts[at].indexOf(quote)
    parts.splice(at, 1, parts[at].slice(0, start), <mark key={quote}>{quote}</mark>, parts[at].slice(start + quote.length))
  }
  return parts
}

export default function Sources({ t, entry, chosen, onChoose }) {
  const list = useRef(null)
  useEffect(() => {
    if (!chosen) return void list.current.scrollTo(0, 0)
    const source = list.current.querySelector(`[data-n="${chosen}"]`)
    source.focus({ preventScroll: true })
    source.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [entry, chosen])

  return (
    <section className="sources" ref={list} aria-label={t.sources} tabIndex={0}>
      <p className="asked">{entry.question}</p>
      <h2>{entry.answer ? t.sourcesOf : t.closest}</h2>
      {entry.sources.map(({ section, text, quotes }, i) => (
        <article key={i} data-n={i + 1} tabIndex={-1} aria-label={t.source(i + 1, section)}
          className={`${quotes.length ? 'cited' : ''} ${chosen === i + 1 ? 'chosen' : ''}`} onClick={() => onChoose(i + 1)}>
          <h3><span className="number">{i + 1}</span> {section}{quotes.length > 0 && <em>{t.cited}</em>}</h3>
          <p><Marked text={text} quotes={quotes} /></p>
        </article>
      ))}
    </section>
  )
}
