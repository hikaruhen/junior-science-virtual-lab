import { useCallback, useState } from 'react';
import {
  computeSpringScaleState,
  type ForceUnit,
} from '../../engines/instrumentMath';
import { formatPhysicalState } from '../../types/simulation';

export interface SpringScaleProps {
  /** 懸掛負載 (gw) */
  loadGw?: number;
  onLoadGwChange?: (gw: number) => void;
  maxLoadGw?: number;
  unit?: ForceUnit;
  onUnitChange?: (unit: ForceUnit) => void;
  interactive?: boolean;
  className?: string;
}

export function SpringScale({
  loadGw: controlledLoadGw,
  onLoadGwChange,
  maxLoadGw = 500,
  unit: controlledUnit,
  onUnitChange,
  interactive = true,
  className = '',
}: SpringScaleProps) {
  const [internalLoadGw, setInternalLoadGw] = useState<number>(150);
  const [internalUnit, setInternalUnit] = useState<ForceUnit>('gw');

  const loadGw = controlledLoadGw ?? internalLoadGw;
  const unit = controlledUnit ?? internalUnit;

  const setLoadGw = useCallback(
    (next: number) => {
      if (onLoadGwChange) {
        onLoadGwChange(next);
      } else {
        setInternalLoadGw(next);
      }
    },
    [onLoadGwChange],
  );

  const setUnit = useCallback(
    (next: ForceUnit) => {
      if (onUnitChange) {
        onUnitChange(next);
      } else {
        setInternalUnit(next);
      }
    },
    [onUnitChange],
  );

  const result = computeSpringScaleState({ loadGw, maxLoadGw, unit });
  const formatted = formatPhysicalState(result.readingState);

  // 彈簧螺旋線幾何：隨伸長比例動態拉長
  const topY = 26;
  const baseSpringLen = 36;
  const maxExtraLen = 78;
  const springBottomY = topY + baseSpringLen + result.extensionRatio * maxExtraLen;
  const coils = 8;
  const coilPoints: string[] = [`M 50 ${topY}`];
  for (let i = 1; i <= coils; i += 1) {
    const t = i / (coils + 1);
    const y = topY + t * (springBottomY - topY);
    const x = i % 2 === 1 ? 39 : 61;
    coilPoints.push(`L ${x} ${y.toFixed(1)}`);
  }
  coilPoints.push(`L 50 ${springBottomY.toFixed(1)}`);
  const springPath = coilPoints.join(' ');

  const ticks = [0, 100, 200, 300, 400, 500].filter((v) => v <= maxLoadGw);

  return (
    <div
      data-testid="instrument-spring-scale"
      className={`flex flex-col gap-2.5 rounded-2xl border border-slate-300 bg-white p-3 shadow-sm ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-md bg-indigo-100 px-2 py-0.5 text-xs font-bold text-indigo-950">
          彈簧秤 Spring Scale
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="spring-unit-gw"
            aria-pressed={unit === 'gw'}
            onClick={() => setUnit('gw')}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
              unit === 'gw'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            gw
          </button>
          <button
            type="button"
            data-testid="spring-unit-n"
            aria-pressed={unit === 'N'}
            onClick={() => setUnit('N')}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
              unit === 'N'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            N
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
        <svg
          viewBox="0 0 116 200"
          className="h-44 w-28 shrink-0"
          role="img"
          aria-label={`彈簧秤，目前讀數 ${formatted.text}`}
        >
          {/* 頂端吊環 */}
          <circle cx={50} cy={12} r={8} fill="none" stroke="#475569" strokeWidth={3} />
          {/* 秤身外殼 */}
          <rect
            x={26}
            y={20}
            width={48}
            height={138}
            rx={10}
            fill="#ffffff"
            stroke="#475569"
            strokeWidth={2}
          />
          {/* 彈簧線圈 */}
          <path
            d={springPath}
            fill="none"
            stroke={result.isOverloaded ? '#dc2626' : '#0f766e'}
            strokeWidth={2.2}
            strokeLinejoin="round"
          />
          {/* 紅色指示橫條 */}
          <line
            x1={30}
            y1={springBottomY}
            x2={70}
            y2={springBottomY}
            stroke="#e11d48"
            strokeWidth={3.5}
          />
          {/* 底部拉桿與掛鉤 */}
          <line
            x1={50}
            y1={springBottomY}
            x2={50}
            y2={springBottomY + 22}
            stroke="#475569"
            strokeWidth={2.5}
          />
          <path
            d={`M 50 ${springBottomY + 22} C 50 ${springBottomY + 32}, 60 ${springBottomY + 32}, 60 ${springBottomY + 24}`}
            fill="none"
            stroke="#334155"
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          {/* 右側刻度尺 */}
          {ticks.map((gw) => {
            const ratio = gw / maxLoadGw;
            const y = topY + baseSpringLen + ratio * maxExtraLen;
            return (
              <g key={gw}>
                <line x1={74} y1={y} x2={83} y2={y} stroke="#334155" strokeWidth={1.3} />
                <text
                  x={86}
                  y={y + 3.5}
                  fill="#1e293b"
                  fontSize={9}
                  fontWeight={700}
                  fontFamily="ui-monospace, monospace"
                >
                  {unit === 'gw' ? gw : ((gw / 1000) * 9.8).toFixed(1)}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="flex flex-1 flex-col gap-2">
          <div
            data-testid="spring-reading"
            className={`rounded-xl border px-3 py-2 font-mono text-lg font-bold tabular-nums ${
              result.isOverloaded
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : 'border-slate-300 bg-white text-slate-900'
            }`}
          >
            {formatted.text}
          </div>
          {formatted.reason ? (
            <p className="text-xs font-semibold text-rose-700">{formatted.reason}</p>
          ) : (
            <p className="text-xs text-slate-600">
              換算：{result.loadGw.toFixed(0)} gw ＝ {result.forceNewtons.toFixed(2)} N
            </p>
          )}

          {interactive ? (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>懸掛負載 (gw)</span>
              <input
                type="range"
                data-testid="spring-load-slider"
                min={0}
                max={maxLoadGw + 100}
                step={10}
                value={loadGw}
                onChange={(e) => setLoadGw(Number(e.target.value))}
                className="h-11 w-full cursor-pointer accent-indigo-700"
                aria-label="調整彈簧秤懸掛負載"
              />
            </label>
          ) : null}
        </div>
      </div>
    </div>
  );
}
