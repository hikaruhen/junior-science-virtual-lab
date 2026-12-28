import { useId, useState, useEffect } from 'react';
import type { M06_ELEMENT_SAMPLES } from './m06Engine';

type Sample = (typeof M06_ELEMENT_SAMPLES)[number];

// Coordinates follow the circuit lab's 160-unit battery, knife switch and lamp.
const leftWire = 'M90 90 H78 Q46 90 46 122 V216 Q46 248 78 248 H266';
const rightWire = 'M534 248 H722 Q754 248 754 216 V154 Q754 122 722 122 H690';
const lampTrace = 'H610 V74 H625 V54 L618 42 L610 56 L602 42 L595 54 V90 H530';
const electronPath = leftWire + ' H534 ' + rightWire.slice(9) + ' ' + lampTrace + ' H250';

// Each half pivots about the same rivet. The teeth rest on the specimen's two faces.
function Clip({
  mirror,
  halfHeight,
  steel,
  open,
  animate,
  toggle,
}: {
  mirror: boolean;
  halfHeight: number;
  steel: string;
  open: boolean;
  animate: boolean;
  toggle: () => void;
}) {
  const paint = mirror ? '#b53b28' : '#244354';
  return (
    <g
      onClick={toggle}
      className="cursor-pointer"
      transform={mirror ? 'translate(800 0) scale(-1 1)' : undefined}
    >
      <g transform="translate(266 248)">
        {[-1, 1].map((sign) => (
          <g key={sign} transform={'scale(1 ' + sign + ')'}>
            <g
              style={{
                animation: animate ? 'm06-clip .85s ease both' : undefined,
                transform: open ? 'rotate(15deg)' : 'rotate(0)',
                transition: 'transform .25s ease',
              }}
            >
              <path
                d={
                  'M-66 18 L-5 -6 Q4 -9 22 0 L51 ' +
                  (halfHeight + 3) +
                  ' H94 L88 ' +
                  (halfHeight + 13) +
                  ' H53 L9 12 L-56 38Z'
                }
                fill={steel}
                stroke="#455e70"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path
                d={'M53 ' + (halfHeight + 4) + ' l4 -4 4 4 4 -4 4 4 4 -4 4 4 4 -4 4 4 4 -4 4 4'}
                fill="#dae4e9"
                stroke="#384f62"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              <path
                d="M-70 18 L-23 3 L-15 24 L-62 41 Q-70 40 -70 18"
                fill={paint}
                stroke="#24394c"
                strokeWidth="1.4"
              />
              <path d="M-64 23 L-30 12" stroke="#fff" opacity=".4" strokeWidth="3" strokeLinecap="round" />
              <path
                d={'M15 5 L51 ' + (halfHeight + 8) + ' H81'}
                stroke="#fff"
                strokeWidth="2"
                fill="none"
                opacity=".9"
              />
            </g>
          </g>
        ))}
        <circle r="11" fill={steel} stroke="#334155" strokeWidth="2" />
        <circle r="5" fill="#506477" />
        <path d="M-3 2 L3 -2" stroke="#cedce5" strokeWidth="2" />
      </g>
    </g>
  );
}

// The arrows show conventional current along the external conductors. The optional
// particles travel in the opposite direction on the actual circuit path.
const arrowRoutes = [
  'M260 90 H316',
  'M486 90 H530',
  'M699 122 H722 Q754 122 754 154 V216 Q754 248 722 248 H605',
  'M195 248 H78 Q46 248 46 216 V122 Q46 90 78 90 H86',
];
function Current({ electrons }: { electrons: boolean }) {
  return (
    <g data-testid="m06-current" aria-label="傳統電流由正極經外電路流向負極" pointerEvents="none">
      {arrowRoutes.map((path, i) => {
        const n = i < 2 ? 1 : 3;
        return (
          <g key={path}>
            {Array.from({ length: n }, (_, j) => (
              <g key={j}>
                <animateMotion
                  path={path}
                  rotate="auto"
                  dur={i < 2 ? '0.85s' : '4s'}
                  begin={i < 2 ? '-.42s' : (-4 * (j + 0.42)) / n + 's'}
                  repeatCount="indefinite"
                />
                <path
                  transform={electrons ? 'translate(0 -16)' : undefined}
                  d="M-11 -10 L12 0 L-11 10 L-6 0Z"
                  stroke="white"
                  fill="#0369a1"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </g>
            ))}
          </g>
        );
      })}
      <path
        d="M420 280 H380 m10 -7 -10 7 10 7"
        stroke="#0369a1"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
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
  const [electrons, setElectrons] = useState(false);
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(true);
  useEffect(() => {
    setOpen(false);
    setChanging(true);
    const timer = window.setTimeout(() => setChanging(false), 850);
    return () => window.clearTimeout(timer);
  }, [sample.id]);
  function switchCircuit() {
    setChanging(false);
    setOpen(false);
    onToggle();
  }
  function toggleClip() {
    setChanging(false);
    if (closed) onToggle();
    setOpen(!open);
  }
  const brightness = closed ? sample.bulbBrightnessRatio : 0;
  const lit = brightness > 0;
  const graphite = sample.id === 'graphite';
  const block = sample.id === 'silicon' || sample.id === 'sulfur';
  const label = sample.id === 'sulfur' ? '硫塊' : sample.sampleFormZh;
  return (
    <div className="flex h-full flex-col">
      <svg
        viewBox="0 0 800 324"
        className="block min-h-0 flex-1 w-full select-none"
        aria-label="串聯電路導電性實驗"
      >
        <defs>
          <linearGradient id={uid + 'steel'} x2="0" y2="1">
            <stop stopColor="#73899c" />
            <stop offset=".27" stopColor="#f8fcff" />
            <stop offset=".58" stopColor="#a5bccb" />
            <stop offset=".86" stopColor="#e4eff4" />
            <stop offset="1" stopColor="#8194a3" />
          </linearGradient>
          <linearGradient id={uid + 'battery'} x2="0" y2="1">
            <stop stopColor="#132d39" />
            <stop offset=".25" stopColor="#527e90" />
            <stop offset=".52" stopColor="#285364" />
            <stop offset="1" stopColor="#102d39" />
          </linearGradient>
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
          <rect x="24" y="18" width="108" height="80" rx="8" fill={'url(#' + uid + 'battery)'} />
          <ellipse cx="24" cy="58" rx="12" ry="40" fill="#183b4b" />
          <ellipse cx="132" cy="58" rx="12" ry="40" fill="#d5aa51" />
          <rect
            x="140"
            y="45"
            width="12"
            height="27"
            rx="3"
            fill="#cbd0ca"
            stroke="#7d8985"
            strokeWidth="2"
          />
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
          <circle
            cx="80"
            cy="33"
            r="30"
            fill={lit ? '#fff7c2' : '#e3e2ce'}
            stroke="#9b925f"
            strokeWidth="3"
          />
          <path d="M59 56 L59 69 H101 V56" fill="#dddcc8" stroke="#9b925f" strokeWidth="2" />
          <rect x="55" y="67" width="50" height="23" rx="4" fill="#859594" stroke="#546d70" strokeWidth="2" />
          <path d="M56 72 L104 68 M56 80 L104 76 M56 88 L104 84" stroke="#dce1d7" strokeWidth="3" />
          <path d="M80 66 V98" stroke="#fff6df" strokeWidth="11" />
          <rect
            x="58"
            y="91"
            width="44"
            height="7"
            rx="3"
            fill="#483c39"
            stroke="#f5e7c7"
            strokeWidth="1.5"
          />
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
          onClick={switchCircuit}
          className="cursor-pointer outline-teal-700 group"
          onKeyDown={(event) => {
            if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) {
              event.preventDefault();
              switchCircuit();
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
          <g
            key={sample.id}
            style={{ animation: changing && !closed ? 'm06-place .85s ease both' : undefined }}
          >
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
          </g>
          {[false, true].map((mirror) => (
            <Clip
              key={sample.id + String(mirror)}
              mirror={mirror}
              halfHeight={graphite ? 13 : 23}
              steel={'url(#' + uid + 'steel)'}
              open={open}
              animate={changing && !closed}
              toggle={toggleClip}
            />
          ))}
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
          <text x="400" y="313">
            {label}
          </text>
        </g>
        {lit && <Current electrons={electrons} />}
        {lit && electrons && (
          <g data-testid="m06-electrons">
            {Array.from({ length: 19 }, (_, i) => (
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
          </g>
        )}
      </svg>
      <div className="flex flex-wrap justify-center items-center gap-x-4 gap-y-1 p-1 text-sm font-bold bg-white border-t border-slate-200">
        <span className="text-sky-800" aria-live="polite">
          {lit ? '電流　正極 → 負極' : closed ? '燈泡不亮，樣本不導電' : '開關斷開，沒有電流'}
        </span>
        <button
          type="button"
          data-testid="m06-electron-toggle"
          aria-pressed={electrons}
          onClick={() => setElectrons(!electrons)}
          className="min-h-11 rounded-xl px-3 border aria-pressed:bg-rose-50 aria-pressed:text-rose-800 aria-pressed:border-rose-300"
        >
          {electrons ? '電子　負極 → 正極　✓' : '顯示電子移動'}
        </button>
        <button
          type="button"
          data-testid="m06-clip-toggle"
          aria-pressed={open}
          className="rounded-xl min-h-11 px-3 bg-slate-100 text-slate-800"
          onClick={toggleClip}
        >
          {open ? '夾緊樣本' : '鬆開鱷魚夾'}
        </button>
      </div>
    </div>
  );
}
