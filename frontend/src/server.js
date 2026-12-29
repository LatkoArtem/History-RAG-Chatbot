// Запити до сервера з backend/main.py. Помилка: Error з коротким кодом, пояснення до нього є в texts.js
const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'

async function request(path, options) {
  const reply = await fetch(API + path, options).catch(() => { throw new Error('offline') })
  if (!reply.ok) throw new Error((await reply.json().catch(() => ({}))).detail)
  return reply.json()
}

export const status = (lang) => request(`/status?lang=${lang}`)
export const ask = (question, lang) =>
  request('/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, lang }) })
export const openFile = (file) =>
  request(`/text?name=${encodeURIComponent(file.name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
export const closeFile = (lang) => request(`/text?lang=${lang}`, { method: 'DELETE' })
