import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import * as api from './api'
import Composer from './Composer'
import Entry from './Entry'
import Icon from './Icon'
import { cut } from './quotes'
import Sources from './Sources'
import { TEXTS } from './texts'

const savedLang = () => localStorage.getItem('lang') || (navigator.language.startsWith('uk') ? 'uk' : 'en')
const media = (query) => matchMedia(query).matches
let last = 0

export default function App() {
  const [lang, setLang] = useState(savedLang)
  const [status, setStatus] = useState(null) // { book, model, passages, sections } після відповіді сервера
  const [offline, setOffline] = useState(false)
  // { id, question } ще без відповіді, { id, question, answer, sources, unknown }, { id, question, error } або { id, book, passages }: змінили текст
  const [log, setLog] = useState([])
  const [shown, setShown] = useState(null) // панель джерел: { entry, source, open, focus }
  const [question, setQuestion] = useState('')
  const [reading, setReading] = useState('') // назва файлу, який саме читається
  const [fileError, setFileError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [progress, setProgress] = useState({}) // { load, failed }: моделі, { read }: файл
  const end = useRef(null)
  const input = useRef(null)
  const picker = useRef(null)

  const t = TEXTS[lang]
  const book = status?.book
  const started = log.length > 0
  const explain = (error) => ({ error: t.errors[error.message] ? error.message : 'other' })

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
  // Довга відповідь стає початком до верхнього краю, коротка просто з'являється над полем
  useEffect(() => { end.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }) }, [log])

  /** Запитання можна ставити одне за одним і до того, як завантажились моделі: вони чекають у черзі. */
  async function ask(text) {
    const entry = { id: ++last, question: text }
    const add = () => { setQuestion(''); setLog((all) => [...all, entry]) }
    const before = shown
    if (!started && document.startViewTransition && !media('(prefers-reduced-motion: reduce)')) {
      await document.startViewTransition(() => flushSync(add)).updateCallbackDone // поле плавно з'їжджає вниз
    } else add()
    if (media('(hover: hover)')) input.current.focus() // на телефоні не відкриваємо клавіатуру самі
    const reply = { ...entry, ...(await api.ask(text, lang).catch(explain)) }
    setLog((all) => all.map((other) => (other.id === reply.id ? reply : other)))
    // Відкрита панель переходить до нової відповіді, якщо людина за цей час не відкрила в ній щось інше
    if (reply.sources) setShown((now) => (now?.open && now === before ? { entry: reply, source: 1 + reply.sources.findIndex((s) => s.quotes.length), open: true } : now))
  }

  function retry(entry) {
    setLog((all) => all.filter((other) => other !== entry))
    ask(entry.question)
  }

  async function change(action) {
    setFileError('')
    try {
      const next = await action()
      setStatus(next)
      setLog((all) => (all.length > 0 ? [...all, { id: ++last, book: next.book, passages: next.passages }] : all))
    } catch (error) {
      setFileError(explain(error).error)
    }
  }
  async function open(file) {
    if (!file || reading || offline) return
    setReading(file.name)
    setProgress((all) => ({ ...all, read: 0 }))
    await change(() => api.openFile(file))
    setReading('')
  }
  const close = () => change(() => api.closeFile(lang))

  function restart() {
    setLog([])
    setShown(null)
    input.current.focus()
  }

  const loading = api.IN_BROWSER && !(progress.load >= 1)
  const percent = Math.round(progress.load * 100)
  const next = log.find((entry) => entry.question && !entry.sources && !entry.error)
  const waiting = (entry) => (
    <div className="answer waiting" role="status">
      <p className="pulse">{entry !== next ? t.queued : loading ? t.loading(percent) : t.searching}</p>
      {entry === next && loading && <><progress value={progress.load || 0} aria-label={t.loading(percent)} /><p className="quiet">{t.loadingAnswer}</p></>}
    </div>
  )

  return (
    <div className="app"
      onDragOver={(e) => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) setDragging(true) }}
      onDragLeave={(e) => { if (!e.relatedTarget) setDragging(false) }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); open(e.dataTransfer.files[0]) }}>
      <div className="page">
        <header>
          <span className="name">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h13M4 19h9" /><path className="lit" d="M4 12h16" /></svg>
            <strong>History RAG</strong>
          </span>
          <button className="text" popoverTarget="about" title={book || t.demoText}><span>{book || t.demoText}</span><Icon name="down" /></button>
          {started && <button className="tool" title={t.newChat} onClick={restart}><Icon name="new" /><span className="long">{t.newChat}</span></button>}
          <button className="tool" lang={lang === 'uk' ? 'en' : 'uk'} onClick={() => setLang(lang === 'uk' ? 'en' : 'uk')}>
            <span className="long">{t.other}</span> <span className="short">{t.otherShort}</span>
          </button>
          <div id="about" popover="auto">
            <h2>{book || t.demoText}</h2>
            <p>{!book ? t.about : status.sections.length > 0 ? t.ownNote : t.noSections}</p>
            <ul>{status?.sections.map((section) => <li key={section}>{section}</li>)}</ul>
            <button popoverTarget="about" popoverTargetAction="hide" disabled={offline || !!reading} onClick={() => (book ? close() : picker.current.click())}>
              <Icon name={book ? 'back' : 'attach'} />{book ? t.closeFile : t.openFile}
              {!book && <span className="quiet">{t.fileTypes}</span>}
            </button>
          </div>
        </header>

        <main className={started ? 'talk' : 'hello'}>
          {started ? (
            <div className="log" role="log" tabIndex={0} aria-label={t.talk}>
              <h1 className="hidden">{t.headline(book)}</h1>
              <div className="column" ref={end}>
                {log.map((entry) => <Entry key={entry.id} t={t} lang={lang} entry={entry} waiting={waiting(entry)} active={shown?.open && shown.entry.id === entry.id ? shown.source : 0} onAsk={ask} onRetry={retry}
                  onShow={(entry, source) => setShown({ entry, source, open: true, focus: true })} />)}
              </div>
            </div>
          ) : (
            <div className="intro">
              <h1>{t.headline(book)}</h1>
              <p>{t.lead}</p>
            </div>
          )}

          <Composer t={t} input={input} value={question} onChange={setQuestion} onSend={ask} ready={!offline} status={status}
            reading={reading} share={progress.read} error={offline ? 'offline' : fileError} onPick={() => picker.current.click()} onClose={close} onDismiss={offline ? null : () => setFileError('')} />

          {!started && !book && (
            <ul className="rows examples">
              {[...t.examples, t.missing].map((example) => (
                <li key={example}>
                  <button disabled={offline} onClick={() => ask(example)}>
                    <span className="what">{example}</span>{example === t.missing && <span className="quiet">{t.missingHint}</span>}<Icon name="go" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!started && book && (
            <p className="contents">{status.sections.length > 0 ? `${t.ownNote} ${cut(status.sections.join(', '), 280)}` : t.noSections}</p>
          )}
          <footer>
            <p>{api.IN_BROWSER ? t.inBrowser : status && (status.model ? t.withModel(status.model) : t.onServer)} <a href="https://github.com/LatkoArtem/History-RAG-Chatbot">{t.code}</a></p>
            {loading && !next && (progress.failed || percent >= 0) && (
              <p className="load">{progress.failed ? t.loadFailed : <><progress value={progress.load} aria-label={t.loading(percent)} />{t.loading(percent)}. {t.loadingNote}</>}</p>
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
