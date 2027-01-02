import Icon from './Icon'

const LIMIT = 500 // знаків, стільки ж приймає сервер (backend/models.py)

/** Поле запитання. Над ним картка свого файлу, якщо він відкритий або саме читається. */
export default function Composer({ t, input, value, onChange, onSend, ready, status, reading, share, problem, onPick, onClose, onDismiss }) {
  const question = value.trim()
  const long = question.length > LIMIT
  const send = () => { if (ready && question && !long) onSend(question) }
  const book = status?.book
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); send() }}>
      {problem && (
        <p className="problem" role="alert">
          <span>{problem}</span>
          {onDismiss && <button type="button" className="round" aria-label={t.dismiss} title={t.dismiss} onClick={onDismiss}><Icon name="close" /></button>}
        </p>
      )}
      {(reading || book) && (
        <div className="file">
          <Icon name="file" />
          <p>
            <strong title={reading || book}>{reading || book}</strong>
            <span>{reading ? t.reading(share) : t.passages(status.passages)}</span>
          </p>
          {reading
            ? <progress value={share || undefined} aria-label={t.reading(share)} />
            : <button type="button" className="round" aria-label={t.closeFile} title={t.closeFile} onClick={onClose}><Icon name="close" /></button>}
        </div>
      )}
      {long && <p className="problem" role="status"><span>{t.long(question.length)}</span></p>}
      <button type="button" className="round attach" disabled={!ready || !!reading} aria-label={t.openFile} title={`${t.openFile} (${t.fileTypes})`} onClick={onPick}><Icon name="attach" /></button>
      <textarea
        ref={input} rows={1} value={value} placeholder={t.question} aria-label={t.question} autoFocus={matchMedia('(hover: hover)').matches}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
      />
      <button className="round send" disabled={!ready || !question || long} aria-label={t.ask} title={t.ask}><Icon name="send" /></button>
    </form>
  )
}
