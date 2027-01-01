import { useEffect, useState } from 'react'

import {
  Map as MapIcon,
  ClipboardList,
  MessageCircle,
  UserRound,
} from 'lucide-react'

type Props = {
  role: 'driver' | 'logistician'
  view: string
  onMap: () => void
  onOrders: () => void
  onChat: () => void
  onProfile: () => void
}

export function BottomNav({
  role,
  view,
  onMap,
  onOrders,
  onChat,
  onProfile,
}: Props) {
  const items = [
    {
      key: 'home',
      label: 'Карта',
      Icon: MapIcon,
      action: onMap,
      active: view === 'home',
    },
    {
      key: 'orders',
      label: role === 'driver' ? 'Грузы' : 'Заявки',
      Icon: ClipboardList,
      action: onOrders,
      active: ['mine','available'].includes(view),
    },
    {
      key: 'chats',
      label: 'Чат',
      Icon: MessageCircle,
      action: onChat,
      active: view === 'chats',
    },
    {
      key: 'profile',
      label: 'Профиль',
      Icon: UserRound,
      action: onProfile,
      active: view === 'profile',
    },
  ]

  const activeIndex = items.findIndex(item => item.active)

  const [chatNotices,setChatNotices] = useState(0)

  useEffect(() => {
    function receive(event: Event) {
      const value=Number((event as CustomEvent).detail)

      setChatNotices(
        Number.isFinite(value) && value > 0
          ? Math.floor(value) : 0
      )
    }

    window.addEventListener('gp144-chat-notices',receive)

    return () => {
      window.removeEventListener('gp144-chat-notices',receive)
    }
  },[])

  return (
    <nav
      className="gp142-dock gp143-dock"
      aria-label="Основная навигация"
    >
      <div
        className="gp143-slider-track"
        aria-hidden="true"
      >
        <div
          className="gp143-slider"
          style={{
            transform: `translate3d(${Math.max(0,activeIndex)*100}%,0,0)`,
            opacity: activeIndex < 0 ? 0 : 1,
          }}
        >
          <span />
        </div>
      </div>
      {items.map(({key,label,Icon,action,active}) => (
        <button
          key={key}
          type="button"
          className={'gp142-dock-item' + (active ? ' active' : '')}
          aria-current={active ? 'page' : undefined}
          onClick={action}
        >
          <Icon size={25} strokeWidth={2.05} />

          {key === 'chats' && chatNotices > 0 && (
            <b
              className="gp144-unread"
              aria-label={
                'Непрочитанных уведомлений о сообщениях: ' +
                chatNotices
              }
            >
              {chatNotices > 99 ? '99+' : chatNotices}
            </b>
          )}
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
