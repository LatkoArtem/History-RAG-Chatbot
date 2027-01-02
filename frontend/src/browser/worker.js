// Демо без сервера. Обидві моделі пошуку зменшив backend/export_models.py, решту робить код із backend/ у Pyodide
import { AutoModelForSequenceClassification, AutoTokenizer, env, pipeline } from '@huggingface/transformers'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import answer from '../../../backend/answer.py?raw'
import passages from '../../../backend/passages.py?raw'
import utils from '../../../backend/utils.py?raw'
import en from '../../../backend/demo/en.md?raw'
import uk from '../../../backend/demo/uk.md?raw'
import bridge from './bridge.py?raw'

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/pyc/' // pyc: уже скомпільовані пакети, старт швидший
const LIMIT = 126 // токенів: 128, які читає модель пошуку, без двох службових

env.allowLocalModels = true
env.allowRemoteModels = false
env.localModelPath = `${import.meta.env.BASE_URL}models/`
env.backends.onnx.wasm.wasmPaths = { wasm }

const loaded = {}
let percent = 0
let trying = false // після невдачі решта файлів ще довантажується, але пошук від цього не запрацює
function progress(file) {
  if (!trying || file.status !== 'progress' || !file.total) return
  loaded[file.name + file.file] = file
  const files = Object.values(loaded).filter((f) => f.file.endsWith('.onnx'))
  const share = files.reduce((sum, f) => sum + f.loaded / f.total, 0) / 2 // файлів моделей два, і вони майже однакові
  if (Math.floor(share * 100) === percent) return
  percent = Math.floor(share * 100)
  postMessage({ progress: { load: Math.min(share, .99) } }) // 1 буде, коли пошук справді готовий
}

async function start() {
  trying = true
  postMessage({ progress: { failed: false } })
  const options = { dtype: 'q8', progress_callback: progress }
  const [{ loadPyodide }, search, ranking, tokenizer] = await Promise.all([
    import(/* @vite-ignore */ `${PYODIDE}pyodide.mjs`),
    pipeline('feature-extraction', 'search', options),
    AutoModelForSequenceClassification.from_pretrained('ranking', options),
    AutoTokenizer.from_pretrained('ranking'),
  ])
  const python = await loadPyodide({ indexURL: PYODIDE })
  for (const [name, text] of Object.entries({ answer, passages, utils, bridge })) python.FS.writeFile(`${name}.py`, text)
  return { python, py: python.pyimport('bridge'), search, ranking, tokenizer }
}
let engine
const ready = () => (engine ??= start().catch((e) => { engine = undefined; trying = false; throw e })) // наступна спроба почне спочатку

// По одному тексту за раз: зменшена модель округлює весь пакет разом, і оцінка тексту залежала б від його сусідів
async function embed(texts, onText) {
  const { search } = await ready()
  const vectors = []
  for (const text of texts) {
    vectors.push((await search(text, { pooling: 'mean', normalize: true })).tolist()[0])
    onText?.(vectors.length / texts.length)
  }
  return vectors
}

async function read(path, name, onText) {
  const { py, tokenizer } = await ready()
  const { passages, text } = JSON.parse(py.split(path, (text) => tokenizer.encode(text, { add_special_tokens: false }).length, LIMIT))
  return { name, passages, text, vectors: await embed(passages.map((p) => p.text), onText) }
}

const demo = {}
let own = null
const book = async (lang) => {
  if (own) return own
  const { python } = await ready()
  python.FS.writeFile(`${lang}.md`, { uk, en }[lang])
  demo[lang] ??= await read(`${lang}.md`, null)
  postMessage({ progress: { load: 1 } })
  return demo[lang]
}

const describe = ({ name, passages }) =>
  ({ book: name, model: null, passages: passages.length, sections: [...new Set(passages.map((p) => p.section))].filter(Boolean) })

const run = {
  prepare: async (lang) => { await book(lang) },

  async ask(question, lang) {
    const { py, ranking, tokenizer } = await ready()
    const { passages, vectors, text } = await book(lang)
    const steps = {
      async search(query, k) {
        const [vector] = await embed([query])
        const scores = vectors.map((v) => v.reduce((sum, x, i) => sum + x * vector[i], 0))
        return scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]).slice(0, k).map((i) => passages[i])
      },
      async rank(query, texts) {
        const scores = []
        for (const text of texts) scores.push((await ranking(tokenizer(query, { text_pair: text, truncation: true }))).logits.tolist()[0][0])
        return scores
      },
    }
    let next = JSON.parse(py.begin(question, text))
    while (next.step) {
      const [name, ...values] = next.step
      next = JSON.parse(py.advance(JSON.stringify(await steps[name](...values))))
    }
    return next.done
  },

  async openFile(file) {
    const { python } = await ready()
    postMessage({ progress: { load: 1 } })
    const type = file.name.toLowerCase().match(/\.(txt|md|docx)$/)?.[0]
    if (!type) throw new Error('bad_type')
    if (file.size > 20 * 1024 * 1024) throw new Error('too_big')
    if (type === '.docx') {
      await python.loadPackage(['lxml', 'micropip'])
      await python.runPythonAsync("import micropip; await micropip.install('python-docx==1.2.0')")
    }
    python.FS.writeFile(`own${type}`, new Uint8Array(await file.arrayBuffer()))
    try {
      own = await read(`own${type}`, file.name, (share) => postMessage({ progress: { read: share } }))
    } catch (e) {
      if (e.type !== 'ValueError') console.error(e) // ValueError: файл порожній або не в UTF-8, це пояснює сторінка
      throw new Error('bad_file', { cause: e })
    }
    return describe(own)
  },

  async closeFile(lang) {
    own = null
    return describe(await book(lang))
  },
}

let queue = Promise.resolve() // правила в Python ведуть одне запитання за раз
onmessage = ({ data: { id, name, values } }) => {
  queue = queue.then(() => run[name](...values)).then(
    (result) => postMessage({ id, result }),
    (e) => {
      const known = /^[a-z_]+$/.test(e.message)
      if (!known) {
        console.error(e)
        postMessage({ progress: { load: undefined, failed: true } })
      }
      postMessage({ id, error: known ? e.message : 'no_models' })
    },
  )
}
