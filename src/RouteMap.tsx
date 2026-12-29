import { useEffect, useRef } from 'react'

export function RouteMap({ role, from, to, shipments = [] }: {
  role: 'logistician' | 'driver'
  from: string
  to: string
  shipments?: readonly unknown[]
}) {
  const frame = useRef<HTMLIFrameElement>(null)

  function sendPoints() {
    frame.current?.contentWindow?.postMessage(
      { type: 'gp-route-points', from, to }, '*')
  }

  function sendShipments() {
    frame.current?.contentWindow?.postMessage(
      { type: 'gp-shipments', shipments }, '*')
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.data?.type === 'gp-map-ready') { sendPoints(); sendShipments() }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [from, to, shipments])

  useEffect(() => {
    const t = window.setTimeout(sendPoints, 350)
    return () => window.clearTimeout(t)
  }, [from, to])

  useEffect(() => {
    const t = window.setTimeout(sendShipments, 350)
    return () => window.clearTimeout(t)
  }, [shipments])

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
