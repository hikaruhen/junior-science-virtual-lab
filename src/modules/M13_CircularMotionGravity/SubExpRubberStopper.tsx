import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  CheckCircle2,
  ClipboardList,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  StepForward,
  X,
} from 'lucide-react';
import {
  formatPhysicalState,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  computeRubberStopperExperiment,
  stepRubberStopperDynamics,
  type StopperBalanceStatus,
} from './m13Engine';

export interface RubberStopperTrialSnapshot {
  id: string;
  weightCount: number;
  hangingMassKg: number;
  stopperMassKg: number;
  radiusM: number;
  driveFrequencyHz: number;
  equilibriumFrequencyHz: number;
  isBalanced: boolean;
}

export interface SubExpRubberStopperObservation {
  weightCount: number;
  hangingMassKg: number;
  stopperMassKg: number;
  radiusM: number;
  driveFrequencyHz: number;
  equilibriumFrequencyHz: number | null;
  equilibriumPeriodS: number | null;
  hangingWeightForceN: number | null;
  requiredCentripetalForceN: number | null;
  clipStatus: StopperBalanceStatus;
  isBalanced: boolean;
  recordedBalancedTrials: RubberStopperTrialSnapshot[];
}

export interface SubExpRubberStopperProps {
  playIntent: PlayIntentState;
  resetCounter: number;
  localPlayOverride: boolean | null;
  onToggleLocalPlay: () => void;
  onStopLocalPlay: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpRubberStopperObservation) => void;
}

const UNIT_WEIGHT_KG = 0.05; // 每個砝碼 50 g = 0.05 kg
const SVG_W = 620;
const SVG_H = 410;
const TUBE_X = 310;
const ORBIT_CY = 94;
const TUBE_TOP_Y = 100;
const TUBE_BOTTOM_Y = 208;
const CLIP_REF_Y = 248;
const PX_PER_M = 230;
const STEP_DT = 0.05;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function SubExpRubberStopper({
  playIntent,
  resetCounter,
  localPlayOverride,
  onToggleLocalPlay,
  onStopLocalPlay,
  onRecordDataPoint,
  onObservationChange,
}: SubExpRubberStopperProps) {
  const [weightCount, setWeightCount] = useState<number>(1);
  const [stopperMassG, setStopperMassG] = useState<number>(20);
  const [radiusM, setRadiusM] = useState<number>(0.4);
  const [driveFrequencyHz, setDriveFrequencyHz] = useState<number>(1.0);

  const [spinAngleRad, setSpinAngleRad] = useState<number>(0.35);
  const [currentRadiusM, setCurrentRadiusM] = useState<number>(0.4);
  const [recordedTrials, setRecordedTrials] = useState<
    RubberStopperTrialSnapshot[]
  >([]);
  const [showTrialsPopover, setShowTrialsPopover] = useState<boolean>(false);

  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const lastStepCounterRef = useRef<number>(playIntent.stepCounter);
  const lastResetCounterRef = useRef<number>(resetCounter);

  const isPlaying = localPlayOverride ?? playIntent.isPlaying;
  const hangingMassKg = Number((weightCount * UNIT_WEIGHT_KG).toFixed(3));
  const stopperMassKg = Number((stopperMassG / 1000).toFixed(4));

  const analysis = useMemo(
    () =>
      computeRubberStopperExperiment({
        stopperMassKg,
        hangingMassKg,
        radiusM,
        driveFrequencyHz,
      }),
    [stopperMassKg, hangingMassKg, radiusM, driveFrequencyHz],
  );

  // 重設實驗
  useEffect(() => {
    if (resetCounter === lastResetCounterRef.current) return;
    lastResetCounterRef.current = resetCounter;
    setWeightCount(1);
    setStopperMassG(20);
    setRadiusM(0.4);
    setDriveFrequencyHz(1.0);
    setCurrentRadiusM(0.4);
    setSpinAngleRad(0.35);
    setRecordedTrials([]);
  }, [resetCounter]);

  // 同步目標半徑到動態半徑
  useEffect(() => {
    setCurrentRadiusM(radiusM);
  }, [radiusM]);

  // 單步推進
  useEffect(() => {
    if (playIntent.stepCounter === lastStepCounterRef.current) return;
    lastStepCounterRef.current = playIntent.stepCounter;
    const dt = STEP_DT * playIntent.speed;
    setSpinAngleRad(
      (prev) => (prev + 2 * Math.PI * driveFrequencyHz * dt) % (2 * Math.PI),
    );
    setCurrentRadiusM((prevR) =>
      stepRubberStopperDynamics({
        stopperMassKg,
        hangingMassKg,
        radiusM,
        driveFrequencyHz,
        currentRadiusM: prevR,
        dt,
      }).nextRadiusM,
    );
  }, [
    playIntent.stepCounter,
    playIntent.speed,
    driveFrequencyHz,
    stopperMassKg,
    hangingMassKg,
    radiusM,
  ]);

  // 60fps 旋轉與紙夾滑移動畫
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
        const dt = Math.min(0.05, (now - lastFrameRef.current) / 1000) * playIntent.speed;
        setSpinAngleRad(
          (prev) => (prev + 2 * Math.PI * driveFrequencyHz * dt) % (2 * Math.PI),
        );
        setCurrentRadiusM((prevR) =>
          stepRubberStopperDynamics({
            stopperMassKg,
            hangingMassKg,
            radiusM,
            driveFrequencyHz,
            currentRadiusM: prevR,
            dt,
          }).nextRadiusM,
        );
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
  }, [
    isPlaying,
    playIntent.speed,
    driveFrequencyHz,
    stopperMassKg,
    hangingMassKg,
    radiusM,
  ]);

  // 回報觀察狀態（供任務檢核）
  useEffect(() => {
    if (!analysis.isValid) return;
    onObservationChange?.({
      weightCount,
      hangingMassKg,
      stopperMassKg,
      radiusM,
      driveFrequencyHz,
      equilibriumFrequencyHz: analysis.equilibriumFrequencyHz,
      equilibriumPeriodS: analysis.equilibriumPeriodS,
      hangingWeightForceN: analysis.hangingWeightForceN,
      requiredCentripetalForceN: analysis.requiredCentripetalForceN,
      clipStatus: analysis.clipStatus,
      isBalanced: analysis.isBalanced,
      recordedBalancedTrials: recordedTrials.filter((t) => t.isBalanced),
    });
  }, [
    analysis,
    weightCount,
    hangingMassKg,
    stopperMassKg,
    radiusM,
    driveFrequencyHz,
    recordedTrials,
    onObservationChange,
  ]);

  const handleRecordSnapshot = () => {
    if (!analysis.isValid || analysis.equilibriumFrequencyHz === null) return;
    const snap: RubberStopperTrialSnapshot = {
      id: `m13-stop-${Date.now()}`,
      weightCount,
      hangingMassKg,
      stopperMassKg,
      radiusM,
      driveFrequencyHz,
      equilibriumFrequencyHz: analysis.equilibriumFrequencyHz,
      isBalanced: analysis.isBalanced,
    };
    setRecordedTrials((prev) => [...prev.slice(-7), snap]);

    onRecordDataPoint?.({
      id: snap.id,
      t: Number(hangingMassKg.toFixed(3)),
      series: {
        driveFrequency: driveFrequencyHz,
        equilibriumFrequency: Number(analysis.equilibriumFrequencyHz.toFixed(3)),
        hangingForce: analysis.hangingWeightForceN ?? 0,
        requiredCentripetalForce: analysis.requiredCentripetalForceN ?? 0,
      },
      note: `${weightCount}個砝碼(${Math.round(hangingMassKg * 1000)}g), r=${radiusM.toFixed(2)}m, ${analysis.isBalanced ? '平衡停穩' : '未平衡'}`,
    });
  };

  // 比對最後兩筆相同 m、r 且平衡的實驗數據之質量比與頻率比
  const ratioComparison = useMemo(() => {
    const balanced = recordedTrials.filter((t) => t.isBalanced);
    if (balanced.length < 2) return null;
    const prev = balanced[balanced.length - 2];
    const curr = balanced[balanced.length - 1];
    if (
      Math.abs(prev.stopperMassKg - curr.stopperMassKg) > 1e-6 ||
      Math.abs(prev.radiusM - curr.radiusM) > 1e-6 ||
      prev.hangingMassKg <= 0 ||
      prev.driveFrequencyHz <= 0
    ) {
      return null;
    }
    return {
      massRatio: curr.hangingMassKg / prev.hangingMassKg,
      freqRatio: curr.driveFrequencyHz / prev.driveFrequencyHz,
      eqFreqRatio: curr.equilibriumFrequencyHz / prev.equilibriumFrequencyHz,
    };
  }, [recordedTrials]);

  // 幾何視覺計算
  const targetRx = clamp(radiusM * PX_PER_M, 42, 196);
  const targetRy = targetRx * 0.27;
  const activeRx = clamp(currentRadiusM * PX_PER_M, 32, 224);
  const activeRy = activeRx * 0.27;

  const cosA = Math.cos(spinAngleRad);
  const sinA = Math.sin(spinAngleRad);
  const stopperX = TUBE_X + activeRx * cosA;
  const stopperY = ORBIT_CY + activeRy * sinA;

  // 切線單位向量（在透視橢圓上）
  const rawTx = -activeRx * sinA;
  const rawTy = activeRy * cosA;
  const tLen = Math.hypot(rawTx, rawTy) || 1;
  const uTanX = rawTx / tLen;
  const uTanY = rawTy / tLen;
  const velArrowLen = clamp(24 + driveFrequencyHz * 14, 24, 72);

  // 向心力向量（沿細繩指向玻璃管頂孔）
  const toCenterX = TUBE_X - stopperX;
  const toCenterY = ORBIT_CY - stopperY;
  const distToCenter = Math.hypot(toCenterX, toCenterY) || 1;
  const fcArrowLen = Math.min(distToCenter * 0.72, clamp(22 + (analysis.requiredCentripetalForceN ?? 0) * 18, 22, 74));

  // 紙夾與砝碼上下位置：橡皮塞向外滑出 (currentRadiusM > radiusM) -> 紙夾上升 (y 變小)
  const clipOffsetM = currentRadiusM - radiusM;
  const clipY = clamp(CLIP_REF_Y - clipOffsetM * 160, TUBE_BOTTOM_Y + 14, 276);
  const weightStackTopY = clipY + 24;

  const statusMeta = (() => {
    switch (analysis.clipStatus) {
      case 'balanced':
        return {
          badge: '紙夾停穩平衡（Fc = Mg）',
          cls: 'border-emerald-300 bg-emerald-50 text-emerald-950',
        };
      case 'sliding_out':
        return {
          badge: '轉速過快：橡皮塞向外滑出、紙夾上升',
          cls: 'border-amber-300 bg-amber-50 text-amber-950',
        };
      case 'retracting':
        return {
          badge: '轉速過慢：橡皮塞向內縮回、紙夾下降',
          cls: 'border-sky-300 bg-sky-50 text-sky-950',
        };
      case 'stopped':
        return {
          badge: '尚未手搖：砝碼向下拉緊細繩',
          cls: 'border-slate-300 bg-slate-100 text-slate-900',
        };
      default:
        return {
          badge: '參數無效',
          cls: 'border-rose-300 bg-rose-50 text-rose-950',
        };
    }
  })();

  const eqFreqText = formatPhysicalState(analysis.equilibriumFreqState).text;
  const eqPeriodText = formatPhysicalState(analysis.equilibriumPeriodState).text;
  const hangForceText = formatPhysicalState(analysis.hangingForceState).text;
  const reqForceText = formatPhysicalState(analysis.requiredForceState).text;

  return (
    <div
      data-testid="m13-sub2-rubber-stopper"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2"
    >
      {/* 頂部精簡數據與操作列 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-baseline gap-1.5 rounded-lg border border-rose-200 bg-rose-50/80 px-2.5 py-1">
            <span className="text-xs font-bold text-rose-800">Mg</span>
            <span
              data-testid="m13-sub2-hanging-force"
              className="font-mono text-lg font-extrabold text-rose-950 tabular-nums"
            >
              {hangForceText}
            </span>
          </div>

          <div className="flex items-baseline gap-1.5 rounded-lg border border-teal-200 bg-teal-50/80 px-2.5 py-1">
            <span className="text-xs font-bold text-teal-800">Fc需</span>
            <span
              data-testid="m13-sub2-required-force"
              className="font-mono text-lg font-extrabold text-teal-950 tabular-nums"
            >
              {reqForceText}
            </span>
          </div>

          <div className="flex items-baseline gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
            <span className="text-xs font-bold text-slate-600">f</span>
            <span
              data-testid="m13-sub2-drive-freq"
              className="font-mono text-lg font-extrabold text-slate-950 tabular-nums"
            >
              {driveFrequencyHz.toFixed(2)} Hz
            </span>
          </div>

          <div className="hidden items-baseline gap-1 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1 sm:flex">
            <span className="text-xs font-bold text-emerald-800">
              f<sub>eq</sub>
            </span>
            <span
              data-testid="m13-sub2-eq-freq"
              className="font-mono text-base font-extrabold text-emerald-950 tabular-nums"
            >
              {eqFreqText}
            </span>
            <span className="hidden font-mono text-xs text-emerald-700 xl:inline">
              (T<sub>eq</sub> {eqPeriodText})
            </span>
          </div>

          <span
            data-testid="m13-sub2-status-badge"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${statusMeta.cls}`}
          >
            {analysis.clipDirection === 1 ? (
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : analysis.clipDirection === -1 ? (
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{statusMeta.badge}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m13-sub2-play-toggle"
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
                <span>手搖</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="m13-sub2-step"
            onClick={() => {
              setSpinAngleRad(
                (prev) =>
                  (prev + 2 * Math.PI * driveFrequencyHz * STEP_DT) %
                  (2 * Math.PI),
              );
              setCurrentRadiusM((prevR) =>
                stepRubberStopperDynamics({
                  stopperMassKg,
                  hangingMassKg,
                  radiusM,
                  driveFrequencyHz,
                  currentRadiusM: prevR,
                  dt: STEP_DT,
                }).nextRadiusM,
              );
            }}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <StepForward className="h-4 w-4" aria-hidden="true" />
            <span>單步</span>
          </button>

          <button
            type="button"
            data-testid="m13-sub2-reset-radius"
            onClick={() => {
              onStopLocalPlay();
              setCurrentRadiusM(radiusM);
            }}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>歸位</span>
          </button>

          <button
            type="button"
            data-testid="m13-sub2-trials-drawer-btn"
            aria-expanded={showTrialsPopover}
            onClick={() => setShowTrialsPopover((v) => !v)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
              showTrialsPopover
                ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            <span>比較表 ({recordedTrials.length})</span>
          </button>

          <button
            type="button"
            data-testid="m13-sub2-record"
            onClick={handleRecordSnapshot}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-100"
          >
            <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
            <span>記錄</span>
          </button>
        </div>
      </div>

      {/* 全寬巨型玻璃管手搖橡皮塞裝置舞台 */}
      <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-300 bg-slate-50 shadow-sm">
        {/* 右上角可收合「倍率比較紀錄」浮動面板 */}
        {showTrialsPopover ? (
          <div className="absolute right-3 top-2.5 z-20 w-80 rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-lg backdrop-blur">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-900">
                已記錄實驗比較 ({recordedTrials.length} 筆)
              </span>
              <button
                type="button"
                aria-label="關閉比較表"
                onClick={() => setShowTrialsPopover(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {ratioComparison ? (
              <div className="mb-2 rounded-lg bg-emerald-100 px-2.5 py-1.5 font-mono text-xs font-extrabold text-emerald-950">
                M 倍率 {ratioComparison.massRatio.toFixed(2)}× → 頻率倍率{' '}
                {ratioComparison.freqRatio.toFixed(2)}×
              </div>
            ) : null}
            {recordedTrials.length === 0 ? (
              <p className="text-xs text-slate-600">
                調整轉速使紙夾停穩後按「記錄」，可驗證砝碼變 4 倍時穩定頻率變 2 倍（f ∝ √M）。
              </p>
            ) : (
              <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto font-mono text-xs">
                {recordedTrials.map((tr, i) => (
                  <div
                    key={tr.id}
                    className="flex items-center justify-between py-1.5 text-slate-800"
                  >
                    <span>
                      #{i + 1} M={Math.round(tr.hangingMassKg * 1000)}g · r={tr.radiusM.toFixed(2)}m
                    </span>
                    <span
                      className={
                        tr.isBalanced ? 'font-bold text-emerald-700' : 'text-slate-600'
                      }
                    >
                      {tr.driveFrequencyHz.toFixed(2)} Hz {tr.isBalanced ? '✓' : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full max-h-full select-none"
          role="img"
          aria-label="玻璃管穿細繩手搖橡皮塞向心力實驗示意圖"
        >
          <defs>
            <marker
              id="m13-stop-arrow-vel"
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
              id="m13-stop-arrow-fc"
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

          {/* 目標水平圓周軌道（虛線參考） */}
          <ellipse
            cx={TUBE_X}
            cy={ORBIT_CY}
            rx={targetRx}
            ry={targetRy}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />
          {/* 實際動態旋轉軌道 */}
          <ellipse
            cx={TUBE_X}
            cy={ORBIT_CY}
            rx={activeRx}
            ry={activeRy}
            fill="rgba(13, 148, 136, 0.04)"
            stroke="#0f766e"
            strokeWidth="1.6"
            opacity="0.7"
          />

          {/* 半徑標註 */}
          <line
            x1={TUBE_X}
            y1={ORBIT_CY - targetRy - 18}
            x2={TUBE_X + targetRx}
            y2={ORBIT_CY - targetRy - 18}
            stroke="#475569"
            strokeWidth="1.3"
          />
          <line
            x1={TUBE_X}
            y1={ORBIT_CY - targetRy - 23}
            x2={TUBE_X}
            y2={ORBIT_CY - targetRy - 13}
            stroke="#475569"
            strokeWidth="1.3"
          />
          <line
            x1={TUBE_X + targetRx}
            y1={ORBIT_CY - targetRy - 23}
            x2={TUBE_X + targetRx}
            y2={ORBIT_CY - targetRy - 13}
            stroke="#475569"
            strokeWidth="1.3"
          />
          <text
            x={TUBE_X + targetRx / 2}
            y={ORBIT_CY - targetRy - 24}
            textAnchor="middle"
            fontSize="11.5"
            fontWeight="700"
            fill="#334155"
          >
            目標半徑 r = {radiusM.toFixed(2)} m
          </text>

          {/* 垂直細繩 */}
          <line
            x1={TUBE_X}
            y1={ORBIT_CY}
            x2={TUBE_X}
            y2={weightStackTopY}
            stroke="#334155"
            strokeWidth="2.4"
          />

          {/* 玻璃管本體 */}
          <rect
            x={TUBE_X - 11}
            y={TUBE_TOP_Y}
            width={22}
            height={TUBE_BOTTOM_Y - TUBE_TOP_Y}
            rx={4}
            fill="rgba(186, 230, 253, 0.45)"
            stroke="#0284c7"
            strokeWidth="2"
          />
          <ellipse
            cx={TUBE_X}
            cy={TUBE_TOP_Y}
            rx={13}
            ry={4}
            fill="#e0f2fe"
            stroke="#0284c7"
            strokeWidth="1.8"
          />
          <ellipse
            cx={TUBE_X}
            cy={TUBE_BOTTOM_Y}
            rx={13}
            ry={4}
            fill="#e0f2fe"
            stroke="#0284c7"
            strokeWidth="1.8"
          />

          {/* 握持玻璃管之手部示意 */}
          <rect
            x={TUBE_X - 16}
            y={144}
            width={32}
            height={42}
            rx={10}
            fill="#fed7aa"
            stroke="#c2410c"
            strokeWidth="1.8"
          />
          <text
            x={TUBE_X + 26}
            y={168}
            fontSize="11.5"
            fontWeight="700"
            fill="#334155"
          >
            玻璃管（手搖處）
          </text>

          {/* 目標平衡基準線 */}
          <line
            x1={TUBE_X - 66}
            y1={CLIP_REF_Y}
            x2={TUBE_X + 66}
            y2={CLIP_REF_Y}
            stroke={analysis.isBalanced ? '#059669' : '#64748b'}
            strokeWidth="1.6"
            strokeDasharray="4 3"
          />
          <text
            x={TUBE_X - 72}
            y={CLIP_REF_Y + 4}
            textAnchor="end"
            fontSize="11"
            fontWeight="700"
            fill={analysis.isBalanced ? '#065f46' : '#475569'}
          >
            紙夾基準線
          </text>

          {/* 紙夾標記 */}
          <g data-testid="m13-paper-clip">
            <rect
              x={TUBE_X - 18}
              y={clipY - 6}
              width={36}
              height={12}
              rx={6}
              fill={analysis.isBalanced ? '#10b981' : '#f59e0b'}
              stroke="#0f172a"
              strokeWidth="1.5"
            />
            <text
              x={TUBE_X + 26}
              y={clipY + 4}
              fontSize="11.5"
              fontWeight="800"
              fill={analysis.isBalanced ? '#065f46' : '#92400e'}
            >
              紙夾標記
              {analysis.clipDirection === 1
                ? ' ↑上升'
                : analysis.clipDirection === -1
                  ? ' ↓下降'
                  : ' ●停穩'}
            </text>
          </g>

          {/* 下方懸掛砝碼組 */}
          <g data-testid="m13-hanging-weights">
            {Array.from({ length: weightCount }).map((_, idx) => {
              const wy = weightStackTopY + idx * 9;
              return (
                <rect
                  key={idx}
                  x={TUBE_X - 24}
                  y={wy}
                  width={48}
                  height={7.5}
                  rx={2}
                  fill={idx % 2 === 0 ? '#475569' : '#64748b'}
                  stroke="#1e293b"
                  strokeWidth="1"
                />
              );
            })}
            <text
              x={TUBE_X + 34}
              y={weightStackTopY + Math.max(12, weightCount * 4.5)}
              fontSize="11.5"
              fontWeight="800"
              fill="#0f172a"
            >
              砝碼 {weightCount} 個 (M = {Math.round(hangingMassKg * 1000)} g)
            </text>
            <text
              x={TUBE_X + 34}
              y={weightStackTopY + Math.max(12, weightCount * 4.5) + 15}
              fontSize="11"
              fontWeight="700"
              fill="#be123c"
            >
              提供拉力 Mg = {hangForceText}
            </text>
          </g>

          {/* 上方水平連接橡皮塞的細繩 */}
          <line
            x1={TUBE_X}
            y1={ORBIT_CY}
            x2={stopperX}
            y2={stopperY}
            stroke="#334155"
            strokeWidth="2.4"
          />

          {/* 切線速度箭頭 v */}
          {driveFrequencyHz > 0 ? (
            <line
              x1={stopperX}
              y1={stopperY}
              x2={stopperX + uTanX * velArrowLen}
              y2={stopperY + uTanY * velArrowLen}
              stroke="#0d9488"
              strokeWidth="3"
              markerEnd="url(#m13-stop-arrow-vel)"
            />
          ) : null}

          {/* 向心力箭頭 Fc */}
          {driveFrequencyHz > 0 && fcArrowLen > 4 ? (
            <line
              x1={stopperX}
              y1={stopperY}
              x2={stopperX + (toCenterX / distToCenter) * fcArrowLen}
              y2={stopperY + (toCenterY / distToCenter) * fcArrowLen}
              stroke="#e11d48"
              strokeWidth="3"
              markerEnd="url(#m13-stop-arrow-fc)"
            />
          ) : null}

          {/* 橡皮塞 */}
          <g transform={`translate(${stopperX}, ${stopperY})`}>
            <polygon
              points="-11,-8 11,-8 8,8 -8,8"
              fill="#0f766e"
              stroke="#ffffff"
              strokeWidth="2"
            />
            <text
              x={0}
              y={-13}
              textAnchor="middle"
              fontSize="11"
              fontWeight="800"
              fill="#0f766e"
            >
              橡皮塞 m = {stopperMassG} g
            </text>
          </g>
        </svg>
      </div>

      {/* 底部精簡參數控制塢 */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        {/* 砝碼數控制 */}
        <div className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5">
          <button
            type="button"
            data-testid="m13-weights-dec"
            aria-label="減少一個砝碼"
            onClick={() => setWeightCount((w) => Math.max(1, w - 1))}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <span
            data-testid="m13-weights-count"
            className="min-w-[42px] text-center font-mono text-sm font-extrabold text-slate-900 tabular-nums"
          >
            {weightCount}個
          </span>
          <button
            type="button"
            data-testid="m13-weights-inc"
            aria-label="增加一個砝碼"
            onClick={() => setWeightCount((w) => Math.min(8, w + 1))}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          {[1, 2, 4, 8].map((count) => (
            <button
              key={count}
              type="button"
              data-testid={`m13-weight-preset-${count}`}
              aria-pressed={weightCount === count}
              onClick={() => setWeightCount(count)}
              className={`min-h-[44px] min-w-[44px] rounded-lg border px-1.5 text-xs font-bold ${
                weightCount === count
                  ? 'border-rose-700 bg-rose-700 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              {count}個
            </button>
          ))}
        </div>

        {/* 頻率滑桿與微調 */}
        <div className="flex min-w-[220px] flex-[1.5] items-center gap-1">
          <span className="shrink-0 text-xs font-bold text-slate-700">f</span>
          <button
            type="button"
            data-testid="m13-freq-dec"
            aria-label="降低手搖頻率 0.05 Hz"
            onClick={() =>
              setDriveFrequencyHz((f) => Math.max(0, Number((f - 0.05).toFixed(2))))
            }
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            -0.05
          </button>
          <input
            type="range"
            data-testid="m13-sub2-freq-slider"
            min={0}
            max={4.5}
            step={0.02}
            value={driveFrequencyHz}
            onChange={(e) => setDriveFrequencyHz(Number(e.target.value))}
            className="min-h-[44px] w-full accent-teal-700"
          />
          <button
            type="button"
            data-testid="m13-freq-inc"
            aria-label="提高手搖頻率 0.05 Hz"
            onClick={() =>
              setDriveFrequencyHz((f) => Math.min(4.5, Number((f + 0.05).toFixed(2))))
            }
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            +0.05
          </button>
        </div>

        {/* r 與 m 精簡滑桿 */}
        <label className="flex min-w-[125px] flex-1 items-center gap-1.5">
          <span className="shrink-0 text-xs font-bold text-slate-700">
            r <span className="font-mono text-teal-800">{radiusM.toFixed(2)}m</span>
          </span>
          <input
            type="range"
            data-testid="m13-sub2-radius-slider"
            min={0.2}
            max={0.8}
            step={0.05}
            value={radiusM}
            onChange={(e) => setRadiusM(Number(e.target.value))}
            className="min-h-[44px] w-full accent-teal-700"
          />
        </label>

        <label className="flex min-w-[115px] flex-1 items-center gap-1.5">
          <span className="shrink-0 text-xs font-bold text-slate-700">
            m <span className="font-mono text-slate-900">{stopperMassG}g</span>
          </span>
          <input
            type="range"
            data-testid="m13-sub2-stopper-mass-slider"
            min={10}
            max={60}
            step={5}
            value={stopperMassG}
            onChange={(e) => setStopperMassG(Number(e.target.value))}
            className="min-h-[44px] w-full accent-slate-700"
          />
        </label>
      </div>
    </div>
  );
}
