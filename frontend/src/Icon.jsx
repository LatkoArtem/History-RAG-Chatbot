const PATHS = {
  attach: 'm16 6-8.4 8.6a2 2 0 0 0 2.8 2.8l8.4-8.6a4 4 0 1 0-5.6-5.6l-8.4 8.5a6 6 0 1 0 8.5 8.5l8.3-8.5',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  close: 'M18 6 6 18M6 6l12 12',
  copy: 'M10 8.5h8.5a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-8.5a2 2 0 0 1 2-2ZM16 8.5V5a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2v8.5a2 2 0 0 0 2 2H8',
  down: 'm7 10 5 5 5-5',
  end: 'M12 5v14M5.5 12.5 12 19l6.5-6.5',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Zm0 0v5h5M9 13h6M9 17h4',
  go: 'M7 17 17 7M9 7h8v8',
  back: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  new: 'M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M18.4 3.6a1.8 1.8 0 0 1 2.5 2.5L12.5 14.5 9 15.5l1-3.5Z',
  retry: 'M4 5v5h5M4.5 10a8 8 0 1 1-.5 4',
  send: 'M12 19V5M5.5 11.5 12 5l6.5 6.5',
}

export default function Icon({ name }) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
}
