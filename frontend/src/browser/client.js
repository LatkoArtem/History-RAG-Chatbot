// Ті самі чотири функції, що й у ../server.js, але відповідає фоновий потік цього ж браузера
import en from '../../../backend/demo/en.md?raw'
import uk from '../../../backend/demo/uk.md?raw'

const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
const waiting = new Map()
let last = 0
let onProgress = () => {}

worker.onmessage = ({ data: { id, error, result, progress } }) => {
  if (progress) return onProgress(progress)
  const { resolve, reject } = waiting.get(id)
  waiting.delete(id)
  if (error) reject(new Error(error))
  else resolve(result)
}

const call = (name) => (...values) =>
  new Promise((resolve, reject) => {
    waiting.set(++last, { resolve, reject })
    worker.postMessage({ id: last, name, values })
  })

/** Завантажує моделі. Невдачу видно з watchProgress. */
export const prepare = (lang) => call('prepare')(lang).catch(() => {})
/** Зміст видно одразу. Моделі тим часом завантажуються у фоні, якщо людина не просить берегти трафік. */
export async function status(lang) {
  if (!navigator.connection?.saveData) setTimeout(() => prepare(lang), 1500)
  return { book: null, model: null, sections: [...{ uk, en }[lang].matchAll(/^## (.+)$/gm)].map((m) => m[1]) }
}
export const ask = call('ask')
export const openFile = call('openFile')
export const closeFile = call('closeFile')
/** Моделі важать десятки мегабайтів, а великий файл читається довго: { load: 0..1 }, { failed: true } або { read: 0..1 }. */
export const watchProgress = (listener) => { onProgress = listener }
