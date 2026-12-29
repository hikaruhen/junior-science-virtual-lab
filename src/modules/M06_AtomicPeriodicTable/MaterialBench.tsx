import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { PolishScene } from './PolishScene';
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

export function MaterialBench({ specimen, ...props }: Props & { specimen: number }) {
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  useEffect(
    () => () => {
      void audio.current?.close();
    },
    [],
  );

  return (
    <Instrument
      key={specimen + props.mode + props.sample.id}
      {...props}
      sound={sound}
      toggleSound={() => setSound((v) => !v)}
      getAudio={() => (audio.current ??= new AudioContext())}
    />
  );
}

const impactMs = 268;

function Instrument({
  sample,
  mode,
  count,
  onAct,
  sound,
  toggleSound,
  getAudio,
}: Props & {
  sound: boolean;
  toggleSound: () => void;
  getAudio: () => AudioContext;
}) {
  const frame = useRef(0);
  const [elapsed, setElapsed] = useState<number | null>(null);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const done = count >= 3 || (mode === 'stretch' && count > 0 && sample.hammerBehavior === 'brittle');
  function strike(offset = 0) {
    if (done || elapsed !== null) return;
    if (mode === 'stretch') return onAct();
    const ctx = sound && mode === 'hammer' && window.AudioContext ? getAudio() : null;
    if (ctx) void ctx.resume().catch(() => {});
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onAct();
      if (ctx) playImpact(ctx);
      return;
    }
    const start = performance.now() - offset;
    const impact = mode === 'hammer' ? impactMs : 110;
    const duration = mode === 'hammer' ? 640 : 830;
    let touched = false;
    function advance(now: number) {
      const t = Math.max(0, now - start);
      if (!touched && t >= impact) {
        touched = true;
        onAct();
        if (ctx) playImpact(ctx);
      }
      setElapsed(t >= duration ? null : t);
      if (t < duration) frame.current = requestAnimationFrame(advance);
    }
    advance(start + offset);
  }

  function playImpact(ctx: AudioContext) {
    const metal = sample.hammerBehavior === 'malleable';
    const now = ctx.currentTime;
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
            onClick={toggleSound}
          >
            {sound ? <Volume2 size={19} /> : <VolumeX size={19} />}音效
          </button>
        )}
      </div>
      <BenchScene elapsed={elapsed} done={done} sample={sample} mode={mode} count={count} onAct={strike} />
      <div className="flex shrink-0 justify-center pb-2">
        <button
          type="button"
          disabled={done || elapsed !== null}
          aria-busy={elapsed !== null}
          data-testid={'m06-btn-' + mode}
          onClick={() => strike()}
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

function BenchScene({
  sample,
  mode,
  count,
  onAct,
  elapsed,
  done,
}: Omit<Props, 'onAct'> & { onAct: (offset?: number) => void; elapsed: number | null; done: boolean }) {
  const uid = useId().replace(/:/g, '');
  const paint = (name: string) => 'url(#' + uid + name + ')';
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const stretch = mode === 'stretch';
  const hammer = mode === 'hammer';
  const broken = mode !== 'luster' && count > 0 && sample.hammerBehavior === 'brittle';
  const color = sample.appearanceColorHex;
  const t = elapsed ?? 0;
  const after = t - impactMs;
  const hit = hammer && after >= 0;
  const progress = hit ? Math.min(1, after / 60) : 1;
  const step = count - (1 - progress);
  const width = stretch ? Math.min(298, 145 + count * 44 + drag) : 132 + step * 32;
  const height = stretch ? (46 * 145) / width : (60 * 132) / width;
  const top = stretch ? 172 - height / 2 : 244 - height;
  const depth = stretch ? 8 : 26;
  const jaw = height / 2;
  const contact = broken ? (count === 1 && hit ? 127 + 14 * progress : 141) : top - depth / 2 - 44;
  // Rotate around the far end of the handle. The face is horizontal at impact.
  const angle =
    elapsed === null
      ? 13 - drag * 0.25
      : t < 98
        ? 13 + 5 * Math.sin(((t / 98) * Math.PI) / 2)
        : !hit
          ? 18 * (1 - ((t - 98) / (impactMs - 98)) ** 2)
          : after < 55
            ? 0
            : after < 210
              ? 10 * Math.sin(((after - 55) / 155) * Math.PI * 0.8)
              : 6 + 7 * Math.sin((((after - 210) / 162) * Math.PI) / 2);
  const shock = hit && after < 130 ? Math.sin((after / 130) * Math.PI * 4) * 4 * (1 - after / 130) : 0;
  const burst = Math.min(1, Math.max(0, after / 225));
  const fall = broken && hit && count === 1 ? 1 - (1 - burst) ** 3 : 1;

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
          : Math.max(-80, Math.min(80, dx)),
    );
  }

  const tool = (children: ReactNode) => (
    <g
      style={{ touchAction: 'none', cursor: done ? 'default' : dragging ? 'grabbing' : 'grab' }}
      onPointerDown={(e) => {
        if (done || elapsed !== null || start.current || e.button !== 0) return;
        setDragging(true);
        start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={move}
      onPointerUp={(e) => {
        if (start.current?.id !== e.pointerId) return;
        start.current = null;
        setDrag(0);
        setDragging(false);
        // Continue the same arc or sweep from the release point, without jumping back.
        if (hammer && drag > 0) {
          onAct(98 + (impactMs - 98) * Math.sqrt(1 - angle / 18));
        } else if (mode === 'luster') {
          onAct(110 + (Math.acos(-drag / 80) * 300) / Math.PI);
        } else onAct();
      }}
      onLostPointerCapture={(e) => {
        if (start.current?.id === e.pointerId) {
          start.current = null;
          setDrag(0);
          setDragging(false);
        }
      }}
    >
      {children}
    </g>
  );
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
        <linearGradient id={uid + 'sample'} x2=".08" y2="1">
          <stop stopColor={color} />
          <stop offset=".75" stopColor={color} />
          <stop offset="1" stopColor="#111827" stopOpacity=".7" />
        </linearGradient>
      </defs>
      {mode === 'luster' ? (
        <PolishScene
          sample={sample}
          count={count}
          elapsed={elapsed}
          drag={drag}
          dragging={dragging}
          tool={tool}
        />
      ) : (
        <>
          <g transform={`translate(0 ${shock})`}>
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
                <path
                  d={`M${width} ${top} l${depth} ${-depth} v${height} l${-depth} ${depth}Z`}
                  fill={color}
                />
                <path
                  d={`M${width} ${top} l${depth} ${-depth} v${height} l${-depth} ${depth}Z`}
                  opacity=".25"
                />
                <rect x={-width} y={top} width={width * 2} height={height} fill={paint('sample')} rx="3" />
                <path
                  d={`M${-width} ${top} h${2 * width} l${depth} ${-depth}`}
                  fill="none"
                  stroke="white"
                  strokeWidth="2"
                  opacity=".65"
                />
              </g>
            ) : (
              <g key={count}>
                {Array.from({ length: 6 + count * 3 }, (_, i) => {
                  const x = 400 + fall * (i % 2 ? 1 : -1) * (18 + ((i * 47) % (115 + count * 42)));
                  const size = i < 4 ? 1.3 - count * 0.16 : 0.38 + (i % 4) * 0.06;
                  return (
                    <g
                      key={i}
                      transform={`translate(${x} ${240 - (i % 3) * 5 - (hit ? Math.sin(burst * Math.PI) * (20 + (i % 4) * 7) : 0)}) scale(${size})`}
                    >
                      <path d="M-37 0 L-18 -42 8 -52 36 -20 27 0Z" fill={color} />
                      <path d="M-37 0 L-18 -42 8 -52 -4 -16Z" fill="white" opacity=".35" />
                      <path d="M-4 -16 L8 -52 36 -20 27 0Z" opacity=".18" />
                    </g>
                  );
                })}
              </g>
            )}
          </g>
          {tool(
            hammer ? (
              <g transform={`translate(400 ${contact}) rotate(${angle} 225 0)`}>
                <rect x="-65" y="-48" width="315" height="110" fill="transparent" />
                <rect x="10" y="-12" width="231" height="28" rx="11" fill={paint('wood')} />
                <path
                  d="M37 -5H170 M45 8 H162"
                  fill="none"
                  stroke="#824420"
                  opacity=".36"
                  strokeWidth="1.4"
                />
                <rect x="155" y="-15" width="95" height="35" rx="10" fill="#144b52" />
                {Array.from({ length: 8 }, (_, i) => (
                  <path
                    key={i}
                    d={`M${168 + i * 10} -11 l-5 26`}
                    stroke="#0e3339"
                    strokeWidth="3"
                    opacity=".65"
                  />
                ))}
                <path
                  d="M-38 -39 H35 L41 -31 V16 L47 23 V42 H-47 V23 L-41 16 V-32Z"
                  fill={paint('steel')}
                  stroke="#233544"
                  strokeWidth="2"
                />
                <path d="M-40 -29 H39 M-46 24 H46" stroke="white" opacity=".52" strokeWidth="2" />
                <rect x="-48" y="35" width="96" height="9" rx="2" fill="#677e8e" />
                <path d="M-45 37H45" stroke="#daeaf1" strokeWidth="2" />
                {!dragging && elapsed === null && !done && (
                  <path
                    transform="rotate(-13 -73 12)"
                    d="M-76 -12 V29 m-12 -13 12 13 12 -13"
                    fill="none"
                    stroke="#0f766e"
                    strokeWidth="5"
                    strokeLinecap="round"
                  />
                )}
              </g>
            ) : (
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
            ),
          )}
          {hit &&
            burst < 1 &&
            [-1, 1].map((side) => (
              <g key={side} transform={`translate(400 ${contact + 40}) scale(${side} 1)`} opacity={1 - burst}>
                {[-42, -17, 1].map((a, i) => (
                  <path
                    key={a}
                    transform={`rotate(${a})`}
                    d={`M${54 + burst * 78} 0 h${24 + i * 6}`}
                    stroke="#ca7426"
                    strokeWidth="5"
                    strokeLinecap="round"
                  />
                ))}
              </g>
            ))}
        </>
      )}
    </svg>
  );
}
