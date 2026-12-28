import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  formatPhysicalState,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M10_BLOCK_GEOMETRY,
  M10_SURFACE_MATERIALS,
  convertForce,
  evaluateFrictionExperiment,
  sampleFrictionCurve,
  type ContactAreaMode,
  type ForceUnit,
  type SurfaceMaterialId,
} from './m10Engine';

export interface FrictionTrialSnapshot {
  id: string;
  surfaceId: SurfaceMaterialId;
  contactAreaMode: ContactAreaMode;
  contactAreaCm2: number;
  weightCount: number;
  normalForceGf: number;
  appliedForceGf: number;
  frictionMagnitudeGf: number;
  maxStaticFrictionGf: number;
  kineticFrictionGf: number;
  regime: 'static' | 'max_static' | 'kinetic';
}

export interface SubExpFrictionObservation {
  forceUnit: ForceUnit;
  surfaceId: SurfaceMaterialId;
  contactAreaMode: ContactAreaMode;
  contactAreaCm2: number;
  weightCount: number;
  normalForceGf: number;
  appliedForceGf: number;
  regime: 'static' | 'max_static' | 'kinetic' | null;
  frictionMagnitudeGf: number | null;
  maxStaticFrictionGf: number | null;
  kineticFrictionGf: number | null;
  accelerationMps2: number | null;
  willMove: boolean;
  recordedTrials: FrictionTrialSnapshot[];
  hasVerifiedWoodAreaInvariance: boolean;
}

export interface SubExpFrictionProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpFrictionObservation) => void;
}

const TRACK_SVG_W = 620;
const TRACK_SVG_H = 260;
const TABLE_Y = 186;
const BLOCK_BASE_X = 76;
const MAX_SLIDE_DISP_M = 1.6;
const PX_PER_M = 130;

const CHART_W = 500;
const CHART_H = 232;
const CHART_PAD_L = 54;
const CHART_PAD_R = 20;
const CHART_PAD_T = 28;
const CHART_PAD_B = 34;
const PLOT_W = CHART_W - CHART_PAD_L - CHART_PAD_R;
const PLOT_H = CHART_H - CHART_PAD_T - CHART_PAD_B;
const MAX_FORCE_GF = 480;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function SubExpFriction({
  playIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpFrictionProps) {
  const [forceUnit, setForceUnit] = useState<ForceUnit>('gf');
  const [surfaceId, setSurfaceId] = useState<SurfaceMaterialId>('wood');
  const [weightCount, setWeightCount] = useState<number>(0);
  const [contactAreaMode, setContactAreaMode] =
    useState<ContactAreaMode>('wide');
  const [appliedForceGf, setAppliedForceGf] = useState<number>(40);
  const [showFbd, setShowFbd] = useState<boolean>(true);

  const [blockPosM, setBlockPosM] = useState<number>(0);
  const [blockVelMps, setBlockVelMps] = useState<number>(0);
  const [recordedTrials, setRecordedTrials] = useState<FrictionTrialSnapshot[]>(
    [],
  );

  const prevResetRef = useRef<number>(resetCounter);
  const prevStepRef = useRef<number>(playIntent?.stepCounter ?? 0);
  const isPlaying = playIntent?.isPlaying ?? false;
  const speed = playIntent?.speed ?? 1;
  const stepCounter = playIntent?.stepCounter ?? 0;

  // 重設實驗
  useEffect(() => {
    if (resetCounter === prevResetRef.current) return;
    prevResetRef.current = resetCounter;
    setSurfaceId('wood');
    setWeightCount(0);
    setContactAreaMode('wide');
    setAppliedForceGf(40);
    setShowFbd(true);
    setBlockPosM(0);
    setBlockVelMps(0);
    setRecordedTrials([]);
  }, [resetCounter]);

  const frictionResult = useMemo(
    () =>
      evaluateFrictionExperiment({
        appliedForce: appliedForceGf,
        surfaceId,
        weightCount,
        contactAreaMode,
        isMoving: blockVelMps > 1e-4,
        velocityMps: blockVelMps,
        unit: 'gf',
      }),
    [appliedForceGf, surfaceId, weightCount, contactAreaMode, blockVelMps],
  );

  // 若外力已不足維持或剛切換參數時可手動／自動回原位；靜止狀態速度維持 0
  useEffect(() => {
    if (!frictionResult.willMove) {
      setBlockVelMps(0);
    }
  }, [frictionResult.willMove]);

  // 單步推進木塊滑動
  useEffect(() => {
    if (stepCounter === prevStepRef.current) return;
    prevStepRef.current = stepCounter;
    const dt = 0.06 * speed;
    const acc = frictionResult.accelerationMps2 ?? 0;
    if (frictionResult.willMove || blockVelMps > 0) {
      setBlockVelMps((v) => {
        const nextV = Math.max(0, v + acc * dt);
        setBlockPosM((x) => Math.min(MAX_SLIDE_DISP_M, x + nextV * dt));
        return nextV;
      });
    }
  }, [stepCounter, speed, frictionResult.willMove, frictionResult.accelerationMps2, blockVelMps]);

  // 播放狀態推進（嚴格受 playIntent.isPlaying 控制）
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000)) * speed;
      lastTs = now;
      if (frictionResult.willMove || blockVelMps > 1e-4) {
        const acc = frictionResult.accelerationMps2 ?? 0;
        setBlockVelMps((prevV) => {
          const nextV = Math.max(0, prevV + acc * dt);
          setBlockPosM((prevX) => {
            const nextX = prevX + nextV * dt;
            if (nextX >= MAX_SLIDE_DISP_M) {
              return 0; // 循環演示滑出軌道後回到起點
            }
            return nextX;
          });
          return nextV;
        });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, frictionResult.willMove, frictionResult.accelerationMps2, blockVelMps]);

  const normalForceGf =
    M10_BLOCK_GEOMETRY.baseMassG +
    weightCount * M10_BLOCK_GEOMETRY.unitWeightMassG;

  const curveData = useMemo(
    () =>
      sampleFrictionCurve({
        surfaceId,
        normalForceGf,
        maxForceGf: MAX_FORCE_GF,
        unit: 'gf',
        staticSteps: 8,
        kineticSteps: 8,
      }),
    [surfaceId, normalForceGf],
  );

  // 檢核是否已在木板上以相同正向力記錄過寬面與窄面（證明面積無關）
  const hasVerifiedWoodAreaInvariance = useMemo(() => {
    const woodTrials = recordedTrials.filter((t) => t.surfaceId === 'wood');
    for (const wideT of woodTrials) {
      if (wideT.contactAreaMode !== 'wide') continue;
      const matchingNarrow = woodTrials.find(
        (n) =>
          n.contactAreaMode === 'narrow' &&
          Math.abs(n.normalForceGf - wideT.normalForceGf) <= 1e-6,
      );
      if (matchingNarrow) return true;
    }
    return false;
  }, [recordedTrials]);

  // 回報觀察狀態（供未來 T25 任務二檢核）
  useEffect(() => {
    onObservationChange?.({
      forceUnit,
      surfaceId,
      contactAreaMode,
      contactAreaCm2: frictionResult.contactAreaCm2,
      weightCount,
      normalForceGf: frictionResult.normalForceGf,
      appliedForceGf,
      regime: frictionResult.regime,
      frictionMagnitudeGf: frictionResult.frictionMagnitudeGf,
      maxStaticFrictionGf: frictionResult.maxStaticFrictionGf,
      kineticFrictionGf: frictionResult.kineticFrictionGf,
      accelerationMps2: frictionResult.accelerationMps2,
      willMove: frictionResult.willMove,
      recordedTrials,
      hasVerifiedWoodAreaInvariance,
    });
  }, [
    forceUnit,
    surfaceId,
    contactAreaMode,
    frictionResult,
    weightCount,
    appliedForceGf,
    recordedTrials,
    hasVerifiedWoodAreaInvariance,
    onObservationChange,
  ]);

  const handleRecordTrial = () => {
    if (
      !frictionResult.isValid ||
      frictionResult.regime === null ||
      frictionResult.frictionMagnitudeGf === null ||
      frictionResult.maxStaticFrictionGf === null ||
      frictionResult.kineticFrictionGf === null
    ) {
      return;
    }
    const id = `m10-fric-${Date.now()}-${recordedTrials.length + 1}`;
    const snap: FrictionTrialSnapshot = {
      id,
      surfaceId,
      contactAreaMode,
      contactAreaCm2: frictionResult.contactAreaCm2,
      weightCount,
      normalForceGf: frictionResult.normalForceGf,
      appliedForceGf,
      frictionMagnitudeGf: frictionResult.frictionMagnitudeGf,
      maxStaticFrictionGf: frictionResult.maxStaticFrictionGf,
      kineticFrictionGf: frictionResult.kineticFrictionGf,
      regime: frictionResult.regime,
    };
    setRecordedTrials((prev) => [...prev.slice(-11), snap]);

    const tVal =
      forceUnit === 'gf'
        ? appliedForceGf
        : Number(convertForce(appliedForceGf, 'gf', 'N').toFixed(3));
    const fVal =
      forceUnit === 'gf'
        ? frictionResult.frictionMagnitudeGf
        : Number(
            convertForce(frictionResult.frictionMagnitudeGf, 'gf', 'N').toFixed(3),
          );

    onRecordDataPoint?.({
      id,
      t: tVal,
      series: {
        friction: fVal,
        maxStaticFriction:
          forceUnit === 'gf'
            ? frictionResult.maxStaticFrictionGf
            : Number(
                convertForce(
                  frictionResult.maxStaticFrictionGf,
                  'gf',
                  'N',
                ).toFixed(3),
              ),
      },
      note: `${frictionResult.surfaceLabel}・${
        contactAreaMode === 'wide' ? '寬面60cm²' : '窄面30cm²'
      }・N=${frictionResult.normalForceGf}gf・${frictionResult.regimeLabel}`,
    });
  };

  const displayForceUnit = forceUnit === 'gf' ? 'gw' : 'N';

  const formatForce = (gf: number | null) => {
    if (gf === null || !Number.isFinite(gf)) return '—';
    return forceUnit === 'gf'
      ? `${gf.toFixed(1)} gw`
      : `${convertForce(gf, 'gf', 'N').toFixed(2)} N`;
  };

  // === 木塊幾何（寬面平放 vs 窄面側放） ===
  const blockW = contactAreaMode === 'wide' ? 96 : 48;
  const blockH = contactAreaMode === 'wide' ? 38 : 66;
  const blockX = BLOCK_BASE_X + blockPosM * PX_PER_M;
  const blockY = TABLE_Y - blockH;
  const blockCx = blockX + blockW / 2;
  const blockCy = blockY + blockH / 2;

  // === f-F 折線圖座標映射 ===
  const maxChartForceDisplay =
    forceUnit === 'gf' ? MAX_FORCE_GF : convertForce(MAX_FORCE_GF, 'gf', 'N');
  const maxChartYDisplay =
    forceUnit === 'gf' ? 400 : convertForce(400, 'gf', 'N');

  const xToPx = (fGf: number) =>
    CHART_PAD_L + (clamp(fGf, 0, MAX_FORCE_GF) / MAX_FORCE_GF) * PLOT_W;
  const yToPx = (fGf: number) =>
    CHART_PAD_T + PLOT_H - (clamp(fGf, 0, 400) / 400) * PLOT_H;

  const curvePath = useMemo(() => {
    if (!curveData.isValid || curveData.points.length === 0) return '';
    return curveData.points
      .map(
        (pt, idx) =>
          `${idx === 0 ? 'M' : 'L'} ${xToPx(pt.appliedForce).toFixed(1)} ${yToPx(
            pt.frictionForce,
          ).toFixed(1)}`,
      )
      .join(' ');
  }, [curveData]);

  const currentFrictionGf = frictionResult.frictionMagnitudeGf ?? 0;
  const maxStaticGf = frictionResult.maxStaticFrictionGf ?? 0;
  const kineticGf = frictionResult.kineticFrictionGf ?? 0;

  // FBD 箭頭長度（比例縮放，確保清晰可辨）
  const scaleArrowLen = (gf: number) => clamp(16 + gf * 0.16, 16, 86);
  const wArrowLen = scaleArrowLen(frictionResult.normalForceGf);
  const fPullLen =
    appliedForceGf > 0 ? scaleArrowLen(appliedForceGf) : 0;
  const fFricLen =
    currentFrictionGf > 0 ? scaleArrowLen(currentFrictionGf) : 0;

  const [showTrialsDrawer, setShowTrialsDrawer] = useState(false);

  return (
    <div
      data-testid="m10-sub2-friction"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2 text-slate-900"
    >
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="m10-friction-regime-badge"
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold ${
              frictionResult.regime === 'kinetic'
                ? 'border-rose-300 bg-rose-50 text-rose-800'
                : frictionResult.regime === 'max_static'
                  ? 'border-amber-400 bg-amber-50 text-amber-950'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-800'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{frictionResult.regimeLabel}</span>
          </span>

          <button
            type="button"
            data-testid="m10-friction-area-wide"
            aria-pressed={contactAreaMode === 'wide'}
            onClick={() => setContactAreaMode('wide')}
            className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
              contactAreaMode === 'wide' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
            }`}
          >
            寬面 60cm²
          </button>
          <button
            type="button"
            data-testid="m10-friction-area-narrow"
            aria-pressed={contactAreaMode === 'narrow'}
            onClick={() => setContactAreaMode('narrow')}
            className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
              contactAreaMode === 'narrow' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
            }`}
          >
            窄面 30cm²
          </button>
          <button
            type="button"
            data-testid="m10-friction-fbd-toggle"
            aria-pressed={showFbd}
            onClick={() => setShowFbd((v) => !v)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            {showFbd ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
            <span>FBD</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m10-friction-reset-pos"
            onClick={() => {
              setBlockPosM(0);
              setBlockVelMps(0);
            }}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>歸位</span>
          </button>
          <button
            type="button"
            aria-expanded={showTrialsDrawer}
            onClick={() => setShowTrialsDrawer((v) => !v)}
            className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
              showTrialsDrawer ? 'border-indigo-700 bg-indigo-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
            }`}
          >
            紀錄表 ({recordedTrials.length})
          </button>
          <button
            type="button"
            data-testid="m10-friction-record-btn"
            onClick={handleRecordTrial}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-teal-700 bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
          >
            <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
            <span>記錄</span>
          </button>
          <button
            type="button"
            data-testid="m10-friction-unit-gf"
            aria-pressed={forceUnit === 'gf'}
            onClick={() => setForceUnit('gf')}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
              forceUnit === 'gf' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-800'
            }`}
          >
            gw
          </button>
          <button
            type="button"
            data-testid="m10-friction-unit-n"
            aria-pressed={forceUnit === 'N'}
            onClick={() => setForceUnit('N')}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
              forceUnit === 'N' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-800'
            }`}
          >
            N
          </button>
        </div>
      </div>

      {/* 超大雙聯實驗舞台：左木塊拖拉台 + 右 f-F 關係圖 */}
      <div className="relative grid flex-1 min-h-0 grid-cols-1 gap-2 lg:grid-cols-12">
        <div className="flex min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm lg:col-span-7">
          <div className="shrink-0 mb-1.5 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
            <div className="flex flex-wrap items-baseline gap-3">
              <span data-testid="m10-friction-current-readout" className="font-mono text-lg font-extrabold text-rose-700 tabular-nums">
                f = {formatForce(currentFrictionGf)}
              </span>
              <span data-testid="m10-friction-maxstatic-readout" className="font-mono text-base font-extrabold text-amber-800 tabular-nums">
                f<sub>s,max</sub> = {formatForce(maxStaticGf)}
              </span>
              <span data-testid="m10-friction-normal-readout" className="font-mono text-sm font-bold text-slate-700 tabular-nums">
                N = {formatForce(frictionResult.normalForceGf)}
              </span>
            </div>
            <span data-testid="m10-friction-kinetic-readout" className="font-mono text-xs font-bold text-slate-600 tabular-nums">
              f<sub>k</sub> {formatForce(kineticGf)} · {formatPhysicalState(frictionResult.accelerationState).text}
            </span>
          </div>

          <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50/70 p-1">
            <svg
              data-testid="m10-friction-stage-svg"
              viewBox={`0 0 ${TRACK_SVG_W} ${TRACK_SVG_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full"
              role="img"
              aria-label="水平桌面木塊摩擦力實驗裝置"
            >
              {surfaceId === 'glass' ? (
                <g>
                  <rect x={24} y={TABLE_Y} width={572} height={16} rx={4} fill="#cffafe" stroke="#0891b2" strokeWidth={1.6} />
                  <line x1={40} y1={TABLE_Y + 5} x2={560} y2={TABLE_Y + 5} stroke="#ffffff" strokeWidth={2} opacity={0.75} />
                </g>
              ) : surfaceId === 'wood' ? (
                <g>
                  <rect x={24} y={TABLE_Y} width={572} height={18} rx={4} fill="#fde68a" stroke="#b45309" strokeWidth={1.6} />
                  {[0, 1, 2, 3, 4].map((i) => (
                    <line key={i} x1={40 + i * 112} y1={TABLE_Y + 6 + (i % 2) * 5} x2={125 + i * 112} y2={TABLE_Y + 6 + (i % 2) * 5} stroke="#d97706" strokeWidth={1.2} opacity={0.55} />
                  ))}
                </g>
              ) : (
                <g>
                  <rect x={24} y={TABLE_Y} width={572} height={18} rx={4} fill="#cbd5e1" stroke="#334155" strokeWidth={1.6} />
                  {Array.from({ length: 42 }, (_, idx) => (
                    <circle key={idx} cx={34 + idx * 13.2} cy={TABLE_Y + (idx % 2 === 0 ? 5 : 11)} r={1.6} fill="#475569" />
                  ))}
                </g>
              )}
              <rect x={44} y={TABLE_Y + 18} width={16} height={36} fill="#64748b" />
              <rect x={560} y={TABLE_Y + 18} width={16} height={36} fill="#64748b" />

              <rect data-testid="m10-friction-block" x={blockX} y={blockY} width={blockW} height={blockH} rx={4} fill="#d97706" stroke="#78350f" strokeWidth={2} />
              <text x={blockCx} y={blockCy + 4} textAnchor="middle" fontSize={11} fontWeight={800} fill="#ffffff">
                {M10_BLOCK_GEOMETRY.baseMassG}g
              </text>

              {Array.from({ length: weightCount }, (_, i) => {
                const wY = blockY - 12 - i * 11;
                return (
                  <g key={i}>
                    <rect x={blockCx - 20} y={wY} width={40} height={10} rx={2} fill="#334155" stroke="#0f172a" strokeWidth={1} />
                    <text x={blockCx} y={wY + 8} textAnchor="middle" fontSize={7.5} fontWeight={700} fill="#f8fafc">100g</text>
                  </g>
                );
              })}

              <line x1={blockX + blockW} y1={blockCy} x2={blockX + blockW + 34} y2={blockCy} stroke="#334155" strokeWidth={2} />
              <g transform={`translate(${blockX + blockW + 34}, ${blockCy - 14})`}>
                <rect x={0} y={0} width={92} height={28} rx={7} fill="#ffffff" stroke="#0f766e" strokeWidth={2} />
                <rect x={6} y={8} width={Math.max(4, (appliedForceGf / MAX_FORCE_GF) * 32)} height={12} rx={2} fill="#14b8a6" />
                <text x={86} y={18} textAnchor="end" fontSize={10} fontWeight={800} fontFamily="ui-monospace, monospace" fill="#0f172a">
                  {formatForce(appliedForceGf)}
                </text>
              </g>

              {showFbd ? (
                <g data-testid="m10-friction-fbd">
                  <line x1={blockCx} y1={blockCy} x2={blockCx} y2={blockCy + wArrowLen} stroke="#1d4ed8" strokeWidth={2.8} />
                  <polygon points={`${blockCx},${blockCy + wArrowLen} ${blockCx - 4.5},${blockCy + wArrowLen - 8} ${blockCx + 4.5},${blockCy + wArrowLen - 8}`} fill="#1d4ed8" />
                  <text x={blockCx + 8} y={blockCy + wArrowLen - 2} fontSize={10} fontWeight={800} fill="#1d4ed8" paintOrder="stroke" stroke="#ffffff" strokeWidth={3.5} strokeLinejoin="round">
                    W={formatForce(frictionResult.normalForceGf)}
                  </text>

                  <line x1={blockCx - 6} y1={blockCy} x2={blockCx - 6} y2={blockCy - wArrowLen} stroke="#0f766e" strokeWidth={2.8} />
                  <polygon points={`${blockCx - 6},${blockCy - wArrowLen} ${blockCx - 10.5},${blockCy - wArrowLen + 8} ${blockCx - 1.5},${blockCy - wArrowLen + 8}`} fill="#0f766e" />
                  <text x={blockCx - 14} y={Math.min(blockY - 6, blockCy - wArrowLen + 10)} textAnchor="end" fontSize={10} fontWeight={800} fill="#0f766e" paintOrder="stroke" stroke="#ffffff" strokeWidth={3.5} strokeLinejoin="round">
                    N={formatForce(frictionResult.normalForceGf)}
                  </text>

                  {fPullLen > 0 ? (
                    <g>
                      <line x1={blockCx} y1={blockCy - 8} x2={blockCx + fPullLen} y2={blockCy - 8} stroke="#d97706" strokeWidth={3} />
                      <polygon points={`${blockCx + fPullLen},${blockCy - 8} ${blockCx + fPullLen - 8},${blockCy - 12.5} ${blockCx + fPullLen - 8},${blockCy - 3.5}`} fill="#d97706" />
                      <text x={Math.max(blockCx + fPullLen + 4, blockX + blockW + 6)} y={blockY - 6} fontSize={10} fontWeight={800} fill="#b45309" paintOrder="stroke" stroke="#ffffff" strokeWidth={3.5} strokeLinejoin="round">
                        F={formatForce(appliedForceGf)}
                      </text>
                    </g>
                  ) : null}

                  {fFricLen > 0 ? (
                    <g>
                      <line x1={blockCx} y1={TABLE_Y - 4} x2={blockCx - fFricLen} y2={TABLE_Y - 4} stroke="#dc2626" strokeWidth={3} />
                      <polygon points={`${blockCx - fFricLen},${TABLE_Y - 4} ${blockCx - fFricLen + 8},${TABLE_Y - 8.5} ${blockCx - fFricLen + 8},${TABLE_Y + 0.5}`} fill="#dc2626" />
                      <text x={Math.min(blockCx - fFricLen - 4, blockX - 6)} y={TABLE_Y - 8} textAnchor="end" fontSize={10} fontWeight={800} fill="#b91c1c" paintOrder="stroke" stroke="#ffffff" strokeWidth={3.5} strokeLinejoin="round">
                        f={formatForce(currentFrictionGf)}
                      </text>
                    </g>
                  ) : null}
                </g>
              ) : null}
            </svg>
          </div>
        </div>

        {/* 右側：巨幅 f-F 折線圖 */}
        <div className="flex min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm lg:col-span-5">
          <div className="shrink-0 mb-1.5 flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <span className="text-sm font-extrabold text-slate-900">摩擦力—外力曲線 (f-F)</span>
            <span className="font-mono text-xs font-bold text-slate-600">{frictionResult.surfaceLabel}</span>
          </div>

          <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-1">
            <svg
              data-testid="m10-friction-curve-svg"
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full"
              role="img"
              aria-label="摩擦力與外力 f-F 折線圖"
            >
              {[0, 100, 200, 300, 400].map((val) => {
                const py = yToPx(val);
                const label = forceUnit === 'gf' ? String(val) : convertForce(val, 'gf', 'N').toFixed(1);
                return (
                  <g key={`y-${val}`}>
                    <line x1={CHART_PAD_L} y1={py} x2={CHART_PAD_L + PLOT_W} y2={py} stroke={val === 0 ? '#94a3b8' : '#e2e8f0'} strokeWidth={val === 0 ? 1.2 : 0.8} strokeDasharray={val === 0 ? undefined : '3 3'} />
                    <text x={CHART_PAD_L - 6} y={py + 3.5} textAnchor="end" fontSize={10} fontFamily="ui-monospace, monospace" fill="#475569">{label}</text>
                  </g>
                );
              })}
              {[0, 120, 240, 360, 480].map((val) => {
                const px = xToPx(val);
                const label = forceUnit === 'gf' ? String(val) : convertForce(val, 'gf', 'N').toFixed(1);
                return (
                  <g key={`x-${val}`}>
                    <line x1={px} y1={CHART_PAD_T} x2={px} y2={CHART_PAD_T + PLOT_H} stroke="#e2e8f0" strokeWidth={0.8} strokeDasharray="3 3" />
                    <text x={px} y={CHART_PAD_T + PLOT_H + 14} textAnchor="middle" fontSize={10} fontFamily="ui-monospace, monospace" fill="#475569">{label}</text>
                  </g>
                );
              })}
              <rect x={CHART_PAD_L} y={CHART_PAD_T} width={PLOT_W} height={PLOT_H} fill="none" stroke="#94a3b8" strokeWidth={1.1} />
              <text x={CHART_PAD_L + PLOT_W} y={CHART_H - 4} textAnchor="end" fontSize={10} fontWeight={700} fill="#475569">
                外力 F ({displayForceUnit}, 上限 {maxChartForceDisplay.toFixed(forceUnit === 'gf' ? 0 : 1)})
              </text>
              <text x={8} y={13} fontSize={10} fontWeight={700} fill="#475569">
                f ({displayForceUnit}, 0~{maxChartYDisplay.toFixed(forceUnit === 'gf' ? 0 : 1)})
              </text>
              {curvePath ? <path d={curvePath} fill="none" stroke="#0f766e" strokeWidth={2.8} strokeLinejoin="round" /> : null}
              {maxStaticGf > 0 && maxStaticGf <= MAX_FORCE_GF ? (
                <g>
                  <circle cx={xToPx(maxStaticGf)} cy={yToPx(maxStaticGf)} r={4.2} fill="#d97706" stroke="#ffffff" strokeWidth={1.2} />
                  <text x={xToPx(maxStaticGf) + 6} y={Math.max(CHART_PAD_T + 12, yToPx(maxStaticGf) - 6)} fontSize={10} fontWeight={700} fill="#b45309">
                    f<tspan dy={2} fontSize={7.5}>s,max</tspan>
                    <tspan dy={-2}> ({formatForce(maxStaticGf)})</tspan>
                  </text>
                </g>
              ) : null}
              {recordedTrials.map((tr) => (
                <circle key={tr.id} cx={xToPx(tr.appliedForceGf)} cy={yToPx(tr.frictionMagnitudeGf)} r={3.5} fill="#0284c7" opacity={0.75} />
              ))}
              <line x1={xToPx(appliedForceGf)} y1={CHART_PAD_T} x2={xToPx(appliedForceGf)} y2={CHART_PAD_T + PLOT_H} stroke="#e11d48" strokeWidth={1.1} strokeDasharray="3 3" opacity={0.7} />
              <circle cx={xToPx(appliedForceGf)} cy={yToPx(currentFrictionGf)} r={5.8} fill="#e11d48" stroke="#ffffff" strokeWidth={1.8} />
            </svg>
          </div>
        </div>

        {/* 右上可收合紀錄表抽屜 */}
        {showTrialsDrawer && (
          <div className="absolute right-3 top-2 z-20 max-h-[85%] w-[min(420px,calc(100%-24px))] overflow-y-auto rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">實驗紀錄比對（面積無關性）</span>
              <div className="flex items-center gap-1.5">
                {hasVerifiedWoodAreaInvariance && (
                  <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                    已驗證面積無關
                  </span>
                )}
                <button
                  type="button"
                  data-testid="m10-friction-clear-btn"
                  onClick={() => setRecordedTrials([])}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>清除</span>
                </button>
              </div>
            </div>
            {recordedTrials.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">切換材質、砝碼與寬／窄面後點「記錄」比較</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-2 py-1 font-bold">材質</th>
                    <th className="px-2 py-1 font-bold">面積</th>
                    <th className="px-2 py-1 font-bold">N</th>
                    <th className="px-2 py-1 font-bold">f<sub>s,max</sub></th>
                    <th className="px-2 py-1 font-bold">f<sub>k</sub></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {recordedTrials.map((tr) => (
                    <tr key={tr.id}>
                      <td className="px-2 py-1 font-sans font-semibold text-slate-800">
                        {M10_SURFACE_MATERIALS.find((m) => m.id === tr.surfaceId)?.label}
                      </td>
                      <td className="px-2 py-1 text-slate-700">{tr.contactAreaMode === 'wide' ? '寬60' : '窄30'}</td>
                      <td className="px-2 py-1 text-slate-800">{formatForce(tr.normalForceGf)}</td>
                      <td className="px-2 py-1 font-bold text-amber-800">{formatForce(tr.maxStaticFrictionGf)}</td>
                      <td className="px-2 py-1 font-bold text-teal-800">{formatForce(tr.kineticFrictionGf)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* 精簡底部控制列：材質 + 疊加砝碼 + 水平拉力 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          {M10_SURFACE_MATERIALS.map((mat) => {
            const selected = surfaceId === mat.id;
            return (
              <button
                key={mat.id}
                type="button"
                data-testid={`m10-friction-surface-${mat.id}`}
                aria-pressed={selected}
                onClick={() => setSurfaceId(mat.id)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                  selected ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                {mat.label}
              </button>
            );
          })}

          <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden="true" />

          <button
            type="button"
            data-testid="m10-friction-weight-minus"
            onClick={() => setWeightCount((c) => Math.max(0, c - 1))}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
            aria-label="減少一個 100g 砝碼"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 font-mono text-xs font-bold">
            <Layers className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            +{weightCount * 100}g
          </span>
          <button
            type="button"
            data-testid="m10-friction-weight-plus"
            onClick={() => setWeightCount((c) => Math.min(4, c + 1))}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
            aria-label="增加一個 100g 砝碼"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-1 min-w-[260px] items-center gap-1.5">
          <span className="shrink-0 font-mono text-xs font-extrabold text-amber-800">
            F = {formatForce(appliedForceGf)}
          </span>
          <button
            type="button"
            data-testid="m10-friction-force-minus"
            onClick={() => setAppliedForceGf((f) => Math.max(0, f - 10))}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
            aria-label="減少水平拉力"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <input
            type="range"
            data-testid="m10-friction-force-slider"
            min={0}
            max={MAX_FORCE_GF}
            step={5}
            value={appliedForceGf}
            onChange={(e) => setAppliedForceGf(Number(e.target.value))}
            aria-label="調整水平拉力 F"
            className="h-11 flex-1 min-w-[90px] cursor-pointer accent-amber-600"
          />
          <button
            type="button"
            data-testid="m10-friction-force-plus"
            onClick={() => setAppliedForceGf((f) => Math.min(MAX_FORCE_GF, f + 10))}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
            aria-label="增加水平拉力"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
