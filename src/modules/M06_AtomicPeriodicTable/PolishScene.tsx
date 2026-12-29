import { memo, useId, type ReactNode } from 'react';
import type { M06_ELEMENT_SAMPLES } from './m06Engine';

type Sample = (typeof M06_ELEMENT_SAMPLES)[number];

// Matte, shadow, midtone, highlight. A fresh facet of silicon also reflects light.
const finishes = {
  copper: ['#905c47', '#793921', '#dc824d', '#ffe4bd'],
  aluminum: ['#a6b0b5', '#667888', '#dae3eb', '#ffffff'],
  iron: ['#686d70', '#303e48', '#889aaa', '#e2edf2'],
  graphite: ['#40464c', '#232b31', '#3f4651', '#697078'],
  sulfur: ['#ddb83b', '#ca9416', '#f2ce47', '#f9dd66'],
  silicon: ['#4b5058', '#1c2634', '#47576b', '#afc6dc'],
};

const grain = (i: number) => (((Math.sin(i * 784.2) * 7005.13) % 1) + 1) % 1;
const Grain = memo(function Grain({ polished }: { polished: boolean }) {
  return (
    <>
      {Array.from({ length: polished ? 92 : 210 }, (_, i) => {
        const x = grain(i) * 255,
          y = grain(i + 93) * 125;
        const len = polished ? grain(i + 17) * 100 + 13 : 2 + grain(i + 12) * 12;
        return (
          <path
            key={i}
            d={`M${x} ${y} l${len} ${polished ? 0 : (grain(i + 56) - 0.5) * 6}`}
            stroke={i % 2 ? '#fff' : '#1d1919'}
            strokeWidth={polished ? 0.65 : 1.2}
            opacity={polished ? 0.13 : 0.1}
          />
        );
      })}
    </>
  );
});

export function PolishScene({
  sample,
  count,
  elapsed,
  drag,
  dragging,
  tool,
}: {
  sample: Sample;
  count: number;
  elapsed: number | null;
  drag: number;
  dragging: boolean;
  tool: (children: ReactNode) => ReactNode;
}) {
  const uid = useId();
  const paint = (name: string) => 'url(#' + uid + name + ')';
  const [dull, dark, base, light] = finishes[sample.id];
  const shiny = sample.hasMetallicLuster;
  const active = elapsed !== null;
  const t = elapsed ?? 0;
  const smooth = (x: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, x)))) / 2;
  // Settle the abrasive on the plate, sweep twice, then lift it clear for comparison.
  const x = dragging
    ? drag
    : !active
      ? 0
      : t < 110
        ? -80 * smooth(t / 110)
        : t < 710
          ? -80 * Math.cos(((t - 110) / 600) * Math.PI * 2)
          : -80 * (1 - smooth((t - 710) / 120));
  const lift = dragging ? 1 : active ? Math.min(smooth(t / 110), 1 - smooth((t - 710) / 120)) : 0;
  const cleaned = shiny ? [0, 0.68, 0.86, 1] : [0, 0.46, 0.65, 0.82];
  const sweep = active ? Math.max(0, Math.min(1, (x + 80) / 160)) : 0;
  const previous = active && t >= 110 ? count - 1 : count;
  const reveal = dragging ? (drag + 80) / 160 : active && t >= 110 && t < 410 ? sweep : 1;
  const amount = cleaned[previous] ?? 0;
  const polish = cleaned[dragging ? Math.min(3, count + 1) : count];
  return (
    <>
      <defs>
        <linearGradient id={uid + 'rough'} x1="0" y1="0" x2=".3" y2="1">
          <stop stopColor={dull} />
          <stop offset=".42" stopColor={base} />
          <stop offset="1" stopColor={dull} />
        </linearGradient>
        <linearGradient id={uid + 'metal'} x1="0" y1="0" x2="1" y2=".28">
          {[dark, base, light, base, dark, base, light, base].map((color, i) => (
            <stop key={i} offset={[0, 0.13, 0.29, 0.42, 0.61, 0.78, 0.92, 1][i]} stopColor={color} />
          ))}
        </linearGradient>
        <linearGradient id={uid + 'matte'} x1="0" y1="0" x2=".1" y2="1">
          <stop stopColor={light} />
          <stop offset=".62" stopColor={base} />
          <stop offset="1" stopColor={base} />
        </linearGradient>
        <linearGradient id={uid + 'handle'} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#ffdaa2" />
          <stop offset=".31" stopColor="#da9455" />
          <stop offset=".94" stopColor="#96441e" />
          <stop offset="1" stopColor="#773c24" />
        </linearGradient>
        <clipPath id={uid + 'top'}>
          <rect width="258" height="125" rx="6" />
        </clipPath>
        <pattern id={uid + 'pits'} width="37" height="29" patternUnits="userSpaceOnUse">
          {Array.from({ length: 39 }, (_, i) => (
            <circle
              key={i}
              cx={grain(i) * 37}
              cy={grain(i + 18) * 29}
              r={0.35 + grain(i + 1) * 1.2}
              fill={i % 2 ? 'white' : '#272222'}
              opacity={grain(i + 87) * 0.22}
            />
          ))}
        </pattern>
      </defs>
      <path d="M400 72V246" stroke="#cedae1" strokeWidth="2" strokeDasharray="5 8" />
      {[false, true].map((right) => (
        <g transform={`translate(${right ? 442 : 100} 93)`} key={String(right)}>
          <rect x="4" y="19" width="260" height="130" rx="12" fill="#26465b" opacity=".09" />
          <rect y="7" width="258" height="131" rx="7" fill={dark} />
          <rect y="6" width="258" height="129" rx="7" fill={dull} />
          <g clipPath={paint('top')}>
            <rect width="258" height="125" fill={paint('rough')} />
            <rect width="258" height="125" fill="#34302b" opacity=".18" />
            <rect width="258" height="125" fill={paint('pits')} />
            <Grain polished={false} />
            {right && (
              <>
                <rect width="258" height="125" fill={paint(shiny ? 'metal' : 'matte')} opacity={amount} />
                <rect
                  width={258 * reveal}
                  height="125"
                  fill={paint(shiny ? 'metal' : 'matte')}
                  opacity={1 - (1 - polish) / (1 - amount || 1)}
                />
                <g opacity={polish}>
                  <Grain polished />
                </g>
                {shiny && active && t > 410 && (
                  <path
                    d={`M${(t - 410) * 1.03 - 36} -5 l-60 140`}
                    stroke="white"
                    opacity=".22"
                    strokeWidth="29"
                  />
                )}
              </>
            )}
            <rect
              width="258"
              height="125"
              rx="6"
              stroke="#fff"
              strokeOpacity=".45"
              strokeWidth="3"
              fill="none"
            />
          </g>
          <text
            x="129"
            y="174"
            textAnchor="middle"
            fontSize="23"
            fontWeight="700"
            fill={right ? '#0f766e' : '#475569'}
          >
            {right ? (count ? '打磨後' : '待打磨') : '打磨前'}
          </text>
        </g>
      ))}
      {tool(
        <g transform={`translate(${571 + x} ${46 + 101 * lift})`}>
          <rect x="-81" y="-46" width="162" height="93" fill="transparent" />
          <rect x="-60" y="-10" width="120" height="46" rx="12" opacity=".15" fill="#241818" />
          <rect x="-58" y="-18" width="116" height="50" rx="8" fill="#6d3927" />
          <rect x="-58" y="-18" width="116" height="50" rx="8" fill={paint('pits')} />
          <rect x="-54" y="-24" width="108" height="45" rx="7" fill={paint('handle')} />
          <rect
            x="-37"
            y="-32"
            width="74"
            height="42"
            rx="15"
            fill={paint('handle')}
            stroke="#844423"
            strokeWidth="1.5"
          />
          <path d="M-24 -24 H21" stroke="#ffe0ad" opacity=".6" strokeWidth="3" strokeLinecap="round" />
          {!active &&
            !dragging &&
            [-1, 1].map((side) => (
              <path
                key={side}
                transform={`scale(${side} 1)`}
                d="M72 0 H116 m-13 -12 13 12 -13 12"
                fill="none"
                stroke="#0f766e"
                strokeWidth="5"
                strokeLinecap="round"
              />
            ))}
        </g>,
      )}
    </>
  );
}
