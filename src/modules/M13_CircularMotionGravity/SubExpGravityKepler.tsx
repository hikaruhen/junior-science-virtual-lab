import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  Compass,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  StepForward,
} from 'lucide-react';
import {
  formatPhysicalState,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M13_ORBIT_PRESETS,
  computeCosmicVelocities,
  evaluateUniversalGravitationPair,
  simulateGravityOrbit,
  type GravityOrbitRegime,
} from './m13Engine';

export type GravitySubMode = 'kepler_orbit' | 'gravitation';

export interface SubExpGravityKeplerObservation {
  activeMode: GravitySubMode;
  // 萬有引力定律觀察
  mass1Unit: number;
  mass2Unit: number;
  distanceM: number;
  gravityForceN: number | null;
  inverseSquareFactor: number | null;
  // 衛星與克卜勒軌道觀察
  tangentialSpeed: number;
  firstCosmicSpeed: number | null;
  secondCosmicSpeed: number | null;
  orbitRegime: GravityOrbitRegime | null;
  crashed: boolean;
  showKeplerSectors: boolean;
  keplerPeriapsisArea: number | null;
  keplerApoapsisArea: number | null;
  keplerRelativeDiff: number | null;
  energyDriftRatio: number | null;
  angularMomentumDriftRatio: number | null;
}

export interface SubExpGravityKeplerProps {
  playIntent: PlayIntentState;
  resetCounter: number;
  localPlayOverride: boolean | null;
  onToggleLocalPlay: () => void;
  onStopLocalPlay: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpGravityKeplerObservation) => void;
}

const ORBIT_MU = 1.0;
const ORBIT_R0 = 1.0;
const CENTRAL_BODY_RADIUS = 0.35;
const ORBIT_DT = 0.02;
const ORBIT_STEPS = 720;

const SVG_W = 680;
const SVG_H = 264;
const STAR_CX = 320;
const STAR_CY = 132;

// 固定背景星點座標（純裝飾）
const BACKGROUND_STARS: ReadonlyArray<{ x: number; y: number; r: number; op: number }> = [
  { x: 42, y: 28, r: 1.2, op: 0.6 },
  { x: 118, y: 58, r: 1.5, op: 0.7 },
  { x: 196, y: 30, r: 1.0, op: 0.5 },
  { x: 274, y: 46, r: 1.3, op: 0.55 },
  { x: 432, y: 36, r: 1.6, op: 0.75 },
  { x: 528, y: 52, r: 1.1, op: 0.5 },
  { x: 618, y: 28, r: 1.4, op: 0.65 },
  { x: 648, y: 98, r: 1.2, op: 0.55 },
  { x: 584, y: 172, r: 1.5, op: 0.65 },
  { x: 636, y: 226, r: 1.1, op: 0.6 },
  { x: 512, y: 238, r: 1.4, op: 0.7 },
  { x: 396, y: 244, r: 1.0, op: 0.45 },
  { x: 218, y: 236, r: 1.3, op: 0.6 },
  { x: 86, y: 218, r: 1.5, op: 0.7 },
  { x: 48, y: 158, r: 1.2, op: 0.5 },
  { x: 96, y: 118, r: 1.0, op: 0.55 },
];

const GRAV_BASE_MASS_KG = 1e6; // 1 單位 = 10^6 kg，使 F 呈現清晰牛頓科學數字

function getRegimeLabelZh(regime: GravityOrbitRegime | null): string {
  switch (regime) {
    case 'crash':
      return '墜落軌道（速度不足，撞擊天體表面）';
    case 'circular':
      return '正圓軌道（v = v₁ 第一宇宙速度）';
    case 'elliptical':
      return '穩定橢圓軌道（v₁ < v < v₂）';
    case 'escape':
      return '逃逸軌道（v ≧ v₂ 脫離引力束縛）';
    default:
      return '軌道無效';
  }
}

export function SubExpGravityKepler({
  playIntent,
  resetCounter,
  localPlayOverride,
  onToggleLocalPlay,
  onStopLocalPlay,
  onRecordDataPoint,
  onObservationChange,
}: SubExpGravityKeplerProps) {
  const [activeMode, setActiveMode] = useState<GravitySubMode>('kepler_orbit');

  // 萬有引力定律探究狀態
  const [mass1Unit, setMass1Unit] = useState<number>(2);
  const [mass2Unit, setMass2Unit] = useState<number>(2);
  const [distanceM, setDistanceM] = useState<number>(1.0);

  // 克卜勒衛星軌道狀態（預設 1.00 = 正圓軌道，讓學生主動調成橢圓並開啟克卜勒掃描）
  const [tangentialSpeed, setTangentialSpeed] = useState<number>(1.0);
  const [showKeplerSectors, setShowKeplerSectors] = useState<boolean>(false);
  const [showVectors, setShowVectors] = useState<boolean>(true);
  const [currentStepIdx, setCurrentStepIdx] = useState<number>(0);

  const isRunning = localPlayOverride ?? playIntent.isPlaying;
  const lastStepCounterRef = useRef<number>(playIntent.stepCounter);
  const recordSeqRef = useRef<number>(1);

  useEffect(() => {
    if (resetCounter > 0) {
      setMass1Unit(2);
      setMass2Unit(2);
      setDistanceM(1.0);
      setTangentialSpeed(1.0);
      setShowKeplerSectors(false);
      setCurrentStepIdx(0);
    }
  }, [resetCounter]);

  const cosmic = useMemo(
    () =>
      computeCosmicVelocities({
        mu: ORBIT_MU,
        radiusM: ORBIT_R0,
        unit: 'v₁',
      }),
    [],
  );

  const orbitSim = useMemo(
    () =>
      simulateGravityOrbit({
        mu: ORBIT_MU,
        initialRadius: ORBIT_R0,
        tangentialSpeed,
        centralBodyRadius: CENTRAL_BODY_RADIUS,
        dt: ORBIT_DT,
        steps: ORBIT_STEPS,
        circularToleranceRatio: 0.015,
      }),
    [tangentialSpeed],
  );

  const gravPair = useMemo(
    () =>
      evaluateUniversalGravitationPair({
        m1Kg: mass1Unit * GRAV_BASE_MASS_KG,
        m2Kg: mass2Unit * GRAV_BASE_MASS_KG,
        distanceM,
        referenceDistanceM: 1.0,
      }),
    [mass1Unit, mass2Unit, distanceM],
  );

  // 當初速改變時回到起點並停止自動播放避免誤跳
  useEffect(() => {
    setCurrentStepIdx(0);
  }, [tangentialSpeed]);

  // 外部單步推進
  useEffect(() => {
    if (playIntent.stepCounter !== lastStepCounterRef.current) {
      lastStepCounterRef.current = playIntent.stepCounter;
      if (activeMode === 'kepler_orbit' && orbitSim.telemetry.length > 0) {
        setCurrentStepIdx((prev) =>
          orbitSim.crashed
            ? Math.min(orbitSim.telemetry.length - 1, prev + 6)
            : (prev + 6) % orbitSim.telemetry.length,
        );
      }
    }
  }, [playIntent.stepCounter, activeMode, orbitSim.telemetry.length, orbitSim.crashed]);

  // 60fps 軌道動畫迴圈（受 playIntent / localPlayOverride 控制）
  useEffect(() => {
    if (!isRunning || activeMode !== 'kepler_orbit' || orbitSim.telemetry.length === 0) {
      return;
    }
    let frameId = 0;
    let lastTs = performance.now();
    let accum = 0;

    const tick = (now: number) => {
      const dtMs = Math.min(60, now - lastTs);
      lastTs = now;
      accum += (dtMs / 1000) * 65 * playIntent.speed;
      const advance = Math.floor(accum);
      if (advance >= 1) {
        accum -= advance;
        setCurrentStepIdx((prev) => {
          const maxIdx = orbitSim.telemetry.length - 1;
          if (orbitSim.crashed || orbitSim.orbitRegime === 'escape') {
            const next = Math.min(maxIdx, prev + advance);
            if (next >= maxIdx) {
              onStopLocalPlay();
            }
            return next;
          }
          return (prev + advance) % orbitSim.telemetry.length;
        });
      }
      frameId = window.requestAnimationFrame(tick);
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [
    isRunning,
    activeMode,
    playIntent.speed,
    orbitSim.telemetry.length,
    orbitSim.crashed,
    orbitSim.orbitRegime,
    onStopLocalPlay,
  ]);

  useEffect(() => {
    onObservationChange?.({
      activeMode,
      mass1Unit,
      mass2Unit,
      distanceM,
      gravityForceN: gravPair.forceN,
      inverseSquareFactor: gravPair.inverseSquareFactor,
      tangentialSpeed,
      firstCosmicSpeed: orbitSim.firstCosmicSpeed,
      secondCosmicSpeed: orbitSim.secondCosmicSpeed,
      orbitRegime: orbitSim.orbitRegime,
      crashed: orbitSim.crashed,
      showKeplerSectors,
      keplerPeriapsisArea: orbitSim.sweptAreaComparison?.periapsisArea ?? null,
      keplerApoapsisArea: orbitSim.sweptAreaComparison?.apoapsisArea ?? null,
      keplerRelativeDiff: orbitSim.sweptAreaComparison?.relativeDiff ?? null,
      energyDriftRatio: orbitSim.conservation?.maxEnergyRelativeError ?? null,
      angularMomentumDriftRatio:
        orbitSim.conservation?.maxAngularMomentumRelativeError ?? null,
    });
  }, [
    activeMode,
    mass1Unit,
    mass2Unit,
    distanceM,
    gravPair.forceN,
    gravPair.inverseSquareFactor,
    tangentialSpeed,
    orbitSim.firstCosmicSpeed,
    orbitSim.secondCosmicSpeed,
    orbitSim.orbitRegime,
    orbitSim.crashed,
    showKeplerSectors,
    orbitSim.sweptAreaComparison,
    orbitSim.conservation,
    onObservationChange,
  ]);

  // 根據軌道最大半徑自動縮放 SVG 比例，確保橢圓與正圓皆完整呈現於太空畫布內
  const orbitScalePx = useMemo(() => {
    if (orbitSim.telemetry.length === 0) return 90;
    let maxY = 1.1;
    let maxX = 1.35;
    for (const step of orbitSim.telemetry) {
      maxX = Math.max(maxX, Math.abs(step.position.x));
      maxY = Math.max(maxY, Math.abs(step.position.y));
    }
    const scaleByY = 104 / Math.min(3.2, maxY);
    const scaleByX = 150 / Math.min(3.8, maxX);
    return Math.min(96, scaleByY, scaleByX);
  }, [orbitSim.telemetry]);

  // 將世界座標轉換至太空畫布 SVG 座標（橢圓遠日點向 -x 延伸時中心微調）
  const starOffsetX = useMemo(() => {
    if (orbitSim.orbitRegime === 'elliptical' && tangentialSpeed > 1.02) {
      return STAR_CX + 115;
    }
    return STAR_CX + 45;
  }, [orbitSim.orbitRegime, tangentialSpeed]);

  const toSpaceSvg = (pt: { x: number; y: number }) => ({
    x: starOffsetX + pt.x * orbitScalePx,
    y: STAR_CY - pt.y * orbitScalePx,
  });

  const orbitPolylinePoints = useMemo(() => {
    if (orbitSim.telemetry.length === 0) return '';
    return orbitSim.telemetry
      .filter((_, idx) => idx % 2 === 0 || idx === orbitSim.telemetry.length - 1)
      .map((s) => {
        const p = toSpaceSvg(s.position);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ');
  }, [orbitSim.telemetry, starOffsetX, orbitScalePx]);

  const buildKeplerWedgePath = (startIdx: number, count: number): string => {
    const slice = orbitSim.telemetry.slice(startIdx, startIdx + count);
    if (slice.length < 2) return '';
    const pts = slice.map((s) => {
      const p = toSpaceSvg(s.position);
      return `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    });
    return `M ${starOffsetX.toFixed(1)} ${STAR_CY.toFixed(1)} ${pts.join(' ')} Z`;
  };

  const currentTelemetry =
    orbitSim.telemetry[Math.min(currentStepIdx, Math.max(0, orbitSim.telemetry.length - 1))] ??
    null;

  const unmodeledPerturbation = useMemo(
    () =>
      formatPhysicalState(
        physicalUnmodeled('理想二體引力場，未計入大氣稀薄阻力與多體攝動'),
      ),
    [],
  );

  const handleRecordPoint = () => {
    if (!onRecordDataPoint) return;
    const seq = recordSeqRef.current++;
    if (activeMode === 'gravitation') {
      onRecordDataPoint({
        id: `m13-grav-${seq}`,
        t: distanceM,
        series: {
          distance_m: physicalValue(distanceM, { unit: 'm', precision: 2 }),
          gravityForce_N: gravPair.forceState,
          inverseSquareFactor:
            gravPair.inverseSquareFactor !== null
              ? physicalValue(gravPair.inverseSquareFactor, { unit: '×', precision: 3 })
              : physicalUnmodeled('無基準距離'),
        },
        note: `M₁=${mass1Unit}, M₂=${mass2Unit}, r=${distanceM.toFixed(1)} m`,
      });
    } else {
      onRecordDataPoint({
        id: `m13-orbit-${seq}`,
        t: Number((currentTelemetry?.t ?? 0).toFixed(2)),
        series: {
          initialSpeed_v1: physicalValue(tangentialSpeed, { unit: 'v₁', precision: 2 }),
          radius_r0: physicalValue(currentTelemetry?.radius ?? ORBIT_R0, {
            unit: 'r₀',
            precision: 3,
          }),
          speed_v1: physicalValue(currentTelemetry?.speed ?? tangentialSpeed, {
            unit: 'v₁',
            precision: 3,
          }),
        },
        note: getRegimeLabelZh(orbitSim.orbitRegime),
      });
    }
  };

  return (
    <div
      data-testid="m13-sub3-gravity-kepler"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2"
    >
      {/* 頂部單列模式切換與主操作列 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2 py-1.5 shadow-sm">
        <div role="tablist" aria-label="子實驗 3 模式切換" className="flex flex-wrap gap-1.5">
          <button
            type="button"
            role="tab"
            data-testid="m13-sub3-mode-kepler"
            aria-selected={activeMode === 'kepler_orbit'}
            onClick={() => setActiveMode('kepler_orbit')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
              activeMode === 'kepler_orbit'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Orbit className="h-4 w-4" aria-hidden="true" />
            <span>① 衛星與克卜勒軌道</span>
          </button>

          <button
            type="button"
            role="tab"
            data-testid="m13-sub3-mode-gravitation"
            aria-selected={activeMode === 'gravitation'}
            onClick={() => setActiveMode('gravitation')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
              activeMode === 'gravitation'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Compass className="h-4 w-4" aria-hidden="true" />
            <span>② 萬有引力 (F ∝ M₁M₂/r²)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeMode === 'kepler_orbit' ? (
            <>
              <button
                type="button"
                data-testid="m13-sub3-play-toggle"
                aria-pressed={isRunning}
                onClick={onToggleLocalPlay}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white shadow-sm ${
                  isRunning
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {isRunning ? (
                  <>
                    <Pause className="h-4 w-4" aria-hidden="true" />
                    <span>暫停</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" aria-hidden="true" />
                    <span>發射衛星</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="m13-sub3-step"
                onClick={() => {
                  onStopLocalPlay();
                  setCurrentStepIdx((prev) =>
                    orbitSim.telemetry.length > 0
                      ? (prev + 12) % orbitSim.telemetry.length
                      : 0,
                  );
                }}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                <StepForward className="h-4 w-4" aria-hidden="true" />
                <span>單步</span>
              </button>

              <button
                type="button"
                data-testid="m13-sub3-reset-orbit"
                onClick={() => {
                  onStopLocalPlay();
                  setCurrentStepIdx(0);
                }}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>發射點</span>
              </button>

              <button
                type="button"
                data-testid="m13-kepler-area-toggle"
                aria-pressed={showKeplerSectors}
                onClick={() => setShowKeplerSectors((v) => !v)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                  showKeplerSectors
                    ? 'border-amber-600 bg-amber-50 text-amber-950 shadow-sm'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>等時面積</span>
              </button>

              <button
                type="button"
                data-testid="m13-orbit-vectors-toggle"
                aria-pressed={showVectors}
                onClick={() => setShowVectors((v) => !v)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                  showVectors
                    ? 'border-sky-700 bg-sky-50 text-sky-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <span>向量：{showVectors ? '開' : '關'}</span>
              </button>
            </>
          ) : null}

          <button
            type="button"
            data-testid="m13-sub3-record"
            onClick={handleRecordPoint}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
          >
            <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
            <span>記錄</span>
          </button>
        </div>
      </div>

      {/* ==================== 模式 A：衛星與克卜勒第二定律軌道 ==================== */}
      {activeMode === 'kepler_orbit' ? (
        <div
          data-testid="m13-kepler-panel"
          className="flex flex-1 min-h-0 flex-col gap-1.5"
        >
          {/* 全寬巨型深色太空軌道畫布 */}
          <div
            data-testid="m13-space-canvas"
            data-canvas-theme="dark-exception"
            className="lab-grid-dark relative flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 p-2 text-slate-100 shadow-inner"
          >
            {/* 頂部軌道狀態與克卜勒面積大字讀數條 */}
            <div className="mb-1 flex shrink-0 flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-testid="m13-orbit-regime-badge"
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold ${
                    orbitSim.orbitRegime === 'elliptical'
                      ? 'bg-emerald-900/90 text-emerald-200 ring-1 ring-emerald-400/60'
                      : orbitSim.orbitRegime === 'circular'
                        ? 'bg-sky-900/90 text-sky-200 ring-1 ring-sky-400/60'
                        : orbitSim.orbitRegime === 'crash'
                          ? 'bg-rose-900/90 text-rose-200 ring-1 ring-rose-400/60'
                          : 'bg-amber-900/90 text-amber-200 ring-1 ring-amber-400/60'
                  }`}
                >
                  {orbitSim.crashed ? (
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{getRegimeLabelZh(orbitSim.orbitRegime)}</span>
                </span>

                <span className="rounded-md bg-slate-800 px-2.5 py-1 font-mono text-xs font-bold text-slate-200">
                  v₁={(cosmic.firstCosmicSpeed ?? 1).toFixed(2)} · v₂={(cosmic.secondCosmicSpeed ?? Math.SQRT2).toFixed(2)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="rounded-md border border-amber-500/40 bg-amber-950/60 px-2 py-0.5 text-amber-200">
                  近日面積{' '}
                  <strong data-testid="m13-kepler-periapsis-area" className="text-sm font-extrabold text-amber-100">
                    {orbitSim.sweptAreaComparison
                      ? orbitSim.sweptAreaComparison.periapsisArea.toFixed(4)
                      : '—'}
                  </strong>
                </span>
                <span className="rounded-md border border-cyan-500/40 bg-cyan-950/60 px-2 py-0.5 text-cyan-200">
                  遠日面積{' '}
                  <strong data-testid="m13-kepler-apoapsis-area" className="text-sm font-extrabold text-cyan-100">
                    {orbitSim.sweptAreaComparison
                      ? orbitSim.sweptAreaComparison.apoapsisArea.toFixed(4)
                      : '—'}
                  </strong>
                </span>
                <span
                  data-testid="m13-kepler-diff-readout"
                  className="rounded-md bg-slate-800/90 px-2 py-0.5 text-emerald-300"
                >
                  {orbitSim.sweptAreaComparison
                    ? `誤差 ${(orbitSim.sweptAreaComparison.relativeDiff * 100).toFixed(2)}%`
                    : unmodeledPerturbation.text}
                </span>
              </div>
            </div>

            <div className="flex flex-1 min-h-0 items-center justify-center">
              <svg
                viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full select-none"
                role="img"
                aria-label="深色太空衛星與克卜勒第二定律等時面積掃描軌道畫布"
              >
                <defs>
                  <radialGradient id="m13-star-glow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#fef08a" />
                    <stop offset="55%" stopColor="#f59e0b" />
                    <stop offset="100%" stopColor="#b45309" stopOpacity="0.85" />
                  </radialGradient>
                  <marker
                    id="m13-kepler-arrow-g"
                    viewBox="0 0 10 10"
                    refX="7"
                    refY="5"
                    markerWidth="5.5"
                    markerHeight="5.5"
                    orient="auto"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#fb7185" />
                  </marker>
                  <marker
                    id="m13-kepler-arrow-v"
                    viewBox="0 0 10 10"
                    refX="7"
                    refY="5"
                    markerWidth="5.5"
                    markerHeight="5.5"
                    orient="auto"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
                  </marker>
                  <clipPath id="m13-space-clip">
                    <rect x="6" y="6" width={SVG_W - 12} height={SVG_H - 12} rx="10" />
                  </clipPath>
                </defs>

                <g clipPath="url(#m13-space-clip)">
                  {BACKGROUND_STARS.map((star, idx) => (
                    <circle
                      key={idx}
                      cx={star.x}
                      cy={star.y}
                      r={star.r}
                      fill="#e2e8f0"
                      fillOpacity={star.op}
                    />
                  ))}

                  {showKeplerSectors && orbitSim.sweptAreaComparison ? (
                    <g data-testid="m13-kepler-sectors">
                      <path
                        data-testid="m13-kepler-periapsis-wedge"
                        d={buildKeplerWedgePath(
                          orbitSim.sweptAreaComparison.periapsisStartIndex,
                          orbitSim.sweptAreaComparison.windowSteps,
                        )}
                        fill="#f59e0b"
                        fillOpacity="0.34"
                        stroke="#fbbf24"
                        strokeWidth="1.5"
                      />
                      <path
                        data-testid="m13-kepler-apoapsis-wedge"
                        d={buildKeplerWedgePath(
                          orbitSim.sweptAreaComparison.apoapsisStartIndex,
                          orbitSim.sweptAreaComparison.windowSteps,
                        )}
                        fill="#06b6d4"
                        fillOpacity="0.32"
                        stroke="#22d3ee"
                        strokeWidth="1.5"
                      />
                    </g>
                  ) : null}

                  {orbitPolylinePoints ? (
                    <polyline
                      points={orbitPolylinePoints}
                      fill="none"
                      stroke={
                        orbitSim.crashed
                          ? '#fb7185'
                          : orbitSim.orbitRegime === 'escape'
                            ? '#fbbf24'
                            : '#38bdf8'
                      }
                      strokeWidth="2.2"
                      strokeDasharray={orbitSim.orbitRegime === 'escape' ? '7 5' : undefined}
                      strokeOpacity="0.88"
                    />
                  ) : null}

                  <circle
                    cx={starOffsetX}
                    cy={STAR_CY}
                    r={Math.max(18, CENTRAL_BODY_RADIUS * orbitScalePx)}
                    fill="url(#m13-star-glow)"
                    stroke="#fde68a"
                    strokeWidth="2"
                  />
                  <text
                    x={starOffsetX}
                    y={STAR_CY + 4}
                    fill="#451a03"
                    fontSize="11"
                    fontWeight="bold"
                    textAnchor="middle"
                  >
                    中心星體
                  </text>

                  {(() => {
                    const launchPt = toSpaceSvg({ x: ORBIT_R0, y: 0 });
                    return (
                      <g>
                        <circle
                          cx={launchPt.x}
                          cy={launchPt.y}
                          r="4"
                          fill="none"
                          stroke="#94a3b8"
                          strokeWidth="1.5"
                        />
                        <text
                          x={launchPt.x + 10}
                          y={launchPt.y + 4}
                          fill="#cbd5e1"
                          fontSize="10"
                          fontFamily="monospace"
                        >
                          發射點 r₀
                        </text>
                      </g>
                    );
                  })()}

                  {currentTelemetry
                    ? (() => {
                        const sat = toSpaceSvg(currentTelemetry.position);
                        const rLen = Math.max(0.05, currentTelemetry.radius);
                        const vScale = 44;
                        const vxEnd = sat.x + currentTelemetry.velocity.x * vScale;
                        const vyEnd = sat.y - currentTelemetry.velocity.y * vScale;
                        const ux = -currentTelemetry.position.x / rLen;
                        const uy = -currentTelemetry.position.y / rLen;
                        const gMag = Math.min(62, Math.max(22, 34 / (rLen * rLen)));
                        const gxEnd = sat.x + ux * gMag;
                        const gyEnd = sat.y - uy * gMag;

                        return (
                          <g data-testid="m13-satellite-marker">
                            {showVectors ? (
                              <>
                                <line
                                  x1={sat.x}
                                  y1={sat.y}
                                  x2={gxEnd}
                                  y2={gyEnd}
                                  stroke="#fb7185"
                                  strokeWidth="2.5"
                                  markerEnd="url(#m13-kepler-arrow-g)"
                                />
                                <line
                                  x1={sat.x}
                                  y1={sat.y}
                                  x2={vxEnd}
                                  y2={vyEnd}
                                  stroke="#34d399"
                                  strokeWidth="2.5"
                                  markerEnd="url(#m13-kepler-arrow-v)"
                                />
                              </>
                            ) : null}

                            <circle
                              cx={sat.x}
                              cy={sat.y}
                              r="7"
                              fill="#f8fafc"
                              stroke="#38bdf8"
                              strokeWidth="2.5"
                            />
                          </g>
                        );
                      })()
                    : null}

                  <g transform="translate(16, 16)">
                    <rect
                      x="0"
                      y="0"
                      width="174"
                      height={showKeplerSectors ? 76 : 46}
                      rx="8"
                      fill="#0f172a"
                      fillOpacity="0.82"
                      stroke="#334155"
                    />
                    <line x1="10" y1="16" x2="28" y2="16" stroke="#34d399" strokeWidth="2.5" />
                    <text x="34" y="20" fill="#a7f3d0" fontSize="11">
                      瞬時速度 v
                    </text>
                    <line x1="10" y1="34" x2="28" y2="34" stroke="#fb7185" strokeWidth="2.5" />
                    <text x="34" y="38" fill="#fecdd3" fontSize="11">
                      萬有引力 Fg
                    </text>
                    {showKeplerSectors ? (
                      <>
                        <rect x="10" y="48" width="14" height="9" fill="#f59e0b" fillOpacity="0.65" />
                        <text x="30" y="56" fill="#fde68a" fontSize="10">
                          近日點扇形（較快）
                        </text>
                        <rect x="10" y="62" width="14" height="9" fill="#06b6d4" fillOpacity="0.65" />
                        <text x="30" y="70" fill="#a5f3fc" fontSize="10">
                          遠日點扇形（較慢）
                        </text>
                      </>
                    ) : null}
                  </g>
                </g>
              </svg>
            </div>
          </div>

          {/* 底部精簡單列發射速度與軌道預設控制塢 */}
          <div className="flex shrink-0 flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
            <div className="flex min-w-[240px] flex-1 items-center gap-2">
              <label
                htmlFor="m13-launch-speed-slider"
                className="shrink-0 text-xs font-bold text-slate-800"
              >
                初速 v₀
              </label>
              <span
                data-testid="m13-launch-speed-value"
                className="shrink-0 font-mono text-lg font-extrabold text-teal-800 tabular-nums"
              >
                {tangentialSpeed.toFixed(2)} v₁
              </span>
              <input
                id="m13-launch-speed-slider"
                data-testid="m13-launch-speed-slider"
                type="range"
                min={0.35}
                max={1.6}
                step={0.01}
                value={tangentialSpeed}
                onChange={(e) => setTangentialSpeed(Number(e.target.value))}
                className="min-h-[44px] w-full cursor-pointer accent-teal-700"
              />
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {M13_ORBIT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`m13-orbit-preset-${preset.id}`}
                  onClick={() => setTangentialSpeed(preset.speedFactorOfFirstCosmic)}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                    Math.abs(tangentialSpeed - preset.speedFactorOfFirstCosmic) < 0.02
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:border-teal-600 hover:bg-teal-50'
                  }`}
                >
                  {preset.id === 'crash'
                    ? '墜落 0.45v₁'
                    : preset.id === 'circular'
                      ? '正圓 1.00v₁'
                      : preset.id === 'elliptical'
                        ? '橢圓 1.20v₁'
                        : '逃逸 1.50v₁'}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* ==================== 模式 B：萬有引力定律探究 ==================== */
        <div
          data-testid="m13-gravitation-panel"
          className="flex flex-1 min-h-0 flex-col gap-1.5"
        >
          <div
            data-canvas-theme="dark-exception"
            className="lab-grid-dark flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 p-2.5 text-slate-100 shadow-inner"
          >
            {/* 大字引力讀數與反平方倍率條 */}
            <div className="mb-1 flex shrink-0 flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-baseline gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-1">
                  <span className="text-xs font-bold text-emerald-200">|F₁₂| = |F₂₁|</span>
                  <span
                    data-testid="m13-grav-force-readout"
                    className="font-mono text-xl font-extrabold text-emerald-100 tabular-nums"
                  >
                    {gravPair.forceN !== null ? `${gravPair.forceN.toFixed(2)} N` : '不成立'}
                  </span>
                </div>

                <span
                  data-testid="m13-grav-inverse-badge"
                  className="rounded-lg border border-amber-500/40 bg-amber-950/70 px-2.5 py-1 font-mono text-sm font-extrabold text-amber-200"
                >
                  1/r² ={' '}
                  {gravPair.inverseSquareFactor !== null
                    ? `${gravPair.inverseSquareFactor.toFixed(3)}×`
                    : '—'}
                </span>
              </div>

              <span className="font-mono text-xs text-slate-400">
                F = G M₁ M₂ / r² · {unmodeledPerturbation.text}
              </span>
            </div>

            {(() => {
              const svgW = 680;
              const svgH = 240;
              const cy = 115;
              const halfDistPx = 55 + (distanceM - 1) * 72;
              const x1 = svgW / 2 - halfDistPx;
              const x2 = svgW / 2 + halfDistPx;
              const r1 = 18 + mass1Unit * 4.8;
              const r2 = 18 + mass2Unit * 4.8;
              const arrowLen = Math.min(
                Math.max(24, halfDistPx - Math.max(r1, r2) - 10),
                Math.max(22, (gravPair.inverseSquareFactor ?? 1) * mass1Unit * mass2Unit * 16),
              );

              return (
                <div className="flex flex-1 min-h-0 items-center justify-center">
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    preserveAspectRatio="xMidYMid meet"
                    className="h-full w-full max-h-full select-none"
                    role="img"
                    aria-label="萬有引力成對向量與距離平方反比示意圖"
                  >
                    <line
                      x1={x1}
                      y1={194}
                      x2={x2}
                      y2={194}
                      stroke="#94a3b8"
                      strokeWidth="1.5"
                      strokeDasharray="4 4"
                    />
                    <line x1={x1} y1={186} x2={x1} y2={202} stroke="#94a3b8" strokeWidth="1.5" />
                    <line x1={x2} y1={186} x2={x2} y2={202} stroke="#94a3b8" strokeWidth="1.5" />
                    <text
                      x={svgW / 2}
                      y={218}
                      fill="#e2e8f0"
                      fontSize="13"
                      fontWeight="bold"
                      textAnchor="middle"
                      fontFamily="monospace"
                    >
                      球心距 r = {distanceM.toFixed(1)} m（引力為 r=1m 的 1/{(distanceM * distanceM).toFixed(2)}）
                    </text>

                    <line
                      x1={x1 + r1}
                      y1={cy}
                      x2={x1 + r1 + arrowLen}
                      y2={cy}
                      stroke="#34d399"
                      strokeWidth="4.5"
                    />
                    <polygon
                      points={`${x1 + r1 + arrowLen + 9},${cy} ${x1 + r1 + arrowLen - 2},${cy - 7} ${x1 + r1 + arrowLen - 2},${cy + 7}`}
                      fill="#34d399"
                    />
                    <text
                      x={x1 + r1 + arrowLen / 2}
                      y={cy - 16}
                      fill="#6ee7b7"
                      fontSize="13"
                      fontWeight="bold"
                      textAnchor="middle"
                    >
                      F₁₂
                    </text>

                    <line
                      x1={x2 - r2}
                      y1={cy}
                      x2={x2 - r2 - arrowLen}
                      y2={cy}
                      stroke="#fb7185"
                      strokeWidth="4.5"
                    />
                    <polygon
                      points={`${x2 - r2 - arrowLen - 9},${cy} ${x2 - r2 - arrowLen + 2},${cy - 7} ${x2 - r2 - arrowLen + 2},${cy + 7}`}
                      fill="#fb7185"
                    />
                    <text
                      x={x2 - r2 - arrowLen / 2}
                      y={cy - 16}
                      fill="#fda4af"
                      fontSize="13"
                      fontWeight="bold"
                      textAnchor="middle"
                    >
                      F₂₁
                    </text>

                    <circle cx={x1} cy={cy} r={r1} fill="#0284c7" stroke="#7dd3fc" strokeWidth="2.5" />
                    <text x={x1} y={cy + 5} fill="#ffffff" fontSize="13" fontWeight="bold" textAnchor="middle">
                      M₁={mass1Unit}
                    </text>

                    <circle cx={x2} cy={cy} r={r2} fill="#7c3aed" stroke="#c4b5fd" strokeWidth="2.5" />
                    <text x={x2} y={cy + 5} fill="#ffffff" fontSize="13" fontWeight="bold" textAnchor="middle">
                      M₂={mass2Unit}
                    </text>
                  </svg>
                </div>
              );
            })()}
          </div>

          {/* 底部精簡單列質量與距離控制塢 */}
          <div className="flex shrink-0 flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
            <label className="flex min-w-[140px] flex-1 items-center gap-2">
              <span className="shrink-0 text-xs font-bold text-slate-800">
                M₁ <span className="font-mono text-sky-800">{mass1Unit}×10⁶kg</span>
              </span>
              <input
                id="m13-grav-m1"
                data-testid="m13-grav-m1-slider"
                type="range"
                min={1}
                max={5}
                step={1}
                value={mass1Unit}
                onChange={(e) => setMass1Unit(Number(e.target.value))}
                className="min-h-[44px] w-full cursor-pointer accent-sky-700"
              />
            </label>

            <label className="flex min-w-[140px] flex-1 items-center gap-2">
              <span className="shrink-0 text-xs font-bold text-slate-800">
                M₂ <span className="font-mono text-violet-800">{mass2Unit}×10⁶kg</span>
              </span>
              <input
                id="m13-grav-m2"
                data-testid="m13-grav-m2-slider"
                type="range"
                min={1}
                max={5}
                step={1}
                value={mass2Unit}
                onChange={(e) => setMass2Unit(Number(e.target.value))}
                className="min-h-[44px] w-full cursor-pointer accent-violet-700"
              />
            </label>

            <label className="flex min-w-[150px] flex-1 items-center gap-2">
              <span className="shrink-0 text-xs font-bold text-slate-800">
                r <span className="font-mono text-teal-800">{distanceM.toFixed(1)}m</span>
              </span>
              <input
                id="m13-grav-r"
                data-testid="m13-grav-r-slider"
                type="range"
                min={1}
                max={4}
                step={0.5}
                value={distanceM}
                onChange={(e) => setDistanceM(Number(e.target.value))}
                className="min-h-[44px] w-full cursor-pointer accent-teal-700"
              />
            </label>

            <div className="flex shrink-0 items-center gap-1">
              {[1, 2, 3, 4].map((rVal) => (
                <button
                  key={rVal}
                  type="button"
                  data-testid={`m13-grav-r-${rVal}`}
                  onClick={() => setDistanceM(rVal)}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 text-xs font-bold ${
                    Math.abs(distanceM - rVal) < 0.01
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-teal-50'
                  }`}
                >
                  r={rVal}m
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
