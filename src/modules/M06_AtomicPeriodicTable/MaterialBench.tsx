import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import type { M06_ELEMENT_SAMPLES } from './m06Engine';

type Mode = 'luster' | 'hammer' | 'stretch';
type Props = {
  sample: (typeof M06_ELEMENT_SAMPLES)[number];
  mode: Mode;
  count: number;
  onAct: () => void;
};

const labels = {
  luster: ['左右拖動砂紙', '打磨一次'],
  hammer: ['向下拖動鐵鎚', '敲擊一次'],
  stretch: ['往外拉動夾具', '拉伸一次'],
};

export function MaterialBench({ sample, mode, count, onAct }: Props) {
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  useEffect(
    () => () => {
      void audio.current?.close();
    },
    [],
  );

  const done = count >= 3 || (mode === 'stretch' && count > 0 && sample.hammerBehavior === 'brittle');
  function strike() {
    if (done) return;
    if (sound && mode === 'hammer' && window.AudioContext) {
      const ctx = (audio.current ??= new AudioContext());
      void ctx.resume().catch(() => {});
      const metal = sample.hammerBehavior === 'malleable';
      const now = ctx.currentTime + 0.07;
      for (const hz of metal ? [510, 1075, 1740] : [140, 264, 580, 1223]) {
        const tone = ctx.createOscillator();
        const gain = ctx.createGain();
        tone.type = metal ? 'sine' : 'triangle';
        tone.frequency.value = hz;
        gain.gain.setValueAtTime(0.045, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + (metal ? 0.38 : 0.09));
        tone.connect(gain).connect(ctx.destination);
        tone.start(now);
        tone.stop(now + 0.4);
      }
    }
    onAct();
  }

  return (
    <div className="relative flex h-full min-h-[220px] w-full flex-col overflow-hidden rounded-2xl bg-slate-50">
      <div className="absolute inset-x-2 top-1 flex items-center justify-between">
        <span className="px-2 text-sm font-bold text-slate-600">{labels[mode][0]}</span>
        {mode === 'hammer' && (
          <button
            type="button"
            aria-pressed={sound}
            aria-label="敲擊音效"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl bg-white px-2 text-sm font-bold text-slate-700"
            onClick={() => setSound((v) => !v)}
          >
            {sound ? <Volume2 size={19} /> : <VolumeX size={19} />}音效
          </button>
        )}
      </div>
      <BenchScene key={sample.id + mode} sample={sample} mode={mode} count={count} onAct={strike} />
      <div className="flex shrink-0 justify-center pb-2">
        <button
          type="button"
          disabled={done}
          data-testid={'m06-btn-' + mode}
          onClick={strike}
          className="flex min-h-[44px] items-center gap-3 rounded-xl bg-teal-700 px-6 font-bold text-white shadow-sm hover:bg-teal-800 active:scale-95"
        >
          {done ? '完成，請換樣本' : labels[mode][1]}
          <span aria-hidden="true" className="flex gap-1">
            {[1, 2, 3].map((i) => (
              <span
                key={i}
                className={'h-2 w-2 rounded-full ' + (i <= count ? 'bg-white' : 'bg-teal-950/50')}
              />
            ))}
          </span>
        </button>
      </div>
    </div>
  );
}

function BenchScene({ sample, mode, count, onAct }: Props) {
  const uid = useId().replace(/:/g, '');
  const paint = (name: string) => 'url(#' + uid + name + ')';
  const [drag, setDrag] = useState(0);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const stretch = mode === 'stretch';
  const hammer = mode === 'hammer';
  const broken = mode !== 'luster' && count > 0 && sample.hammerBehavior === 'brittle';
  const color = sample.appearanceColorHex;
  const gloss = mode === 'luster' && count > 0 && sample.hasMetallicLuster;
  const width = stretch ? Math.min(298, 145 + count * 44 + drag) : hammer && !broken ? 132 + count * 32 : 132;
  const height = stretch ? (46 * 145) / width : (72 * 132) / width;
  const top = stretch ? 172 - height / 2 : 244 - height;
  const depth = stretch ? 8 : 34;
  const jaw = height / 2;

  function move(e: PointerEvent<SVGGElement>) {
    if (!start.current || e.pointerId !== start.current.id) return;
    const scale = e.currentTarget.getScreenCTM()?.a || 1;
    const dx = (e.clientX - start.current.x) / scale;
    const dy = (e.clientY - start.current.y) / scale;
    setDrag(
      hammer
        ? Math.min(45, Math.max(0, dy))
        : stretch
          ? Math.min(38, Math.abs(dx))
          : Math.max(-100, Math.min(100, dx)),
    );
  }

  return (
    <svg
      viewBox="0 0 800 280"
      className="min-h-0 w-full flex-1 select-none"
      aria-label={sample.nameZh + ' · ' + labels[mode][0]}
    >
      <defs>
        <linearGradient id={uid + 'steel'} x2="0" y2="1">
          <stop stopColor="#bacdd8" />
          <stop offset=".22" stopColor="#6c8294" />
          <stop offset=".76" stopColor="#2e4052" />
          <stop offset="1" stopColor="#182939" />
        </linearGradient>
        <linearGradient id={uid + 'wood'} x2="0" y2="1">
          <stop stopColor="#f2c68b" />
          <stop offset=".5" stopColor="#c8803b" />
          <stop offset="1" stopColor="#854421" />
        </linearGradient>
        <linearGradient id={uid + 'sample'} x2="1" y2=".25">
          <stop stopColor={color} />
          <stop offset=".33" stopColor={gloss ? '#fff' : color} />
          <stop offset=".55" stopColor={color} />
          <stop offset="1" stopColor={gloss ? '#e4eef2' : color} />
        </linearGradient>
        <pattern id={uid + 'grit'} width="9" height="7" patternUnits="userSpaceOnUse">
          <rect width="9" height="7" fill="#824638" />
          <circle cx="3" cy="2" r="1.3" fill="#e2b282" />
          <circle cx="7" cy="6" r="1" fill="#461f18" />
        </pattern>
      </defs>
      <rect x="78" y="246" width="644" height="13" rx="6" fill="#cbd5e1" />
      <path d="M78 246 L116 218 H685 L722 246Z" fill="#e2e8f0" />
      <ellipse cx="400" cy="241" rx={width + 36} ry="8" fill="#334155" opacity=".16" />
      {!broken ? (
        <g transform="translate(400 0)">
          <path
            d={`M${-width} ${top} l${depth} ${-depth} h${2 * width} l${-depth} ${depth}Z`}
            fill={paint('sample')}
          />
          <path
            d={`M${-width} ${top} l${depth} ${-depth} h${2 * width} l${-depth} ${depth}Z`}
            fill="white"
            opacity=".23"
          />
          <path d={`M${width} ${top} l${depth} ${-depth} v${height} l${-depth} ${depth}Z`} fill={color} />
          <path d={`M${width} ${top} l${depth} ${-depth} v${height} l${-depth} ${depth}Z`} opacity=".25" />
          <rect x={-width} y={top} width={width * 2} height={height} fill={paint('sample')} rx="3" />
          <path
            d={`M${-width} ${top} h${2 * width} l${depth} ${-depth}`}
            fill="none"
            stroke="white"
            strokeWidth="2"
            opacity=".65"
          />
          {mode === 'luster' &&
            count > 0 &&
            Array.from({ length: count * 5 }, (_, i) => (
              <path
                key={i}
                d={`M${-105 + i * 6} ${top + 5 + i * 4} h${95 + (i % 4) * 25}`}
                stroke="white"
                opacity=".34"
                strokeWidth="2"
              />
            ))}
          {gloss &&
            [-88, 98].map((x) => (
              <path
                key={x}
                transform={`translate(${x} ${top})`}
                d="M0 -23 Q2 -2 19 0 Q2 2 0 23 Q-2 2 -19 0 Q-2 -2 0 -23"
                fill="white"
                stroke="#e2e8f0"
              />
            ))}
        </g>
      ) : (
        <g key={count}>
          {Array.from({ length: 6 + count * 3 }, (_, i) => {
            const x = 400 + (i % 2 ? 1 : -1) * (18 + ((i * 47) % (115 + count * 42)));
            const size = i < 4 ? 1.3 - count * 0.16 : 0.38 + (i % 4) * 0.06;
            return (
              <g key={i} transform={`translate(${x} ${240 - (i % 3) * 5}) scale(${size})`}>
                <animateTransform
                  attributeName="transform"
                  type="translate"
                  additive="sum"
                  values="0 -28;0 0;0 -6;0 0"
                  dur=".3s"
                />
                <path d="M-37 0 L-18 -42 8 -52 36 -20 27 0Z" fill={color} />
                <path d="M-37 0 L-18 -42 8 -52 -4 -16Z" fill="white" opacity=".35" />
                <path d="M-4 -16 L8 -52 36 -20 27 0Z" opacity=".18" />
              </g>
            );
          })}
        </g>
      )}
      <g
        style={{ touchAction: 'none', cursor: 'grab' }}
        onPointerDown={(e) => {
          if (start.current || e.button !== 0) return;
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={(e) => {
          if (start.current?.id !== e.pointerId) return;
          start.current = null;
          setDrag(0);
          onAct();
        }}
        onLostPointerCapture={(e) => {
          if (start.current?.id === e.pointerId) {
            start.current = null;
            setDrag(0);
          }
        }}
      >
        {hammer ? (
          <g transform={`translate(402 ${top - 114 + drag})`}>
            {count > 0 && (
              <animateTransform
                key={count}
                attributeName="transform"
                type="translate"
                additive="sum"
                values="0 0;0 45;0 0"
                dur=".24s"
              />
            )}
            <rect x="-65" y="-48" width="315" height="115" fill="transparent" />
            <rect x="10" y="-12" width="231" height="30" rx="11" fill={paint('wood')} />
            <rect x="155" y="-15" width="95" height="36" rx="10" fill="#144b52" />
            <path d="M-42 -44 H42 V23 L51 29 V47 H-51 V29 L-42 23Z" fill={paint('steel')} />
            <rect x="-33" y="-36" width="66" height="6" rx="3" fill="white" opacity=".4" />
            <path
              d="M-86 -13 V29 m-12 -13 12 13 12 -13"
              fill="none"
              stroke="#0f766e"
              strokeWidth="6"
              strokeLinecap="round"
            />
          </g>
        ) : stretch ? (
          [-1, 1].map((side) => (
            <g key={side} transform={`translate(${400 + side * width} 172) scale(${side} 1)`}>
              <rect x="-42" y="-68" width="140" height="136" fill="transparent" />
              <path d={`M-27 -56 H34 V56 H-27 V${jaw} H0 V-${jaw} H-27Z`} fill={paint('steel')} />
              <rect x="26" y="-21" width="62" height="42" rx="9" fill="#0f766e" />
              <path
                d="M40 0 H74 M61 -12 L74 0 61 12"
                fill="none"
                stroke="white"
                strokeWidth="6"
                strokeLinecap="round"
              />
            </g>
          ))
        ) : (
          <g transform={`translate(${400 + drag} 140)`}>
            {count > 0 && (
              <animateTransform
                key={count}
                attributeName="transform"
                type="translate"
                additive="sum"
                values="0 0;65 0;-65 0;0 0"
                dur=".42s"
              />
            )}
            <rect x="-106" y="-95" width="212" height="123" fill="transparent" />
            <rect x="-79" y="-60" width="158" height="65" rx="11" fill={paint('wood')} />
            <rect x="-84" y="-24" width="168" height="38" rx="5" fill={paint('grit')} />
            <path
              d="M-59 -81 H59 M-48 -92 L-59 -81 -48 -70 M48 -92 L59 -81 48 -70"
              fill="none"
              stroke="#0f766e"
              strokeWidth="5"
              strokeLinecap="round"
            />
          </g>
        )}
      </g>
    </svg>
  );
}
