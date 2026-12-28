import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookmarkPlus,
  Compass,
  Hand,
  ListChecks,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Trash2,
} from 'lucide-react';
import {
  formatPhysicalState,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M11_MOTION_PRESETS,
  analyzeManualTrail,
  buildSegmentedMotionPlan,
  sampleSegmentedMotionAtTime,
  type MotionSegmentInput,
  type SegmentedMotionPlan,
} from './m11Engine';

export type PositionInteractionMode = 'command' | 'drag';

export interface SubExpPositionObservation {
  interactionMode: PositionInteractionMode;
  initialPositionM: number;
  currentPositionM: number;
  pathLengthM: number;
  netDisplacementM: number;
  elapsedTimeS: number;
  averageSpeedMps: number | null;
  averageVelocityMps: number | null;
  hasTurnedBack: boolean;
}

export interface SubExpPositionDisplacementProps {
  playIntent: PlayIntentState;
  resetCounter: number;
  localPlayOverride: boolean | null;
  onToggleLocalPlay: () => void;
  onStopLocalPlay: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpPositionObservation) => void;
}

const TRACK_MIN_DEFAULT = -12;
const TRACK_MAX_DEFAULT = 12;
const SVG_W = 760;
const TRACK_PAD_X = 52;
const TRACK_RIGHT_X = SVG_W - TRACK_PAD_X;
const TRACK_SPAN_PX = TRACK_RIGHT_X - TRACK_PAD_X;
const SVG_H = 228;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatSigned(value: number, digits = 2): string {
  const clean = Math.abs(value) < 1e-9 ? 0 : value;
  const sign = clean > 0 ? '+' : '';
  return `${sign}${clean.toFixed(digits)}`;
}

function directionLabel(dx: number): string {
  if (Math.abs(dx) < 1e-6) return '原位 (0)';
  return dx > 0 ? '向東 (+)' : '向西 (-)';
}

export function SubExpPositionDisplacement({
  playIntent,
  resetCounter,
  localPlayOverride,
  onToggleLocalPlay,
  onStopLocalPlay,
  onRecordDataPoint,
  onObservationChange,
}: SubExpPositionDisplacementProps) {
  const [interactionMode, setInteractionMode] =
    useState<PositionInteractionMode>('command');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    M11_MOTION_PRESETS[0].id,
  );
  const [initialPositionM, setInitialPositionM] = useState<number>(
    M11_MOTION_PRESETS[0].initialPositionM,
  );
  const [segments, setSegments] = useState<MotionSegmentInput[]>(() =>
    M11_MOTION_PRESETS[0].segments.map((s) => ({ ...s })),
  );

  // 分段播放進度
  const [simTimeS, setSimTimeS] = useState<number>(0);

  // 手動拖曳模式狀態
  const [dragPositionsM, setDragPositionsM] = useState<number[]>([0]);
  const [dragElapsedS, setDragElapsedS] = useState<number>(0);
  const [snapHalfMeter, setSnapHalfMeter] = useState<boolean>(true);
  const [isDraggingCart, setIsDraggingCart] = useState<boolean>(false);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragClockRef = useRef<number | null>(null);
  const lastStepCounterRef = useRef<number>(playIntent.stepCounter);
  const lastResetCounterRef = useRef<number>(resetCounter);
  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);

  const isPlaying = localPlayOverride ?? playIntent.isPlaying;

  const plan: SegmentedMotionPlan = useMemo(
    () => buildSegmentedMotionPlan({ initialPositionM, segments }),
    [initialPositionM, segments],
  );

  const commandSample = useMemo(
    () => sampleSegmentedMotionAtTime(plan, simTimeS),
    [plan, simTimeS],
  );

  const manualAnalysis = useMemo(
    () =>
      analyzeManualTrail({
        positionsM: dragPositionsM,
        totalTimeS: dragElapsedS,
      }),
    [dragPositionsM, dragElapsedS],
  );

  // 根據所有軌跡位置動態展開數線視野（至少包含 -12 m ~ +12 m）
  const { trackMin, trackMax } = useMemo(() => {
    const coords: number[] = [TRACK_MIN_DEFAULT, TRACK_MAX_DEFAULT, initialPositionM];
    if (interactionMode === 'command' && plan.isValid) {
      for (const seg of plan.segments) {
        coords.push(seg.startPositionM, seg.endPositionM);
      }
    } else {
      for (const p of dragPositionsM) {
        coords.push(p);
      }
    }
    const minV = Math.floor(Math.min(...coords) / 2) * 2;
    const maxV = Math.ceil(Math.max(...coords) / 2) * 2;
    return {
      trackMin: Math.min(TRACK_MIN_DEFAULT, minV),
      trackMax: Math.max(TRACK_MAX_DEFAULT, maxV),
    };
  }, [interactionMode, initialPositionM, plan, dragPositionsM]);

  const xToSvg = (xM: number): number => {
    const span = trackMax - trackMin || 1;
    return TRACK_PAD_X + ((xM - trackMin) / span) * TRACK_SPAN_PX;
  };

  const clientXToTrackM = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const svgX = ((clientX - rect.left) / rect.width) * SVG_W;
    const ratio = clamp((svgX - TRACK_PAD_X) / TRACK_SPAN_PX, 0, 1);
    const raw = trackMin + ratio * (trackMax - trackMin);
    const stepped = snapHalfMeter ? Math.round(raw * 2) / 2 : Math.round(raw * 10) / 10;
    return clamp(stepped, trackMin, trackMax);
  };

  // 全域重設同步
  useEffect(() => {
    if (lastResetCounterRef.current !== resetCounter) {
      lastResetCounterRef.current = resetCounter;
      setSimTimeS(0);
      setDragPositionsM([initialPositionM]);
      setDragElapsedS(0);
      setIsDraggingCart(false);
    }
  }, [resetCounter, initialPositionM]);

  // 全域單步同步
  useEffect(() => {
    if (lastStepCounterRef.current !== playIntent.stepCounter) {
      lastStepCounterRef.current = playIntent.stepCounter;
      if (interactionMode === 'command' && plan.isValid) {
        setSimTimeS((prev) =>
          Math.min(plan.totalTimeS, Number((prev + 0.25 * playIntent.speed).toFixed(4))),
        );
      } else if (interactionMode === 'drag') {
        setDragElapsedS((prev) => Number((prev + 0.5).toFixed(2)));
      }
    }
  }, [playIntent.stepCounter, playIntent.speed, interactionMode, plan]);

  // 若已到達終點且使用者啟動播放，自動從 t = 0 重頭播放
  useEffect(() => {
    if (isPlaying && interactionMode === 'command' && plan.isValid) {
      setSimTimeS((prev) => (prev >= plan.totalTimeS - 1e-6 ? 0 : prev));
    }
  }, [isPlaying, interactionMode, plan.isValid, plan.totalTimeS]);

  // 播放動畫迴圈（分段指令模式）
  useEffect(() => {
    if (!isPlaying || interactionMode !== 'command' || !plan.isValid) {
      lastFrameTimeRef.current = null;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = (now: number) => {
      if (lastFrameTimeRef.current !== null) {
        const dt = ((now - lastFrameTimeRef.current) / 1000) * playIntent.speed;
        setSimTimeS((prev) => {
          const next = prev + dt;
          if (next >= plan.totalTimeS) {
            onStopLocalPlay();
            return plan.totalTimeS;
          }
          return next;
        });
      }
      lastFrameTimeRef.current = now;
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameTimeRef.current = null;
    };
  }, [isPlaying, interactionMode, plan.isValid, plan.totalTimeS, playIntent.speed, onStopLocalPlay]);

  // 目前顯示物理量彙整
  const activeMetrics = useMemo(() => {
    if (interactionMode === 'command' && commandSample) {
      return {
        startX: plan.initialPositionM,
        currentX: commandSample.positionM,
        pathLengthM: commandSample.cumulativePathLengthM,
        netDisplacementM: commandSample.displacementFromStartM,
        elapsedTimeS: commandSample.timeS,
        instVelocityMps: commandSample.instantaneousVelocityMps,
        averageSpeedMps: commandSample.averageSpeedMps,
        averageVelocityMps: commandSample.averageVelocityMps,
        pathLengthState: commandSample.pathLengthState,
        netDisplacementState: commandSample.netDisplacementState,
        averageSpeedState: commandSample.averageSpeedState,
        averageVelocityState: commandSample.averageVelocityState,
        hasTurnedBack: commandSample.hasTurnedBack,
      };
    }
    return {
      startX: manualAnalysis.initialPositionM,
      currentX: manualAnalysis.currentPositionM,
      pathLengthM: manualAnalysis.pathLengthM,
      netDisplacementM: manualAnalysis.netDisplacementM,
      elapsedTimeS: manualAnalysis.totalTimeS,
      instVelocityMps: 0,
      averageSpeedMps: manualAnalysis.averageSpeedMps,
      averageVelocityMps: manualAnalysis.averageVelocityMps,
      pathLengthState: manualAnalysis.pathLengthState,
      netDisplacementState: manualAnalysis.netDisplacementState,
      averageSpeedState: manualAnalysis.averageSpeedState,
      averageVelocityState: manualAnalysis.averageVelocityState,
      hasTurnedBack: manualAnalysis.hasTurnedBack,
    };
  }, [interactionMode, commandSample, plan.initialPositionM, manualAnalysis]);

  // 回報觀測狀態給 M11Module（預留任務檢核接線）
  useEffect(() => {
    onObservationChange?.({
      interactionMode,
      initialPositionM: activeMetrics.startX,
      currentPositionM: activeMetrics.currentX,
      pathLengthM: activeMetrics.pathLengthM,
      netDisplacementM: activeMetrics.netDisplacementM,
      elapsedTimeS: activeMetrics.elapsedTimeS,
      averageSpeedMps: activeMetrics.averageSpeedMps,
      averageVelocityMps: activeMetrics.averageVelocityMps,
      hasTurnedBack: activeMetrics.hasTurnedBack,
    });
  }, [onObservationChange, interactionMode, activeMetrics]);

  const applyPreset = (presetId: string) => {
    const found = M11_MOTION_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    onStopLocalPlay();
    setSelectedPresetId(found.id);
    setInitialPositionM(found.initialPositionM);
    setSegments(found.segments.map((s) => ({ ...s })));
    setSimTimeS(0);
  };

  const updateSegment = (
    idx: number,
    patch: Partial<{ direction: 'east' | 'west'; magnitudeM: number; durationS: number }>,
  ) => {
    onStopLocalPlay();
    setSelectedPresetId('custom');
    setSegments((prev) =>
      prev.map((seg, i) => {
        if (i !== idx) return seg;
        const currentDir: 'east' | 'west' = seg.displacementM < 0 ? 'west' : 'east';
        const currentMag = Math.abs(seg.displacementM);
        const dir = patch.direction ?? currentDir;
        const mag = patch.magnitudeM !== undefined ? Math.max(0, patch.magnitudeM) : currentMag;
        const dur = patch.durationS !== undefined ? Math.max(0.5, patch.durationS) : seg.durationS;
        return {
          ...seg,
          displacementM: dir === 'east' ? mag : -mag,
          durationS: dur,
        };
      }),
    );
    setSimTimeS(0);
  };

  const addSegment = () => {
    if (segments.length >= 4) return;
    onStopLocalPlay();
    setSelectedPresetId('custom');
    const lastDir = segments[segments.length - 1]?.displacementM ?? 1;
    setSegments((prev) => [
      ...prev,
      {
        id: `seg-${Date.now()}`,
        displacementM: lastDir >= 0 ? -4 : 4,
        durationS: 2,
        label: `第 ${prev.length + 1} 段`,
      },
    ]);
    setSimTimeS(0);
  };

  const removeSegment = (idx: number) => {
    if (segments.length <= 1) return;
    onStopLocalPlay();
    setSelectedPresetId('custom');
    setSegments((prev) => prev.filter((_, i) => i !== idx));
    setSimTimeS(0);
  };

  const commitDragPosition = (nextPosM: number, dtDeltaS: number) => {
    setDragPositionsM((prev) => {
      const last = prev[prev.length - 1];
      if (Math.abs(nextPosM - last) < 0.05) {
        return prev;
      }
      // 若同方向連續滑動，更新末端節點；若發生折返則保留轉折點
      if (prev.length >= 2) {
        const prevDelta = last - prev[prev.length - 2];
        const nextDelta = nextPosM - last;
        if (prevDelta * nextDelta >= 0) {
          return [...prev.slice(0, -1), nextPosM];
        }
      }
      return [...prev, nextPosM];
    });
    if (dtDeltaS > 0) {
      setDragElapsedS((prev) => Number((prev + dtDeltaS).toFixed(3)));
    }
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (interactionMode !== 'drag') return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 忽略合成事件 capture 限制
    }
    setIsDraggingCart(true);
    dragClockRef.current = performance.now();
    const posM = clientXToTrackM(e.clientX);
    commitDragPosition(posM, 0.25);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingCart || interactionMode !== 'drag') return;
    const now = performance.now();
    const dt =
      dragClockRef.current !== null
        ? Math.max(0, (now - dragClockRef.current) / 1000)
        : 0;
    dragClockRef.current = now;
    const posM = clientXToTrackM(e.clientX);
    commitDragPosition(posM, dt);
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingCart) return;
    setIsDraggingCart(false);
    dragClockRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // 忽略釋放失敗
    }
  };

  const nudgeDragCart = (deltaM: number) => {
    const current = dragPositionsM[dragPositionsM.length - 1] ?? 0;
    const next = clamp(Number((current + deltaM).toFixed(2)), trackMin, trackMax);
    commitDragPosition(next, 1.0);
  };

  const resetCurrentExperiment = () => {
    onStopLocalPlay();
    if (interactionMode === 'command') {
      setSimTimeS(0);
    } else {
      setDragPositionsM([initialPositionM]);
      setDragElapsedS(0);
    }
  };

  const handleRecordSnapshot = () => {
    onRecordDataPoint?.({
      id: `m11-pos-${Date.now()}`,
      t: Number(activeMetrics.elapsedTimeS.toFixed(2)),
      series: {
        position: physicalValue(activeMetrics.currentX, { unit: 'm', precision: 2 }),
        displacement: physicalValue(activeMetrics.netDisplacementM, {
          unit: 'm',
          precision: 2,
        }),
        pathLength: physicalValue(activeMetrics.pathLengthM, {
          unit: 'm',
          precision: 2,
        }),
        velocity: physicalValue(activeMetrics.averageVelocityMps ?? 0, {
          unit: 'm/s',
          precision: 2,
        }),
      },
      note:
        interactionMode === 'command'
          ? `折返指令快照 (路徑=${activeMetrics.pathLengthM.toFixed(1)}m, 位移=${formatSigned(activeMetrics.netDisplacementM, 1)}m)`
          : `手動拖曳快照 (路徑=${activeMetrics.pathLengthM.toFixed(1)}m, 位移=${formatSigned(activeMetrics.netDisplacementM, 1)}m)`,
    });
  };

  // 構建繪圖用的折線區段（僅繪製截至目前時刻之區段）
  const activePathLegs = useMemo(() => {
    if (interactionMode === 'command' && plan.isValid && commandSample) {
      const legs: Array<{
        x1: number;
        x2: number;
        dx: number;
        label: string;
        row: number;
      }> = [];
      for (let i = 0; i <= commandSample.activeSegmentIndex; i += 1) {
        const seg = plan.segments[i];
        const xEnd =
          i < commandSample.activeSegmentIndex
            ? seg.endPositionM
            : commandSample.positionM;
        const dx = xEnd - seg.startPositionM;
        legs.push({
          x1: seg.startPositionM,
          x2: xEnd,
          dx,
          label: `${seg.label} ${Math.abs(dx).toFixed(1)} m`,
          row: i % 2,
        });
      }
      return legs;
    }

    const legs: Array<{
      x1: number;
      x2: number;
      dx: number;
      label: string;
      row: number;
    }> = [];
    for (let i = 1; i < dragPositionsM.length; i += 1) {
      const x1 = dragPositionsM[i - 1];
      const x2 = dragPositionsM[i];
      const dx = x2 - x1;
      legs.push({
        x1,
        x2,
        dx,
        label: `第 ${i} 段 ${Math.abs(dx).toFixed(1)} m`,
        row: (i - 1) % 2,
      });
    }
    return legs;
  }, [interactionMode, plan, commandSample, dragPositionsM]);

  const ticks = useMemo(() => {
    const out: number[] = [];
    for (let x = trackMin; x <= trackMax; x += 2) {
      out.push(x);
    }
    return out;
  }, [trackMin, trackMax]);

  const avgSpeedDisplay = formatPhysicalState(activeMetrics.averageSpeedState);
  const avgVelDisplay = formatPhysicalState(activeMetrics.averageVelocityState);

  const startPx = xToSvg(activeMetrics.startX);
  const currPx = xToSvg(activeMetrics.currentX);
  const hasDisplacement = Math.abs(currPx - startPx) > 2;
  const [showSegmentDrawer, setShowSegmentDrawer] = useState(false);

  return (
    <div
      data-testid="m11-sub1-position"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2 text-slate-900"
    >
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div
          role="tablist"
          aria-label="數線小車控制方式"
          className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 p-0.5"
        >
          <button
            type="button"
            role="tab"
            data-testid="m11-pos-mode-command"
            aria-selected={interactionMode === 'command'}
            onClick={() => {
              onStopLocalPlay();
              setInteractionMode('command');
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
              interactionMode === 'command' ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <ListChecks className="h-4 w-4 shrink-0" aria-hidden="true" />
            分段折返
          </button>
          <button
            type="button"
            role="tab"
            data-testid="m11-pos-mode-drag"
            aria-selected={interactionMode === 'drag'}
            onClick={() => {
              onStopLocalPlay();
              setDragPositionsM([initialPositionM]);
              setDragElapsedS(0);
              setInteractionMode('drag');
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
              interactionMode === 'drag' ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Hand className="h-4 w-4 shrink-0" aria-hidden="true" />
            手動拖曳
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {interactionMode === 'command' ? (
            <>
              <button
                type="button"
                data-testid="m11-pos-play-btn"
                onClick={onToggleLocalPlay}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold whitespace-nowrap shadow-sm ${
                  isPlaying ? 'bg-amber-600 text-white hover:bg-amber-700' : 'bg-teal-700 text-white hover:bg-teal-800'
                }`}
              >
                {isPlaying ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                {isPlaying ? '暫停' : '模擬折返'}
              </button>
              <button
                type="button"
                data-testid="m11-pos-jump-end"
                onClick={() => {
                  onStopLocalPlay();
                  if (plan.isValid) setSimTimeS(plan.totalTimeS);
                }}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 whitespace-nowrap hover:bg-slate-100"
              >
                <SkipForward className="h-4 w-4 text-teal-700" aria-hidden="true" />
                終點
              </button>
            </>
          ) : null}

          <button
            type="button"
            aria-expanded={showSegmentDrawer}
            onClick={() => setShowSegmentDrawer((v) => !v)}
            className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
              showSegmentDrawer ? 'border-indigo-700 bg-indigo-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            {interactionMode === 'command' ? '分段編輯' : '軌跡紀錄'}
          </button>

          <button
            type="button"
            data-testid="m11-pos-reset-btn"
            onClick={resetCurrentExperiment}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 whitespace-nowrap hover:border-rose-300 hover:bg-rose-50 hover:text-rose-900"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            重設
          </button>

          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="m11-pos-record-btn"
              onClick={handleRecordSnapshot}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-900 whitespace-nowrap hover:bg-sky-100"
            >
              <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
              記錄
            </button>
          ) : null}
        </div>
      </div>

      {/* 超大 100% 寬主舞台：數線軌道 + 教室遠距大字讀數列 */}
      <div className="relative flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2.5 shadow-sm">
        <div className="shrink-0 mb-2 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
          <div className="flex flex-wrap items-baseline gap-3">
            <span data-testid="m11-card-position" className="flex items-center gap-1 font-mono text-lg font-extrabold text-slate-900 tabular-nums">
              <Compass className="h-4 w-4 text-teal-700" aria-hidden="true" />
              x = {formatSigned(activeMetrics.currentX, 2)} m
            </span>
            <span data-testid="m11-card-path-length" className="font-mono text-lg font-extrabold text-amber-800 tabular-nums">
              路徑長 s = {activeMetrics.pathLengthM.toFixed(2)} m
            </span>
            <span data-testid="m11-card-displacement" className="font-mono text-lg font-extrabold text-teal-800 tabular-nums">
              淨位移 Δx = {formatSigned(activeMetrics.netDisplacementM, 2)} m ({directionLabel(activeMetrics.netDisplacementM)})
            </span>
          </div>

          <div data-testid="m11-card-speed-velocity" className="flex flex-wrap items-center gap-2 font-mono text-sm font-extrabold tabular-nums">
            <span data-testid="m11-avg-speed" className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-900">
              速率 {avgSpeedDisplay.text}
            </span>
            <span data-testid="m11-avg-velocity" className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-0.5 text-teal-900">
              速度 {avgVelDisplay.text}
            </span>
          </div>
        </div>

        <div
          ref={trackRef}
          data-testid="m11-number-line-stage"
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
          onPointerCancel={handleTrackPointerUp}
          style={{ touchAction: interactionMode === 'drag' ? 'none' : 'auto' }}
          className={`relative flex flex-1 min-h-0 w-full items-center justify-center select-none rounded-xl border border-slate-200 lab-grid-light ${
            interactionMode === 'drag' ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
        >
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full max-h-full"
            role="img"
            aria-label="直線運動數線軌道與路徑位移對照圖"
          >
            <defs>
              <marker id="m11-disp-arrow-teal" markerWidth="8" markerHeight="8" refX="6.5" refY="4" orient="auto">
                <path d="M 0 0.8 L 7 4 L 0 7.2 z" fill="#0f766e" />
              </marker>
              <marker id="m11-leg-arrow-amber" markerWidth="7" markerHeight="7" refX="5.5" refY="3.5" orient="auto">
                <path d="M 0 0.8 L 6 3.5 L 0 6.2 z" fill="#d97706" />
              </marker>
            </defs>
            <text x={TRACK_PAD_X} y={22} textAnchor="start" fontSize="12" fontWeight="700" fill="#475569">← 西 (-)</text>
            <text x={TRACK_RIGHT_X} y={22} textAnchor="end" fontSize="12" fontWeight="700" fill="#475569">東 (+) →</text>
            <line x1={TRACK_PAD_X - 16} y1={70} x2={TRACK_RIGHT_X + 16} y2={70} stroke="#334155" strokeWidth={2.5} />
            {ticks.map((tVal) => {
              const px = xToSvg(tVal);
              const isOrigin = tVal === 0;
              return (
                <g key={tVal}>
                  <line x1={px} y1={isOrigin ? 58 : 63} x2={px} y2={isOrigin ? 82 : 77} stroke={isOrigin ? '#0f172a' : '#64748b'} strokeWidth={isOrigin ? 2.2 : 1.2} />
                  <text x={px} y={94} textAnchor="middle" fontSize={isOrigin ? 11.5 : 10.5} fontWeight={isOrigin ? 800 : 600} fontFamily="ui-monospace, monospace" fill={isOrigin ? '#0f172a' : '#475569'}>
                    {tVal === 0 ? '0(O)' : tVal > 0 ? `+${tVal}` : String(tVal)}
                  </text>
                </g>
              );
            })}
            <line x1={startPx} y1={36} x2={startPx} y2={198} stroke="#64748b" strokeWidth={1.3} strokeDasharray="4 3" />
            <circle cx={startPx} cy={70} r={5} fill="#ffffff" stroke="#0f172a" strokeWidth={2} />
            <text x={startPx} y={32} textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
              起點 x₀={activeMetrics.startX.toFixed(1)}m
            </text>
            <line x1={currPx} y1={70} x2={currPx} y2={198} stroke="#0f766e" strokeWidth={1.2} strokeDasharray="3 3" opacity={0.7} />
            <g data-testid="m11-cart-marker" transform={`translate(${currPx}, 55)`}>
              <rect x={-20} y={-13} width={40} height={22} rx={6} fill="#0f766e" stroke="#0f172a" strokeWidth={1.6} />
              <circle cx={-10} cy={12} r={4.5} fill="#1e293b" stroke="#cbd5e1" strokeWidth={1.2} />
              <circle cx={10} cy={12} r={4.5} fill="#1e293b" stroke="#cbd5e1" strokeWidth={1.2} />
              <text x={0} y={2} textAnchor="middle" fontSize="10" fontWeight="700" fill="#ffffff" fontFamily="ui-monospace, monospace">
                {activeMetrics.currentX.toFixed(1)}m
              </text>
            </g>
            <text x={14} y={128} fontSize="10.5" fontWeight="700" fill="#b45309">路徑軌跡</text>
            {activePathLegs.map((leg, idx) => {
              const p1 = xToSvg(leg.x1);
              const p2 = xToSvg(leg.x2);
              const yLine = 122 + leg.row * 22;
              const spanPx = Math.abs(p2 - p1);
              const mid = clamp(0.5 * (p1 + p2), TRACK_PAD_X + 28, TRACK_RIGHT_X - 28);
              const shortLabel = `${Math.abs(leg.dx).toFixed(1)}m`;
              return (
                <g key={`leg-${idx}`}>
                  {spanPx >= 8 ? (
                    <line x1={p1} y1={yLine} x2={p2} y2={yLine} stroke="#d97706" strokeWidth={3.2} markerEnd="url(#m11-leg-arrow-amber)" />
                  ) : (
                    <circle cx={p1} cy={yLine} r={3.5} fill="#d97706" />
                  )}
                  {spanPx >= 18 ? (
                    <text x={mid} y={yLine - 6} textAnchor="middle" fontSize="10" fontWeight="700" fill="#92400e">
                      {spanPx >= 64 ? leg.label : shortLabel}
                    </text>
                  ) : null}
                </g>
              );
            })}
            <text x={14} y={186} fontSize="10.5" fontWeight="700" fill="#0f766e">淨位移 Δx</text>
            {hasDisplacement ? (
              (() => {
                const pillCenter = clamp(0.5 * (startPx + currPx), TRACK_PAD_X + 54, TRACK_RIGHT_X - 54);
                return (
                  <g data-testid="m11-displacement-vector">
                    <line x1={startPx} y1={182} x2={currPx} y2={182} stroke="#0f766e" strokeWidth={4} markerEnd="url(#m11-disp-arrow-teal)" />
                    <rect x={pillCenter - 52} y={190} width={104} height={18} rx={4} fill="#ccfbf1" stroke="#0f766e" strokeWidth={1} />
                    <text x={pillCenter} y={202.5} textAnchor="middle" fontSize="10.5" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#134e4a">
                      Δx = {formatSigned(activeMetrics.netDisplacementM, 1)} m
                    </text>
                  </g>
                );
              })()
            ) : (
              <text x={clamp(startPx, TRACK_PAD_X + 86, TRACK_RIGHT_X - 86)} y={186} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f766e">
                Δx = 0.0 m（起點與終點重合）
              </text>
            )}
          </svg>

          {interactionMode === 'drag' ? (
            <div
              data-testid="m11-cart-drag-handle"
              role="slider"
              tabIndex={0}
              aria-label="拖曳小車沿數線移動"
              aria-valuemin={trackMin}
              aria-valuemax={trackMax}
              aria-valuenow={activeMetrics.currentX}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  nudgeDragCart(snapHalfMeter ? 0.5 : 1);
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  nudgeDragCart(snapHalfMeter ? -0.5 : -1);
                }
              }}
              style={{
                left: `calc(${(currPx / SVG_W) * 100}% - 28px)`,
                top: '16%',
                width: '56px',
                height: '56px',
                touchAction: 'none',
              }}
              className="absolute flex items-center justify-center rounded-full border-2 border-dashed border-teal-700/70 bg-teal-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
              title="按住左右拖曳小車位置"
            >
              <ArrowLeftRight className="h-4 w-4 text-teal-800 opacity-80" aria-hidden="true" />
            </div>
          ) : null}
        </div>

        {/* 右上可收合分段編輯／軌跡紀錄抽屜 */}
        {showSegmentDrawer && (
          <div className="absolute right-3 top-14 z-20 max-h-[82%] w-[min(440px,calc(100%-24px))] overflow-y-auto rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur">
            {interactionMode === 'command' ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="flex min-h-[44px] items-center gap-1.5 font-bold text-slate-700">
                    <span>起點 x₀</span>
                    <input
                      type="range"
                      data-testid="m11-start-pos-slider"
                      min={-10}
                      max={10}
                      step={1}
                      value={initialPositionM}
                      onChange={(e) => {
                        onStopLocalPlay();
                        setSelectedPresetId('custom');
                        setInitialPositionM(Number(e.target.value));
                        setSimTimeS(0);
                      }}
                      className="h-11 w-24 cursor-pointer accent-teal-700"
                    />
                    <span className="font-mono font-bold text-slate-900">{formatSigned(initialPositionM, 0)} m</span>
                  </label>
                  {segments.length < 4 ? (
                    <button
                      type="button"
                      data-testid="m11-add-segment-btn"
                      onClick={addSegment}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-teal-700 bg-white px-2.5 text-xs font-bold text-teal-900 hover:bg-teal-50"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      新增
                    </button>
                  ) : null}
                </div>
                {segments.map((seg, idx) => {
                  const dir: 'east' | 'west' = seg.displacementM < 0 ? 'west' : 'east';
                  const mag = Math.abs(seg.displacementM);
                  return (
                    <div key={seg.id} data-testid={`m11-segment-row-${idx}`} className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs">
                      <span className="font-bold text-slate-800">#{idx + 1}</span>
                      <button
                        type="button"
                        data-testid={`m11-seg-dir-${idx}`}
                        onClick={() => updateSegment(idx, { direction: dir === 'east' ? 'west' : 'east' })}
                        className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-bold ${
                          dir === 'east' ? 'border-teal-700 bg-teal-700 text-white' : 'border-rose-700 bg-rose-700 text-white'
                        }`}
                      >
                        {dir === 'east' ? '東(+)' : '西(-)'}
                      </button>
                      <label className="flex min-h-[44px] items-center gap-1 font-semibold">
                        <input
                          type="number"
                          data-testid={`m11-seg-dist-${idx}`}
                          min={0}
                          max={20}
                          step={1}
                          value={mag}
                          onChange={(e) => updateSegment(idx, { magnitudeM: clamp(Number(e.target.value) || 0, 0, 20) })}
                          className="min-h-[44px] w-14 rounded-lg border border-slate-300 bg-white px-1 text-center font-mono font-bold"
                        />
                        m
                      </label>
                      <label className="flex min-h-[44px] items-center gap-1 font-semibold">
                        <input
                          type="number"
                          data-testid={`m11-seg-dur-${idx}`}
                          min={1}
                          max={20}
                          step={0.5}
                          value={seg.durationS}
                          onChange={(e) => updateSegment(idx, { durationS: clamp(Number(e.target.value) || 1, 0.5, 20) })}
                          className="min-h-[44px] w-14 rounded-lg border border-slate-300 bg-white px-1 text-center font-mono font-bold"
                        />
                        s
                      </label>
                      {segments.length > 1 ? (
                        <button
                          type="button"
                          data-testid={`m11-seg-remove-${idx}`}
                          aria-label={`刪除第 ${idx + 1} 段`}
                          onClick={() => removeSegment(idx)}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                <div className="font-bold text-slate-900">手動拖曳軌跡記錄</div>
                {activePathLegs.length === 0 ? (
                  <div className="text-slate-500">尚無移動分段，請拖曳小車開始記錄。</div>
                ) : (
                  <ul className="space-y-1 font-mono text-[11px]">
                    {activePathLegs.map((leg, idx) => (
                      <li key={idx} className="flex items-center justify-between text-slate-800">
                        <span>{leg.label}</span>
                        <span className="font-bold text-teal-800">{leg.x1.toFixed(1)} m → {leg.x2.toFixed(1)} m</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 精簡底部操作列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
        {interactionMode === 'command' ? (
          <>
            <div className="flex flex-wrap items-center gap-1">
              {M11_MOTION_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`m11-preset-${preset.id}`}
                  aria-pressed={selectedPresetId === preset.id}
                  onClick={() => applyPreset(preset.id)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                    selectedPresetId === preset.id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {preset.title}
                </button>
              ))}
            </div>
            {plan.isValid && (
              <label className="flex flex-1 min-w-[220px] items-center gap-2 text-xs font-bold text-slate-700">
                <span className="shrink-0">t</span>
                <input
                  type="range"
                  data-testid="m11-pos-time-slider"
                  min={0}
                  max={plan.totalTimeS}
                  step={0.05}
                  value={simTimeS}
                  onChange={(e) => {
                    onStopLocalPlay();
                    setSimTimeS(Number(e.target.value));
                  }}
                  className="h-11 flex-1 cursor-pointer accent-teal-700"
                  aria-label="調整折返運動時間進度"
                />
                <span className="w-24 shrink-0 text-right font-mono font-extrabold text-slate-900 tabular-nums">
                  {simTimeS.toFixed(2)}/{plan.totalTimeS.toFixed(1)}s
                </span>
              </label>
            )}
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button type="button" data-testid="m11-pos-nudge-west" onClick={() => nudgeDragCart(-1)} className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-xl border border-slate-300 bg-white px-3 font-bold text-slate-800 hover:bg-slate-100">
                ← 向西 1 m
              </button>
              <button type="button" data-testid="m11-pos-nudge-east" onClick={() => nudgeDragCart(1)} className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-xl border border-slate-300 bg-white px-3 font-bold text-slate-800 hover:bg-slate-100">
                向東 1 m →
              </button>
              <button
                type="button"
                data-testid="m11-pos-snap-toggle"
                aria-pressed={snapHalfMeter}
                onClick={() => setSnapHalfMeter((prev) => !prev)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center rounded-xl border px-3 font-bold ${
                  snapHalfMeter ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {snapHalfMeter ? '吸附 0.5 m' : '自由 0.1 m'}
              </button>
            </div>
            <span className="font-mono text-xs font-bold text-slate-700 tabular-nums">
              {activeMetrics.hasTurnedBack ? '已折返' : '未折返'} · Δt = {activeMetrics.elapsedTimeS.toFixed(2)} s
            </span>
          </>
        )}
      </div>
    </div>
  );
}
