import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  BookmarkPlus,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Wind,
} from 'lucide-react';
import {
  formatPhysicalState,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  STANDARD_GRAVITY_MPS2,
  createInitialFreeFallState,
  simulateFreeFallTrajectory,
  stepFreeFallState,
  type FreeFallBodyState,
  type FreeFallConfig,
  type FreeFallEnvironment,
} from './m11Engine';

export interface SubExpFreeFallObservation {
  environment: FreeFallEnvironment;
  dropHeightM: number;
  elapsedTimeS: number;
  ironVelocityMps: number;
  featherVelocityMps: number;
  ironLanded: boolean;
  featherLanded: boolean;
  ironImpactTimeS: number | null;
  featherImpactTimeS: number | null;
}

export interface SubExpFreeFallProps {
  playIntent: PlayIntentState;
  resetCounter: number;
  localPlayOverride: boolean | null;
  onToggleLocalPlay: () => void;
  onStopLocalPlay: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpFreeFallObservation) => void;
}

const IRON_MASS_KG = 2.0;
const IRON_DRAG_K = 0.002;
const FEATHER_MASS_KG = 0.002;
const FEATHER_DRAG_K = 0.0049; // v_t = sqrt(0.002 * 9.8 / 0.0049) = 2.00 m/s

const TUBE_SVG_W = 320;
const TUBE_SVG_H = 246;
const TUBE_TOP_Y = 28;
const TUBE_BOTTOM_Y = 216;
const TUBE_SPAN_PX = TUBE_BOTTOM_Y - TUBE_TOP_Y;

const CHART_SVG_W = 420;
const CHART_SVG_H = 196;
const CHART_LEFT = 46;
const CHART_RIGHT = CHART_SVG_W - 22;
const CHART_TOP = 18;
const CHART_BOTTOM = CHART_SVG_H - 36;
const CHART_W = CHART_RIGHT - CHART_LEFT;
const CHART_H = CHART_BOTTOM - CHART_TOP;

function cleanZero(v: number): number {
  return Math.abs(v) < 1e-9 ? 0 : v;
}

export function SubExpFreeFall({
  playIntent,
  resetCounter,
  localPlayOverride,
  onToggleLocalPlay,
  onStopLocalPlay,
  onRecordDataPoint,
  onObservationChange,
}: SubExpFreeFallProps) {
  const [environment, setEnvironment] =
    useState<FreeFallEnvironment>('vacuum');
  const [dropHeightM, setDropHeightM] = useState<number>(20);

  const ironConfig = useMemo<FreeFallConfig>(
    () => ({
      environment,
      massKg: IRON_MASS_KG,
      gravityMps2: STANDARD_GRAVITY_MPS2,
      dragFactorKgPerM: IRON_DRAG_K,
      dropHeightM,
    }),
    [environment, dropHeightM],
  );

  const featherConfig = useMemo<FreeFallConfig>(
    () => ({
      environment,
      massKg: FEATHER_MASS_KG,
      gravityMps2: STANDARD_GRAVITY_MPS2,
      dragFactorKgPerM: FEATHER_DRAG_K,
      dropHeightM,
    }),
    [environment, dropHeightM],
  );

  const [ironState, setIronState] = useState<FreeFallBodyState>(() =>
    createInitialFreeFallState(ironConfig),
  );
  const [featherState, setFeatherState] = useState<FreeFallBodyState>(() =>
    createInitialFreeFallState(featherConfig),
  );
  const [tracePoints, setTracePoints] = useState<
    Array<{ t: number; vIron: number; vFeather: number }>
  >([{ t: 0, vIron: 0, vFeather: 0 }]);

  // 預先模擬完整參考軌跡以確立圖表座標軸與直達落地參考線
  const referenceTrajectories = useMemo(() => {
    const dtS = 0.05;
    const maxSteps = 500;
    const ironTraj = simulateFreeFallTrajectory({
      config: ironConfig,
      dtS,
      steps: maxSteps,
    });
    const featherTraj = simulateFreeFallTrajectory({
      config: featherConfig,
      dtS,
      steps: maxSteps,
    });
    const ironEnd = ironTraj.states[ironTraj.states.length - 1];
    const featherEnd = featherTraj.states[featherTraj.states.length - 1];
    const maxT = Math.max(
      2.5,
      ironEnd?.impactTimeS ?? ironEnd?.timeS ?? 2.5,
      featherEnd?.impactTimeS ?? featherEnd?.timeS ?? 2.5,
    );
    const maxV = Math.max(
      5,
      ...ironTraj.samples.map((s) => s.v),
      ...featherTraj.samples.map((s) => s.v),
      ironEnd?.impactVelocityMps ?? 0,
      featherEnd?.impactVelocityMps ?? 0,
    );
    return {
      ironTraj,
      featherTraj,
      ironEnd,
      featherEnd,
      maxT: Math.ceil(maxT * 1.05),
      maxV: Math.ceil(maxV / 5) * 5,
    };
  }, [ironConfig, featherConfig]);

  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const lastStepCounterRef = useRef<number>(playIntent.stepCounter);
  const lastResetCounterRef = useRef<number>(resetCounter);

  const isPlaying = localPlayOverride ?? playIntent.isPlaying;
  const bothLanded = ironState.hasLanded && featherState.hasLanded;

  const resetBodies = () => {
    const initIron = createInitialFreeFallState(ironConfig);
    const initFeather = createInitialFreeFallState(featherConfig);
    setIronState(initIron);
    setFeatherState(initFeather);
    setTracePoints([{ t: 0, vIron: 0, vFeather: 0 }]);
  };

  // 環境或釋放高度改變時重置至釋放起點待命
  useEffect(() => {
    onStopLocalPlay();
    resetBodies();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ironConfig, featherConfig]);

  // 全域重設同步
  useEffect(() => {
    if (lastResetCounterRef.current !== resetCounter) {
      lastResetCounterRef.current = resetCounter;
      resetBodies();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetCounter]);

  const advanceSimulation = (dtS: number) => {
    setIronState((prevIron) => {
      const nextIron = prevIron.hasLanded
        ? prevIron
        : stepFreeFallState(prevIron, ironConfig, dtS);
      setFeatherState((prevFeather) => {
        const nextFeather = prevFeather.hasLanded
          ? prevFeather
          : stepFreeFallState(prevFeather, featherConfig, dtS);

        setTracePoints((prevTrace) => {
          const nextT = Math.max(nextIron.timeS, nextFeather.timeS);
          const vIronPlot = nextIron.hasLanded
            ? (nextIron.impactVelocityMps ?? 0)
            : nextIron.velocityMps;
          const vFeatherPlot = nextFeather.hasLanded
            ? (nextFeather.impactVelocityMps ?? 0)
            : nextFeather.velocityMps;
          const last = prevTrace[prevTrace.length - 1];
          if (last && Math.abs(nextT - last.t) < 0.02) {
            return prevTrace;
          }
          return [
            ...prevTrace.slice(-300),
            {
              t: nextT,
              vIron: cleanZero(vIronPlot),
              vFeather: cleanZero(vFeatherPlot),
            },
          ];
        });

        if (nextIron.hasLanded && nextFeather.hasLanded) {
          onStopLocalPlay();
        }
        return nextFeather;
      });
      return nextIron;
    });
  };

  // 全域單步同步
  useEffect(() => {
    if (lastStepCounterRef.current !== playIntent.stepCounter) {
      lastStepCounterRef.current = playIntent.stepCounter;
      if (!bothLanded) {
        advanceSimulation(0.2 * playIntent.speed);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playIntent.stepCounter, playIntent.speed]);

  // 若皆已落地且使用者重新按下播放，自動重頭釋放
  useEffect(() => {
    if (isPlaying && bothLanded) {
      resetBodies();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);

  // 動畫迴圈
  useEffect(() => {
    if (!isPlaying || bothLanded) {
      lastFrameRef.current = null;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = (now: number) => {
      if (lastFrameRef.current !== null) {
        const rawDt = Math.min(0.05, (now - lastFrameRef.current) / 1000);
        const dt = rawDt * playIntent.speed;
        if (dt > 0) {
          advanceSimulation(dt);
        }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, bothLanded, playIntent.speed, ironConfig, featherConfig]);

  // 回報觀測狀態
  useEffect(() => {
    onObservationChange?.({
      environment,
      dropHeightM,
      elapsedTimeS: Math.max(ironState.timeS, featherState.timeS),
      ironVelocityMps: ironState.velocityMps,
      featherVelocityMps: featherState.velocityMps,
      ironLanded: ironState.hasLanded,
      featherLanded: featherState.hasLanded,
      ironImpactTimeS: ironState.impactTimeS,
      featherImpactTimeS: featherState.impactTimeS,
    });
  }, [
    onObservationChange,
    environment,
    dropHeightM,
    ironState,
    featherState,
  ]);

  const handleJumpToComplete = () => {
    onStopLocalPlay();
    const endIron = referenceTrajectories.ironEnd;
    const endFeather = referenceTrajectories.featherEnd;
    if (endIron) setIronState(endIron);
    if (endFeather) setFeatherState(endFeather);

    // 依預模擬狀態建立同步時間軸曲線（落地點保留撞地瞬時速率避免曲線垂直歸零）
    const iStates = referenceTrajectories.ironTraj.states;
    const fStates = referenceTrajectories.featherTraj.states;
    const len = Math.max(iStates.length, fStates.length);
    const merged: Array<{ t: number; vIron: number; vFeather: number }> = [];
    for (let idx = 0; idx < len; idx += 1) {
      const iSt = iStates[Math.min(idx, iStates.length - 1)];
      const fSt = fStates[Math.min(idx, fStates.length - 1)];
      const t =
        fStates[idx]?.impactTimeS ??
        fStates[idx]?.timeS ??
        iStates[idx]?.impactTimeS ??
        iStates[idx]?.timeS ??
        0;
      const vI = iSt?.hasLanded
        ? (iSt.impactVelocityMps ?? 0)
        : (iSt?.velocityMps ?? 0);
      const vF = fSt?.hasLanded
        ? (fSt.impactVelocityMps ?? 0)
        : (fSt?.velocityMps ?? 0);
      merged.push({ t, vIron: cleanZero(vI), vFeather: cleanZero(vF) });
    }
    setTracePoints(merged);
  };

  const handleRecordSnapshot = () => {
    const t = Math.max(ironState.timeS, featherState.timeS);
    onRecordDataPoint?.({
      id: `m11-fall-${Date.now()}`,
      t: Number(t.toFixed(2)),
      series: {
        vIron: physicalValue(
          ironState.hasLanded
            ? (ironState.impactVelocityMps ?? 0)
            : ironState.velocityMps,
          { unit: 'm/s', precision: 2 },
        ),
        vFeather: physicalValue(
          featherState.hasLanded
            ? (featherState.impactVelocityMps ?? 0)
            : featherState.velocityMps,
          { unit: 'm/s', precision: 2 },
        ),
      },
      note:
        environment === 'vacuum'
          ? `真空環境 (${dropHeightM} m)`
          : `大氣環境 (${dropHeightM} m)`,
    });
  };

  const ironTermFormatted = formatPhysicalState(ironState.terminalVelocityState);
  const featherTermFormatted = formatPhysicalState(
    featherState.terminalVelocityState,
  );

  const distToTubeY = (fallDistM: number): number => {
    const ratio = Math.max(0, Math.min(1, fallDistM / dropHeightM));
    return TUBE_TOP_Y + ratio * TUBE_SPAN_PX;
  };

  const ironY = distToTubeY(ironState.fallDistanceM);
  const featherY = distToTubeY(featherState.fallDistanceM);

  const tToChartX = (t: number): number =>
    CHART_LEFT + (t / (referenceTrajectories.maxT || 1)) * CHART_W;
  const vToChartY = (v: number): number =>
    CHART_BOTTOM - (v / (referenceTrajectories.maxV || 1)) * CHART_H;

  const ironCurvePath = useMemo(() => {
    const endT = ironState.impactTimeS ?? ironState.timeS;
    const pts = tracePoints.filter((p) => p.t <= endT + 1e-6);
    if (ironState.hasLanded && ironState.impactTimeS !== null) {
      const last = pts[pts.length - 1];
      if (!last || Math.abs(last.t - ironState.impactTimeS) > 1e-4) {
        pts.push({
          t: ironState.impactTimeS,
          vIron: ironState.impactVelocityMps ?? 0,
          vFeather: last?.vFeather ?? 0,
        });
      }
    }
    if (pts.length === 0) return '';
    return pts
      .map(
        (p, idx) =>
          `${idx === 0 ? 'M' : 'L'} ${tToChartX(p.t).toFixed(2)} ${vToChartY(p.vIron).toFixed(2)}`,
      )
      .join(' ');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracePoints, ironState.hasLanded, ironState.impactTimeS, ironState.impactVelocityMps, ironState.timeS, referenceTrajectories]);

  const featherCurvePath = useMemo(() => {
    const endT = featherState.impactTimeS ?? featherState.timeS;
    const pts = tracePoints.filter((p) => p.t <= endT + 1e-6);
    if (featherState.hasLanded && featherState.impactTimeS !== null) {
      const last = pts[pts.length - 1];
      if (!last || Math.abs(last.t - featherState.impactTimeS) > 1e-4) {
        pts.push({
          t: featherState.impactTimeS,
          vIron: last?.vIron ?? 0,
          vFeather: featherState.impactVelocityMps ?? 0,
        });
      }
    }
    if (pts.length === 0) return '';
    return pts
      .map(
        (p, idx) =>
          `${idx === 0 ? 'M' : 'L'} ${tToChartX(p.t).toFixed(2)} ${vToChartY(p.vFeather).toFixed(2)}`,
      )
      .join(' ');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracePoints, featherState.hasLanded, featherState.impactTimeS, featherState.impactVelocityMps, featherState.timeS, referenceTrajectories]);

  const ironActiveT = ironState.impactTimeS ?? ironState.timeS;
  const ironActiveV = ironState.hasLanded
    ? (ironState.impactVelocityMps ?? 0)
    : ironState.velocityMps;
  const featherActiveT = featherState.impactTimeS ?? featherState.timeS;
  const featherActiveV = featherState.hasLanded
    ? (featherState.impactVelocityMps ?? 0)
    : featherState.velocityMps;

  return (
    <div
      data-testid="m11-sub4-freefall"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2 text-slate-900"
    >
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m11-sub4-env-vacuum"
            aria-pressed={environment === 'vacuum'}
            onClick={() => setEnvironment('vacuum')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap ${
              environment === 'vacuum' ? 'border-indigo-700 bg-indigo-700 text-white shadow-sm' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
            <span>真空 (g = 9.8)</span>
          </button>
          <button
            type="button"
            data-testid="m11-sub4-env-air"
            aria-pressed={environment === 'air'}
            onClick={() => setEnvironment('air')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap ${
              environment === 'air' ? 'border-teal-700 bg-teal-700 text-white shadow-sm' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Wind className="h-4 w-4" aria-hidden="true" />
            <span>大氣 (含空氣阻力)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m11-sub4-play-btn"
            aria-pressed={isPlaying}
            onClick={onToggleLocalPlay}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white shadow-sm ${
              isPlaying ? 'bg-amber-600 hover:bg-amber-700' : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {isPlaying ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
            <span>{isPlaying ? '暫停' : bothLanded ? '重放' : '同時釋放'}</span>
          </button>
          <button
            type="button"
            data-testid="m11-sub4-jump-end"
            onClick={handleJumpToComplete}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
            <span>直達落地</span>
          </button>
          <button
            type="button"
            data-testid="m11-sub4-reset-btn"
            onClick={() => {
              onStopLocalPlay();
              resetBodies();
            }}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>重置</span>
          </button>
          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="m11-sub4-record-btn"
              onClick={handleRecordSnapshot}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
            >
              <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
              <span>記錄</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 超大雙聯主舞台：左落體管 + 右 v-t 曲線 */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 lg:grid-cols-12">
        <div
          data-testid="m11-sub4-tube-stage"
          className="flex min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm lg:col-span-5"
        >
          <div className="shrink-0 mb-1.5 flex items-center justify-between border-b border-slate-100 pb-1 text-xs font-bold">
            <span className="text-base font-extrabold text-slate-900">落體實驗管</span>
            <span
              data-testid="m11-sub4-env-badge"
              className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                environment === 'vacuum' ? 'border-indigo-300 bg-indigo-50 text-indigo-900' : 'border-teal-300 bg-teal-50 text-teal-900'
              }`}
            >
              {environment === 'vacuum' ? '0 Pa 真空管' : '1 atm 大氣管'}
            </span>
          </div>

          <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1">
            <svg
              data-testid="m11-sub4-tube-svg"
              viewBox={`0 0 ${TUBE_SVG_W} ${TUBE_SVG_H}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="鐵球與羽毛自由落體對照實驗管"
              className="h-full w-full max-h-full"
            >
              <rect x={52} y={14} width={246} height={210} rx={14} fill={environment === 'vacuum' ? '#f8fafc' : '#ecfeff'} stroke={environment === 'vacuum' ? '#6366f1' : '#0d9488'} strokeWidth={2} />
              {environment === 'air'
                ? [46, 82, 118, 154, 190].map((yy, i) => (
                    <g key={`air-${yy}`} opacity={0.35}>
                      <circle cx={82 + i * 33} cy={yy} r={2} fill="#0f766e" />
                      <circle cx={250 - i * 30} cy={yy + 14} r={2} fill="#0f766e" />
                    </g>
                  ))
                : null}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const yy = TUBE_TOP_Y + frac * TUBE_SPAN_PX;
                const hVal = Math.round(dropHeightM * (1 - frac));
                return (
                  <g key={`h-${frac}`}>
                    <line x1={44} y1={yy} x2={298} y2={yy} stroke="#cbd5e1" strokeWidth={0.9} strokeDasharray="3 3" />
                    <text x={40} y={yy + 3.5} textAnchor="end" fontSize="10" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#475569">
                      {hVal}m
                    </text>
                  </g>
                );
              })}
              <rect x={54} y={TUBE_BOTTOM_Y + 4} width={242} height={8} rx={3} fill="#334155" />
              <g data-testid="m11-sub4-iron-body" transform={`translate(122, ${ironY})`}>
                {!ironState.hasLanded && ironState.velocityMps > 0.2 ? (
                  <line x1={0} y1={14} x2={0} y2={14 + Math.min(30, ironState.velocityMps * 1.3)} stroke="#0369a1" strokeWidth={2.4} />
                ) : null}
                <circle cx={0} cy={0} r={12} fill="#1e293b" stroke="#0369a1" strokeWidth={2.4} />
                <circle cx={-4} cy={-4} r={3} fill="#94a3b8" opacity={0.7} />
                <text x={0} y={-16} textAnchor="middle" fontSize="10" fontWeight="700" fill="#0f172a">鐵球 (2 kg)</text>
              </g>
              <g data-testid="m11-sub4-feather-body" transform={`translate(226, ${featherY})`}>
                {environment === 'air' && !featherState.hasLanded && featherState.velocityMps > 0.2 ? (
                  <line x1={0} y1={-12} x2={0} y2={-26} stroke="#e11d48" strokeWidth={2.2} />
                ) : null}
                <path d="M -14 4 Q -4 -11 16 -7 Q 6 6 -14 4 Z" fill="#14b8a6" fillOpacity={0.85} stroke="#0f766e" strokeWidth={1.6} />
                <line x1={-16} y1={6} x2={14} y2={-6} stroke="#115e59" strokeWidth={1.6} />
                <text x={0} y={-16} textAnchor="middle" fontSize="10" fontWeight="700" fill="#0f766e">羽毛 (2 g)</text>
              </g>
              {ironState.hasLanded && ironState.impactTimeS !== null ? (
                <text x={122} y={TUBE_BOTTOM_Y + 23} textAnchor="middle" fontSize="10" fontWeight="700" fill="#0369a1">
                  落地 {ironState.impactTimeS.toFixed(2)}s
                </text>
              ) : null}
              {featherState.hasLanded && featherState.impactTimeS !== null ? (
                <text x={226} y={TUBE_BOTTOM_Y + 23} textAnchor="middle" fontSize="10" fontWeight="700" fill="#0f766e">
                  落地 {featherState.impactTimeS.toFixed(2)}s
                </text>
              ) : null}
            </svg>
          </div>
        </div>

        <div className="flex min-h-0 flex-col gap-1.5 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm lg:col-span-7">
          <div className="shrink-0 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1">
            <div className="flex flex-wrap items-baseline gap-3">
              <span data-testid="m11-sub4-iron-card" className="font-mono text-sm font-extrabold text-sky-900 tabular-nums">
                鐵球 v={formatPhysicalState(ironState.velocityState).text} · a={formatPhysicalState(ironState.accelerationState).text}
              </span>
              <span data-testid="m11-sub4-feather-card" className="font-mono text-sm font-extrabold text-teal-900 tabular-nums">
                羽毛 v={formatPhysicalState(featherState.velocityState).text} · a={formatPhysicalState(featherState.accelerationState).text}
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs font-bold text-indigo-900">
              <span data-testid="m11-sub4-iron-terminal">鐵vₜ:{ironTermFormatted.text}</span>
              <span data-testid="m11-sub4-feather-terminal">羽vₜ:{featherTermFormatted.text}</span>
            </div>
          </div>

          <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-1">
            <svg
              data-testid="m11-sub4-vt-chart"
              viewBox={`0 0 ${CHART_SVG_W} ${CHART_SVG_H}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="鐵球與羽毛速率時間比較圖"
              className="h-full w-full max-h-full"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const vVal = frac * referenceTrajectories.maxV;
                const py = vToChartY(vVal);
                return (
                  <g key={`vy-${frac}`}>
                    <line x1={CHART_LEFT} y1={py} x2={CHART_RIGHT} y2={py} stroke="#e2e8f0" strokeWidth={0.9} />
                    <text x={CHART_LEFT - 6} y={py + 3.5} textAnchor="end" fontSize="10" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#334155">
                      {vVal.toFixed(0)}
                    </text>
                  </g>
                );
              })}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const tVal = frac * referenceTrajectories.maxT;
                const px = tToChartX(tVal);
                return (
                  <g key={`tx-${frac}`}>
                    <line x1={px} y1={CHART_TOP} x2={px} y2={CHART_BOTTOM} stroke="#e2e8f0" strokeWidth={0.9} />
                    <text x={px} y={CHART_BOTTOM + 14} textAnchor="middle" fontSize="10" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#334155">
                      {tVal.toFixed(1)}
                    </text>
                  </g>
                );
              })}
              <rect x={CHART_LEFT} y={CHART_TOP} width={CHART_W} height={CHART_H} fill="none" stroke="#94a3b8" strokeWidth={1} />
              <text x={CHART_LEFT + CHART_W / 2} y={CHART_BOTTOM + 31} textAnchor="middle" fontSize="10" fontWeight="600" fill="#475569">時間 t (s)</text>
              <text x={CHART_LEFT} y={12} textAnchor="start" fontSize="10" fontWeight="600" fill="#475569">向下速率 v (m/s)</text>
              {environment === 'air' && featherState.terminalVelocityMps !== null ? (
                <g>
                  <line x1={CHART_LEFT} y1={vToChartY(featherState.terminalVelocityMps)} x2={CHART_RIGHT} y2={vToChartY(featherState.terminalVelocityMps)} stroke="#e11d48" strokeWidth={1.4} strokeDasharray="4 3" />
                  <text x={CHART_RIGHT - 4} y={vToChartY(featherState.terminalVelocityMps) - 4} textAnchor="end" fontSize="9.5" fontWeight="700" fill="#be123c">
                    羽毛 vₜ = {featherState.terminalVelocityMps.toFixed(2)} m/s
                  </text>
                </g>
              ) : null}
              {ironCurvePath ? <path d={ironCurvePath} fill="none" stroke="#0369a1" strokeWidth={2.5} /> : null}
              {featherCurvePath ? <path d={featherCurvePath} fill="none" stroke="#0d9488" strokeWidth={2.5} /> : null}
              <circle cx={tToChartX(ironActiveT)} cy={vToChartY(ironActiveV)} r={4.2} fill="#0369a1" stroke="#ffffff" strokeWidth={1.4} />
              <circle cx={tToChartX(featherActiveT)} cy={vToChartY(featherActiveV)} r={4.2} fill="#0d9488" stroke="#ffffff" strokeWidth={1.4} />
            </svg>
          </div>
        </div>
      </div>

      {/* 精簡底部高度控制列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-3 py-1 shadow-sm">
        <label className="flex flex-1 min-w-[220px] items-center gap-2 text-xs font-bold text-slate-800">
          <span className="shrink-0">釋放高度 H</span>
          <input
            type="range"
            data-testid="m11-sub4-height-slider"
            min={10}
            max={40}
            step={5}
            value={dropHeightM}
            onChange={(e) => setDropHeightM(Number(e.target.value))}
            className="min-h-[44px] w-full accent-indigo-700"
          />
          <span className="w-12 shrink-0 text-right font-mono text-sm font-extrabold text-indigo-900">
            {dropHeightM} m
          </span>
        </label>
        <span className="font-mono text-xs font-bold text-slate-600">
          t = {ironState.timeS.toFixed(2)} s
        </span>
      </div>
    </div>
  );
}
