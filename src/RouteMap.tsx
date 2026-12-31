import { useEffect, useRef } from 'react'

export function RouteMap({ role, from, to, shipments = [], onPick, stops = '', onReset }: {
  role: 'logistician' | 'driver'
  from: string
  to: string
  shipments?: readonly unknown[]
  stops?: string
  onReset?: () => void
  onPick?: (index: 0 | 1, name: string) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)

  function sendPoints() {
    frame.current?.contentWindow?.postMessage(
      { type: 'gp-route-points', from, to, stops }, window.location.origin)
  }
  function sendShipments() {
    frame.current?.contentWindow?.postMessage(
      { type: 'gp-shipments', shipments }, window.location.origin)
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if(event.origin!==window.location.origin) return
      if(event.source!==frame.current?.contentWindow) return
      const d = event.data
      if(d?.type==='gp-reset') onReset?.()
      if (d?.type === 'gp-map-ready') { sendPoints(); sendShipments() }
      if(d?.type==='gp-point-picked' &&
        (d.index===0 || d.index===1) &&
        typeof d.name==='string' && d.name.trim()){
        onPick?.(d.index,d.name.trim())
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [from, to, stops, shipments, onPick, onReset])

  useEffect(() => {
    const t = window.setTimeout(sendPoints, 450)
    return () => window.clearTimeout(t)
  }, [from, to, stops])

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
        Коснитесь карты или переместите маркер.
        Поставьте точку на карте — адрес подставится в поле.
      </p>
    </section>
  )
}
