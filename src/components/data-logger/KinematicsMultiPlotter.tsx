import {
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Layers, TrendingUp } from 'lucide-react';
import {
  normalizeZero,
  type NiceAxisScale,
} from '../../engines/dataLoggerMath';
import {
  buildPositionCurveSegments,
  computeKinematicsAxisScales,
  computeKinematicsTangentsAtTime,
  computeSignedAreaUnderCurve,
  extractKinematicsSamplesFromDataPoints,
  normalizeKinematicsSamples,
  sampleKinematicsAtTime,
  type KinematicsMetric,
  type KinematicsPositionSegment,
  type KinematicsSample,
  type KinematicsSignedAreaResult,
  type KinematicsTangentResult,
} from '../../engines/kinematicsPlotterMath';
import type { DataPoint } from '../../types/simulation';

export interface KinematicsMultiPlotterProps {
  /** 直接傳入標準運動學樣本序列 (t, x, v, a) */
  samples?: readonly KinematicsSample[];
  /** 相容既有實驗室 DataPoint[]（預設讀取 position/x、velocity/v、acceleration/a） */
  dataPoints?: readonly DataPoint[];
  /** DataPoint 欄位鍵名覆寫 */
  seriesKeys?: {
    x?: string;
    v?: string;
    a?: string;
  };
  /** 各物理量單位 */
  units?: {
    t?: string;
    x?: string;
    v?: string;
    a?: string;
  };
  /** 各物理量顯示小數位數 */
  precision?: {
    t?: number;
    x?: number;
    v?: number;
    a?: number;
  };
  /** 受控或預設開關：顯示切線斜率（x-t 斜率＝v、v-t 斜率＝a） */
  showTangentSlopes?: boolean;
  defaultShowTangentSlopes?: boolean;
  onToggleTangentSlopes?: (next: boolean) => void;
  /** 受控或預設開關：顯示圖下面積（v-t 面積＝Δx、a-t 面積＝Δv） */
  showIntegralAreas?: boolean;
  defaultShowIntegralAreas?: boolean;
  onToggleIntegralAreas?: (next: boolean) => void;
  /** 受控時間軸游標（秒）；傳入時與外部時間同步連動 */
  activeTime?: number | null;
  onActiveTimeChange?: (
    timeS: number | null,
    sample: KinematicsSample | null,
  ) => void;
  hideControls?: boolean;
  emptyTitle?: string;
  emptyHint?: string;
}

const SVG_WIDTH = 560;
const SVG_HEIGHT = 122;
const MARGIN_LEFT = 54;
const MARGIN_RIGHT = 18;
const MARGIN_TOP = 10;
const MARGIN_BOTTOM = 22;
const PLOT_LEFT = MARGIN_LEFT;
const PLOT_RIGHT = SVG_WIDTH - MARGIN_RIGHT;
const PLOT_TOP = MARGIN_TOP;
const PLOT_BOTTOM = SVG_HEIGHT - MARGIN_BOTTOM;
const PLOT_WIDTH = PLOT_RIGHT - PLOT_LEFT;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;

const METRIC_META: Record<
  KinematicsMetric,
  { title: string; symbol: string; color: string; defaultUnit: string }
> = {
  x: { title: 'x-t 位置－時間', symbol: 'x', color: '#0369a1', defaultUnit: 'm' },
  v: { title: 'v-t 速度－時間', symbol: 'v', color: '#0f766e', defaultUnit: 'm/s' },
  a: { title: 'a-t 加速度－時間', symbol: 'a', color: '#b45309', defaultUnit: 'm/s²' },
};

function formatFixed(value: number, precision: number): string {
  const rounded = normalizeZero(Number(value.toFixed(precision)));
  return rounded.toFixed(precision);
}

interface KinematicsChartPanelProps {
  metric: KinematicsMetric;
  unit: string;
  precision: number;
  slopeUnit?: string;
  slopePrecision?: number;
  areaUnit?: string;
  areaPrecision?: number;
  tUnit: string;
  tPrecision: number;
  showBottomAxisLabel: boolean;
  samples: readonly KinematicsSample[];
  positionSegments?: readonly KinematicsPositionSegment[];
  tScale: NiceAxisScale;
  yScale: NiceAxisScale;
  hasData: boolean;
  activeSample: KinematicsSample | null;
  referenceSample: KinematicsSample | null;
  tangent: KinematicsTangentResult | null;
  areaResult: KinematicsSignedAreaResult | null;
  onPointerUpdate: (e: ReactPointerEvent<SVGSVGElement>) => void;
  onPointerDownCapture: (e: ReactPointerEvent<SVGSVGElement>) => void;
  onPointerRelease: (e: ReactPointerEvent<SVGSVGElement>) => void;
  onPointerLeave: (e: ReactPointerEvent<SVGSVGElement>) => void;
}

function KinematicsChartPanel({
  metric,
  unit,
  precision,
  slopeUnit,
  slopePrecision = 2,
  areaUnit,
  areaPrecision = 2,
  tUnit,
  tPrecision,
  showBottomAxisLabel,
  samples,
  positionSegments,
  tScale,
  yScale,
  hasData,
  activeSample,
  referenceSample,
  tangent,
  areaResult,
  onPointerUpdate,
  onPointerDownCapture,
  onPointerRelease,
  onPointerLeave,
}: KinematicsChartPanelProps) {
  const clipId = useId();
  const meta = METRIC_META[metric];

  const tSpan = tScale.max - tScale.min || 1;
  const ySpan = yScale.max - yScale.min || 1;
  const tToPx = (t: number): number =>
    PLOT_LEFT + ((t - tScale.min) / tSpan) * PLOT_WIDTH;
  const yToPx = (y: number): number =>
    PLOT_BOTTOM - ((y - yScale.min) / ySpan) * PLOT_HEIGHT;

  const curvePath = useMemo(() => {
    if (!hasData || samples.length < 2) return '';
    if (metric === 'x' && positionSegments && positionSegments.length > 0) {
      const first = positionSegments[0];
      const parts = [`M ${tToPx(first.t0).toFixed(2)} ${yToPx(first.x0).toFixed(2)}`];
      for (const seg of positionSegments) {
        if (
          seg.isHermite &&
          seg.c1t !== null &&
          seg.c1x !== null &&
          seg.c2t !== null &&
          seg.c2x !== null
        ) {
          parts.push(
            `C ${tToPx(seg.c1t).toFixed(2)} ${yToPx(seg.c1x).toFixed(2)}, ${tToPx(seg.c2t).toFixed(2)} ${yToPx(seg.c2x).toFixed(2)}, ${tToPx(seg.t1).toFixed(2)} ${yToPx(seg.x1).toFixed(2)}`,
          );
        } else {
          parts.push(
            `L ${tToPx(seg.t1).toFixed(2)} ${yToPx(seg.x1).toFixed(2)}`,
          );
        }
      }
      return parts.join(' ');
    }

    return samples
      .map(
        (pt, idx) =>
          `${idx === 0 ? 'M' : 'L'} ${tToPx(pt.t).toFixed(2)} ${yToPx(pt[metric]).toFixed(2)}`,
      )
      .join(' ');
  }, [hasData, samples, metric, positionSegments, tScale, yScale]);

  const activeY = activeSample ? activeSample[metric] : null;
  const headerValue = activeSample
    ? activeSample[metric]
    : referenceSample
      ? referenceSample[metric]
      : null;

  return (
    <div
      data-testid={`kinematics-chart-${metric}t`}
      className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white"
    >
      {/* 單圖標題與即時教學指標列（切線斜率／圖下面積） */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-100 bg-slate-50/90 px-2.5 py-1 text-[11px]">
        <div className="flex items-center gap-1.5 font-bold text-slate-800">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: meta.color }}
            aria-hidden="true"
          />
          <span>
            {meta.title} ({unit})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
          {headerValue !== null ? (
            <span
              data-testid={`kinematics-value-${metric}t`}
              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-semibold"
              style={{ color: meta.color }}
            >
              {meta.symbol} = {formatFixed(headerValue, precision)} {unit}
            </span>
          ) : (
            <span className="text-slate-400">—</span>
          )}

          {tangent ? (
            <span
              data-testid={`kinematics-tangent-badge-${metric}t`}
              className="rounded border border-violet-200 bg-violet-50 px-1.5 py-0.5 font-semibold text-violet-900"
            >
              斜率={metric === 'x' ? 'v' : 'a'} ={' '}
              {formatFixed(tangent.slope, slopePrecision)}{' '}
              {slopeUnit ?? (metric === 'x' ? 'm/s' : 'm/s²')}
            </span>
          ) : null}

          {areaResult ? (
            <span
              data-testid={`kinematics-area-badge-${metric}t`}
              className="rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 font-semibold text-teal-950"
            >
              面積={metric === 'v' ? 'Δx' : 'Δv'} ={' '}
              {formatFixed(areaResult.netSignedArea, areaPrecision)}{' '}
              {areaUnit ?? (metric === 'v' ? 'm' : 'm/s')}
            </span>
          ) : null}
        </div>
      </div>

      {/* 固定對齊寬度之 SVG 圖區 */}
      <div className="relative w-full bg-white">
        <svg
          data-testid={`kinematics-svg-${metric}t`}
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`${meta.title} 圖表`}
          onPointerDown={(e) => {
            onPointerDownCapture(e);
            onPointerUpdate(e);
          }}
          onPointerMove={onPointerUpdate}
          onPointerUp={onPointerRelease}
          onPointerCancel={onPointerRelease}
          onPointerLeave={onPointerLeave}
          className="block h-auto w-full cursor-crosshair select-none touch-none"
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

          <rect
            x={PLOT_LEFT}
            y={PLOT_TOP}
            width={PLOT_WIDTH}
            height={PLOT_HEIGHT}
            fill="#ffffff"
          />

          {/* 水平格線與 Y 軸刻度 */}
          {yScale.ticks.map((tick) => {
            const py = yToPx(tick);
            const isZero = Math.abs(tick) < 1e-9;
            return (
              <g key={`y-${tick}`}>
                <line
                  x1={PLOT_LEFT}
                  y1={py}
                  x2={PLOT_RIGHT}
                  y2={py}
                  stroke={isZero ? '#64748b' : '#e2e8f0'}
                  strokeWidth={isZero ? 1.25 : 0.8}
                  strokeDasharray={isZero ? undefined : '3 3'}
                />
                <text
                  x={PLOT_LEFT - 6}
                  y={py + 3.5}
                  textAnchor="end"
                  fontSize="10.5"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  fill="#334155"
                >
                  {tick.toFixed(yScale.decimals)}
                </text>
              </g>
            );
          })}

          {/* 垂直時間格線與同步 X 軸刻度 */}
          {tScale.ticks.map((tick) => {
            const px = tToPx(tick);
            return (
              <g key={`t-${tick}`}>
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
                  y={PLOT_BOTTOM + 14}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  fill="#334155"
                >
                  {tick.toFixed(tScale.decimals)}
                </text>
              </g>
            );
          })}

          <rect
            x={PLOT_LEFT}
            y={PLOT_TOP}
            width={PLOT_WIDTH}
            height={PLOT_HEIGHT}
            fill="none"
            stroke="#94a3b8"
            strokeWidth={1}
          />

          {showBottomAxisLabel ? (
            <text
              x={PLOT_RIGHT}
              y={SVG_HEIGHT - 2}
              textAnchor="end"
              fontSize="10"
              fontWeight="600"
              fill="#475569"
            >
              時間 t ({tUnit})
            </text>
          ) : null}

          <g clipPath={`url(#${clipId})`}>
            {/* 圖下有號面積著色（正向青綠 / 負向折返玫紅） */}
            {areaResult && areaResult.polygons.length > 0 ? (
              <g data-testid={`kinematics-area-${metric}t`}>
                {areaResult.polygons.map((poly, idx) => {
                  const ptsAttr = poly.points
                    .map(
                      (pt) =>
                        `${tToPx(pt.t).toFixed(2)},${yToPx(pt.value).toFixed(2)}`,
                    )
                    .join(' ');
                  const isPos = poly.sign === 'positive';
                  return (
                    <polygon
                      key={`${metric}-poly-${idx}`}
                      data-sign={poly.sign}
                      points={ptsAttr}
                      fill={isPos ? '#0d9488' : '#e11d48'}
                      fillOpacity={0.24}
                      stroke={isPos ? '#0f766e' : '#be123c'}
                      strokeOpacity={0.55}
                      strokeWidth={0.9}
                    />
                  );
                })}
              </g>
            ) : null}

            {/* 主數據曲線 */}
            {curvePath ? (
              <path
                data-testid={`kinematics-curve-${metric}t`}
                d={curvePath}
                fill="none"
                stroke={meta.color}
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}

            {/* 取樣點標記（樣本數適中時繪製圓點避免密集重疊） */}
            {hasData && samples.length <= 60
              ? samples.map((pt, idx) => (
                  <circle
                    key={pt.id ?? `${metric}-pt-${idx}`}
                    cx={tToPx(pt.t)}
                    cy={yToPx(pt[metric])}
                    r={2.8}
                    fill={meta.color}
                    stroke="#ffffff"
                    strokeWidth={1}
                  />
                ))
              : null}

            {/* 切線斜率視覺化線段 */}
            {tangent ? (
              <g data-testid={`kinematics-tangent-${metric}t`}>
                <line
                  x1={tToPx(tangent.t1)}
                  y1={yToPx(tangent.y1)}
                  x2={tToPx(tangent.t2)}
                  y2={yToPx(tangent.y2)}
                  stroke="#7c3aed"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                />
                <circle
                  cx={tToPx(tangent.tStar)}
                  cy={yToPx(tangent.yStar)}
                  r={4.2}
                  fill="#ffffff"
                  stroke="#7c3aed"
                  strokeWidth={2.2}
                />
              </g>
            ) : null}

            {/* 三圖同步紅色垂直虛線十字游標 */}
            {activeSample && activeY !== null ? (
              (() => {
                const cx = tToPx(activeSample.t);
                const cy = yToPx(activeY);
                const labelText = `t=${formatFixed(activeSample.t, tPrecision)}${tUnit}`;
                const pillWidth = Math.max(46, labelText.length * 6.2 + 10);
                const pillCenter = Math.min(
                  PLOT_RIGHT - pillWidth / 2 - 2,
                  Math.max(PLOT_LEFT + pillWidth / 2 + 2, cx),
                );
                return (
                  <g data-testid={`kinematics-crosshair-${metric}t`}>
                    <line
                      x1={cx}
                      y1={PLOT_TOP}
                      x2={cx}
                      y2={PLOT_BOTTOM}
                      stroke="#dc2626"
                      strokeWidth={1.6}
                      strokeDasharray="4 3"
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={4.5}
                      fill="#dc2626"
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                    <rect
                      x={pillCenter - pillWidth / 2}
                      y={PLOT_TOP + 2}
                      width={pillWidth}
                      height={14}
                      rx={3}
                      fill="#fef2f2"
                      fillOpacity={0.94}
                      stroke="#fca5a5"
                      strokeWidth={0.8}
                    />
                    <text
                      x={pillCenter}
                      y={PLOT_TOP + 12}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="700"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      fill="#b91c1c"
                    >
                      {labelText}
                    </text>
                  </g>
                );
              })()
            ) : null}
          </g>
        </svg>
      </div>
    </div>
  );
}

export function KinematicsMultiPlotter({
  samples,
  dataPoints,
  seriesKeys,
  units,
  precision,
  showTangentSlopes,
  defaultShowTangentSlopes = false,
  onToggleTangentSlopes,
  showIntegralAreas,
  defaultShowIntegralAreas = false,
  onToggleIntegralAreas,
  activeTime,
  onActiveTimeChange,
  hideControls = false,
  emptyTitle = '運動學三圖連動待命',
  emptyHint = '播放模擬或載入運動數據後，支援滑鼠與觸控拖曳讀取 (t, x, v, a)',
}: KinematicsMultiPlotterProps) {
  const [internalTangents, setInternalTangents] = useState(
    defaultShowTangentSlopes,
  );
  const [internalAreas, setInternalAreas] = useState(defaultShowIntegralAreas);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const isDraggingRef = useRef(false);

  const tangentEnabled = showTangentSlopes ?? internalTangents;
  const areaEnabled = showIntegralAreas ?? internalAreas;

  const tUnit = units?.t ?? 's';
  const xUnit = units?.x ?? 'm';
  const vUnit = units?.v ?? 'm/s';
  const aUnit = units?.a ?? 'm/s²';

  const tPrec = precision?.t ?? 2;
  const xPrec = precision?.x ?? 2;
  const vPrec = precision?.v ?? 2;
  const aPrec = precision?.a ?? 2;

  const normalizedSamples = useMemo(() => {
    if (samples !== undefined) {
      return normalizeKinematicsSamples(samples);
    }
    if (dataPoints !== undefined) {
      return extractKinematicsSamplesFromDataPoints(dataPoints, seriesKeys);
    }
    return [];
  }, [samples, dataPoints, seriesKeys]);

  const scales = useMemo(
    () => computeKinematicsAxisScales(normalizedSamples, { includeZeroForVA: true }),
    [normalizedSamples],
  );

  const positionCurve = useMemo(
    () => buildPositionCurveSegments(normalizedSamples),
    [normalizedSamples],
  );

  const tMin = normalizedSamples[0]?.t ?? 0;
  const tMax = normalizedSamples[normalizedSamples.length - 1]?.t ?? 0;
  const hasMultipleTimePoints =
    normalizedSamples.length >= 2 && tMax - tMin > 1e-12;

  const effectiveTime = activeTime !== undefined ? activeTime : hoverTime;

  const activeSample = useMemo(() => {
    if (effectiveTime === null || !Number.isFinite(effectiveTime) || !scales.hasData) {
      return null;
    }
    return sampleKinematicsAtTime(normalizedSamples, effectiveTime);
  }, [effectiveTime, normalizedSamples, scales.hasData]);

  const latestSample =
    normalizedSamples.length > 0
      ? normalizedSamples[normalizedSamples.length - 1]
      : null;

  const readoutSample = activeSample ?? latestSample;

  const tangentTime = useMemo(() => {
    if (!tangentEnabled || !hasMultipleTimePoints) return null;
    if (activeSample) return activeSample.t;
    return 0.5 * (tMin + tMax);
  }, [tangentEnabled, hasMultipleTimePoints, activeSample, tMin, tMax]);

  const tangents = useMemo(() => {
    if (tangentTime === null) return null;
    return computeKinematicsTangentsAtTime(normalizedSamples, tangentTime, {
      xYBounds: { min: scales.xScale.min, max: scales.xScale.max },
      vYBounds: { min: scales.vScale.min, max: scales.vScale.max },
    });
  }, [tangentTime, normalizedSamples, scales.xScale, scales.vScale]);

  const areaEndTime = activeSample ? activeSample.t : tMax;

  const vtArea = useMemo(() => {
    if (!areaEnabled || !hasMultipleTimePoints) return null;
    return computeSignedAreaUnderCurve(normalizedSamples, 'v', tMin, areaEndTime);
  }, [areaEnabled, hasMultipleTimePoints, normalizedSamples, tMin, areaEndTime]);

  const atArea = useMemo(() => {
    if (!areaEnabled || !hasMultipleTimePoints) return null;
    return computeSignedAreaUnderCurve(normalizedSamples, 'a', tMin, areaEndTime);
  }, [areaEnabled, hasMultipleTimePoints, normalizedSamples, tMin, areaEndTime]);

  const handleTangentToggle = () => {
    const next = !tangentEnabled;
    if (showTangentSlopes === undefined) {
      setInternalTangents(next);
    }
    onToggleTangentSlopes?.(next);
  };

  const handleAreaToggle = () => {
    const next = !areaEnabled;
    if (showIntegralAreas === undefined) {
      setInternalAreas(next);
    }
    onToggleIntegralAreas?.(next);
  };

  const handlePointerUpdate = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!scales.hasData) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;

    const svgX = ((e.clientX - rect.left) / rect.width) * SVG_WIDTH;
    const clampedX = Math.max(PLOT_LEFT, Math.min(PLOT_RIGHT, svgX));
    const tSpan = scales.tScale.max - scales.tScale.min;
    const rawTargetT =
      scales.tScale.min + ((clampedX - PLOT_LEFT) / PLOT_WIDTH) * tSpan;

    const clampedT = Math.max(tMin, Math.min(tMax, rawTargetT));
    const sampled = sampleKinematicsAtTime(normalizedSamples, clampedT);

    if (activeTime === undefined) {
      setHoverTime(clampedT);
    }
    onActiveTimeChange?.(clampedT, sampled);
  };

  const handlePointerDownCapture = (e: ReactPointerEvent<SVGSVGElement>) => {
    isDraggingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 合成指標事件在未啟動 pointerId 時可安全忽略 capture
    }
  };

  const handlePointerRelease = (e: ReactPointerEvent<SVGSVGElement>) => {
    isDraggingRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // 忽略無效 pointerId 釋放
    }
  };

  const handlePointerLeave = (e: ReactPointerEvent<SVGSVGElement>) => {
    // 觸控載具手指離開螢幕時保留紅線與讀值；僅滑鼠移出且非拖曳狀態時清除
    if (e.pointerType === 'mouse' && !isDraggingRef.current) {
      if (activeTime === undefined) {
        setHoverTime(null);
      }
      onActiveTimeChange?.(null, null);
    }
  };

  return (
    <div
      data-testid="kinematics-multi-plotter"
      className="flex flex-1 min-h-0 flex-col gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900"
    >
      {/* 教學視覺化控制列（>= 44x44 px 觸控目標） */}
      {!hideControls ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="kinematics-tangent-toggle"
              aria-pressed={tangentEnabled}
              onClick={handleTangentToggle}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-600 ${
                tangentEnabled
                  ? 'border-violet-700 bg-violet-50 text-violet-950 shadow-sm'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>顯示切線斜率</span>
              <span className="hidden text-[11px] font-medium opacity-80 sm:inline">
                (x-t 斜率＝v · v-t 斜率＝a)
              </span>
            </button>

            <button
              type="button"
              data-testid="kinematics-area-toggle"
              aria-pressed={areaEnabled}
              onClick={handleAreaToggle}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                areaEnabled
                  ? 'border-teal-700 bg-teal-50 text-teal-950 shadow-sm'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>顯示圖下面積</span>
              <span className="hidden text-[11px] font-medium opacity-80 sm:inline">
                (v-t 面積＝Δx · a-t 面積＝Δv)
              </span>
            </button>
          </div>
        </div>
      ) : null}

      {/* 即時同步讀值條 (t, x, v, a) + 正負向面積／切線摘要 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
        {readoutSample ? (
          <div
            data-testid="kinematics-readout-bar"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono font-semibold tabular-nums"
          >
            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-sans text-[11px] font-bold text-slate-700">
              {activeSample ? '游標時刻' : '最新狀態'}
            </span>
            <span
              data-testid="kinematics-readout-t"
              className={activeSample ? 'text-red-700' : 'text-slate-900'}
            >
              t = {formatFixed(readoutSample.t, tPrec)} {tUnit}
            </span>
            <span data-testid="kinematics-readout-x" className="text-sky-800">
              x = {formatFixed(readoutSample.x, xPrec)} {xUnit}
            </span>
            <span data-testid="kinematics-readout-v" className="text-teal-800">
              v = {formatFixed(readoutSample.v, vPrec)} {vUnit}
            </span>
            <span data-testid="kinematics-readout-a" className="text-amber-800">
              a = {formatFixed(readoutSample.a, aPrec)} {aUnit}
            </span>
          </div>
        ) : (
          <div
            data-testid="kinematics-readout-bar"
            className="text-[11px] font-medium text-slate-500"
          >
            尚無連動取樣數據
          </div>
        )}

        {(tangentEnabled || areaEnabled) && !hasMultipleTimePoints ? (
          <span className="text-[11px] font-medium text-amber-800">
            需至少 2 筆相異時間點以繪製切線斜率或圖下面積
          </span>
        ) : null}
      </div>

      {/* 面積開關啟用時顯示正／負向分色圖例與折返路徑長對照 */}
      {areaEnabled && vtArea ? (
        <div
          data-testid="kinematics-area-summary"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-[11px] font-semibold text-slate-800"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm border border-teal-700 bg-teal-600/30"
                aria-hidden="true"
              />
              <span>正向面積</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm border border-rose-700 bg-rose-600/30"
                aria-hidden="true"
              />
              <span>負向折返面積</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums">
            <span className="text-teal-900">
              正向: +{formatFixed(vtArea.positiveArea, xPrec)} {xUnit}
            </span>
            <span className="text-rose-800">
              負向: {formatFixed(vtArea.negativeArea, xPrec)} {xUnit}
            </span>
            <span className="text-slate-900">
              淨位移 Δx = {formatFixed(vtArea.netSignedArea, xPrec)} {xUnit}
            </span>
            <span className="text-slate-700">
              路徑長 = {formatFixed(vtArea.totalAbsoluteArea, xPrec)} {xUnit}
            </span>
            {atArea ? (
              <span className="text-amber-900">
                速度變化 Δv = {formatFixed(atArea.netSignedArea, vPrec)} {vUnit}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 三張垂直對齊之高對比 SVG 圖表區 */}
      <div className="relative flex flex-col gap-1.5">
        <KinematicsChartPanel
          metric="x"
          unit={xUnit}
          precision={xPrec}
          slopeUnit={vUnit}
          slopePrecision={vPrec}
          tUnit={tUnit}
          tPrecision={tPrec}
          showBottomAxisLabel={false}
          samples={normalizedSamples}
          positionSegments={positionCurve.segments}
          tScale={scales.tScale}
          yScale={scales.xScale}
          hasData={scales.hasData}
          activeSample={activeSample}
          referenceSample={latestSample}
          tangent={tangents?.xTangent ?? null}
          areaResult={null}
          onPointerUpdate={handlePointerUpdate}
          onPointerDownCapture={handlePointerDownCapture}
          onPointerRelease={handlePointerRelease}
          onPointerLeave={handlePointerLeave}
        />

        <KinematicsChartPanel
          metric="v"
          unit={vUnit}
          precision={vPrec}
          slopeUnit={aUnit}
          slopePrecision={aPrec}
          areaUnit={xUnit}
          areaPrecision={xPrec}
          tUnit={tUnit}
          tPrecision={tPrec}
          showBottomAxisLabel={false}
          samples={normalizedSamples}
          tScale={scales.tScale}
          yScale={scales.vScale}
          hasData={scales.hasData}
          activeSample={activeSample}
          referenceSample={latestSample}
          tangent={tangents?.vTangent ?? null}
          areaResult={vtArea}
          onPointerUpdate={handlePointerUpdate}
          onPointerDownCapture={handlePointerDownCapture}
          onPointerRelease={handlePointerRelease}
          onPointerLeave={handlePointerLeave}
        />

        <KinematicsChartPanel
          metric="a"
          unit={aUnit}
          precision={aPrec}
          areaUnit={vUnit}
          areaPrecision={vPrec}
          tUnit={tUnit}
          tPrecision={tPrec}
          showBottomAxisLabel={true}
          samples={normalizedSamples}
          tScale={scales.tScale}
          yScale={scales.aScale}
          hasData={scales.hasData}
          activeSample={activeSample}
          referenceSample={latestSample}
          tangent={null}
          areaResult={atArea}
          onPointerUpdate={handlePointerUpdate}
          onPointerDownCapture={handlePointerDownCapture}
          onPointerRelease={handlePointerRelease}
          onPointerLeave={handlePointerLeave}
        />

        {!scales.hasData ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center rounded-lg bg-white/80 px-4 text-center">
            <span className="text-xs font-bold text-slate-800">{emptyTitle}</span>
            <span className="mt-1 text-[11px] text-slate-600">{emptyHint}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
