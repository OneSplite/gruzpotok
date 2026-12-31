import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import {
  ArrowLeftRight, ArrowRight, ArrowUpRight, Bell, BellRing, CalendarDays, Check, ChevronDown,
  Circle, ClipboardList, Clock3, Crosshair, MapPin, Package, Plus, Route as RouteIcon,
  Send, Trash2, Truck, UserRound, WandSparkles, Weight, X, Zap,
} from 'lucide-react'
import {
  charterOptions, dateKey, formatMoney, formatPickup, freightDetails, matchesRoute,
  paymentMethods, requestedVehicleTypes, sameSettlement, validPhone, validPickup, validRoute, vehicleTypes,
} from '../shared/freight.mjs'
import type { Shipment } from '../shared/freight.mjs'
import { CLODEX_DATA_URL, submitClodexForm } from './lib/clodexData'
import { SettlementAutocomplete } from './SettlementAutocomplete'
import { RouteMap } from './RouteMap'
import { BottomNav } from './BottomNav'
import './route-map.css'
import { twoGisSuggestionsEnabled, type SettlementInput } from './lib/settlements'
import { calculateRouteDistance } from './lib/distance'
import { hasTelegramLaunch, telegramUserPayload, type TelegramUser, type TelegramWebApp } from './lib/telegram'
import {
  demoRequest, demoShipments, emptyForm, fieldOrder, fillRequest, makeId, readKey, readList, readRequestDraft,
  readRouteDraft, readVehicleType, routeDraftKey, saveRequestDraft, shipmentKey, subscriptionKey, validateShipment,
  vehicleKey, writeDraft, writeList, writeVehicleType,
} from './lib/freight'
import type { Errors, Field, FreightForm } from './lib/freight'

type Role = 'logistician' | 'driver'
type Modal = { kind: 'privacy' } | { kind: 'shipment' | 'deleteShipment'; shipment: Shipment }
const driverVehicleOptions = ['', ...vehicleTypes]
const customVehicleOption = 'Другой вид транспорта'
const requestVehicleOptions = [...requestedVehicleTypes, customVehicleOption]
const driverRegistrationKey = 'gruzpotok.driver.registration.v1'
const driverRegistrationFields = [
  { name: 'fullName', label: 'Фамилия, имя, отчество', autoComplete: 'name', maxLength: 160 },
  { name: 'truckNumber', label: 'Номер тягача', autoComplete: 'off', maxLength: 24 },
  { name: 'trailerNumber', label: 'Номер прицепа', autoComplete: 'off', maxLength: 24 },
  { name: 'inn', label: 'ИНН', autoComplete: 'off', maxLength: 12 },
  { name: 'phone', label: 'Номер телефона', autoComplete: 'tel', maxLength: 25 },
] as const
type DriverField = (typeof driverRegistrationFields)[number]['name']
type DriverDetails = Record<DriverField, string>
const emptyDriverDetails: DriverDetails = { fullName: '', truckNumber: '', trailerNumber: '', inn: '', phone: '' }

function readPageRole(): Role {
  const query = new URLSearchParams(window.location.search)
  return window.location.hash === '#driver' || query.get('role') === 'driver' ? 'driver' : 'logistician'
}

function fieldDescription(id: string, error?: string) {
  return error ? `${id}-error` : undefined
}

function Label({ id, children, error, className = '', required = true, control }: {
  id: string
  children: ReactNode
  error?: string
  className?: string
  required?: boolean
  control: ReactNode
}) {
  return (
    <div className={`field ${className}`}>
      <label id={`${id}-label`} htmlFor={id}>{children}{required && <span className="field-star" aria-hidden="true"> *</span>}</label>
      {control}
      {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
    </div>
  )
}

function DriverRegistration({ telegramUser, onOpenPrivacy, onSaved }: {
  telegramUser?: TelegramUser
  onOpenPrivacy: () => void
  onSaved: (message: string) => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const busy = useRef(false)
  const [details, setDetails] = useState(emptyDriverDetails)
  const [consent, setConsent] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<DriverField | 'consent', string>>>({})
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const savedDetails = useRef<DriverDetails | null>(null)
  const storageKey = telegramUser ? `${driverRegistrationKey}.${telegramUser.id}` : driverRegistrationKey

  function openRegistration() {
    const prefilled = { ...emptyDriverDetails, ...savedDetails.current }
    try {
      const saved: Partial<DriverDetails> | null = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      for (const { name, maxLength } of driverRegistrationFields) {
        const value = saved?.[name]
        if (typeof value === 'string') prefilled[name] = value.slice(0, maxLength)
      }
    } catch {
      // The form remains available if browser storage cannot be read.
    }
    const telegramName = [telegramUser?.last_name, telegramUser?.first_name].filter(Boolean).join(' ')
    setDetails({ ...prefilled, fullName: prefilled.fullName || telegramName })
    setConsent(false)
    setErrors({})
    setSaveError('')
    dialogRef.current?.showModal()
  }

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current) return
    const form = event.currentTarget
    const formData = new FormData(form)
    const honeypot = formData.get('_gotcha')
    if (honeypot) return

    const values = { ...emptyDriverDetails }
    for (const { name } of driverRegistrationFields) {
      values[name] = String(formData.get(name) ?? '').trim()
    }
    setDetails(values)
    const nextErrors: typeof errors = {}
    if (!/\p{L}/u.test(values.fullName)) nextErrors.fullName = 'Укажите фамилию, имя и отчество при наличии.'
    if (!values.truckNumber) nextErrors.truckNumber = 'Укажите номер тягача.'
    if (!values.trailerNumber) nextErrors.trailerNumber = 'Укажите номер прицепа.'
    if (!/^(?:\d{10}|\d{12})$/.test(values.inn)) nextErrors.inn = 'ИНН должен содержать 10 или 12 цифр.'
    if (!validPhone(values.phone)) nextErrors.phone = 'Укажите номер телефона с кодом города или оператора.'
    if (!consent) nextErrors.consent = 'Подтвердите согласие на обработку персональных данных.'
    setErrors(nextErrors)
    setSaveError('')
    const firstError = Object.keys(nextErrors)[0]
    if (firstError) {
      form.querySelector<HTMLElement>(`#driver-registration-${firstError}`)?.focus()
      return
    }

    busy.current = true
    setSaving(true)
    const registration = { ...values, consent, consentAt: new Date().toISOString() }
    try {
      if (CLODEX_DATA_URL) {
        await submitClodexForm('leads', { type: 'driver_registration', ...registration, _gotcha: honeypot })
      }
      try {
        localStorage.setItem(storageKey, JSON.stringify(registration))
      } catch (error) {
        if (!CLODEX_DATA_URL) throw error
      }
      savedDetails.current = values
      dialogRef.current?.close()
      setDetails(emptyDriverDetails)
      setConsent(false)
      onSaved(CLODEX_DATA_URL ? 'Анкета водителя отправлена.' : 'Анкета водителя сохранена в этом браузере.')
    } catch {
      setSaveError(CLODEX_DATA_URL
        ? 'Не удалось отправить анкету. Попробуйте ещё раз.'
        : 'Не удалось сохранить анкету. Проверьте настройки хранения данных в браузере.')
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  return <>
    <div className="driver-registration-entry">
      <button type="button" className="driver-registration-button" aria-haspopup="dialog" aria-controls="driver-registration"
        onClick={openRegistration}>
        <UserRound size={18} aria-hidden="true" /> Регистрация водителя <ArrowRight size={17} aria-hidden="true" />
      </button>
    </div>
    <dialog id="driver-registration" ref={dialogRef} className="dialog" aria-labelledby="driver-registration-title"
      onCancel={event => { if (busy.current) event.preventDefault() }}
      onClick={event => { if (event.target === event.currentTarget && !busy.current) dialogRef.current?.close() }}>
      <div className="dialog-body">
        <button type="button" className="icon-button close-dialog" aria-label="Закрыть регистрацию" disabled={saving}
          onClick={() => dialogRef.current?.close()}><X size={19} /></button>
        <div className="section-icon"><UserRound size={21} aria-hidden="true" /></div>
        <h2 id="driver-registration-title">Регистрация водителя</h2>
        <form className="freight-form" onSubmit={register} noValidate>
          <fieldset disabled={saving}>
            <div className="field-grid registration-fields">
              {driverRegistrationFields.map(({ name, label, autoComplete, maxLength }) => {
                const id = `driver-registration-${name}`
                return <Label key={name} id={id} error={errors[name]} className={name === 'fullName' ? 'wide-field' : undefined}
                  control={<div className="control">
                    <input id={id} name={name} required autoComplete={autoComplete} maxLength={maxLength}
                      type={name === 'phone' ? 'tel' : 'text'} inputMode={name === 'inn' ? 'numeric' : undefined}
                      aria-invalid={Boolean(errors[name]) || undefined} aria-describedby={fieldDescription(id, errors[name])}
                      value={details[name]} onChange={event => {
                        setDetails({ ...details, [name]: event.target.value })
                        setErrors({ ...errors, [name]: undefined })
                      }} />
                  </div>}>{label}</Label>
              })}
            </div>
            <div className="consent-field">
              <input id="driver-registration-consent" type="checkbox" required checked={consent}
                aria-labelledby="driver-registration-consent-label driver-registration-policy"
                aria-invalid={Boolean(errors.consent) || undefined} aria-describedby={errors.consent ? 'driver-registration-consent-error' : undefined}
                onChange={event => { setConsent(event.target.checked); setErrors({ ...errors, consent: undefined }) }} />
              <span><label id="driver-registration-consent-label" htmlFor="driver-registration-consent">Даю согласие на обработку персональных данных в соответствии с</label>{' '}
                <button id="driver-registration-policy" type="button" aria-haspopup="dialog" onClick={onOpenPrivacy}>Политикой конфиденциальности</button></span>
            </div>
            {errors.consent && <p className="field-error" id="driver-registration-consent-error">{errors.consent}</p>}
          </fieldset>
          <div hidden aria-hidden="true"><label>Оставьте поле пустым <input name="_gotcha" autoComplete="off" tabIndex={-1} /></label></div>
          {saveError && <p className="field-error" role="alert">{saveError}</p>}
          <button className="primary-button" type="submit" disabled={saving}><Check size={17} aria-hidden="true" /> {saving ? 'Сохраняем…' : 'Сохранить анкету'}</button>
        </form>
      </div>
    </dialog>
  </>
}

type StyledSelectProps = {
  id: string
  label: string
  options: readonly string[]
  placeholder: string
  required?: boolean
  error?: string
  className?: string
  icon?: ReactNode
} & (
  | { multiple?: false; value: string; onChange: (value: string) => void }
  | { multiple: true; value: readonly string[]; onChange: (value: string[]) => void }
)

function StyledSelect(props: StyledSelectProps) {
  const { id, label, options, multiple, value, placeholder, required, error, className, icon } = props
  const listId = `${id}-options`
  const valueId = `${id}-value`
  const selected = (option: string) => multiple ? value.includes(option) : value === option
  const displayValue = multiple ? (value.length > 1 ? `Выбрано: ${value.length}` : value[0]) : value
  const selectedIndex = options.findIndex(selected)
  const lastIndex = options.length - 1
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const selectRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const open = activeIndex !== null

  useEffect(() => {
    if (open && multiple) listRef.current?.focus({ preventScroll: true })
  }, [open, multiple])

  useEffect(() => {
    if (!open) return
    function closeOnOutsidePress(event: PointerEvent) {
      if (event.target instanceof Node && !selectRef.current?.contains(event.target)) {
        setActiveIndex(null)
      }
    }
    document.addEventListener('pointerdown', closeOnOutsidePress)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePress)
  }, [open])

  function select(index: number) {
    const option = options[index]
    if (props.multiple) {
      props.onChange(selected(option) ? props.value.filter(item => item !== option) : [...props.value, option])
      return
    }
    props.onChange(option)
    setActiveIndex(null)
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement | HTMLUListElement>) {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault()
        const direction = event.key === 'ArrowDown' ? 1 : -1
        const initialIndex = selectedIndex >= 0 ? selectedIndex : direction === 1 ? 0 : lastIndex
        setActiveIndex(activeIndex === null ? initialIndex : Math.min(lastIndex, Math.max(0, activeIndex + direction)))
        break
      }
      case 'Home':
      case 'End':
        event.preventDefault()
        setActiveIndex(event.key === 'Home' ? 0 : lastIndex)
        break
      case 'Enter':
      case ' ':
        if (activeIndex === null) break
        event.preventDefault()
        select(activeIndex)
        break
      case 'Escape':
        if (!open) break
        event.preventDefault()
        if (multiple) triggerRef.current?.focus()
        setActiveIndex(null)
        break
      case 'Tab':
        if (!multiple || !open) break
        triggerRef.current?.focus()
        setActiveIndex(null)
        break
    }
  }

  return <Label id={id} className={className} error={error} required={Boolean(required)} control={<>
    <div className="styled-select" ref={selectRef} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setActiveIndex(null)
    }}>
      <button ref={triggerRef} id={id} className="control select-trigger" type="button" role={multiple ? undefined : 'combobox'}
        aria-haspopup="listbox" aria-labelledby={multiple ? `${id}-label ${valueId}` : `${id}-label`}
        aria-required={multiple ? undefined : required} aria-expanded={open}
        aria-controls={open ? listId : undefined} aria-invalid={Boolean(error) || undefined}
        aria-describedby={fieldDescription(id, error)}
        aria-activedescendant={open && !multiple ? `${listId}-${activeIndex}` : undefined}
        onClick={event => {
          event.currentTarget.focus()
          setActiveIndex(open ? null : Math.max(selectedIndex, 0))
        }} onKeyDown={handleKeyDown}>
        {icon}
        <span id={valueId} className={displayValue ? 'select-value' : 'select-value select-placeholder'}>{displayValue || placeholder}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && <ul ref={listRef} id={listId} className="select-options" role="listbox" aria-labelledby={`${id}-label`}
        aria-multiselectable={multiple || undefined} aria-required={multiple ? required : undefined}
        aria-activedescendant={multiple ? `${listId}-${activeIndex}` : undefined}
        tabIndex={multiple ? -1 : undefined} onKeyDown={multiple ? handleKeyDown : undefined}>
        {options.map((option, index) => (
          <li key={option} id={`${listId}-${index}`} role="option" aria-selected={selected(option)}
            className={activeIndex === index ? 'active-option' : undefined}
            onMouseEnter={() => setActiveIndex(index)} onMouseDown={event => event.preventDefault()}
            onClick={() => select(index)}>
            {option || placeholder}{selected(option) && <Check size={14} aria-hidden="true" />}
          </li>
        ))}
      </ul>}
    </div>
    {multiple && value.length > 1 && <ul className="select-selection" role="list" aria-label={`Выбрано в поле «${label}»`}>
      {value.map(option => <li key={option}>{option}</li>)}
    </ul>}
  </>}>{label}</Label>
}

function Brand() {
  return <img className="brand" src="/images/gruzpotok-logo.png" alt="ГрузПоток" width={400} height={175} />
}

function ShipmentCard({ shipment, onOpen }: { shipment: Shipment; onOpen: (shipment: Shipment) => void }) {
  return (
    <button type="button" className="shipment" onClick={() => onOpen(shipment)}>
      <span className="shipment-top">
        <span className="shipment-cargo"><Package size={14} /> {shipment.cargo}</span>
        {shipment.demo && <span className="sample-tag">Пример</span>}
        <ArrowUpRight className="shipment-open" size={16} aria-hidden="true" />
      </span>
      <span className="shipment-route">
        <span>{shipment.from}{shipment.fromArea && <small className="route-area">{shipment.fromArea}</small>}</span>
        <ArrowRight size={15} aria-label="в" />
        <span>{shipment.to}{shipment.toArea && <small className="route-area">{shipment.toArea}</small>}</span>
      </span>
      <span className="shipment-bottom">
        <span className="shipment-meta">
          <span><Weight size={13} /> {shipment.weight.toLocaleString('ru-RU')} т</span>
          <span><CalendarDays size={13} /> {formatPickup(shipment.date)}</span>
        </span>
        <strong>{formatMoney(shipment.price)}</strong>
      </span>
    </button>
  )
}

function App({ telegram }: { telegram?: TelegramWebApp }) {
  const [role, setRole] = useState(readPageRole)
  const [shipments, setShipments] = useState(() => readList(shipmentKey))
  const [subscriptions, setSubscriptions] = useState(() => readList(subscriptionKey))
  const [vehicleType, setVehicleType] = useState(readVehicleType)
  const [readIds, setReadIds] = useState(() => readList(readKey))
  const [form, setForm] = useState(readRequestDraft)
  const [errors, setErrors] = useState<Errors>({})
  const [showStops, setShowStops] = useState(() => Boolean(form.stops))
  const [routeDraft, setRouteDraft] = useState(readRouteDraft)
  const [routeError, setRouteError] = useState('')
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' } | null>(null)
  const [inboxOpen, setInboxOpen] = useState(false)
  const [modal, setModal] = useState<Modal | null>(null)
  const inboxRef = useRef<HTMLDivElement>(null)
  const bellRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const requestFormRef = useRef<HTMLFormElement>(null)
  const cancelDeletionRef = useRef<HTMLButtonElement>(null)
  const busy = useRef(false)
  const distanceManuallyEdited = useRef(Boolean(form.distance))
  const latest = useRef(new Set(shipments.map(shipment => shipment.id)))
  const currentShipments = useRef(shipments)

  const telegramUser = telegram?.initDataUnsafe?.user
  const { from, to } = routeDraft
  const customVehicle = form.customVehicle !== null
  const selectedVehicles = customVehicle ? [...form.requiredVehicle, customVehicleOption] : form.requiredVehicle
  const hasDraft = showStops || selectedVehicles.length > 0 || fieldOrder.some(field => {
    if (field === 'requiredVehicle') return false
    return field === 'from' || field === 'to' ? Boolean(form[field].text) : Boolean(form[field])
  })
  const template = shipments.find(shipment => !shipment.demo) ?? (CLODEX_DATA_URL ? undefined : demoRequest)
  const recentDriverSettlements = subscriptions.flatMap(route => [
    { name: route.from, area: route.fromArea }, { name: route.to, area: route.toArea },
  ])

  const matches = shipments.filter(shipment => validPickup(shipment.date) &&
    subscriptions.some(route => matchesRoute(shipment, route)))
  const notifications = matches.filter(shipment => subscriptions.some(route =>
    shipment.createdAt >= route.createdAt && matchesRoute(shipment, route)))
  const unread = notifications.filter(shipment => !readIds.includes(shipment.id)).length
  const recent = [...shipments, ...(CLODEX_DATA_URL ? [] : demoShipments.slice(0, Math.max(0, 3 - shipments.length)))]

  useEffect(() => saveRequestDraft(form), [form])
  useEffect(() => writeDraft(routeDraftKey, routeDraft), [routeDraft])

  useEffect(() => {
    if (form.distance) return
    const distance = calculateRouteDistance(form.from.text, form.to.text, form.stops)
    if (distance) setForm(previous => ({ ...previous, distance: String(distance) }))
  }, [])

  useEffect(() => {
    function synchronize(event: StorageEvent) {
      if (!event.key || event.key === shipmentKey) {
        currentShipments.current = readList(shipmentKey)
        setShipments(currentShipments.current)
      }
      if (!event.key || event.key === subscriptionKey) setSubscriptions(readList(subscriptionKey))
      if (!event.key || event.key === vehicleKey) setVehicleType(readVehicleType())
      if (!event.key || event.key === readKey) setReadIds(readList(readKey))
    }
    function readHash() {
      setRole(readPageRole())
    }
    window.addEventListener('storage', synchronize)
    window.addEventListener('hashchange', readHash)
    window.addEventListener('popstate', readHash)
    return () => {
      window.removeEventListener('storage', synchronize)
      window.removeEventListener('hashchange', readHash)
      window.removeEventListener('popstate', readHash)
    }
  }, [])

  useEffect(() => {
    const fresh = shipments.filter(shipment => !latest.current.has(shipment.id) && validPickup(shipment.date) && subscriptions.some(route =>
      shipment.createdAt >= route.createdAt && matchesRoute(shipment, route)))
    latest.current = new Set(shipments.map(shipment => shipment.id))
    if (fresh.length && role === 'driver') {
      const text = fresh.length === 1
        ? `Новая заявка: ${fresh[0].from} → ${fresh[0].to}`
        : `Новые заявки по вашим маршрутам: ${fresh.length}`
      setToast({ message: text, kind: 'success' })
    }
  }, [shipments, subscriptions, role])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 5200)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (modal && !dialogRef.current?.open) dialogRef.current?.showModal()
    if (!modal && dialogRef.current?.open) dialogRef.current.close()
    if (modal?.kind === 'deleteShipment') cancelDeletionRef.current?.focus()
  }, [modal])

  useEffect(() => {
    setModal(previous => previous && previous.kind !== 'privacy' && !previous.shipment.demo &&
      !shipments.some(item => item.id === previous.shipment.id) ? null : previous)
  }, [shipments])

  useEffect(() => {
    if (!inboxOpen) return
    function outside(event: MouseEvent) {
      if (event.target instanceof Node && !inboxRef.current?.contains(event.target)) setInboxOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setInboxOpen(false)
        bellRef.current?.focus()
      }
    }
    document.addEventListener('click', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('click', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [inboxOpen])

  useEffect(() => {
    function openFromMap(event: MessageEvent) {
      if(event.origin!==location.origin) return
      if(event.source!==document.querySelector<HTMLIFrameElement>('.gp-route-map-frame')?.contentWindow) return
      if (event.data?.type !== 'gp-open-shipment') return
      const shipment = shipments.find(item => item.id === event.data.id)
      if (shipment) openShipment(shipment)
    }
    window.addEventListener('message', openFromMap)
    return () => window.removeEventListener('message', openFromMap)
  }, [shipments])

  function changeRole(next: Role) {
    if (role === next) return
    const url = new URL(window.location.href)
    if (hasTelegramLaunch()) {
      if (next === 'driver') url.searchParams.set('role', 'driver')
      else url.searchParams.delete('role')
    } else {
      url.searchParams.delete('role')
      url.hash = next === 'driver' ? '#driver' : ''
    }
    window.history.pushState(null, '', url)
    setRole(next)
  }

  function updateField<K extends keyof FreightForm>(field: K, value: FreightForm[K]) {
    const routeChanged = field === 'from' || field === 'to' || field === 'stops'
    if (field === 'distance') distanceManuallyEdited.current = true
    if (routeChanged) distanceManuallyEdited.current = false
    setForm(previous => {
      const next = { ...previous, [field]: value }
      if (routeChanged) {
        const distance = calculateRouteDistance(next.from.text, next.to.text, next.stops)
        next.distance = distance ? String(distance) : ''
      }
      return next
    })
    if (field !== 'honeypot') setErrors(previous => ({ ...previous, [field]: undefined, ...(routeChanged && { distance: undefined }) }))
  }

  function enableAutomaticDistance() {
    distanceManuallyEdited.current = false
    setErrors(previous => ({ ...previous, distance: undefined }))
    setForm(previous => ({
      ...previous,
      distance: calculateRouteDistance(previous.from.text, previous.to.text, previous.stops)?.toString() ?? '',
    }))
  }

  function updateRoutePoint(field: 'from' | 'to', value: SettlementInput) {
    setRouteDraft(previous => ({ ...previous, [field]: value }))
    setRouteError('')
  }

  function clearRequest() {
    distanceManuallyEdited.current = false
    setForm(emptyForm)
    setErrors({})
    setShowStops(false)
  }

  function fillFromTemplate(shipment: Shipment) {
    const phoneInput = requestFormRef.current?.elements.namedItem('phone')
    const phone = phoneInput instanceof HTMLInputElement ? phoneInput.value : form.phone
    setForm(previous => fillRequest({ ...previous, phone }, shipment))
    distanceManuallyEdited.current = false
    if (shipment.stops.length) setShowStops(true)
    setErrors({})
  }

  function invalidProps(field: Field) {
    return {
      'aria-invalid': Boolean(errors[field]) || undefined,
      'aria-describedby': fieldDescription(`cargo-${field}`, errors[field]),
    }
  }

  function requestInput(field: Exclude<Field, 'from' | 'to' | 'phoneConsent' | 'requiredVehicle'>, label: string, options: {
    unit?: string; maxLength: number; required?: boolean; type?: 'tel'; inputMode?: 'decimal' | 'numeric'
  }) {
    const id = `cargo-${field}`
    return <Label id={id} error={errors[field]} required={Boolean(options.required)}
      control={<div className={`control${options.unit ? ' suffix-control' : ''}`}>
        <input id={id} name={field} type={options.type} autoComplete={options.type} inputMode={options.inputMode} required={options.required}
          maxLength={options.maxLength} value={form[field] ?? ''}
          onChange={event => updateField(field, event.target.value)} {...invalidProps(field)} />
        {options.unit && <span aria-hidden="true">{options.unit}</span>}
      </div>}>{label}{options.unit && <span className="sr-only">, {options.unit}</span>}</Label>
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current) return
    const formData = new FormData(event.currentTarget)
    const honeypot = String(formData.get('_gotcha') ?? '')
    if (honeypot) return
    const phone = String(formData.get('phone') ?? '')
    if (phone !== form.phone) updateField('phone', phone)
    const result = validateShipment({ ...form, phone })
    setErrors(result.errors)
    const invalid = fieldOrder.find(field => result.errors[field])
    if (invalid) {
      requestFormRef.current?.querySelector<HTMLElement>(`#cargo-${invalid}`)?.focus()
      return
    }
    busy.current = true
    setSaving(true)
    try {
      const shipment: Shipment = { ...result.shipment, id: makeId(), createdAt: Date.now() }
      await submitClodexForm('leads', { ...shipment, ...telegramUserPayload(telegram), phoneConsent: form.phoneConsent, _gotcha: honeypot })
      const stored = readList(shipmentKey, currentShipments.current)
      const updated = [shipment, ...stored].sort((a, b) => b.createdAt - a.createdAt)
      const persisted = writeList(shipmentKey, updated)
      currentShipments.current = updated
      setShipments(updated)
      clearRequest()
      let message = CLODEX_DATA_URL ? 'Заявка отправлена и сохранена в браузере.' : 'Заявка опубликована в этом браузере.'
      if (!persisted) {
        const action = CLODEX_DATA_URL ? 'Заявка отправлена.' : 'Заявка добавлена.'
        message = `${action} В кабинете она доступна до перезагрузки страницы.`
      }
      setToast({ message, kind: 'success' })
    } catch {
      setToast({ message: 'Не удалось отправить заявку. Попробуйте ещё раз.', kind: 'error' })
    } finally {
      setSaving(false)
      busy.current = false
    }
  }

  function subscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const route = { from: from.text.trim(), to: to.text.trim(), fromArea: from.area, toArea: to.area }
    if (!validRoute(route.from, route.to, [], route)) {
      setRouteError('Укажите разные населённые пункты отправления и назначения.')
      return
    }
    const stored = readList(subscriptionKey, subscriptions)
    if (stored.some(existing => sameSettlement(existing.from, route.from, existing.fromArea, route.fromArea) &&
      sameSettlement(existing.to, route.to, existing.toArea, route.toArea))) {
      setRouteError('Вы уже подписаны на этот маршрут.')
      return
    }
    const updated = [{ ...route, id: makeId(), createdAt: Date.now() }, ...stored]
    const persisted = writeList(subscriptionKey, updated)
    setSubscriptions(updated)
    setRouteDraft({ from: { text: '' }, to: { text: '' } })
    setRouteError('')
    setToast({ message: persisted ? 'Уведомления по маршруту включены в этом браузере.' : 'Уведомления включены до закрытия страницы.', kind: 'success' })
  }

  function changeVehicleType(vehicle: string) {
    setVehicleType(vehicle)
    writeVehicleType(vehicle)
  }

  function unsubscribe(id: string) {
    const updated = readList(subscriptionKey, subscriptions).filter(route => route.id !== id)
    const persisted = writeList(subscriptionKey, updated)
    setSubscriptions(updated)
    setToast({ message: persisted ? 'Подписка на маршрут удалена.' : 'Подписка скрыта до закрытия страницы. Браузер не сохранил удаление.', kind: 'success' })
  }

  function markRead(ids: string[]) {
    const updated = [...new Set([...readList(readKey, readIds), ...ids])]
    writeList(readKey, updated)
    setReadIds(updated)
  }

  function openShipment(shipment: Shipment) {
    if (notifications.some(item => item.id === shipment.id)) markRead([shipment.id])
    setInboxOpen(false)
    setModal({ kind: 'shipment', shipment })
  }

  function deleteShipment(shipment: Shipment) {
    if (role !== 'logistician' || shipment.demo) return
    const stored = readList(shipmentKey, currentShipments.current)
    const updated = stored.filter(item => item.id !== shipment.id)
    const persisted = writeList(shipmentKey, updated)
    currentShipments.current = updated
    setShipments(updated)
    const updatedReadIds = readList(readKey, readIds).filter(id => id !== shipment.id)
    writeList(readKey, updatedReadIds)
    setReadIds(updatedReadIds)
    setModal(null)
    setToast({ message: persisted ? 'Заявка удалена.' : 'Заявка скрыта до закрытия страницы. Браузер не сохранил удаление.', kind: 'success' })
  }

  return (
    <>
      <BottomNav
  role={role}
  onChat={()=>setToast({
    message:'Чат пока не подключён',
    kind:'success'
  })}
/>
<header className="topbar">
        <div className="shell topbar-inner">
          <Brand />
          <div className="topbar-actions">
            {telegramUser && <span className="telegram-user">{telegramUser.first_name}{telegramUser.username ? ` · @${telegramUser.username}` : ''}</span>}
            <span className="system-status" data-demo={!CLODEX_DATA_URL}><span />{CLODEX_DATA_URL ? 'Веб-кабинет' : 'Демо-режим'}</span>
            <div className="inbox-anchor" ref={inboxRef}>
              <button type="button" className="icon-button inbox-toggle" aria-label={unread ? `Уведомления, новых: ${unread}` : 'Уведомления'}
                aria-expanded={inboxOpen} onClick={() => setInboxOpen(value => !value)} ref={bellRef}>
                <Bell size={19} />{unread > 0 && <span className="unread-dot" />}
              </button>
              {inboxOpen && (
                <section className="inbox" aria-label="Уведомления">
                  <div className="inbox-heading">
                    <h2>Уведомления</h2>
                    {unread > 0 && <button type="button" className="text-button" onClick={() => markRead(notifications.map(item => item.id))}>Прочитать все</button>}
                  </div>
                  {notifications.length > 0 ? (
                    <div className="inbox-list">
                      {notifications.map(shipment => <ShipmentCard key={shipment.id} shipment={shipment} onOpen={openShipment} />)}
                    </div>
                  ) : (
                    <p className="inbox-empty">Здесь появятся новые заявки по вашим подпискам.</p>
                  )}
                </section>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="shell main-shell">
        <section className={role === 'driver' ? 'hero hero--driver' : 'hero'} aria-labelledby="hero-heading">
          <div className="hero-photos">
            <div className="hero-photo">
              {role === 'driver' ? (
                <img src="/uploads/IMG_20261224_230557.jpg" alt="" width={1023} height={826} />
              ) : (
                <img src="/uploads/IMG_20261224_230138.jpg" alt="" width={1024} height={666} />
              )}
            </div>
          </div>
          <div className="hero-content">
            <div className="hero-kicker"><RouteIcon size={15} /> СЕРВИС ГРУЗОПЕРЕВОЗОК</div>
            {role === 'logistician' ? (
              <h1 id="hero-heading">Заполни заявку и получи отклик от водителей которые находятся на указанном маршруте.</h1>
            ) : (
              <>
                <h1 id="hero-heading">Выбирайте маршрут — <span>мы найдём груз!</span></h1>
                <p>Укажите, откуда и куда едете. Подходящие заявки появятся в веб-кабинете.</p>
              </>
            )}
          </div>
        </section>

        <nav className="role-nav" aria-label="Разделы">
          <button type="button" className={`role-button ${role === 'logistician' ? 'selected' : ''}`}
            aria-pressed={role === 'logistician'} onClick={() => changeRole('logistician')}>
            <ClipboardList size={20} /> <span className="role-label">Логист</span>
          </button>
          <button type="button" className={`role-button ${role === 'driver' ? 'selected' : ''}`}
            aria-pressed={role === 'driver'} onClick={() => changeRole('driver')}>
            <Truck size={21} /> <span className="role-label">Водитель</span>
            {unread > 0 && <span className="role-count">{unread}</span>}
          </button>
        </nav>

        {role === 'logistician' ? (
          <div key="logistician" className="dashboard request-dashboard">
            <section className="panel primary-panel" aria-labelledby="request-title">
              <div className="section-heading">
                <div className="section-icon"><ClipboardList size={21} /></div>
                <div><h2 id="request-title">Новая заявка</h2></div>
              </div>

              <form ref={requestFormRef} className="freight-form request-form" onSubmit={publish} noValidate>
                {(template || hasDraft) && <div className="form-actions">
                  {template && <button type="button" className="text-button" disabled={saving} onClick={() => fillFromTemplate(template)}>
                    <WandSparkles size={16} aria-hidden="true" /> {template.demo ? 'Заполнить примером' : 'Заполнить из последней заявки'}
                  </button>}
                  {hasDraft && <button type="button" className="text-button" disabled={saving} onClick={() => {
                    clearRequest()
                    requestFormRef.current?.querySelector<HTMLInputElement>('#cargo-from')?.focus()
                  }}>Очистить черновик</button>}
                </div>}
                <fieldset disabled={saving}>
                  <legend>
                    <span className="section-emoji" aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <path className="emoji-outline" d="M6.5 16.5v-2.2a3 3 0 0 1 3-3h5a3 3 0 0 0 3-3v-.8" />
                        <circle className="emoji-tint emoji-outline" cx="6.5" cy="18.5" r="2" />
                        <path fill="currentColor" d="M17.5 2a3 3 0 0 0-3 3c0 2 3 4.5 3 4.5s3-2.5 3-4.5a3 3 0 0 0-3-3Z" />
                        <circle className="emoji-cutout" cx="17.5" cy="5" r="1" />
                      </svg>
                    </span>
                    Маршрут
                  </legend>
                  <div className="field-grid">
                    <Label id="cargo-from" error={errors.from} control={<SettlementAutocomplete id="cargo-from" icon={<Circle size={15} />} allowAddress
                      placeholder="Город или село" value={form.from} invalid={Boolean(errors.from)} onChange={value => updateField('from', value)} />}>Пункт погрузки</Label>
                    <Label id="cargo-to" error={errors.to} control={<SettlementAutocomplete id="cargo-to" icon={<MapPin size={16} />} allowAddress
                      placeholder="Город или село" value={form.to} invalid={Boolean(errors.to)} onChange={value => updateField('to', value)} />}>Пункт выгрузки</Label>
                    {/* GP_INLINE_MAP: карта логиста */}
                    <RouteMap role="logistician"
  from={form.from.text}
  to={form.to.text}
  stops={form.stops}
  onPick={(i,name) =>
    updateField(i===0?'from':'to',{text:name})}
  onReset={()=>{
    updateField('from',{text:''})
    updateField('to',{text:''})
    updateField('stops','')
  }}
/>
                    <StyledSelect id="cargo-requiredVehicle" label="Вид транспорта" options={requestVehicleOptions}
                      multiple value={selectedVehicles} placeholder="Можно выбрать несколько" required error={errors.requiredVehicle}
                      onChange={values => {
                        const useCustom = values.includes(customVehicleOption)
                        updateField('requiredVehicle', values.filter(value => value !== customVehicleOption))
                        if (useCustom !== customVehicle) updateField('customVehicle', useCustom ? '' : null)
                      }} />
                    {customVehicle && requestInput('customVehicle', 'Свой вид транспорта', { maxLength: 120, required: true })}
                    
                    <div className="route-actions">
                      <button type="button" className="text-button" onClick={() => {
                        setForm(previous => ({
                          ...previous,
                          from: previous.to,
                          to: previous.from,
                          stops: previous.stops.split(',').map(city => city.trim()).filter(Boolean).reverse().join(', '),
                          distance: calculateRouteDistance(previous.to.text, previous.from.text,
                            previous.stops.split(',').map(city => city.trim()).filter(Boolean).reverse().join(', '))?.toString() ?? '',
                        }))
                        distanceManuallyEdited.current = false
                        setErrors(previous => ({ ...previous, from: undefined, to: undefined, stops: undefined, distance: undefined }))
                      }}><ArrowLeftRight size={15} /> Поменять местами</button>
                      {!showStops && <button type="button" className="text-button" onClick={() => setShowStops(true)}><Plus size={15} /> Добавить промежуточные пункты</button>}
                    </div>
                    {showStops && <Label id="cargo-stops" error={errors.stops} required={false} control={
                      <div className="stop-control">
                        <SettlementAutocomplete id="cargo-stops" icon={<MapPin size={16} />} multiple invalid={Boolean(errors.stops)}
                          placeholder="Города через запятую в порядке следования" value={{ text: form.stops }}
                          onChange={({ text }) => updateField('stops', text)} />
                        <button type="button" className="icon-button" aria-label="Убрать промежуточные пункты" onClick={() => {
                          updateField('stops', '')
                          setShowStops(false)
                        }}><X size={16} /></button>
                      </div>
                    }>Промежуточные пункты</Label>}
                    {requestInput('distance', 'Расстояние', { unit: 'км', inputMode: 'numeric', maxLength: 8 })}
                    {distanceManuallyEdited.current && <div className="distance-actions">
                      <button type="button" className="text-button" onClick={enableAutomaticDistance}>
                        Рассчитать автоматически
                      </button>
                    </div>}
                    <Label id="cargo-date" error={errors.date} control={<div className={`control date-control ${form.date ? '' : 'date-empty'}`}>
                      <input id="cargo-date" type="date" required min={dateKey()}
                        value={form.date} onChange={event => updateField('date', event.target.value)} {...invalidProps('date')} />
                      {!form.date && <span className="date-placeholder" aria-hidden="true">дд.мм.гггг</span>}
                    </div>}>Дата загрузки</Label>
                  </div>
                </fieldset>

                <fieldset disabled={saving}>
                  <legend>
                    <span className="section-emoji" aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <rect className="emoji-tint emoji-outline" x="3" y="5" width="18" height="14" rx="3" />
                        <path className="emoji-outline" d="M8.5 15.8V8.2h2.8a2 2 0 0 1 0 4H7m0 2.2h4.8m4.5-2.2H18" />
                      </svg>
                    </span>
                    Оплата
                  </legend>
                  <div className="field-grid">
                    {requestInput('price', 'Цена за рейс', { unit: '₽', inputMode: 'decimal', maxLength: 16, required: true })}
                    <StyledSelect id="cargo-paymentMethod" label="Форма оплаты" options={paymentMethods} value={form.paymentMethod}
                      onChange={value => updateField('paymentMethod', value)} placeholder="Выберите вариант" required error={errors.paymentMethod} />
                  </div>
                </fieldset>

                <fieldset disabled={saving}>
                  <legend>
                    <span className="section-emoji" aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <path className="emoji-tint emoji-outline" d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
                        <path className="emoji-outline" d="m4 7.5 8 4.5 8-4.5M12 12v9" />
                        <path className="emoji-outline" d="m8.2 5.15 8 4.5v3" />
                      </svg>
                    </span>
                    Параметры груза
                  </legend>
                  <div className="field-grid">
                    {requestInput('cargo', 'Тип груза', { maxLength: 120, required: true })}
                    {requestInput('weight', 'Вес груза', { unit: 'т', inputMode: 'decimal', maxLength: 12, required: true })}
                    {requestInput('volume', 'Объём груза', { maxLength: 120, required: true })}
                    {requestInput('loadingMethod', 'Чем грузят', { maxLength: 120, required: true })}
                    {requestInput('scaleLength', 'Весы длинна', { unit: 'м', inputMode: 'decimal', maxLength: 16 })}
                    {requestInput('scaleCapacity', 'Весы тоннаж', { unit: 'т', inputMode: 'decimal', maxLength: 16 })}
                    {requestInput('heightLimit', 'Ограничение по высоте', { unit: 'м', inputMode: 'decimal', maxLength: 16 })}
                    {requestInput('weightLimit', 'Ограничение по весу', { unit: 'т', inputMode: 'decimal', maxLength: 16 })}
                    <div className="field">
                      <span className="field-caption" id="cargo-documents-label">Документы водителя<span className="field-star" aria-hidden="true"> *</span></span>
                      <div className="charter-options" role="radiogroup" aria-labelledby="cargo-documents-label" aria-required="true">
                        {charterOptions.map((option, index) => (
                          <label key={option}>
                            <input id={index === 0 ? 'cargo-documents' : undefined} type="radio" name="documents" value={option}
                              required checked={form.documents === option} onChange={() => updateField('documents', option)}
                              {...invalidProps('documents')} />
                            {option}
                          </label>
                        ))}
                      </div>
                      {errors.documents && <p id="cargo-documents-error" className="field-error">{errors.documents}</p>}
                    </div>
                    <Label id="cargo-notes" required={false} control={<div className="control">
                      <textarea id="cargo-notes" rows={1} maxLength={600} placeholder="Дополнительная информация"
                        value={form.notes} onChange={event => updateField('notes', event.target.value)} />
                    </div>}>Комментарий <span className="optional">· необязательно</span></Label>
                  </div>
                </fieldset>

                <fieldset disabled={saving}>
                  <legend>
                    <span className="section-emoji" aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <path fill="currentColor" d="M7.1 3.8a1.6 1.6 0 0 0-2.1.1L3.9 5a3.9 3.9 0 0 0-.8 4.1 20 20 0 0 0 11.8 11.8 3.9 3.9 0 0 0 4.1-.8l1.1-1.1a1.6 1.6 0 0 0 .1-2.1l-2.9-2.5a1.6 1.6 0 0 0-2.1-.1l-1.4 1.1a12.9 12.9 0 0 1-5.2-5.2l1.1-1.4a1.6 1.6 0 0 0-.1-2.1L7.1 3.8Z" />
                        <path className="emoji-outline" d="M15 7a3.5 3.5 0 0 1 2.5 2.5M16.3 3.8a6.3 6.3 0 0 1 4.4 4.4" />
                      </svg>
                    </span>
                    Контакт логиста
                  </legend>
                  {requestInput('phone', 'Номер телефона логиста', { type: 'tel', maxLength: 25, required: true })}
                  <div className="consent-field">
                    <input id="cargo-phoneConsent" type="checkbox" required checked={form.phoneConsent}
                      aria-labelledby="cargo-consent-label cargo-consent-policy" onChange={event => updateField('phoneConsent', event.target.checked)} {...invalidProps('phoneConsent')} />
                    <span><label id="cargo-consent-label" htmlFor="cargo-phoneConsent">Даю согласие на обработку персональных данных в соответствии с</label>{' '}
                      <button id="cargo-consent-policy" type="button" onClick={() => setModal({ kind: 'privacy' })}>Политикой конфиденциальности</button></span>
                  </div>
                  {errors.phoneConsent && <p id="cargo-phoneConsent-error" className="field-error">{errors.phoneConsent}</p>}
                </fieldset>
                <div hidden aria-hidden="true"><label>Оставьте поле пустым <input name="_gotcha" autoComplete="off" tabIndex={-1}
                  value={form.honeypot} onChange={event => updateField('honeypot', event.target.value)} /></label></div>
                <button className="primary-button" type="submit" disabled={saving}><Send size={17} /> {saving ? 'Публикуем…' : 'Опубликовать заявку'} <ArrowRight className="button-arrow" size={18} /></button>
              </form>
            </section>

            <aside className="dashboard-side">
              <section className="panel listings" aria-labelledby="recent-title">
                <div className="section-heading">
                  <div className="section-icon neutral-icon"><Clock3 size={21} /></div>
                  <div><h2 id="recent-title">Мои заявки</h2></div>
                </div>
                {recent.length ? <div className="shipment-list">
                  {recent.map(shipment => <div className="logistician-shipment" key={shipment.id}>
                    <ShipmentCard shipment={shipment} onOpen={openShipment} />
                    {!shipment.demo && <button type="button" className="icon-button delete-shipment"
                      title="Удалить заявку" aria-label={`Удалить заявку: ${shipment.from} — ${shipment.to}`}
                      onClick={() => setModal({ kind: 'deleteShipment', shipment })}><Trash2 size={18} aria-hidden="true" /></button>}
                  </div>)}
                </div> : <div className="empty-state"><p>Опубликованные заявки появятся здесь.</p></div>}
              </section>
              <div className="notice">
                <div className="notice-icon"><Zap size={18} /></div>
                <div><h3>Уведомления по маршруту</h3><p>Заявка появится в уведомлениях этого браузера, если в нём включена подписка на маршрут или его участок.</p></div>
              </div>
            </aside>
          </div>
        ) : (
          <div key="driver" className="dashboard driver-dashboard">
            <DriverRegistration telegramUser={telegramUser} onOpenPrivacy={() => setModal({ kind: 'privacy' })}
              onSaved={message => setToast({ message, kind: 'success' })} />
            <section className="panel primary-panel" aria-labelledby="subscription-title">
              <div className="section-heading">
                <div className="section-icon"><BellRing size={21} /></div>
                <div><h2 id="subscription-title">Подписка на маршрут</h2></div>
              </div>
              <form className="freight-form" onSubmit={subscribe}>
                <StyledSelect id="driver-vehicle" label="Вид транспорта" className="driver-vehicle"
                  options={driverVehicleOptions} value={vehicleType} onChange={changeVehicleType}
                  placeholder="Не указан" icon={<Truck size={16} aria-hidden="true" />} />
                <fieldset>
                  <legend><RouteIcon size={16} /> Ваш маршрут</legend>
                  <div className="route-fields">
                    <Label id="driver-from" control={<SettlementAutocomplete id="driver-from" icon={<Circle size={15} />}
                      placeholder="Город или село" value={from} recent={recentDriverSettlements} onChange={value => updateRoutePoint('from', value)} />}>Откуда</Label>
                    <button type="button" className="icon-button swap-button" aria-label="Поменять пункты местами"
                      onClick={() => { setRouteDraft({ from: to, to: from }); setRouteError('') }}><ArrowLeftRight size={17} /></button>
                    <Label id="driver-to" control={<SettlementAutocomplete id="driver-to" icon={<MapPin size={16} />}
                      placeholder="Город или село" value={to} recent={recentDriverSettlements} onChange={value => updateRoutePoint('to', value)} />}>Куда</Label>
                  </div>
                  {/* GP_INLINE_MAP: карта водителя */}
                  <RouteMap role="driver"
  from={from.text}
  to={to.text}
  onPick={(i,name)=>
    updateRoutePoint(i===0?'from':'to',{text:name})}
  onReset={()=>setRouteDraft({
    from:{text:''},to:{text:''}
  })}
  shipments={shipments.filter(s => !s.demo && validPickup(s.date))} />
                  {routeError && <p className="field-error" role="alert">{routeError}</p>}
                </fieldset>
                <button className="primary-button" type="submit"><Bell size={18} /> Включить уведомления <ArrowRight className="button-arrow" size={18} /></button>
              </form>
              <div className="saved-routes">
                <h3><RouteIcon size={16} /> Мои маршруты</h3>
                {subscriptions.length ? <ul>{subscriptions.map(route => (
                  <li key={route.id}>
                    <span className="saved-route-name"><span className="route-dot" />
                      <span>{route.from}{route.fromArea && <small className="route-area">{route.fromArea}</small>}</span>
                      <ArrowRight size={15} />
                      <span>{route.to}{route.toArea && <small className="route-area">{route.toArea}</small>}</span>
                    </span>
                    <button type="button" className="icon-button remove-route"
                      aria-label={`Отключить уведомления: ${route.from} — ${route.to}`} onClick={() => unsubscribe(route.id)}><X size={17} /></button>
                  </li>
                ))}</ul> : <p>Добавьте первый маршрут, чтобы увидеть подходящие грузы.</p>}
              </div>
            </section>
            <aside className="dashboard-side">
              <section className="panel listings" aria-labelledby="matches-title">
                <div className="section-heading">
                  <div className="section-icon neutral-icon"><Crosshair size={21} /></div>
                  <div><h2 id="matches-title">Грузы по пути</h2><p>Откройте заявку, чтобы узнать условия и телефон логиста.</p></div>
                </div>
                {matches.length ? <div className="shipment-list">
                  {matches.map(shipment => <ShipmentCard key={shipment.id} shipment={shipment} onOpen={openShipment} />)}
                </div> : <div className="empty-state">
                  <div className="section-icon neutral-icon"><Package size={20} /></div>
                  <h3>{subscriptions.length ? 'Заявок пока нет' : 'Маршрут ещё не выбран'}</h3>
                  <p>{subscriptions.length ? 'Новые грузы появятся здесь, как только логист опубликует подходящую заявку.' : 'Укажите пункты маршрута, чтобы получать подходящие заявки.'}</p>
                </div>}
              </section>
              <div className="notice">
                <div className="notice-icon"><BellRing size={18} /></div>
                <div><h3>Уведомления в веб-кабинете</h3><p>Значок колокольчика покажет новые заявки. Веб-кабинет проверяет совпадения с заявками, сохранёнными в этом браузере.</p></div>
              </div>
            </aside>
          </div>
        )}
      </main>

      <footer className="shell footer">
        <Brand />
        <button type="button" onClick={() => setModal({ kind: 'privacy' })}>Политика конфиденциальности</button>
      </footer>

      <div className="toast-container" role="status" aria-live="polite">
        {toast && <div className={`toast ${toast.kind}`}>
          <span className="toast-icon">{toast.kind === 'success' ? <Check size={18} /> : <X size={18} />}</span>
          {toast.message}
          <button className="icon-button" type="button" aria-label="Закрыть сообщение" onClick={() => setToast(null)}><X size={16} /></button>
        </div>}
      </div>

      <dialog ref={dialogRef} className="dialog" aria-labelledby="dialog-title" onClose={() => setModal(null)}
        onClick={event => { if (event.target === event.currentTarget) setModal(null) }}>
        {modal && <div className="dialog-body">
          <button type="button" className="icon-button close-dialog" aria-label="Закрыть окно" onClick={() => setModal(null)}><X size={19} /></button>
          {modal.kind === 'privacy' ? <>
            <div className="section-icon"><ClipboardList size={22} /></div>
            <h2 id="dialog-title">Политика конфиденциальности</h2>
            <p>Сервис сохраняет данные о грузе, маршруте и контактный номер логиста. Номер виден в опубликованной заявке, чтобы водители могли связаться с логистом.</p>
            <p>Для регистрации водителя сервис обрабатывает ФИО, номера тягача и прицепа, ИНН, телефон, отметку и время согласия. Данные анкеты используются для регистрации и связи с водителем{CLODEX_DATA_URL ? ' и отправляются в подключённое хранилище сервиса' : ''}. После сохранения анкеты её данные хранятся в этом браузере для автозаполнения до очистки данных сайта.</p>
            <p>Не указывайте личные данные в комментарии. Настройки маршрутов и история веб-кабинета хранятся в вашем браузере и удаляются при очистке данных сайта. Черновики заявки и маршрута сохраняются для восстановления в текущей вкладке.</p>
            {twoGisSuggestionsEnabled && <p>Чтобы показать подсказки, сервис отправляет поисковый текст из полей населённых пунктов в 2ГИС. Точный адрес можно добавить после запятой в полях погрузки и выгрузки.</p>}
            {CLODEX_DATA_URL && <p>Заявки веб-кабинета также отправляются в подключённое хранилище сервиса.</p>}
          </> : modal.kind === 'deleteShipment' ? <>
            <div className="section-icon delete-icon"><Trash2 size={22} aria-hidden="true" /></div>
            <h2 id="dialog-title">Удалить заявку?</h2>
            <p><strong>{modal.shipment.from} → {modal.shipment.to}</strong></p>
            <p>Заявка исчезнет из списка опубликованных грузов и уведомлений веб-кабинета в этом браузере.</p>
            {CLODEX_DATA_URL && <p>Отправленная ранее копия в хранилище CLODEx Forms сохранится.</p>}
            <div className="dialog-actions">
              <button type="button" className="dialog-action" ref={cancelDeletionRef} onClick={() => setModal(null)}>Отмена</button>
              <button type="button" className="dialog-action danger-button" onClick={() => deleteShipment(modal.shipment)}>
                <Trash2 size={16} aria-hidden="true" /> Удалить заявку
              </button>
            </div>
          </> : <>
            <div className="section-icon"><Package size={22} /></div>
            <h2 id="dialog-title">{modal.shipment.from} → {modal.shipment.to}</h2>
            {modal.shipment.demo && <p>Пример заявки</p>}
            {modal.shipment.stops.length > 0 && <p>Через {modal.shipment.stops.join(', ')}</p>}
            <dl className="shipment-details">
              {(modal.shipment.fromArea || modal.shipment.loadingAddress) && <div><dt>Пункт погрузки</dt>
                <dd>{[modal.shipment.from, modal.shipment.fromArea, modal.shipment.loadingAddress].filter(Boolean).join(', ')}</dd>
              </div>}
              {(modal.shipment.toArea || modal.shipment.unloadingAddress) && <div><dt>Пункт выгрузки</dt>
                <dd>{[modal.shipment.to, modal.shipment.toArea, modal.shipment.unloadingAddress].filter(Boolean).join(', ')}</dd>
              </div>}
              {modal.shipment.distanceKm && <div><dt>Расстояние</dt><dd>{modal.shipment.distanceKm.toLocaleString('ru-RU')} км</dd></div>}
              <div><dt>Дата загрузки</dt><dd>{formatPickup(modal.shipment.date)}</dd></div>
              <div><dt>Цена за рейс</dt><dd>{formatMoney(modal.shipment.price)}{modal.shipment.paymentMethod && <><br />{modal.shipment.paymentMethod}</>}</dd></div>
              <div><dt>Тип груза</dt><dd>{modal.shipment.cargo}</dd></div>
              {freightDetails(modal.shipment).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              {modal.shipment.phone && <div><dt>Телефон логиста</dt><dd><a href={`tel:${modal.shipment.phone.replace(/[^\d+]/g, '')}`}>{modal.shipment.phone}</a></dd></div>}
              <div><dt>Вес</dt><dd>{modal.shipment.weight.toLocaleString('ru-RU')} т</dd></div>
            </dl>
            {modal.shipment.notes && <p className="shipment-notes">{modal.shipment.notes}</p>}
            {role === 'logistician' && !modal.shipment.demo && shipments.some(item => item.id === modal.shipment.id) &&
              <button type="button" className="dialog-action danger-button shipment-delete-action"
                onClick={() => setModal({ kind: 'deleteShipment', shipment: modal.shipment })}><Trash2 size={16} aria-hidden="true" /> Удалить заявку</button>}
          </>}
        </div>}
      </dialog>
    </>
  )
}

export default App
