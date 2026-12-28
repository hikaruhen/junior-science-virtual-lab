import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bus,
  Compass,
  Layers,
  Mountain,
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
  GALILEO_RIGHT_ANGLES_DEG,
  analyzeGalileoRamp,
  computeBusPendulumEquilibrium,
  sampleBusMotionAtTime,
  sampleCoinTowerAtTime,
  sampleGalileoRampAtTime,
  type BusMotionScenario,
  type CoinStrikeMode,
  type ObserverFrame,
} from './m12Engine';

export type FirstLawDemoId = 'coins' | 'galileo' | 'bus';

export interface SubExpNewtonsFirstLawObservation {
  activeDemo: FirstLawDemoId;
  coinStrikeMode: CoinStrikeMode;
  galileoRightAngleDeg: number;
  galileoHasFriction: boolean;
  busScenario: BusMotionScenario;
  busObserverFrame: ObserverFrame;
  simTimeS: number;
}

export interface SubExpNewtonsFirstLawProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpNewtonsFirstLawObservation) => void;
}

const DEMO_TABS: ReadonlyArray<{
  id: FirstLawDemoId;
  label: string;
  shortLabel: string;
}> = [
  { id: 'coins', label: '鐵尺敲擊硬幣塔', shortLabel: '硬幣塔慣性' },
  { id: 'galileo', label: '伽利略雙斜面', shortLabel: '伽利略雙斜面' },
  { id: 'bus', label: '公車雙參考系', shortLabel: '公車慣性' },
];

const BUS_SCENARIO_OPTIONS: ReadonlyArray<{
  id: BusMotionScenario;
  label: string;
}> = [
  { id: 'sudden_start', label: '突然啟動 (a > 0)' },
  { id: 'constant_velocity', label: '等速行駛 (a = 0)' },
  { id: 'emergency_brake', label: '緊急煞車 (a < 0)' },
];

const COIN_PHASE_LABELS: Record<string, string> = {
  ready: '暫停待命',
  striking: '鐵尺瞬間敲擊底幣',
  falling: '上方疊幣失去支撐垂直落下',
  landed: '上方疊幣垂直落回原位',
  pushing_together: '靜摩擦帶動整疊水平移動',
};

const LEAN_LABELS: Record<string, string> = {
  backward: '往車尾（後方）傾倒',
  upright: '垂直平穩站立',
  forward: '往車頭（前方）傾倒',
};

export function SubExpNewtonsFirstLaw({
  playIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpNewtonsFirstLawProps) {
  // config 層
  const [activeDemo, setActiveDemo] = useState<FirstLawDemoId>('coins');

  // 1A. 鐵尺敲硬幣參數
  const [coinStrikeMode, setCoinStrikeMode] = useState<CoinStrikeMode>('fast_strike');
  const [coinCount, setCoinCount] = useState<number>(5);
  const [coinStrikeSpeedMps, setCoinStrikeSpeedMps] = useState<number>(4.0);

  // 1B. 伽利略雙斜面參數
  const [rightAngleDeg, setRightAngleDeg] = useState<number>(30);
  const [hasFriction, setHasFriction] = useState<boolean>(false);
  const [initialHeightM, setInitialHeightM] = useState<number>(0.4);

  // 1C. 公車慣性與參考坐標系參數
  const [busScenario, setBusScenario] = useState<BusMotionScenario>('sudden_start');
  const [observerFrame, setObserverFrame] = useState<ObserverFrame>('ground');
  const [busAccelMagMps2, setBusAccelMagMps2] = useState<number>(2.8);

  // progress 層（各情境獨立進度時間，預設 0 且不因切換說明自動播放）
  const [coinTimeS, setCoinTimeS] = useState<number>(0);
  const [galileoTimeS, setGalileoTimeS] = useState<number>(0);
  const [busTimeS, setBusTimeS] = useState<number>(0);

  const isPlaying = playIntent?.isPlaying ?? false;
  const speed = playIntent?.speed ?? 1;
  const stepCounter = playIntent?.stepCounter ?? 0;

  const coinMaxTimeS = coinStrikeMode === 'fast_strike' ? 0.14 : 1.0;
  const galileoSummary = useMemo(
    () =>
      analyzeGalileoRamp({
        leftAngleDeg: 45,
        rightAngleDeg,
        initialHeightM,
        hasFriction,
      }),
    [rightAngleDeg, initialHeightM, hasFriction],
  );
  const galileoMaxTimeS = useMemo(() => {
    if (!galileoSummary.isValid) return 3.0;
    if (galileoSummary.isConstantVelocityForever) return 3.2;
    return Math.max(1.8, (galileoSummary.leftTimeS + (galileoSummary.rightClimbTimeS ?? 1)) * 1.15);
  }, [galileoSummary]);
  const busMaxTimeS = 4.5;

  const activeTimeS =
    activeDemo === 'coins'
      ? coinTimeS
      : activeDemo === 'galileo'
        ? galileoTimeS
        : busTimeS;

  const setActiveTimeS = (next: number) => {
    if (activeDemo === 'coins') {
      setCoinTimeS(Math.max(0, Math.min(coinMaxTimeS, next)));
    } else if (activeDemo === 'galileo') {
      setGalileoTimeS(Math.max(0, Math.min(galileoMaxTimeS, next)));
    } else {
      setBusTimeS(Math.max(0, Math.min(busMaxTimeS, next)));
    }
  };

  // 全域重設觸發
  const prevResetRef = useRef<number>(resetCounter);
  useEffect(() => {
    if (resetCounter !== prevResetRef.current) {
      prevResetRef.current = resetCounter;
      setCoinTimeS(0);
      setGalileoTimeS(0);
      setBusTimeS(0);
    }
  }, [resetCounter]);

  // 全域單步觸發（由 PlaybackBar 單步按鈕推進目前活躍情境）
  const prevStepRef = useRef<number>(stepCounter);
  useEffect(() => {
    if (stepCounter !== prevStepRef.current) {
      prevStepRef.current = stepCounter;
      if (activeDemo === 'coins') {
        const dt = (coinStrikeMode === 'fast_strike' ? 0.01 : 0.08) * speed;
        setCoinTimeS((prev) => Number(Math.min(coinMaxTimeS, prev + dt).toFixed(4)));
      } else if (activeDemo === 'galileo') {
        const dt = 0.08 * speed;
        setGalileoTimeS((prev) => Number(Math.min(galileoMaxTimeS, prev + dt).toFixed(4)));
      } else {
        const dt = 0.15 * speed;
        setBusTimeS((prev) => Number(Math.min(busMaxTimeS, prev + dt).toFixed(4)));
      }
    }
  }, [stepCounter, activeDemo, coinStrikeMode, speed, coinMaxTimeS, galileoMaxTimeS]);

  // 播放迴圈（嚴格受 playIntent.isPlaying 控制，預設暫停）
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const realDt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      if (activeDemo === 'coins') {
        // 快敲為毫秒級瞬間事件，將真實秒數適度放慢以便人眼清楚分辨底幣飛出與上幣垂直落下
        const timeScale = coinStrikeMode === 'fast_strike' ? 0.055 : 0.45;
        setCoinTimeS((prev) => Math.min(coinMaxTimeS, prev + realDt * speed * timeScale));
      } else if (activeDemo === 'galileo') {
        setGalileoTimeS((prev) =>
          Math.min(galileoMaxTimeS, prev + realDt * speed * 0.85),
        );
      } else {
        setBusTimeS((prev) => Math.min(busMaxTimeS, prev + realDt * speed * 0.9));
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, speed, activeDemo, coinStrikeMode, coinMaxTimeS, galileoMaxTimeS]);

  // 通知觀察狀態
  useEffect(() => {
    onObservationChange?.({
      activeDemo,
      coinStrikeMode,
      galileoRightAngleDeg: rightAngleDeg,
      galileoHasFriction: hasFriction,
      busScenario,
      busObserverFrame: observerFrame,
      simTimeS: activeTimeS,
    });
  }, [
    activeDemo,
    coinStrikeMode,
    rightAngleDeg,
    hasFriction,
    busScenario,
    observerFrame,
    activeTimeS,
    onObservationChange,
  ]);

  // 模型取樣
  const coinSample = useMemo(
    () =>
      sampleCoinTowerAtTime(
        {
          coinCount,
          strikeMode: coinStrikeMode,
          strikeSpeedMps:
            coinStrikeMode === 'fast_strike'
              ? coinStrikeSpeedMps
              : Math.min(0.35, coinStrikeSpeedMps * 0.06),
        },
        coinTimeS,
      ),
    [coinCount, coinStrikeMode, coinStrikeSpeedMps, coinTimeS],
  );

  const galileoSample = useMemo(
    () =>
      sampleGalileoRampAtTime(
        {
          leftAngleDeg: 45,
          rightAngleDeg,
          initialHeightM,
          hasFriction,
        },
        galileoTimeS,
      ),
    [rightAngleDeg, initialHeightM, hasFriction, galileoTimeS],
  );

  const busSample = useMemo(
    () =>
      sampleBusMotionAtTime(
        {
          scenario: busScenario,
          observerFrame,
          accelerationMagMps2: busScenario === 'constant_velocity' ? 0 : busAccelMagMps2,
          cruiseSpeedMps: 12,
        },
        busTimeS,
      ),
    [busScenario, observerFrame, busAccelMagMps2, busTimeS],
  );

  const busEqPreview = useMemo(
    () =>
      computeBusPendulumEquilibrium(
        busScenario === 'sudden_start'
          ? busAccelMagMps2
          : busScenario === 'emergency_brake'
            ? -busAccelMagMps2
            : 0,
      ),
    [busScenario, busAccelMagMps2],
  );

  // 伽利略頻閃軌跡採樣
  const galileoTrailPoints = useMemo(() => {
    const pts: Array<{ xM: number; yM: number }> = [];
    const step = 0.12;
    for (let t = 0; t <= galileoTimeS + 1e-6; t += step) {
      const s = sampleGalileoRampAtTime(
        { leftAngleDeg: 45, rightAngleDeg, initialHeightM, hasFriction },
        t,
      );
      if (s.isValid) pts.push({ xM: s.xM, yM: s.yM });
    }
    return pts;
  }, [rightAngleDeg, initialHeightM, hasFriction, galileoTimeS]);

  const handleManualStep = () => {
    if (activeDemo === 'coins') {
      const dt = coinStrikeMode === 'fast_strike' ? 0.01 : 0.08;
      setCoinTimeS((prev) => Number(Math.min(coinMaxTimeS, prev + dt).toFixed(4)));
    } else if (activeDemo === 'galileo') {
      setGalileoTimeS((prev) => Number(Math.min(galileoMaxTimeS, prev + 0.1).toFixed(4)));
    } else {
      setBusTimeS((prev) => Number(Math.min(busMaxTimeS, prev + 0.2).toFixed(4)));
    }
  };

  const handleRecordCurrent = () => {
    if (!onRecordDataPoint) return;
    if (activeDemo === 'coins' && coinSample.isValid) {
      onRecordDataPoint({
        id: `m12-first-coins-${Date.now()}`,
        t: Number(coinTimeS.toFixed(3)),
        series: {
          bottomDispCm: Number((coinSample.bottomCoinDisplacementXM * 100).toFixed(2)),
          upperDriftCm: Number((coinSample.upperStackDriftXM * 100).toFixed(2)),
        },
        note: `硬幣塔(${coinStrikeMode === 'fast_strike' ? '快速敲擊' : '慢速推動'})`,
      });
    } else if (activeDemo === 'galileo' && galileoSample.isValid) {
      onRecordDataPoint({
        id: `m12-first-galileo-${Date.now()}`,
        t: Number(galileoTimeS.toFixed(2)),
        series: {
          velocity: galileoSample.speedState,
          heightM: galileoSample.heightState,
        },
        note: `伽利略斜面(右${rightAngleDeg}°·${hasFriction ? '有摩擦' : '無摩擦'})`,
      });
    } else if (activeDemo === 'bus' && busSample.isValid) {
      onRecordDataPoint({
        id: `m12-first-bus-${Date.now()}`,
        t: Number(busTimeS.toFixed(2)),
        series: {
          velocity: busSample.velocityState,
          pendulumDeg: busSample.angleState,
        },
        note: `公車(${busScenario === 'sudden_start' ? '啟動' : busScenario === 'constant_velocity' ? '等速' : '煞車'})`,
      });
    }
  };

  // ==================== 伽利略 SVG 幾何映射 ====================
  const galileoGeometry = useMemo(() => {
    const pxPerM = 175;
    const vertexX = 250;
    const floorY = 232;
    const leftLenM = galileoSummary.leftSlopeLengthM;
    const leftAngleRad = (45 * Math.PI) / 180;
    const leftTopX = vertexX - leftLenM * Math.cos(leftAngleRad) * pxPerM;
    const leftTopY = floorY - initialHeightM * pxPerM;
    const h0LineY = leftTopY;

    const rightAngleRad = (rightAngleDeg * Math.PI) / 180;
    const rightSpanM = rightAngleDeg === 0 ? 2.5 : Math.min(2.1, initialHeightM / Math.sin(Math.max(rightAngleRad, 0.2)));
    const rightEndX = vertexX + rightSpanM * Math.cos(rightAngleRad) * pxPerM;
    const rightEndY = floorY - rightSpanM * Math.sin(rightAngleRad) * pxPerM;

    // 當水平無限滑行超過畫布右側時，平穩捲動地面尺標讓學生觀察等速持續前進
    const cameraShiftM =
      rightAngleDeg === 0 && galileoSample.isValid && galileoSample.xM > 1.85
        ? galileoSample.xM - 1.85
        : 0;

    const toSvgX = (xM: number) => vertexX + (xM - cameraShiftM) * pxPerM;
    const toSvgY = (yM: number) => floorY - yM * pxPerM;

    return {
      pxPerM,
      vertexX,
      floorY,
      leftTopX,
      leftTopY,
      h0LineY,
      rightEndX,
      rightEndY,
      cameraShiftM,
      toSvgX,
      toSvgY,
    };
  }, [galileoSummary.leftSlopeLengthM, initialHeightM, rightAngleDeg, galileoSample]);

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-2.5">
      {/* 情境切換列 + 即時記錄按鈕 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5">
        <div
          role="tablist"
          aria-label="牛頓第一運動定律慣性演示切換"
          className="flex flex-wrap items-center gap-1.5"
        >
          {DEMO_TABS.map((tab) => {
            const selected = activeDemo === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m12-first-tab-${tab.id}`}
                aria-selected={selected}
                onClick={() => setActiveDemo(tab.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  selected
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {tab.id === 'coins' ? (
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                ) : tab.id === 'galileo' ? (
                  <Mountain className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Bus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m12-first-step"
            onClick={handleManualStep}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <StepForward className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            <span>單步</span>
          </button>
          <button
            type="button"
            data-testid="m12-first-reset-demo"
            onClick={() => setActiveTimeS(0)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-900"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>歸零重試</span>
          </button>
          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="m12-first-record"
              onClick={handleRecordCurrent}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-700 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-900 hover:bg-sky-100"
            >
              <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>記錄快照</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* ==================== 1A. 鐵尺敲擊硬幣塔 ==================== */}
      {activeDemo === 'coins' ? (
        <div className="flex flex-1 min-h-0 flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-700">操作方式：</span>
              <button
                type="button"
                data-testid="m12-coin-mode-fast"
                aria-pressed={coinStrikeMode === 'fast_strike'}
                onClick={() => {
                  setCoinStrikeMode('fast_strike');
                  setCoinTimeS(0);
                }}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-3 py-1.5 text-xs font-bold ${
                  coinStrikeMode === 'fast_strike'
                    ? 'border-amber-700 bg-amber-600 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                快速敲擊底幣
              </button>
              <button
                type="button"
                data-testid="m12-coin-mode-slow"
                aria-pressed={coinStrikeMode === 'slow_push'}
                onClick={() => {
                  setCoinStrikeMode('slow_push');
                  setCoinTimeS(0);
                }}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-3 py-1.5 text-xs font-bold ${
                  coinStrikeMode === 'slow_push'
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                慢速水平推動
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700">疊幣枚數：</span>
              {[3, 4, 5, 6].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  data-testid={`m12-coin-count-${cnt}`}
                  aria-pressed={coinCount === cnt}
                  onClick={() => {
                    setCoinCount(cnt);
                    setCoinTimeS(0);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 font-mono text-xs font-bold ${
                    coinCount === cnt
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {cnt} 枚
                </button>
              ))}
            </div>

            {coinStrikeMode === 'fast_strike' ? (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <span className="whitespace-nowrap">敲擊速率 {coinStrikeSpeedMps.toFixed(1)} m/s</span>
                <input
                  type="range"
                  aria-label="鐵尺敲擊速率"
                  min={2.0}
                  max={6.0}
                  step={0.5}
                  value={coinStrikeSpeedMps}
                  onChange={(e) => {
                    setCoinStrikeSpeedMps(Number(e.target.value));
                    setCoinTimeS(0);
                  }}
                  className="h-11 w-28 cursor-pointer accent-amber-600"
                />
              </label>
            ) : null}
          </div>

          {/* 鐵尺硬幣塔 SVG 互動畫布 */}
          <div className="relative flex flex-1 min-h-0 flex-col items-center justify-center rounded-2xl border border-slate-300 bg-white p-2 lab-grid-light">
            <svg
              viewBox="0 0 740 250"
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full select-none"
              role="img"
              aria-label="鐵尺敲擊硬幣塔慣性模擬畫布"
            >
              {/* 實驗桌面 */}
              <rect x={24} y={208} width={692} height={18} rx={4} fill="#cbd5e1" stroke="#64748b" strokeWidth={1.5} />
              {/* 原位垂直對齊基準線 (x = 0) */}
              <line
                x1={200}
                y1={36}
                x2={200}
                y2={208}
                stroke="#0f766e"
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              <text x={200} y={26} textAnchor="middle" fontSize={11} fontWeight={700} fill="#0f766e">
                原疊放基準線 (x = 0 cm)
              </text>

              {/* 桌面水平刻度 (cm) */}
              {[0, 5, 10, 15, 20, 25, 30].map((cm) => {
                const px = 200 + cm * 14;
                return (
                  <g key={cm}>
                    <line x1={px} y1={208} x2={px} y2={216} stroke="#334155" strokeWidth={1.5} />
                    <text
                      x={px}
                      y={242}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontFamily="ui-monospace, monospace"
                      fontWeight={700}
                      fill="#334155"
                    >
                      {cm} cm
                    </text>
                  </g>
                );
              })}

              {/* 鐵尺（位於底幣高度左側推進） */}
              {(() => {
                const pxPerM = 1400; // 10 cm = 140 px
                const coinW = 0.04 * pxPerM; // 56 px
                const coinH = 22;
                const rulerFrontX = 200 - coinW / 2 + (coinSample.isValid ? coinSample.rulerXM * pxPerM : 0);
                const rulerY = 208 - coinH + 4;
                return (
                  <g>
                    <rect
                      x={Math.max(12, rulerFrontX - 132)}
                      y={rulerY}
                      width={132}
                      height={14}
                      rx={3}
                      fill={coinStrikeMode === 'fast_strike' ? '#64748b' : '#0d9488'}
                      stroke="#1e293b"
                      strokeWidth={1.5}
                    />
                    <text
                      x={Math.max(20, rulerFrontX - 70)}
                      y={rulerY + 10.5}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={700}
                      fill="#ffffff"
                    >
                      {coinStrikeMode === 'fast_strike' ? '鐵尺快敲' : '鐵尺慢推'}
                    </text>
                  </g>
                );
              })()}

              {/* 硬幣堆疊繪製 */}
              {coinSample.isValid &&
                coinSample.coins.map((coin) => {
                  const pxPerM = 1400;
                  const coinW = 56;
                  const coinH = 22;
                  const cx = 200 + coin.xM * pxPerM;
                  // 引擎每枚硬幣高度 0.015 m 映射為 22 px
                  const yScale = coinH / 0.015;
                  const bottomY = 208 - coin.yM * yScale;
                  const topY = bottomY - coinH;
                  const isBottom = coin.index === 0;
                  return (
                    <g key={coin.index}>
                      <rect
                        x={cx - coinW / 2}
                        y={topY}
                        width={coinW}
                        height={coinH}
                        rx={5}
                        fill={isBottom ? '#f59e0b' : '#e2e8f0'}
                        stroke={isBottom ? '#92400e' : '#475569'}
                        strokeWidth={2}
                      />
                      <text
                        x={cx}
                        y={topY + 14.5}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={800}
                        fill={isBottom ? '#451a03' : '#1e293b'}
                      >
                        {isBottom ? '底幣' : `#${coin.index + 1}`}
                      </text>
                      {isBottom && coin.vxMps > 0.05 ? (
                        <g>
                          <line
                            x1={cx + coinW / 2 + 4}
                            y1={topY + coinH / 2}
                            x2={cx + coinW / 2 + 44}
                            y2={topY + coinH / 2}
                            stroke="#dc2626"
                            strokeWidth={2.5}
                          />
                          <polygon
                            points={`${cx + coinW / 2 + 44},${topY + coinH / 2 - 5} ${cx + coinW / 2 + 54},${topY + coinH / 2} ${cx + coinW / 2 + 44},${topY + coinH / 2 + 5}`}
                            fill="#dc2626"
                          />
                        </g>
                      ) : null}
                    </g>
                  );
                })}

              {/* 右上角核心物理解說框 */}
              <g transform="translate(460, 18)">
                <rect
                  x={0}
                  y={0}
                  width={260}
                  height={76}
                  rx={10}
                  fill="#f8fafc"
                  stroke="#cbd5e1"
                  strokeWidth={1.2}
                />
                <text x={12} y={20} fontSize={11.5} fontWeight={800} fill="#0f172a">
                  {coinStrikeMode === 'fast_strike' ? '慣性現象：快速敲擊底幣' : '靜摩擦力作用：慢速推動'}
                </text>
                <text x={12} y={40} fontSize={10.5} fill="#334155">
                  {coinStrikeMode === 'fast_strike'
                    ? '底幣受瞬間撞擊飛出，上方疊幣因慣性'
                    : '推動加速度小於靜摩擦臨界，靜摩擦力'}
                </text>
                <text x={12} y={56} fontSize={10.5} fill="#334155">
                  {coinStrikeMode === 'fast_strike'
                    ? '維持靜止傾向，失去支撐後垂直落回原處。'
                    : '帶動上方整疊硬幣一起沿水平方向移動。'}
                </text>
              </g>
            </svg>
          </div>

          {/* 時間進度拖曳 + 物理讀數 */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
            <label className="flex flex-col justify-center rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 sm:col-span-2">
              <div className="flex items-center justify-between">
                <span>時間軸微調（{coinStrikeMode === 'fast_strike' ? '慢動作展開' : '推動進度'}）</span>
                <span className="font-mono font-bold text-teal-800 tabular-nums">
                  {coinTimeS.toFixed(3)} s
                </span>
              </div>
              <input
                type="range"
                data-testid="m12-first-time-slider"
                aria-label="硬幣塔模擬時間軸"
                min={0}
                max={coinMaxTimeS}
                step={coinStrikeMode === 'fast_strike' ? 0.002 : 0.02}
                value={coinTimeS}
                onChange={(e) => setCoinTimeS(Number(e.target.value))}
                className="h-11 w-full cursor-pointer accent-teal-700"
              />
            </label>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <div className="font-semibold text-slate-500">底幣水平位移</div>
              <div
                data-testid="m12-coin-bottom-disp"
                className="mt-0.5 font-mono text-sm font-bold text-amber-800 tabular-nums"
              >
                {formatPhysicalState(coinSample.bottomDisplacementState).text}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <div className="font-semibold text-slate-500">上方疊幣水平偏移</div>
              <div
                data-testid="m12-coin-upper-drift"
                className="mt-0.5 font-mono text-sm font-bold text-teal-800 tabular-nums"
              >
                {formatPhysicalState(coinSample.upperDriftState).text}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <div className="font-semibold text-slate-500">運動階段</div>
              <div
                data-testid="m12-coin-phase"
                className="mt-0.5 font-bold text-slate-900"
              >
                {coinSample.phase ? COIN_PHASE_LABELS[coinSample.phase] : '—'}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== 1B. 伽利略雙斜面實驗 ==================== */}
      {activeDemo === 'galileo' ? (
        <div className="flex flex-1 min-h-0 flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-700">右側傾角：</span>
              {GALILEO_RIGHT_ANGLES_DEG.map((deg) => (
                <button
                  key={deg}
                  type="button"
                  data-testid={`m12-galileo-angle-${deg}`}
                  aria-pressed={rightAngleDeg === deg}
                  onClick={() => {
                    setRightAngleDeg(deg);
                    setGalileoTimeS(0);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 font-mono text-xs font-bold ${
                    rightAngleDeg === deg
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {deg === 0 ? '0° (放平)' : `${deg}°`}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-700">阻力條件：</span>
              <button
                type="button"
                data-testid="m12-galileo-friction-off"
                aria-pressed={!hasFriction}
                onClick={() => {
                  setHasFriction(false);
                  setGalileoTimeS(0);
                }}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-3 text-xs font-bold ${
                  !hasFriction
                    ? 'border-sky-700 bg-sky-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                無摩擦（理想）
              </button>
              <button
                type="button"
                data-testid="m12-galileo-friction-on"
                aria-pressed={hasFriction}
                onClick={() => {
                  setHasFriction(true);
                  setGalileoTimeS(0);
                }}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-3 text-xs font-bold ${
                  hasFriction
                    ? 'border-amber-700 bg-amber-600 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                有摩擦 (μ = 0.08)
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <span className="whitespace-nowrap">初始高度 h₀ = {initialHeightM.toFixed(2)} m</span>
              <input
                type="range"
                aria-label="伽利略斜面初始高度"
                min={0.2}
                max={0.55}
                step={0.05}
                value={initialHeightM}
                onChange={(e) => {
                  setInitialHeightM(Number(e.target.value));
                  setGalileoTimeS(0);
                }}
                className="h-11 w-24 cursor-pointer accent-teal-700"
              />
            </label>
          </div>

          {/* 伽利略雙斜面 SVG 畫布 */}
          <div className="relative flex flex-1 min-h-0 flex-col items-center justify-center rounded-2xl border border-slate-300 bg-white p-2 lab-grid-light">
            <svg
              viewBox="0 0 760 270"
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full select-none"
              role="img"
              aria-label="伽利略雙斜面理想實驗互動畫布"
            >
              {/* 初始高度 h0 水平虛線 */}
              <line
                x1={40}
                y1={galileoGeometry.h0LineY}
                x2={730}
                y2={galileoGeometry.h0LineY}
                stroke="#0284c7"
                strokeWidth={1.4}
                strokeDasharray="6 4"
              />
              <text
                x={44}
                y={galileoGeometry.h0LineY - 6}
                fontSize={11}
                fontWeight={700}
                fill="#0369a1"
              >
                原始釋放高度 h₀ = {initialHeightM.toFixed(2)} m
              </text>

              {/* 水平基準線 y = 0 */}
              <line
                x1={40}
                y1={galileoGeometry.floorY}
                x2={730}
                y2={galileoGeometry.floorY}
                stroke="#94a3b8"
                strokeWidth={1.5}
              />

              {/* 左右斜面軌道 */}
              <polyline
                points={`${galileoGeometry.leftTopX},${galileoGeometry.leftTopY} ${galileoGeometry.vertexX},${galileoGeometry.floorY} ${Math.min(725, galileoGeometry.rightEndX)},${galileoGeometry.rightEndY}`}
                fill="none"
                stroke={hasFriction ? '#b45309' : '#0f766e'}
                strokeWidth={5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* 水平延伸標尺（0° 時清楚呈現捲動距離刻度） */}
              {rightAngleDeg === 0
                ? [0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5].map((mMark) => {
                    const sx = galileoGeometry.toSvgX(mMark);
                    if (sx < galileoGeometry.vertexX - 2 || sx > 725) return null;
                    return (
                      <g key={mMark}>
                        <line
                          x1={sx}
                          y1={galileoGeometry.floorY}
                          x2={sx}
                          y2={galileoGeometry.floorY + 8}
                          stroke="#334155"
                          strokeWidth={1.5}
                        />
                        <text
                          x={sx}
                          y={galileoGeometry.floorY + 21}
                          textAnchor="middle"
                          fontSize={10}
                          fontFamily="ui-monospace, monospace"
                          fontWeight={700}
                          fill="#334155"
                        >
                          {mMark.toFixed(1)}m
                        </text>
                      </g>
                    );
                  })
                : null}

              {/* 頻閃軌跡點 */}
              {galileoTrailPoints.map((pt, idx) => {
                const px = galileoGeometry.toSvgX(pt.xM);
                const py = galileoGeometry.toSvgY(pt.yM) - 9;
                if (px < 20 || px > 735) return null;
                return (
                  <circle
                    key={idx}
                    cx={px}
                    cy={py}
                    r={3}
                    fill="#0284c7"
                    opacity={0.35}
                  />
                );
              })}

              {/* 運動小球與即時速度向量 */}
              {galileoSample.isValid ? (
                <g>
                  {(() => {
                    const bx = galileoGeometry.toSvgX(galileoSample.xM);
                    const by = galileoGeometry.toSvgY(galileoSample.yM) - 9;
                    const dirRad =
                      galileoSample.region === 'left_ramp'
                        ? (45 * Math.PI) / 180
                        : -(rightAngleDeg * Math.PI) / 180;
                    const arrowLen = Math.min(60, galileoSample.speedMps * 18);
                    return (
                      <g>
                        <circle
                          cx={bx}
                          cy={by}
                          r={10}
                          fill="#0f766e"
                          stroke="#ffffff"
                          strokeWidth={2}
                        />
                        {arrowLen > 3 ? (
                          <g>
                            <line
                              x1={bx}
                              y1={by}
                              x2={bx + arrowLen * Math.cos(dirRad)}
                              y2={by + arrowLen * Math.sin(dirRad)}
                              stroke="#dc2626"
                              strokeWidth={2.5}
                            />
                            <text
                              x={bx + arrowLen * Math.cos(dirRad) + 6}
                              y={by + arrowLen * Math.sin(dirRad) - 6}
                              fontSize={10.5}
                              fontWeight={800}
                              fill="#dc2626"
                            >
                              v = {galileoSample.speedMps.toFixed(2)} m/s
                            </text>
                          </g>
                        ) : null}
                      </g>
                    );
                  })()}
                </g>
              ) : null}

              {/* 角度標註與推理提示 */}
              <text x={115} y={256} textAnchor="middle" fontSize={11} fontWeight={700} fill="#475569">
                左側固定斜面 45°
              </text>
              <text x={500} y={256} textAnchor="middle" fontSize={11} fontWeight={700} fill="#0f172a">
                {rightAngleDeg === 0
                  ? hasFriction
                    ? '右側水平軌道 (0°)：受摩擦力減速終至靜止'
                    : '右側水平軌道 (0°)：無阻力維持等速度直線運動'
                  : `右側傾角 ${rightAngleDeg}°：${hasFriction ? '因摩擦損耗高度低於 h₀' : '理想無摩擦必回升至原高度 h₀'}`}
              </text>
            </svg>
          </div>

          {/* 時間拖曳 + 伽利略物理讀數 */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
            <label className="flex flex-col justify-center rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 sm:col-span-2">
              <div className="flex items-center justify-between">
                <span>時間軸進度</span>
                <span className="font-mono font-bold text-teal-800 tabular-nums">
                  {galileoTimeS.toFixed(2)} s
                </span>
              </div>
              <input
                type="range"
                data-testid="m12-galileo-time-slider"
                aria-label="伽利略雙斜面模擬時間軸"
                min={0}
                max={galileoMaxTimeS}
                step={0.02}
                value={galileoTimeS}
                onChange={(e) => setGalileoTimeS(Number(e.target.value))}
                className="h-11 w-full cursor-pointer accent-teal-700"
              />
            </label>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <div className="font-semibold text-slate-500">瞬時速率 v</div>
              <div
                data-testid="m12-galileo-speed"
                className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums"
              >
                {formatPhysicalState(galileoSample.speedState).text}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <div className="font-semibold text-slate-500">右側最大回升高度</div>
              <div
                data-testid="m12-galileo-max-height"
                className="mt-0.5 font-mono text-sm font-bold text-teal-800 tabular-nums"
              >
                {formatPhysicalState(galileoSummary.maxHeightState).text}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <div className="font-semibold text-slate-500">右側總滑行距離</div>
              <div
                data-testid="m12-galileo-travel-dist"
                className="mt-0.5 font-mono text-sm font-bold text-sky-900 tabular-nums"
                title={formatPhysicalState(galileoSummary.rightTravelDistanceState).reason}
              >
                {formatPhysicalState(galileoSummary.rightTravelDistanceState).text}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ==================== 1C. 公車車廂慣性與雙參考坐標系 ==================== */}
      {activeDemo === 'bus' ? (
        <div className="flex flex-1 min-h-0 flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-700">行駛狀態：</span>
              {BUS_SCENARIO_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`m12-bus-scenario-${opt.id}`}
                  aria-pressed={busScenario === opt.id}
                  onClick={() => {
                    setBusScenario(opt.id);
                    setBusTimeS(0);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
                    busScenario === opt.id
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Compass className="h-4 w-4 text-sky-700" aria-hidden="true" />
              <span className="text-xs font-bold text-slate-700">參考坐標系：</span>
              <button
                type="button"
                data-testid="m12-bus-frame-ground"
                aria-pressed={observerFrame === 'ground'}
                onClick={() => setObserverFrame('ground')}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
                  observerFrame === 'ground'
                    ? 'border-sky-700 bg-sky-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                車外地面觀察者
              </button>
              <button
                type="button"
                data-testid="m12-bus-frame-cabin"
                aria-pressed={observerFrame === 'bus_cabin'}
                onClick={() => setObserverFrame('bus_cabin')}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
                  observerFrame === 'bus_cabin'
                    ? 'border-sky-700 bg-sky-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                車內乘客參考系
              </button>
            </div>

            {busScenario !== 'constant_velocity' ? (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <span className="whitespace-nowrap">
                  {busScenario === 'sudden_start' ? '加速量值' : '減速量值'}{' '}
                  {busAccelMagMps2.toFixed(1)} m/s²
                </span>
                <input
                  type="range"
                  aria-label="公車加減速度大小"
                  min={1.0}
                  max={5.0}
                  step={0.2}
                  value={busAccelMagMps2}
                  onChange={(e) => {
                    setBusAccelMagMps2(Number(e.target.value));
                    setBusTimeS(0);
                  }}
                  className="h-11 w-24 cursor-pointer accent-teal-700"
                />
              </label>
            ) : null}
          </div>

          {/* 公車慣性 SVG 畫布 */}
          <div className="relative flex flex-1 min-h-0 flex-col items-center justify-center rounded-2xl border border-slate-300 bg-white p-2 lab-grid-light">
            <svg
              viewBox="0 0 760 270"
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full select-none"
              role="img"
              aria-label="公車車廂單擺與乘客慣性雙參考坐標系畫布"
            >
              {/* 天空與公路 */}
              <rect x={16} y={14} width={728} height={198} rx={12} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={1.2} />
              <line x1={16} y1={212} x2={744} y2={212} stroke="#475569" strokeWidth={3} />

              {/* 路標柱（於地面參考系靜止循環、於車廂參考系向後飛逝） */}
              {(() => {
                const pxPerM = 18;
                const roadCycleWidth = 720;
                const worldShiftPx =
                  observerFrame === 'bus_cabin'
                    ? busSample.roadOffsetInFrameXM * pxPerM
                    : -Math.max(0, busSample.busPositionXM * pxPerM - 160);
                const postOffsets = [0, 180, 360, 540];
                return postOffsets.map((baseX, idx) => {
                  const wrappedX =
                    ((((baseX + worldShiftPx) % roadCycleWidth) + roadCycleWidth) %
                      roadCycleWidth) +
                    20;
                  return (
                    <g key={idx}>
                      <line x1={wrappedX} y1={170} x2={wrappedX} y2={212} stroke="#64748b" strokeWidth={3} />
                      <circle cx={wrappedX} cy={164} r={8} fill="#10b981" stroke="#065f46" strokeWidth={1.5} />
                      <text
                        x={wrappedX}
                        y={228}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={700}
                        fill="#475569"
                      >
                        路標 {idx + 1}
                      </text>
                    </g>
                  );
                });
              })()}

              {/* 地面觀察者（僅地面參考系顯示於路旁） */}
              {observerFrame === 'ground' ? (
                <g transform="translate(66, 174)">
                  <circle cx={0} cy={0} r={6} fill="#0284c7" />
                  <line x1={0} y1={6} x2={0} y2={26} stroke="#0284c7" strokeWidth={2.5} />
                  <line x1={0} y1={26} x2={-6} y2={38} stroke="#0284c7" strokeWidth={2} />
                  <line x1={0} y1={26} x2={6} y2={38} stroke="#0284c7" strokeWidth={2} />
                  <text x={0} y={-11} textAnchor="middle" fontSize={10} fontWeight={700} fill="#0369a1">
                    地面觀察者
                  </text>
                </g>
              ) : null}

              {/* 公車車廂主體 */}
              {(() => {
                const pxPerM = 18;
                const busCenterX =
                  observerFrame === 'bus_cabin'
                    ? 380
                    : Math.min(480, 220 + busSample.busPositionXM * pxPerM);
                const roofY = 58;
                const floorY = 192;
                const pivotX = busCenterX - 45;
                const pivotY = roofY + 12;
                const pendLenPx = 86;
                const angleRad = busSample.pendulumAngleRad;
                // 引擎定義：sudden_start -> pendulumAngleRad < 0（往後 -x 偏轉），emergency_brake -> > 0（往前 +x 偏轉）
                const bobX = pivotX + pendLenPx * Math.sin(angleRad);
                const bobY = pivotY + pendLenPx * Math.cos(angleRad);

                const leanDeg =
                  busSample.leanDirection === 'backward'
                    ? -18
                    : busSample.leanDirection === 'forward'
                      ? 18
                      : 0;
                const passengerBaseX = busCenterX + 75;
                const passengerBaseY = floorY;

                return (
                  <g>
                    {/* 車體外框 */}
                    <rect
                      x={busCenterX - 165}
                      y={roofY}
                      width={330}
                      height={floorY - roofY}
                      rx={14}
                      fill="#ffffff"
                      stroke="#0f172a"
                      strokeWidth={2.5}
                      opacity={0.95}
                    />
                    {/* 車頭前窗指示（向右前進） */}
                    <rect
                      x={busCenterX + 128}
                      y={roofY + 18}
                      width={32}
                      height={54}
                      rx={4}
                      fill="#bae6fd"
                      stroke="#0284c7"
                      strokeWidth={1.5}
                    />
                    <text
                      x={busCenterX + 144}
                      y={roofY + 90}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={800}
                      fill="#0369a1"
                    >
                      車頭 →
                    </text>

                    {/* 車輪 */}
                    <circle cx={busCenterX - 95} cy={202} r={14} fill="#334155" stroke="#0f172a" strokeWidth={2} />
                    <circle cx={busCenterX + 95} cy={202} r={14} fill="#334155" stroke="#0f172a" strokeWidth={2} />

                    {/* 垂直基準虛線 (0°) */}
                    <line
                      x1={pivotX}
                      y1={pivotY}
                      x2={pivotX}
                      y2={pivotY + pendLenPx + 10}
                      stroke="#94a3b8"
                      strokeWidth={1.3}
                      strokeDasharray="4 4"
                    />

                    {/* 車內懸吊單擺 */}
                    <line
                      x1={pivotX}
                      y1={pivotY}
                      x2={bobX}
                      y2={bobY}
                      stroke="#0f766e"
                      strokeWidth={2.5}
                    />
                    <circle
                      cx={bobX}
                      cy={bobY}
                      r={10}
                      fill="#f59e0b"
                      stroke="#92400e"
                      strokeWidth={2}
                    />
                    <text
                      x={pivotX}
                      y={pivotY - 4}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={700}
                      fill="#0f766e"
                    >
                      θ = {busSample.pendulumAngleDeg.toFixed(1)}°
                    </text>

                    {/* 站立乘客（隨加速度傾向後／前／垂直） */}
                    <g transform={`translate(${passengerBaseX}, ${passengerBaseY})`}>
                      {/* 雙腳穩踩車廂地板 */}
                      <line x1={-6} y1={0} x2={-2} y2={-28} stroke="#1e293b" strokeWidth={3} />
                      <line x1={6} y1={0} x2={2} y2={-28} stroke="#1e293b" strokeWidth={3} />
                      {/* 上半身依慣性傾倒 */}
                      <g transform={`translate(0, -28) rotate(${leanDeg})`}>
                        <line x1={0} y1={0} x2={0} y2={-36} stroke="#0f766e" strokeWidth={3.5} />
                        <circle cx={0} cy={-46} r={9} fill="#0f766e" />
                      </g>
                      <text x={0} y={-88} textAnchor="middle" fontSize={10} fontWeight={700} fill="#334155">
                        乘客
                      </text>
                    </g>

                    {/* 車速箭頭 */}
                    {busSample.busVelocityMps > 0.1 ? (
                      <g>
                        <line
                          x1={busCenterX - 40}
                          y1={roofY - 14}
                          x2={busCenterX + 40}
                          y2={roofY - 14}
                          stroke="#0284c7"
                          strokeWidth={2.5}
                        />
                        <polygon
                          points={`${busCenterX + 40},${roofY - 19} ${busCenterX + 50},${roofY - 14} ${busCenterX + 40},${roofY - 9}`}
                          fill="#0284c7"
                        />
                        <text
                          x={busCenterX}
                          y={roofY - 22}
                          textAnchor="middle"
                          fontSize={10.5}
                          fontWeight={700}
                          fill="#0369a1"
                        >
                          前進方向 v = {busSample.busVelocityMps.toFixed(1)} m/s
                        </text>
                      </g>
                    ) : null}
                  </g>
                );
              })()}

              {/* 參考坐標系說明標籤 */}
              <g transform="translate(24, 22)">
                <rect x={0} y={0} width={285} height={42} rx={8} fill="#eff6ff" stroke="#93c5fd" />
                <text x={10} y={17} fontSize={10.5} fontWeight={800} fill="#1e3a8a">
                  {observerFrame === 'ground'
                    ? '地面觀察者：繩張力水平分量使擺球隨車加速'
                    : '車內參考系：擺球相對於車廂偏角 tan(θ) = a/g'}
                </text>
                <text x={10} y={33} fontSize={10} fill="#1d4ed8">
                  {busSample.hasStoppedAfterBrake
                    ? '公車已完全煞停 (a = 0)，單擺恢復垂直 0.0°'
                    : `理論偏角公式：tan(|θ|) = ${busEqPreview.tanAngleMagnitude.toFixed(3)}`}
                </text>
              </g>
            </svg>
          </div>

          {/* 公車時間軸 + 物理讀數 */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
            <label className="flex flex-col justify-center rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 sm:col-span-2">
              <div className="flex items-center justify-between">
                <span>行駛時間軸</span>
                <span className="font-mono font-bold text-teal-800 tabular-nums">
                  {busTimeS.toFixed(2)} s
                </span>
              </div>
              <input
                type="range"
                data-testid="m12-bus-time-slider"
                aria-label="公車模擬時間軸"
                min={0}
                max={busMaxTimeS}
                step={0.05}
                value={busTimeS}
                onChange={(e) => setBusTimeS(Number(e.target.value))}
                className="h-11 w-full cursor-pointer accent-teal-700"
              />
            </label>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <div className="font-semibold text-slate-500">公車瞬時速度</div>
              <div
                data-testid="m12-bus-velocity"
                className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums"
              >
                {formatPhysicalState(busSample.velocityState).text}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <div className="font-semibold text-slate-500">單擺偏角 θ</div>
              <div
                data-testid="m12-bus-angle"
                className="mt-0.5 font-mono text-sm font-bold text-teal-800 tabular-nums"
              >
                {formatPhysicalState(busSample.angleState).text}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <div className="font-semibold text-slate-500">乘客傾倒方向</div>
              <div
                data-testid="m12-bus-lean"
                className="mt-0.5 font-bold text-slate-900"
              >
                {LEAN_LABELS[busSample.leanDirection]}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
