import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { createFlows } from './flows.mjs'
import { openStore } from './store.mjs'

const token = process.env.TELEGRAM_BOT_TOKEN
if (!token || !/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
  console.error('Укажите TELEGRAM_BOT_TOKEN в окружении процесса.')
  process.exit(1)
}
const webAppUrl = process.env.TELEGRAM_WEB_APP_URL || 'https://promo-telegram.clodex.online/'

const databasePath = resolve(process.env.FREIGHT_DB_PATH || 'var/freight.sqlite')
mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 })
process.umask(0o077)
const store = openStore(databasePath)
const stopping = new AbortController()

class TelegramError extends Error {
  constructor(code, retrySeconds) {
    super(`Telegram API: ${code}`)
    this.code = code
    this.retrySeconds = retrySeconds
  }
}

async function callTelegram(method, body, timeout = 8000) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(timeout)]),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload?.ok) {
    throw new TelegramError(payload?.error_code || response.status, payload?.parameters?.retry_after)
  }
  return payload.result
}

const flows = createFlows({
  store,
  webAppUrl,
  send: (chat, text, keyboard) => callTelegram('sendMessage', {
    chat_id: chat,
    text,
    ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
  }),
  answer: id => callTelegram('answerCallbackQuery', { callback_query_id: id }),
})

let deliveries
function flush() {
  if (deliveries || stopping.signal.aborted) return
  deliveries = (async () => {
    for (const item of store.pending()) {
      if (stopping.signal.aborted) break
      try {
        await flows.deliver(item)
        store.finish(item)
      } catch (error) {
        if (stopping.signal.aborted) break
        if ([400, 403].includes(error.code)) {
          store.finish(item)
        } else {
          const seconds = error.retrySeconds ?? Math.min(300, 3 * (2 ** item.attempts))
          store.retry(item, Date.now() + seconds * 1000)
          if (error.code === 429) break
        }
      }
    }
  })().catch(() => {
    console.error('Не удалось обработать очередь уведомлений.')
  }).finally(() => {
    deliveries = undefined
  })
}

async function poll() {
  let offset = store.offset()
  while (!stopping.signal.aborted) {
    try {
      const updates = await callTelegram('getUpdates', {
        offset,
        timeout: 25,
        allowed_updates: ['message', 'callback_query'],
      }, 32000)
      for (const update of updates) {
        if (stopping.signal.aborted) break
        try {
          await flows.handleUpdate(update)
        } catch (error) {
          if (stopping.signal.aborted) break
          console.error('Не удалось обработать действие в боте.', error.code ? `Код Telegram ${error.code}.` : '')
        }
        offset = update.update_id + 1
        store.saveOffset(offset)
        flush()
      }
    } catch (error) {
      if (stopping.signal.aborted) return
      if (error.code === 401) {
        console.error('Telegram отклонил токен бота.')
        process.exitCode = 1
        return
      }
      console.error('Не удалось получить обновления Telegram.', error.code ? `Код Telegram ${error.code}.` : '')
      await wait((error.retrySeconds || 3) * 1000, undefined, { signal: stopping.signal }).catch(() => {})
    }
  }
}

process.once('SIGINT', () => stopping.abort())
process.once('SIGTERM', () => stopping.abort())
const interval = setInterval(flush, 2000)
try {
  flush()
  await poll()
} finally {
  stopping.abort()
  clearInterval(interval)
  await deliveries
  store.close()
}
