import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  PlusCircle,
  RotateCcw,
  StepForward,
} from 'lucide-react';
import {
  formatPhysicalState,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M12_DEFAULT_GRAVITY,
  analyzeElevatorApparentWeight,
  sampleElevatorMotionAtTime,
  type ElevatorAnalysisResult,
  type ElevatorWeightRegime,
} from './m12Engine';

export type ElevatorPresetId =
  | 'rest'
  | 'accel_up'
  | 'const_up'
  | 'decel_up'
  | 'free_fall';

export type ElevatorDisplayUnit = 'kgw' | 'N';

export interface SubExpElevatorWeightObservation {
  massKg: number;
  elevatorAccelUpMps2: number;
  initialVelocityUpMps: number;
  presetId: ElevatorPresetId | 'custom';
  analysis: ElevatorAnalysisResult;
  simTimeS: number;
}

export interface SubExpElevatorWeightProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpElevatorWeightObservation) => void;
}

const ELEVATOR_PRESETS: ReadonlyArray<{
  id: ElevatorPresetId;
  label: string;
  accelUpMps2: number;
  initialVelocityUpMps: number;
  description: string;
}> = [
  {
    id: 'rest',
    label: '靜止',
    accelUpMps2: 0,
    initialVelocityUpMps: 0,
    description: 'v = 0, a = 0：正向力等於重力 (N = W)',
  },
  {
    id: 'accel_up',
    label: '加速上升',
    accelUpMps2: 2.45,
    initialVelocityUpMps: 0,
    description: 'a > 0 向上加速：N - W = ma > 0（超重）',
  },
  {
    id: 'const_up',
    label: '等速上升',
    accelUpMps2: 0,
    initialVelocityUpMps: 2.0,
    description: 'v > 0 但 a = 0：等速時合力為零 (N = W)',
  },
  {
    id: 'decel_up',
    label: '減速上升',
    accelUpMps2: -2.45,
    initialVelocityUpMps: 4.0,
    description: '向上移動但 a < 0 減速：N < W（減重）',
  },
  {
    id: 'free_fall',
    label: '自由落體失重',
    accelUpMps2: -9.8,
    initialVelocityUpMps: 0,
    description: 'a = -9.8 m/s²：纜繩斷裂完全失重 (N = 0)',
  },
];

const REGIME_STYLE_MAP: Record<
  ElevatorWeightRegime,
  { badge: string; border: string; text: string; title: string }
> = {
  normal: {
    badge: 'border-slate-300 bg-slate-100 text-slate-900',
    border: '#64748b',
    text: '#0f172a',
    title: '正常視重 (N = W)',
  },
  heavier: {
    badge: 'border-amber-300 bg-amber-50 text-amber-950',
    border: '#d97706',
    text: '#92400e',
    title: '超重狀態 (N > W)',
  },
  lighter: {
    badge: 'border-sky-300 bg-sky-50 text-sky-950',
    border: '#0284c7',
    text: '#075985',
    title: '減重狀態 (N < W)',
  },
  weightless: {
    badge: 'border-rose-300 bg-rose-50 text-rose-950',
    border: '#e11d48',
    text: '#9f1239',
    title: '完全失重 (N = 0)',
  },
};

const MAX_SIM_TIME_S = 3.0;

export function SubExpElevatorWeight({
  playIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpElevatorWeightProps) {
  // config 層
  const [massKg, setMassKg] = useState<number>(60);
  const [accelUpMps2, setAccelUpMps2] = useState<number>(0);
  const [initialVelUpMps, setInitialVelUpMps] = useState<number>(0);
  const [activePreset, setActivePreset] = useState<ElevatorPresetId | 'custom'>('rest');
  const [displayUnit, setDisplayUnit] = useState<ElevatorDisplayUnit>('kgw');

  // progress 層
  const [simTimeS, setSimTimeS] = useState<number>(0);

  const isPlaying = playIntent?.isPlaying ?? false;
  const speed = playIntent?.speed ?? 1;
  const stepCounter = playIntent?.stepCounter ?? 0;

  const analysis = useMemo(
    () =>
      analyzeElevatorApparentWeight({
        massKg,
        elevatorAccelUpMps2: accelUpMps2,
        gravity: M12_DEFAULT_GRAVITY,
      }),
    [massKg, accelUpMps2],
  );

  const motionSample = useMemo(
    () =>
      sampleElevatorMotionAtTime({
        massKg,
        elevatorAccelUpMps2: accelUpMps2,
        gravity: M12_DEFAULT_GRAVITY,
        timeS: simTimeS,
        initialVelocityUpMps: initialVelUpMps,
        initialHeightM: 0,
      }),
    [massKg, accelUpMps2, simTimeS, initialVelUpMps],
  );

  // 全域重設
  const prevResetRef = useRef<number>(resetCounter);
  useEffect(() => {
    if (resetCounter !== prevResetRef.current) {
      prevResetRef.current = resetCounter;
      setMassKg(60);
      setAccelUpMps2(0);
      setInitialVelUpMps(0);
      setActivePreset('rest');
      setSimTimeS(0);
    }
  }, [resetCounter]);

  // 全域單步
  const prevStepRef = useRef<number>(stepCounter);
  useEffect(() => {
    if (stepCounter !== prevStepRef.current) {
      prevStepRef.current = stepCounter;
      setSimTimeS((prev) =>
        Number(Math.min(MAX_SIM_TIME_S, prev + 0.1 * speed).toFixed(3)),
      );
    }
  }, [stepCounter, speed]);

  // 播放推進（受 playIntent.isPlaying 控制）
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      setSimTimeS((prev) => {
        const next = prev + dt * speed;
        return next >= MAX_SIM_TIME_S ? MAX_SIM_TIME_S : next;
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, speed]);

  useEffect(() => {
    onObservationChange?.({
      massKg,
      elevatorAccelUpMps2: accelUpMps2,
      initialVelocityUpMps: initialVelUpMps,
      presetId: activePreset,
      analysis,
      simTimeS,
    });
  }, [
    massKg,
    accelUpMps2,
    initialVelUpMps,
    activePreset,
    analysis,
    simTimeS,
    onObservationChange,
  ]);

  const handleSelectPreset = (preset: (typeof ELEVATOR_PRESETS)[number]) => {
    setActivePreset(preset.id);
    setAccelUpMps2(preset.accelUpMps2);
    setInitialVelUpMps(preset.initialVelocityUpMps);
    setSimTimeS(0);
  };

  const handleAccelChange = (nextAccel: number) => {
    const clamped = Number(Math.max(-9.8, Math.min(6.0, nextAccel)).toFixed(2));
    setAccelUpMps2(clamped);
    setInitialVelUpMps(0);
    setActivePreset('custom');
    setSimTimeS(0);
  };

  const handleMassChange = (nextMass: number) => {
    const clamped = Math.round(Math.max(30, Math.min(120, nextMass)));
    setMassKg(clamped);
    setSimTimeS(0);
  };

  const handleRecordSnapshot = () => {
    if (!analysis.isValid) return;
    onRecordDataPoint?.({
      id: `m12-elev-${Date.now()}`,
      t: Number(accelUpMps2.toFixed(2)),
      series: {
        apparentMass: analysis.apparentMassState,
        netForce: analysis.netForceState,
      },
      note: `電梯 m=${massKg}kg a=${accelUpMps2.toFixed(2)}m/s² 視重=${analysis.apparentMassKgw.toFixed(1)}kgw`,
    });
  };

  const regimeMeta = analysis.regime
    ? REGIME_STYLE_MAP[analysis.regime]
    : REGIME_STYLE_MAP.normal;

  // 視覺高度映射：將實際高度安全映射在井道視覺範圍 [-36px, +36px] 內
  const normalizedHeightOffsetPx = motionSample.isValid
    ? Math.max(-36, Math.min(36, motionSample.heightM * 3.5))
    : 0;
  const cabinCenterY = 140 - normalizedHeightOffsetPx;
  const cabinTopY = cabinCenterY - 62;
  const cabinFloorY = cabinCenterY + 56;

  // 受力箭頭長度（依重力基準比例縮放並限制在車廂安全區）
  const trueW = analysis.isValid ? analysis.trueWeightN : massKg * M12_DEFAULT_GRAVITY;
  const apparentN = analysis.isValid ? analysis.apparentWeightN : trueW;
  const baseArrowPx = 38;
  const weightArrowLenPx = baseArrowPx;
  const normalArrowLenPx =
    apparentN <= 1e-6 ? 0 : Math.min(68, Math.max(8, (apparentN / trueW) * baseArrowPx));

  const floatOffsetPx = analysis.isWeightlessOrSeparated ? 9 : 0;

  // 圓形磅秤指針角度 (-130° 到 +130°，對應 0 ~ 150 kgw)
  const gaugeMaxKgw = 150;
  const gaugeRatio = analysis.isValid
    ? Math.min(1, Math.max(0, analysis.apparentMassKgw / gaugeMaxKgw))
    : 0;
  const needleAngleDeg = -130 + gaugeRatio * 260;
  const needleAngleRad = ((needleAngleDeg - 90) * Math.PI) / 180;

  return (
    <div
      data-testid="m12-sub3-elevator"
      className="flex flex-1 min-h-0 flex-col gap-2"
    >
      {/* 5 組快選情境 + 操作控制列 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5">
        <div
          role="group"
          aria-label="電梯運動快選情境"
          className="flex flex-wrap items-center gap-1.5"
        >
          {ELEVATOR_PRESETS.map((preset) => {
            const isSelected = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`m12-elev-preset-${preset.id}`}
                aria-pressed={isSelected}
                onClick={() => handleSelectPreset(preset)}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors ${
                  isSelected
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* 單位切換 kgw / N */}
          <div className="flex items-center rounded-lg border border-slate-300 bg-white p-0.5">
            <button
              type="button"
              data-testid="m12-elev-unit-kgw"
              aria-pressed={displayUnit === 'kgw'}
              onClick={() => setDisplayUnit('kgw')}
              className={`min-h-[44px] min-w-[44px] rounded-md px-2.5 font-mono text-xs font-bold ${
                displayUnit === 'kgw'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              kgw
            </button>
            <button
              type="button"
              data-testid="m12-elev-unit-n"
              aria-pressed={displayUnit === 'N'}
              onClick={() => setDisplayUnit('N')}
              className={`min-h-[44px] min-w-[44px] rounded-md px-2.5 font-mono text-xs font-bold ${
                displayUnit === 'N'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              N
            </button>
          </div>

          <button
            type="button"
            data-testid="m12-elev-step"
            onClick={() =>
              setSimTimeS((prev) =>
                Number(Math.min(MAX_SIM_TIME_S, prev + 0.1).toFixed(3)),
              )
            }
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <StepForward className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            <span>單步</span>
          </button>

          <button
            type="button"
            data-testid="m12-elev-reset-time"
            onClick={() => setSimTimeS(0)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>歸零</span>
          </button>

          <button
            type="button"
            data-testid="m12-elev-record"
            onClick={handleRecordSnapshot}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
          >
            <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>記錄視重</span>
          </button>
        </div>
      </div>

      {/* 參數調校列：乘客質量 m 與電梯加速度 a（向上為正） */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1">
        {/* 乘客質量 */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-800 whitespace-nowrap">
            質量 m：
            <span
              data-testid="m12-elev-mass-value"
              className="font-mono text-teal-800 tabular-nums"
            >
              {massKg} kg
            </span>
          </span>
          <input
            type="range"
            data-testid="m12-elev-mass-slider"
            aria-label="乘客質量 (kg)"
            min={30}
            max={120}
            step={1}
            value={massKg}
            onChange={(e) => handleMassChange(Number(e.target.value))}
            className="h-11 w-24 cursor-pointer accent-teal-700 sm:w-28"
          />
        </div>

        {/* 電梯加速度 a */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-slate-800 whitespace-nowrap">
            加速度 a：
            <span
              data-testid="m12-elev-accel-value"
              className="font-mono text-sky-800 tabular-nums"
            >
              {accelUpMps2 >= 0 ? '+' : ''}
              {accelUpMps2.toFixed(2)} m/s²
            </span>
          </span>
          <button
            type="button"
            data-testid="m12-elev-accel-minus"
            onClick={() => handleAccelChange(accelUpMps2 - 0.1)}
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-slate-50 px-2 font-mono text-xs font-bold text-slate-800 hover:bg-slate-100"
            aria-label="降低電梯加速度 0.10 m/s²"
          >
            -0.1
          </button>
          <input
            type="range"
            data-testid="m12-elev-accel-slider"
            aria-label="電梯加速度 a (m/s²)"
            min={-9.8}
            max={6.0}
            step={0.02}
            value={accelUpMps2}
            onChange={(e) => handleAccelChange(Number(e.target.value))}
            className="h-11 w-28 cursor-pointer accent-sky-700 sm:w-36"
          />
          <button
            type="button"
            data-testid="m12-elev-accel-plus"
            onClick={() => handleAccelChange(accelUpMps2 + 0.1)}
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-slate-50 px-2 font-mono text-xs font-bold text-slate-800 hover:bg-slate-100"
            aria-label="增加電梯加速度 0.10 m/s²"
          >
            +0.1
          </button>
        </div>
      </div>

      {/* 主舞台：電梯升降井道 + FBD 受力向量 + 磅秤讀數 */}
      <div
        data-testid="m12-elev-svg-stage"
        className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 lab-grid-light"
      >
        <div className="flex flex-1 min-h-0 items-center justify-center">
          <svg
            viewBox="16 8 736 264"
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full max-h-full select-none"
            role="img"
            aria-label="電梯升降井道、體重計與乘客受力向量隔離圖"
          >
          {/* 左側：電梯井道背景與參考樓層刻度 */}
          <rect
            x={32}
            y={14}
            width={300}
            height={252}
            rx={12}
            fill="#f1f5f9"
            stroke="#94a3b8"
            strokeWidth={2}
          />
          {[0, 1, 2, 3, 4].map((floorIdx) => {
            const fy = 40 + floorIdx * 52;
            return (
              <g key={floorIdx}>
                <line
                  x1={42}
                  y1={fy}
                  x2={322}
                  y2={fy}
                  stroke="#cbd5e1"
                  strokeDasharray="4 4"
                />
                <text
                  x={48}
                  y={fy - 4}
                  fontSize={9.5}
                  fontFamily="ui-monospace, monospace"
                  fontWeight={700}
                  fill="#64748b"
                >
                  {5 - floorIdx}F
                </text>
              </g>
            );
          })}

          {/* 懸吊纜繩（自由落體時呈現斷裂虛線） */}
          {analysis.isWeightlessOrSeparated ? (
            <g>
              <line
                x1={182}
                y1={14}
                x2={182}
                y2={Math.max(24, cabinTopY - 14)}
                stroke="#e11d48"
                strokeWidth={2.5}
                strokeDasharray="4 4"
              />
              <text
                x={190}
                y={30}
                fontSize={10}
                fontWeight={800}
                fill="#e11d48"
              >
                纜繩斷裂 / 自由落體!
              </text>
            </g>
          ) : (
            <line
              x1={182}
              y1={14}
              x2={182}
              y2={cabinTopY}
              stroke="#334155"
              strokeWidth={3.5}
            />
          )}

          {/* 電梯車廂本體 */}
          <g>
            <rect
              x={96}
              y={cabinTopY}
              width={172}
              height={122}
              rx={8}
              fill="#ffffff"
              stroke={regimeMeta.border}
              strokeWidth={2.5}
            />
            <rect
              x={96}
              y={cabinTopY}
              width={172}
              height={18}
              rx={6}
              fill="#0f172a"
            />
            <text
              x={182}
              y={cabinTopY + 12.5}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={800}
              fill="#ffffff"
            >
              a = {accelUpMps2 >= 0 ? '+' : ''}
              {accelUpMps2.toFixed(2)} m/s² | v ={' '}
              {motionSample.isValid ? motionSample.velocityUpMps.toFixed(2) : '0.00'} m/s
            </text>

            {/* 電梯加速度方向指標（車廂左側外部） */}
            {Math.abs(accelUpMps2) > 0.05 ? (
              <g transform={`translate(76, ${cabinCenterY})`}>
                {accelUpMps2 > 0 ? (
                  <>
                    <line x1={0} y1={16} x2={0} y2={-16} stroke="#d97706" strokeWidth={3} />
                    <polygon points="-5,-14 0,-23 5,-14" fill="#d97706" />
                    <text
                      x={-8}
                      y={4}
                      textAnchor="end"
                      fontSize={10}
                      fontWeight={800}
                      fill="#b45309"
                    >
                      a↑
                    </text>
                  </>
                ) : (
                  <>
                    <line x1={0} y1={-16} x2={0} y2={16} stroke="#0284c7" strokeWidth={3} />
                    <polygon points="-5,14 0,23 5,14" fill="#0284c7" />
                    <text
                      x={-8}
                      y={4}
                      textAnchor="end"
                      fontSize={10}
                      fontWeight={800}
                      fill="#0369a1"
                    >
                      a↓
                    </text>
                  </>
                )}
              </g>
            ) : null}

            {/* 體重計（磅秤平台） */}
            <rect
              x={144}
              y={cabinFloorY - 12}
              width={76}
              height={12}
              rx={3}
              fill="#334155"
            />
            <rect
              x={158}
              y={cabinFloorY - 10}
              width={48}
              height={8}
              rx={2}
              fill="#0f766e"
            />
            <text
              x={182}
              y={cabinFloorY - 3.5}
              textAnchor="middle"
              fontSize={7.5}
              fontFamily="ui-monospace, monospace"
              fontWeight={800}
              fill="#ecfdf5"
            >
              {analysis.isValid
                ? displayUnit === 'kgw'
                  ? `${analysis.apparentMassKgw.toFixed(1)}kgw`
                  : `${analysis.apparentWeightN.toFixed(0)}N`
                : '—'}
            </text>

            {/* 站立於磅秤上的乘客 */}
            <g transform={`translate(182, ${cabinFloorY - 12 - floatOffsetPx})`}>
              {/* 雙腳與腿部 */}
              <line x1={-6} y1={0} x2={-6} y2={-22} stroke="#0f172a" strokeWidth={4} strokeLinecap="round" />
              <line x1={6} y1={0} x2={6} y2={-22} stroke="#0f172a" strokeWidth={4} strokeLinecap="round" />
              {/* 軀幹 */}
              <rect x={-11} y={-50} width={22} height={29} rx={6} fill="#0f766e" stroke="#134e4a" strokeWidth={1.5} />
              {/* 頭部 */}
              <circle cx={0} cy={-60} r={9} fill="#fed7aa" stroke="#9a3412" strokeWidth={1.5} />
              <text
                x={0}
                y={-32}
                textAnchor="middle"
                fontSize={9}
                fontWeight={800}
                fill="#ffffff"
              >
                {massKg}kg
              </text>

              {/* 隔離體受力箭頭：重力 W 向下（藍紫色） */}
              <line
                x1={-22}
                y1={-36}
                x2={-22}
                y2={-36 + weightArrowLenPx}
                stroke="#4f46e5"
                strokeWidth={3}
              />
              <polygon
                points={`-27,${-36 + weightArrowLenPx} -22,${-29 + weightArrowLenPx} -17,${-36 + weightArrowLenPx}`}
                fill="#4f46e5"
              />
              <text
                x={-28}
                y={-20 + weightArrowLenPx * 0.5}
                textAnchor="end"
                fontSize={9.5}
                fontWeight={800}
                fill="#3730a3"
              >
                W={trueW.toFixed(0)}N
              </text>

              {/* 隔離體受力箭頭：正向力 N 向上（翠綠色） */}
              {normalArrowLenPx > 0 ? (
                <g>
                  <line
                    x1={22}
                    y1={-2}
                    x2={22}
                    y2={-2 - normalArrowLenPx}
                    stroke="#059669"
                    strokeWidth={3}
                  />
                  <polygon
                    points={`17,${-2 - normalArrowLenPx} 22,${-9 - normalArrowLenPx} 27,${-2 - normalArrowLenPx}`}
                    fill="#059669"
                  />
                  <text
                    x={28}
                    y={-6 - normalArrowLenPx * 0.6}
                    fontSize={9.5}
                    fontWeight={800}
                    fill="#065f46"
                  >
                    N={apparentN.toFixed(0)}N
                  </text>
                </g>
              ) : (
                <text x={24} y={-24} fontSize={9.5} fontWeight={800} fill="#e11d48">
                  N=0 (失重)
                </text>
              )}
            </g>
          </g>

          {/* 右側面板：指針式磅秤表盤與牛頓第二定律受力解析 N - W = ma */}
          <g transform="translate(352, 14)">
            <rect
              x={0}
              y={0}
              width={392}
              height={252}
              rx={12}
              fill="#f8fafc"
              stroke="#cbd5e1"
              strokeWidth={1.5}
            />

            {/* 指針磅秤表盤 */}
            <g transform="translate(96, 86)">
              <circle cx={0} cy={0} r={64} fill="#ffffff" stroke="#334155" strokeWidth={2.5} />
              {[0, 30, 60, 90, 120, 150].map((tickVal) => {
                const deg = -130 + (tickVal / gaugeMaxKgw) * 260;
                const rad = ((deg - 90) * Math.PI) / 180;
                const x1 = Math.cos(rad) * 50;
                const y1 = Math.sin(rad) * 50;
                const x2 = Math.cos(rad) * 59;
                const y2 = Math.sin(rad) * 59;
                const tx = Math.cos(rad) * 39;
                const ty = Math.sin(rad) * 39 + 3;
                return (
                  <g key={tickVal}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#475569" strokeWidth={2} />
                    <text
                      x={tx}
                      y={ty}
                      textAnchor="middle"
                      fontSize={9}
                      fontFamily="ui-monospace, monospace"
                      fontWeight={700}
                      fill="#334155"
                    >
                      {tickVal}
                    </text>
                  </g>
                );
              })}
              {/* 真實重量參考虛線刻度 */}
              {(() => {
                const refDeg = -130 + Math.min(1, massKg / gaugeMaxKgw) * 260;
                const refRad = ((refDeg - 90) * Math.PI) / 180;
                return (
                  <line
                    x1={0}
                    y1={0}
                    x2={Math.cos(refRad) * 52}
                    y2={Math.sin(refRad) * 52}
                    stroke="#818cf8"
                    strokeWidth={2}
                    strokeDasharray="3 3"
                  />
                );
              })()}
              {/* 視重指針 */}
              <line
                x1={0}
                y1={0}
                x2={Math.cos(needleAngleRad) * 52}
                y2={Math.sin(needleAngleRad) * 52}
                stroke={regimeMeta.border}
                strokeWidth={3.5}
                strokeLinecap="round"
              />
              <circle cx={0} cy={0} r={4.5} fill="#0f172a" />
            </g>

            {/* 磅秤數位視重讀數外框（置於錶盤下方，避免壓住 0 與 150 刻度） */}
            <g transform="translate(16, 162)">
              <rect
                x={0}
                y={0}
                width={160}
                height={54}
                rx={8}
                fill="#ffffff"
                stroke={regimeMeta.border}
                strokeWidth={1.5}
              />
              <text
                x={80}
                y={19}
                textAnchor="middle"
                fontSize={9.5}
                fontWeight={800}
                fill="#64748b"
              >
                磅秤視重 (kgw)
              </text>
              <text
                x={80}
                y={42}
                textAnchor="middle"
                fontSize={15}
                fontFamily="ui-monospace, monospace"
                fontWeight={800}
                fill={regimeMeta.text}
              >
                {analysis.isValid ? `${analysis.apparentMassKgw.toFixed(1)} kgw` : '—'}
              </text>
            </g>

            {/* 隔離體力學公式區 */}
            <g transform="translate(184, 18)">
              <text x={0} y={16} fontSize={12} fontWeight={800} fill="#0f172a">
                視重原理：N - W = m·a
              </text>
              <text x={0} y={36} fontSize={10.5} fontWeight={700} fill="#3730a3">
                重力 W = mg = {trueW.toFixed(1)} N ({massKg.toFixed(1)} kgw)
              </text>
              <text x={0} y={56} fontSize={10.5} fontWeight={700} fill="#065f46">
                正向力 N = {apparentN.toFixed(1)} N (
                {analysis.isValid ? analysis.apparentMassKgw.toFixed(1) : '—'} kgw)
              </text>
              <text x={0} y={76} fontSize={10.5} fontWeight={700} fill="#0369a1">
                合力 N - W = {analysis.isValid ? analysis.netForceN.toFixed(1) : '—'} N
              </text>

              <rect
                x={0}
                y={92}
                width={192}
                height={66}
                rx={8}
                fill="#ffffff"
                stroke="#cbd5e1"
              />
              <text x={10} y={110} fontSize={10} fontWeight={800} fill="#0f172a">
                科學觀念釐清：
              </text>
              <text x={10} y={127} fontSize={9.5} fill="#334155">
                • 質量 m = {massKg} kg 與重力 W 不隨升降改變
              </text>
              <text x={10} y={143} fontSize={9.5} fill="#334155">
                • 體重計讀數反映磅秤給人的正向力 N
              </text>

              <rect
                x={0}
                y={168}
                width={192}
                height={48}
                rx={8}
                fill="#ecfeff"
                stroke="#a5f3fc"
              />
              <text x={10} y={187} fontSize={10} fontWeight={800} fill="#0e7490">
                運動時間 t = {simTimeS.toFixed(2)} s
              </text>
              <text x={10} y={204} fontSize={10} fontFamily="ui-monospace, monospace" fill="#155e75">
                位移 h = {motionSample.isValid ? motionSample.heightM.toFixed(2) : '0.00'} m
              </text>
            </g>
          </g>
          </svg>
        </div>

        {/* 時間軸微調 + 四大即時數值卡 */}
        <div className="shrink-0 mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-5">
          <label className="col-span-2 flex flex-col justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 sm:col-span-1">
            <div className="flex items-center justify-between">
              <span>升降時間 t</span>
              <span className="font-mono font-bold text-teal-800 tabular-nums">
                {simTimeS.toFixed(2)}s
              </span>
            </div>
            <input
              type="range"
              aria-label="電梯升降時間軸"
              min={0}
              max={MAX_SIM_TIME_S}
              step={0.05}
              value={simTimeS}
              onChange={(e) => setSimTimeS(Number(e.target.value))}
              className="h-11 w-full cursor-pointer accent-teal-700"
            />
          </label>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
            <div className="font-semibold text-slate-500">體重計視重（kgw）</div>
            <div
              data-testid="m12-elev-reading-kgw"
              className="font-mono text-sm font-bold text-teal-800 tabular-nums"
            >
              {formatPhysicalState(analysis.apparentMassState).text}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
            <div className="font-semibold text-slate-500">正向力 N（牛頓）</div>
            <div
              data-testid="m12-elev-reading-n"
              className="font-mono text-sm font-bold text-emerald-800 tabular-nums"
            >
              {analysis.isValid ? `${analysis.apparentWeightN.toFixed(1)} N` : '—'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
            <div className="font-semibold text-slate-500">合力 N - W = ma</div>
            <div
              data-testid="m12-elev-net-force"
              className="font-mono text-sm font-bold text-sky-900 tabular-nums"
            >
              {formatPhysicalState(analysis.netForceState).text}
            </div>
          </div>

          <div
            data-testid="m12-elev-regime-badge"
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold ${regimeMeta.badge}`}
          >
            {analysis.regime === 'heavier' ? (
              <ArrowUp className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : analysis.regime === 'lighter' || analysis.regime === 'weightless' ? (
              <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : null}
            <span>{regimeMeta.title}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
