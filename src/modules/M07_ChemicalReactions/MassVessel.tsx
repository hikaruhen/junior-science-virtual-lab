import { useId } from 'react';

interface Props {
  gas: boolean;
  closed: boolean;
  progress: number;
  reading: number;
  selected: boolean;
}

// Both scales are tared before adding the same mass of reactants.
export function MassVessel({ gas, closed, progress: p, reading, selected }: Props) {
  const id = useId();
  const paint = (name: string) => 'url(#' + id + name + ')';
  const raised = Math.sqrt(p);
  const r = 22 + 33 * raised;
  const top = 90 - 74 * raised;
  const mid = top + r * 0.94;
  const glass = closed
    ? 'M169 136 V166 Q169 172 163 181 L102 273 Q95 288 113 291 H287 Q305 288 298 273 L237 181 Q231 172 231 166 V136'
    : 'M94 144 Q110 150 110 161 V277 Q110 291 125 291 H275 Q290 291 290 277 V145';
  const left = closed ? 138 : 110;
  const w = 200 - left;
  const active = gas && p > 0 && p < 1;
  const fog = !gas ? Math.min(1, p * 5) * (1 - 0.82 * p) : 0;
  const liquidY = closed ? 220 : 213;
  return (
    <svg
      viewBox="0 0 400 385"
      className="m7m-vessel"
      role="img"
      aria-label={(closed ? '密閉容器' : '開放燒杯') + '天平讀數 ' + reading.toFixed(2) + ' g'}
    >
      <defs>
        <linearGradient id={id + 'glass'}>
          {['#35739166', '#ffffffef', '#b1d9ed59', '#ffffff1a', '#c1ddea47', '#fbffffd5', '#417b9b77'].map(
            (v, i) => (
              <stop key={v} offset={[0, 0.08, 0.18, 0.4, 0.77, 0.92, 1][i]} stopColor={v} />
            ),
          )}
        </linearGradient>
        <linearGradient id={id + 'water'} x2="0" y2="1">
          <stop stopColor="#d2f3fd" />
          <stop offset=".78" stopColor="#89d1ed" />
          <stop offset="1" stopColor="#66b7d7" />
        </linearGradient>
        <linearGradient id={id + 'steel'} x2="0.2" y2="1">
          <stop stopColor="#d4e2ec" />
          <stop offset=".33" stopColor="#fff" />
          <stop offset=".65" stopColor="#a9c0d0" />
          <stop offset="1" stopColor="#67808f" />
        </linearGradient>
        <linearGradient id={id + 'housing'} x2="0" y2="1">
          <stop stopColor="#688899" />
          <stop offset=".2" stopColor="#344f61" />
          <stop offset="1" stopColor="#102d3e" />
        </linearGradient>
        <radialGradient id={id + 'balloon'} cx=".32" cy=".28" r=".78">
          <stop stopColor="#ffbdad" />
          <stop offset=".34" stopColor="#fa746b" />
          <stop offset=".82" stopColor="#df3655" />
          <stop offset="1" stopColor="#aa2344" />
        </radialGradient>
        <radialGradient id={id + 'bubble'} cx=".25" cy=".2" r=".8">
          <stop stopColor="#fff" />
          <stop offset=".6" stopColor="#ffffff22" />
          <stop offset="1" stopColor="#fff" />
        </radialGradient>
        <clipPath id={id + 'liquid'}>
          <path d={glass + 'Z'} />
        </clipPath>
      </defs>
      <ellipse cx="200" cy="372" rx="170" ry="10" fill="#2f5462" opacity=".13" />
      {[72, 280].map((x) => (
        <rect key={x} x={x} y="356" width="47" height="18" rx="5" fill="#102d3e" />
      ))}
      <rect
        x="45"
        y="302"
        width="310"
        height="65"
        rx="15"
        stroke="#204155"
        strokeWidth="2"
        fill={paint('housing')}
      />
      <rect
        x="68"
        y="288"
        width="264"
        height="23"
        rx="8"
        stroke="#536d7b"
        strokeWidth="2"
        fill={paint('steel')}
      />
      <path d="M70 299 H330" stroke="#607f8d" strokeWidth="2" />
      <rect x="109" y="317" width="182" height="42" rx="6" fill="#e1f7ee" stroke="#112c39" strokeWidth="3" />
      <circle cx="77" cy="338" r="6" fill={selected ? '#7dffbe' : '#91a6b5'} />
      <path d="M313 334h18m-18 6h18m-18 6h18" stroke="#9bb7c3" strokeWidth="2" strokeLinecap="round" />
      <text
        x="200"
        y="349"
        textAnchor="middle"
        data-testid={selected ? 'm07-mass-reading' : undefined}
        fontFamily="monospace"
        fontWeight="bold"
        fontSize="33"
        fill="#143c3e"
      >
        {reading.toFixed(2)} g
      </text>
      <ellipse cx="200" cy="290" rx="100" ry="5" fill="#284759" opacity=".25" />
      <g clipPath={paint('liquid')}>
        <rect x="95" y={liquidY} width="210" height="80" fill={paint('water')} />
        <ellipse cx="200" cy={liquidY} rx={w} ry="5.5" fill="#c9ebf8" stroke="#5196b8" strokeWidth="1.5" />
        {!gas && (
          <g>
            <rect x="98" y={liquidY} width="204" height="80" fill="white" opacity={fog} />
            {Array.from({ length: 85 }, (_, i) => {
              const fraction = ((i * 17) % 89) / 89;
              const phase = Math.min(1, Math.max(0, (p - fraction * 0.36) * 1.65));
              const y = liquidY + 6 + ((i * 3.72) % 42);
              return (
                <circle
                  key={i}
                  cx={120 + ((i * 33.3) % 160)}
                  cy={y + (282 - y) * phase}
                  r={1.5 + (i % 4)}
                  opacity={Math.min(1, phase * 7)}
                  fill="white"
                />
              );
            })}
            <path
              d="M98 290 Q117 279 141 283 T185 280 T236 281 T302 281 V300 H98Z"
              transform={'translate(0 ' + (8 - 19 * p) + ')'}
              fill="white"
              stroke="#a5bbc5"
              strokeWidth="1.2"
              opacity={Math.min(1, p * 3)}
            />
          </g>
        )}
        {active &&
          Array.from({ length: 45 }, (_, i) => {
            const t = (i * 0.618 + p * (3.3 + (i % 6) * 0.49)) % 1;
            const x = 200 + Math.sin(52 * i) * (w - 6) + Math.sin(6 * t + i) * 4;
            return (
              <circle
                key={i}
                cx={x}
                cy={282 - (282 - liquidY) * t}
                r={(1.5 + (i % 4) * 0.78) * (0.65 + 0.5 * t)}
                fill={paint('bubble')}
                stroke="#4484a3"
                strokeWidth=".7"
                opacity={Math.min(1, p * 32, (1 - p) * 16)}
              />
            );
          })}
      </g>
      <path d={glass} fill={paint('glass')} stroke="#477187" strokeWidth="2.5" strokeLinejoin="round" />
      <path
        d={closed ? 'M178 145V166 Q178 174 173 182 L135 241' : 'M122 159V260 Q122 279 136 279'}
        fill="none"
        stroke="white"
        strokeWidth="6"
        strokeLinecap="round"
        opacity=".9"
      />
      <path
        d={closed ? 'M226 171L286 264' : 'M278 158V248'}
        stroke="#f9ffff"
        strokeWidth="3"
        opacity=".86"
        strokeLinecap="round"
      />
      {Array.from({ length: 6 }, (_, i) => (
        <path
          key={i}
          d={
            'M' +
            (closed ? 246 + i * 6 : 287) +
            ' ' +
            ((closed ? 219 : 176) + i * (closed ? 9 : 16)) +
            'h-' +
            (i % 2 ? 12 : 21)
          }
          stroke="#34647a"
          strokeWidth="2"
        />
      ))}
      {!closed && (
        <>
          <path
            d="M94 144Q159 135 290 145 Q230 153 109 148Z"
            fill="#e5f5fc"
            stroke="#527488"
            strokeWidth="2"
          />
          {gas && p > 0 && (
            <g opacity={Math.min(1, p * 12)}>
              <text x="200" y="52" textAnchor="middle" fill="#ab481d" fontSize="21" fontWeight="700">
                CO₂ 逸散
              </text>
              {[0, 1, 2].map((i) => {
                const t = (p * 3 + i * 0.38) % 1;
                return (
                  <g
                    key={i}
                    transform={'translate(' + (150 + i * 50) + ' ' + (112 + (1 - t) * 62) + ')'}
                    fill="none"
                    stroke="#ca5726"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.48 + 0.5 * Math.sin(t * Math.PI)}
                  >
                    <path d="M0 25V-22 M-8 -13 L0 -22 8 -13" />
                  </g>
                );
              })}
            </g>
          )}
        </>
      )}
      {closed && (
        <>
          <rect
            x="164"
            y="131"
            width="72"
            height="13"
            rx="6"
            fill={paint('steel')}
            stroke="#607f92"
            strokeWidth="1.5"
          />
          {gas ? (
            <g>
              <g
                transform={
                  'skewX(' +
                  Math.max(0, 1 - 10 * p) * -31 +
                  ') translate(' +
                  Math.max(0, 1 - 10 * p) * 80 +
                  ' 0)'
                }
              >
                <path
                  d={`M172 139 Q174 130 186 123 C188 ${mid + r} ${200 - r} ${mid + r * 0.78} ${200 - r} ${mid}
                   C${200 - r} ${top - 13} ${200 + r} ${top - 13} ${200 + r} ${mid}
                   C${200 + r} ${mid + r * 0.78} 212 ${mid + r} 214 123 Q226 130 228 139Z`}
                  fill={paint('balloon')}
                  stroke="#ab3348"
                  strokeWidth="1.7"
                />
                {p > 0 && (
                  <ellipse
                    cx={200 - r * 0.42}
                    cy={mid - r * 0.48}
                    rx={r * 0.22}
                    ry={r * 0.1}
                    fill="#fff"
                    opacity=".66"
                    transform={'rotate(-39 ' + (200 - r * 0.42) + ' ' + (mid - r * 0.48) + ')'}
                  />
                )}
              </g>
              <rect
                x="165"
                y="133"
                width="70"
                height="11"
                rx="5.5"
                fill="#eb5561"
                stroke="#952946"
                strokeWidth="1.7"
              />
              <path d="M172 136H223" stroke="#ffb5a2" strokeWidth="2" />
            </g>
          ) : (
            <path d="M166 117H234L229 143H171Z" fill="#395564" stroke="#18394c" strokeWidth="2" />
          )}
        </>
      )}
    </svg>
  );
}
