import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  BookmarkPlus,
  Compass,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  TrendingUp,
} from 'lucide-react';
import { normalizeZero, type NiceAxisScale } from '../../engines/dataLoggerMath';
import {
  buildPositionCurveSegments,
  computeKinematicsAxisScales,
  computeKinematicsTangentsAtTime,
  computeSignedAreaUnderCurve,
  normalizeKinematicsSamples,
  sampleKinematicsAtTime,
  type KinematicsMetric,
  type KinematicsPositionSegment,
  type KinematicsSample,
  type KinematicsSignedAreaResult,
  type KinematicsTangentResult,
} from '../../engines/kinematicsPlotterMath';
import { computeKinematics1D } from '../../engines/mechanicsEngine';
import {
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';

export interface SubExpKinematicsPlotsPreset {
  id: string;
  title: string;
  description: string;
  v0Mps: number;
  aMps2: number;
}

export const M11_PLOT_PRESETS: readonly SubExpKinematicsPlotsPreset[] = [
  {
    id: 'rest',
    title: '靜止狀態',
    description: '初速與加速度皆為 0，x-t 為水平線，v-t 與 a-t 皆貼合零軸。',
    v0Mps: 0,
    aMps2: 0,
  },
  {
    id: 'uniform_v',
    title: '等速度運動',
    description: 'v₀ = +4.0 m/s、a = 0，x-t 為斜直線，v-t 為水平線。',
    v0Mps: 4,
    aMps2: 0,
  },
  {
    id: 'uniform_a',
    title: '等加速度運動',
    description: 'v₀ = 0、a = +2.0 m/s²，x-t 為開口向上拋物線，v-t 斜率恆正。',
    v0Mps: 0,
    aMps2: 2,
  },
  {
    id: 'turnback_decel',
    title: '折返減速運動',
    description: '先向東減速至 v = 0 後向西加速折返，觀察 v-t 正負面積抵銷。',
    v0Mps: 9,
    aMps2: -3,
  },
] as const;

export interface SubExpKinematicsPlotsObservation {
  presetId: string;
  initialVelocityMps: number;
  accelerationMps2: number;
  currentTimeS: number;
  currentPositionM: number;
  currentVelocityMps: number;
  turnBackTimeS: number | null;
  showTangentSlopes: boolean;
  showIntegralAreas: boolean;
}

export interface SubExpKinematicsPlotsProps {
  playIntent: PlayIntentState;
  resetCounter: number;
  localPlayOverride: boolean | null;
  onToggleLocalPlay: () => void;
  onStopLocalPlay: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpKinematicsPlotsObservation) => void;
}

const TOTAL_DURATION_S = 8;
const SAMPLE_DT_S = 0.2;
const SVG_W = 760;
const SVG_H = 132;
const TRACK_PAD_X = 48;
const TRACK_RIGHT_X = SVG_W - TRACK_PAD_X;
const TRACK_SPAN_PX = TRACK_RIGHT_X - TRACK_PAD_X;

const CHART_SVG_W = 400;
const CHART_SVG_H = 186;
const CHART_MARGIN_LEFT = 46;
const CHART_MARGIN_RIGHT = 18;
const CHART_MARGIN_TOP = 12;
const CHART_MARGIN_BOTTOM = 38;
const CHART_PLOT_LEFT = CHART_MARGIN_LEFT;
const CHART_PLOT_RIGHT = CHART_SVG_W - CHART_MARGIN_RIGHT;
const CHART_PLOT_TOP = CHART_MARGIN_TOP;
const CHART_PLOT_BOTTOM = CHART_SVG_H - CHART_MARGIN_BOTTOM;
const CHART_PLOT_WIDTH = CHART_PLOT_RIGHT - CHART_PLOT_LEFT;
const CHART_PLOT_HEIGHT = CHART_PLOT_BOTTOM - CHART_PLOT_TOP;

const METRIC_META: Record<
  KinematicsMetric,
  { title: string; symbol: string; color: string; unit: string; slopeUnit?: string; areaUnit?: string }
> = {
  x: { title: 'x-t 位置', symbol: 'x', color: '#0369a1', unit: 'm', slopeUnit: 'm/s' },
  v: { title: 'v-t 速度', symbol: 'v', color: '#0f766e', unit: 'm/s', slopeUnit: 'm/s²', areaUnit: 'm' },
  a: { title: 'a-t 加速度', symbol: 'a', color: '#b45309', unit: 'm/s²', areaUnit: 'm/s' },
};

function formatPlotFixed(value: number, precision = 2): string {
  const rounded = normalizeZero(Number(value.toFixed(precision)));
  return rounded.toFixed(precision);
}

interface HorizontalKinematicsChartProps {
  metric: KinematicsMetric;
  samples: readonly KinematicsSample[];
  positionSegments?: readonly KinematicsPositionSegment[];
  tScale: NiceAxisScale;
  yScale: NiceAxisScale;
  hasData: boolean;
  activeSample: KinematicsSample | null;
  referenceSample: KinematicsSample | null;
  tangent: KinematicsTangentResult | null;
  areaResult: KinematicsSignedAreaResult | null;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onTimeSelect: (timeS: number | null) => void;
}

function HorizontalKinematicsChart({
  metric,
  samples,
  positionSegments,
  tScale,
  yScale,
  hasData,
  activeSample,
  referenceSample,
  tangent,
  areaResult,
  isExpanded,
  onToggleExpand,
  onTimeSelect,
}: HorizontalKinematicsChartProps) {
  const clipId = useId();
  const dragOriginRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const meta = METRIC_META[metric];
  const tMin = samples[0]?.t ?? 0;
  const tMax = samples[samples.length - 1]?.t ?? 0;

  const tSpan = tScale.max - tScale.min || 1;
  const ySpan = yScale.max - yScale.min || 1;
  const tToPx = (t: number): number =>
    CHART_PLOT_LEFT + ((t - tScale.min) / tSpan) * CHART_PLOT_WIDTH;
  const yToPx = (y: number): number =>
    CHART_PLOT_BOTTOM - ((y - yScale.min) / ySpan) * CHART_PLOT_HEIGHT;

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
          parts.push(`L ${tToPx(seg.t1).toFixed(2)} ${yToPx(seg.x1).toFixed(2)}`);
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

  const updatePointerTime = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!hasData) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * CHART_SVG_W;
    const clampedX = Math.max(CHART_PLOT_LEFT, Math.min(CHART_PLOT_RIGHT, svgX));
    const rawT =
      tScale.min + ((clampedX - CHART_PLOT_LEFT) / CHART_PLOT_WIDTH) * tSpan;
    onTimeSelect(Math.max(tMin, Math.min(tMax, rawT)));
  };

  const activeY = activeSample ? activeSample[metric] : null;
  const headerValue = activeSample
    ? activeSample[metric]
    : referenceSample
      ? referenceSample[metric]
      : null;

  return (
    <div
      data-testid={`kinematics-chart-${metric}t`}
      className={`flex flex-col overflow-hidden rounded-lg border bg-white ${
        isExpanded ? 'border-teal-500 ring-1 ring-teal-500/40 lg:col-span-3' : 'border-slate-200'
      }`}
    >
      <button
        type="button"
        data-testid={`kinematics-zoom-${metric}t`}
        onClick={onToggleExpand}
        title={isExpanded ? '點擊還原三圖並排' : '單擊放大檢視此圖表'}
        className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-1 border-b border-slate-100 bg-slate-50/90 px-2 py-1 text-left text-[11px] hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
      >
        <div className="flex items-center gap-1.5 font-bold text-slate-800">
          <span
            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: meta.color }}
            aria-hidden="true"
          />
          <span>
            {meta.title} ({meta.unit})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 font-mono tabular-nums">
          {headerValue !== null ? (
            <span
              data-testid={`kinematics-value-${metric}t`}
              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-semibold"
              style={{ color: meta.color }}
            >
              {meta.symbol}={formatPlotFixed(headerValue)} {meta.unit}
            </span>
          ) : null}

          {tangent ? (
            <span
              data-testid={`kinematics-tangent-badge-${metric}t`}
              className="rounded border border-violet-200 bg-violet-50 px-1 py-0.5 font-semibold text-violet-900"
            >
              斜率={formatPlotFixed(tangent.slope)} {meta.slopeUnit}
            </span>
          ) : null}

          {areaResult ? (
            <span
              data-testid={`kinematics-area-badge-${metric}t`}
              className="rounded border border-teal-200 bg-teal-50 px-1 py-0.5 font-semibold text-teal-950"
            >
              面積={formatPlotFixed(areaResult.netSignedArea)} {meta.areaUnit}
            </span>
          ) : null}

          <span className="inline-flex items-center gap-0.5 rounded bg-slate-200/70 px-1 py-0.5 font-sans text-[10px] font-bold text-slate-700">
            {isExpanded ? (
              <>
                <Minimize2 className="h-3 w-3" aria-hidden="true" />
                還原
              </>
            ) : (
              <>
                <Maximize2 className="h-3 w-3" aria-hidden="true" />
                放大
              </>
            )}
          </span>
        </div>
      </button>

      <div className="relative w-full bg-white">
        <svg
          data-testid={`kinematics-svg-${metric}t`}
          viewBox={`0 0 ${CHART_SVG_W} ${CHART_SVG_H}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`${meta.title} 圖表`}
          onPointerDown={(e) => {
            dragOriginRef.current = { x: e.clientX, y: e.clientY, moved: false };
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            updatePointerTime(e);
          }}
          onPointerMove={(e) => {
            if (dragOriginRef.current) {
              const dist = Math.hypot(
                e.clientX - dragOriginRef.current.x,
                e.clientY - dragOriginRef.current.y,
              );
              if (dist >= 6) dragOriginRef.current.moved = true;
            }
            updatePointerTime(e);
          }}
          onPointerUp={(e) => {
            const wasClick = dragOriginRef.current && !dragOriginRef.current.moved;
            dragOriginRef.current = null;
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // ignore
            }
            if (wasClick) {
              onToggleExpand();
            }
          }}
          onPointerCancel={() => {
            dragOriginRef.current = null;
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse' && !dragOriginRef.current) {
              onTimeSelect(null);
            }
          }}
          className={`block w-full cursor-crosshair select-none touch-none ${
            isExpanded ? 'h-auto max-h-[215px]' : 'h-auto max-h-[168px]'
          }`}
        >
          <defs>
            <clipPath id={clipId}>
              <rect
                x={CHART_PLOT_LEFT - 2}
                y={CHART_PLOT_TOP - 2}
                width={CHART_PLOT_WIDTH + 4}
                height={CHART_PLOT_HEIGHT + 4}
              />
            </clipPath>
          </defs>

          <rect
            x={CHART_PLOT_LEFT}
            y={CHART_PLOT_TOP}
            width={CHART_PLOT_WIDTH}
            height={CHART_PLOT_HEIGHT}
            fill="#ffffff"
          />

          {yScale.ticks.map((tick) => {
            const py = yToPx(tick);
            const isZero = Math.abs(tick) < 1e-9;
            return (
              <g key={`y-${tick}`}>
                <line
                  x1={CHART_PLOT_LEFT}
                  y1={py}
                  x2={CHART_PLOT_RIGHT}
                  y2={py}
                  stroke={isZero ? '#64748b' : '#e2e8f0'}
                  strokeWidth={isZero ? 1.25 : 0.8}
                  strokeDasharray={isZero ? undefined : '3 3'}
                />
                <text
                  x={CHART_PLOT_LEFT - 5}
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

          {tScale.ticks.map((tick) => {
            const px = tToPx(tick);
            return (
              <g key={`t-${tick}`}>
                <line
                  x1={px}
                  y1={CHART_PLOT_TOP}
                  x2={px}
                  y2={CHART_PLOT_BOTTOM}
                  stroke="#e2e8f0"
                  strokeWidth={0.8}
                  strokeDasharray="3 3"
                />
                <text
                  x={px}
                  y={CHART_PLOT_BOTTOM + 14}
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
            x={CHART_PLOT_LEFT}
            y={CHART_PLOT_TOP}
            width={CHART_PLOT_WIDTH}
            height={CHART_PLOT_HEIGHT}
            fill="none"
            stroke="#94a3b8"
            strokeWidth={1}
          />

          {/* X 軸標題置中並下移至刻度下方（避免壓到末刻度 8） */}
          <text
            x={(CHART_PLOT_LEFT + CHART_PLOT_RIGHT) / 2}
            y={CHART_PLOT_BOTTOM + 32}
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="700"
            fill="#475569"
          >
            時間 t (s)
          </text>

          <g clipPath={`url(#${clipId})`}>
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

            {activeSample && activeY !== null ? (
              (() => {
                const cx = tToPx(activeSample.t);
                const cy = yToPx(activeY);
                const labelText = `t=${formatPlotFixed(activeSample.t)}s`;
                const pillWidth = Math.max(46, labelText.length * 6.2 + 10);
                const pillCenter = Math.min(
                  CHART_PLOT_RIGHT - pillWidth / 2 - 2,
                  Math.max(CHART_PLOT_LEFT + pillWidth / 2 + 2, cx),
                );
                return (
                  <g data-testid={`kinematics-crosshair-${metric}t`}>
                    <line
                      x1={cx}
                      y1={CHART_PLOT_TOP}
                      x2={cx}
                      y2={CHART_PLOT_BOTTOM}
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
                      y={CHART_PLOT_TOP + 2}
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
                      y={CHART_PLOT_TOP + 12}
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

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function cleanZero(v: number): number {
  return Math.abs(v) < 1e-9 ? 0 : v;
}

function formatSigned(v: number, digits = 2): string {
  const c = cleanZero(v);
  return `${c > 0 ? '+' : ''}${c.toFixed(digits)}`;
}

export function SubExpKinematicsPlots({
  playIntent,
  resetCounter,
  localPlayOverride,
  onToggleLocalPlay,
  onStopLocalPlay,
  onRecordDataPoint,
  onObservationChange,
}: SubExpKinematicsPlotsProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    M11_PLOT_PRESETS[3].id,
  );
  const [v0Mps, setV0Mps] = useState<number>(M11_PLOT_PRESETS[3].v0Mps);
  const [aMps2, setAMps2] = useState<number>(M11_PLOT_PRESETS[3].aMps2);
  const [simTimeS, setSimTimeS] = useState<number>(0);
  const [hoverTimeS, setHoverTimeS] = useState<number | null>(null);
  const [showTangentSlopes, setShowTangentSlopes] = useState<boolean>(false);
  const [showIntegralAreas, setShowIntegralAreas] = useState<boolean>(false);
  const [expandedMetric, setExpandedMetric] = useState<KinematicsMetric | null>(null);

  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const lastStepCounterRef = useRef<number>(playIntent.stepCounter);
  const lastResetCounterRef = useRef<number>(resetCounter);

  const isPlaying = localPlayOverride ?? playIntent.isPlaying;

  // 依物理引擎計算 0 ~ 8 s 等時距樣本給三圖連動組件
  const samples = useMemo<KinematicsSample[]>(() => {
    const count = Math.round(TOTAL_DURATION_S / SAMPLE_DT_S);
    const out: KinematicsSample[] = [];
    for (let i = 0; i <= count; i += 1) {
      const t = Number((i * SAMPLE_DT_S).toFixed(2));
      const kin = computeKinematics1D({
        initialPositionM: 0,
        initialVelocityMps: v0Mps,
        accelerationMps2: aMps2,
        timeS: t,
      });
      if (!kin) continue;
      out.push({
        t,
        x: cleanZero(kin.positionM),
        v: cleanZero(kin.velocityMps),
        a: cleanZero(aMps2),
        id: `m11-sub3-${i}`,
      });
    }
    return out;
  }, [v0Mps, aMps2]);

  // 折返時刻（v0 與 a 異號時發生 v = 0 折返）
  const turnBackInfo = useMemo(() => {
    if (Math.abs(aMps2) < 1e-6 || v0Mps * aMps2 >= 0) {
      return null;
    }
    const tTurn = -v0Mps / aMps2;
    if (tTurn <= 0 || tTurn > TOTAL_DURATION_S + 1e-6) {
      return null;
    }
    const kin = computeKinematics1D({
      initialPositionM: 0,
      initialVelocityMps: v0Mps,
      accelerationMps2: aMps2,
      timeS: tTurn,
    });
    return {
      timeS: cleanZero(tTurn),
      positionM: kin ? cleanZero(kin.positionM) : 0,
    };
  }, [v0Mps, aMps2]);

  const effectiveTimeS = hoverTimeS ?? simTimeS;

  const currentKin = useMemo(() => {
    const kin = computeKinematics1D({
      initialPositionM: 0,
      initialVelocityMps: v0Mps,
      accelerationMps2: aMps2,
      timeS: effectiveTimeS,
    });
    return {
      t: cleanZero(effectiveTimeS),
      x: kin ? cleanZero(kin.positionM) : 0,
      v: kin ? cleanZero(kin.velocityMps) : 0,
      a: cleanZero(aMps2),
    };
  }, [v0Mps, aMps2, effectiveTimeS]);

  // 數線視野範圍（依全程極值動態調整，確保小車始終在軌道內）
  const { trackMin, trackMax } = useMemo(() => {
    let minX = -10;
    let maxX = 10;
    for (const s of samples) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
    }
    const pad = Math.max(4, (maxX - minX) * 0.08);
    return {
      trackMin: Math.floor((minX - pad) / 5) * 5,
      trackMax: Math.ceil((maxX + pad) / 5) * 5,
    };
  }, [samples]);

  const xToPx = (xM: number): number => {
    const span = trackMax - trackMin || 1;
    return TRACK_PAD_X + ((xM - trackMin) / span) * TRACK_SPAN_PX;
  };

  // 全域重設同步
  useEffect(() => {
    if (lastResetCounterRef.current !== resetCounter) {
      lastResetCounterRef.current = resetCounter;
      setSimTimeS(0);
      setHoverTimeS(null);
    }
  }, [resetCounter]);

  // 全域單步同步
  useEffect(() => {
    if (lastStepCounterRef.current !== playIntent.stepCounter) {
      lastStepCounterRef.current = playIntent.stepCounter;
      setSimTimeS((prev) =>
        Math.min(
          TOTAL_DURATION_S,
          Number((prev + 0.25 * playIntent.speed).toFixed(4)),
        ),
      );
    }
  }, [playIntent.stepCounter, playIntent.speed]);

  // 若已播放至終點並再次啟動播放，從 t = 0 重新出發
  useEffect(() => {
    if (isPlaying) {
      setSimTimeS((prev) => (prev >= TOTAL_DURATION_S - 1e-6 ? 0 : prev));
    }
  }, [isPlaying]);

  // 動畫迴圈
  useEffect(() => {
    if (!isPlaying) {
      lastFrameRef.current = null;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = (now: number) => {
      if (lastFrameRef.current !== null) {
        const dt = ((now - lastFrameRef.current) / 1000) * playIntent.speed;
        setSimTimeS((prev) => {
          const next = prev + dt;
          if (next >= TOTAL_DURATION_S) {
            onStopLocalPlay();
            return TOTAL_DURATION_S;
          }
          return next;
        });
      }
      lastFrameRef.current = now;
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameRef.current = null;
    };
  }, [isPlaying, playIntent.speed, onStopLocalPlay]);

  // 回報觀測狀態供任務 3 判分
  useEffect(() => {
    const exactTurnBack =
      v0Mps > 0 && aMps2 < 0 ? cleanZero(-v0Mps / aMps2) : null;
    onObservationChange?.({
      presetId: selectedPresetId,
      initialVelocityMps: v0Mps,
      accelerationMps2: aMps2,
      currentTimeS: currentKin.t,
      currentPositionM: currentKin.x,
      currentVelocityMps: currentKin.v,
      turnBackTimeS: exactTurnBack,
      showTangentSlopes,
      showIntegralAreas,
    });
  }, [
    onObservationChange,
    selectedPresetId,
    v0Mps,
    aMps2,
    currentKin.t,
    currentKin.x,
    currentKin.v,
    showTangentSlopes,
    showIntegralAreas,
  ]);

  const applyPreset = (preset: SubExpKinematicsPlotsPreset) => {
    onStopLocalPlay();
    setSelectedPresetId(preset.id);
    setV0Mps(preset.v0Mps);
    setAMps2(preset.aMps2);
    setSimTimeS(0);
    setHoverTimeS(null);
  };

  const handleRecordSnapshot = () => {
    onRecordDataPoint?.({
      id: `m11-plots-${Date.now()}`,
      t: Number(currentKin.t.toFixed(2)),
      series: {
        x: physicalValue(currentKin.x, { unit: 'm', precision: 2 }),
        v: physicalValue(currentKin.v, { unit: 'm/s', precision: 2 }),
        a: physicalValue(currentKin.a, { unit: 'm/s²', precision: 2 }),
      },
      note: `v₀=${v0Mps} m/s, a=${aMps2} m/s²`,
    });
  };

  const cartPx = xToPx(currentKin.x);
  const velArrowLen =
    Math.abs(currentKin.v) < 0.05
      ? 0
      : clamp(currentKin.v * 7.5, -110, 110);
  const accArrowLen =
    Math.abs(currentKin.a) < 0.05
      ? 0
      : clamp(currentKin.a * 14, -90, 90);

  // 軌道刻度（約 6~8 格）
  const trackTicks = useMemo(() => {
    const span = trackMax - trackMin;
    const rawStep = span / 6;
    const step = rawStep <= 5 ? 5 : rawStep <= 10 ? 10 : rawStep <= 20 ? 20 : 40;
    const start = Math.ceil(trackMin / step) * step;
    const out: number[] = [];
    for (let v = start; v <= trackMax + 1e-6; v += step) {
      out.push(cleanZero(v));
    }
    return out;
  }, [trackMin, trackMax]);

  const normalizedSamples = useMemo(
    () => normalizeKinematicsSamples(samples),
    [samples],
  );
  const plotScales = useMemo(
    () => computeKinematicsAxisScales(normalizedSamples, { includeZeroForVA: true }),
    [normalizedSamples],
  );
  const positionCurve = useMemo(
    () => buildPositionCurveSegments(normalizedSamples),
    [normalizedSamples],
  );
  const plotTMin = normalizedSamples[0]?.t ?? 0;
  const plotTMax = normalizedSamples[normalizedSamples.length - 1]?.t ?? 0;
  const hasMultiplePlotPoints =
    normalizedSamples.length >= 2 && plotTMax - plotTMin > 1e-12;
  const activePlotSample = useMemo(() => {
    if (!Number.isFinite(effectiveTimeS) || !plotScales.hasData) return null;
    return sampleKinematicsAtTime(normalizedSamples, effectiveTimeS);
  }, [effectiveTimeS, normalizedSamples, plotScales.hasData]);
  const latestPlotSample =
    normalizedSamples.length > 0
      ? normalizedSamples[normalizedSamples.length - 1]
      : null;
  const readoutPlotSample = activePlotSample ?? latestPlotSample;
  const plotTangents = useMemo(() => {
    if (!showTangentSlopes || !hasMultiplePlotPoints) return null;
    const tStar = activePlotSample ? activePlotSample.t : 0.5 * (plotTMin + plotTMax);
    return computeKinematicsTangentsAtTime(normalizedSamples, tStar, {
      xYBounds: { min: plotScales.xScale.min, max: plotScales.xScale.max },
      vYBounds: { min: plotScales.vScale.min, max: plotScales.vScale.max },
    });
  }, [
    showTangentSlopes,
    hasMultiplePlotPoints,
    activePlotSample,
    plotTMin,
    plotTMax,
    normalizedSamples,
    plotScales.xScale,
    plotScales.vScale,
  ]);
  const areaEndTimeS = activePlotSample ? activePlotSample.t : plotTMax;
  const vtPlotArea = useMemo(() => {
    if (!showIntegralAreas || !hasMultiplePlotPoints) return null;
    return computeSignedAreaUnderCurve(normalizedSamples, 'v', plotTMin, areaEndTimeS);
  }, [showIntegralAreas, hasMultiplePlotPoints, normalizedSamples, plotTMin, areaEndTimeS]);
  const atPlotArea = useMemo(() => {
    if (!showIntegralAreas || !hasMultiplePlotPoints) return null;
    return computeSignedAreaUnderCurve(normalizedSamples, 'a', plotTMin, areaEndTimeS);
  }, [showIntegralAreas, hasMultiplePlotPoints, normalizedSamples, plotTMin, areaEndTimeS]);

  return (
    <div
      data-testid="m11-sub3-plots"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2 text-slate-900"
    >
      {/* 精簡單行頂部工具列：預設情境 + 播放動作 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          {M11_PLOT_PRESETS.map((preset) => {
            const active = selectedPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`m11-sub3-preset-${preset.id}`}
                aria-pressed={active}
                onClick={() => applyPreset(preset)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  active
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                {preset.title}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="m11-sub3-play-btn"
            aria-pressed={isPlaying}
            onClick={onToggleLocalPlay}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl px-3 text-xs font-bold text-white shadow-sm ${
              isPlaying ? 'bg-amber-600 hover:bg-amber-700' : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {isPlaying ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
            <span>{isPlaying ? '暫停' : '播放'}</span>
          </button>
          <button
            type="button"
            data-testid="m11-sub3-jump-end"
            onClick={() => {
              onStopLocalPlay();
              setSimTimeS(TOTAL_DURATION_S);
              setHoverTimeS(null);
            }}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
            <span>8 s</span>
          </button>
          <button
            type="button"
            data-testid="m11-sub3-reset-btn"
            onClick={() => {
              onStopLocalPlay();
              setSimTimeS(0);
              setHoverTimeS(null);
            }}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>歸零</span>
          </button>
          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="m11-sub3-record-btn"
              onClick={handleRecordSnapshot}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
            >
              <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
              <span>記錄</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 上方直線軌道同步區 */}
      <div
        data-testid="m11-sub3-track-stage"
        className="shrink-0 rounded-2xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm"
      >
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
            <Compass className="h-4 w-4 text-sky-700" aria-hidden="true" />
            <span className="font-mono text-base font-extrabold text-teal-800 tabular-nums">
              v = {formatSigned(currentKin.v)} m/s
            </span>
            <span className="font-mono text-base font-extrabold text-amber-800 tabular-nums">
              a = {formatSigned(currentKin.a)} m/s²
            </span>
            {turnBackInfo ? (
              <span
                data-testid="m11-sub3-turnback-badge"
                className="rounded-full border border-rose-300 bg-rose-50 px-2.5 py-0.5 font-mono text-xs font-bold text-rose-900"
              >
                折返 t = {turnBackInfo.timeS.toFixed(2)} s (x = {turnBackInfo.positionM.toFixed(1)} m)
              </span>
            ) : null}
          </div>

          {readoutPlotSample ? (
            <div
              data-testid="kinematics-readout-bar"
              className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-sm font-extrabold tabular-nums"
            >
              <span data-testid="kinematics-readout-t" className={activePlotSample ? 'text-red-700' : 'text-slate-900'}>
                t = {formatPlotFixed(readoutPlotSample.t)} s
              </span>
              <span data-testid="kinematics-readout-x" className="text-sky-800">
                x = {formatPlotFixed(readoutPlotSample.x)} m
              </span>
              <span data-testid="kinematics-readout-v" className="text-teal-800">
                v = {formatPlotFixed(readoutPlotSample.v)} m/s
              </span>
              <span data-testid="kinematics-readout-a" className="text-amber-800">
                a = {formatPlotFixed(readoutPlotSample.a)} m/s²
              </span>
            </div>
          ) : (
            <div data-testid="kinematics-readout-bar" className="text-xs text-slate-500">
              尚無取樣
            </div>
          )}
        </div>

        <svg
          data-testid="m11-sub3-track-svg"
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="直線軌道小車與速度加速度向量動畫"
          className="block h-[76px] w-full rounded-lg border border-slate-200 bg-slate-50/70 sm:h-[86px]"
        >
          <defs>
            <marker id="m11-vel-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0d9488" />
            </marker>
            <marker id="m11-acc-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
            </marker>
          </defs>
          <line x1={xToPx(0)} y1={14} x2={xToPx(0)} y2={129} stroke="#94a3b8" strokeWidth={1.2} strokeDasharray="4 3" />
          <text x={xToPx(0)} y={11} textAnchor="middle" fontSize="10" fontWeight="700" fill="#475569">x₀ = 0 m</text>
          {turnBackInfo ? (
            <g>
              <line x1={xToPx(turnBackInfo.positionM)} y1={25} x2={xToPx(turnBackInfo.positionM)} y2={124} stroke="#e11d48" strokeWidth={1.4} strokeDasharray="3 3" />
              <text x={xToPx(turnBackInfo.positionM)} y={22} textAnchor="middle" fontSize="10" fontWeight="700" fill="#be123c">
                折返點 ({turnBackInfo.timeS.toFixed(1)}s)
              </text>
            </g>
          ) : null}
          <line x1={TRACK_PAD_X} y1={107} x2={TRACK_RIGHT_X} y2={107} stroke="#334155" strokeWidth={2.4} />
          {trackTicks.map((tick) => {
            const px = xToPx(tick);
            return (
              <g key={`tick-${tick}`}>
                <line x1={px} y1={101} x2={px} y2={113} stroke="#475569" strokeWidth={1.3} />
                <text x={px} y={126} textAnchor="middle" fontSize="10" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#334155">
                  {tick} m
                </text>
              </g>
            );
          })}
          {velArrowLen !== 0 ? (
            <g data-testid="m11-sub3-vel-vector">
              <line x1={cartPx} y1={66} x2={cartPx + velArrowLen} y2={66} stroke="#0d9488" strokeWidth={3.2} markerEnd="url(#m11-vel-arrow)" />
              <text x={cartPx + velArrowLen / 2} y={59} textAnchor="middle" fontSize="10" fontWeight="700" fill="#0f766e">v={formatSigned(currentKin.v, 1)}</text>
            </g>
          ) : (
            <text x={cartPx} y={66} textAnchor="middle" fontSize="10" fontWeight="700" fill="#0f766e">v = 0 m/s</text>
          )}
          {accArrowLen !== 0 ? (
            <g data-testid="m11-sub3-acc-vector">
              <line x1={cartPx} y1={45} x2={cartPx + accArrowLen} y2={45} stroke="#d97706" strokeWidth={3} markerEnd="url(#m11-acc-arrow)" />
              <text x={cartPx + accArrowLen / 2} y={37} textAnchor="middle" fontSize="10" fontWeight="700" fill="#b45309">a={formatSigned(currentKin.a, 1)}</text>
            </g>
          ) : null}
          <g data-testid="m11-sub3-cart" transform={`translate(${cartPx}, 90)`}>
            <rect x={-20} y={-14} width={40} height={22} rx={5} fill="#0369a1" stroke="#0c4a6e" strokeWidth={1.6} />
            <circle cx={-11} cy={11} r={5} fill="#1e293b" stroke="#e2e8f0" strokeWidth={1.5} />
            <circle cx={11} cy={11} r={5} fill="#1e293b" stroke="#e2e8f0" strokeWidth={1.5} />
            <text x={0} y={1} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#ffffff" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">
              {currentKin.x.toFixed(1)}m
            </text>
          </g>
        </svg>
      </div>

      {/* 中央超大 x-t / v-t / a-t 橫向並排三圖連動區 */}
      <div
        data-testid="kinematics-multi-plotter"
        className="flex flex-1 min-h-0 flex-col gap-1.5 rounded-2xl border border-slate-300 bg-white p-2 text-slate-900 shadow-sm"
      >
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="kinematics-tangent-toggle"
              aria-pressed={showTangentSlopes}
              onClick={() => setShowTangentSlopes((prev) => !prev)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                showTangentSlopes ? 'border-violet-700 bg-violet-50 text-violet-950 shadow-sm' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>切線斜率</span>
            </button>
            <button
              type="button"
              data-testid="kinematics-area-toggle"
              aria-pressed={showIntegralAreas}
              onClick={() => setShowIntegralAreas((prev) => !prev)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                showIntegralAreas ? 'border-teal-700 bg-teal-50 text-teal-950 shadow-sm' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>圖下面積</span>
            </button>
            {expandedMetric !== null ? (
              <button
                type="button"
                data-testid="kinematics-restore-grid"
                onClick={() => setExpandedMetric(null)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-teal-700 bg-teal-700 px-2.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
              >
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>還原三圖</span>
              </button>
            ) : null}
          </div>

          {showIntegralAreas && vtPlotArea ? (
            <div
              data-testid="kinematics-area-summary"
              className="flex flex-wrap items-center gap-2.5 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 font-mono text-xs font-bold text-slate-900 tabular-nums"
            >
              <span className="text-teal-800">+{formatPlotFixed(vtPlotArea.positiveArea)}m</span>
              <span className="text-rose-800">{formatPlotFixed(vtPlotArea.negativeArea)}m</span>
              <span>Δx = {formatPlotFixed(vtPlotArea.netSignedArea)} m</span>
              <span className="text-slate-600">s = {formatPlotFixed(vtPlotArea.totalAbsoluteArea)} m</span>
              {atPlotArea ? <span className="text-amber-900">Δv = {formatPlotFixed(atPlotArea.netSignedArea)}</span> : null}
            </div>
          ) : null}
        </div>

        <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-hidden lg:grid-cols-3">
          {expandedMetric === null || expandedMetric === 'x' ? (
            <HorizontalKinematicsChart
              metric="x"
              samples={normalizedSamples}
              positionSegments={positionCurve.segments}
              tScale={plotScales.tScale}
              yScale={plotScales.xScale}
              hasData={plotScales.hasData}
              activeSample={activePlotSample}
              referenceSample={latestPlotSample}
              tangent={plotTangents?.xTangent ?? null}
              areaResult={null}
              isExpanded={expandedMetric === 'x'}
              onToggleExpand={() => setExpandedMetric((prev) => (prev === 'x' ? null : 'x'))}
              onTimeSelect={setHoverTimeS}
            />
          ) : null}
          {expandedMetric === null || expandedMetric === 'v' ? (
            <HorizontalKinematicsChart
              metric="v"
              samples={normalizedSamples}
              tScale={plotScales.tScale}
              yScale={plotScales.vScale}
              hasData={plotScales.hasData}
              activeSample={activePlotSample}
              referenceSample={latestPlotSample}
              tangent={plotTangents?.vTangent ?? null}
              areaResult={vtPlotArea}
              isExpanded={expandedMetric === 'v'}
              onToggleExpand={() => setExpandedMetric((prev) => (prev === 'v' ? null : 'v'))}
              onTimeSelect={setHoverTimeS}
            />
          ) : null}
          {expandedMetric === null || expandedMetric === 'a' ? (
            <HorizontalKinematicsChart
              metric="a"
              samples={normalizedSamples}
              tScale={plotScales.tScale}
              yScale={plotScales.aScale}
              hasData={plotScales.hasData}
              activeSample={activePlotSample}
              referenceSample={latestPlotSample}
              tangent={null}
              areaResult={atPlotArea}
              isExpanded={expandedMetric === 'a'}
              onToggleExpand={() => setExpandedMetric((prev) => (prev === 'a' ? null : 'a'))}
              onTimeSelect={setHoverTimeS}
            />
          ) : null}
        </div>
      </div>

      {/* 精簡底部單行滑桿列：v₀ / a / t */}
      <div className="shrink-0 grid grid-cols-1 gap-2 rounded-xl border border-slate-300 bg-white px-3 py-1 shadow-sm sm:grid-cols-3">
        <label className="flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-slate-800">
          <span className="shrink-0">v₀</span>
          <input
            type="range"
            data-testid="m11-sub3-v0-slider"
            min={-10}
            max={12}
            step={0.5}
            value={v0Mps}
            onChange={(e) => {
              onStopLocalPlay();
              setSelectedPresetId('custom');
              setV0Mps(Number(e.target.value));
            }}
            className="min-h-[44px] min-w-0 flex-1 accent-teal-700"
          />
          <span data-testid="m11-sub3-v0-value" className="w-20 shrink-0 text-right font-mono text-xs font-extrabold text-teal-900 tabular-nums">
            {formatSigned(v0Mps, 1)} m/s
          </span>
        </label>

        <label className="flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-slate-800">
          <span className="shrink-0">a</span>
          <input
            type="range"
            data-testid="m11-sub3-a-slider"
            min={-6}
            max={6}
            step={0.5}
            value={aMps2}
            onChange={(e) => {
              onStopLocalPlay();
              setSelectedPresetId('custom');
              setAMps2(Number(e.target.value));
            }}
            className="min-h-[44px] min-w-0 flex-1 accent-amber-600"
          />
          <span data-testid="m11-sub3-a-value" className="w-20 shrink-0 text-right font-mono text-xs font-extrabold text-amber-900 tabular-nums">
            {formatSigned(aMps2, 1)} m/s²
          </span>
        </label>

        <label className="flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-slate-800">
          <span className="shrink-0">t</span>
          <input
            type="range"
            data-testid="m11-sub3-time-slider"
            min={0}
            max={TOTAL_DURATION_S}
            step={0.1}
            value={effectiveTimeS}
            onChange={(e) => {
              onStopLocalPlay();
              setHoverTimeS(null);
              setSimTimeS(Number(e.target.value));
            }}
            className="min-h-[44px] min-w-0 flex-1 accent-sky-700"
          />
          <span data-testid="m11-sub3-time-value" className="w-16 shrink-0 text-right font-mono text-xs font-extrabold text-sky-900 tabular-nums">
            {currentKin.t.toFixed(2)} s
          </span>
        </label>
      </div>
    </div>
  );
}
