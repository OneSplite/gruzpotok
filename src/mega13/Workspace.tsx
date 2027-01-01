import { createPortal } from 'react-dom'
import { Avatar, PhotoPreview } from '../mega14/Avatar'
import { ScreenBoundary } from '../mega14/ScreenBoundary'
import { TruckLoader } from '../mega14/TruckLoader'
import { useEffect, useRef, useState } from 'react'

import {
  ArrowLeft, ArrowRight, Truck, MessageCircle,
  Phone, Map as MapIcon, Send, Check, AlertTriangle,
  Package, LogOut, Bell, UserRound, RefreshCw,
} from 'lucide-react'

import {
  formatMoney, formatPickup, freightDetails,
} from '../../shared/freight.mjs'

import type { Shipment } from '../../shared/freight.mjs'
import { RouteMap } from '../RouteMap'
import { api, errorText, statusText } from './api'
import type { Account, Vehicle } from './api'

export type Order = Shipment & {
  orderNumber: string
  status: string
  assignmentId?: string
  conversationId?: string
  driver?: {
    fullName: string
    phone: string
    truckNumber: string
    trailerNumber: string
    vehicleType: string
  }
  logistician?: {
    fullName: string
    company?: string
    phone: string
  }
}

type Message = {
  id: string
  body: string
  mine: boolean
  createdAt: string
}

type Conversation = {
  id: string
  orderNumber: string
  from: string
  to: string
  closedAt?: string
  lastMessageAt?: string
}

type Notice = {
  id: string
  title: string
  body: string
  readAt?: string
  createdAt: string
}

type ChatIdentity = {
  name: string
  role: string
  orderNumber: string
  route: string
  phone?: string
}

function Chat({
  id,
  back,
  identity,
}: {
  id: string
  back: () => void
  identity: ChatIdentity
}) {
  const [messages, setMessages] = useState([])

  const scrollPanel = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)

  const nearBottom = useRef(true)
  const loadingPrevious = useRef(false)
  const oldHeight = useRef(0)
  const oldTop = useRef(0)

  const [showDown,setShowDown] = useState(false)

  function scrollToLast(smooth = false) {
    const panel = scrollPanel.current

    if (!panel) return

    panel.scrollTo({
      top:panel.scrollHeight,
      behavior:smooth ? 'smooth' : 'auto',
    })

    nearBottom.current=true
    setShowDown(false)
  }

  function updateScrollPosition() {
    const panel = scrollPanel.current

    if (!panel) return

    const distance =
      panel.scrollHeight-panel.scrollTop-panel.clientHeight

    nearBottom.current = distance < 95

    setShowDown(distance > 160)
  }

  useEffect(() => {
    const panel = scrollPanel.current

    if (!panel || typeof ResizeObserver === 'undefined') {
      return
    }

    const observer = new ResizeObserver(() => {
      if (nearBottom.current && !loadingPrevious.current) {
        requestAnimationFrame(() => scrollToLast())
      }
    })

    observer.observe(panel)

    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const viewport = window.visualViewport

    function adjustChat() {
      if (!nearBottom.current &&
          document.activeElement !== composer.current) {
        return
      }

      requestAnimationFrame(() => {
        requestAnimationFrame(() => scrollToLast())
      })
    }

    viewport?.addEventListener('resize',adjustChat)
    window.addEventListener('orientationchange',adjustChat)

    return () => {
      viewport?.removeEventListener('resize',adjustChat)
      window.removeEventListener('orientationchange',adjustChat)
    }
  }, [])

  useEffect(() => {
    const previous = document.body.style.overflow

    document.body.classList.add('gp142-chat-open')
    document.body.style.overflow = 'hidden'

    const viewport = window.visualViewport

    function adjust() {
      const height = viewport?.height || window.innerHeight
      const offset = viewport?.offsetTop || 0

      document.documentElement.style.setProperty(
        '--gp142-chat-height', height + 'px'
      )

      document.documentElement.style.setProperty(
        '--gp142-chat-top', offset + 'px'
      )
    }

    adjust()

    viewport?.addEventListener('resize', adjust)
    viewport?.addEventListener('scroll', adjust)
    window.addEventListener('resize', adjust)

    return () => {
      viewport?.removeEventListener('resize', adjust)
      viewport?.removeEventListener('scroll', adjust)
      window.removeEventListener('resize', adjust)

      document.body.classList.remove('gp142-chat-open')
      document.body.style.overflow = previous

      document.documentElement.style.removeProperty(
        '--gp142-chat-height'
      )

      document.documentElement.style.removeProperty(
        '--gp142-chat-top'
      )
    }
  }, [])
  const [initialLoading, setInitialLoading] = useState(true)
  const [pageLoading, setPageLoading] = useState(false)
  const firstLoad = useRef(true)
  const historyLoaded = useRef(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [closed, setClosed] = useState(false)
  const [sending, setSending] = useState(false)
  const [more, setMore] = useState(false)

  const end = useRef<HTMLDivElement>(null)
  const pending = useRef<{ text:string; id:string } | null>(null)
  const loading = useRef(false)

  async function load(older = false) {
    if (loading.current) return

    loading.current = true

    if (older) {
      setPageLoading(true)

      const panel = scrollPanel.current

      if (panel) {
        loadingPrevious.current=true
        oldHeight.current=panel.scrollHeight
        oldTop.current=panel.scrollTop
      }
    }

    try {
      const before = older && messages.length
        ? '?before=' + messages[0].id
        : ''

      const result = await api(
        `/conversations/${id}/messages${before}`
      )

      setClosed(result.closed)

      setMessages(previous => {
        const merged = new globalThis.Map<string,Message>()

        for (const m of previous) merged.set(m.id, m)
        for (const m of result.messages) merged.set(m.id, m)

        const list = Array.from(merged.values()).sort(
          (a,b) => a.createdAt.localeCompare(b.createdAt) ||
                   a.id.localeCompare(b.id)
        )

        return list
      })

      if (older) historyLoaded.current = true

      if (older || firstLoad.current || !historyLoaded.current) {
        setMore(Boolean(result.hasMore))
      }

      firstLoad.current = false
      setError('')
    } catch (e) {
      setError(errorText(e))
    } finally {
      loading.current = false

      if (older) {
        requestAnimationFrame(() => {
          const panel = scrollPanel.current

          if (panel) {
            panel.scrollTop =
              oldTop.current +
              panel.scrollHeight -
              oldHeight.current
          }

          loadingPrevious.current=false
        })
      }

      setInitialLoading(false)
      setPageLoading(false)
    }
  }

  useEffect(() => {
    void load()

    const timer = window.setInterval(() => {
      if (!document.hidden) void load()
    }, 3000)

    return () => window.clearInterval(timer)
  }, [id])

  const lastId = messages[messages.length - 1]?.id

  useEffect(() => {
    if (nearBottom.current && !loadingPrevious.current) {
      requestAnimationFrame(() => scrollToLast())
    }
  }, [lastId])

  async function send() {
    const body = value.trim()

    if (!body || sending || closed) return

    setSending(true)

    try {
      if (pending.current?.text !== body) {
        pending.current = {
          text: body,
          id: crypto.randomUUID(),
        }
      }

      await api(`/conversations/${id}/messages`, {
        body,
        clientMessageId: pending.current.id,
      })

      pending.current = null
      nearBottom.current=true

      setValue('')

      if (composer.current) {
        composer.current.style.height='50px'
      }

      await load()

      requestAnimationFrame(() => {
        scrollToLast(true)
      })
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSending(false)
    }
  }

  return createPortal(
    <section
      className="gp142-chat"
      role="dialog"
      aria-modal="true"
      aria-label="Чат перевозки"
    >
      <header className="gp142-chat-header">
        <button
          type="button"
          aria-label="Назад"
          onClick={back}
        >
          <ArrowLeft size={25} />
        </button>

        <Avatar name={identity.name} size={46} />

        <div className="gp142-peer">
          <strong>{identity.name || identity.role}</strong>
          <span>{identity.role}</span>
        </div>

        {identity.phone && (
          <a
            className="gp142-call"
            href={'tel:' + identity.phone}
            aria-label="Позвонить"
          >
            <Phone size={23} />
          </a>
        )}

        <button
          type="button"
          aria-label="Обновить чат"
          onClick={() => void load()}
        >
          <RefreshCw size={21} />
        </button>
      </header>

      <div className="gp142-chat-route">
        <strong>
          {identity.orderNumber
            ? 'GP-' + identity.orderNumber
            : 'Перевозка'}
        </strong>
        <span>{identity.route}</span>
      </div>

      <div
        className="gp13-messages"
        ref={scrollPanel}
        onScroll={updateScrollPosition}
      >
        {more && messages.length > 0 && (
          <button className="gp13-link"
            disabled={pageLoading}
            onClick={() => void load(true)}>
            Показать предыдущие сообщения
          </button>
        )}

        {initialLoading && (
          <TruckLoader compact label="Загружаем переписку…" />
        )}

        {!initialLoading && !messages.length && !error && (
          <div className="gp14-empty-chat">
            <MessageCircle size={38} />
            <strong>Начните переписку</strong>
            <span>Сообщения доступны участникам перевозки.</span>
          </div>
        )}

        {pageLoading && (
          <p className="gp13-muted">Загружаем историю…</p>
        )}

        {messages.map((message,index) => {
          const date = new Date(message.createdAt)
          const previous = messages[index-1]

          const day = date.toLocaleDateString('ru-RU')

          const previousDay = previous
            ? new Date(previous.createdAt)
                .toLocaleDateString('ru-RU')
            : ''

          const today = new Date().toLocaleDateString('ru-RU')

          const yesterdayDate = new Date()

          yesterdayDate.setDate(yesterdayDate.getDate()-1)

          const yesterday = yesterdayDate
            .toLocaleDateString('ru-RU')

          const label = day === today
            ? 'Сегодня'
            : day === yesterday
              ? 'Вчера'
              : date.toLocaleDateString('ru-RU',{
                  day:'numeric',
                  month:'long',
                  year:'numeric',
                })

          return (
            <div key={message.id} className="gp143-message-group">
              {day !== previousDay && (
                <div className="gp143-date">
                  <span>{label}</span>
                </div>
              )}

              <div
                className={
                  'gp13-message' +
                  (message.mine ? ' mine' : '')
                }
              >
                <div>{message.body}</div>

                <time>
                  {date.toLocaleTimeString('ru-RU',{
                    hour:'2-digit',
                    minute:'2-digit',
                  })}
                </time>
              </div>
            </div>
          )
        })}

        <div ref={end} />
      </div>

      {error && (
        <div className="gp13-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            aria-label="Повторить загрузку"
            onClick={() => void load()}
          >
            <RefreshCw size={23} />
          </button>
        </div>
      )}

      {showDown && (
        <button
          type="button"
          className="gp143-scroll-bottom"
          onClick={() => scrollToLast(true)}
          aria-label="К последнему сообщению"
        >
          ↓
        </button>
      )}

      {closed ? (
        <p className="gp13-muted">Беседа закрыта. История сохранена.</p>
      ) : (
        <form
          className="gp13-compose"
          onSubmit={event => {
            event.preventDefault()
            void send()
          }}
        >
          <textarea
            ref={composer}
            rows={1}
            value={value}
            maxLength={4000}
            placeholder="Сообщение…"
            aria-label="Введите сообщение"
            readOnly={sending}
            onFocus={() => {
              nearBottom.current=true
              window.setTimeout(() => scrollToLast(),150)
              window.setTimeout(() => scrollToLast(),350)
            }}
            onChange={event => {
              const input = event.currentTarget

              setValue(input.value)

              input.style.height='auto'
              input.style.height=
                Math.min(122,Math.max(50,input.scrollHeight))+'px'
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' &&
                  (event.ctrlKey || event.metaKey) &&
                  !event.nativeEvent.isComposing) {
                event.preventDefault()
                void send()
              }
            }}
          />

          <button
            className="gp13-primary"
            onMouseDown={event => event.preventDefault()}
            disabled={sending || !value.trim()}
            aria-label="Отправить"
          >
            <Send size={24} />
          </button>
        </form>
      )}
    </section>,
    document.body
  )
}

export function Workspace({
  account,
  orders,
  trips,
  vehicles,
  refresh,
  selected,
  select,
  view,
  setView,
  connectionError,
}: {
  account: Account
  orders: Order[]
  trips: Order[]
  vehicles: Vehicle[]
  refresh: () => Promise<void>
  selected: string
  select: (id:string) => void
  view: string
  setView: (value:string) => void
  connectionError: string
}) {
  const driver = account.role === 'driver'

  const nameParts = (account.fullName || '')
    .trim()
    .split(/\\s+/)
    .filter(Boolean)

  const displayName = nameParts.length === 3
    ? nameParts[1]
    : nameParts[0] || 'Профиль'

  const [profileHintHidden,setProfileHintHidden] = useState(false)

  const profileHint = !account.phoneVerified
    ? 'Телефон ещё не подтверждён'
    : driver && !vehicles.length
      ? 'Добавьте транспорт в профиль'
      : ''

  const [conversationSearch,setConversationSearch] = useState('')

  const [vehicleId, setVehicleId] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [map, setMap] = useState(false)
  const [filter, setFilter] = useState('all')
  const [chat, setChat] = useState('')
  const [conversations, setConversations] = useState([])
  const [notices, setNotices] = useState<Notice[]>([])
  const [unread, setUnread] = useState(0)

  const previousChatNotice = useRef<string | null>(null)
  const noticeInitialized = useRef(false)

  const [incomingAlert,setIncomingAlert] =
    useState<Notice | null>(null)

  useEffect(() => {
    const count = notices.filter(
      notice =>
        (notice as Notice & {type?:string}).type === 'chat_message' &&
        !notice.readAt
    ).length

    window.dispatchEvent(
      new CustomEvent('gp144-chat-notices',{
        detail:count,
      })
    )

    const last = notices.find(
      notice =>
        (notice as Notice & {type?:string}).type === 'chat_message'
    )

    if (!last) return

    if (noticeInitialized.current &&
        previousChatNotice.current !== last.id &&
        !last.readAt &&
        !chat) {
      setIncomingAlert(last)
    }

    previousChatNotice.current=last.id
    noticeInitialized.current=true
  },[notices,chat])

  useEffect(() => {
    if (!incomingAlert) return

    const timer = window.setTimeout(
      () => setIncomingAlert(null),
      6500
    )

    return () => window.clearTimeout(timer)
  },[incomingAlert])
  const [chatListError, setChatListError] = useState('')
  const [chatListLoading, setChatListLoading] = useState(false)
  const [chatRetry, setChatRetry] = useState(0)

  const current = [...trips, ...orders].find(item => item.id === selected)

  function chatIdentity(conversationId: string): ChatIdentity {
    const assigned = [...trips, ...orders].find(
      order => order.conversationId === conversationId
    )

    const conversation = conversations.find(
      c => c.id === conversationId
    )

    const person = driver
      ? assigned?.logistician
      : assigned?.driver

    const from = assigned?.from || conversation?.from || ''
    const to = assigned?.to || conversation?.to || ''

    return {
      name: person?.fullName || '',
      role: driver ? 'Логист' : 'Водитель',
      orderNumber: assigned?.orderNumber ||
        conversation?.orderNumber || '',
      route: from && to ? from + ' → ' + to : '',
      phone: person?.phone,
    }
  }

  useEffect(() => {
    setVehicleId(vehicles.find(v => v.primary)?.id || vehicles[0]?.id || '')
  }, [vehicles.map(v => v.id).join(',')])

  useEffect(() => {
    setMap(false)
    setError('')
  }, [selected, view])

  useEffect(() => {
    setChat('')
  }, [view, selected])

  useEffect(() => {
    let active = true
    let pending = false

    async function noticesUpdate() {
      if (pending) return

      pending = true

      try {
        const result = await api('/notifications')

        if (active) {
          if (!noticeInitialized.current) {
            const initial = Array.isArray(result.notifications)
              ? result.notifications : []

            previousChatNotice.current =
              initial.find((n: {type:string}) =>
                n.type === 'chat_message'
              )?.id || null

            noticeInitialized.current=true
          }

          setNotices(Array.isArray(result.notifications)
            ? result.notifications : [])
          setUnread(Number(result.unread) || 0)
        }
      } catch (e) {
        if (active && view === 'notices') {
          setError(errorText(e))
        }
      } finally {
        pending = false
      }
    }

    void noticesUpdate()

    const timer = window.setInterval(() => {
      if (!document.hidden) void noticesUpdate()
    }, 6000)

    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [view])

  useEffect(() => {
    if (view !== 'chats') return

    let active = true
    let pending = false

    async function conversationsUpdate() {
      if (pending) return

      pending = true

      try {
        const result = await api('/conversations')

        if (!Array.isArray(result.conversations)) {
          throw new Error('INVALID_CONVERSATION_LIST')
        }

        if (active) {
          setConversations(
            [...result.conversations].sort(
              (a,b) => {
                const t1 = a.lastMessageAt
                  ? Date.parse(a.lastMessageAt) : 0

                const t2 = b.lastMessageAt
                  ? Date.parse(b.lastMessageAt) : 0

                return t2-t1
              }
            )
          )
          setChatListError('')
        }
      } catch (e) {
        if (active) setChatListError(errorText(e))
      } finally {
        if (active) setChatListLoading(false)
        pending = false
      }
    }

    setChatListLoading(true)

    void conversationsUpdate()

    const timer = window.setInterval(() => {
      if (!document.hidden && !chat) {
        void conversationsUpdate()
      }
    }, 6500)

    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [view, chatRetry, chat])

  function navigate(next: string) {
    setChat('')
    select('')
    setView(next)
    window.scrollTo({ top: 0 })
  }

  function openOrder(id: string) {
    select(id)
    window.scrollTo({ top: 0 })
  }

  async function action(kind: string) {
    if (!current || busy) return

    let reason: string | undefined

    if (kind === 'release' || kind === 'dispute') {
      const entered = window.prompt(
        kind === 'release'
          ? 'Укажите причину отказа'
          : 'Опишите проблему'
      )

      if (!entered?.trim()) return

      reason = entered.trim()
    } else {
      const prompts: Record<string,string> = {
        accept: 'Подтвердить принятие груза?',
        start: 'Начать перевозку?',
        finish: 'Подтвердить завершение рейса?',
        cancel: 'Отменить эту заявку?',
      }

      if (!window.confirm(prompts[kind])) return
    }

    setBusy(true)
    setError('')

    try {
      if (kind === 'accept') {
        await api(`/shipments/${current.id}/accept`, { vehicleId })
      } else {
        await api(`/shipments/${current.id}/action`, {
          action: kind,
          reason,
        })
      }

      await refresh()

      if (kind === 'release' || kind === 'cancel') {
        navigate('mine')
      } else if (kind === 'accept') {
        setView('mine')
      }
    } catch (e) {
      setError(errorText(e))
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    if (busy) return

    setBusy(true)

    try {
      await api('/auth/logout', {})
      window.location.reload()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  const source = view === 'available'
    ? orders
    : driver ? trips : orders

  const displayed = source.filter(item => {
    if (view === 'available' || filter === 'all') return true

    if (filter === 'active') {
      return ['accepted','in_transit','dispute'].includes(item.status)
    }

    return item.status === filter
  })

  const contact = driver
    ? current?.logistician
    : current?.driver

  return (
    <div className="gp13-work" data-view={view}>
      <div className="gp13-toolbar">
        <button onClick={() => navigate('profile')}>
          <Avatar name={account.fullName} size={40} />
          <span className="gp143-first-name">{displayName}</span>
        </button>

        <button onClick={() => navigate('notices')}>
          <Bell size={23} />
          {unread > 0 && <b>{unread}</b>}
        </button>
      </div>

      {profileHint &&
       !profileHintHidden &&
       !selected &&
       view === 'home' && (
        <div className="gp143-hint">
          <button
            className="gp143-hint-open"
            type="button"
            onClick={() => navigate('profile')}
          >
            <div>
              <strong>Завершите настройку профиля</strong>
              <span>{profileHint}</span>
            </div>
            <ArrowRight size={19} />
          </button>

          <button
            type="button"
            className="gp143-hint-close"
            aria-label="Скрыть подсказку"
            onClick={() => setProfileHintHidden(true)}
          >
            ×
          </button>
        </div>
      )}

      <div className="gp13-tabs">
        <button
          className={view === 'home' && !selected ? 'chosen' : ''}
          onClick={() => navigate('home')}
        >
          {driver ? 'Карта' : 'Новая заявка'}
        </button>

        {driver && (
          <button
            className={view === 'available' ? 'chosen' : ''}
            onClick={() => navigate('available')}
          >
            Грузы
          </button>
        )}

        <button
          className={view === 'mine' ? 'chosen' : ''}
          onClick={() => navigate('mine')}
        >
          {driver ? 'Мои рейсы' : 'Мои заявки'}
        </button>
      </div>

      {incomingAlert && !chat && (
        <div
          className="gp144-incoming"
          role="status"
          aria-live="polite"
        >
          <MessageCircle size={24} />

          <button
            type="button"
            onClick={() => {
              setIncomingAlert(null)
              navigate('chats')
            }}
          >
            <strong>Новое сообщение</strong>
            <span>Открыть переписку</span>
          </button>

          <button
            className="gp144-dismiss"
            type="button"
            aria-label="Закрыть"
            onClick={() => setIncomingAlert(null)}
          >
            ×
          </button>
        </div>
      )}

      {connectionError && (
        <div className="gp13-error">
          {connectionError}
          <button onClick={() => void refresh()}>
            <RefreshCw size={16} />
          </button>
        </div>
      )}

      {error && <p className="gp13-error">{error}</p>}

      {chat ? (
        <ScreenBoundary key={chat}>
          <Chat
            key={chat}
            id={chat}
            identity={chatIdentity(chat)}
            back={() => setChat('')}
          />
        </ScreenBoundary>
      ) : selected ? (
        current ? (
          <section className="gp13-sheet">
            <div className="gp13-heading">
              <button onClick={() => select('')}>
                <ArrowLeft size={25} />
              </button>
              <h2>GP-{current.orderNumber}</h2>
              <span className={'gp13-status ' + current.status}>
                {statusText(current.status)}
              </span>
            </div>

            <div className="gp13-route">
              <strong>{current.from}</strong>
              {current.stops.map((stop,i) => (
                <span key={i}>· {stop}</span>
              ))}
              <strong>{current.to}</strong>
            </div>

            <div className="gp13-summary">
              <span>{current.distanceKm ? `${current.distanceKm} км` : '—'}</span>
              <span>{current.weight} т</span>
              <strong>{formatMoney(current.price)}</strong>
            </div>

            <div className="gp13-tabs">
              <button
                className={!map ? 'chosen' : ''}
                onClick={() => setMap(false)}
              >
                <Package size={22} /> Груз
              </button>
              <button
                className={map ? 'chosen' : ''}
                onClick={() => setMap(true)}
              >
                <MapIcon size={22} /> Карта
              </button>
            </div>

            {map ? (
              <RouteMap
                role="logistician"
                from={current.from}
                to={current.to}
                stops={current.stops.join(', ')}
              />
            ) : (
              <dl className="gp13-details">
                <dt>Груз</dt><dd>{current.cargo}</dd>
                <dt>Дата</dt><dd>{formatPickup(current.date)}</dd>
                <dt>Оплата</dt><dd>{current.paymentMethod}</dd>

                {current.loadingAddress && (
                  <><dt>Погрузка</dt><dd>{current.loadingAddress}</dd></>
                )}

                {current.unloadingAddress && (
                  <><dt>Выгрузка</dt><dd>{current.unloadingAddress}</dd></>
                )}

                {freightDetails(current).map(([label,value]) => (
                  <div className="gp13-detail-row" key={label}>
                    <dt>{label}</dt><dd>{value}</dd>
                  </div>
                ))}

                {current.notes && (
                  <><dt>Комментарий</dt><dd>{current.notes}</dd></>
                )}
              </dl>
            )}

            {contact && (
              <div className="gp13-contact">
                <div className="gp142-contact-line">
                  <Avatar name={contact.fullName} size={50} />
                  <strong>{contact.fullName}</strong>
                </div>
                <small>{driver ? 'Логист' : 'Назначенный водитель'}</small>

                {current.driver && (
                  <span>
                    {current.driver.vehicleType} · {current.driver.truckNumber}
                    {' / '}{current.driver.trailerNumber}
                  </span>
                )}

                <div className="gp13-pair">
                  <a href={'tel:' + contact.phone} className="gp13-secondary">
                    <Phone size={22} /> Позвонить
                  </a>

                  {current.conversationId && (
                    <button
                      className="gp13-secondary"
                      onClick={() => setChat(current.conversationId!)}
                    >
                      <MessageCircle size={22} /> Чат
                    </button>
                  )}
                </div>
              </div>
            )}

            {driver && current.status === 'new' && (
              <>
                <select
                  className="gp13-select"
                  value={vehicleId}
                  onChange={event => setVehicleId(event.target.value)}
                >
                  {vehicles.map(vehicle => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.vehicleType} · {vehicle.truckNumber}
                    </option>
                  ))}
                </select>

                <button
                  className="gp13-primary"
                  disabled={busy || !vehicleId}
                  onClick={() => void action('accept')}
                >
                  <Truck size={19} /> Принять груз
                </button>
              </>
            )}

            {driver &&
             current.status === 'accepted' &&
             current.loadingAddress && (
              <div className="gp144-pickup">
                <strong>Место погрузки</strong>

                <span>
                  {current.from}, {current.loadingAddress}
                </span>

                <a
                  className="gp13-secondary"
                  href={
                    'geo:0,0?q=' +
                    encodeURIComponent(
                      current.from + ', ' +
                      current.loadingAddress
                    )
                  }
                  onClick={event => {
                    if (!window.confirm(
                      'Передать адрес погрузки установленному ' +
                      'навигатору? Проверьте точку назначения ' +
                      'и ограничения грузового транспорта.'
                    )) {
                      event.preventDefault()
                    }
                  }}
                >
                  <MapIcon size={22} />
                  Доехать до погрузки
                </a>

                <small>
                  Открывается установленный навигатор.
                  Адрес и грузовые ограничения требуют проверки.
                </small>
              </div>
            )}

            {driver && current.status === 'accepted' && (
              <>
                <button
                  className="gp13-primary"
                  disabled={busy}
                  onClick={() => void action('start')}
                >
                  Начать рейс <ArrowRight size={19} />
                </button>

                <button
                  className="gp13-danger"
                  disabled={busy}
                  onClick={() => void action('release')}
                >
                  Отказаться от заказа
                </button>
              </>
            )}

            {driver && current.status === 'in_transit' && (
              <button
                className="gp13-primary"
                disabled={busy}
                onClick={() => void action('finish')}
              >
                <Check size={19} /> Завершить рейс
              </button>
            )}

            {!driver && current.status === 'new' && (
              <button
                className="gp13-danger"
                disabled={busy}
                onClick={() => void action('cancel')}
              >
                Отменить заявку
              </button>
            )}

            {['accepted','in_transit'].includes(current.status) && (
              <button
                className="gp13-danger"
                disabled={busy}
                onClick={() => void action('dispute')}
              >
                <AlertTriangle size={16} /> Открыть спор
              </button>
            )}
          </section>
        ) : (
          <section className="gp13-sheet">
            <p>Заявка недоступна или данные ещё загружаются.</p>
            <button className="gp13-secondary" onClick={() => select('')}>
              Вернуться
            </button>
          </section>
        )
      ) : view === 'profile' ? (
        <section className="gp13-sheet">
          <h2>Мой профиль</h2>

          <PhotoPreview name={account.fullName} />

          <div className="gp142-profile-role">
            {driver ? 'Водитель' : 'Логист'}
          </div>

          <div className="gp14-version">ГрузПоток · MEGA 14.4</div>
          <strong>{account.fullName}</strong>
          <p>{account.phone}</p>
          <p className="gp13-muted">
            {account.phoneVerified ? 'Телефон подтверждён' : 'Телефон не подтверждён'}
          </p>

          {vehicles.map(v => (
            <div className="gp13-contact" key={v.id}>
              <strong>{v.vehicleType}</strong>
              <span>Тягач: {v.truckNumber}</span>
              <span>Прицеп: {v.trailerNumber}</span>
            </div>
          ))}

          <button
            className="gp13-danger"
            disabled={busy}
            onClick={() => void logout()}
          >
            <LogOut size={17} /> Выйти из аккаунта
          </button>
        </section>
      ) : view === 'chats' ? (
        <section className="gp142-inbox">
          <div className="gp142-inbox-title">
            <h2>Переписка</h2>
            <span>{conversations.length}</span>
          </div>

          {conversations.length > 0 && (
            <div className="gp143-search">
              <input
                type="search"
                value={conversationSearch}
                placeholder="Имя, маршрут или номер заказа"
                aria-label="Поиск бесед"
                onChange={event =>
                  setConversationSearch(event.target.value)
                }
              />
            </div>
          )}

          {chatListLoading && !conversations.length && (
            <TruckLoader compact label="Загружаем беседы…" />
          )}

          {chatListError && (
            <div className="gp13-error" role="alert">
              <span>{chatListError}</span>
              <button onClick={() => setChatRetry(old => old + 1)}>
                Повторить
              </button>
            </div>
          )}

          {!chatListLoading &&
           !chatListError &&
           !conversations.length && (
            <p className="gp13-muted">
              Беседы появятся после назначения водителя.
            </p>
          )}

          {conversations.filter(c => {
            const query = conversationSearch
              .trim()
              .toLocaleLowerCase('ru')

            if (!query) return true

            const person = chatIdentity(c.id)

            return [
              person.name,
              person.role,
              c.from,
              c.to,
              'GP-' + c.orderNumber,
            ].join(' ').toLocaleLowerCase('ru').includes(query)
          }).map(c => {
            const person = chatIdentity(c.id)

            return (
              <button
                type="button"
                className="gp142-dialog"
                key={c.id}
                onClick={() => setChat(c.id)}
              >
                <Avatar name={person.name} size={56} />

                <div className="gp142-dialog-body">

                  <div className="gp142-dialog-title">
                    <strong>{person.name || person.role}</strong>
                    <span>GP-{c.orderNumber}</span>
                  </div>

                  <div className="gp142-dialog-route">
                    {c.from} → {c.to}
                  </div>

                  <small className="gp143-dialog-info">
                    <span>
                      {c.closedAt
                        ? 'История переписки'
                        : person.role}
                    </span>

                    {c.lastMessageAt && (
                      <time>
                        {new Date(c.lastMessageAt)
                          .toLocaleString('ru-RU',{
                            day:'2-digit',
                            month:'2-digit',
                            hour:'2-digit',
                            minute:'2-digit',
                          })}
                      </time>
                    )}
                  </small>

                </div>

                <ArrowRight size={19} />
              </button>
            )
          })}
        </section>
      ) : view === 'notices' ? (
        <section className="gp13-sheet">
          <h2>Уведомления</h2>

          <details className="gp144-channels">
            <summary>Уведомления в мессенджерах</summary>

            <div>
              <span>В приложении</span>
              <strong>Включены</strong>
            </div>

            {['Telegram','MAX','WhatsApp'].map(channel => (
              <div key={channel}>
                <span>{channel}</span>
                <small>Не подключён</small>
              </div>
            ))}

            <p>
              Внешняя доставка требует подключения и подтверждения
              аккаунта мессенджера.
            </p>
          </details>

          {!notices.length && <p className="gp13-muted">Новых уведомлений нет</p>}

          {notices.map(n => (
            <button
              className="gp13-order"
              key={n.id}
              onClick={async () => {
                try {
                  if (!n.readAt) {
                    await api(`/notifications/${n.id}/read`, {})

                    setNotices(old => old.map(notice =>
                      notice.id === n.id
                        ? { ...notice, readAt: new Date().toISOString() }
                        : notice
                    ))

                    setUnread(old => Math.max(0, old - 1))
                  }
                } catch (e) {
                  setError(errorText(e))
                }
              }}
            >
              <strong>{!n.readAt ? '● ' : ''}{n.title}</strong>
              <span>{n.body}</span>
              <small>{new Date(n.createdAt).toLocaleString('ru-RU')}</small>
            </button>
          ))}
        </section>
      ) : ['mine','available'].includes(view) ? (
        <section className="gp13-sheet listings">
          <h2>
            {view === 'available'
              ? 'Доступные грузы'
              : driver ? 'Мои рейсы' : 'Мои заявки'}
          </h2>

          {view === 'mine' && (
            <div className="gp13-filters">
              {[
                ['all','Все'],
                ...(!driver ? [['new','Новые']] : []),
                ['active','Активные'],
                ['completed','Завершённые'],
                ...(!driver ? [['cancelled','Отменённые']] : []),
              ].map(([key,label]) => (
                <button
                  key={key}
                  className={filter === key ? 'chosen' : ''}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {!displayed.length && (
            <p className="gp13-muted">Пока нет заказов в этом разделе.</p>
          )}

          {displayed.map(item => (
            <button
              className="gp13-order"
              key={item.id}
              onClick={() => openOrder(item.id)}
            >
              <div className="gp13-order-top">
                <strong>GP-{item.orderNumber}</strong>
                <span className={'gp13-status ' + item.status}>
                  {statusText(item.status)}
                </span>
              </div>

              <b>{item.from} → {item.to}</b>

              <span>
                {item.cargo} · {item.weight} т · {formatPickup(item.date)}
              </span>

              <strong>{formatMoney(item.price)}</strong>

              {!driver && item.driver && (
                <small>Водитель: {item.driver.fullName}</small>
              )}
            </button>
          ))}
        </section>
      ) : null}
    </div>
  )
}
