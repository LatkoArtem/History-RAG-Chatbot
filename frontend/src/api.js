// Хто відповідає: сервер або, у збірці `--mode pages`, цей самий браузер
export const IN_BROWSER = import.meta.env.MODE === 'pages'
const place = IN_BROWSER ? import('./browser/client.js') : import('./server.js')

const call = (name) => async (...values) => (await place)[name](...values)
export const status = call('status')
export const prepare = call('prepare') // лише в браузері
export const ask = call('ask')
export const openFile = call('openFile')
export const closeFile = call('closeFile')
export const watchProgress = async (listener) => (await place).watchProgress?.(listener)
