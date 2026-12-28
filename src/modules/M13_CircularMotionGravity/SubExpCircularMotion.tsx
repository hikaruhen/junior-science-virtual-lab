import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Crosshair,
  Eye,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  StepForward,
  Target,
  X,
} from 'lucide-react';
import {
  formatPhysicalState,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M13_CUT_TARGET_PRESETS,
  evaluateTangentTargetHit,
  sampleStringCutTrajectory,
  type RotationDirection,
  type TangentHitEvaluation,
} from './m13Engine';
import type { Vector2D } from '../../engines/mechanicsEngine';

export interface SubExpCircularMotionObservation {
  radiusM: number;
  speedMps: number;
  massKg: number;
  direction: RotationDirection;
  angleDeg: number;
  isCut: boolean;
  cutAngleDeg: number | null;
  centripetalForceN: number;
  centripetalAccelMps2: number;
  isOrthogonal: boolean;
  targetCenterM: Vector2D;
  targetHit: boolean;
  hitEvaluation: TangentHitEvaluation | null;
}

export interface SubExpCircularMotionProps {
  playIntent: PlayIntentState;
  resetCounter: number;
  localPlayOverride: boolean | null;
  onToggleLocalPlay: () => void;
  onStopLocalPlay: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpCircularMotionObservation) => void;
}

const SVG_W = 640;
const SVG_H = 400;
const CX = SVG_W / 2;
const CY = SVG_H / 2;
const PX_PER_M = 56;
const STEP_DT = 0.04;

function toSvg(pt: Vector2D): { x: number; y: number } {
  return {
    x: CX + pt.x * PX_PER_M,
    y: CY - pt.y * PX_PER_M,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function SubExpCircularMotion({
  playIntent,
  resetCounter,
  localPlayOverride,
  onToggleLocalPlay,
  onStopLocalPlay,
  onRecordDataPoint,
  onObservationChange,
}: SubExpCircularMotionProps) {
  const [radiusM, setRadiusM] = useState<number>(1.3);
  const [speedMps, setSpeedMps] = useState<number>(2.6);
  const [massKg, setMassKg] = useState<number>(0.5);
  const [direction, setDirection] = useState<RotationDirection>('ccw');
  const [initialAngleDeg, setInitialAngleDeg] = useState<number>(25);

  const [simTimeS, setSimTimeS] = useState<number>(0);
  const [cutTimeS, setCutTimeS] = useState<number | null>(null);
  const [flightAutoActive, setFlightAutoActive] = useState<boolean>(false);

  const [selectedTargetId, setSelectedTargetId] = useState<string>(
    M13_CUT_TARGET_PRESETS[0].id,
  );
  const [targetCenterM, setTargetCenterM] = useState<Vector2D>(
    () => ({ ...M13_CUT_TARGET_PRESETS[0].centerM }),
  );
  const [targetRadiusM, setTargetRadiusM] = useState<number>(
    M13_CUT_TARGET_PRESETS[0].radiusM,
  );
  const [isDraggingTarget, setIsDraggingTarget] = useState<boolean>(false);

  const [showTangentGuide, setShowTangentGuide] = useState<boolean>(false);
  const [showMythOverlay, setShowMythOverlay] = useState<boolean>(true);
  const [showTargetPopover, setShowTargetPopover] = useState<boolean>(false);
  const [trailPoints, setTrailPoints] = useState<Vector2D[]>([]);
  const [svgScale, setSvgScale] = useState<number>(1);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const lastStepCounterRef = useRef<number>(playIntent.stepCounter);
  const lastResetCounterRef = useRef<number>(resetCounter);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const measureScale = () => {
      const rect = svgEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const scale = Math.min(rect.width / SVG_W, rect.height / SVG_H);
      if (Number.isFinite(scale) && scale > 0.05) {
        setSvgScale((prev) => (Math.abs(prev - scale) > 0.01 ? scale : prev));
      }
    };

    measureScale();
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureScale) : null;
    ro?.observe(svgEl);
    window.addEventListener('resize', measureScale);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureScale);
    };
  }, []);

  const isPlaying = (localPlayOverride ?? playIntent.isPlaying) || flightAutoActive;

  const sample = useMemo(
    () =>
      sampleStringCutTrajectory({
        massKg,
        radiusM,
        speedMps,
        initialAngleDeg,
        direction,
        cutTimeS,
        timeS: simTimeS,
      }),
    [massKg, radiusM, speedMps, initialAngleDeg, direction, cutTimeS, simTimeS],
  );

  const hitEvaluation = useMemo(() => {
    if (!sample.isCut || sample.cutAngleDeg === null) {
      return null;
    }
    return evaluateTangentTargetHit({
      radiusM,
      cutAngleDeg: sample.cutAngleDeg,
      targetCenterM,
      targetRadiusM,
      direction,
      speedMps,
    });
  }, [
    sample.isCut,
    sample.cutAngleDeg,
    radiusM,
    targetCenterM,
    targetRadiusM,
    direction,
    speedMps,
  ]);

  // 外部重設訊號
  useEffect(() => {
    if (resetCounter === lastResetCounterRef.current) return;
    lastResetCounterRef.current = resetCounter;
    setSimTimeS(0);
    setCutTimeS(null);
    setFlightAutoActive(false);
    setTrailPoints([]);
  }, [resetCounter]);

  // 外部單步訊號
  useEffect(() => {
    if (playIntent.stepCounter === lastStepCounterRef.current) return;
    lastStepCounterRef.current = playIntent.stepCounter;
    setSimTimeS((prev) => Number((prev + STEP_DT * playIntent.speed).toFixed(4)));
  }, [playIntent.stepCounter, playIntent.speed]);

  // 記錄軌跡點（最多保留 90 點）
  useEffect(() => {
    if (!sample.isValid) return;
    setTrailPoints((prev) => {
      const last = prev[prev.length - 1];
      if (
        last &&
        Math.hypot(last.x - sample.positionM.x, last.y - sample.positionM.y) < 0.04
      ) {
        return prev;
      }
      return [...prev.slice(-89), sample.positionM];
    });
  }, [sample.isValid, sample.positionM]);

  // 60fps 動畫迴圈
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameRef.current = null;
      return;
    }

    const tick = (now: number) => {
      if (lastFrameRef.current !== null) {
        const elapsedSec = Math.min(0.05, (now - lastFrameRef.current) / 1000);
        setSimTimeS((prev) => prev + elapsedSec * playIntent.speed);
      }
      lastFrameRef.current = now;
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameRef.current = null;
    };
  }, [isPlaying, playIntent.speed]);

  // 切線飛離舞台安全可視框後自動停止動畫，保留完整軌跡與命中診斷
  useEffect(() => {
    if (!sample.isCut) return;
    const outOfFrame =
      Math.abs(sample.positionM.x) > 4.7 || Math.abs(sample.positionM.y) > 2.75;
    const passedTarget =
      hitEvaluation?.timeToClosestS !== null &&
      hitEvaluation?.timeToClosestS !== undefined &&
      sample.flightDurationS > hitEvaluation.timeToClosestS + 0.45;
    if (outOfFrame || passedTarget) {
      setFlightAutoActive(false);
      onStopLocalPlay();
    }
  }, [
    sample.isCut,
    sample.positionM.x,
    sample.positionM.y,
    sample.flightDurationS,
    hitEvaluation,
    onStopLocalPlay,
  ]);

  // 回報觀察值給外層任務檢核
  useEffect(() => {
    if (!sample.isValid) return;
    onObservationChange?.({
      radiusM,
      speedMps: sample.speedMps,
      massKg,
      direction,
      angleDeg: sample.angleDeg,
      isCut: sample.isCut,
      cutAngleDeg: sample.cutAngleDeg,
      centripetalForceN: sample.centripetalForceMagnitudeN,
      centripetalAccelMps2: sample.centripetalAccelMagnitudeMps2,
      isOrthogonal: sample.isOrthogonal,
      targetCenterM,
      targetHit: Boolean(hitEvaluation?.isHit),
      hitEvaluation,
    });
  }, [
    sample,
    radiusM,
    massKg,
    direction,
    targetCenterM,
    hitEvaluation,
    onObservationChange,
  ]);

  const handleCutString = () => {
    if (sample.isCut) {
      setCutTimeS(null);
      setFlightAutoActive(false);
      setTrailPoints([]);
      setSimTimeS(0);
      return;
    }
    const cutAt = simTimeS;
    setCutTimeS(cutAt);
    setFlightAutoActive(true);
    const cutSample = sampleStringCutTrajectory({
      massKg,
      radiusM,
      speedMps,
      initialAngleDeg,
      direction,
      cutTimeS: cutAt,
      timeS: cutAt,
    });
    if (cutSample.isValid) {
      const evalRes = evaluateTangentTargetHit({
        radiusM,
        cutAngleDeg: cutSample.angleDeg,
        targetCenterM,
        targetRadiusM,
        direction,
        speedMps,
      });
      onRecordDataPoint?.({
        id: `m13-cut-${Date.now()}`,
        t: Number(cutAt.toFixed(2)),
        series: {
          speed: cutSample.speedMps,
          centripetalForce: 0,
          radius: radiusM,
        },
        note: `剪斷細繩 θ=${cutSample.angleDeg.toFixed(1)}° (${evalRes.isHit ? '命中靶心' : `誤差 ${evalRes.minDistanceM.toFixed(2)}m`})`,
      });
    }
  };

  const handleRecordCircularSnapshot = () => {
    if (!sample.isValid) return;
    onRecordDataPoint?.({
      id: `m13-circ-${Date.now()}`,
      t: Number(simTimeS.toFixed(2)),
      series: {
        speed: sample.speedMps,
        centripetalForce: sample.centripetalForceMagnitudeN,
        centripetalAccel: sample.centripetalAccelMagnitudeMps2,
        radius: radiusM,
      },
      note: sample.isCut
        ? `斷線飛出 (Fc=0 N, v=${sample.speedMps.toFixed(2)} m/s)`
        : `圓周取樣 r=${radiusM.toFixed(2)}m, θ=${sample.angleDeg.toFixed(0)}°`,
    });
  };

  const handleJumpAngle = (deg: number) => {
    setCutTimeS(null);
    setFlightAutoActive(false);
    setSimTimeS(0);
    setTrailPoints([]);
    setInitialAngleDeg(deg);
    onStopLocalPlay();
  };

  const handleTargetPreset = (presetId: string) => {
    const found = M13_CUT_TARGET_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedTargetId(found.id);
    setTargetCenterM({ ...found.centerM });
    setTargetRadiusM(found.radiusM);
  };

  const updateTargetFromPointer = (clientX: number, clientY: number) => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const svgX = ((clientX - rect.left) / rect.width) * SVG_W;
    const svgY = ((clientY - rect.top) / rect.height) * SVG_H;
    let worldX = (svgX - CX) / PX_PER_M;
    let worldY = (CY - svgY) / PX_PER_M;

    // 限制靶心在圓周軌道外側且在畫布邊界內
    worldX = clamp(worldX, -4.9, 4.9);
    worldY = clamp(worldY, -3.0, 3.0);
    const minDist = radiusM + targetRadiusM + 0.35;
    const dist = Math.hypot(worldX, worldY);
    if (dist < minDist) {
      const scale = dist > 1e-6 ? minDist / dist : 1;
      worldX = dist > 1e-6 ? worldX * scale : minDist;
      worldY = dist > 1e-6 ? worldY * scale : 0;
    }

    setSelectedTargetId('custom');
    setTargetCenterM({
      x: Number(worldX.toFixed(2)),
      y: Number(worldY.toFixed(2)),
    });
  };

  const handleTargetPointerDown = (e: ReactPointerEvent<SVGCircleElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingTarget(true);
    updateTargetFromPointer(e.clientX, e.clientY);
  };

  const handleTargetPointerMove = (e: ReactPointerEvent<SVGCircleElement>) => {
    if (!isDraggingTarget) return;
    updateTargetFromPointer(e.clientX, e.clientY);
  };

  const handleTargetPointerUp = (e: ReactPointerEvent<SVGCircleElement>) => {
    if (!isDraggingTarget) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDraggingTarget(false);
  };

  const ballSvg = toSvg(sample.positionM);
  const targetSvg = toSvg(targetCenterM);
  const cutSvg = sample.cutPositionM ? toSvg(sample.cutPositionM) : null;
  const mythSvg = sample.radialMythPositionM ? toSvg(sample.radialMythPositionM) : null;
  const radiusPx = radiusM * PX_PER_M;
  const targetRadiusPx = targetRadiusM * PX_PER_M;

  // 計算當前方向單位向量（供畫布渲染向量箭頭與 90° 直角標記）
  const angleRad = (sample.angleDeg * Math.PI) / 180;
  const dirSign = direction === 'cw' ? -1 : 1;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const uTanSvg = {
    x: -dirSign * sinA,
    y: -(dirSign * cosA),
  };
  const uRadInSvg = {
    x: -cosA,
    y: sinA,
  };

  const velArrowLen = clamp(34 + sample.speedMps * 9, 40, 90);
  const velTip = {
    x: ballSvg.x + uTanSvg.x * velArrowLen,
    y: ballSvg.y + uTanSvg.y * velArrowLen,
  };

  const fcArrowLen = sample.isCut
    ? 0
    : Math.min(radiusPx * 0.85, clamp(30 + sample.centripetalForceMagnitudeN * 2.5, 34, 86));
  const fcTip = {
    x: ballSvg.x + uRadInSvg.x * fcArrowLen,
    y: ballSvg.y + uRadInSvg.y * fcArrowLen,
  };

  const rightAngleSize = 13;
  const ra1 = {
    x: ballSvg.x + uTanSvg.x * rightAngleSize,
    y: ballSvg.y + uTanSvg.y * rightAngleSize,
  };
  const ra2 = {
    x: ra1.x + uRadInSvg.x * rightAngleSize,
    y: ra1.y + uRadInSvg.y * rightAngleSize,
  };
  const ra3 = {
    x: ballSvg.x + uRadInSvg.x * rightAngleSize,
    y: ballSvg.y + uRadInSvg.y * rightAngleSize,
  };

  const trailPath =
    trailPoints.length > 1
      ? trailPoints
          .map((pt, idx) => {
            const p = toSvg(pt);
            return `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  const formattedForce = formatPhysicalState(sample.centripetalForceState);
  const formattedAccel = formatPhysicalState(sample.accelState);
  const formattedAngle = formatPhysicalState(sample.angleState);

  return (
    <div
      data-testid="m13-sub1-circular"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2"
    >
      {/* 頂部精簡數據與主操作列 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-baseline gap-1.5 rounded-lg border border-teal-200 bg-teal-50/80 px-2.5 py-1">
            <span className="text-xs font-bold text-teal-800">v</span>
            <span
              data-testid="m13-sub1-speed-readout"
              className="font-mono text-lg font-extrabold text-teal-950 tabular-nums"
            >
              {sample.speedMps.toFixed(2)} m/s
            </span>
          </div>

          <div className="flex items-baseline gap-1.5 rounded-lg border border-rose-200 bg-rose-50/80 px-2.5 py-1">
            <span className="text-xs font-bold text-rose-800">Fc</span>
            <span
              data-testid="m13-sub1-force-readout"
              className="font-mono text-lg font-extrabold text-rose-950 tabular-nums"
            >
              {formattedForce.text}
            </span>
            <span className="hidden font-mono text-xs font-semibold text-rose-700 xl:inline">
              (ac {formattedAccel.text})
            </span>
          </div>

          <div className="hidden items-baseline gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 sm:flex">
            <span className="text-xs font-bold text-slate-600">∠(v,ac)</span>
            <span className="font-mono text-base font-extrabold text-slate-900 tabular-nums">
              {formattedAngle.text}
            </span>
          </div>

          <span
            data-testid="m13-sub1-phase-badge"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${
              sample.isCut
                ? hitEvaluation?.isHit
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-teal-200 bg-teal-50 text-teal-900'
            }`}
          >
            {sample.isCut ? (
              hitEvaluation?.isHit ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  <span>命中靶心！</span>
                </>
              ) : (
                <>
                  <Target className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                  <span>切線飛出 · 偏離 {hitEvaluation?.minDistanceM.toFixed(2) ?? '—'} m</span>
                </>
              )
            ) : (
              <span>v ⊥ Fc · 圓周運動</span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m13-sub1-play-toggle"
            aria-pressed={isPlaying}
            onClick={onToggleLocalPlay}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              isPlaying
                ? 'border-amber-500 bg-amber-50 text-amber-950'
                : 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
            }`}
          >
            {isPlaying ? (
              <>
                <Pause className="h-4 w-4" aria-hidden="true" />
                <span>暫停</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>旋轉</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="m13-sub1-step"
            onClick={() =>
              setSimTimeS((prev) => Number((prev + STEP_DT).toFixed(4)))
            }
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <StepForward className="h-4 w-4" aria-hidden="true" />
            <span>單步</span>
          </button>

          {/* 醒目「剪斷細繩」主按鈕 */}
          <button
            type="button"
            data-testid="m13-cut-string-btn"
            onClick={handleCutString}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-sm font-extrabold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 ${
              sample.isCut
                ? 'border-sky-700 bg-sky-700 text-white hover:bg-sky-800'
                : 'border-rose-700 bg-rose-600 text-white hover:bg-rose-700'
            }`}
          >
            {sample.isCut ? (
              <>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>重新繫繩</span>
              </>
            ) : (
              <>
                <Scissors className="h-4 w-4" aria-hidden="true" />
                <span>剪斷細繩！</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="m13-toggle-tangent-guide"
            aria-pressed={showTangentGuide}
            onClick={() => setShowTangentGuide((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              showTangentGuide
                ? 'border-teal-700 bg-teal-50 text-teal-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            <span>切線導引</span>
          </button>

          <button
            type="button"
            data-testid="m13-toggle-myth-overlay"
            aria-pressed={showMythOverlay}
            onClick={() => setShowMythOverlay((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 ${
              showMythOverlay
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>迷思對照</span>
          </button>

          <button
            type="button"
            data-testid="m13-sub1-target-drawer-btn"
            aria-expanded={showTargetPopover}
            onClick={() => setShowTargetPopover((v) => !v)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
              showTargetPopover
                ? 'border-amber-600 bg-amber-50 text-amber-950'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>靶心/角度</span>
          </button>

          <button
            type="button"
            data-testid="m13-sub1-record"
            onClick={handleRecordCircularSnapshot}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
          >
            <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
            <span>記錄</span>
          </button>
        </div>
      </div>

      {/* 全寬巨型俯視旋轉圓盤與切線飛出舞台 */}
      <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-300 bg-slate-50 shadow-sm">
        {/* 左上角精簡向量圖例 */}
        <div className="pointer-events-none absolute left-3 top-2.5 z-10 flex flex-wrap items-center gap-1.5 text-xs font-bold">
          <span className="inline-flex items-center gap-1 rounded-md border border-teal-300 bg-white/90 px-2 py-0.5 text-teal-900 shadow-sm">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-600" aria-hidden="true" />
            切線速度 v
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white/90 px-2 py-0.5 text-rose-900 shadow-sm">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-600" aria-hidden="true" />
            向心力 Fc
          </span>
        </div>

        {/* 右上角可收合「靶心與象限角度」浮動面板 */}
        {showTargetPopover ? (
          <div className="absolute right-3 top-2.5 z-20 w-72 rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-lg backdrop-blur">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-900">靶心預設與象限快跳</span>
              <button
                type="button"
                aria-label="關閉靶心面板"
                onClick={() => setShowTargetPopover(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                {M13_CUT_TARGET_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`m13-target-preset-${preset.id}`}
                    aria-pressed={selectedTargetId === preset.id}
                    onClick={() => handleTargetPreset(preset.id)}
                    className={`min-h-[44px] min-w-[44px] rounded-lg border px-1.5 py-1 text-xs font-bold transition-colors ${
                      selectedTargetId === preset.id
                        ? 'border-amber-600 bg-amber-100 text-amber-950'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-4 gap-1">
                {[0, 90, 180, 270].map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    data-testid={`m13-jump-deg-${deg}`}
                    onClick={() => handleJumpAngle(deg)}
                    className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-slate-50 px-1.5 font-mono text-xs font-bold text-slate-800 hover:bg-teal-50"
                  >
                    {deg}°
                  </button>
                ))}
              </div>
              {hitEvaluation?.idealCutAngleDeg !== null &&
              hitEvaluation?.idealCutAngleDeg !== undefined ? (
                <div className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-xs font-semibold text-slate-700">
                  理想斷線角 ≈ {hitEvaluation.idealCutAngleDeg.toFixed(1)}°
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full max-h-full select-none"
          role="img"
          aria-label="等速率圓周運動俯視旋轉圓盤與剪斷細繩切線飛出示意圖"
        >
          <defs>
            <marker
              id="m13-arrow-vel"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0d9488" />
            </marker>
            <marker
              id="m13-arrow-fc"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#e11d48" />
            </marker>
          </defs>

          {/* 背景格線與座標軸 */}
          <line
            x1={20}
            y1={CY}
            x2={SVG_W - 20}
            y2={CY}
            stroke="#cbd5e1"
            strokeWidth="1"
            strokeDasharray="4 4"
          />
          <line
            x1={CX}
            y1={16}
            x2={CX}
            y2={SVG_H - 16}
            stroke="#cbd5e1"
            strokeWidth="1"
            strokeDasharray="4 4"
          />
          <text x={SVG_W - 44} y={CY - 6} fontSize="11" fill="#64748b" fontWeight="600">
            0° (+x)
          </text>
          <text x={CX + 6} y={26} fontSize="11" fill="#64748b" fontWeight="600">
            90° (+y)
          </text>

          {/* 旋轉圓盤底座 */}
          <circle
            cx={CX}
            cy={CY}
            r={radiusPx + 18}
            fill="#f1f5f9"
            stroke="#94a3b8"
            strokeWidth="1.5"
          />
          <circle
            cx={CX}
            cy={CY}
            r={radiusPx}
            fill="#ffffff"
            stroke="#475569"
            strokeWidth="1.8"
            strokeDasharray="6 4"
          />

          {/* 圓盤角度參考線 */}
          <g
            transform={
              sample.isCut ? undefined : `rotate(${-sample.angleDeg} ${CX} ${CY})`
            }
          >
            <line
              x1={CX}
              y1={CY}
              x2={CX + radiusPx + 12}
              y2={CY}
              stroke="#e2e8f0"
              strokeWidth="1"
            />
            <line
              x1={CX}
              y1={CY - radiusPx - 12}
              x2={CX}
              y2={CY + radiusPx + 12}
              stroke="#e2e8f0"
              strokeWidth="1"
            />
          </g>

          {/* 圓心軸栓 */}
          <circle cx={CX} cy={CY} r={6} fill="#0f172a" />
          <text x={CX + 10} y={CY + 16} fontSize="11" fill="#334155" fontWeight="700">
            圓心 O
          </text>

          {/* 切線瞄準預覽線 */}
          {showTangentGuide && !sample.isCut ? (
            <line
              x1={ballSvg.x}
              y1={ballSvg.y}
              x2={ballSvg.x + uTanSvg.x * 260}
              y2={ballSvg.y + uTanSvg.y * 260}
              stroke="#0d9488"
              strokeWidth="1.5"
              strokeDasharray="5 5"
              opacity="0.55"
            />
          ) : null}

          {/* 圓外靶心（可拖曳定位） */}
          <g data-testid="m13-target-bullseye">
            <circle
              cx={targetSvg.x}
              cy={targetSvg.y}
              r={targetRadiusPx}
              fill={
                hitEvaluation?.isHit
                  ? 'rgba(16, 185, 129, 0.22)'
                  : 'rgba(245, 158, 11, 0.14)'
              }
              stroke={hitEvaluation?.isHit ? '#059669' : '#d97706'}
              strokeWidth="2.5"
            />
            <circle
              cx={targetSvg.x}
              cy={targetSvg.y}
              r={Math.max(7, targetRadiusPx * 0.42)}
              fill={hitEvaluation?.isHit ? '#10b981' : '#f59e0b'}
            />
            <circle cx={targetSvg.x} cy={targetSvg.y} r={3.5} fill="#ffffff" />
            <text
              x={targetSvg.x}
              y={targetSvg.y - targetRadiusPx - 6}
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill={hitEvaluation?.isHit ? '#065f46' : '#92400e'}
            >
              {hitEvaluation?.isHit ? '命中靶心！' : '靶心（可拖曳）'}
            </text>
            <circle
              cx={targetSvg.x}
              cy={targetSvg.y}
              r={Math.max(24, targetRadiusPx + 6, 23 / svgScale)}
              fill="transparent"
              className="cursor-grab active:cursor-grabbing"
              style={{ touchAction: 'none' }}
              onPointerDown={handleTargetPointerDown}
              onPointerMove={handleTargetPointerMove}
              onPointerUp={handleTargetPointerUp}
              onPointerCancel={handleTargetPointerUp}
            />
          </g>

          {/* 實際運動軌跡線 */}
          {trailPath ? (
            <path
              d={trailPath}
              fill="none"
              stroke={sample.isCut ? '#0d9488' : '#0284c7'}
              strokeWidth="2.5"
              opacity="0.7"
            />
          ) : null}

          {/* 剪斷後切線軌跡 vs 迷思對照 */}
          {sample.isCut && cutSvg ? (
            <>
              <line
                x1={cutSvg.x}
                y1={cutSvg.y}
                x2={ballSvg.x}
                y2={ballSvg.y}
                stroke="#0d9488"
                strokeWidth="3"
              />
              <circle
                cx={cutSvg.x}
                cy={cutSvg.y}
                r={5}
                fill="#f59e0b"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <text
                x={cutSvg.x + 8}
                y={cutSvg.y - 8}
                fontSize="11"
                fontWeight="700"
                fill="#b45309"
              >
                斷線點 ({sample.cutAngleDeg?.toFixed(0)}°)
              </text>

              {showMythOverlay && mythSvg ? (
                <g opacity="0.75">
                  <line
                    x1={cutSvg.x}
                    y1={cutSvg.y}
                    x2={mythSvg.x}
                    y2={mythSvg.y}
                    stroke="#e11d48"
                    strokeWidth="2"
                    strokeDasharray="4 4"
                  />
                  <circle
                    cx={mythSvg.x}
                    cy={mythSvg.y}
                    r={6}
                    fill="none"
                    stroke="#e11d48"
                    strokeWidth="1.8"
                    strokeDasharray="2 2"
                  />
                  <text
                    x={mythSvg.x + 8}
                    y={mythSvg.y + 4}
                    fontSize="10.5"
                    fontWeight="700"
                    fill="#be123c"
                  >
                    迷思：非沿半徑飛出
                  </text>
                </g>
              ) : null}
            </>
          ) : null}

          {/* 細繩 */}
          {!sample.isCut ? (
            <line
              x1={CX}
              y1={CY}
              x2={ballSvg.x}
              y2={ballSvg.y}
              stroke="#334155"
              strokeWidth="2.5"
            />
          ) : cutSvg ? (
            <line
              x1={CX}
              y1={CY}
              x2={CX + (cutSvg.x - CX) * 0.45}
              y2={CY + (cutSvg.y - CY) * 0.45}
              stroke="#94a3b8"
              strokeWidth="2"
              strokeDasharray="4 3"
            />
          ) : null}

          {/* 垂直 90° 標記 */}
          {!sample.isCut && sample.speedMps > 0 ? (
            <g>
              <polyline
                points={`${ra1.x.toFixed(1)},${ra1.y.toFixed(1)} ${ra2.x.toFixed(1)},${ra2.y.toFixed(1)} ${ra3.x.toFixed(1)},${ra3.y.toFixed(1)}`}
                fill="none"
                stroke="#0f172a"
                strokeWidth="1.8"
              />
              <text
                x={ra2.x + (uTanSvg.x + uRadInSvg.x) * 8}
                y={ra2.y + (uTanSvg.y + uRadInSvg.y) * 8 + 4}
                fontSize="10.5"
                fontWeight="800"
                fill="#0f172a"
                textAnchor="middle"
              >
                90°
              </text>
            </g>
          ) : null}

          {/* 切線速度向量 v */}
          {sample.speedMps > 0 ? (
            <g>
              <line
                x1={ballSvg.x}
                y1={ballSvg.y}
                x2={velTip.x}
                y2={velTip.y}
                stroke="#0d9488"
                strokeWidth="3.5"
                markerEnd="url(#m13-arrow-vel)"
              />
              <text
                x={velTip.x + uTanSvg.x * 14}
                y={velTip.y + uTanSvg.y * 14 + 4}
                textAnchor="middle"
                fontSize="12"
                fontWeight="800"
                fill="#0f766e"
              >
                v = {sample.speedMps.toFixed(1)} m/s
              </text>
            </g>
          ) : null}

          {/* 向心力向量 Fc */}
          {!sample.isCut && fcArrowLen > 0 ? (
            <g>
              <line
                x1={ballSvg.x}
                y1={ballSvg.y}
                x2={fcTip.x}
                y2={fcTip.y}
                stroke="#e11d48"
                strokeWidth="3.5"
                markerEnd="url(#m13-arrow-fc)"
              />
              <text
                x={fcTip.x + uRadInSvg.x * 16}
                y={fcTip.y + uRadInSvg.y * 16 + 4}
                textAnchor="middle"
                fontSize="11.5"
                fontWeight="800"
                fill="#be123c"
              >
                Fc = {sample.centripetalForceMagnitudeN.toFixed(2)} N
              </text>
            </g>
          ) : null}

          {/* 運動小球 */}
          <circle
            cx={ballSvg.x}
            cy={ballSvg.y}
            r={12}
            fill="#0284c7"
            stroke="#ffffff"
            strokeWidth="2.5"
          />
        </svg>
      </div>

      {/* 底部精簡單列參數控制塢 */}
      <div className="flex shrink-0 flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
        <label className="flex min-w-[140px] flex-1 items-center gap-2">
          <span className="shrink-0 text-xs font-bold text-slate-700">
            r <span className="font-mono text-teal-800">{radiusM.toFixed(2)}m</span>
          </span>
          <input
            type="range"
            data-testid="m13-sub1-radius-slider"
            min={0.8}
            max={2.0}
            step={0.1}
            value={radiusM}
            onChange={(e) => {
              setRadiusM(Number(e.target.value));
              setCutTimeS(null);
              setFlightAutoActive(false);
              setTrailPoints([]);
            }}
            className="min-h-[44px] w-full accent-teal-700"
          />
        </label>

        <label className="flex min-w-[140px] flex-1 items-center gap-2">
          <span className="shrink-0 text-xs font-bold text-slate-700">
            v <span className="font-mono text-teal-800">{speedMps.toFixed(1)}m/s</span>
          </span>
          <input
            type="range"
            data-testid="m13-sub1-speed-slider"
            min={1.0}
            max={5.0}
            step={0.2}
            value={speedMps}
            onChange={(e) => setSpeedMps(Number(e.target.value))}
            className="min-h-[44px] w-full accent-teal-700"
          />
        </label>

        <label className="flex min-w-[140px] flex-1 items-center gap-2">
          <span className="shrink-0 text-xs font-bold text-slate-700">
            m <span className="font-mono text-rose-800">{massKg.toFixed(2)}kg</span>
          </span>
          <input
            type="range"
            data-testid="m13-sub1-mass-slider"
            min={0.2}
            max={2.0}
            step={0.1}
            value={massKg}
            onChange={(e) => setMassKg(Number(e.target.value))}
            className="min-h-[44px] w-full accent-rose-600"
          />
        </label>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="m13-dir-ccw"
            aria-pressed={direction === 'ccw'}
            onClick={() => {
              setDirection('ccw');
              setCutTimeS(null);
              setFlightAutoActive(false);
              setTrailPoints([]);
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border px-2.5 text-xs font-bold ${
              direction === 'ccw'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>逆時針</span>
          </button>
          <button
            type="button"
            data-testid="m13-dir-cw"
            aria-pressed={direction === 'cw'}
            onClick={() => {
              setDirection('cw');
              setCutTimeS(null);
              setFlightAutoActive(false);
              setTrailPoints([]);
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border px-2.5 text-xs font-bold ${
              direction === 'cw'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>順時針</span>
          </button>
        </div>
      </div>
    </div>
  );
}
