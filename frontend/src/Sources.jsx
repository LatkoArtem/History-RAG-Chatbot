import { useEffect, useEffectEvent, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import Icon from './Icon'
import { Start } from './Entry'
import { nice, split, titles } from './quotes'

const query = matchMedia('(min-width: 1024px)')
const onChange = (listener) => { query.addEventListener('change', listener); return () => query.removeEventListener('change', listener) }

/** Уривки однієї відповіді: на широкому екрані поруч із розмовою, на вузькому діалог знизу. */
export default function Sources({ t, shown, onClose }) {
  const box = useRef(null)
  const wide = useSyncExternalStore(onChange, () => query.matches)
  const { entry, source: chosen, open } = shown
  const names = titles(entry.sources, t.passage)
  const sources = entry.sources.map((source, i) => ({ ...source, n: i + 1, name: names[i] }))
  const cited = sources.filter((source) => source.quotes.length > 0)
  const rest = sources.filter((source) => !source.quotes.length)

  // Діалог сам тримає фокус усередині, а після закриття повертає його на мітку
  useLayoutEffect(() => {
    if (!open) return
    const dialog = box.current
    if (wide) dialog.show()
    else dialog.showModal()
    return () => dialog.close()
  }, [open, wide])
  // На телефоні панель виглядає окремим екраном, тож «назад» закриває її, а не сторінку
  const onBack = useEffectEvent(onClose)
  useEffect(() => {
    if (!open || wide) return
    const back = () => onBack()
    history.pushState('sources', '')
    addEventListener('popstate', back)
    return () => {
      removeEventListener('popstate', back)
      if (history.state === 'sources') history.back()
    }
  }, [open, wide])
  useEffect(() => {
    if (!shown.open) return
    const source = box.current.querySelector(`[data-n="${shown.source}"]`)
    if (!source) return void box.current.querySelector('.list').scrollTo(0, 0)
    source.open = true
    if (shown.focus) source.firstChild.focus({ preventScroll: true })
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches
    source.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' })
  }, [shown])

  const item = ({ n, name, text, quotes }) => (
    <details key={`${entry.id}-${n}`} data-n={n} open={quotes.length > 0 || chosen === n}>
      <summary>
        <span className="n">{n}</span> <span className="what"><b>{nice(name)}</b> <Start text={text} /></span>
        <Icon name="down" />
      </summary>
      <p>{split(text, quotes).map(([part, used], i) => (used ? <mark key={i}>{nice(part)}</mark> : nice(part)))}</p>
    </details>
  )

  return (
    <dialog className="sources" ref={box} aria-labelledby="sources-title" onCancel={onClose}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet">
        <div className="top">
          <h2 id="sources-title">{t.sources}</h2>
          <button className="round" aria-label={t.close} title={t.close} onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="list" tabIndex={0} role="group" aria-label={entry.question}>
          <p className="asked">{nice(entry.question)}</p>
          {cited.length > 0 && <h3>{t.cited}</h3>}
          {cited.map(item)}
          {rest.length > 0 && <h3>{cited.length > 0 ? t.alsoRead : t.closest}</h3>}
          {rest.map(item)}
        </div>
      </div>
    </dialog>
  )
}
