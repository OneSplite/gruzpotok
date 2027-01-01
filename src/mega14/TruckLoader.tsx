import './truck-loader.css'

type LoaderProps = {
  label?: string
  compact?: boolean
}

export function TruckLoader({
  label = 'Загружаем ГрузПоток…',
  compact = false,
}: LoaderProps) {
  return (
    <div
      className={'gp14-loader' + (compact ? ' compact' : '')}
      role="status"
      aria-live="polite"
    >
      <svg
        viewBox="0 0 260 112"
        fill="none"
        aria-hidden="true"
      >
        <g className="gp14-road">
          <path
            d="M-100 96H390"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray="21 15"
            opacity=".6"
          />
        </g>

        <g className="gp14-truck-body">
          <rect
            x="25" y="20"
            width="133" height="54"
            rx="7"
            fill="#1d2529"
            stroke="currentColor"
            strokeWidth="2.5"
          />

          <path
            d="M34 25V68M150 25V68"
            stroke="currentColor"
            opacity=".25"
            strokeWidth="2"
          />

          <path
            d="M169 29H195Q201 29 205 35L222 55V76H166V36Q166 29 169 29Z"
            fill="currentColor"
          />

          <path
            d="M175 35H194L208 53H175Z"
            fill="#182022"
          />

          <rect
            x="176" y="58"
            width="11" height="2.5"
            rx="1.25"
            fill="#202829"
          />

          <rect
            x="214" y="62"
            width="9" height="5"
            rx="2"
            fill="#fff9bf"
          />

          <path
            d="M25 77H224"
            stroke="currentColor"
            strokeWidth="5"
            strokeLinecap="round"
          />

          <text
            x="91" y="51"
            textAnchor="middle"
            fontSize="12"
            fontWeight="800"
            fill="currentColor"
            fontFamily="system-ui,sans-serif"
          >
            ГРУЗПОТОК
          </text>
        </g>

        {[48,77,150,201].map(x => (
          <g
            key={x}
            transform={`translate(${x} 79)`}
          >
            <circle
              r="13"
              fill="#101619"
              stroke="#56636a"
              strokeWidth="2.2"
            />

            <g className="gp14-wheel">
              <circle
                r="8.5"
                fill="#293237"
                stroke="currentColor"
                strokeWidth="1.5"
              />

              {[0,60,120].map(angle => (
                <path
                  key={angle}
                  d="M0 -7V7"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  transform={`rotate(${angle})`}
                />
              ))}

              <circle r="2.5" fill="#d9e2e5" />
            </g>
          </g>
        ))}

        <g
          className="gp14-speed"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M4 35H16" />
          <path d="M9 46H19" />
          <path d="M2 57H15" />
        </g>
      </svg>

      <span>{label}</span>
    </div>
  )
}
