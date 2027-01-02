import { Fragment, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import * as api from './api'
import Composer from './Composer'
import Entry from './Entry'
import Icon from './Icon'
import { cut, nice } from './quotes'
import Sources from './Sources'
import { TEXTS } from './texts'

const savedLang = () => localStorage.getItem('lang') || (navigator.language.startsWith('uk') ? 'uk' : 'en')
const media = (query) => matchMedia(query).matches
/** Розмова живе, доки відкрита вкладка: перезавантаження її не стирає. Запитання без відповіді не зберігаються. */
const savedLog = () => JSON.parse(sessionStorage.getItem('talk') ?? '[]')
const KEPT = 50
let last = Math.max(0, ...savedLog().map((entry) => entry.id))
/** З якого тексту відповідь: назва файлу або мова демо-тексту. */
const origin = ({ book, lang }) => book || lang

export default function App() {
  const [lang, setLang] = useState(savedLang)
  const [status, setStatus] = useState(null) // { book, model, passages, sections } після відповіді сервера
  const [offline, setOffline] = useState(false)
  // { id, question, lang, book }, а з відповіддю ще { answer, sources, unknown, sure, context } або { error }
  const [log, setLog] = useState(savedLog)
  const [shown, setShown] = useState(null) // панель джерел: { entry, source, open, focus }
  const [question, setQuestion] = useState('')
  const [reading, setReading] = useState('') // назва файлу, який саме читається
  const [fileError, setFileError] = useState(null) // { code, name }
  const [dragging, setDragging] = useState(false)
  const [progress, setProgress] = useState({}) // { load, failed }: моделі, { read }: файл
  const [below, setBelow] = useState(false) // нижче є ще розмова
  const end = useRef(null)
  const input = useRef(null)
  const picker = useRef(null)

  const t = TEXTS[lang]
  const book = status?.book
  const started = log.length > 0
  const current = { book: reading || book, lang }
  const title = current.book || t.demoText
  const code = ({ message }) => (t.errors[message] || t.fileErrors[message] ? message : 'other')

  useEffect(() => { api.watchProgress((next) => setProgress((all) => ({ ...all, ...next }))) }, [])
  useEffect(() => {
    localStorage.setItem('lang', lang)
    document.documentElement.lang = lang
  }, [lang])
  // Демо-текст свій для кожної мови. Якщо сервер мовчить (перший запуск завантажує моделі), питаємо, доки відповість
  useEffect(() => {
    if (book) return
    let timer
    let stopped = false
    const load = () => api.status(lang).then((s) => {
      if (stopped) return
      setStatus(s)
      setOffline(false)
    }, () => {
      if (stopped) return
      setOffline(true)
      timer = setTimeout(load, 3000)
    })
    load()
    return () => { stopped = true; clearTimeout(timer) }
  }, [lang, book])
  useEffect(() => { sessionStorage.setItem('talk', JSON.stringify(log.filter((entry) => entry.sources).slice(-KEPT))) }, [log])
  // Довга відповідь стає початком до верхнього краю, коротка просто з'являється над полем
  useEffect(() => { end.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }) }, [log, reading, book, lang])
  useEffect(() => {
    if (!started) return
    // За один раз може прийти кілька записів, чинний останній
    const watch = new IntersectionObserver((entries) => setBelow(!entries.at(-1).isIntersecting), { root: end.current.parentElement, rootMargin: '24px' })
    watch.observe(end.current.nextElementSibling)
    return () => watch.disconnect()
  }, [started])

  /** Запитання можна ставити одне за одним і до того, як завантажились моделі: вони чекають у черзі. */
  async function ask(text) {
    const entry = { id: ++last, question: text, ...current }
    const add = () => { setQuestion(''); setLog((all) => [...all, entry]) }
    const before = shown
    if (!started && document.startViewTransition && !media('(prefers-reduced-motion: reduce)')) {
      await document.startViewTransition(() => flushSync(add)).updateCallbackDone // поле плавно з'їжджає вниз
    } else add()
    if (media('(hover: hover)')) input.current.focus() // на телефоні не відкриваємо клавіатуру самі
    const reply = await api.ask(text, lang).catch((error) => ({ error: code(error) }))
    setLog((all) => all.map((other) => (other.id === entry.id ? { ...other, ...reply } : other)))
    // Відкрита панель переходить до нової відповіді, якщо людина за цей час не відкрила в ній щось інше
    if (reply.sources) setShown((now) => (now?.open && now === before ? { entry: { ...entry, ...reply }, source: 1 + reply.sources.findIndex((s) => s.quotes.length), open: true } : now))
  }

  function retry(entry) {
    setLog((all) => all.filter((other) => other !== entry))
    ask(entry.question)
  }

  async function open(file) {
    if (!file || reading || offline) return
    setFileError(null)
    setReading(file.name)
    setProgress((all) => ({ ...all, read: 0 }))
    try {
      setStatus(await api.openFile(file))
    } catch (error) {
      setFileError({ code: code(error), name: file.name })
      // На запитання, поставлене під час читання, відповість попередній текст
      setLog((all) => all.map((entry) => (entry.book === file.name && !entry.sources ? { ...entry, book } : entry)))
    }
    setReading('')
  }
  async function close() {
    setFileError(null)
    await api.closeFile(lang).then(setStatus, (error) => setFileError({ code: code(error) }))
  }

  function restart() {
    setLog([])
    setShown(null)
    input.current.focus()
  }

  const loading = api.IN_BROWSER && !(progress.load >= 1)
  const percent = Math.round(progress.load * 100)
  // Запуск завантаженого не має відсотка, тому смужка тоді біжить, а не стоїть повною
  const bar = <progress value={percent <= 98 ? progress.load : undefined} aria-label={t.loading(percent)} />
  const next = log.find((entry) => !entry.sources && !entry.error)
  const waiting = (entry) => (
    <div className="answer waiting" role="status">
      <p className="pulse">{entry !== next ? t.queued : loading ? t.loading(percent) : reading && entry.book === reading ? t.queuedFile : t.searching}</p>
      {entry === next && loading && <>{bar}<p className="quiet">{t.loadingAnswer}</p></>}
    </div>
  )
  const problem = offline ? t.errors.offline : fileError && [
    t.fileErrors[fileError.code]?.(cut(fileError.name, 60)) ?? t.errors[fileError.code], book && t.still(cut(book, 60)),
  ].filter(Boolean).map(nice).join(' ')
  const turn = ({ book, lang }) => <div className="switched"><span>{nice(book ? t.opened(cut(book, 32)) : t.closed(lang))}</span></div>

  return (
    <div className="app"
      onDragOver={(e) => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) setDragging(true) }}
      onDragLeave={(e) => { if (!e.relatedTarget) setDragging(false) }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); open(e.dataTransfer.files[0]) }}>
      <div className="page">
        <header>
          <button className="name" title={t.newChat} onClick={restart}>
            <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" /><path d="M8 9h13M8 23h8" /><path className="lit" d="M8.5 16h15" /></svg>
            <strong>History RAG</strong>
          </button>
          <button className="text" popoverTarget="about" title={title}>
            <strong>History RAG</strong><span>{title}</span><Icon name="down" />
          </button>
          {started && <button className="tool" title={t.newChat} onClick={restart}><Icon name="new" /><span className="long">{t.newChat}</span></button>}
          <button className="tool" lang={lang === 'uk' ? 'en' : 'uk'} onClick={() => setLang(lang === 'uk' ? 'en' : 'uk')}>
            <span className="long">{t.other}</span> <span className="short">{t.otherShort}</span>
          </button>
          <div id="about" popover="auto">
            <h2>{title}</h2>
            <p>{reading ? t.reading(progress.read) : !book ? t.about : status.sections.length > 0 ? t.ownNote : t.noSections}</p>
            {!reading && <ul>{status?.sections.map((section) => <li key={section}>{nice(section)}</li>)}</ul>}
            <button popoverTarget="about" popoverTargetAction="hide" disabled={offline || !!reading} onClick={() => (book ? close() : picker.current.click())}>
              <Icon name={book ? 'back' : 'attach'} />
              <span className="what">{book ? t.closeFile : t.openFile}{!book && <span className="quiet">{t.fileTypes}</span>}</span>
            </button>
          </div>
        </header>

        <main className={started ? 'talk' : 'hello'}>
          {started ? (
            <div className="log" role="log" tabIndex={0} aria-label={t.talk}>
              <h1 className="hidden">{t.headline(book)}</h1>
              <div className="column" ref={end}>
                {log.map((entry, i) => (
                  <Fragment key={entry.id}>
                    {i > 0 && origin(entry) !== origin(log[i - 1]) && turn(entry)}
                    <Entry t={t} entry={entry} waiting={waiting(entry)} active={shown?.open && shown.entry.id === entry.id ? shown.source : 0} onAsk={ask} onRetry={retry}
                      onShow={(entry, source) => setShown({ entry, source, open: true, focus: true })} />
                  </Fragment>
                ))}
                {status && origin(current) !== origin(log.at(-1)) && turn(current)}
              </div>
              <div />
            </div>
          ) : (
            <div className="intro">
              <h1>{nice(t.headline(current.book))}</h1>
              <p>{status?.model ? t.leadModel : t.lead}</p>
            </div>
          )}
          {started && below && (
            <button className="round to-end" aria-label={t.toEnd} title={t.toEnd} onClick={() => end.current.nextElementSibling.scrollIntoView({ behavior: media('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth' })}><Icon name="end" /></button>
          )}

          <Composer t={t} input={input} value={question} onChange={setQuestion} onSend={ask} ready={!offline} status={status}
            reading={reading} share={progress.read} problem={problem} onPick={() => picker.current.click()} onClose={close} onDismiss={offline ? null : () => setFileError(null)} />

          {!started && !current.book && (
            <ul className="rows examples">
              {[...t.examples, t.missing].map((example) => (
                <li key={example}>
                  <button disabled={offline} onClick={() => ask(example)}>
                    <span className="what">{nice(example)}</span>{example === t.missing && <span className="quiet">{t.missingHint}</span>}<Icon name="go" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!started && book && !reading && (
            <p className="contents">{status.sections.length > 0 ? `${t.ownNote} ${cut(status.sections.join(', '), 280)}` : t.noSections}</p>
          )}
          <footer>
            <p>{api.IN_BROWSER ? t.inBrowser : status && (status.model ? t.withModel(status.model) : t.onServer)} <a href="https://github.com/LatkoArtem/History-RAG-Chatbot">{t.code}</a></p>
            {loading && !next && !progress.failed && percent >= 0 && <p className="load">{bar}{t.loading(percent)}. <span>{t.loadingNote}</span></p>}
            {progress.failed && !next && !log.at(-1)?.error && (
              <p className="load broken">{t.loadFailed}<button className="soft" onClick={() => api.prepare(lang)}><Icon name="retry" />{t.retry}</button></p>
            )}
          </footer>
        </main>
        {dragging && <div className="drop"><p><Icon name="file" />{t.drop}<span className="quiet">{t.fileTypes}</span></p></div>}
      </div>

      <input ref={picker} type="file" accept=".txt,.md,.docx" hidden onChange={(e) => { open(e.target.files[0]); e.target.value = '' }} />
      {shown && <Sources t={t} shown={shown} onClose={() => setShown((now) => now && { ...now, open: false })} />}
    </div>
  )
}
