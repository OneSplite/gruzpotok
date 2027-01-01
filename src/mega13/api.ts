export type Account = {
  id: string
  role: 'driver' | 'logistician'
  fullName: string
  phone: string
  phoneVerified: boolean
}

export type Vehicle = {
  id: string
  truckNumber: string
  trailerNumber: string
  vehicleType: string
  primary: boolean
}

const descriptions: Record<string,string> = {
  INVALID_PHONE: 'Проверьте номер телефона.',
  INVALID_NAME: 'Укажите ФИО.',
  INVALID_INN: 'ИНН должен содержать 10 или 12 цифр.',
  INVALID_CREDENTIALS: 'Неверный номер телефона или пароль.',
  ALREADY_EXISTS: 'Такая запись уже существует.',
  PASSWORD_LENGTH: 'Пароль должен содержать от 10 до 128 символов.',
  CONSENT_REQUIRED: 'Необходимо подтвердить согласие.',
  PHONE_CONSENT_REQUIRED: 'Подтвердите обработку номера телефона.',
  INVALID_ROUTE: 'Проверьте маршрут.',
  INVALID_DATE: 'Проверьте дату загрузки.',
  INVALID_PAYMENT: 'Проверьте способ оплаты.',
  INVALID_VEHICLES: 'Выберите транспорт.',
  INVALID_NUMBER: 'Проверьте числовые значения.',
  INVALID_DATA: 'Проверьте заполненные поля.',
  REQUIRED_FIELD: 'Заполните обязательные поля.',
  SHIPMENT_NOT_AVAILABLE: 'Груз уже принят или недоступен.',
  SHIPMENT_NOT_FOUND: 'Заявка больше недоступна.',
  VEHICLE_NOT_AVAILABLE: 'Транспорт недоступен.',
  REASON_REQUIRED: 'Укажите причину.',
  CHAT_FORBIDDEN: 'Отправка сообщений недоступна.',
  ACTION_FORBIDDEN: 'Действие недоступно.',
  AUTH_BUSY: 'Сервер занят. Повторите попытку.',
  TOO_MANY_REQUESTS: 'Слишком много попыток. Попробуйте позже.',
  CSRF_REJECTED: 'Не удалось подтвердить адрес приложения.',
  SESSION_EXPIRED: 'Сессия завершена. Войдите повторно.',
  AUTH_REQUIRED: 'Необходимо войти в аккаунт.',
}

export class ApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string) {
    super(descriptions[code] || `Ошибка сервера (${status})`)
    this.status = status
    this.code = code
  }
}

export function errorText(error: unknown) {
  if (error instanceof ApiError) return error.message
  return 'Нет связи с сервером. Повторите попытку.'
}

export async function api(path: string, body?: unknown) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 18000)

  try {
    const response = await fetch('/api' + path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      headers: body === undefined
        ? { 'Accept': 'application/json' }
        : {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          'X-GP-Request': '1',
        },
      body: body === undefined
        ? undefined
        : JSON.stringify(body),
    })

    if (!(response.headers.get('content-type') || '')
        .includes('application/json')) {
      throw new ApiError(502, 'API_UNAVAILABLE')
    }

    const data = await response.json()

    if (!response.ok || !data.ok) {
      if (response.status === 401 &&
          path !== '/auth/login' &&
          path !== '/auth/me') {
        window.dispatchEvent(new Event('gp-session-expired'))
      }

      throw new ApiError(
        response.status,
        data.error || 'REQUEST_FAILED'
      )
    }

    return data
  } finally {
    window.clearTimeout(timeout)
  }
}

export function statusText(value: string) {
  return ({
    new: 'Новый',
    accepted: 'Принят',
    in_transit: 'В пути',
    completed: 'Завершён',
    cancelled: 'Отменён',
    dispute: 'Спор',
  } as Record<string,string>)[value] || value
}
