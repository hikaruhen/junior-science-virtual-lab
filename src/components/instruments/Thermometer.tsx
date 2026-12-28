import { useCallback, useState } from 'react';
import {
  computeThermometerState,
  type TemperatureUnit,
} from '../../engines/instrumentMath';
import { formatPhysicalState } from '../../types/simulation';

export interface ThermometerProps {
  /** 攝氏溫度 (°C) */
  tempC?: number;
  onTempCChange?: (nextC: number) => void;
  minC?: number;
  maxC?: number;
  unit?: TemperatureUnit;
  onUnitChange?: (unit: TemperatureUnit) => void;
  interactive?: boolean;
  readOnly?: boolean;
  className?: string;
}

export function Thermometer({
  tempC: controlledTempC,
  onTempCChange,
  minC = -20,
  maxC = 120,
  unit: controlledUnit,
  onUnitChange,
  interactive = true,
  readOnly = false,
  className = '',
}: ThermometerProps) {
  const [internalTempC, setInternalTempC] = useState<number>(25);
  const [internalUnit, setInternalUnit] = useState<TemperatureUnit>('C');

  const tempC = controlledTempC ?? internalTempC;
  const unit = controlledUnit ?? internalUnit;

  const setTempC = useCallback(
    (next: number) => {
      if (onTempCChange) {
        onTempCChange(next);
      } else {
        setInternalTempC(next);
      }
    },
    [onTempCChange],
  );

  const setUnit = useCallback(
    (next: TemperatureUnit) => {
      if (onUnitChange) {
        onUnitChange(next);
      } else {
        setInternalUnit(next);
      }
    },
    [onUnitChange],
  );

  const state = computeThermometerState(tempC, { minC, maxC, unit });
  const formatted = formatPhysicalState(state.displayState);

  const tubeTop = 18;
  const tubeHeight = 140;
  const fillHeight = state.columnRatio * tubeHeight;
  const fillY = tubeTop + tubeHeight - fillHeight;
  const majorMarks = [minC, 0, 25, 50, 75, 100, maxC].filter(
    (v, i, arr) => v >= minC && v <= maxC && arr.indexOf(v) === i,
  );

  return (
    <div
      data-testid="instrument-thermometer"
      className={`flex flex-col gap-2.5 rounded-2xl border border-slate-300 bg-white p-3 shadow-sm ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-md bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-950">
          溫度計 Thermometer
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="thermometer-unit-c"
            aria-pressed={unit === 'C'}
            onClick={() => setUnit('C')}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
              unit === 'C'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            °C
          </button>
          <button
            type="button"
            data-testid="thermometer-unit-f"
            aria-pressed={unit === 'F'}
            onClick={() => setUnit('F')}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
              unit === 'F'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            °F
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
        <svg
          viewBox="0 0 110 198"
          className="h-44 w-24 shrink-0"
          role="img"
          aria-label={`液柱溫度計，目前讀數 ${formatted.text}`}
        >
          {/* 外層玻璃管 */}
          <rect
            x={26}
            y={10}
            width={24}
            height={154}
            rx={12}
            fill="#ffffff"
            stroke="#64748b"
            strokeWidth={2}
          />
          {/* 毛細管槽 */}
          <rect x={34} y={tubeTop} width={8} height={tubeHeight} rx={4} fill="#e2e8f0" />
          {/* 酒精液柱 */}
          <rect
            x={34}
            y={fillY}
            width={8}
            height={fillHeight + 10}
            rx={4}
            fill={state.isOutOfRange ? '#f59e0b' : '#e11d48'}
          />
          {/* 底部液泡 */}
          <circle
            cx={38}
            cy={174}
            r={16}
            fill={state.isOutOfRange ? '#f59e0b' : '#e11d48'}
            stroke="#64748b"
            strokeWidth={2}
          />
          <circle cx={33} cy={169} r={4} fill="#ffffff" opacity={0.45} />

          {/* 刻度標線 */}
          {majorMarks.map((mark) => {
            const ratio = (mark - minC) / (maxC - minC);
            const y = tubeTop + tubeHeight - ratio * tubeHeight;
            return (
              <g key={mark}>
                <line x1={52} y1={y} x2={64} y2={y} stroke="#334155" strokeWidth={1.4} />
                <text
                  x={68}
                  y={y + 3.5}
                  fill="#1e293b"
                  fontSize={10}
                  fontWeight={700}
                  fontFamily="ui-monospace, monospace"
                >
                  {mark}°
                </text>
              </g>
            );
          })}
        </svg>

        <div className="flex flex-1 flex-col gap-2">
          <div
            data-testid="thermometer-reading"
            className={`rounded-xl border px-3 py-2 font-mono text-lg font-bold tabular-nums ${
              state.isOutOfRange
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-slate-300 bg-white text-slate-900'
            }`}
          >
            {formatted.text}
          </div>
          {formatted.reason ? (
            <p className="text-xs font-semibold text-amber-800">{formatted.reason}</p>
          ) : (
            <p className="text-xs text-slate-600">
              量程：{minC} °C ～ {maxC} °C（熱脹冷縮液柱）
            </p>
          )}

          {interactive && !readOnly ? (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>調整環境溫度 (°C)</span>
              <input
                type="range"
                data-testid="thermometer-slider"
                min={minC - 10}
                max={maxC + 10}
                step={0.5}
                value={tempC}
                onChange={(e) => setTempC(Number(e.target.value))}
                className="h-11 w-full cursor-pointer accent-rose-600"
                aria-label="調整溫度計測試溫度"
              />
            </label>
          ) : null}
        </div>
      </div>
    </div>
  );
}
