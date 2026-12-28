import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Eye,
  EyeOff,
  Minus,
  Plus,
  PlusCircle,
  RotateCcw,
  StepForward,
  Trash2,
} from 'lucide-react';
import { LivePlotter } from '../../components/data-logger';
import { formatPhysicalState, type DataPoint, type PlayIntentState } from '../../types/simulation';
import {
  M12_DEFAULT_GRAVITY,
  PULLEY_CONTROL_PRESETS,
  analyzePulleySeries,
  buildPulleyPlotDataPoint,
  evaluatePulleyTrial,
  samplePulleyMotionAtTime,
  transferPulleyWeights,
  type PulleyExperimentMode,
  type PulleyTrialResult,
} from './m12Engine';

export interface SubExpNewtonsSecondLawObservation {
  mode: PulleyExperimentMode;
  currentTrial: PulleyTrialResult;
  fixedTotalMassTrialCount: number;
  fixedForceTrialCount: number;
  fixedTotalMassPassesOrigin: boolean;
  fixedForcePassesInverse: boolean;
}

export interface SubExpNewtonsSecondLawProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpNewtonsSecondLawObservation) => void;
}

interface StoredPulleyTrial {
  id: string;
  trial: PulleyTrialResult;
}

const FIXED_HANGER_MASS_OPTIONS_KG = [0.1, 0.2, 0.3] as const;
const FIXED_FORCE_TOTAL_MASS_PRESETS_KG = [0.5, 0.75, 1.0, 1.5, 2.0] as const;

export function SubExpNewtonsSecondLaw({
  playIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpNewtonsSecondLawProps) {
  // config 層
  const [experimentMode, setExperimentMode] =
    useState<PulleyExperimentMode>('fixed_total_mass');
  // 模式一：空車 0.50 kg + 5 枚 0.10 kg 砝碼 = 1.00 kg 恆定
  const [cartWeightCount, setCartWeightCount] = useState<number>(4);
  const [hangingWeightCount, setHangingWeightCount] = useState<number>(1);
  // 模式二：固定吊盤砝碼 m，調整滑車總質量 M
  const [fixedHangerMassKg, setFixedHangerMassKg] = useState<number>(
    PULLEY_CONTROL_PRESETS.defaultFixedHangerMassKg,
  );
  const [mode2CartMassKg, setMode2CartMassKg] = useState<number>(0.8);
  const [mode2XAxis, setMode2XAxis] = useState<'inv_mass' | 'total_mass'>('inv_mass');
  const [showFbd, setShowFbd] = useState<boolean>(true);

  // progress 層
  const [simTimeS, setSimTimeS] = useState<number>(0);
  const [fixedMassTrials, setFixedMassTrials] = useState<StoredPulleyTrial[]>([]);
  const [fixedForceTrials, setFixedForceTrials] = useState<StoredPulleyTrial[]>([]);

  const isPlaying = playIntent?.isPlaying ?? false;
  const speed = playIntent?.speed ?? 1;
  const stepCounter = playIntent?.stepCounter ?? 0;

  const activeCartMassKg =
    experimentMode === 'fixed_total_mass'
      ? Number(
          (
            PULLEY_CONTROL_PRESETS.cartBaseMassKg +
            cartWeightCount * PULLEY_CONTROL_PRESETS.unitWeightMassKg
          ).toFixed(2),
        )
      : mode2CartMassKg;

  const activeHangingMassKg =
    experimentMode === 'fixed_total_mass'
      ? Number(
          (hangingWeightCount * PULLEY_CONTROL_PRESETS.unitWeightMassKg).toFixed(2),
        )
      : fixedHangerMassKg;

  const currentTrial = useMemo(
    () =>
      evaluatePulleyTrial({
        mode: experimentMode,
        cartMassKg: activeCartMassKg,
        hangingMassKg: activeHangingMassKg,
        gravity: M12_DEFAULT_GRAVITY,
        trackLengthM: PULLEY_CONTROL_PRESETS.trackLengthM,
      }),
    [experimentMode, activeCartMassKg, activeHangingMassKg],
  );

  const motionMaxTimeS = useMemo(() => {
    if (!currentTrial.isValid || currentTrial.timeToTrackEndS === null) return 2.0;
    return Math.max(0.8, currentTrial.timeToTrackEndS * 1.1);
  }, [currentTrial]);

  const motionSample = useMemo(
    () =>
      samplePulleyMotionAtTime(
        {
          mode: experimentMode,
          cartMassKg: activeCartMassKg,
          hangingMassKg: activeHangingMassKg,
          gravity: M12_DEFAULT_GRAVITY,
          trackLengthM: PULLEY_CONTROL_PRESETS.trackLengthM,
        },
        simTimeS,
      ),
    [experimentMode, activeCartMassKg, activeHangingMassKg, simTimeS],
  );

  // 全域重設
  const prevResetRef = useRef<number>(resetCounter);
  useEffect(() => {
    if (resetCounter !== prevResetRef.current) {
      prevResetRef.current = resetCounter;
      setSimTimeS(0);
      setFixedMassTrials([]);
      setFixedForceTrials([]);
    }
  }, [resetCounter]);

  // 全域單步
  const prevStepRef = useRef<number>(stepCounter);
  useEffect(() => {
    if (stepCounter !== prevStepRef.current) {
      prevStepRef.current = stepCounter;
      setSimTimeS((prev) =>
        Number(Math.min(motionMaxTimeS, prev + 0.08 * speed).toFixed(4)),
      );
    }
  }, [stepCounter, speed, motionMaxTimeS]);

  // 播放推進（嚴格受 playIntent.isPlaying 控制）
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const realDt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      setSimTimeS((prev) => Math.min(motionMaxTimeS, prev + realDt * speed));
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, speed, motionMaxTimeS]);

  // 數據統計與直線擬合
  const fixedMassAnalysis = useMemo(
    () =>
      analyzePulleySeries(
        fixedMassTrials.map((entry) => entry.trial),
        'fixed_total_mass',
      ),
    [fixedMassTrials],
  );

  const fixedForceAnalysis = useMemo(
    () =>
      analyzePulleySeries(
        fixedForceTrials.map((entry) => entry.trial),
        'fixed_force',
      ),
    [fixedForceTrials],
  );

  useEffect(() => {
    onObservationChange?.({
      mode: experimentMode,
      currentTrial,
      fixedTotalMassTrialCount: fixedMassTrials.length,
      fixedForceTrialCount: fixedForceTrials.length,
      fixedTotalMassPassesOrigin:
        fixedMassTrials.length >= 3 && fixedMassAnalysis.passesThroughOrigin,
      fixedForcePassesInverse:
        fixedForceTrials.length >= 3 &&
        fixedForceAnalysis.passesThroughOrigin &&
        (fixedForceAnalysis.inverseProductMaxRelError ?? 1) < 1e-4,
    });
  }, [
    experimentMode,
    currentTrial,
    fixedMassTrials.length,
    fixedForceTrials.length,
    fixedMassAnalysis,
    fixedForceAnalysis,
    onObservationChange,
  ]);

  const activeTrials =
    experimentMode === 'fixed_total_mass' ? fixedMassTrials : fixedForceTrials;
  const activeAnalysis =
    experimentMode === 'fixed_total_mass' ? fixedMassAnalysis : fixedForceAnalysis;

  // 依 X 軸遞增排序供 LivePlotter 繪製清晰直線／反比曲線（避免隨機採樣折線回繞）
  const chartDataPoints = useMemo(() => {
    const xKind =
      experimentMode === 'fixed_total_mass' ? 'force' : mode2XAxis;
    return [...activeTrials]
      .map((entry) =>
        buildPulleyPlotDataPoint(entry.id, entry.trial, xKind),
      )
      .sort((a, b) => a.t - b.t);
  }, [activeTrials, experimentMode, mode2XAxis]);

  const plotterSeries = useMemo(
    () => [
      {
        key: 'acceleration',
        label: '加速度 a',
        unit: 'm/s²',
        color: '#0f766e',
        precision: 3,
      },
    ],
    [],
  );

  // 操作處理
  const handleTransferWeight = (direction: 'cart_to_hanger' | 'hanger_to_cart') => {
    const next = transferPulleyWeights({
      cartWeightCount,
      hangingWeightCount,
      direction,
      minCartWeights: 0,
      minHangingWeights: 1,
    });
    if (next.changed) {
      setCartWeightCount(next.cartWeightCount);
      setHangingWeightCount(next.hangingWeightCount);
      setSimTimeS(0);
    }
  };

  const handleAdjustMode2CartMass = (deltaKg: number) => {
    setMode2CartMassKg((prev) =>
      Number(Math.max(0.2, Math.min(2.5, prev + deltaKg)).toFixed(2)),
    );
    setSimTimeS(0);
  };

  const handleCaptureTrial = () => {
    if (!currentTrial.isValid) return;

    const trialId = `m12-pulley-${experimentMode}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (experimentMode === 'fixed_total_mass') {
      setFixedMassTrials((prev) => {
        // 若同配置已採集則覆寫更新，否則新增
        const filtered = prev.filter(
          (item) =>
            Math.abs(item.trial.drivingForceN - currentTrial.drivingForceN) > 1e-4,
        );
        return [...filtered, { id: trialId, trial: currentTrial }];
      });
    } else {
      setFixedForceTrials((prev) => {
        const filtered = prev.filter(
          (item) => Math.abs(item.trial.totalMassKg - currentTrial.totalMassKg) > 1e-4,
        );
        return [...filtered, { id: trialId, trial: currentTrial }];
      });
    }

    onRecordDataPoint?.({
      id: trialId,
      t: Number(
        (experimentMode === 'fixed_total_mass'
          ? currentTrial.drivingForceN
          : currentTrial.totalMassKg
        ).toFixed(3),
      ),
      series: {
        acceleration: currentTrial.accelerationState,
        force: currentTrial.drivingForceState,
        tension: currentTrial.tensionState,
      },
      note:
        experimentMode === 'fixed_total_mass'
          ? `固總重(${currentTrial.totalMassKg.toFixed(2)}kg) F=${currentTrial.drivingForceN.toFixed(2)}N`
          : `固拉力(${currentTrial.drivingForceN.toFixed(2)}N) M+m=${currentTrial.totalMassKg.toFixed(2)}kg`,
    });
  };

  const handleClearModeTrials = () => {
    if (experimentMode === 'fixed_total_mass') {
      setFixedMassTrials([]);
    } else {
      setFixedForceTrials([]);
    }
  };

  // FBD 箭頭視覺長度比例（確保箭頭與標籤均在畫布內不裁切）
  const forceScalePxPerN = 4.2;
  const clampArrow = (forceN: number) =>
    Math.min(36, Math.max(10, Math.abs(forceN) * forceScalePxPerN));

  const cartTravelPx = motionSample.isValid
    ? (motionSample.displacementM / PULLEY_CONTROL_PRESETS.trackLengthM) * 290
    : 0;
  const cartX = 95 + cartTravelPx;
  const pulleyX = 540;
  const trackY = 112;
  const hangerY = 166 + cartTravelPx * 0.12;

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-1.5">
      {/* 控制變因模式切換與舞台操作列 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
        <div
          role="tablist"
          aria-label="牛頓第二定律控制變因模式"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            role="tab"
            data-testid="m12-pulley-mode-fixed-mass"
            aria-selected={experimentMode === 'fixed_total_mass'}
            onClick={() => {
              setExperimentMode('fixed_total_mass');
              setSimTimeS(0);
            }}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
              experimentMode === 'fixed_total_mass'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            ① 固定總質量 (M+m = 1.00 kg) · 探 a-F
          </button>
          <button
            type="button"
            role="tab"
            data-testid="m12-pulley-mode-fixed-force"
            aria-selected={experimentMode === 'fixed_force'}
            onClick={() => {
              setExperimentMode('fixed_force');
              setSimTimeS(0);
            }}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
              experimentMode === 'fixed_force'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            ② 固定拉力 F · 探 a-M 與 a-1/M
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m12-pulley-fbd-toggle"
            aria-pressed={showFbd}
            onClick={() => setShowFbd((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border px-2.5 text-xs font-bold ${
              showFbd
                ? 'border-sky-700 bg-sky-50 text-sky-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {showFbd ? (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>隔離體 FBD</span>
          </button>

          <button
            type="button"
            data-testid="m12-pulley-step"
            onClick={() =>
              setSimTimeS((prev) =>
                Number(Math.min(motionMaxTimeS, prev + 0.08).toFixed(4)),
              )
            }
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <StepForward className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            <span>單步</span>
          </button>

          <button
            type="button"
            data-testid="m12-pulley-reset-run"
            onClick={() => setSimTimeS(0)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>回起點</span>
          </button>

          <button
            type="button"
            data-testid="m12-pulley-capture"
            onClick={handleCaptureTrial}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
          >
            <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>採集本組數據</span>
          </button>
        </div>
      </div>

      {/* 變因調整條：模式一移轉砝碼 / 模式二增減車重 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1">
        {experimentMode === 'fixed_total_mass' ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span className="text-xs font-bold text-slate-800">
                車上砝碼：{cartWeightCount} 枚 | 吊盤砝碼：{hangingWeightCount} 枚（每枚 100 g）
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="m12-transfer-to-hanger"
                disabled={cartWeightCount <= 0}
                onClick={() => handleTransferWeight('cart_to_hanger')}
                className="min-h-[44px] min-w-[44px] rounded-lg border border-amber-700 bg-amber-50 px-3 text-xs font-bold text-amber-950 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45"
              >
                移轉 1 枚至吊盤 (拉力 +0.98 N)
              </button>
              <button
                type="button"
                data-testid="m12-transfer-to-cart"
                disabled={hangingWeightCount <= 1}
                onClick={() => handleTransferWeight('hanger_to_cart')}
                className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
              >
                移回 1 枚至滑車 (拉力 -0.98 N)
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-700">固定吊盤 m：</span>
              {FIXED_HANGER_MASS_OPTIONS_KG.map((mOpt) => (
                <button
                  key={mOpt}
                  type="button"
                  data-testid={`m12-fixed-hanger-${mOpt}`}
                  aria-pressed={Math.abs(fixedHangerMassKg - mOpt) < 1e-4}
                  onClick={() => {
                    setFixedHangerMassKg(mOpt);
                    setFixedForceTrials([]);
                    setSimTimeS(0);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 font-mono text-xs font-bold ${
                    Math.abs(fixedHangerMassKg - mOpt) < 1e-4
                      ? 'border-amber-700 bg-amber-600 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {mOpt.toFixed(2)} kg ({(mOpt * M12_DEFAULT_GRAVITY).toFixed(2)} N)
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-700">調整總重 M+m：</span>
              <button
                type="button"
                data-testid="m12-cart-mass-minus"
                onClick={() => handleAdjustMode2CartMass(-0.25)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
                aria-label="減少滑車配重 0.25 kg"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {FIXED_FORCE_TOTAL_MASS_PRESETS_KG.map((totalOpt) => {
                const targetCartKg = Number((totalOpt - fixedHangerMassKg).toFixed(2));
                if (targetCartKg <= 0.05) return null;
                const isSelected =
                  Math.abs(currentTrial.totalMassKg - totalOpt) < 1e-3;
                return (
                  <button
                    key={totalOpt}
                    type="button"
                    data-testid={`m12-total-mass-${totalOpt}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setMode2CartMassKg(targetCartKg);
                      setSimTimeS(0);
                    }}
                    className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                      isSelected
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {totalOpt.toFixed(2)} kg
                  </button>
                );
              })}
              <button
                type="button"
                data-testid="m12-cart-mass-plus"
                onClick={() => handleAdjustMode2CartMass(0.25)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
                aria-label="增加滑車配重 0.25 kg"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* 主舞台：上方巨幅滑車－定滑輪裝置 + 下方全寬即時關係圖（採集表改可收合） */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-hidden lg:grid-cols-12">
        <div className="flex min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 lab-grid-light lg:col-span-7">
          <div className="shrink-0 mb-1 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1">
            <div className="flex flex-wrap items-baseline gap-3">
              <span data-testid="m12-pulley-accel" className="font-mono text-lg font-extrabold text-teal-800 tabular-nums">
                a = {formatPhysicalState(currentTrial.accelerationState).text}
              </span>
              <span data-testid="m12-pulley-force" className="font-mono text-base font-extrabold text-amber-800 tabular-nums">
                F = {formatPhysicalState(currentTrial.drivingForceState).text}
              </span>
              <span data-testid="m12-pulley-tension" className="font-mono text-sm font-bold text-rose-800 tabular-nums">
                T = {formatPhysicalState(currentTrial.tensionState).text}
              </span>
              <span data-testid="m12-pulley-total-mass" className="font-mono text-sm font-bold text-slate-700 tabular-nums">
                M+m = {currentTrial.totalMassKg.toFixed(2)} kg
              </span>
            </div>
          </div>

          <div className="flex flex-1 min-h-0 items-center justify-center">
            <svg
              viewBox="0 0 760 280"
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full select-none"
              role="img"
              aria-label="氣墊滑車連接定滑輪與吊掛砝碼實驗裝置及隔離體受力圖"
            >
          {/* 實驗桌與無摩擦軌道 */}
          <rect x={24} y={trackY} width={512} height={18} rx={4} fill="#cbd5e1" stroke="#64748b" strokeWidth={1.5} />
          <line x1={536} y1={trackY + 18} x2={536} y2={272} stroke="#64748b" strokeWidth={3} />
          {/* 軌道刻度 */}
          {[0, 0.3, 0.6, 0.9, 1.2].map((m) => {
            const sx = 95 + (m / PULLEY_CONTROL_PRESETS.trackLengthM) * 290;
            return (
              <g key={m}>
                <line x1={sx} y1={trackY} x2={sx} y2={trackY + 7} stroke="#334155" strokeWidth={1.5} />
                <text
                  x={sx}
                  y={trackY + 30}
                  textAnchor="middle"
                  fontSize={10}
                  fontFamily="ui-monospace, monospace"
                  fontWeight={700}
                  fill="#475569"
                >
                  {m.toFixed(1)}m
                </text>
              </g>
            );
          })}

          {/* 定滑輪（桌緣右上） */}
          <line x1={522} y1={trackY} x2={pulleyX} y2={trackY - 12} stroke="#475569" strokeWidth={4} />
          <circle cx={pulleyX} cy={trackY - 12} r={14} fill="#f1f5f9" stroke="#0f172a" strokeWidth={2.5} />
          <circle cx={pulleyX} cy={trackY - 12} r={3.5} fill="#0f172a" />

          {/* 滑車主體與車上配重塊 */}
          <g>
            <rect
              x={cartX - 36}
              y={trackY - 38}
              width={72}
              height={28}
              rx={5}
              fill="#0f766e"
              stroke="#134e4a"
              strokeWidth={2}
            />
            <circle cx={cartX - 20} cy={trackY - 6} r={6} fill="#334155" />
            <circle cx={cartX + 20} cy={trackY - 6} r={6} fill="#334155" />
            <text
              x={cartX}
              y={trackY - 20}
              textAnchor="middle"
              fontSize={10.5}
              fontWeight={800}
              fill="#ffffff"
            >
              M = {activeCartMassKg.toFixed(2)} kg
            </text>

            {/* 車上砝碼視覺積木 */}
            {Array.from(
              {
                length:
                  experimentMode === 'fixed_total_mass'
                    ? cartWeightCount
                    : Math.min(6, Math.max(0, Math.round((mode2CartMassKg - 0.25) / 0.25))),
              },
              (_, idx) => (
                <rect
                  key={idx}
                  x={cartX - 28 + (idx % 4) * 14}
                  y={trackY - 50 - Math.floor(idx / 4) * 11}
                  width={12}
                  height={10}
                  rx={2}
                  fill="#f59e0b"
                  stroke="#92400e"
                  strokeWidth={1.2}
                />
              ),
            )}
          </g>

          {/* 細繩連接滑車與吊盤 */}
          <polyline
            points={`${cartX + 36},${trackY - 26} ${pulleyX},${trackY - 26}`}
            fill="none"
            stroke="#334155"
            strokeWidth={2}
          />
          <line
            x1={pulleyX + 14}
            y1={trackY - 12}
            x2={pulleyX + 14}
            y2={hangerY}
            stroke="#334155"
            strokeWidth={2}
          />

          {/* 吊掛砝碼盤 */}
          <g>
            <rect
              x={pulleyX - 4}
              y={hangerY}
              width={36}
              height={28}
              rx={4}
              fill="#d97706"
              stroke="#78350f"
              strokeWidth={2}
            />
            <text
              x={pulleyX + 14}
              y={hangerY + 18}
              textAnchor="middle"
              fontSize={10}
              fontWeight={800}
              fill="#ffffff"
            >
              m={activeHangingMassKg.toFixed(2)}
            </text>
          </g>

          {/* 隔離體受力箭頭 FBD */}
          {showFbd && currentTrial.isValid ? (
            <g>
              {/* 滑車：重力 Mg 向下 */}
              {(() => {
                const lenW = clampArrow(currentTrial.cartWeightN);
                const lenN = clampArrow(currentTrial.cartNormalN);
                const lenT = clampArrow(currentTrial.tensionN);
                const lenMg = clampArrow(currentTrial.hangingWeightN);
                const cx = cartX;
                const cy = trackY - 24;
                const hx = pulleyX + 14;
                return (
                  <g>
                    {/* 車正向力 N ↑ */}
                    <line x1={cx} y1={cy - 18} x2={cx} y2={cy - 18 - lenN} stroke="#059669" strokeWidth={2.5} />
                    <polygon points={`${cx - 4},${cy - 18 - lenN} ${cx},${cy - 25 - lenN} ${cx + 4},${cy - 18 - lenN}`} fill="#059669" />
                    <text x={cx - 8} y={cy - 22 - lenN} textAnchor="end" fontSize={10} fontWeight={800} fill="#065f46">
                      N={currentTrial.cartNormalN.toFixed(2)}N
                    </text>

                    {/* 車重力 Mg ↓ */}
                    <line x1={cx} y1={trackY + 4} x2={cx} y2={trackY + 4 + lenW} stroke="#4f46e5" strokeWidth={2.5} />
                    <polygon points={`${cx - 4},${trackY + 4 + lenW} ${cx},${trackY + 11 + lenW} ${cx + 4},${trackY + 4 + lenW}`} fill="#4f46e5" />
                    <text x={cx + 8} y={trackY + 14 + lenW} fontSize={10} fontWeight={800} fill="#3730a3">
                      Mg={currentTrial.cartWeightN.toFixed(2)}N
                    </text>

                    {/* 車受繩張力 T → */}
                    <line x1={cartX + 38} y1={cy} x2={cartX + 38 + lenT} y2={cy} stroke="#e11d48" strokeWidth={2.8} />
                    <polygon points={`${cartX + 38 + lenT},${cy - 5} ${cartX + 46 + lenT},${cy} ${cartX + 38 + lenT},${cy + 5}`} fill="#e11d48" />
                    <text x={cartX + 44 + lenT} y={cy - 7} fontSize={10.5} fontWeight={800} fill="#be123c">
                      T={currentTrial.tensionN.toFixed(2)}N
                    </text>

                    {/* 吊盤受繩張力 T ↑ */}
                    <line x1={hx} y1={hangerY - 2} x2={hx} y2={hangerY - 2 - lenT} stroke="#e11d48" strokeWidth={2.8} />
                    <polygon points={`${hx - 4},${hangerY - 2 - lenT} ${hx},${hangerY - 9 - lenT} ${hx + 4},${hangerY - 2 - lenT}`} fill="#e11d48" />
                    <text x={hx - 24} y={hangerY - 4} textAnchor="end" fontSize={10} fontWeight={800} fill="#be123c">
                      T={currentTrial.tensionN.toFixed(2)}N
                    </text>

                    {/* 吊盤重力 mg ↓ */}
                    <line x1={hx} y1={hangerY + 30} x2={hx} y2={hangerY + 30 + lenMg} stroke="#b45309" strokeWidth={2.8} />
                    <polygon points={`${hx - 4},${hangerY + 30 + lenMg} ${hx},${hangerY + 37 + lenMg} ${hx + 4},${hangerY + 30 + lenMg}`} fill="#b45309" />
                    <text x={hx - 24} y={hangerY + 34 + lenMg} textAnchor="end" fontSize={10} fontWeight={800} fill="#92400e">
                      mg={currentTrial.hangingWeightN.toFixed(2)}N
                    </text>
                  </g>
                );
              })()}
            </g>
          ) : null}

          {/* 右側耦合方程式與即時計時摘要 */}
          <g transform="translate(596, 16)">
            <rect x={0} y={0} width={152} height={192} rx={10} fill="#f8fafc" stroke="#cbd5e1" />
            <text x={12} y={20} fontSize={11} fontWeight={800} fill="#0f172a">
              隔離體力學分析
            </text>
            <text x={12} y={40} fontSize={10} fontWeight={700} fill="#0f766e">
              滑車：T = M·a
            </text>
            <text x={12} y={56} fontSize={10} fontWeight={700} fill="#b45309">
              吊盤：mg - T = m·a
            </text>
            <line x1={12} y1={66} x2={140} y2={66} stroke="#cbd5e1" />
            <text x={12} y={84} fontSize={10.5} fontWeight={800} fill="#0f172a">
              系統：(M+m)a = mg
            </text>
            <text x={12} y={104} fontSize={10} fill="#334155">
              總質量 = {currentTrial.totalMassKg.toFixed(2)} kg
            </text>
            <text x={12} y={122} fontSize={10} fill="#334155">
              拉力 F = {currentTrial.drivingForceN.toFixed(2)} N
            </text>
            <text x={12} y={140} fontSize={10.5} fontWeight={800} fill="#be123c">
              張力 T = {currentTrial.tensionN.toFixed(2)} N
            </text>
            <text x={12} y={158} fontSize={10} fill="#64748b">
              (注意：加速時 T &lt; mg)
            </text>
            <text x={12} y={178} fontSize={11} fontWeight={800} fill="#0369a1">
              a = {currentTrial.accelerationMps2.toFixed(3)} m/s²
            </text>
          </g>
            </svg>
          </div>

          <label className="shrink-0 mt-1 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-bold text-slate-700">
            <span className="shrink-0">進度 t</span>
            <input
              type="range"
              aria-label="滑車運動時間軸"
              min={0}
              max={motionMaxTimeS}
              step={0.02}
              value={simTimeS}
              onChange={(e) => setSimTimeS(Number(e.target.value))}
              className="h-11 flex-1 cursor-pointer accent-teal-700"
            />
            <span className="w-12 shrink-0 text-right font-mono font-extrabold text-teal-800 tabular-nums">
              {simTimeS.toFixed(2)}s
            </span>
          </label>
        </div>

        {/* 右側：即時關係圖表 (a-F 或 a-1/M / a-M) + 精簡迴歸摘要 */}
        <div className="flex min-h-0 flex-col gap-1.5 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm lg:col-span-5">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-xs font-extrabold text-slate-900">
              {experimentMode === 'fixed_total_mass'
                ? 'a vs 拉力 F'
                : mode2XAxis === 'inv_mass'
                  ? 'a vs 1/(M+m)'
                  : 'a vs (M+m)'}
            </span>
            <div className="flex items-center gap-1">
              {experimentMode === 'fixed_force' ? (
                <>
                  <button
                    type="button"
                    data-testid="m12-axis-inv-mass"
                    aria-pressed={mode2XAxis === 'inv_mass'}
                    onClick={() => setMode2XAxis('inv_mass')}
                    className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 text-xs font-bold ${
                      mode2XAxis === 'inv_mass' ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                    }`}
                  >
                    1/(M+m)
                  </button>
                  <button
                    type="button"
                    data-testid="m12-axis-total-mass"
                    aria-pressed={mode2XAxis === 'total_mass'}
                    onClick={() => setMode2XAxis('total_mass')}
                    className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 text-xs font-bold ${
                      mode2XAxis === 'total_mass' ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                    }`}
                  >
                    M+m
                  </button>
                </>
              ) : null}
              <button
                type="button"
                data-testid="m12-pulley-clear-trials"
                disabled={activeTrials.length === 0}
                onClick={handleClearModeTrials}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-700 hover:bg-rose-50 disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>清除 ({activeTrials.length})</span>
              </button>
            </div>
          </div>

          <div className="flex flex-1 min-h-0 flex-col">
            <LivePlotter
              dataPoints={chartDataPoints}
              series={plotterSeries}
              xLabel={
                experimentMode === 'fixed_total_mass'
                  ? '拉力 F'
                  : mode2XAxis === 'inv_mass'
                    ? '1/(M+m)'
                    : '總質量 (M+m)'
              }
              xUnit={
                experimentMode === 'fixed_total_mass'
                  ? 'N'
                  : mode2XAxis === 'inv_mass'
                    ? 'kg⁻¹'
                    : 'kg'
              }
              xPrecision={2}
              hideControls
              showTrendline={experimentMode === 'fixed_total_mass' || mode2XAxis === 'inv_mass'}
              emptyTitle="尚未採集本組數據"
              emptyHint="調整砝碼後點擊「採集本組數據」觀察線性正比"
            />
          </div>

          <div
            data-testid="m12-pulley-regression-summary"
            className={`shrink-0 rounded-xl border px-2.5 py-1.5 font-mono text-xs font-bold ${
              activeAnalysis.passesThroughOrigin && activeTrials.length >= 3
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-slate-200 bg-slate-50 text-slate-800'
            }`}
          >
            {activeAnalysis.regression
              ? `${activeAnalysis.regression.equationText} · ${activeAnalysis.passesThroughOrigin ? '通過原點 ✓' : '持續採集'}`
              : '採集 ≥ 2 組數據以自動擬合直線斜率'}
          </div>
        </div>
      </div>
    </div>
  );
}
