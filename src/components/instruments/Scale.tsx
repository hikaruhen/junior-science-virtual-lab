import { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { computeBalanceScaleState } from '../../engines/instrumentMath';
import { formatPhysicalState } from '../../types/simulation';

export interface ScaleProps {
  /** 左盤待測物真實質量 (g) */
  leftMassG?: number;
  onLeftMassChange?: (g: number) => void;
  /** 初始歸零偏移量 (g)，用於歸零校準教學 */
  initialZeroOffsetG?: number;
  className?: string;
}

const WEIGHT_BUTTONS = [50, 20, 10, 5] as const;

export function Scale({
  leftMassG: controlledLeftMass,
  initialZeroOffsetG = 1.5,
  className = '',
}: ScaleProps) {
  const [internalLeftMass] = useState<number>(36.5);
  const [rightWeightsG, setRightWeightsG] = useState<number>(30);
  const [riderG, setRiderG] = useState<number>(5.0);
  const [zeroOffsetG, setZeroOffsetG] = useState<number>(initialZeroOffsetG);

  const leftMassG = controlledLeftMass ?? internalLeftMass;
  const result = computeBalanceScaleState({
    leftMassG,
    rightWeightsG,
    riderG,
    zeroOffsetG,
  });
  const readingFormatted = formatPhysicalState(result.readingState);

  // 自然阻尼簡諧擺動物理（與 M01 上皿天平一致）
  const [displayAngleDeg, setDisplayAngleDeg] = useState<number>(result.pointerAngleDeg);
  const animStateRef = useRef<{
    angle: number;
    velocity: number;
    target: number;
    lastTime: number | null;
  }>({
    angle: result.pointerAngleDeg,
    velocity: 0,
    target: result.pointerAngleDeg,
    lastTime: null,
  });

  useEffect(() => {
    const state = animStateRef.current;
    const delta = result.pointerAngleDeg - state.target;
    state.target = result.pointerAngleDeg;
    if (Math.abs(delta) > 0.02) {
      state.velocity += Math.max(-16, Math.min(16, delta * 2.2));
    }

    let rafId = 0;
    const stiffness = 26;
    const damping = 3.2;

    const step = (now: number) => {
      const s = animStateRef.current;
      const dt = s.lastTime === null ? 0.016 : Math.min(0.05, Math.max(0.004, (now - s.lastTime) / 1000));
      s.lastTime = now;

      const diff = s.target - s.angle;
      const acc = stiffness * diff - damping * s.velocity;
      s.velocity += acc * dt;
      s.angle += s.velocity * dt;

      if (Math.abs(diff) < 0.03 && Math.abs(s.velocity) < 0.05) {
        s.angle = s.target;
        s.velocity = 0;
        s.lastTime = null;
        setDisplayAngleDeg(s.target);
        return;
      }

      setDisplayAngleDeg(s.angle);
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
      animStateRef.current.lastTime = null;
    };
  }, [result.pointerAngleDeg]);

  const adjustWeight = useCallback((delta: number) => {
    setRightWeightsG((prev) => Math.max(0, Math.min(500, prev + delta)));
  }, []);

  const adjustZero = useCallback((delta: number) => {
    setZeroOffsetG((prev) => Number(Math.max(-5, Math.min(5, prev + delta)).toFixed(2)));
  }, []);

  const pivotX = 160;
  const pivotY = 68;
  // 固定長度螺紋桿上的螺帽平移量（-5g..+5g -> -7..+7 px）
  const nutShift = (zeroOffsetG / 5) * 7;

  return (
    <div
      data-testid="instrument-scale"
      className={`flex flex-col gap-2.5 rounded-2xl border border-slate-300 bg-white p-3 shadow-sm ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-950">
            上皿天平 Scale
          </span>
          <span
            data-testid="scale-balance-badge"
            className={`rounded-full border px-2 py-0.5 text-xs font-bold ${
              result.isBalanced
                ? result.isZeroCalibrated
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-slate-300 bg-slate-100 text-slate-700'
            }`}
          >
            {result.isBalanced
              ? result.isZeroCalibrated
                ? '已精準平衡'
                : '平衡（未歸零含誤差）'
              : result.netDiffG > 0
                ? '右側偏重'
                : '左側偏重'}
          </span>
        </div>

        <button
          type="button"
          data-testid="scale-auto-zero"
          onClick={() => setZeroOffsetG(0)}
          className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          校準歸零
        </button>
      </div>

      {/* 上皿天平 SVG（阻尼簡諧自然擺動 + 固定長度校準螺絲桿） */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
        <svg
          viewBox="0 0 320 134"
          preserveAspectRatio="xMidYMid meet"
          className="h-36 w-full select-none"
          role="img"
          aria-label={`上皿天平，右盤讀數 ${readingFormatted.text}，指針偏轉 ${result.pointerAngleDeg} 度`}
        >
          {/* 底座與支柱 */}
          <rect x={92} y={114} width={136} height={14} rx={5} fill="#1e293b" />
          <rect x={108} y={108} width={104} height={8} rx={3} fill="#334155" />
          <rect x={153} y={66} width={14} height={44} rx={3} fill="#475569" />

          {/* 刻度分度盤（標準上皿天平：指針朝上、偏向較重一側） */}
          <path
            d="M 128 36 A 38 38 0 0 1 192 36"
            fill="#ffffff"
            stroke="#94a3b8"
            strokeWidth={1.5}
          />
          {[-12, -6, 0, 6, 12].map((deg) => {
            const rad = ((deg - 90) * Math.PI) / 180;
            const r1 = deg === 0 ? 28 : 31;
            const r2 = 38;
            return (
              <line
                key={deg}
                x1={pivotX + Math.cos(rad) * r1}
                y1={pivotY + Math.sin(rad) * r1}
                x2={pivotX + Math.cos(rad) * r2}
                y2={pivotY + Math.sin(rad) * r2}
                stroke={deg === 0 ? '#0f766e' : '#64748b'}
                strokeWidth={deg === 0 ? 2.4 : 1.2}
              />
            );
          })}

          {/* 旋轉橫樑、固定長度螺紋桿、左右秤盤與指針 */}
          <g transform={`rotate(${displayAngleDeg.toFixed(2)} ${pivotX} ${pivotY})`}>
            {/* 左右固定長度校準螺紋桿（絕不伸縮） */}
            <line x1={32} y1={68} x2={58} y2={68} stroke="#64748b" strokeWidth={3} strokeLinecap="round" />
            <line x1={262} y1={68} x2={288} y2={68} stroke="#64748b" strokeWidth={3} strokeLinecap="round" />
            {/* 兩端沿螺紋桿平移的校準螺帽 */}
            <rect x={40 + nutShift - 4} y={62} width={8} height={12} rx={2} fill="#0284c7" stroke="#0369a1" strokeWidth={1} />
            <rect x={280 + nutShift - 4} y={62} width={8} height={12} rx={2} fill="#0284c7" stroke="#0369a1" strokeWidth={1} />

            {/* 橫樑本體 */}
            <rect x={54} y={64} width={212} height={8} rx={4} fill="#64748b" />
            {/* 騎碼刻度細線 */}
            {[0, 2, 4, 6, 8, 10].map((g) => (
              <line
                key={g}
                x1={160 + (g / 10) * 62}
                y1={64}
                x2={160 + (g / 10) * 62}
                y2={69}
                stroke="#e2e8f0"
                strokeWidth={1.1}
              />
            ))}

            {/* 左盤（待測金屬塊） */}
            <line x1={76} y1={64} x2={76} y2={42} stroke="#475569" strokeWidth={3} />
            <polygon points="44,36 108,36 103,43 49,43" fill="#cbd5e1" stroke="#475569" strokeWidth={1.4} />
            <rect x={60} y={16} width={32} height={20} rx={3} fill="#0284c7" stroke="#0369a1" strokeWidth={1.2} />
            <rect x={63} y={19} width={8} height={14} rx={1.5} fill="#38bdf8" opacity={0.45} />
            <text
              x={76}
              y={30}
              textAnchor="middle"
              fill="#ffffff"
              fontSize={9}
              fontWeight={700}
            >
              物體
            </text>

            {/* 右盤（標準黃銅砝碼） */}
            <line x1={244} y1={64} x2={244} y2={42} stroke="#475569" strokeWidth={3} />
            <polygon points="212,36 276,36 271,43 217,43" fill="#cbd5e1" stroke="#475569" strokeWidth={1.4} />
            {rightWeightsG > 0 ? (
              <g>
                <rect x={239} y={13} width={10} height={5} rx={2} fill="#92400e" />
                <rect x={228} y={17} width={32} height={19} rx={3} fill="#d97706" stroke="#92400e" strokeWidth={1.2} />
                <text
                  x={244}
                  y={30}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize={8.5}
                  fontWeight={800}
                  fontFamily="ui-monospace, monospace"
                >
                  {rightWeightsG}g
                </text>
              </g>
            ) : null}

            {/* 騎碼位置 */}
            <rect
              x={160 + (riderG / 10) * 62 - 4}
              y={58}
              width={8}
              height={13}
              rx={2}
              fill="#e11d48"
              stroke="#9f1239"
              strokeWidth={1}
            />

            {/* 中央指針（朝上指向分度盤） */}
            <line
              x1={160}
              y1={68}
              x2={160}
              y2={35}
              stroke="#dc2626"
              strokeWidth={2.5}
              strokeLinecap="round"
            />
            <polygon points="157,39 163,39 160,30" fill="#dc2626" />
          </g>
          <circle cx={pivotX} cy={pivotY} r={5} fill="#0f172a" />
          <circle cx={pivotX} cy={pivotY} r={2} fill="#e2e8f0" />
        </svg>
      </div>

      {/* 校準螺絲 + 大字讀數 */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-slate-700">校準螺絲</span>
          <button
            type="button"
            data-testid="scale-zero-minus"
            onClick={() => adjustZero(-0.5)}
            aria-label="校準螺絲向左旋調"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-[54px] text-center font-mono font-bold text-slate-800 tabular-nums">
            {zeroOffsetG >= 0 ? `+${zeroOffsetG.toFixed(1)}` : zeroOffsetG.toFixed(1)}g
          </span>
          <button
            type="button"
            data-testid="scale-zero-plus"
            onClick={() => adjustZero(0.5)}
            aria-label="校準螺絲向右旋調"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div
          data-testid="scale-reading"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-mono text-lg font-extrabold text-emerald-950 tabular-nums"
        >
          讀數 {readingFormatted.text}
        </div>
      </div>

      {/* 砝碼快捷加減 */}
      <div className="flex flex-wrap items-center gap-1.5">
        {WEIGHT_BUTTONS.map((w) => (
          <button
            key={w}
            type="button"
            data-testid={`scale-add-${w}g`}
            onClick={() => adjustWeight(w)}
            className="min-h-[44px] min-w-[44px] rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
          >
            +{w}g
          </button>
        ))}
        <button
          type="button"
          data-testid="scale-clear-weights"
          onClick={() => {
            setRightWeightsG(0);
            setRiderG(0);
          }}
          className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
        >
          清空砝碼
        </button>
      </div>

      {/* 騎碼微調滑桿 */}
      <label className="flex min-h-[44px] items-center gap-2 text-xs font-semibold text-slate-700">
        <span className="shrink-0 font-mono">騎碼 {riderG.toFixed(1)}g</span>
        <input
          type="range"
          data-testid="scale-rider-slider"
          min={0}
          max={10}
          step={0.1}
          value={riderG}
          onChange={(e) => setRiderG(Number(e.target.value))}
          className="h-11 w-full cursor-pointer accent-teal-700"
          aria-label="調整天平騎碼刻度"
        />
      </label>
    </div>
  );
}
