import { useId } from 'react';
import type { M06_ELEMENT_SAMPLES } from './m06Engine';

type Sample = (typeof M06_ELEMENT_SAMPLES)[number];

// Coordinates follow the circuit lab's 160-unit battery, knife switch and lamp.
const leftWire = 'M90 90 H78 Q46 90 46 122 V216 Q46 248 78 248 H232';
const rightWire = 'M568 248 H722 Q754 248 754 216 V154 Q754 122 722 122 H690';
const lampTrace = 'H610 V74 H625 V54 L618 42 L610 56 L602 42 L595 54 V90 H530';
const electronPath = leftWire + ' H568 ' + rightWire.slice(9) + ' ' + lampTrace + ' H250';

function Clip({ mirrored = false }: { mirrored?: boolean }) {
  return (
    <g transform={mirrored ? 'translate(800 0) scale(-1 1)' : undefined}>
      <path
        d="M246 235 L292 229 L319 237 L351 236 L348 246 L307 249 L348 251 L351 261 L317 260 L290 266 L246 260 Z"
        fill="#cbd5e1"
        stroke="#536676"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M300 238 L332 241 M300 258 L332 255" fill="none" stroke="#fff" strokeWidth="3" />
      <rect x="218" y="233" width="65" height="30" rx="7" fill={mirrored ? '#b45337' : '#365664'} />
      <path d="M230 240 H271" stroke="white" opacity=".35" strokeWidth="3" strokeLinecap="round" />
      <circle cx="294" cy="248" r="6" fill="#64748b" stroke="white" strokeWidth="2" />
    </g>
  );
}

export function ConductivityBench({
  sample,
  closed,
  onToggle,
}: {
  sample: Sample;
  closed: boolean;
  onToggle: () => void;
}) {
  const uid = useId();
  const brightness = closed ? sample.bulbBrightnessRatio : 0;
  const lit = brightness > 0;
  const graphite = sample.id === 'graphite';
  const block = sample.id === 'silicon' || sample.id === 'sulfur';
  const label = sample.id === 'sulfur' ? '硫塊' : sample.sampleFormZh;
  return (
    <svg viewBox="0 0 800 340" className="block h-full w-full select-none" aria-label="串聯電路導電性實驗">
      <defs>
        <radialGradient id={uid + 'halo'}>
          <stop stopColor="#facc15" />
          <stop offset=".55" stopColor="#fde047" stopOpacity=".68" />
          <stop offset="1" stopColor="#fef08a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={uid + 'material'} x2="0" y2="1">
          <stop stopColor={sample.appearanceColorHex} />
          <stop offset=".32" stopColor={graphite ? '#64748b' : '#fff'} stopOpacity={block ? 0.5 : 0.83} />
          <stop offset=".7" stopColor={sample.appearanceColorHex} />
          <stop offset="1" stopColor="#0f172a" stopOpacity=".56" />
        </linearGradient>
      </defs>
      <g strokeLinecap="round" fill="none" strokeWidth="8">
        <path d={leftWire} stroke="#546e65" />
        <path d={rightWire} stroke="#b8734c" />
        <path d="M250 90 H320 M480 90 H530" stroke="#b8734c" />
      </g>
      {/* Adapted directly from public/labs/circuit/sim.js batteryShape and lampShape. */}
      <g transform="translate(90 30)" fontWeight="bold">
        <path d="M0 60 H15 M149 60 H160" stroke="#697f83" strokeWidth="6" />
        <rect x="24" y="18" width="108" height="80" rx="8" fill="#285364" />
        <ellipse cx="24" cy="58" rx="12" ry="40" fill="#183b4b" />
        <ellipse cx="132" cy="58" rx="12" ry="40" fill="#d5aa51" />
        <rect x="140" y="45" width="12" height="27" rx="3" fill="#cbd0ca" stroke="#7d8985" strokeWidth="2" />
        <path d="M12 33 V83" stroke="#d2dad1" strokeWidth="3" />
        <text x="33" y="41" fill="#dce9e5" fontSize="22">
          −
        </text>
        <text x="115" y="40" fill="#fff8e0" fontSize="20">
          +
        </text>
      </g>
      <g transform="translate(530 12)">
        <circle cx="80" cy="33" r="62" opacity={brightness} fill={'url(#' + uid + 'halo)'} />
        {lit &&
          Array.from({ length: 7 }, (_, i) => (
            <path
              key={i}
              transform={'rotate(' + (i * 35 - 105) + ' 80 33)'}
              d="M80 -6 V-10"
              stroke="#eab308"
              strokeWidth="4"
              strokeLinecap="round"
              opacity={brightness}
            />
          ))}
        <circle cx="80" cy="33" r="30" fill={lit ? '#fff7c2' : '#e3e2ce'} stroke="#9b925f" strokeWidth="3" />
        <path d="M59 56 L59 69 H101 V56" fill="#dddcc8" stroke="#9b925f" strokeWidth="2" />
        <rect x="55" y="67" width="50" height="23" rx="4" fill="#859594" stroke="#546d70" strokeWidth="2" />
        <path d="M56 72 L104 68 M56 80 L104 76 M56 88 L104 84" stroke="#dce1d7" strokeWidth="3" />
        <path d="M80 66 V98" stroke="#fff6df" strokeWidth="11" />
        <rect x="58" y="91" width="44" height="7" rx="3" fill="#483c39" stroke="#f5e7c7" strokeWidth="1.5" />
        <path d="M72 98 H88 L85 104 H75 Z" fill="#c5aa63" stroke="#785d35" strokeWidth="2" />
        <path d="M0 78 H65 V42" fill="none" stroke="#657f85" strokeWidth="4" />
        <path d="M95 42 V62 H80 V110 H160" fill="none" stroke="#657f85" strokeWidth="4" />
        <path
          d="M65 42 L72 30 80 44 88 30 95 42"
          stroke={lit ? '#f59e0b' : '#806d50'}
          strokeWidth="3"
          fill="none"
        />
        <path d="M62 27 Q65 15 76 15" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" />
      </g>
      <g
        data-testid="m06-btn-circuit"
        tabIndex={0}
        role="button"
        aria-pressed={closed}
        aria-label={closed ? '斷開開關' : '閉合開關'}
        onClick={onToggle}
        className="cursor-pointer outline-teal-700 group"
        onKeyDown={(event) => {
          if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) {
            event.preventDefault();
            onToggle();
          }
        }}
        transform="translate(320 30)"
      >
        <rect
          x="-8"
          y="-16"
          width="176"
          height="162"
          rx="18"
          fill="#ccfbf1"
          className="opacity-0 group-hover:opacity-60"
        />
        <rect x="18" y="25" width="124" height="75" rx="12" fill="#526c65" />
        <circle cx="38" cy="60" r="7" fill="#d5c591" />
        <circle cx="122" cy="60" r="7" fill="#d5c591" />
        <path d="M0 60 H38 M122 60 H160" stroke="#65858b" strokeWidth="5" />
        <path
          d={closed ? 'M38 60 L122 60' : 'M38 60 L112 18'}
          stroke="#ebc56a"
          strokeWidth="9"
          strokeLinecap="round"
        />

        <rect x="17" y="105" width="126" height="35" rx="17" fill="#0f766e" />
        <text x="80" y="129" fontSize="18" fontWeight="bold" textAnchor="middle" fill="white">
          {closed ? '點我斷開' : '點我閉合'}
        </text>
      </g>
      <g>
        <rect
          x="324"
          y={graphite ? 235 : 225}
          width="152"
          height={graphite ? 26 : 46}
          rx={graphite ? 13 : 5}
          fill={sample.appearanceColorHex}
        />
        <rect
          x="324"
          y={graphite ? 235 : 225}
          width="152"
          height={graphite ? 26 : 46}
          rx={graphite ? 13 : 5}
          fill={'url(#' + uid + 'material)'}
          stroke="#334155"
          strokeOpacity=".45"
        />
        {block && (
          <path
            d="M352 226 L374 245 L397 226 L432 257 L445 226 M360 270 L374 245 L412 270 L432 257 L448 270"
            fill="none"
            stroke="#334155"
            opacity=".28"
            strokeWidth="2"
          />
        )}
        <Clip />
        <Clip mirrored />
      </g>
      {/* Electrochemistry lab terminals and negative-charge markers, app.js drawWires. */}
      {[90, 250, 320, 480, 530, 690].map((x) => (
        <g key={x} transform={'translate(' + x + ' ' + (x === 690 ? 122 : 90) + ')'}>
          <circle r="10" fill="white" stroke="#28765f" strokeWidth="3" />
          <circle r="3" fill="#28765f" />
        </g>
      ))}
      <g textAnchor="middle" fill="#334155" fontSize="18" fontWeight="bold">
        <text x="170" y="158">
          電池
        </text>
        <text x="610" y="158">
          燈泡
        </text>
        <text x="400" y="307">
          {label}
        </text>
      </g>
      {lit &&
        Array.from({ length: 19 }, (_, i) => (
          <g key={i} pointerEvents="none" aria-hidden="true">
            <circle r="8" fill="#b24063" stroke="#fff" strokeWidth="1.2" />
            <text y="4" textAnchor="middle" fontSize="13" fontWeight="bold" fill="white">
              −
            </text>
            <animateMotion
              path={electronPath}
              dur="12s"
              begin={(-12 * i) / 19 + 's'}
              repeatCount="indefinite"
            />
          </g>
        ))}
    </svg>
  );
}
