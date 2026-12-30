import { Fragment, useEffect, useId, useRef, useState } from 'react'
import questions from '../../backend/demo/questions.json'
import Icon from './Icon'
import { around, cut, plain, split, suggest } from './quotes'

const CARD = 340 // px, ширина картки з уривком
// Усі запитання з частини "tune" поставлено демо в браузері. На ці воно відповіло не тим реченням або відмовою, тому сторінка їх не радить
const WEAK = new Set([
  'Хто може заблокувати рішення Ради Безпеки?', 'Як постачали їжу місту, коли перекрили дороги?', 'Коли виникли ФРН і НДР?',
  'Чи підписали мирний договір Північна і Південна Корея?', 'Через що США і СРСР ледь не почали ядерну війну?',
  'How did food get to the city when the roads were closed?', 'What almost led the USA and the USSR to a nuclear war?', 'When was Germany reunited?',
])

/** Запитання і все, що на нього відповіли. */
export default function Entry({ t, lang, entry, waiting, active, onAsk, onRetry, onShow }) {
  if ('passages' in entry) return <p className="switched"><span>{entry.book ? t.opened(entry.book) : t.closed}</span></p>
  const { question, answer, sources, error } = entry
  return (
    <article className="entry">
      <h2>{question}</h2>
      {error ? (
        <div className="answer failed">
          <p>{t.errors[error]}</p>
          <button className="soft" onClick={() => onRetry(entry)}><Icon name="retry" />{t.retry}</button>
        </div>
      ) : !sources ? waiting
        : answer ? <Answer t={t} entry={entry} active={active} onShow={onShow} />
          : <NotFound t={t} lang={lang} entry={entry} onAsk={onAsk} onShow={onShow} />}
    </article>
  )
}

function Answer({ t, entry, active, onShow }) {
  const { answer, sources } = entry
  const [copied, setCopied] = useState(false)
  async function copy() {
    await navigator.clipboard.writeText(plain(answer, sources))
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }
  return (
    <div className="answer">
      <p>
        {answer.split(/ ?(\[\d+\])/).map((part, i) => {
          const n = Number(part.match(/^\[(\d+)\]$/)?.[1])
          return n ? <Fragment key={i}> <Cite t={t} n={n} source={sources[n - 1]} active={active === n} onOpen={() => onShow(entry, n)} /></Fragment> : part
        })}
      </p>
      <div className="actions">
        {navigator.clipboard && <button className="round" aria-label={copied ? t.copied : t.copy} title={copied ? t.copied : t.copy} onClick={copy}><Icon name={copied ? 'check' : 'copy'} /></button>}
        <button className="soft" onClick={() => onShow(entry)}>{t.sources}<span className="count">{sources.length}</span></button>
      </div>
    </div>
  )
}

/** Мітка джерела. Наведення або фокус із клавіатури показує уривок, натискання відкриває його в панелі, і мітка лишається темною. */
function Cite({ t, n, source, active, onOpen }) {
  const [place, setPlace] = useState(null)
  const timer = useRef(0)
  const id = useId()
  const { section, text, quotes } = source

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
      <button aria-describedby={place ? id : undefined} onClick={() => { close(); onOpen() }}>
        <span className="hidden">{t.source} </span><span className="pill"><b>{n}</b> <span>{cut(section || text, 28)}</span></span>
      </button>
      {place && (
        <span className="card" id={id} role="tooltip" style={{ width: CARD, ...place }}>
          <span>
            {section && <b>{section}</b>}
            <span className="excerpt">{split(around(text, quotes[0]), quotes).map(([part, used], i) => (used ? <mark key={i}>{part}</mark> : part))}</span>
          </span>
        </span>
      )}
    </span>
  )
}

function NotFound({ t, lang, entry, onAsk, onShow }) {
  const { sources, unknown = [] } = entry
  const instead = suggest(questions[lang].tune.answered.filter((q) => !WEAK.has(q.question)), sources)
  return (
    <div className="answer">
      <p>{t.notFound} {unknown.length > 0 ? t.unknown(unknown) : t.elsewhere}</p>
      <h3>{t.closest}</h3>
      <ul className="rows">
        {sources.slice(0, 3).map(({ section, text }, i) => (
          <li key={i}>
            <button onClick={() => onShow(entry, i + 1)}>
              <span className="n">{i + 1}</span> <span className="what">{section && <b>{section}</b>} <span className="start">{cut(text, 140)}</span></span>
            </button>
          </li>
        ))}
      </ul>
      <h3>{instead.length > 0 ? t.instead : t.rephrase}</h3>
      {instead.length > 0 && (
        <ul className="rows">
          {instead.map((question) => <li key={question}><button onClick={() => onAsk(question)}><span className="what">{question}</span><Icon name="go" /></button></li>)}
        </ul>
      )}
    </div>
  )
}
