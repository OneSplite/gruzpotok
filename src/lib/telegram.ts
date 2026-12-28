export type TelegramUser = {
  id: number
  first_name: string
  last_name?: string
  username?: string
  language_code?: string
  photo_url?: string
}

export type TelegramWebApp = {
  initData: string
  initDataUnsafe: { user?: TelegramUser; query_id?: string; auth_date?: number; hash?: string }
  platform?: string
  ready: () => void
  expand: () => void
  close: () => void
  viewportHeight?: number
  safeAreaInset?: TelegramInsets
  contentSafeAreaInset?: TelegramInsets
  onEvent?: (event: string, callback: () => void) => void
  isVersionAtLeast?: (version: string) => boolean
  setHeaderColor?: (color: string) => void
  setBackgroundColor?: (color: string) => void
}

type TelegramInsets = { top?: number; bottom?: number; left?: number; right?: number }

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp }
    TelegramWebviewProxy?: unknown
  }
}

export function hasTelegramLaunch() {
  const parameters = new URLSearchParams(window.location.hash.slice(1))
  return parameters.has('tgWebAppData') || parameters.has('tgWebAppVersion') || Boolean(window.TelegramWebviewProxy)
}

function loadTelegramSdk() {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.async = true
    script.src = 'https://telegram.org/js/telegram-web-app.js'
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      reject(new Error('Telegram Mini App API недоступен'))
    }
    document.head.append(script)
  })
}

export async function initializeTelegram() {
  if (!window.Telegram?.WebApp) {
    if (!hasTelegramLaunch()) return undefined
    try {
      await loadTelegramSdk()
    } catch {
      return undefined
    }
  }
  const webApp = window.Telegram?.WebApp
  if (!webApp || (!webApp.initData && (!webApp.platform || webApp.platform === 'unknown'))) return undefined
  document.documentElement.dataset.telegram = 'true'
  const updateViewport = () => {
    const root = document.documentElement
    const safe = webApp.safeAreaInset || {}
    const content = webApp.contentSafeAreaInset || {}
    for (const [name, value] of Object.entries({
      'top': safe.top || 0,
      'right': safe.right || 0,
      'bottom': safe.bottom || 0,
      'left': safe.left || 0,
    })) root.style.setProperty('--tg-safe-area-inset-' + name, value + 'px')
    for (const [name, value] of Object.entries({
      'top': content.top || 0,
      'right': content.right || 0,
      'bottom': content.bottom || 0,
      'left': content.left || 0,
    })) root.style.setProperty('--tg-content-safe-area-inset-' + name, value + 'px')
    if (webApp.viewportHeight) root.style.setProperty('--tg-viewport-height', webApp.viewportHeight + 'px')
  }
  updateViewport()
  try {
    webApp.ready()
    webApp.expand()
    webApp.onEvent?.('viewportChanged', updateViewport)
    if (webApp.isVersionAtLeast?.('8.0')) {
      webApp.onEvent?.('safeAreaChanged', updateViewport)
      webApp.onEvent?.('contentSafeAreaChanged', updateViewport)
    }
    if (webApp.isVersionAtLeast?.('6.9')) webApp.setHeaderColor?.('#0B0D0F')
    if (webApp.isVersionAtLeast?.('6.1')) webApp.setBackgroundColor?.('#0B0D0F')
  } catch {
    // Keep the cabinet available if a Telegram client rejects a bridge call.
  }
  return webApp
}

export function telegramUserPayload(webApp: TelegramWebApp | undefined) {
  const user = webApp?.initDataUnsafe?.user
  if (!user) return {}
  return {
    telegram_user_id: user.id,
    telegram_username: user.username || '',
    telegram_first_name: user.first_name,
    telegram_last_name: user.last_name || '',
    telegram_init_data: webApp.initData,
  }
}
