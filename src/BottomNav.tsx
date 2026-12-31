import { Map, ClipboardList, MessageCircle, UserRound } from 'lucide-react'

export function BottomNav({
  role,
  onChat,
}: {
  role: 'driver' | 'logistician'
  onChat: () => void
}) {
  const go = (selector: string) => {
    document.querySelector(selector)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })
  }

  const items = [
    { label: 'Карта', Icon: Map, action: () => go('.gp-route-map-block') },
    { label: 'Заявки', Icon: ClipboardList, action: () => go('.listings') },
    { label: 'Чат', Icon: MessageCircle, action: onChat },
    {
      label: 'Профиль',
      Icon: UserRound,
      action: () => go(role === 'driver'
        ? '.driver-registration, .topbar'
        : '.topbar'),
    },
  ]

  return (
    <nav className="gp-nav11" aria-label="Основная навигация">
      {items.map(({ label, Icon, action }) => (
        <button
          key={label}
          type="button"
          onClick={action}
          className="gp-nav11-item"
        >
          <Icon size={19} strokeWidth={2} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
