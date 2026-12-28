import {
  charterOptions, dateKey, normalizeCharter, parsePositiveNumber, paymentMethods, requestedVehicleTypes, splitPoint,
  validCity, validPhone, validPickup, validRoute, vehicleTypes,
} from '../../shared/freight.mjs'
import type { Route, Shipment } from '../../shared/freight.mjs'
import type { SettlementInput } from './settlements'
import { calculateRouteDistance } from './distance'

export const shipmentKey = 'gruzpotok.shipments.v1'
export const subscriptionKey = 'gruzpotok.subscriptions.v1'
export const readKey = 'gruzpotok.read-notifications.v1'
export const vehicleKey = 'gruzpotok.driver.vehicle.v1'
export const requestDraftKey = 'gruzpotok.request.draft.v1'
export const routeDraftKey = 'gruzpotok.route.draft.v1'

export function readVehicleType() {
  try {
    const vehicle = localStorage.getItem(vehicleKey) ?? ''
    return vehicleTypes.includes(vehicle) ? vehicle : ''
  } catch {
    return ''
  }
}

export function writeVehicleType(vehicle: string) {
  try {
    localStorage.setItem(vehicleKey, vehicle)
  } catch {
    // The current session still works if storage access is disabled.
  }
}

export interface Subscription extends Route {
  id: string
  createdAt: number
}

export interface FreightForm {
  from: SettlementInput
  to: SettlementInput
  distance: string
  stops: string
  price: string
  paymentMethod: string
  cargo: string
  volume: string
  loadingMethod: string
  requiredVehicle: string[]
  customVehicle: string | null
  scaleLength: string
  scaleCapacity: string
  heightLimit: string
  weightLimit: string
  documents: string
  phone: string
  phoneConsent: boolean
  weight: string
  date: string
  notes: string
  honeypot: string
}

export const emptyForm: FreightForm = {
  from: { text: '' }, to: { text: '' }, price: '', paymentMethod: '', cargo: '', volume: '', loadingMethod: '',
  requiredVehicle: [], customVehicle: null,
  scaleLength: '', scaleCapacity: '', heightLimit: '', weightLimit: '', documents: '', phone: '', phoneConsent: false,
  weight: '', date: '', distance: '', stops: '', notes: '', honeypot: '',
}

export const fieldOrder = [
  'from', 'to', 'stops', 'distance', 'date', 'price', 'paymentMethod', 'cargo', 'weight', 'volume', 'loadingMethod', 'requiredVehicle',
  'customVehicle', 'scaleLength', 'scaleCapacity', 'heightLimit', 'weightLimit', 'documents', 'notes', 'phone', 'phoneConsent',
] as const
export type Field = typeof fieldOrder[number]
export type Errors = Partial<Record<Field, string>>

type RouteDraft = Pick<FreightForm, 'from' | 'to'>
type RequestDraft = Omit<FreightForm, 'phone' | 'phoneConsent' | 'honeypot'>

function storedDraft(key: string): Record<string, unknown> {
  try {
    const draft: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (draft && typeof draft === 'object' && !Array.isArray(draft)) return draft as Record<string, unknown>
  } catch {
    // The form still works when browser storage is unavailable.
  }
  return {}
}

function draftPoint(value: unknown): SettlementInput {
  if (value && typeof value === 'object' && 'text' in value && typeof value.text === 'string') {
    return { text: value.text, area: 'area' in value && typeof value.area === 'string' ? value.area : undefined }
  }
  return { text: '' }
}

export function readRouteDraft(): RouteDraft {
  const draft = storedDraft(routeDraftKey)
  return { from: draftPoint(draft.from), to: draftPoint(draft.to) }
}

function vehicleFields(value: unknown): Pick<FreightForm, 'requiredVehicle' | 'customVehicle'> {
  const values = Array.isArray(value) ? value : [value]
  const vehicles = [...new Set(values.flatMap(item => typeof item === 'string' && item.trim() ? [item.trim()] : []))]
  const custom = vehicles.filter(vehicle => !requestedVehicleTypes.includes(vehicle))
  return {
    requiredVehicle: vehicles.filter(vehicle => requestedVehicleTypes.includes(vehicle)),
    customVehicle: custom.length ? custom.join(', ') : null,
  }
}

export function readRequestDraft(): FreightForm {
  const draft = storedDraft(requestDraftKey)
  const form = { ...emptyForm, from: draftPoint(draft.from), to: draftPoint(draft.to), ...vehicleFields(draft.requiredVehicle) }
  for (const field of fieldOrder) {
    const value = draft[field]
    if (field !== 'from' && field !== 'to' && field !== 'phone' && field !== 'phoneConsent' &&
        field !== 'requiredVehicle' && typeof value === 'string') {
      form[field] = value
    }
  }
  return form
}

export function saveRequestDraft({ phone, phoneConsent, honeypot, ...draft }: FreightForm) {
  writeDraft(requestDraftKey, draft)
}

export function writeDraft(key: string, draft: RequestDraft | RouteDraft) {
  try {
    sessionStorage.setItem(key, JSON.stringify(draft))
  } catch {
    // The form still works when browser storage is unavailable.
  }
}

function pointFromShipment(city: string, address?: string, area?: string): SettlementInput {
  return { text: address ? `${city}, ${address}` : city, area }
}

export function fillRequest(form: FreightForm, shipment: Shipment): FreightForm {
  const documents = normalizeCharter(shipment.documents ?? '')
  const paymentMethod = shipment.paymentMethod ?? ''
  const phone = form.phone.trim() ? form.phone : shipment.phone ?? ''
  const vehicles = form.requiredVehicle.length || form.customVehicle !== null ? form : vehicleFields(shipment.requiredVehicle)
  const templateFrom = pointFromShipment(shipment.from, shipment.loadingAddress, shipment.fromArea)
  const templateTo = pointFromShipment(shipment.to, shipment.unloadingAddress, shipment.toArea)
  const templateStops = shipment.stops.join(', ')
  const from = form.from.text.trim() ? form.from : templateFrom
  const to = form.to.text.trim() ? form.to : templateTo
  const stops = form.stops.trim() ? form.stops : templateStops
  const matchesTemplate = from.text === templateFrom.text && from.area === templateFrom.area &&
    to.text === templateTo.text && to.area === templateTo.area && stops === templateStops
  const estimate = () => calculateRouteDistance(from.text, to.text, stops)
  const distance = form.distance.trim() ? form.distance : String((matchesTemplate ? shipment.distanceKm ?? estimate() : estimate()) ?? '')
  return {
    ...form,
    from, to, stops, distance,
    date: form.date || (validPickup(shipment.date) ? shipment.date : ''),
    price: form.price.trim() ? form.price : String(shipment.price),
    paymentMethod: form.paymentMethod || (paymentMethods.includes(paymentMethod) ? paymentMethod : ''),
    cargo: form.cargo.trim() ? form.cargo : shipment.cargo,
    volume: form.volume.trim() ? form.volume : String(shipment.volume ?? ''),
    loadingMethod: form.loadingMethod.trim() ? form.loadingMethod : shipment.loadingMethod ?? '',
    requiredVehicle: vehicles.requiredVehicle,
    customVehicle: vehicles.customVehicle,
    scaleLength: form.scaleLength.trim() ? form.scaleLength : String(shipment.scaleLength ?? ''),
    scaleCapacity: form.scaleCapacity.trim() ? form.scaleCapacity : String(shipment.scaleCapacity ?? ''),
    heightLimit: form.heightLimit.trim() ? form.heightLimit : String(shipment.heightLimit ?? ''),
    weightLimit: form.weightLimit.trim() ? form.weightLimit : String(shipment.weightLimit ?? ''),
    documents: form.documents || (charterOptions.includes(documents) ? documents : ''),
    weight: form.weight.trim() ? form.weight : String(shipment.weight),
    notes: form.notes.trim() ? form.notes : shipment.notes,
    phone,
    phoneConsent: phone === form.phone && form.phoneConsent,
  }
}

export function validateShipment(form: FreightForm) {
  const { city: from, address: loadingAddress } = splitPoint(form.from.text)
  const { city: to, address: unloadingAddress } = splitPoint(form.to.text)
  const areas = { fromArea: form.from.area, toArea: form.to.area }
  const stops = form.stops.split(',').map(city => city.trim()).filter(Boolean)
  const cargo = form.cargo.trim()
  const loadingMethod = form.loadingMethod.trim()
  const customVehicle = form.customVehicle?.trim()
  const requiredVehicle = customVehicle ? [...new Set([...form.requiredVehicle, customVehicle])] : form.requiredVehicle
  const phone = form.phone.trim()
  const weight = parsePositiveNumber(form.weight, 1000)
  const price = parsePositiveNumber(form.price, 100000000)
  const distanceKm = parseDistance(form.distance)
  const volume = form.volume.trim()
  const errors: Errors = {}
  if (!validCity(from)) errors.from = 'Укажите населённый пункт погрузки.'
  if (!validCity(to)) errors.to = 'Укажите населённый пункт выгрузки.'
  if (!errors.from && !errors.to && !validRoute(from, to, [], areas)) errors.to = 'Укажите разные пункты погрузки и выгрузки.'
  if (stops.length > 5 || stops.some(city => !validCity(city)) ||
      (stops.length && !errors.from && !errors.to && !validRoute(from, to, stops, areas))) {
    errors.stops = 'Укажите до пяти разных населённых пунктов, без пунктов погрузки и выгрузки.'
  }
  if (form.distance.trim() && distanceKm === undefined) errors.distance = 'Укажите целое расстояние от 1 до 100 000 км.'
  if (!cargo) errors.cargo = 'Укажите тип груза.'
  if (!volume) errors.volume = 'Укажите объём груза.'
  if (!loadingMethod) errors.loadingMethod = 'Укажите, чем будут грузить.'
  if (!requiredVehicle.length && form.customVehicle === null) errors.requiredVehicle = 'Выберите хотя бы один вид транспорта.'
  if (form.customVehicle !== null && !customVehicle) errors.customVehicle = 'Укажите свой вид транспорта.'
  const dimensions: Partial<Record<'scaleLength' | 'scaleCapacity' | 'heightLimit' | 'weightLimit', number>> = {}
  for (const field of ['scaleLength', 'scaleCapacity', 'heightLimit', 'weightLimit'] as const) {
    if (!form[field].trim()) continue
    const value = parsePositiveNumber(form[field], Number.MAX_SAFE_INTEGER)
    if (value === null) errors[field] = 'Укажите положительное число, до двух знаков после запятой.'
    else dimensions[field] = value
  }
  if (!charterOptions.includes(form.documents)) errors.documents = 'Выберите «Полная хартия» или «Без хартии».'
  if (!validPhone(phone)) errors.phone = 'Укажите номер телефона с кодом города или оператора.'
  if (!form.phoneConsent) errors.phoneConsent = 'Подтвердите согласие на обработку номера телефона.'
  if (weight === null) errors.weight = 'Укажите вес от 0,01 до 1 000 т.'
  if (!validPickup(form.date)) errors.date = 'Укажите дату загрузки, начиная с сегодня.'
  if (price === null) errors.price = 'Укажите ставку от 0,01 до 100 000 000 ₽.'
  if (!paymentMethods.includes(form.paymentMethod)) errors.paymentMethod = 'Выберите форму оплаты.'
  return {
    errors,
    shipment: {
      from, to, ...areas, loadingAddress, unloadingAddress, price: price ?? 0, paymentMethod: form.paymentMethod,
      cargo, volume, loadingMethod, requiredVehicle, ...dimensions, documents: form.documents, phone,
      weight: weight ?? 0, date: form.date, stops, distanceKm, notes: form.notes.trim(),
    },
  }
}

function parseDistance(value: string) {
  const cleaned = value.trim().replace(/[\s\u00a0\u202f]/g, '')
  if (!/^\d+$/.test(cleaned)) return undefined
  const distance = Number(cleaned)
  return Number.isInteger(distance) && distance > 0 && distance <= 100000 ? distance : undefined
}

function inDays(days: number) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return dateKey(date)
}

export const demoShipments: Shipment[] = [
  { id: 'demo-1', from: 'Москва', to: 'Казань', stops: ['Владимир'], cargo: 'Паллетный груз', weight: 12, date: inDays(2), price: 68000, notes: '', createdAt: 0, demo: true },
  { id: 'demo-2', from: 'Санкт-Петербург', to: 'Москва', stops: [], cargo: 'Стройматериалы', weight: 20, date: inDays(3), price: 85000, notes: '', createdAt: 0, demo: true },
  { id: 'demo-3', from: 'Екатеринбург', to: 'Тюмень', stops: [], cargo: 'Оборудование', weight: 8, date: inDays(4), price: 42000, notes: '', createdAt: 0, demo: true },
]

export const demoRequest: Shipment = {
  ...demoShipments[0], distanceKm: 820, paymentMethod: paymentMethods[1], volume: '30 м³',
  loadingMethod: 'Вилочным погрузчиком', requiredVehicle: 'Штора', scaleLength: 18, scaleCapacity: 60,
  heightLimit: 4, weightLimit: 40, documents: charterOptions[1], notes: 'Погрузка с 09:00 до 17:00.',
}

type StoredLists = {
  [shipmentKey]: Shipment
  [subscriptionKey]: Subscription
  [readKey]: string
}

function storedRecord(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function storedText(value: unknown) {
  return typeof value === 'string' ? value : undefined
}

function storedNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function storedStrings(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined
}

function restoreRoute(record: Record<string, unknown>): Subscription | undefined {
  const { id, from, to } = record
  if (typeof id !== 'string' || !id || typeof from !== 'string' || typeof to !== 'string' || !from || !to) return
  return { id, from, to, fromArea: storedText(record.fromArea), toArea: storedText(record.toArea), createdAt: storedNumber(record.createdAt) ?? 0 }
}

const restoreListItem: { [K in keyof StoredLists]: (value: unknown) => StoredLists[K] | undefined } = {
  [shipmentKey]: value => {
    const record = storedRecord(value)
    if (!record) return
    const route = restoreRoute(record)
    const { cargo, date } = record
    const weight = storedNumber(record.weight)
    const price = storedNumber(record.price)
    if (!route || typeof cargo !== 'string' || typeof date !== 'string' || !validPickup(date, '0000-01-01') ||
        weight === undefined || price === undefined) return
    return {
      ...route, cargo, date, weight, price, stops: storedStrings(record.stops) ?? [], notes: storedText(record.notes) ?? '',
      loadingAddress: storedText(record.loadingAddress), unloadingAddress: storedText(record.unloadingAddress),
      distanceKm: storedNumber(record.distanceKm), volume: storedText(record.volume) ?? storedNumber(record.volume),
      loadingMethod: storedText(record.loadingMethod), requiredVehicle: storedText(record.requiredVehicle) ?? storedStrings(record.requiredVehicle),
      scaleLength: storedNumber(record.scaleLength), scaleCapacity: storedNumber(record.scaleCapacity),
      heightLimit: storedNumber(record.heightLimit), weightLimit: storedNumber(record.weightLimit),
      documents: storedText(record.documents), phone: storedText(record.phone), paymentMethod: storedText(record.paymentMethod),
      demo: record.demo === true,
    }
  },
  [subscriptionKey]: value => {
    const record = storedRecord(value)
    return record ? restoreRoute(record) : undefined
  },
  [readKey]: storedText,
}

const sessionLists = new Map<keyof StoredLists, StoredLists[keyof StoredLists][]>()

export function readList<K extends keyof StoredLists>(key: K, fallback: StoredLists[K][] = []): StoredLists[K][] {
  const inMemory = sessionLists.get(key)
  if (inMemory) return inMemory as StoredLists[K][]
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(value)) return fallback
    const items: StoredLists[K][] = []
    for (const entry of value) {
      const item = restoreListItem[key](entry)
      if (item !== undefined) items.push(item)
    }
    return items
  } catch {
    return fallback
  }
}

export function writeList<K extends keyof StoredLists>(key: K, values: StoredLists[K][]) {
  try {
    localStorage.setItem(key, JSON.stringify(values))
    sessionLists.delete(key)
    return true
  } catch {
    sessionLists.set(key, values)
    return false
  }
}

export function makeId() {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `freight-${Date.now()}-${Math.random().toString(36).slice(2)}`
}
