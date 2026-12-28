import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Flame,
  Play,
  PlusCircle,
  RotateCcw,
  Scale,
  StepForward,
  Users,
} from 'lucide-react';
import {
  formatPhysicalState,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M12_DEFAULT_GRAVITY,
  computeDualSpringScalePull,
  computeIcePushInteraction,
  computeRocketThrust,
  sampleIcePushAtTime,
  type DualSpringScalePullResult,
  type IcePushResult,
  type RocketThrustResult,
} from './m12Engine';

export type ThirdLawDemoId = 'dual_scales' | 'ice_push' | 'rocket_thrust';

export interface SubExpNewtonsThirdLawObservation {
  activeDemo: ThirdLawDemoId;
  dualScalePullForceN: number;
  dualScaleResult: DualSpringScalePullResult;
  iceMassAKg: number;
  iceMassBKg: number;
  icePushForceN: number;
  iceHasExecutedPush: boolean;
  iceSimTimeS: number;
  iceResult: IcePushResult;
  rocketThrustResult: RocketThrustResult;
}

export interface SubExpNewtonsThirdLawProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpNewtonsThirdLawObservation) => void;
}

const THIRD_LAW_TABS: ReadonlyArray<{
  id: ThirdLawDemoId;
  label: string;
  shortLabel: string;
}> = [
  { id: 'dual_scales', label: '① 雙彈簧秤對拉', shortLabel: '雙彈簧秤' },
  { id: 'ice_push', label: '② 無摩擦冰面互推', shortLabel: '冰面互推' },
  { id: 'rocket_thrust', label: '③ 火箭噴氣推進', shortLabel: '火箭推進' },
];

const ICE_PUSH_DURATION_S = 0.5;
const ICE_MAX_TIME_S = 1.6;
const ROCKET_MAX_TIME_S = 3.0;

export function SubExpNewtonsThirdLaw({
  playIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpNewtonsThirdLawProps) {
  // config 層
  const [activeDemo, setActiveDemo] = useState<ThirdLawDemoId>('dual_scales');

  // 1. 雙彈簧秤對拉
  const [dualPullForceN, setDualPullForceN] = useState<number>(20);
  const [showEquilibriumCompare, setShowEquilibriumCompare] = useState<boolean>(true);

  // 2. 冰面互推（預設 40 kg vs 80 kg，讓任務三須主動設為 1:3 並執行互推）
  const [iceMassAKg, setIceMassAKg] = useState<number>(40);
  const [iceMassBKg, setIceMassBKg] = useState<number>(80);
  const [icePushForceN, setIcePushForceN] = useState<number>(120);
  const [iceSimTimeS, setIceSimTimeS] = useState<number>(0);
  const [iceHasExecutedPush, setIceHasExecutedPush] = useState<boolean>(false);
  const [iceLocalPlaying, setIceLocalPlaying] = useState<boolean>(false);

  // 3. 火箭噴氣推進
  const [exhaustMassRate, setExhaustMassRate] = useState<number>(10);
  const [exhaustSpeed, setExhaustSpeed] = useState<number>(2500);
  const [rocketMassKg, setRocketMassKg] = useState<number>(1000);
  const [rocketInSpace, setRocketInSpace] = useState<boolean>(true);
  const [rocketSimTimeS, setRocketSimTimeS] = useState<number>(0);

  const isPlaying = playIntent?.isPlaying ?? false;
  const speed = playIntent?.speed ?? 1;
  const stepCounter = playIntent?.stepCounter ?? 0;

  const dualScaleResult = useMemo(
    () =>
      computeDualSpringScalePull({
        pullForceN: dualPullForceN,
        maxScaleN: 50,
      }),
    [dualPullForceN],
  );

  const iceResult = useMemo(
    () =>
      computeIcePushInteraction({
        massAKg: iceMassAKg,
        massBKg: iceMassBKg,
        pushForceN: icePushForceN,
        pushDurationS: ICE_PUSH_DURATION_S,
      }),
    [iceMassAKg, iceMassBKg, icePushForceN],
  );

  const iceSample = useMemo(
    () =>
      sampleIcePushAtTime({
        massAKg: iceMassAKg,
        massBKg: iceMassBKg,
        pushForceN: icePushForceN,
        pushDurationS: ICE_PUSH_DURATION_S,
        timeS: iceSimTimeS,
        initialHalfGapM: 0.35,
      }),
    [iceMassAKg, iceMassBKg, icePushForceN, iceSimTimeS],
  );

  const rocketResult = useMemo(
    () =>
      computeRocketThrust({
        exhaustMassRateKgPerS: exhaustMassRate,
        exhaustSpeedMps: exhaustSpeed,
        rocketMassKg,
        gravity: rocketInSpace ? 0 : M12_DEFAULT_GRAVITY,
      }),
    [exhaustMassRate, exhaustSpeed, rocketMassKg, rocketInSpace],
  );

  // 全域重設
  const prevResetRef = useRef<number>(resetCounter);
  useEffect(() => {
    if (resetCounter !== prevResetRef.current) {
      prevResetRef.current = resetCounter;
      setIceSimTimeS(0);
      setIceHasExecutedPush(false);
      setIceLocalPlaying(false);
      setRocketSimTimeS(0);
    }
  }, [resetCounter]);

  // 全域單步
  const prevStepRef = useRef<number>(stepCounter);
  useEffect(() => {
    if (stepCounter !== prevStepRef.current) {
      prevStepRef.current = stepCounter;
      if (activeDemo === 'ice_push') {
        setIceHasExecutedPush(true);
        setIceSimTimeS((prev) =>
          Number(Math.min(ICE_MAX_TIME_S, prev + 0.1 * speed).toFixed(3)),
        );
      } else if (activeDemo === 'rocket_thrust') {
        setRocketSimTimeS((prev) =>
          Number(Math.min(ROCKET_MAX_TIME_S, prev + 0.15 * speed).toFixed(3)),
        );
      }
    }
  }, [stepCounter, speed, activeDemo]);

  // 播放推進（受全域 playIntent.isPlaying 或冰面互推本地執行按鈕控制）
  useEffect(() => {
    const shouldRunIce = activeDemo === 'ice_push' && (isPlaying || iceLocalPlaying);
    const shouldRunRocket = activeDemo === 'rocket_thrust' && isPlaying;
    if (!shouldRunIce && !shouldRunRocket) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      if (shouldRunIce) {
        setIceSimTimeS((prev) => {
          const next = prev + dt * speed;
          if (next >= ICE_MAX_TIME_S) {
            setIceLocalPlaying(false);
            return ICE_MAX_TIME_S;
          }
          return next;
        });
      }
      if (shouldRunRocket) {
        setRocketSimTimeS((prev) => Math.min(ROCKET_MAX_TIME_S, prev + dt * speed));
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeDemo, isPlaying, iceLocalPlaying, speed]);

  // 上報觀測狀態供過關任務即時判分
  useEffect(() => {
    onObservationChange?.({
      activeDemo,
      dualScalePullForceN: dualPullForceN,
      dualScaleResult,
      iceMassAKg,
      iceMassBKg,
      icePushForceN,
      iceHasExecutedPush,
      iceSimTimeS,
      iceResult,
      rocketThrustResult: rocketResult,
    });
  }, [
    activeDemo,
    dualPullForceN,
    dualScaleResult,
    iceMassAKg,
    iceMassBKg,
    icePushForceN,
    iceHasExecutedPush,
    iceSimTimeS,
    iceResult,
    rocketResult,
    onObservationChange,
  ]);

  const updateIceConfig = (nextA: number, nextB: number, nextForce: number) => {
    setIceMassAKg(Math.round(Math.max(20, Math.min(120, nextA))));
    setIceMassBKg(Math.round(Math.max(20, Math.min(120, nextB))));
    setIcePushForceN(Math.round(Math.max(20, Math.min(240, nextForce))));
    setIceSimTimeS(0);
    setIceHasExecutedPush(false);
    setIceLocalPlaying(false);
  };

  const handleExecuteIcePush = () => {
    setIceHasExecutedPush(true);
    setIceSimTimeS((prev) => (prev >= ICE_MAX_TIME_S - 0.05 || prev === 0 ? 0.08 : prev));
    setIceLocalPlaying(true);
  };

  const handleRecordSnapshot = () => {
    if (activeDemo === 'dual_scales' && dualScaleResult.isValid) {
      onRecordDataPoint?.({
        id: `m12-3rd-scales-${Date.now()}`,
        t: dualPullForceN,
        series: {
          scaleA: dualScaleResult.scaleAState,
          scaleB: dualScaleResult.scaleBState,
        },
        note: `雙彈簧秤對拉 F_A=${dualScaleResult.scaleAReadingN.toFixed(1)}N F_B=${dualScaleResult.scaleBReadingN.toFixed(1)}N`,
      });
    } else if (activeDemo === 'ice_push' && iceResult.isValid) {
      onRecordDataPoint?.({
        id: `m12-3rd-ice-${Date.now()}`,
        t: Number((iceMassBKg / iceMassAKg).toFixed(2)),
        series: {
          accelA: iceResult.accelAState,
          accelB: iceResult.accelBState,
        },
        note: `冰面互推 mA=${iceMassAKg}kg mB=${iceMassBKg}kg |aA|:|aB|=${(iceResult.accelMagnitudeRatioAtoB ?? 0).toFixed(2)}:1`,
      });
    } else if (activeDemo === 'rocket_thrust' && rocketResult.isValid) {
      onRecordDataPoint?.({
        id: `m12-3rd-rocket-${Date.now()}`,
        t: exhaustMassRate,
        series: {
          thrust: rocketResult.thrustState,
        },
        note: `火箭推進 推力=${rocketResult.thrustOnRocketN.toFixed(0)}N 淨a=${rocketResult.netVerticalAccelerationMps2.toFixed(2)}m/s²`,
      });
    }
  };

  return (
    <div
      data-testid="m12-sub4-third-law"
      className="flex flex-1 min-h-0 flex-col gap-2"
    >
      {/* 三大演示分頁與操作按鈕列 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5">
        <div
          role="tablist"
          aria-label="牛頓第三運動定律互動演示"
          className="flex flex-wrap items-center gap-1.5"
        >
          {THIRD_LAW_TABS.map((tab) => {
            const isSelected = activeDemo === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m12-third-tab-${tab.id}`}
                aria-selected={isSelected}
                onClick={() => {
                  setActiveDemo(tab.id);
                  setIceLocalPlaying(false);
                }}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-bold whitespace-nowrap transition-colors ${
                  isSelected
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {tab.id === 'dual_scales' ? (
                  <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                ) : tab.id === 'ice_push' ? (
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeDemo === 'ice_push' ? (
            <>
              <button
                type="button"
                data-testid="m12-ice-execute-push"
                onClick={handleExecuteIcePush}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white shadow-sm hover:bg-amber-700"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>執行互推</span>
              </button>
              <button
                type="button"
                data-testid="m12-ice-reset"
                onClick={() => {
                  setIceSimTimeS(0);
                  setIceHasExecutedPush(false);
                  setIceLocalPlaying(false);
                }}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>回原位</span>
              </button>
            </>
          ) : null}

          {activeDemo === 'rocket_thrust' ? (
            <>
              <button
                type="button"
                data-testid="m12-rocket-step"
                onClick={() =>
                  setRocketSimTimeS((prev) =>
                    Number(Math.min(ROCKET_MAX_TIME_S, prev + 0.15).toFixed(3)),
                  )
                }
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                <StepForward className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                <span>單步推進</span>
              </button>
              <button
                type="button"
                data-testid="m12-rocket-reset"
                onClick={() => setRocketSimTimeS(0)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>歸零</span>
              </button>
            </>
          ) : null}

          <button
            type="button"
            data-testid="m12-third-record"
            onClick={handleRecordSnapshot}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
          >
            <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>記錄快照</span>
          </button>
        </div>
      </div>

      {/* ===== 演示 1：雙彈簧秤對拉 ===== */}
      {activeDemo === 'dual_scales' ? (
        <div className="flex flex-1 min-h-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <span className="text-xs font-bold text-slate-800">
                對拉施力 F：
                <span
                  data-testid="m12-dual-force-value"
                  className="font-mono text-teal-800 tabular-nums"
                >
                  {dualPullForceN.toFixed(1)} N
                </span>
              </span>
              <input
                type="range"
                data-testid="m12-dual-force-slider"
                aria-label="雙彈簧秤對拉施力 (N)"
                min={0}
                max={50}
                step={1}
                value={dualPullForceN}
                onChange={(e) => setDualPullForceN(Number(e.target.value))}
                className="h-11 min-w-[140px] flex-1 cursor-pointer accent-teal-700"
              />
              {[0, 10, 25, 40].map((presetF) => (
                <button
                  key={presetF}
                  type="button"
                  data-testid={`m12-dual-preset-${presetF}`}
                  onClick={() => setDualPullForceN(presetF)}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 font-mono text-xs font-bold ${
                    dualPullForceN === presetF
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {presetF} N
                </button>
              ))}
            </div>

            <button
              type="button"
              data-testid="m12-dual-compare-toggle"
              aria-pressed={showEquilibriumCompare}
              onClick={() => setShowEquilibriumCompare((prev) => !prev)}
              className={`min-h-[44px] min-w-[44px] rounded-lg border px-3 text-xs font-bold ${
                showEquilibriumCompare
                  ? 'border-sky-700 bg-sky-50 text-sky-950'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {showEquilibriumCompare ? '已顯示：與二力平衡比較' : '顯示：與二力平衡比較'}
            </button>
          </div>

          <div className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 lab-grid-light">
            <div className="flex flex-1 min-h-0 items-center justify-center">
              <svg
                viewBox="0 0 760 220"
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full select-none"
                role="img"
                aria-label="甲乙雙彈簧秤互相對拉與作用力反作用力方向圖"
              >
              {/* 施力手／固定座指示 */}
              <rect x={28} y={76} width={44} height={54} rx={8} fill="#e2e8f0" stroke="#64748b" strokeWidth={2} />
              <text x={50} y={107} textAnchor="middle" fontSize={11} fontWeight={800} fill="#1e293b">
                甲手
              </text>

              <rect x={688} y={76} width={44} height={54} rx={8} fill="#e2e8f0" stroke="#64748b" strokeWidth={2} />
              <text x={710} y={107} textAnchor="middle" fontSize={11} fontWeight={800} fill="#1e293b">
                乙手
              </text>

              {/* 左側彈簧秤 A */}
              {(() => {
                const extPx = (dualPullForceN / 50) * 44;
                const scaleALeft = 104;
                const scaleBLeft = 426;
                const hookCenterX = 380;
                return (
                  <g>
                    {/* 甲連接桿 */}
                    <line x1={72} y1={103} x2={scaleALeft} y2={103} stroke="#334155" strokeWidth={4} />
                    {/* 甲彈簧秤外殼 */}
                    <rect x={scaleALeft} y={74} width={220} height={58} rx={10} fill="#ecfdf5" stroke="#0f766e" strokeWidth={2.5} />
                    <text x={scaleALeft + 14} y={93} fontSize={11} fontWeight={800} fill="#065f46">
                      甲彈簧秤 (Scale A)
                    </text>
                    {/* 刻度條與指針 */}
                    <rect x={scaleALeft + 16} y={104} width={186} height={14} rx={4} fill="#ffffff" stroke="#94a3b8" />
                    <rect
                      x={scaleALeft + 18}
                      y={106}
                      width={Math.max(4, (dualPullForceN / 50) * 182)}
                      height={10}
                      rx={3}
                      fill="#0f766e"
                    />
                    <text x={scaleALeft + 165} y={93} fontSize={11} fontFamily="ui-monospace, monospace" fontWeight={800} fill="#0f766e">
                      {dualScaleResult.scaleAReadingN.toFixed(1)} N
                    </text>

                    {/* 右側彈簧秤 B */}
                    <line x1={scaleBLeft + 220} y1={103} x2={688} y2={103} stroke="#334155" strokeWidth={4} />
                    <rect x={scaleBLeft} y={74} width={220} height={58} rx={10} fill="#fffbeb" stroke="#d97706" strokeWidth={2.5} />
                    <text x={scaleBLeft + 14} y={93} fontSize={11} fontWeight={800} fill="#92400e">
                      乙彈簧秤 (Scale B)
                    </text>
                    <rect x={scaleBLeft + 16} y={104} width={186} height={14} rx={4} fill="#ffffff" stroke="#94a3b8" />
                    <rect
                      x={scaleBLeft + 202 - Math.max(4, (dualPullForceN / 50) * 182)}
                      y={106}
                      width={Math.max(4, (dualPullForceN / 50) * 182)}
                      height={10}
                      rx={3}
                      fill="#d97706"
                    />
                    <text x={scaleBLeft + 165} y={93} fontSize={11} fontFamily="ui-monospace, monospace" fontWeight={800} fill="#b45309">
                      {dualScaleResult.scaleBReadingN.toFixed(1)} N
                    </text>

                    {/* 中央互鉤處 */}
                    <line x1={scaleALeft + 220} y1={103} x2={hookCenterX - 6} y2={103} stroke="#334155" strokeWidth={3.5} />
                    <line x1={hookCenterX + 6} y1={103} x2={scaleBLeft} y2={103} stroke="#334155" strokeWidth={3.5} />
                    <circle cx={hookCenterX - 4} cy={103} r={7} fill="none" stroke="#0f172a" strokeWidth={2.5} />
                    <circle cx={hookCenterX + 4} cy={103} r={7} fill="none" stroke="#0f172a" strokeWidth={2.5} />

                    {/* 作用力與反作用力向量（張力指向中央互鉤處，分別作用在甲與乙不同物體上） */}
                    {dualPullForceN > 0 ? (
                      <>
                        {/* 乙拉甲 →（作用於左側甲秤，指向右朝中央互鉤處） */}
                        <line
                          x1={scaleALeft + 190 - 40 - extPx}
                          y1={42}
                          x2={scaleALeft + 190}
                          y2={42}
                          stroke="#0f766e"
                          strokeWidth={3}
                        />
                        <polygon
                          points={`${scaleALeft + 190},37 ${scaleALeft + 198},42 ${scaleALeft + 190},47`}
                          fill="#0f766e"
                        />
                        <text
                          x={scaleALeft + 115}
                          y={26}
                          textAnchor="middle"
                          fontSize={10.5}
                          fontWeight={800}
                          fill="#065f46"
                        >
                          F(乙→甲) = +{dualPullForceN.toFixed(1)} N（向右拉甲秤）
                        </text>

                        {/* 甲拉乙 ←（作用於右側乙秤，指向左朝中央互鉤處） */}
                        <line
                          x1={scaleBLeft + 30 + 40 + extPx}
                          y1={42}
                          x2={scaleBLeft + 30}
                          y2={42}
                          stroke="#d97706"
                          strokeWidth={3}
                        />
                        <polygon
                          points={`${scaleBLeft + 30},37 ${scaleBLeft + 22},42 ${scaleBLeft + 30},47`}
                          fill="#d97706"
                        />
                        <text
                          x={scaleBLeft + 105}
                          y={26}
                          textAnchor="middle"
                          fontSize={10.5}
                          fontWeight={800}
                          fill="#92400e"
                        >
                          F(甲→乙) = -{dualPullForceN.toFixed(1)} N（向左拉乙秤）
                        </text>
                      </>
                    ) : (
                      <text x={380} y={38} textAnchor="middle" fontSize={11} fontWeight={700} fill="#64748b">
                        施力為 0 N：甲、乙兩秤讀數同為 0.0 N（作用力與反作用力同時為零）
                      </text>
                    )}

                    {/* 下方關鍵觀念對比列 */}
                    <rect x={44} y={150} width={672} height={56} rx={10} fill="#f8fafc" stroke="#cbd5e1" />
                    <text x={60} y={172} fontSize={11} fontWeight={800} fill="#0f172a">
                      結論：無論施力大小為何，甲秤讀數 ({dualScaleResult.scaleAReadingN.toFixed(1)} N) 恆等於 乙秤讀數 ({dualScaleResult.scaleBReadingN.toFixed(1)} N)，方向相反、共線且同時存在。
                    </text>
                    <text x={60} y={192} fontSize={10.5} fontWeight={700} fill="#0369a1">
                      與二力平衡區別：作用力與反作用力「作用於不同物體（甲與乙）」，不可互相抵銷！
                    </text>
                  </g>
                );
              })()}
              </svg>
            </div>

            {showEquilibriumCompare ? (
              <div
                data-testid="m12-dual-equilibrium-comparison"
                className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs">
                  <div className="font-bold text-teal-950">
                    作用力與反作用力（牛頓第三運動定律）
                  </div>
                  <div className="mt-0.5 text-slate-700">
                    等大、反向、共線，但<strong>作用在不同物體</strong>（甲對乙 vs 乙對甲），不可抵銷。
                  </div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-1.5 text-xs">
                  <div className="font-bold text-sky-950">
                    二力平衡（牛頓第一運動定律條件）
                  </div>
                  <div className="mt-0.5 text-slate-700">
                    等大、反向、共線，且<strong>作用在同一物體上</strong>（如左拉甲秤＋乙拉甲秤），合力為零可互相抵銷。
                  </div>
                </div>
              </div>
            ) : null}

            <div className="mt-1.5 grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <div className="font-semibold text-slate-500">甲秤讀數</div>
                <div
                  data-testid="m12-dual-scale-a"
                  className="font-mono text-sm font-bold text-teal-800 tabular-nums"
                >
                  {formatPhysicalState(dualScaleResult.scaleAState).text}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <div className="font-semibold text-slate-500">乙秤讀數</div>
                <div
                  data-testid="m12-dual-scale-b"
                  className="font-mono text-sm font-bold text-amber-800 tabular-nums"
                >
                  {formatPhysicalState(dualScaleResult.scaleBState).text}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <div className="font-semibold text-slate-500">讀數大小比</div>
                <div className="font-mono text-sm font-bold text-slate-900">1 : 1（恆等大反向）</div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ===== 演示 2：無摩擦冰面互推 ===== */}
      {activeDemo === 'ice_push' ? (
        <div className="flex flex-1 min-h-0 flex-col gap-2">
          {/* 質量與推力設定列 */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <span>甲質量 mₐ：</span>
                <span
                  data-testid="m12-ice-mass-a-value"
                  className="font-mono text-teal-800 tabular-nums"
                >
                  {iceMassAKg} kg
                </span>
                <input
                  type="range"
                  data-testid="m12-ice-mass-a-slider"
                  aria-label="甲同學質量 (kg)"
                  min={20}
                  max={120}
                  step={5}
                  value={iceMassAKg}
                  onChange={(e) =>
                    updateIceConfig(Number(e.target.value), iceMassBKg, icePushForceN)
                  }
                  className="h-11 w-24 cursor-pointer accent-teal-700"
                />
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <span>乙質量 mᵦ：</span>
                <span
                  data-testid="m12-ice-mass-b-value"
                  className="font-mono text-amber-800 tabular-nums"
                >
                  {iceMassBKg} kg
                </span>
                <input
                  type="range"
                  data-testid="m12-ice-mass-b-slider"
                  aria-label="乙同學質量 (kg)"
                  min={20}
                  max={120}
                  step={5}
                  value={iceMassBKg}
                  onChange={(e) =>
                    updateIceConfig(iceMassAKg, Number(e.target.value), icePushForceN)
                  }
                  className="h-11 w-24 cursor-pointer accent-amber-600"
                />
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <span>推力 F：</span>
                <span className="font-mono text-rose-800 tabular-nums">{icePushForceN} N</span>
                <input
                  type="range"
                  data-testid="m12-ice-force-slider"
                  aria-label="互推力大小 (N)"
                  min={30}
                  max={240}
                  step={10}
                  value={icePushForceN}
                  onChange={(e) =>
                    updateIceConfig(iceMassAKg, iceMassBKg, Number(e.target.value))
                  }
                  className="h-11 w-24 cursor-pointer accent-rose-600"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: '1:1 (60:60)', a: 60, b: 60 },
                { label: '1:2 (40:80)', a: 40, b: 80 },
                { label: '1:3 (30:90)', a: 30, b: 90 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  data-testid={`m12-ice-preset-${preset.a}-${preset.b}`}
                  onClick={() => updateIceConfig(preset.a, preset.b, icePushForceN)}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 font-mono text-xs font-bold ${
                    iceMassAKg === preset.a && iceMassBKg === preset.b
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div
            data-testid="m12-ice-svg-stage"
            className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 lab-grid-light"
          >
            <div className="flex flex-1 min-h-0 items-center justify-center">
              <svg
                viewBox="12 8 736 196"
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full select-none"
                role="img"
                aria-label="無摩擦冰面上甲乙兩人互推之受力與加速度比對實驗舞台"
              >
              {/* 光滑冰面背景 */}
              <rect x={20} y={148} width={720} height={24} rx={6} fill="#e0f2fe" stroke="#7dd3fc" strokeWidth={1.5} />
              <line x1={380} y1={30} x2={380} y2={172} stroke="#94a3b8" strokeDasharray="4 4" />
              <text x={380} y={188} textAnchor="middle" fontSize={10} fontWeight={700} fill="#0369a1">
                無摩擦冰面 (x = 0 m 起點中線 · t = {iceSimTimeS.toFixed(2)} s)
              </text>

              {(() => {
                const pxPerMeter = 42;
                const centerX = 380;
                const ax = iceSample.isValid
                  ? Math.max(70, Math.min(340, centerX + iceSample.posAXM * pxPerMeter))
                  : centerX - 15;
                const bx = iceSample.isValid
                  ? Math.max(420, Math.min(690, centerX + iceSample.posBXM * pxPerMeter))
                  : centerX + 15;
                const scaleA = 0.8 + (iceMassAKg / 120) * 0.45;
                const scaleB = 0.8 + (iceMassBKg / 120) * 0.45;
                const forceLen = 46;
                const maxAccel = Math.max(
                  0.1,
                  Math.abs(iceResult.accelAMps2),
                  Math.abs(iceResult.accelBMps2),
                );
                const accelLenA = Math.max(18, (Math.abs(iceResult.accelAMps2) / maxAccel) * 64);
                const accelLenB = Math.max(18, (Math.abs(iceResult.accelBMps2) / maxAccel) * 64);

                return (
                  <g>
                    {/* 甲同學（左側，藍色） */}
                    <g transform={`translate(${ax}, 148) scale(${scaleA})`}>
                      <rect x={-16} y={-52} width={32} height={38} rx={7} fill="#0f766e" stroke="#134e4a" strokeWidth={1.8} />
                      <circle cx={0} cy={-64} r={10} fill="#fed7aa" stroke="#9a3412" strokeWidth={1.5} />
                      <rect x={-16} y={-12} width={32} height={8} rx={3} fill="#334155" />
                      <text x={0} y={-30} textAnchor="middle" fontSize={9.5} fontWeight={800} fill="#ffffff">
                        甲 {iceMassAKg}kg
                      </text>
                    </g>

                    {/* 乙同學（右側，琥珀色） */}
                    <g transform={`translate(${bx}, 148) scale(${scaleB})`}>
                      <rect x={-16} y={-52} width={32} height={38} rx={7} fill="#d97706" stroke="#78350f" strokeWidth={1.8} />
                      <circle cx={0} cy={-64} r={10} fill="#fed7aa" stroke="#9a3412" strokeWidth={1.5} />
                      <rect x={-16} y={-12} width={32} height={8} rx={3} fill="#334155" />
                      <text x={0} y={-30} textAnchor="middle" fontSize={9.5} fontWeight={800} fill="#ffffff">
                        乙 {iceMassBKg}kg
                      </text>
                    </g>

                    {/* 受力箭頭（互推時等大反向 1:1） */}
                    <g>
                      <line x1={ax - 22} y1={72} x2={ax - 22 - forceLen} y2={72} stroke="#e11d48" strokeWidth={3} />
                      <polygon points={`${ax - 22 - forceLen},67 ${ax - 30 - forceLen},72 ${ax - 22 - forceLen},77`} fill="#e11d48" />
                      <text x={ax - 22} y={56} textAnchor="end" fontSize={10} fontWeight={800} fill="#be123c">
                        F(乙→甲)={icePushForceN}N
                      </text>

                      <line x1={bx + 22} y1={72} x2={bx + 22 + forceLen} y2={72} stroke="#e11d48" strokeWidth={3} />
                      <polygon points={`${bx + 22 + forceLen},67 ${bx + 30 + forceLen},72 ${bx + 22 + forceLen},77`} fill="#e11d48" />
                      <text x={bx + 22} y={56} textAnchor="start" fontSize={10} fontWeight={800} fill="#be123c">
                        F(甲→乙)={icePushForceN}N
                      </text>
                    </g>

                    {/* 加速度向量比較（反映質量反比） */}
                    <g>
                      <line x1={ax - 22} y1={32} x2={ax - 22 - accelLenA} y2={32} stroke="#0369a1" strokeWidth={2.5} />
                      <polygon points={`${ax - 22 - accelLenA},28 ${ax - 29 - accelLenA},32 ${ax - 22 - accelLenA},36`} fill="#0369a1" />
                      <text x={ax - 24} y={22} textAnchor="end" fontSize={10} fontWeight={800} fill="#0369a1">
                        |aₐ|={Math.abs(iceResult.accelAMps2).toFixed(2)} m/s²
                      </text>

                      <line x1={bx + 22} y1={32} x2={bx + 22 + accelLenB} y2={32} stroke="#0369a1" strokeWidth={2.5} />
                      <polygon points={`${bx + 22 + accelLenB},28 ${bx + 29 + accelLenB},32 ${bx + 22 + accelLenB},36`} fill="#0369a1" />
                      <text x={bx + 24} y={22} textAnchor="start" fontSize={10} fontWeight={800} fill="#0369a1">
                        |aᵦ|={Math.abs(iceResult.accelBMps2).toFixed(2)} m/s²
                      </text>
                    </g>
                  </g>
                );
              })()}
              </svg>
            </div>

            <div className="shrink-0 mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <div className="font-semibold text-slate-500">受力大小比 |Fₐ|:|Fᵦ|</div>
                <div
                  data-testid="m12-ice-force-ratio"
                  className="font-mono text-sm font-bold text-rose-800"
                >
                  1 : 1 ({icePushForceN} N)
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <div className="font-semibold text-slate-500">加速度比 |aₐ|:|aᵦ|</div>
                <div
                  data-testid="m12-ice-accel-ratio"
                  className="font-mono text-sm font-bold text-sky-900 tabular-nums"
                >
                  {iceResult.accelMagnitudeRatioAtoB !== null
                    ? `${iceResult.accelMagnitudeRatioAtoB.toFixed(2)} : 1`
                    : '—'}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <div className="font-semibold text-slate-500">後退速率 (vₐ / vᵦ)</div>
                <div
                  data-testid="m12-ice-velocities"
                  className="font-mono text-sm font-bold text-teal-800 tabular-nums"
                >
                  {iceSample.isValid
                    ? `${Math.abs(iceSample.velAMps).toFixed(2)} / ${Math.abs(iceSample.velBMps).toFixed(2)} m/s`
                    : '—'}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <div className="font-semibold text-slate-500">系統總動量</div>
                <div
                  data-testid="m12-ice-momentum"
                  className="font-mono text-sm font-bold text-slate-900 tabular-nums"
                >
                  {iceSample.isValid
                    ? `${iceSample.totalMomentumKgmps.toFixed(2)} kg·m/s`
                    : '—'}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ===== 演示 3：火箭噴氣反作用力推進 ===== */}
      {activeDemo === 'rocket_thrust' ? (
        <div className="flex flex-1 min-h-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <span>噴氣率：</span>
                <span className="font-mono text-teal-800 tabular-nums">
                  {exhaustMassRate} kg/s
                </span>
                <input
                  type="range"
                  data-testid="m12-rocket-rate-slider"
                  aria-label="火箭噴氣率 (kg/s)"
                  min={2}
                  max={25}
                  step={1}
                  value={exhaustMassRate}
                  onChange={(e) => {
                    setExhaustMassRate(Number(e.target.value));
                    setRocketSimTimeS(0);
                  }}
                  className="h-11 w-24 cursor-pointer accent-teal-700"
                />
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <span>噴氣速率：</span>
                <span className="font-mono text-amber-800 tabular-nums">
                  {exhaustSpeed} m/s
                </span>
                <input
                  type="range"
                  data-testid="m12-rocket-speed-slider"
                  aria-label="噴氣相對速率 (m/s)"
                  min={500}
                  max={3500}
                  step={250}
                  value={exhaustSpeed}
                  onChange={(e) => {
                    setExhaustSpeed(Number(e.target.value));
                    setRocketSimTimeS(0);
                  }}
                  className="h-11 w-24 cursor-pointer accent-amber-600"
                />
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <span>火箭質量：</span>
                <span className="font-mono text-slate-900 tabular-nums">
                  {rocketMassKg} kg
                </span>
                <input
                  type="range"
                  data-testid="m12-rocket-mass-slider"
                  aria-label="火箭質量 (kg)"
                  min={500}
                  max={3000}
                  step={250}
                  value={rocketMassKg}
                  onChange={(e) => {
                    setRocketMassKg(Number(e.target.value));
                    setRocketSimTimeS(0);
                  }}
                  className="h-11 w-24 cursor-pointer accent-slate-700"
                />
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="m12-rocket-env-space"
                aria-pressed={rocketInSpace}
                onClick={() => {
                  setRocketInSpace(true);
                  setRocketSimTimeS(0);
                }}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
                  rocketInSpace
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800'
                }`}
              >
                太空真空 (g = 0)
              </button>
              <button
                type="button"
                data-testid="m12-rocket-env-earth"
                aria-pressed={!rocketInSpace}
                onClick={() => {
                  setRocketInSpace(false);
                  setRocketSimTimeS(0);
                }}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
                  !rocketInSpace
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800'
                }`}
              >
                地表發射 (g = 9.8)
              </button>
            </div>
          </div>

          <div className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 lab-grid-light">
            <div className="flex flex-1 min-h-0 items-center justify-center">
              <svg
                viewBox="0 0 760 220"
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full select-none"
                role="img"
                aria-label="火箭向下噴氣與氣體反作用力向上推動火箭之示意圖"
              >
              {(() => {
                const netA = rocketResult.isValid
                  ? rocketResult.netVerticalAccelerationMps2
                  : 0;
                const dispM = Math.max(0, 0.5 * netA * rocketSimTimeS * rocketSimTimeS);
                const liftPx = Math.min(72, dispM * 1.4);
                const rocketBaseY = 148 - liftPx;
                const flameLen = 22 + (rocketResult.thrustOnRocketN / 87500) * 34;

                return (
                  <g>
                    {/* 發射環境區 */}
                    <rect
                      x={30}
                      y={14}
                      width={310}
                      height={192}
                      rx={12}
                      fill={rocketInSpace ? '#0f172a' : '#e0f2fe'}
                      stroke="#64748b"
                      strokeWidth={1.5}
                    />
                    {!rocketInSpace ? (
                      <rect x={30} y={182} width={310} height={24} rx={4} fill="#94a3b8" />
                    ) : (
                      <text x={44} y={34} fontSize={10} fontWeight={700} fill="#cbd5e1">
                        真空環境：無空氣可推，仍靠氣體反作用力前進
                      </text>
                    )}

                    {/* 噴氣尾焰 */}
                    <polygon
                      points={`170,${rocketBaseY} 200,${rocketBaseY} 185,${rocketBaseY + flameLen}`}
                      fill="#f97316"
                      opacity={0.9}
                    />
                    <polygon
                      points={`176,${rocketBaseY} 194,${rocketBaseY} 185,${rocketBaseY + flameLen * 0.65}`}
                      fill="#fde047"
                    />

                    {/* 火箭本體 */}
                    <g transform={`translate(185, ${rocketBaseY})`}>
                      <polygon points="-16,-50 0,-74 16,-50" fill="#e11d48" />
                      <rect x={-16} y={-50} width={32} height={46} rx={4} fill="#f8fafc" stroke="#334155" strokeWidth={2} />
                      <polygon points="-16,-14 -28,0 -16,0" fill="#0f766e" />
                      <polygon points="16,-14 28,0 16,0" fill="#0f766e" />
                      <circle cx={0} cy={-30} r={6} fill="#38bdf8" stroke="#0284c7" strokeWidth={1.5} />

                      {/* 向上推力箭頭 F(氣→箭) */}
                      <line x1={32} y1={-10} x2={32} y2={-62} stroke="#10b981" strokeWidth={3.5} />
                      <polygon points="27,-60 32,-70 37,-60" fill="#10b981" />
                      <text
                        x={40}
                        y={-42}
                        fontSize={10}
                        fontWeight={800}
                        fill={rocketInSpace ? '#6ee7b7' : '#065f46'}
                      >
                        推力 +{(rocketResult.thrustOnRocketN / 1000).toFixed(1)} kN
                      </text>

                      {/* 向下作用力箭頭 F(箭→氣) */}
                      <line x1={-32} y1={-4} x2={-32} y2={38} stroke="#fb7185" strokeWidth={3.5} />
                      <polygon points="-37,36 -32,46 -27,36" fill="#fb7185" />
                      <text
                        x={-40}
                        y={22}
                        textAnchor="end"
                        fontSize={10}
                        fontWeight={800}
                        fill={rocketInSpace ? '#fda4af' : '#be123c'}
                      >
                        噴氣 -{(rocketResult.thrustOnRocketN / 1000).toFixed(1)} kN
                      </text>
                    </g>

                    {/* 右側觀念與物理量摘要 */}
                    <g transform="translate(360, 14)">
                      <rect x={0} y={0} width={372} height={192} rx={12} fill="#f8fafc" stroke="#cbd5e1" />
                      <text x={16} y={24} fontSize={12} fontWeight={800} fill="#0f172a">
                        火箭推進之作用力與反作用力配對
                      </text>
                      <text x={16} y={48} fontSize={11} fontWeight={700} fill="#be123c">
                        • 作用力：火箭向後推擠高壓燃氣 ({rocketResult.forceOnExhaustN.toFixed(0)} N)
                      </text>
                      <text x={16} y={68} fontSize={11} fontWeight={700} fill="#065f46">
                        • 反作用力：燃氣向前推動火箭 (+{rocketResult.thrustOnRocketN.toFixed(0)} N)
                      </text>
                      <line x1={16} y1={82} x2={356} y2={82} stroke="#cbd5e1" />
                      <text x={16} y={104} fontSize={10.5} fontWeight={700} fill="#0f172a">
                        推力公式：F = (Δm/Δt) · v_e = {exhaustMassRate} × {exhaustSpeed} = {rocketResult.thrustOnRocketN.toFixed(0)} N
                      </text>
                      <text x={16} y={126} fontSize={10.5} fontWeight={700} fill="#0369a1">
                        淨加速度 a = {netA.toFixed(2)} m/s²（{netA > 0 ? '成功加速升空' : '推力不足以克服重力'}）
                      </text>
                      <rect x={16} y={142} width={340} height={38} rx={8} fill="#ffffff" stroke="#cbd5e1" />
                      <text x={26} y={165} fontSize={10} fontWeight={700} fill="#334155">
                        時間 t = {rocketSimTimeS.toFixed(2)} s · 累積上升位移 ≈ {dispM.toFixed(1)} m
                      </text>
                    </g>
                  </g>
                );
              })()}
              </svg>
            </div>

            <div className="shrink-0 mt-1.5 grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <div className="font-semibold text-slate-500">燃氣反作用推力</div>
                <div
                  data-testid="m12-rocket-thrust-value"
                  className="font-mono text-sm font-bold text-teal-800 tabular-nums"
                >
                  {formatPhysicalState(rocketResult.thrustState).text}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <div className="font-semibold text-slate-500">淨垂直加速度 a</div>
                <div
                  data-testid="m12-rocket-accel-value"
                  className="font-mono text-sm font-bold text-sky-900 tabular-nums"
                >
                  {rocketResult.isValid
                    ? `${rocketResult.netVerticalAccelerationMps2.toFixed(2)} m/s²`
                    : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <div className="font-semibold text-slate-500">作用力 : 反作用力</div>
                <div className="font-mono text-sm font-bold text-rose-800">1 : 1（恆等大反向）</div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
