import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Move } from 'lucide-react';
import {
  formatRulerReading,
  measureRulerSpanCm,
  type RulerMinScaleCm,
} from '../../engines/instrumentMath';

export interface RulerObjectRenderGeometry {
  startX: number;
  endX: number;
  baselineY: number;
  pxPerCm: number;
}

export interface RulerProps {
  /** 總量程 (cm)，預設 15 cm */
  lengthCm?: number;
  /** 最小刻度：1 cm 或 0.1 cm */
  minScaleCm?: RulerMinScaleCm;
  onMinScaleChange?: (scale: RulerMinScaleCm) => void;
  /** 起點與終點標記（用於估計值量測示範或物體對齊） */
  markStartCm?: number;
  markEndCm?: number;
  onMarkEndChange?: (endCm: number) => void;
  /** 是否允許水平拖曳平移直尺 */
  draggable?: boolean;
  /** 獨立拖曳直尺時，物體左端對齊於直尺上的起點刻度 (cm)，預設 0 */
  alignedStartCm?: number;
  onAlignedStartCmChange?: (startCm: number) => void;
  /** 自訂真實物體 SVG 繪製器（取代預設藍條） */
  objectRenderer?: (geom: RulerObjectRenderGeometry) => ReactNode;
  /** 是否隱藏數位讀數（供 M01 刻度練習防破梗） */
  hideReadout?: boolean;
  /** 隱藏底部物體長度拉桿（實物模式使用） */
  hideLengthSlider?: boolean;
  /** 精簡無外框模式（供巨幅主舞台直接嵌入） */
  frameless?: boolean;
  /** 自訂 SVG 高度樣式 */
  svgClassName?: string;
  className?: string;
}

export function Ruler({
  lengthCm = 15,
  minScaleCm: controlledScale,
  onMinScaleChange,
  markStartCm = 0,
  markEndCm: controlledEndCm,
  onMarkEndChange,
  draggable = true,
  alignedStartCm: controlledAlignedStartCm,
  onAlignedStartCmChange,
  objectRenderer,
  hideReadout = false,
  hideLengthSlider = false,
  frameless = false,
  svgClassName,
  className = '',
}: RulerProps) {
  const [internalScale, setInternalScale] = useState<RulerMinScaleCm>(0.1);
  const [internalEndCm, setInternalEndCm] = useState<number>(6.45);
  const [internalAlignedStartCm, setInternalAlignedStartCm] = useState<number>(0);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ startClientX: number; baseAlignedStartCm: number; pxPerClientPx: number } | null>(
    null,
  );

  const minScaleCm = controlledScale ?? internalScale;
  const markEndCm = controlledEndCm ?? internalEndCm;
  const spanCm = measureRulerSpanCm(markStartCm, markEndCm);
  const maxAlignedStartCm = Math.max(0, Number((lengthCm - spanCm - 0.3).toFixed(2)));
  const rawAlignedStartCm = controlledAlignedStartCm ?? internalAlignedStartCm;
  const alignedStartCm = Math.min(maxAlignedStartCm, Math.max(0, rawAlignedStartCm));
  const alignedEndCm = alignedStartCm + spanCm;

  const setScale = useCallback(
    (next: RulerMinScaleCm) => {
      if (onMinScaleChange) {
        onMinScaleChange(next);
      } else {
        setInternalScale(next);
      }
    },
    [onMinScaleChange],
  );

  const setEndCm = useCallback(
    (next: number) => {
      const clamped = Math.min(lengthCm, Math.max(markStartCm, next));
      if (onMarkEndChange) {
        onMarkEndChange(clamped);
      } else {
        setInternalEndCm(clamped);
      }
    },
    [lengthCm, markStartCm, onMarkEndChange],
  );

  const setAlignedStart = useCallback(
    (next: number) => {
      const clamped = Math.min(maxAlignedStartCm, Math.max(0, Number(next.toFixed(2))));
      if (onAlignedStartCmChange) {
        onAlignedStartCmChange(clamped);
      } else {
        setInternalAlignedStartCm(clamped);
      }
    },
    [maxAlignedStartCm, onAlignedStartCmChange],
  );

  const reading = formatRulerReading(spanCm, minScaleCm);

  // SVG 幾何：每 1 cm 占 40 單位，空間寬敞利於放大檢視實物與毫米刻度
  const padX = 28;
  const padRight = 50;
  const pxPerCm = 40;
  const svgW = padX + lengthCm * pxPerCm + padRight;
  const objectBaselineY = 44;
  const rulerTopY = 48;
  const rulerH = 72;
  const svgH = rulerTopY + rulerH + 8;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggable) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = svgRef.current?.getBoundingClientRect();
    const scaleFactor = rect && rect.width > 0 ? svgW / rect.width : 1;
    dragRef.current = {
      startClientX: e.clientX,
      baseAlignedStartCm: alignedStartCm,
      pxPerClientPx: scaleFactor,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    // 往左拖曳直尺 -> 直尺相對物體左移 -> 物體左端對應的直尺刻度變大
    const dxSvg = (e.clientX - dragRef.current.startClientX) * dragRef.current.pxPerClientPx;
    const deltaCm = -dxSvg / pxPerCm;
    setAlignedStart(dragRef.current.baseAlignedStartCm + deltaCm);
  };

  const handlePointerUp = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    // 放開時若非常接近整數刻度（±0.12 cm），輕微吸附以便教學對齊（如 0 cm、1 cm、2 cm）
    const nearestInt = Math.round(alignedStartCm);
    if (Math.abs(alignedStartCm - nearestInt) <= 0.12) {
      setAlignedStart(nearestInt);
    }
  };

  const ticks: Array<{ x: number; h: number; label?: string; major: boolean }> = [];
  const subSteps = minScaleCm === 0.1 ? 10 : 1;
  const totalSteps = lengthCm * subSteps;
  for (let i = 0; i <= totalSteps; i += 1) {
    const cm = i / subSteps;
    const isCm = i % subSteps === 0;
    const isHalf = subSteps === 10 && i % 5 === 0 && !isCm;
    ticks.push({
      x: padX + cm * pxPerCm,
      h: isCm ? 28 : isHalf ? 19 : 12,
      label: isCm ? String(cm) : undefined,
      major: isCm,
    });
  }

  const startX = padX + alignedStartCm * pxPerCm;
  const endX = padX + alignedEndCm * pxPerCm;

  const surface = (
    <div
      data-testid="ruler-drag-surface"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{ touchAction: 'none' }}
      className={`select-none ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${svgW} ${svgH}`}
        className={svgClassName ?? 'h-24 w-full'}
        role="img"
        aria-label={
          hideReadout
            ? `虛擬直尺，最小刻度 ${minScaleCm} 公分，讀數隱藏中`
            : `虛擬直尺，最小刻度 ${minScaleCm} 公分，目前讀數 ${reading.fullText}`
        }
      >
        {/* 實物待測物體（優先使用真實圖樣，預設為立體鉛筆） */}
        {objectRenderer ? (
          objectRenderer({
            startX,
            endX,
            baselineY: objectBaselineY,
            pxPerCm,
          })
        ) : (
          <g>
            {/* 預設黃色六角鉛筆實物圖樣 */}
            <rect
              x={startX}
              y={objectBaselineY - 22}
              width={Math.max(8, endX - startX - 18)}
              height={18}
              rx={2}
              fill="#f59e0b"
              stroke="#b45309"
              strokeWidth={1.3}
            />
            <rect
              x={startX}
              y={objectBaselineY - 22}
              width={Math.min(12, Math.max(4, endX - startX - 18))}
              height={18}
              rx={2}
              fill="#f43f5e"
              stroke="#be123c"
              strokeWidth={1.1}
            />
            <rect
              x={startX + Math.min(12, Math.max(4, endX - startX - 18))}
              y={objectBaselineY - 22}
              width={5}
              height={18}
              fill="#cbd5e1"
              stroke="#64748b"
              strokeWidth={0.8}
            />
            <polygon
              points={`${Math.max(startX + 4, endX - 18)},${objectBaselineY - 22} ${endX},${objectBaselineY - 13} ${Math.max(startX + 4, endX - 18)},${objectBaselineY - 4}`}
              fill="#fde68a"
              stroke="#b45309"
              strokeWidth={1.2}
            />
            <polygon
              points={`${Math.max(startX + 4, endX - 6)},${objectBaselineY - 16} ${endX},${objectBaselineY - 13} ${Math.max(startX + 4, endX - 6)},${objectBaselineY - 10}`}
              fill="#1e293b"
            />
          </g>
        )}

        {/* 直尺本體 */}
        <rect
          x={8}
          y={rulerTopY}
          width={svgW - 16}
          height={rulerH}
          rx={6}
          fill="#fef3c7"
          stroke="#b45309"
          strokeWidth={1.8}
        />
        {/* 刻度線 */}
        {ticks.map((tk, idx) => (
          <g key={idx}>
            <line
              x1={tk.x}
              y1={rulerTopY}
              x2={tk.x}
              y2={rulerTopY + tk.h}
              stroke="#78350f"
              strokeWidth={tk.major ? 1.6 : 0.95}
            />
            {tk.label !== undefined ? (
              <text
                x={tk.x}
                y={rulerTopY + 54}
                textAnchor="middle"
                fill="#78350f"
                fontSize={18}
                fontWeight={800}
                fontFamily="ui-monospace, monospace"
              >
                {tk.label}
              </text>
            ) : null}
          </g>
        ))}
        <text
          x={svgW - 12}
          y={rulerTopY + 60}
          textAnchor="end"
          fill="#92400e"
          fontSize={14}
          fontWeight={800}
        >
          cm
        </text>

        {/* 左端對齊虛線（非 0 刻度起點時特別標示，幫助學生讀起點） */}
        {alignedStartCm > 0.01 ? (
          <line
            x1={startX}
            y1={12}
            x2={startX}
            y2={rulerTopY + 34}
            stroke="#0284c7"
            strokeWidth={1.6}
            strokeDasharray="4 3"
          />
        ) : null}

        {/* 右端量測對齊虛線（畫於直尺上層確保不被尺身遮住） */}
        <line
          x1={endX}
          y1={10}
          x2={endX}
          y2={rulerTopY + 36}
          stroke="#dc2626"
          strokeWidth={1.8}
          strokeDasharray="4 3"
        />
      </svg>
    </div>
  );

  if (frameless) {
    return (
      <div data-testid="instrument-ruler" className={`flex flex-col ${className}`}>
        {surface}
      </div>
    );
  }

  return (
    <div
      data-testid="instrument-ruler"
      className={`flex flex-col gap-2 rounded-2xl border border-slate-300 bg-white p-2.5 shadow-sm ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950">
            直尺 Ruler
          </span>
          <span className="text-xs font-medium text-slate-600">
            最小刻度：{minScaleCm === 1 ? '1 cm' : '0.1 cm (1 mm)'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="ruler-scale-1cm"
            aria-pressed={minScaleCm === 1}
            onClick={() => setScale(1)}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
              minScaleCm === 1
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            1 cm
          </button>
          <button
            type="button"
            data-testid="ruler-scale-01cm"
            aria-pressed={minScaleCm === 0.1}
            onClick={() => setScale(0.1)}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
              minScaleCm === 0.1
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            0.1 cm
          </button>
        </div>
      </div>

      {/* 可拖曳平移的直尺本體 */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-1.5">
        {surface}
      </div>

      {/* 觸控寬帶滑桿調整量測端點 + 準確值／估計值讀數顯示 */}
      {!hideLengthSlider || !hideReadout ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!hideLengthSlider ? (
            <label className="flex min-h-[44px] flex-1 items-center gap-2 text-xs font-semibold text-slate-700">
              <Move className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="shrink-0">物體長度</span>
              <input
                type="range"
                data-testid="ruler-length-slider"
                min={0.5}
                max={lengthCm}
                step={0.05}
                value={markEndCm}
                onChange={(e) => setEndCm(Number(e.target.value))}
                className="h-11 w-full cursor-pointer accent-teal-700"
                aria-label="調整量測物體長度"
              />
            </label>
          ) : null}

          {hideReadout ? (
            <div
              data-testid="ruler-reading"
              className="flex items-center rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600"
            >
              請對齊刻度讀取
            </div>
          ) : (
            <div
              data-testid="ruler-reading"
              className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-lg font-extrabold tabular-nums"
            >
              <span className="text-slate-900" title="準確值">
                {reading.accurateText}
              </span>
              <span
                className="rounded bg-rose-100 px-1 text-rose-700"
                title="估計值（最後一位）"
              >
                {reading.estimatedDigit}
              </span>
              <span className="text-xs font-semibold text-slate-600">{reading.unit}</span>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
