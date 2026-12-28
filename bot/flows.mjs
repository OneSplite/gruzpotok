import { randomBytes } from 'node:crypto'
import {
  cargoTypes, charterOptions, formatMoney, formatPickup, freightDetails, matchesRoute,
  parsePositiveNumber, paymentMethods, requestedVehicleTypes, splitPoint, validCity, validPhone, validPickup, validRoute, vehicleTypes,
} from '../shared/freight.mjs'

const roles = [
  [{ text: '📋 Логист', callback_data: 'role:logistician' }, { text: '🚚 Водитель', callback_data: 'role:driver' }],
]
const privacy = 'ГрузПоток хранит ID чата для уведомлений, а также указанные вами маршруты и заявки. Номер телефона логиста виден водителям, которые получают опубликованную заявку по своим маршрутам. Команда /delete удаляет ваши заявки и настройки из хранилища бота.'
const consent = [[{ text: 'Даю согласие на обработку персональных данных', callback_data: 'consent' }]]
const cancel = [[{ text: 'Отменить', callback_data: 'cancel' }]]
const prompts = {
  from: 'Пункт погрузки. Укажите город. Точный адрес можно добавить через запятую.',
  to: 'Пункт выгрузки. Укажите город. Точный адрес можно добавить через запятую.',
  price: 'Укажите цену за рейс в рублях, например 68 000.',
  paymentMethod: 'Выберите форму оплаты.',
  cargo: 'Выберите тип груза или напишите свой вариант.',
  volume: 'Укажите объём груза в кубических метрах, например 30 или 12,5.',
  loadingMethod: 'Чем грузят? Например, погрузчиком.',
  requiredVehicle: 'Какой вид транспорта нужен? Выберите вариант или напишите свой.',
  scaleLength: 'Укажите длину весов в метрах или пропустите этот шаг.',
  scaleCapacity: 'Укажите грузоподъёмность весов в тоннах или пропустите этот шаг.',
  heightLimit: 'Укажите ограничение по высоте в метрах или пропустите этот шаг.',
  weightLimit: 'Укажите ограничение по весу в тоннах или пропустите этот шаг.',
  documents: 'Выберите «Полная хартия» или «Без хартии».',
  phoneConsent: 'Номер логиста будет указан в опубликованной заявке. Подтвердите согласие на его обработку в соответствии с Политикой конфиденциальности.',
  phone: 'Укажите номер телефона логиста, например +7 900 000-00-00.',
  weight: 'Укажите вес в тоннах, например 12 или 2,5.',
  date: 'Укажите дату загрузки в формате ДД.ММ.ГГГГ.',
  stops: 'Укажите до пяти промежуточных городов через запятую в порядке следования.',
  notes: 'Добавьте комментарий к заявке, например требования к кузову. Максимум 600 символов.',
}
const shipmentSteps = Object.keys(prompts)
const shipmentChoices = { paymentMethod: paymentMethods, cargo: cargoTypes, requiredVehicle: requestedVehicleTypes, documents: charterOptions }
// Keep the button indices from Telegram messages sent before the first six choices were removed.
const shipmentChoiceOffsets = { requiredVehicle: 6 }
// Do not reinterpret buttons from the old six-option driver menu.
const driverVehicleChoiceOffset = 6
const optionalNumbers = ['scaleLength', 'scaleCapacity', 'heightLimit', 'weightLimit']
const optionalSteps = [...optionalNumbers, 'stops', 'notes']
const positiveNumbers = { price: 100000000, volume: Number.MAX_SAFE_INTEGER, weight: 1000 }

const botDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function shipmentText(shipment) {
  return [
    [shipment.from, ...shipment.stops, shipment.to].join(' → '),
    shipment.loadingAddress && `Пункт погрузки: ${shipment.from}, ${shipment.loadingAddress}`,
    shipment.unloadingAddress && `Пункт выгрузки: ${shipment.to}, ${shipment.unloadingAddress}`,
    `💳 ${formatMoney(shipment.price)}${shipment.paymentMethod ? ` · ${shipment.paymentMethod}` : ''}`,
    `📦 ${shipment.cargo} · ${shipment.weight.toLocaleString('ru-RU')} т`,
    ...freightDetails(shipment).map(([label, value]) => `${label}: ${value}`),
    shipment.phone && `Телефон логиста: ${shipment.phone}`,
    `📅 Загрузка ${formatPickup(shipment.date)} (${shipment.date.slice(0, 4)})`,
    shipment.notes ? `\n${shipment.notes}` : '',
  ].filter(Boolean).join('\n')
}

export function createFlows({ store, send, answer, webAppUrl }) {
  const appButton = webAppUrl ? [[{ text: 'Открыть веб-кабинет', web_app: { url: webAppUrl } }]] : []

  async function showRoles(chat) {
    await send(chat, ['ГрузПоток', 'Выберите раздел.', '', '📋 Логист — создать заявку на перевозку и посмотреть свои заявки.', '🚚 Водитель — указать транспорт и подписаться на грузы по пути.', ...(webAppUrl ? ['Открыть веб-кабинет — перейти к формам и спискам заявок.'] : [])].join('\n'), [...appButton, ...roles])
  }

  async function showLogistician(chat) {
    store.setDraft(chat, null)
    await send(chat, ['📋 Логист', 'Новая заявка — укажите маршрут, груз, ставку и контакты, чтобы опубликовать предложение.', 'Мои заявки — посмотреть и удалить ранее опубликованные грузы.', ...(webAppUrl ? ['Открыть веб-кабинет — заполнить заявку через форму.'] : []), 'Водитель — перейти к поиску грузов по маршруту.'].join('\n\n'), [
      [{ text: 'Новая заявка', callback_data: 'shipment:new' }],
      [{ text: 'Мои заявки', callback_data: 'shipment:list' }],
      ...appButton, ...roles,
    ])
  }

  async function showDriver(chat) {
    store.setDraft(chat, null)
    const vehicle = store.vehicleType(chat)
    await send(chat, [`🚚 Водитель\nВид транспорта: ${vehicle ?? 'не указан'}`, 'Выбрать или изменить вид транспорта — сохранить тип вашего автомобиля.', 'Добавить маршрут — указать направление и получать новые подходящие заявки.', 'Мои маршруты — посмотреть подписки и удалить ненужные направления.', ...(webAppUrl ? ['Открыть веб-кабинет — перейти к регистрации и списку грузов.'] : []), 'Логист — перейти к публикации грузов.'].join('\n\n'), [
      [{ text: vehicle ? 'Изменить вид транспорта' : 'Выбрать вид транспорта', callback_data: 'vehicle:menu' }],
      [{ text: 'Добавить маршрут', callback_data: 'route:new' }],
      [{ text: 'Мои маршруты', callback_data: 'route:list' }],
      ...appButton, ...roles,
    ])
  }

  async function prompt(chat, step) {
    const choices = shipmentChoices[step] ?? []
    const offset = shipmentChoiceOffsets[step] ?? 0
    const buttons = choices.map((value, index) => [{ text: value, callback_data: `shipment:choice:${step}:${index + offset}` }])
    if (optionalSteps.includes(step)) buttons.push([{ text: 'Пропустить', callback_data: `skip:${step}` }])
    if (step === 'phoneConsent') buttons.push(
      [{ text: 'Даю согласие на обработку номера', callback_data: 'shipment:phoneConsent' }],
      [{ text: 'Политика конфиденциальности', callback_data: 'shipment:privacy' }],
    )
    await send(chat, prompts[step], [...buttons, ...cancel])
  }

  async function confirm(chat, draft) {
    const confirmation = randomBytes(8).toString('hex')
    store.setDraft(chat, { ...draft, step: 'confirm', confirmation })
    await send(chat, `Проверьте заявку перед публикацией.\n\n${shipmentText(draft.values)}`, [
      [{ text: 'Опубликовать', callback_data: `publish:${confirmation}` }],
      ...cancel,
    ])
  }

  async function listRoutes(chat) {
    const routes = store.listRoutes(chat)
    const keyboard = [
      ...routes.map(route => [{
        text: `Удалить · ${route.from} → ${route.to}`.slice(0, 85),
        callback_data: `route:remove:${route.id}`,
      }]),
      [{ text: 'Добавить маршрут', callback_data: 'route:new' }],
      ...roles,
    ]
    const list = routes.map(route => `• ${route.from} → ${route.to}`).join('\n')
    await send(chat, list ? `Мои маршруты\n\n${list}` : 'У вас пока нет подписок.', keyboard)
  }

  async function nextShipment(chat, draft, input) {
    const { step, values } = draft
    const restartStep = message => send(chat, message, cancel)
    const advance = (value, extra) => continueShipment(chat, { ...draft, values: { ...values, [step]: value, ...extra } })

    if (step === 'from' || step === 'to') {
      const { city, address } = splitPoint(input)
      if (input.length > 250 || !validCity(city)) return prompt(chat, step)
      if (step === 'to' && !validRoute(values.from, city)) return restartStep('Город выгрузки должен отличаться от города погрузки.')
      return advance(city, { [step === 'from' ? 'loadingAddress' : 'unloadingAddress']: address })
    }
    if (step === 'stops') {
      const stops = input ? input.split(',').map(city => city.trim()) : []
      if (stops.length > 5 || !validRoute(values.from, values.to, stops)) {
        return send(chat, 'Укажите до пяти разных городов через запятую.', [[{ text: 'Пропустить', callback_data: 'skip:stops' }], ...cancel])
      }
      return advance(stops)
    }
    if (step === 'paymentMethod' || step === 'documents') {
      const choice = shipmentChoices[step].find(value => value.toLowerCase() === input.toLowerCase())
      return choice ? advance(choice) : prompt(chat, step)
    }
    if (['cargo', 'loadingMethod', 'requiredVehicle'].includes(step)) {
      if (!input || input.length > 120) return prompt(chat, step)
      return advance(input)
    }
    if (Object.hasOwn(positiveNumbers, step) || optionalNumbers.includes(step)) {
      if (!input && optionalNumbers.includes(step)) return advance(null)
      const max = positiveNumbers[step] ?? Number.MAX_SAFE_INTEGER
      const value = parsePositiveNumber(input, max)
      if (value === null) {
        await send(chat, 'Введите положительное число с точностью до двух знаков после запятой.')
        return prompt(chat, step)
      }
      return advance(value)
    }
    if (step === 'phoneConsent') return prompt(chat, step)
    if (step === 'phone') {
      if (input.length > 25 || !validPhone(input)) return prompt(chat, step)
      return advance(input)
    }
    if (step === 'date') {
      const parts = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(input)
      const value = parts ? [parts[3], parts[2], parts[1]].join('-') : input
      if (!validPickup(value, botDate.format())) return restartStep('Укажите дату загрузки начиная с сегодня в формате ДД.ММ.ГГГГ.')
      return advance(value)
    }
    if (step === 'notes') {
      if (input.length > 600) return prompt(chat, 'notes')
      return advance(input)
    }
    return send(chat, 'Используйте кнопку «Опубликовать» под заявкой.', [[
      { text: 'Опубликовать', callback_data: `publish:${draft.confirmation}` },
    ], ...cancel])
  }

  async function continueShipment(chat, draft) {
    const step = shipmentSteps.find(field => !Object.hasOwn(draft.values, field))
    if (!step) return confirm(chat, draft)
    store.setDraft(chat, { version: 2, mode: 'shipment', step, values: draft.values })
    return prompt(chat, step)
  }

  async function nextRoute(chat, draft, input) {
    if (draft.step === 'from') {
      if (!validCity(input)) return send(chat, 'Напишите название города отправления.', cancel)
      store.setDraft(chat, { ...draft, step: 'to', values: { from: input } })
      return send(chat, 'В какой город вы едете?', cancel)
    }
    if (!validRoute(draft.values.from, input)) return send(chat, 'Укажите другой город назначения.', cancel)
    const added = store.addRoute(chat, { from: draft.values.from, to: input })
    store.setDraft(chat, null)
    await send(chat, added ? 'Уведомления по маршруту включены.' : 'Этот маршрут уже есть в ваших подписках.', [
      [{ text: 'Мои маршруты', callback_data: 'route:list' }],
      ...roles,
    ])
  }

  async function callback(chat, data) {
    if (data === 'role:logistician') return showLogistician(chat)
    if (data === 'role:driver') return showDriver(chat)
    if (data === 'vehicle:menu') {
      const vehicle = store.vehicleType(chat)
      return send(chat, 'Выберите вид транспорта.', [
        ...vehicleTypes.map((type, index) => [{ text: type === vehicle ? `✓ ${type}` : type, callback_data: `vehicle:set:${index + driverVehicleChoiceOffset}` }]),
        ...(vehicle ? [[{ text: 'Не указывать', callback_data: 'vehicle:clear' }]] : []),
        [{ text: 'Назад', callback_data: 'role:driver' }],
      ])
    }
    if (/^vehicle:set:\d+$/.test(data)) {
      const vehicle = vehicleTypes[Number(data.slice('vehicle:set:'.length)) - driverVehicleChoiceOffset]
      if (!vehicle) return callback(chat, 'vehicle:menu')
      store.setVehicleType(chat, vehicle)
      return showDriver(chat)
    }
    if (data === 'vehicle:clear') {
      store.clearVehicleType(chat)
      return showDriver(chat)
    }
    if (data === 'cancel') {
      store.setDraft(chat, null)
      return showRoles(chat)
    }
    if (data === 'shipment:new') {
      return continueShipment(chat, { mode: 'shipment', values: {} })
    }
    const list = /^shipment:list(?::(\d+))?$/.exec(data)
    if (list) {
      const offset = Number(list[1] ?? 0)
      if (!Number.isSafeInteger(offset)) return
      const shipments = store.listShipments(chat, 6, offset)
      if (!shipments.length) {
        if (offset) return callback(chat, 'shipment:list')
        return send(chat, 'У вас пока нет опубликованных заявок.', [[{ text: 'Новая заявка', callback_data: 'shipment:new' }], ...roles])
      }
      for (const shipment of shipments.slice(0, 5)) {
        await send(chat, shipmentText(shipment), [[{ text: '🗑 Удалить заявку', callback_data: `shipment:remove:${shipment.id}` }]])
      }
      const navigation = []
      if (offset) navigation.push({ text: '← Предыдущие', callback_data: `shipment:list:${Math.max(0, offset - 5)}` })
      if (shipments.length > 5) navigation.push({ text: 'Следующие →', callback_data: `shipment:list:${offset + 5}` })
      return send(chat, 'Управление заявками', [...(navigation.length ? [navigation] : []), [{ text: 'Назад', callback_data: 'role:logistician' }]])
    }
    const remove = /^shipment:(remove|confirmRemove):(\d+)$/.exec(data)
    if (remove) {
      const id = Number(remove[2])
      if (!Number.isSafeInteger(id)) return
      const back = [[{ text: 'Мои заявки', callback_data: 'shipment:list' }], ...roles]
      if (remove[1] === 'remove') {
        const shipment = store.getShipment(chat, id)
        if (!shipment) return send(chat, 'Заявка уже удалена или недоступна.', back)
        return send(chat, `Удалить заявку?\n\n${shipmentText(shipment)}\n\nНовые уведомления по этой заявке больше отправляться не будут.`, [
          [{ text: '🗑 Удалить заявку', callback_data: `shipment:confirmRemove:${id}` }],
          [{ text: 'Отмена', callback_data: 'shipment:list' }],
        ])
      }
      const removed = store.removeShipment(chat, id)
      return send(chat, removed ? 'Заявка удалена.' : 'Заявка уже удалена или недоступна.', back)
    }
    if (data === 'route:new') {
      if (store.listRoutes(chat).length >= 20) return send(chat, 'У вас уже 20 маршрутов. Удалите один, чтобы добавить новый.', [
        [{ text: 'Мои маршруты', callback_data: 'route:list' }],
        ...roles,
      ])
      store.setDraft(chat, { mode: 'route', step: 'from', values: {} })
      return send(chat, 'Из какого города вы обычно выезжаете?', cancel)
    }
    if (data === 'route:list') return listRoutes(chat)
    if (/^route:remove:\d+$/.test(data)) {
      store.removeRoute(chat, Number(data.split(':')[2]))
      return listRoutes(chat)
    }

    const draft = store.draft(chat)
    if (draft?.mode !== 'shipment') return
    if (draft.version !== 2) return continueShipment(chat, draft)
    if (data === `skip:${draft.step}` && optionalSteps.includes(draft.step)) {
      return nextShipment(chat, draft, '')
    }
    const choice = /^shipment:choice:(\w+):(\d+)$/.exec(data)
    if (choice && choice[1] === draft.step) {
      const index = Number(choice[2]) - (shipmentChoiceOffsets[draft.step] ?? 0)
      const value = shipmentChoices[draft.step]?.[index]
      if (value) return nextShipment(chat, draft, value)
      if (draft.step === 'requiredVehicle') return prompt(chat, draft.step)
    }
    if (draft.step === 'phoneConsent') {
      if (data === 'shipment:privacy') {
        await send(chat, privacy)
        return prompt(chat, draft.step)
      }
      if (data === 'shipment:phoneConsent') return continueShipment(chat, { ...draft, values: { ...draft.values, phoneConsent: true } })
    }
    if (data === `publish:${draft.confirmation}` && draft.step === 'confirm') {
      if (!validPickup(draft.values.date, botDate.format())) {
        store.setDraft(chat, { ...draft, step: 'date' })
        return send(chat, 'Дата загрузки уже прошла. Введите новую дату в формате ДД.ММ.ГГГГ.', cancel)
      }
      if (store.publish(chat, { ...draft.values, confirmation: draft.confirmation })) {
        await send(chat, 'Заявка опубликована.', [
          [{ text: 'Мои заявки', callback_data: 'shipment:list' }],
          ...roles,
        ])
      }
    }
  }

  async function handleUpdate(update) {
    const query = update.callback_query
    const message = query?.message ?? update.message
    if (query) await answer(query.id).catch(() => {})
    if (message?.chat.type !== 'private') return
    const chat = message.chat.id
    const value = update.message?.text?.trim() ?? ''
    const command = value.split(/\s/)[0].split('@')[0]

    if (command === '/privacy') return send(chat, privacy)
    if (command === '/delete') {
      store.erase(chat)
      return send(chat, 'Ваши заявки, маршруты и настройки удалены. Для повторного подключения используйте /start.')
    }
    if (query?.data === 'consent') {
      store.accept(chat)
      return showRoles(chat)
    }
    if (!store.hasConsent(chat)) return send(chat, `Добро пожаловать в ГрузПоток.\n\n${privacy}`, consent)
    if (command === '/start' || command === '/menu' || command === '/cancel') {
      store.setDraft(chat, null)
      return showRoles(chat)
    }
    if (query?.data) return callback(chat, query.data)
    if (!value) return
    const draft = store.draft(chat)
    if (draft?.mode === 'shipment') {
      if (draft.version !== 2) return continueShipment(chat, draft)
      return nextShipment(chat, draft, value)
    }
    if (draft?.mode === 'route') return nextRoute(chat, draft, value)
    return showRoles(chat)
  }

  async function deliver(item) {
    if (!store.hasPendingDelivery(item)) return
    const shipment = JSON.parse(item.payload)
    const match = store.listRoutes(item.chat_id).some(route => matchesRoute(shipment, route))
    if (match && validPickup(shipment.date, botDate.format())) {
      await send(item.chat_id, `🔔 Новая заявка по вашему маршруту\n\n${shipmentText(shipment)}`)
    }
  }

  return { handleUpdate, deliver }
}
