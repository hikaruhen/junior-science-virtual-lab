import { useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { TrendingUp } from 'lucide-react';
import {
  computeLinearRegression,
  computeNiceAxisTicks,
  extractNumericValue,
  findNearestPointByX,
  formatDataCellDisplay,
  inferSeriesList,
  normalizeZero,
  type LinearRegressionResult,
  type SeriesMeta,
} from '../../engines/dataLoggerMath';
import type { DataPoint } from '../../types/simulation';

export interface LivePlotterProps {
  dataPoints: readonly DataPoint[];
  series?: readonly SeriesMeta[];
  xLabel?: string;
  xUnit?: string;
  xPrecision?: number;
  yLabel?: string;
  showTrendline?: boolean;
  defaultShowTrendline?: boolean;
  onToggleTrendline?: (next: boolean) => void;
  hideControls?: boolean;
  emptyTitle?: string;
  emptyHint?: string;
  onActivePointChange?: (point: DataPoint | null) => void;
}

const SVG_WIDTH = 520;
const SVG_HEIGHT = 162;
const MARGIN_LEFT = 48;
const MARGIN_RIGHT = 18;
const MARGIN_TOP = 12;
const MARGIN_BOTTOM = 28;
const PLOT_LEFT = MARGIN_LEFT;
const PLOT_RIGHT = SVG_WIDTH - MARGIN_RIGHT;
const PLOT_TOP = MARGIN_TOP;
const PLOT_BOTTOM = SVG_HEIGHT - MARGIN_BOTTOM;
const PLOT_WIDTH = PLOT_RIGHT - PLOT_LEFT;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;

interface SeriesComputed {
  meta: SeriesMeta;
  segments: Array<Array<{ id: string; x: number; y: number }>>;
  points: Array<{ id: string; x: number; y: number }>;
  regression: LinearRegressionResult | null;
}

export function LivePlotter({
  dataPoints,
  series,
  xLabel = '時間 t',
  xUnit = 's',
  xPrecision = 2,
  yLabel,
  showTrendline,
  defaultShowTrendline = false,
  onToggleTrendline,
  hideControls = false,
  emptyTitle = '即時折線／散佈圖待命',
  emptyHint = '點擊「單步」或「播放」收集數據，支援滑鼠與觸控讀值十字線',
  onActivePointChange,
}: LivePlotterProps) {
  const clipId = useId();
  const svgRef = useRef<SVGSVGElement>(null);

  const [internalTrendline, setInternalTrendline] = useState<boolean>(defaultShowTrendline);
  const [hoveredPointId, setHoveredPointId] = useState<string | null>(null);

  const trendlineEnabled = showTrendline ?? internalTrendline;

  const handleTrendlineClick = () => {
    const next = !trendlineEnabled;
    if (showTrendline === undefined) {
      setInternalTrendline(next);
    }
    onToggleTrendline?.(next);
  };

  const resolvedSeries = useMemo(
    () => inferSeriesList(dataPoints, series),
    [dataPoints, series],
  );

  const computed = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const pt of dataPoints) {
      if (Number.isFinite(pt.t)) {
        if (pt.t < minX) minX = pt.t;
        if (pt.t > maxX) maxX = pt.t;
      }
    }

    const seriesComputed: SeriesComputed[] = resolvedSeries.map((meta) => {
      const segments: Array<Array<{ id: string; x: number; y: number }>> = [];
      const flatPoints: Array<{ id: string; x: number; y: number }> = [];
      let currentSegment: Array<{ id: string; x: number; y: number }> = [];

      for (const pt of dataPoints) {
        const yVal = extractNumericValue(pt.series[meta.key]);
        if (Number.isFinite(pt.t) && yVal !== null) {
          const item = { id: pt.id, x: pt.t, y: yVal };
          currentSegment.push(item);
          flatPoints.push(item);
          if (yVal < minY) minY = yVal;
          if (yVal > maxY) maxY = yVal;
        } else if (currentSegment.length > 0) {
          segments.push(currentSegment);
          currentSegment = [];
        }
      }
      if (currentSegment.length > 0) {
        segments.push(currentSegment);
      }

      const regression = trendlineEnabled
        ? computeLinearRegression(flatPoints, meta.precision ?? 2)
        : null;

      return { meta, segments, points: flatPoints, regression };
    });

    const hasNumericData = Number.isFinite(minX) && Number.isFinite(minY);
    const xScale = hasNumericData
      ? computeNiceAxisTicks(minX, maxX, 5)
      : computeNiceAxisTicks(0, 5, 6);
    const yScale = hasNumericData
      ? computeNiceAxisTicks(minY, maxY, 5)
      : computeNiceAxisTicks(-1, 1, 5);

    return { hasNumericData, xScale, yScale, seriesComputed };
  }, [dataPoints, resolvedSeries, trendlineEnabled]);

  const xToPx = (x: number): number => {
    const span = computed.xScale.max - computed.xScale.min || 1;
    return PLOT_LEFT + ((x - computed.xScale.min) / span) * PLOT_WIDTH;
  };

  const yToPx = (y: number): number => {
    const span = computed.yScale.max - computed.yScale.min || 1;
    return PLOT_BOTTOM - ((y - computed.yScale.min) / span) * PLOT_HEIGHT;
  };

  const activePoint = useMemo(() => {
    if (!hoveredPointId) return null;
    return dataPoints.find((pt) => pt.id === hoveredPointId) ?? null;
  }, [dataPoints, hoveredPointId]);

  const updatePointerHover = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!svgRef.current || dataPoints.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;

    const svgX = ((e.clientX - rect.left) / rect.width) * SVG_WIDTH;
    const clampedX = Math.max(PLOT_LEFT, Math.min(PLOT_RIGHT, svgX));
    const xSpan = computed.xScale.max - computed.xScale.min;
    const targetX =
      computed.xScale.min + ((clampedX - PLOT_LEFT) / PLOT_WIDTH) * xSpan;

    const nearest = findNearestPointByX(dataPoints, targetX);
    const nextPoint = nearest?.point ?? null;
    setHoveredPointId(nextPoint?.id ?? null);
    onActivePointChange?.(nextPoint);
  };

  const clearHover = () => {
    setHoveredPointId(null);
    onActivePointChange?.(null);
  };

  const handlePointerLeave = (e: ReactPointerEvent<SVGSVGElement>) => {
    // 觸控載具放開手指時常伴隨 pointerleave，僅在滑鼠移出時自動清除十字線以保留觸控讀值
    if (e.pointerType === 'mouse') {
      clearHover();
    }
  };

  const primaryRegression =
    computed.seriesComputed.find((s) => s.regression !== null) ?? null;

  return (
    <div
      data-testid="live-plotter"
      className="flex flex-1 min-h-0 flex-col gap-1 rounded-xl border border-slate-200 bg-white p-1.5"
    >
      {/* 獨立使用時的內建趨勢線控制列；嵌於 DataSlotView 時可由外部統一工具列控制 */}
      {!hideControls ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {resolvedSeries.map((item) => (
              <span
                key={item.key}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-800"
              >
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: item.color }}
                  aria-hidden="true"
                />
                <span>{item.unit ? `${item.label} (${item.unit})` : item.label}</span>
              </span>
            ))}
          </div>

          <button
            type="button"
            data-testid="plotter-trendline-toggle"
            aria-pressed={trendlineEnabled}
            onClick={handleTrendlineClick}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
              trendlineEnabled
                ? 'border-sky-700 bg-sky-50 text-sky-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>趨勢線</span>
          </button>
        </div>
      ) : null}

      {/* 精簡圖例 + Hover 十字線讀值 / 趨勢線斜率資訊列 */}
      <div className="flex min-h-[24px] flex-wrap items-center justify-between gap-1.5 px-0.5 text-[11px]">
        {hideControls ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {resolvedSeries.map((item) => (
              <span
                key={item.key}
                className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-800"
              >
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: item.color }}
                  aria-hidden="true"
                />
                <span>{item.unit ? `${item.label} (${item.unit})` : item.label}</span>
              </span>
            ))}
          </div>
        ) : (
          <span className="font-mono text-slate-500">
            {yLabel ? `${yLabel} vs ${xLabel}` : `${xLabel}${xUnit ? ` (${xUnit})` : ''}`}
          </span>
        )}

        {activePoint ? (
          <div
            data-testid="plotter-hover-readout"
            className="inline-flex flex-wrap items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono font-semibold text-sky-950 tabular-nums"
          >
            <span>
              {xLabel} = {normalizeZero(activePoint.t).toFixed(xPrecision)}
              {xUnit ? ` ${xUnit}` : ''}
            </span>
            {resolvedSeries.map((s) => {
              const cell = formatDataCellDisplay(
                activePoint.series[s.key],
                s.precision ?? 2,
              );
              return (
                <span key={s.key} style={{ color: s.color }}>
                  {s.label}: {cell.text}
                </span>
              );
            })}
          </div>
        ) : trendlineEnabled ? (
          <div
            data-testid="plotter-trendline-badge"
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono font-semibold text-amber-950 tabular-nums"
          >
            {primaryRegression?.regression ? (
              <span>
                斜率 {primaryRegression.regression.slope.toFixed(2)} ·{' '}
                {primaryRegression.regression.equationText}
              </span>
            ) : (
              <span className="font-sans">需至少 2 筆相異橫軸數據點以擬合趨勢線</span>
            )}
          </div>
        ) : null}
      </div>

      {/* SVG 繪圖區 */}
      <div className="relative flex flex-1 min-h-[104px] items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white">
        <svg
          ref={svgRef}
          data-testid="live-plotter-svg"
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="即時科學數據折線與散佈圖"
          onPointerDown={updatePointerHover}
          onPointerMove={updatePointerHover}
          onPointerLeave={handlePointerLeave}
          onPointerCancel={clearHover}
          className="h-full w-full select-none touch-none"
        >
          <defs>
            <clipPath id={clipId}>
              <rect
                x={PLOT_LEFT - 2}
                y={PLOT_TOP - 2}
                width={PLOT_WIDTH + 4}
                height={PLOT_HEIGHT + 4}
              />
            </clipPath>
          </defs>

          {/* 畫布白底 */}
          <rect
            x={PLOT_LEFT}
            y={PLOT_TOP}
            width={PLOT_WIDTH}
            height={PLOT_HEIGHT}
            fill="#ffffff"
          />

          {/* 水平格線與 Y 軸刻度 */}
          {computed.yScale.ticks.map((tick) => {
            const py = yToPx(tick);
            const isZero = Math.abs(tick) < 1e-9;
            return (
              <g key={`y-${tick}`}>
                <line
                  x1={PLOT_LEFT}
                  y1={py}
                  x2={PLOT_RIGHT}
                  y2={py}
                  stroke={isZero ? '#94a3b8' : '#e2e8f0'}
                  strokeWidth={isZero ? 1.1 : 0.8}
                  strokeDasharray={isZero ? undefined : '3 3'}
                />
                <text
                  x={PLOT_LEFT - 6}
                  y={py + 4}
                  textAnchor="end"
                  fontSize="11"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  fill="#475569"
                >
                  {tick.toFixed(computed.yScale.decimals)}
                </text>
              </g>
            );
          })}

          {/* 垂直格線與 X 軸刻度 */}
          {computed.xScale.ticks.map((tick) => {
            const px = xToPx(tick);
            return (
              <g key={`x-${tick}`}>
                <line
                  x1={px}
                  y1={PLOT_TOP}
                  x2={px}
                  y2={PLOT_BOTTOM}
                  stroke="#e2e8f0"
                  strokeWidth={0.8}
                  strokeDasharray="3 3"
                />
                <text
                  x={px}
                  y={PLOT_BOTTOM + 15}
                  textAnchor="middle"
                  fontSize="11"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  fill="#475569"
                >
                  {tick.toFixed(computed.xScale.decimals)}
                </text>
              </g>
            );
          })}

          {/* X 軸與 Y 軸邊框線 */}
          <rect
            x={PLOT_LEFT}
            y={PLOT_TOP}
            width={PLOT_WIDTH}
            height={PLOT_HEIGHT}
            fill="none"
            stroke="#94a3b8"
            strokeWidth={1}
          />

          {/* X 軸單位標籤 */}
          <text
            x={PLOT_RIGHT}
            y={SVG_HEIGHT - 2}
            textAnchor="end"
            fontSize="10.5"
            fontWeight="600"
            fill="#64748b"
          >
            {xUnit ? `${xLabel} (${xUnit})` : xLabel}
          </text>

          {/* 數據曲線、資料點與可選線性趨勢線 */}
          <g clipPath={`url(#${clipId})`}>
            {computed.seriesComputed.map((item) => (
              <g key={item.meta.key}>
                {trendlineEnabled && item.regression ? (
                  <line
                    data-testid={`trendline-${item.meta.key}`}
                    x1={xToPx(computed.xScale.min)}
                    y1={yToPx(
                      item.regression.slope * computed.xScale.min +
                        item.regression.intercept,
                    )}
                    x2={xToPx(computed.xScale.max)}
                    y2={yToPx(
                      item.regression.slope * computed.xScale.max +
                        item.regression.intercept,
                    )}
                    stroke={item.meta.color}
                    strokeWidth={1.8}
                    strokeDasharray="6 4"
                    opacity={0.85}
                  />
                ) : null}

                {item.segments.map((seg, segIdx) => {
                  if (seg.length < 2) return null;
                  const pathD = seg
                    .map(
                      (pt, idx) =>
                        `${idx === 0 ? 'M' : 'L'} ${xToPx(pt.x).toFixed(2)} ${yToPx(pt.y).toFixed(2)}`,
                    )
                    .join(' ');
                  return (
                    <path
                      key={`${item.meta.key}-seg-${segIdx}`}
                      d={pathD}
                      fill="none"
                      stroke={item.meta.color}
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                })}

                {item.points.map((pt) => {
                  const isActive = activePoint?.id === pt.id;
                  return (
                    <circle
                      key={`${item.meta.key}-${pt.id}`}
                      cx={xToPx(pt.x)}
                      cy={yToPx(pt.y)}
                      r={isActive ? 5.2 : 3.2}
                      fill={item.meta.color}
                      stroke="#ffffff"
                      strokeWidth={isActive ? 1.8 : 1.1}
                    />
                  );
                })}
              </g>
            ))}

            {/* Hover / 觸控十字線 */}
            {activePoint && Number.isFinite(activePoint.t) ? (
              <g data-testid="plotter-crosshair">
                <line
                  x1={xToPx(activePoint.t)}
                  y1={PLOT_TOP}
                  x2={xToPx(activePoint.t)}
                  y2={PLOT_BOTTOM}
                  stroke="#0f172a"
                  strokeWidth={1.2}
                  strokeDasharray="3 3"
                  opacity={0.75}
                />
                <circle
                  cx={xToPx(activePoint.t)}
                  cy={PLOT_TOP + 3}
                  r={3}
                  fill="#0f172a"
                />
              </g>
            ) : null}
          </g>
        </svg>

        {!computed.hasNumericData ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-white/75 px-4 text-center">
            <span className="text-xs font-bold text-slate-800">{emptyTitle}</span>
            <span className="mt-0.5 text-[11px] text-slate-600">{emptyHint}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
