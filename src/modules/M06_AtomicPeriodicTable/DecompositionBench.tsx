import { useId, type CSSProperties, type ReactNode } from 'react';
import type { HgODecompositionResult, WaterElectrolysisResult } from './m06Engine';
import './DecompositionBench.css';

// Shared SVG paints are local to the instrument, including when two labs are mounted.
function Materials({ id }: { id: string }) {
  const paints = {
    glass: ['#50849677', '#ffffffde', '#ddf5ff42', '#ffffff15', '#b3d9e333', '#79aabb77', '#ffffffbd'],
    chrome: ['#334a59', '#7392a2', '#f1fcff', '#b1c5cf', '#526e7d', '#253f50', '#81a0ad'],
    graphite: ['#192933', '#61737b', '#34464c', '#1b2d32'],
    water: ['#dcf8ff', '#bceafa', '#91d3ee'],
    flame: ['#ffb500', '#ffd85b', '#f9edb1', '#63c6ff', '#2877c9'],
    powder: ['#ffad47', '#f46223', '#cd2f11', '#982210'],
    case: ['#456975', '#204658', '#193644'],
    brass: ['#734218', '#d8a447', '#ffe6a0', '#c18c39', '#88561d'],
    rubber: ['#142029', '#384853', '#61707c', '#273744', '#142029'],
  };
  return (
    <defs>
      {Object.entries(paints).map(([key, colors]) => {
        const vertical = ['water', 'flame', 'powder', 'case', 'rubber'].includes(key);
        return (
          <linearGradient key={key} id={id + key} x2={vertical ? '0%' : '100%'} y2={vertical ? '100%' : '0%'}>
            {colors.map((color, i) => (
              <stop key={i} offset={i / (colors.length - 1)} stopColor={color} />
            ))}
          </linearGradient>
        );
      })}
      <radialGradient id={id + 'silver'} cx=".32" cy=".24" r=".8">
        {['white', '#f5ffff', '#95adbd', '#263747', '#8da4b2', '#eefcff'].map((c, i) => (
          <stop key={i} offset={[0, 0.17, 0.38, 0.6, 0.84, 1][i]} stopColor={c} />
        ))}
      </radialGradient>
      <radialGradient id={id + 'halo'}>
        <stop stopColor="#ffba27" stopOpacity=".65" />
        <stop offset="1" stopColor="#ffb123" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={id + 'shadow'}>
        <stop stopColor="#1e4856" stopOpacity=".28" />
        <stop offset="1" stopColor="#1e4856" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={id + 'air'} cx=".32" cy=".28" r=".73">
        <stop stopColor="white" />
        <stop offset=".4" stopColor="#effdff" stopOpacity=".3" />
        <stop offset="1" stopColor="#5cb3cc" stopOpacity=".55" />
      </radialGradient>
    </defs>
  );
}

function Tank({ id, x, width, level }: { id: string; x: number; width: number; level: number }) {
  return (
    <g>
      <ellipse cx={x + width / 2} cy="307" rx={width * 0.6} ry="13" fill={'url(#' + id + 'shadow)'} />
      <rect
        x={x}
        y={level - 22}
        width={width}
        height={327 - level}
        rx="12"
        fill="#f9fdff"
        stroke="#84a7b0"
        strokeWidth="2"
      />
      <rect
        x={x + 4}
        y={level}
        width={width - 8}
        height={301 - level}
        rx="8"
        fill={'url(#' + id + 'water)'}
      />
      <path d={`M${x + 5} ${level} h${width - 10}`} stroke="#50a9cc" strokeWidth="2" />
      <path
        d={`M${x + 11} ${level - 13} V290 Q${x + 11} 298 ${x + 20} 298 H${x + width - 15}`}
        fill="none"
        stroke="white"
        strokeOpacity=".72"
        strokeWidth="4"
      />
      <rect
        x={x - 4}
        width={width + 8}
        y={level - 27}
        height="8"
        rx="4"
        fill="#e4f5fa"
        stroke="#7299a5"
        strokeWidth="1.4"
      />
      <path d={`M${x} ${level - 24} h${width}`} stroke="white" strokeWidth="2" />
    </g>
  );
}

// Same horizontal scale for both gas columns. Only the presentation interpolates;
// the volume and chemistry are always supplied by the simulation.
function Collector({
  id,
  x,
  top,
  depth,
  count,
  running,
  speed,
  children,
}: {
  id: string;
  x: number;
  top: number;
  depth: number;
  count: number;
  running: boolean;
  speed: number;
  children: ReactNode;
}) {
  const clip = id + 'tube' + x;
  const d = `M-54 276 V${top + 20} Q-54 ${top} -32 ${top} H32 Q54 ${top} 54 ${top + 20} V276`;
  const front = top + depth;
  return (
    <g transform={'translate(' + x + ' 0)'}>
      <clipPath id={clip}>
        <path d={d} />
      </clipPath>
      <g clipPath={'url(#' + clip + ')'}>
        <rect x="-54" y={top} width="108" height="224" fill="#f7fcff" />
        <g className="m6-liquid" style={{ transform: 'translateY(' + front + 'px)' }}>
          <rect x="-54" width="108" height="218" fill={'url(#' + id + 'water)'} />
          <ellipse rx="54" ry="3.8" fill="#d8f7ff" stroke="#59acc7" strokeWidth="1.2" />
        </g>
        {children}
        {running &&
          Array.from({ length: count }, (_, i) => {
            const from = 240 + ((i * 11) % 17);
            const duration = (1.55 + ((i * 13) % 7) * 0.113) / speed;
            return (
              <circle
                key={i}
                cx={(i % 2 ? 1 : -1) * (11 + ((i * 19) % 20))}
                cy={from}
                r={2.3 + ((i * 7) % 11) / 5}
                stroke="#3288a6"
                strokeWidth=".85"
                fill={'url(#' + id + 'air)'}
                className="m6-bubble"
                style={
                  {
                    '--rise': front + 5 - from + 'px',
                    '--drift': (i % 2 ? 6 : -6) + 'px',
                    animationDuration: duration + 's',
                    animationDelay: -(i / count) * duration + 's',
                  } as CSSProperties
                }
              />
            );
          })}
        <path d={d} fill={'url(#' + id + 'glass)'} />
        <path
          d={`M-41 256 V${top + 21} q0 -12 15 -12 h27`}
          stroke="white"
          strokeWidth="4"
          opacity=".84"
          fill="none"
          strokeLinecap="round"
        />
        {Array.from({ length: 13 }, (_, i) => (
          <path key={i} d={`M51 ${top + 10 * i} h${i % 3 ? -7 : -14}`} stroke="#356c82" strokeWidth="1.35" />
        ))}
      </g>
      <path d={d} fill="none" stroke="#5e8998" strokeWidth="2.1" />
      <path d="M-55 276 Q0 284 55 276" fill="none" stroke="#579db4" strokeWidth="1.7" />
      <path d="M-54 274 Q0 282 54 274" fill="none" stroke="white" strokeWidth="2" />
    </g>
  );
}

function Bench({ children, info }: { children: ReactNode; info: ReactNode }) {
  return (
    <div className="m6-decomp">
      <div className="m6-device">{children}</div>
      <aside className="m6-observations">{info}</aside>
    </div>
  );
}

function GasTest({ type, done }: { type: 'H₂' | 'O₂'; done: boolean }) {
  const hydrogen = type === 'H₂';
  return (
    <div className="m6-test-result">
      <svg width="36" height="43" viewBox="0 0 36 43" aria-hidden="true">
        <path d="M5 40L20 20" stroke="#915730" strokeWidth="5" strokeLinecap="round" />
        <path d="M18 22L21 18" stroke={done ? '#f86922' : '#526577'} strokeWidth="5" strokeLinecap="round" />
        {done && (
          <>
            <path d="M20 21Q8 14 21 1Q22 7 27 10Q33 18 20 21" fill={hydrogen ? '#54b6fb' : '#fc8817'} />
            <path d="M20 20Q15 16 22 9Q28 17 20 20" fill={hydrogen ? '#dbf8ff' : '#ffe478'} />
          </>
        )}
      </svg>
      <div>
        <b>{hydrogen ? '氫氣 H₂' : '氧氣 O₂'}</b>
        <p>
          {done
            ? hydrogen
              ? '淡藍火焰，發出爆鳴聲'
              : '帶火星的線香復燃'
            : hydrogen
              ? '等待點燃檢驗'
              : '等待線香檢驗'}
        </p>
      </div>
    </div>
  );
}

export function WaterBench({
  result,
  voltage,
  electrolyte,
  running,
  speed,
  hydrogenTested,
  oxygenTested,
}: {
  result: WaterElectrolysisResult;
  voltage: number;
  electrolyte: boolean;
  running: boolean;
  speed: number;
  hydrogenTested: boolean;
  oxygenTested: boolean;
}) {
  const id = useId();
  return (
    <Bench
      info={
        <>
          <h3>2 H₂O → 2 H₂ ＋ O₂</h3>
          <div className="m6-measure">
            <div>氫氣與氧氣的體積比</div>
            <strong>{result.anodeVolumeMl > 0 ? '2.00 : 1.00' : '待產氣'}</strong>
          </div>
          <GasTest type="H₂" done={hydrogenTested && result.canTestGases} />
          <GasTest type="O₂" done={oxygenTested && result.canTestGases} />
        </>
      }
    >
      <svg viewBox="0 0 720 342" role="img" aria-label="水電解產生氫氣與氧氣體積比二比一實驗裝置">
        <Materials id={id} />
        <Tank id={id} x={68} width={584} level={178} />
        <rect
          x="246"
          y="5"
          width="228"
          height="54"
          rx="12"
          fill={'url(#' + id + 'case)'}
          stroke="#173845"
          strokeWidth="2"
        />
        <path d="M258 9H462" stroke="#8bafb7" opacity=".65" strokeWidth="2" />
        <rect x="307" y="14" width="106" height="36" rx="6" fill="#0b2c32" stroke="#6b8492" />
        <text x="360" y="39" fontSize="23" fill="#a0ffe4">
          {voltage} V
        </text>
        {([false, true] as const).map((positive) => {
          const x = positive ? 503 : 217;
          const terminal = positive ? 449 : 271;
          const wire = positive ? 609 : 111;
          const polarity = positive ? '＋' : '−';
          const color = positive ? '#b84432' : '#235576';
          const gas = positive ? result.anodeVolumeMl : result.cathodeVolumeMl;
          const lead = `M${terminal} 32 C${wire} 32 ${wire} 69 ${wire} 152 V276 Q${wire} 290 ${wire + (positive ? -14 : 14)} 290 H${x} V249`;
          return (
            <g key={x}>
              <path d={lead} stroke={positive ? '#83291f' : '#102f46'} strokeWidth="7" fill="none" />
              <path d={lead} stroke={positive ? '#ed7051' : '#507d9e'} strokeWidth="3.5" fill="none" />
              {running && (
                <g data-testid={positive ? 'm06-flow-positive' : 'm06-flow-negative'}>
                  <path
                    d={lead}
                    className="m6-charge-flow"
                    style={{
                      animationDirection: positive ? 'normal' : 'reverse',
                      animationDuration: 1.65 / speed + 's',
                    }}
                    fill="none"
                    stroke="#f5fff7"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray="1 29"
                  />
                  <path
                    transform={`translate(${wire} 212) scale(1 ${positive ? 1 : -1})`}
                    d="M-11 -10 L0 13 11 -10 0 -5Z"
                    fill="#0369a1"
                    stroke="white"
                    strokeWidth="2"
                  />
                </g>
              )}
              <circle cx={terminal} cy="32" r="14" fill={color} stroke="#d9ecef" strokeWidth="3" />
              <text x={terminal} y="38" fontSize="18" fill="#fff">
                {polarity}
              </text>
              <circle cx={wire} cy="151" r="9" stroke="#e1edf3" strokeWidth="3" fill={color} />
              <text x={x + (positive ? -14 : 14)} y="78" fontSize="18" fill={color}>
                {positive ? '正極 O₂' : '負極 H₂'} ({gas.toFixed(1)} mL)
              </text>
              <Collector
                id={id}
                x={x}
                top={89}
                depth={(gas * 120) / 2000}
                count={positive ? 8 : 16}
                running={running}
                speed={speed}
              >
                <rect x="-12" y="219" width="24" height="55" rx="4" fill={'url(#' + id + 'graphite)'} />
                <ellipse cy="221" rx="11" ry="3" fill="#72818a" />
                <text y="254" fontSize="16" fill="#fff">
                  {polarity}
                </text>
              </Collector>
            </g>
          );
        })}
        <text x="360" y="333" fontSize="16" fill="#34677e">
          {electrolyte ? '水 ＋ NaOH 助導電' : '純水，導電性極低'}
        </text>
      </svg>
    </Bench>
  );
}

export function OxideBench({
  result,
  running,
  speed,
  tested,
  onHeaterToggle,
}: {
  result: HgODecompositionResult;
  running: boolean;
  speed: number;
  tested: boolean;
  onHeaterToggle: () => void;
}) {
  const id = useId();
  const f = result.reactionFraction;
  const paint = (name: string) => 'url(#' + id + name + ')';
  const bedHeight = 19 * Math.sqrt(result.remainingHgOMassG / 21.66);
  return (
    <Bench
      info={
        <>
          <h3>2 HgO → 2 Hg ＋ O₂</h3>
          <div className="m6-measure">
            <div className="m6-reading">
              <span>氧化汞</span>
              <b style={{ color: '#b5381c' }}>{result.remainingHgOMassG.toFixed(2)} g</b>
            </div>
            <div className="m6-reading">
              <span>水銀</span>
              <b>{result.producedHgMassG.toFixed(2)} g</b>
            </div>
            <div className="m6-reading">
              <span>氧氣</span>
              <b>{result.producedO2VolumeMl.toFixed(0)} mL</b>
            </div>
          </div>
          <GasTest type="O₂" done={tested && result.canTestOxygenSplint} />
          <p className="m6-caution">汞有毒，僅供虛擬演示</p>
        </>
      }
    >
      <div className="m6-oxide-stage">
        <svg viewBox="0 0 720 342" role="img" aria-label="氧化汞加熱分解成水銀與氧氣實驗裝置">
          <Materials id={id} />
          <ellipse cx="163" cy="307" rx="165" ry="14" fill={paint('shadow')} />
          {/* Heavy base, stand, and boss head behind the boiling tube. */}
          <rect x="30" y="291" width="268" height="15" rx="5" fill={paint('rubber')} />
          <path d="M30 292L53 280H282L298 292Z" fill="#647a85" />
          <rect x="66" y="24" width="12" height="266" rx="4" fill={paint('chrome')} />
          <rect x="57" y="51" width="31" height="25" rx="5" fill={paint('rubber')} />
          <rect x="39" y="57" width="25" height="12" rx="2" fill={paint('chrome')} />
          <circle cx="72" cy="64" r="7" fill={paint('silver')} />
          <path d="M86 63H254Q267 63 267 76V110" stroke="#4c606e" strokeWidth="10" fill="none" />
          <path d="M86 61H254Q265 61 265 76V110" stroke="#ccdde4" strokeWidth="3" fill="none" />
          <Tank id={id} x={448} width={242} level={198} />
          {/* Oxygen travels through a bent glass tube to the submerged, open mouth. */}
          <path
            d="M371 131L423 137Q466 141 466 173V276Q466 291 481 291H570Q583 291 583 278V251"
            stroke="#588899"
            fill="none"
            strokeWidth="13"
          />
          <path
            d="M371 131L423 137Q466 141 466 173V276Q466 291 481 291H570Q583 291 583 278V251"
            stroke="#e6f7fb"
            fill="none"
            strokeWidth="9"
          />
          <path
            d="M371 129L423 135Q464 139 464 173V276Q464 289 481 289H570Q581 289 581 278V251"
            stroke="#fff"
            fill="none"
            strokeWidth="3"
          />
          <Collector
            id={id}
            x={583}
            top={74}
            depth={(result.producedO2VolumeMl * 140) / 2500}
            count={9}
            running={running}
            speed={speed}
          >
            <rect x="-6" y="251" width="12" height="28" fill={paint('glass')} stroke="#69939e" />
            <ellipse cy="251" rx="6" ry="2" fill="#719eac" />
          </Collector>
          <text x="583" y="55" fontSize="19" fill="#1c6481">
            氧氣 O₂
          </text>
          <text x="569" y="331" fontSize="16" fill="#376375">
            排水集氣
          </text>
          <g transform="translate(132 106) rotate(6)">
            {/* Powder and drops share the tube's local coordinates. */}
            <path d="M264 -28H12A28 28 0 0 0 12 28H264Z" fill="#e0f2f775" stroke="#6e94a2" strokeWidth="2" />
            {f < 1 && (
              <g transform={`translate(9 27) scale(1 ${bedHeight / 20})`}>
                <path
                  d="M-6 -2Q4 -9 13 -10L30 -18L40 -17L45 -21L55 -17L64 -18Q85 -14 102 -1L98 0H1Z"
                  fill={paint('powder')}
                />
                {Array.from({ length: 85 }, (_, i) => {
                  const x = (i * 39) % 95;
                  return (
                    <circle
                      key={i}
                      cx={x}
                      cy={-2 - ((i * 13) % 15) * Math.sin((x / 95) * Math.PI)}
                      r={0.7 + (i % 4) * 0.32}
                      fill={['#c6370b', '#f05a12', '#ffb338', '#922510'][i % 4]}
                    />
                  );
                })}
              </g>
            )}
            {f > 0 &&
              Array.from({ length: 26 }, (_, i) => {
                const s = Math.min(1, Math.sqrt((f * result.initialHgOMassG) / 21.66) * 1.6);
                const r = (2 + ((i * 3) % 7)) * s;
                return (
                  <circle
                    key={i}
                    cx={105 + ((i * 29) % 106)}
                    cy={i % 3 === 0 ? 26 - r : ((i * 17) % 39) - 19}
                    r={r}
                    fill={paint('silver')}
                    stroke="#526875"
                    strokeWidth=".5"
                  />
                );
              })}
            <path d="M264 -27H12A27 27 0 0 0 12 27H264" fill="none" stroke="#a1c4cc" strokeWidth="2" />
            <path
              d="M2 -19Q7 -22 17 -22H221"
              fill="none"
              stroke="white"
              strokeWidth="6"
              strokeLinecap="round"
            />
            <path d="M0 20Q7 24 18 24H232" fill="none" stroke="#fff9" strokeWidth="3" />
            <path d="M235 -24L273 -30V30L235 24Z" fill={paint('rubber')} />
            <rect x="257" y="-31" width="9" height="62" rx="4" fill={paint('glass')} stroke="#557f8f" />
            <path d="M267 0h14" stroke="#e5f5fa" strokeWidth="9" />
            <rect x="124" y="-31" width="26" height="62" rx="6" fill={paint('chrome')} stroke="#556877" />
            <circle cx="137" cy="-9" r="7" fill={paint('silver')} />
            <path d="M133 -8l8 -2" stroke="#425b68" strokeWidth="2" />
          </g>
          <text x="181" y="44" fontSize="17" fill="#ad3916">
            {f === 1 ? '分解完成' : '紅色氧化汞'}
          </text>
          {f > 0 && (
            <>
              <text x="350" y="57" fontSize="17" fill="#334859">
                水銀凝成液珠
              </text>
              <path d="M346 66L319 91" stroke="#546d80" strokeWidth="1.5" />
            </>
          )}
          <g transform="translate(181 0)">
            <ellipse cy="288" rx="67" ry="8" fill={paint('shadow')} />
            <path
              d="M-20 227V240C-72 253 -57 288 -36 289H36C57 288 72 253 20 240V227Z"
              fill="#ecf8fb"
              stroke="#628597"
              strokeWidth="2"
            />
            <path d="M-49 261Q0 267 49 261Q53 280 36 285H-36Q-53 280 -49 261" fill={paint('water')} />
            <ellipse cy="261" rx="48" ry="4" fill="#d2eff6" stroke="#86b6c1" />
            <path d="M1 216Q-3 255 15 281" stroke="#b59f70" strokeWidth="6" fill="none" />
            <path
              d="M-20 227V240C-72 253 -57 288 -36 289H36C57 288 72 253 20 240V227Z"
              fill={paint('glass')}
            />
            <path
              d="M-30 249 Q-47 259 -42 274"
              stroke="white"
              strokeWidth="5"
              strokeLinecap="round"
              fill="none"
            />
            <rect x="-24" y="218" width="48" height="15" rx="5" fill={paint('brass')} stroke="#795530" />
            <rect x="-15" y="210" width="30" height="10" rx="3" fill={paint('chrome')} />
            <rect x="-4" y="201" width="8" height="11" rx="2" fill="#554232" />
            {result.heaterOn && (
              <>
                <ellipse cy="177" rx="47" ry="57" fill={paint('halo')} />
                <g className={running ? 'm6-burn' : ''}>
                  <path d="M0 208C-32 191 -4 172 -2 139C6 166 31 194 0 208" fill={paint('flame')} />
                  <path d="M0 206Q-15 197 0 172Q17 196 0 206" fill="#fffde8" />
                  <path d="M0 206Q-9 198 0 187Q10 197 0 206" fill="#649de1" />
                </g>
              </>
            )}
          </g>
          <text x="180" y="331" fontSize="16" fill="#384e5e">
            {result.heaterOn ? '按燈頭熄滅' : '按燈頭點燃'}
          </text>
        </svg>
        <button
          type="button"
          className="m6-heater-hit"
          data-testid="m06-hgo-heater-toggle"
          aria-label={result.heaterOn ? '熄滅酒精燈' : '點燃酒精燈'}
          aria-pressed={result.heaterOn}
          onClick={onHeaterToggle}
        ></button>
      </div>
    </Bench>
  );
}
