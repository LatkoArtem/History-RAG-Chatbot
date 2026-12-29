import { useEffect, useRef, useState } from 'react'
import * as api from './api'
import lens from './lens.webp'
import Sources from './Sources'
import { TEXTS } from './texts'

const savedLang = () => localStorage.getItem('lang') || (navigator.language.startsWith('uk') ? 'uk' : 'en')

export default function App() {
  const [lang, setLang] = useState(savedLang)
  const [status, setStatus] = useState(null) // { book, model, sections } після відповіді сервера
  const [log, setLog] = useState([]) // { question, answer, sources } | { question, error } | { note }
  const [shown, setShown] = useState(null) // { entry, source }: чиї уривки праворуч і яке джерело натиснули
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState('') // запитання або назва файлу, над якими йде робота
  const [progress, setProgress] = useState({})
  const [view, setView] = useState('talk') // лише для телефона
  const end = useRef(null)
  const input = useRef(null)
  const file = useRef(null)

  const t = TEXTS[lang]
  const started = log.length > 0 || !!busy
  const explain = (error) => ({ error: t.errors[error.message] ? error.message : 'other' })

  useEffect(() => { api.watchProgress(setProgress) }, [])
  useEffect(() => {
    localStorage.setItem('lang', lang)
    document.documentElement.lang = lang
  }, [lang])
  // Демо-текст свій для кожної мови. Якщо сервер мовчить (перший запуск завантажує моделі), питаємо, доки відповість
  const book = status?.book
  useEffect(() => {
    if (book) return
    let timer
    let stopped = false
    const load = () => api.status(lang).then((s) => stopped || setStatus(s), () => { if (!stopped) { setStatus(null); timer = setTimeout(load, 3000) } })
    load()
    return () => { stopped = true; clearTimeout(timer) }
  }, [lang, book])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [log, busy])
  useEffect(() => { if (!busy && started && matchMedia('(hover: hover)').matches) input.current?.focus() }, [busy, started]) // на телефоні не відкриваємо клавіатуру самі

  const add = (entry) => setLog((all) => [...all, entry])

  async function ask(text) {
    setQuestion('')
    setBusy(text)
    setView('talk')
    const entry = { question: text, ...(await api.ask(text, lang).catch(explain)) }
    if (entry.error) setQuestion(text) // запитання лишається в полі, щоб надіслати ще раз
    else setShown({ entry })
    add(entry)
    setBusy('')
  }

  async function open(chosen) {
    if (!chosen) return
    setBusy(t.reading(chosen.name))
    setView('talk')
    try {
      const next = await api.openFile(chosen)
      setStatus(next)
      setShown(null)
      add({ note: t.opened(next.book, next.passages) })
    } catch (error) {
      add(explain(error))
    }
    setProgress({ load: 1 })
    setBusy('')
  }

  async function close() {
    setBusy(t.closeFile)
    try {
      setStatus(await api.closeFile(lang))
      setShown(null)
      add({ note: t.closed })
    } catch (error) {
      add(explain(error))
    }
    setBusy('')
  }

  function show(entry, source) {
    setShown({ entry, source })
    setView('sources')
  }

  const loading = api.IN_BROWSER && !(progress.load >= 1)
  const share = loading ? progress.load : progress.read
  const fileButton = (
    <button className="quiet" disabled={!status || !!busy} title={t.fileTypes} aria-label={t.openFile} onClick={() => file.current.click()}>
      <span className="long">{t.openFile}</span><span className="short">{t.openFileShort}</span>
    </button>
  )

  return (
    <div className={`app ${started ? 'work' : 'start'}`} data-view={view}>
      <header>
        <strong className="name">History RAG</strong>
        <span className="book" title={book}>{book || t.demoText}</span>
        {book ? (
          <button className="quiet" disabled={!!busy} aria-label={t.closeFile} onClick={close}>
            <span className="long">{t.closeFile}</span><span className="short">{t.closeFileShort}</span>
          </button>
        ) : fileButton}
        <input ref={file} type="file" accept=".txt,.md,.docx" hidden onChange={(e) => { open(e.target.files[0]); e.target.value = '' }} />
        <button className="quiet lang" lang={lang === 'uk' ? 'en' : 'uk'} onClick={() => setLang(lang === 'uk' ? 'en' : 'uk')}>{t.other}</button>
        {started && (
          <nav aria-label="History RAG">
            <button aria-pressed={view === 'talk'} onClick={() => setView('talk')}>{t.talk}</button>
            <button aria-pressed={view === 'sources'} onClick={() => setView('sources')}>{t.sources}</button>
          </nav>
        )}
      </header>

      <main>
        <section className="talk" aria-label={t.talk}>
          <div className="log" role={started ? 'log' : undefined} tabIndex={started ? 0 : undefined} aria-label={started ? t.talk : undefined}>
            <h1 className={started ? 'hidden' : undefined}>{t.headline}</h1>
            {!started && <p className="lead">{t.intro}</p>}
            {log.map((entry, i) => <Entry key={i} t={t} entry={entry} active={shown?.entry === entry} onShow={show} />)}
            {busy && (
              <div className="entry" role="status">
                <h2>{busy}</h2>
                <p className="soft">{loading ? t.loading : progress.read < 1 ? t.readingHint : t.searching}</p>
                {share < 1 && <progress value={share || 0} aria-label={loading ? t.loading : busy} />}
                {loading && <p className="soft small">{t.loadingOnce}</p>}
              </div>
            )}
            <div ref={end} />
          </div>

          {!book && (
            <div className="chips">
              {(started ? [] : t.examples).map((example) => <button key={example} disabled={!status || !!busy} onClick={() => ask(example)}>{example}</button>)}
              {!started && <button disabled={!status || !!busy} onClick={() => ask(t.missing)}>{t.missing} <span className="soft">({t.missingHint})</span></button>}
            </div>
          )}
          <form onSubmit={(e) => { e.preventDefault(); if (question.trim() && !busy) ask(question.trim()) }}>
            <input ref={input} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t.question} aria-label={t.question} maxLength={500} autoComplete="off" />
            <button className="primary" disabled={!status || !!busy || !question.trim()}>{t.ask}</button>
          </form>
          {!started && (
            <footer>
              <p>{!status ? t.errors.offline : api.IN_BROWSER ? t.inBrowser : status.model ? t.withModel(status.model) : t.onServer}</p>
              <a href="https://github.com/LatkoArtem/History-RAG-Chatbot">{t.code}</a>
            </footer>
          )}
        </section>

        {shown ? (
          <Sources t={t} entry={shown.entry} chosen={shown.source} onChoose={(source) => setShown({ ...shown, source })} />
        ) : (
          <section className="sources contents">
            <img src={lens} alt="" width="560" height="529" />
            <h2>{book || t.demoText}</h2>
            <p>{!book ? t.demoNote : status.sections.length ? t.ownNote : t.noSections}</p>
            <ol>{status?.sections.map((section) => <li key={section}>{section}</li>)}</ol>
          </section>
        )}
      </main>
    </div>
  )
}

function Entry({ t, entry, active, onShow }) {
  if (entry.note) return <p className="note">{entry.note}</p>
  if (entry.error) {
    return (
      <div className="entry">
        {entry.question && <h2>{entry.question}</h2>}
        <p className="error">{t.errors[entry.error]}</p>
      </div>
    )
  }
  const { question, answer, sources } = entry
  return (
    <div className={`entry ${active ? 'active' : ''}`}>
      <h2>{question}</h2>
      {answer ? (
        <p className="answer">
          {answer.split(/(\[\d+\])/).map((part, i) => {
            const n = Number(part.match(/^\[(\d+)\]$/)?.[1])
            return n ? <button key={i} className="number" aria-label={t.source(n, sources[n - 1].section)} onClick={() => onShow(entry, n)}><span>{n}</span></button> : part
          })}
        </p>
      ) : <p className="answer none">{t.notFound}</p>}
      <button className="quiet small" onClick={() => onShow(entry)}>{t.show} ({sources.length})</button>
    </div>
  )
}
