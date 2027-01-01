import { useState } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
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

  const section = useRef<HTMLElement>(null)

  const [expanded,setExpanded] = useState(false)

  const smallRect = useRef<DOMRect | null>(null)
  const animation = useRef<Animation | null>(null)
  const toggleButton = useRef<HTMLButtonElement>(null)

  function resizeMap() {
    frame.current?.contentWindow?.postMessage(
      {type:'gp-resize-map'},
      window.location.origin
    )
  }

  function mapMotion(
    element: HTMLElement,
    from: DOMRect,
    opening: boolean
  ) {
    if (!element.animate ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        from.width < 1 ||
        from.height < 1) {
      return null
    }

    const to = element.getBoundingClientRect()

    if (!to.width || !to.height) return null

    const transform =
      'translate3d(' +
      (from.left-to.left) + 'px,' +
      (from.top-to.top) + 'px,0) scale(' +
      from.width/to.width + ',' +
      from.height/to.height + ')'

    const first = {
      transform,
      borderRadius:'24px',
    }

    const last = {
      transform:'translate3d(0,0,0) scale(1,1)',
      borderRadius:'0px',
    }

    return element.animate(
      opening ? [first,last] : [last,first],
      {
        duration: opening ? 300 : 175,
        easing:'cubic-bezier(.22,.85,.25,1)',
        fill:'both',
      }
    )
  }

  function openMap() {
    if (!section.current || expanded) return

    smallRect.current=section.current.getBoundingClientRect()

    setExpanded(true)
  }

  function closeMap() {
    if (!section.current || !expanded) return

    const element = section.current

    animation.current?.cancel()
    animation.current = null

    const rect = smallRect.current

    const motion = rect
      ? mapMotion(element,rect,false)
      : null

    let finished = false

    function restore() {
      if (finished) return

      finished = true

      if (motion) {
        motion.onfinish = null
        motion.oncancel = null
      }

      setExpanded(false)

      requestAnimationFrame(() => {
        motion?.cancel()

        resizeMap()

        toggleButton.current?.focus({
          preventScroll:true,
        })

        requestAnimationFrame(resizeMap)

        window.setTimeout(resizeMap,130)
      })
    }

    if (!motion) {
      restore()
      return
    }

    animation.current = motion

    motion.onfinish = restore
    motion.oncancel = restore

    window.setTimeout(restore,260)
  }

  useEffect(() => {
    if (!expanded || !section.current) return

    const element=section.current

    const previous=document.body.style.overflow

    document.body.classList.add('gp143-map-open')
    document.body.style.overflow='hidden'

    const original=smallRect.current

    if (original) {
      const motion=mapMotion(element,original,true)

      animation.current=motion

      if (motion) {
        motion.onfinish=() => {
          motion.cancel()
          animation.current=null
          resizeMap()
        }
      }
    }

    function key(event: KeyboardEvent) {
      if (event.key==='Escape') {
        event.preventDefault()
        closeMap()
      }
    }

    function message(event: MessageEvent) {
      if (event.origin!==window.location.origin ||
          event.source!==frame.current?.contentWindow) return

      if (event.data?.type==='gp-open-shipment') {
        setExpanded(false)
      }
    }

    window.addEventListener('keydown',key)
    window.addEventListener('message',message)

    const timer=window.setTimeout(resizeMap,430)

    resizeMap()

    return () => {
      animation.current?.cancel()
      animation.current=null

      window.clearTimeout(timer)
      window.removeEventListener('keydown',key)
      window.removeEventListener('message',message)

      document.body.classList.remove('gp143-map-open')
      document.body.style.overflow=previous
    }
  },[expanded])

  useEffect(() => {
    const element = frame.current

    if (!element) return

    const resize = () => {
      if (!element.clientWidth || !element.clientHeight) return

      element.contentWindow?.postMessage(
        { type: 'gp-resize-map' },
        window.location.origin
      )
    }

    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(resize)
      : null

    observer?.observe(element)

    window.addEventListener('resize', resize)
    window.addEventListener('pageshow', resize)

    const timer = window.setTimeout(resize, 600)

    return () => {
      window.clearTimeout(timer)
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pageshow', resize)
    }
  }, [])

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
    <section
      ref={section}
      className={
        'gp-route-map-block gp143-map' +
        (expanded ? ' expanded' : '')
      }
      aria-label="Карта маршрута"
    >
      <div className="gp-route-map-heading gp143-map-heading">
        <span>Карта маршрута</span>

        <button
          ref={toggleButton}
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? 'Свернуть карту' : 'На весь экран'}
          onClick={expanded ? closeMap : openMap}
        >
          {expanded
            ? <Minimize2 size={25} />
            : <Maximize2 size={25} />}

          <span>{expanded ? 'Свернуть' : 'Раскрыть'}</span>
        </button>
      </div>
      <iframe
        ref={frame}
        className="gp-route-map-frame"
        src={`/gp-route-map/index.html?mode=${role}&release=14.1`}
        title="Интерактивная карта маршрута"
      />
      <p className="gp-route-map-caption">
        Коснитесь карты или переместите маркер.
        Поставьте точку на карте — адрес подставится в поле.
      </p>
    </section>
  )
}
