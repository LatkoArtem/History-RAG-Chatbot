import { Fragment, useEffect, useId, useRef, useState } from 'react'
import questions from '../../backend/demo/questions.json'
import Icon from './Icon'
import { around, cut, nice, plain, split, suggest, titles } from './quotes'

const CARD = 340 // px, ширина картки з уривком

/** Бульбашка завширшки як її текст. Коли запитання перенеслося на другий рядок, CSS лишає її на всю ширину, з порожнечею праворуч. */
function fit(bubble) {
  const text = document.createRange()
  text.selectNodeContents(bubble)
  const watch = new ResizeObserver(() => {
    bubble.style.width = ''
    bubble.style.width = `${Math.ceil(text.getBoundingClientRect().width + 2 * parseFloat(getComputedStyle(bubble).paddingLeft))}px`
  })
  watch.observe(bubble.parentElement)
  return () => watch.disconnect()
}

/** Запитання і все, що на нього відповіли. */
export default function Entry({ t, entry, waiting, active, onAsk, onRetry, onShow }) {
  const { question, answer, sources, error } = entry
  return (
    <article className="entry">
      <h2 ref={fit}>{nice(question)}</h2>
      {error ? (
        <div className="answer failed">
          <p>{t.errors[error]}</p>
          <button className="soft" onClick={() => onRetry(entry)}><Icon name="retry" />{t.retry}</button>
        </div>
      ) : !sources ? waiting
        : answer ? <Answer t={t} entry={entry} active={active} onAsk={onAsk} onShow={onShow} />
          : <NotFound t={t} entry={entry} onAsk={onAsk} onShow={onShow} />}
    </article>
  )
}

function Answer({ t, entry, active, onAsk, onShow }) {
  const { answer, sources, sure = true, context } = entry
  const [copied, setCopied] = useState(false)
  const names = titles(sources, t.passage)
  const lines = context ? answer.split('\n') : [answer] // без мовної моделі кожен рядок це одна цитата
  const short = !context && answer.match(/\[\d+\]/g)?.length > 1
  async function copy() {
    await navigator.clipboard.writeText(lines.map((line, i) => [context?.[i], plain(line, sources)].filter(Boolean).join(' ')).join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }
  return (
    <div className="answer">
      {!sure && <p className="nearest">{t.nearest}</p>}
      {lines.map((line, k) => (
        <p key={k}>
          {context?.[k] && <><span className="context">{nice(context[k])}</span> </>}
          {/* Мовна модель ставить мітку перед комою чи крапкою, тут знак повертається до свого слова */}
          {line.replace(/((?: ?\[\d+\])+) ?([.,;:!?…]+)/g, '$2$1').split(/ ?(\[\d+\])/).map((part, i) => {
            const n = Number(part.match(/^\[(\d+)\]$/)?.[1])
            return n ? <Fragment key={i}> <Cite t={t} n={n} source={sources[n - 1]} name={names[n - 1]} short={short} active={active === n} onOpen={() => onShow(entry, n)} /></Fragment> : nice(part)
          })}
        </p>
      ))}
      <div className="actions">
        {navigator.clipboard && <button className="round" aria-label={copied ? t.copied : t.copy} title={copied ? t.copied : t.copy} onClick={copy}><Icon name={copied ? 'check' : 'copy'} /></button>}
        <button className="soft" onClick={() => onShow(entry)}>{t.sources}<span className="count">{sources.length}</span></button>
      </div>
      {!sure && <Instead t={t} entry={entry} onAsk={onAsk} />}
    </div>
  )
}

/** Мітка джерела. Кілька міток в одній відповіді показують лише номер. Наведення або фокус із клавіатури показує уривок, натискання відкриває його в панелі, і мітка лишається темною. */
function Cite({ t, n, source, name, short, active, onOpen }) {
  const [place, setPlace] = useState(null)
  const timer = useRef(0)
  const id = useId()
  const { text, quotes } = source

  function open(cite, delay) {
    const box = cite.querySelector('.pill').getBoundingClientRect()
    const left = Math.max(16, Math.min(box.left, innerWidth - CARD - 16))
    const place = innerHeight - box.bottom > 280 ? { left, top: box.bottom } : { left, bottom: innerHeight - box.top }
    timer.current = setTimeout(() => setPlace(place), delay)
  }
  function close() {
    clearTimeout(timer.current)
    setPlace(null)
  }
  useEffect(() => {
    if (!place) return
    const onKey = (e) => { if (e.key === 'Escape') close() }
    addEventListener('keydown', onKey)
    addEventListener('scroll', close, true)
    return () => { removeEventListener('keydown', onKey); removeEventListener('scroll', close, true) }
  }, [place])
  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <span className={`cite ${active || place ? 'on' : ''}`} onBlur={close} onPointerLeave={close}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') open(e.currentTarget, 120) }}
      onFocus={(e) => { if (e.target.matches(':focus-visible')) open(e.currentTarget, 0) }}>
      <button className={short ? 'short' : undefined} aria-describedby={place ? id : undefined} onClick={() => { close(); onOpen() }}>
        <span className="hidden">{t.source} </span><span className="pill"><b>{n}</b> <span className={short ? 'hidden' : undefined}>{nice(name)}</span></span>
      </button>
      {place && (
        <span className="card" id={id} role="tooltip" style={{ width: CARD, ...place }}>
          <span>
            <b>{nice(name)}</b>
            <span className="excerpt">{split(around(text, quotes[0]), quotes).map(([part, used], i) => (used ? <mark key={i}>{nice(part)}</mark> : nice(part)))}</span>
          </span>
        </span>
      )}
    </span>
  )
}

function NotFound({ t, entry, onAsk, onShow }) {
  const { sources, unknown = [] } = entry
  const names = titles(sources, t.passage)
  return (
    <div className="answer">
      <p>{nice(unknown.length > 0 ? `${t.notFound} ${t.unknown(unknown)}` : t.unsure)}</p>
      {sources.length > 0 && <h3>{t.closest}</h3>}
      <ul className="rows">
        {sources.slice(0, 3).map(({ text }, i) => (
          <li key={i}>
            <button onClick={() => onShow(entry, i + 1)}>
              <span className="n">{i + 1}</span> <span className="what"><b>{nice(names[i])}</b> <Start text={text} /></span>
            </button>
          </li>
        ))}
      </ul>
      <Instead t={t} entry={entry} onAsk={onAsk} />
    </div>
  )
}

/** Початок уривка в один рядок. */
export const Start = ({ text }) => <span className="start" title={cut(text, 300)}>{nice(text)}</span>

/** Запитання до демо-тексту, на які в цих уривках точно є відповідь. Для свого файлу таких немає. */
function Instead({ t, entry, onAsk }) {
  const instead = suggest(questions[entry.lang].tune.answered.filter(({ question }) => question !== entry.question), entry.sources)
  return (
    <>
      <h3>{instead.length > 0 ? t.instead : t.rephrase}</h3>
      {instead.length > 0 && (
        <ul className="rows">
          {instead.map((question) => <li key={question}><button onClick={() => onAsk(question)}><span className="what">{nice(question)}</span><Icon name="go" /></button></li>)}
        </ul>
      )}
    </>
  )
}
