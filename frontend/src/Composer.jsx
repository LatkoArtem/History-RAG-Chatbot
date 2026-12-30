import Icon from './Icon'

/** Поле запитання. Над ним картка свого файлу, якщо він відкритий або саме читається. */
export default function Composer({ t, input, value, onChange, onSend, ready, status, reading, share, error, onPick, onClose, onDismiss }) {
  const send = () => { if (ready && value.trim()) onSend(value.trim()) }
  const book = status?.book
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); send() }}>
      {error && (
        <p className="problem" role="alert">
          <span>{t.errors[error]}</span>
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
            ? <progress value={share || 0} aria-label={t.reading(share)} />
            : <button type="button" className="round" aria-label={t.closeFile} title={t.closeFile} onClick={onClose}><Icon name="close" /></button>}
        </div>
      )}
      <button type="button" className="round attach" disabled={!ready || !!reading} aria-label={t.openFile} title={`${t.openFile} (${t.fileTypes})`} onClick={onPick}><Icon name="attach" /></button>
      <textarea
        ref={input} rows={1} value={value} maxLength={500} placeholder={t.question} aria-label={t.question} autoFocus={matchMedia('(hover: hover)').matches}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
      />
      <button className="round send" disabled={!ready || !value.trim()} aria-label={t.ask} title={t.ask}><Icon name="send" /></button>
    </form>
  )
}
