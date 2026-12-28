export const cargoTypes = [
  'Паллетный груз',
  'Стройматериалы',
  'Продукты питания',
  'Оборудование',
  'Мебель',
  'Сборный груз',
  'Другое',
]

export const requestedVehicleTypes = [
  'Зерновоз полуприцеп',
  'Зерновоз сцепка',
  'Масловоз',
  'Тентованный фургон',
  'Изотермический фургон',
  'Трал низкорамный',
  'Полуприцеп тяжеловоз',
  'Трал',
  'Тонар',
  'Молоковоз',
  'Автоцистерна',
  'Еврофура',
]

export const vehicleTypes = requestedVehicleTypes

export const paymentMethods = ['Наличные', 'Безнал без НДС', 'Безнал с НДС']
export const charterOptions = ['Полная хартия', 'Без хартии']
const legacyCharterOptions = new Map([
  ['Требуется полная хартия', charterOptions[0]],
  ['Полная хартия не требуется', charterOptions[1]],
])

export function normalizeCharter(value) {
  return legacyCharterOptions.get(value) ?? value
}

export function splitPoint(value) {
  const [city, ...address] = value.trim().split(',')
  return { city: city.trim(), address: address.join(',').trim() }
}

export function validPhone(value) {
  return /^\+?[\d\s().-]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, ''))
}

export function freightDetails(shipment) {
  const { volume, loadingMethod, requiredVehicle, scaleLength, scaleCapacity, heightLimit, weightLimit, documents } = shipment
  const vehicleDescription = Array.isArray(requiredVehicle) ? requiredVehicle.join(', ') : requiredVehicle
  const unit = (value, suffix) => value && `${value.toLocaleString('ru-RU')} ${suffix}`
  return [
    ['Объём груза', typeof volume === 'number' ? unit(volume, 'м³') : volume],
    ['Способ погрузки', loadingMethod],
    ['Вид транспорта', vehicleDescription],
    ['Весы длинна', unit(scaleLength, 'м')],
    ['Весы тоннаж', unit(scaleCapacity, 'т')],
    ['Ограничение по высоте', unit(heightLimit, 'м')],
    ['Ограничение по весу', unit(weightLimit, 'т')],
    ['Документы водителя', normalizeCharter(documents)],
  ].filter(([, value]) => value)
}

export function normalizeCity(city) {
  return city.trim().toLocaleLowerCase('ru').replace(/ё/g, 'е')
    .replace(/^(?:(?:г|с|д|пос|пгт|п)\.\s*|(?:город|село|деревня|поселок|пгт|станица|хутор|аул)\s+)/, '')
    .replace(/\s+/g, ' ')
}

export function validCity(city) {
  const key = normalizeCity(city)
  return key.length <= 100 && /\p{L}/u.test(key) && /^[\p{L}\p{M}\p{N}.'’() ‑–-]+$/u.test(key)
}

export function sameSettlement(first, second, firstArea, secondArea) {
  if (normalizeCity(first) !== normalizeCity(second)) return false
  if (!firstArea || !secondArea) return true
  const firstParts = firstArea.split(',').map(normalizeCity).filter(Boolean)
  const secondParts = secondArea.split(',').map(normalizeCity).filter(Boolean)
  return firstParts.every(part => secondParts.includes(part)) ||
    secondParts.every(part => firstParts.includes(part))
}

export function validRoute(from, to, stops = [], { fromArea, toArea } = {}) {
  const points = [
    { name: from, area: fromArea },
    ...stops.map(name => ({ name })),
    { name: to, area: toArea },
  ]
  return points.every(({ name, area }, index) => validCity(name) &&
    !points.slice(0, index).some(point => sameSettlement(point.name, name, point.area, area)))
}

export function matchesRoute(shipment, route) {
  const points = [
    { name: shipment.from, area: shipment.fromArea },
    ...shipment.stops.map(name => ({ name })),
    { name: shipment.to, area: shipment.toArea },
  ]
  let started = false
  for (const { name, area } of points) {
    if (started && sameSettlement(name, route.to, area, route.toArea)) return true
    if (sameSettlement(name, route.from, area, route.fromArea)) started = true
  }
  return false
}

export function dateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return [year, month, day].join('-')
}

export function validPickup(date, today = dateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) return false
  const parsed = new Date(date + 'T00:00:00.000Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
}

export function parsePositiveNumber(value, max) {
  const cleaned = value.trim().replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null
  const number = Number(cleaned)
  return number > 0 && number <= max ? number : null
}

export function formatPickup(date) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(date + 'T00:00:00Z'))
}

export function formatMoney(amount) {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency', currency: 'RUB', maximumFractionDigits: 2, minimumFractionDigits: 0,
  }).format(amount)
}
