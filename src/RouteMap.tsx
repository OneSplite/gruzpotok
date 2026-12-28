import { useEffect, useRef } from 'react'

export function RouteMap({ role, from, to }: {
  role: 'logistician' | 'driver'
  from: string
  to: string
}) {
  const frame = useRef<HTMLIFrameElement>(null)

  function send() {
    frame.current?.contentWindow?.postMessage(
      { type: 'gp-route-points', from, to }, '*')
  }

  // Карта сообщает о готовности — отправляем текущие города.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.data?.type === 'gp-map-ready') send()
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [from, to])

  // Поля изменились — обновляем точки на карте.
  useEffect(() => {
    const timer = window.setTimeout(send, 350)
    return () => window.clearTimeout(timer)
  }, [from, to])

  return (
    <section className="gp-route-map-block" aria-label="Карта маршрута">
      <div className="gp-route-map-heading">Карта маршрута</div>

      <iframe
        ref={frame}
        className="gp-route-map-frame"
        src={`/gp-route-map/index.html?mode=${role}`}
        title="Интерактивная карта маршрута"
      />

      <p className="gp-route-map-caption">
        Точки берутся из полей маршрута, маркеры можно двигать.
        Расстояние и время — расчётные, по дорогам.
      </p>
    </section>
  )
}
