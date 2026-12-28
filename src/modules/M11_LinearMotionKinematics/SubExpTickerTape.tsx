import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  MoveHorizontal,
  Pause,
  Play,
  RotateCcw,
  Ruler as RulerIcon,
  Scissors,
  Sparkles,
} from 'lucide-react';
import {
  formatRulerReading,
  type RulerMinScaleCm,
} from '../../engines/instrumentMath';
import {
  formatPhysicalState,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M11_TICKER_PRESETS,
  analyzeMeasuredTickerStrips,
  generateTickerTapeModel,
  type TickerDotsPerInterval,
  type TickerFrequencyHz,
} from './m11Engine';

export interface SubExpTickerTapeObservation {
  frequencyHz: TickerFrequencyHz;
  dotsPerInterval: TickerDotsPerInterval;
  intervalDurationS: number;
  initialVelocityMps: number;
  accelerationMps2: number;
  isValidTape: boolean;
  isCutHistogramVisible: boolean;
  measuredStripCount: number;
  measuredAccelerationMps2: number | null;
  theoreticalAccelerationMps2: number | null;
}

export interface SubExpTickerTapeProps {
  playIntent: PlayIntentState;
  resetCounter: number;
  localPlayOverride: boolean | null;
  onToggleLocalPlay: () => void;
  onStopLocalPlay: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpTickerTapeObservation) => void;
}

const TAPE_SVG_W = 780;
const TAPE_SVG_H = 228;
const TIMER_BOX_W = 78;
const TAPE_ORIGIN_X = TIMER_BOX_W + 16;
const TAPE_PAD_RIGHT = 34;
const TAPE_DRAW_W = TAPE_SVG_W - TAPE_ORIGIN_X - TAPE_PAD_RIGHT;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatFractionT(freq: TickerFrequencyHz, dots: TickerDotsPerInterval): string {
  if (freq === 60 && dots === 5) return '5/60 = 1/12 s';
  if (freq === 60 && dots === 1) return '1/60 s';
  if (freq === 50 && dots === 5) return '5/50 = 0.10 s';
  if (freq === 50 && dots === 1) return '1/50 = 0.02 s';
  return `${dots}/${freq} s`;
}

export function SubExpTickerTape({
  playIntent,
  resetCounter,
  localPlayOverride,
  onToggleLocalPlay,
  onStopLocalPlay,
  onRecordDataPoint,
  onObservationChange,
}: SubExpTickerTapeProps) {
  const [frequencyHz, setFrequencyHz] = useState<TickerFrequencyHz>(60);
  const [dotsPerInterval, setDotsPerInterval] =
    useState<TickerDotsPerInterval>(5);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    M11_TICKER_PRESETS[0].id,
  );
  const [initialVelocityMps, setInitialVelocityMps] = useState<number>(
    M11_TICKER_PRESETS[0].initialVelocityMps,
  );
  const [accelerationMps2, setAccelerationMps2] = useState<number>(
    M11_TICKER_PRESETS[0].accelerationMps2,
  );
  const [totalIntervals] = useState<number>(5);

  const model = useMemo(
    () =>
      generateTickerTapeModel({
        frequencyHz,
        dotsPerInterval,
        initialVelocityMps,
        accelerationMps2,
        totalIntervals,
      }),
    [frequencyHz, dotsPerInterval, initialVelocityMps, accelerationMps2, totalIntervals],
  );

  // 紙帶拉出進度時間（初始即顯示完整實驗紙帶方便立即量測，按播放則從頭動態拉出）
  const [pullTimeS, setPullTimeS] = useState<number>(() => model.totalDurationS);
  const [isHistogramCut, setIsHistogramCut] = useState<boolean>(false);

  // 虛擬直尺狀態（可沿紙帶水平拖曳，並設有可拖曳紅色量測游標）
  const [minScaleCm, setMinScaleCm] = useState<RulerMinScaleCm>(0.1);
  const [rulerOffsetCm, setRulerOffsetCm] = useState<number>(0);
  const [caliperOffsetCm, setCaliperOffsetCm] = useState<number>(2.5);
  const [measuredStripsCm, setMeasuredStripsCm] = useState<Array<number | null>>(
    () => Array.from({ length: totalIntervals }, () => null),
  );
  const [activeMeasureIdx, setActiveMeasureIdx] = useState<number>(0);

  const tapeStageRef = useRef<HTMLDivElement | null>(null);
  const dragTargetRef = useRef<{
    kind: 'ruler' | 'caliper';
    startClientX: number;
    baseCm: number;
  } | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const lastStepCounterRef = useRef<number>(playIntent.stepCounter);
  const lastResetCounterRef = useRef<number>(resetCounter);

  const isPlaying = localPlayOverride ?? playIntent.isPlaying;

  // 若紙帶長度隨參數更新，保持預設完整展開（若為待機）或限制上限
  useEffect(() => {
    if (!model.isValid) {
      setPullTimeS(0);
      return;
    }
    setPullTimeS(model.totalDurationS);
    setMeasuredStripsCm(Array.from({ length: model.totalIntervals }, () => null));
    setActiveMeasureIdx(0);
    setRulerOffsetCm(0);
    if (model.strips[0]) {
      setCaliperOffsetCm(Number(model.strips[0].lengthCm.toFixed(2)));
    }
  }, [
    model.isValid,
    model.totalDurationS,
    model.totalIntervals,
    frequencyHz,
    dotsPerInterval,
    initialVelocityMps,
    accelerationMps2,
  ]);

  // 全域重設同步：將紙帶收回起點待命
  useEffect(() => {
    if (lastResetCounterRef.current !== resetCounter) {
      lastResetCounterRef.current = resetCounter;
      setPullTimeS(0);
      setIsHistogramCut(false);
      setMeasuredStripsCm(Array.from({ length: totalIntervals }, () => null));
      setActiveMeasureIdx(0);
    }
  }, [resetCounter, totalIntervals]);

  // 全域單步同步：每次前進一個取樣區間 T
  useEffect(() => {
    if (lastStepCounterRef.current !== playIntent.stepCounter) {
      lastStepCounterRef.current = playIntent.stepCounter;
      if (model.isValid) {
        setPullTimeS((prev) =>
          Math.min(
            model.totalDurationS,
            prev + model.intervalDurationS,
          ),
        );
      }
    }
  }, [playIntent.stepCounter, model.isValid, model.totalDurationS, model.intervalDurationS]);

  // 若已經拉到底且使用者啟動播放，則自動從 t = 0 重頭拉出
  useEffect(() => {
    if (isPlaying && model.isValid) {
      setPullTimeS((prev) =>
        prev >= model.totalDurationS - 1e-6 ? 0 : prev,
      );
    }
  }, [isPlaying, model.isValid, model.totalDurationS]);

  // 動態拉出紙帶與打點動畫迴圈（慢速 0.25x 時特別能看清打點節奏）
  useEffect(() => {
    if (!isPlaying || !model.isValid) {
      lastFrameRef.current = null;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = (now: number) => {
      if (lastFrameRef.current !== null) {
        // 物理 60 Hz 總長約 0.42 s，適度乘以慢動作可視係數 (0.35) 使現場拉出清晰可辨
        const dt =
          ((now - lastFrameRef.current) / 1000) * playIntent.speed * 0.35;
        setPullTimeS((prev) => {
          const next = prev + dt;
          if (next >= model.totalDurationS) {
            onStopLocalPlay();
            return model.totalDurationS;
          }
          return next;
        });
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
  }, [isPlaying, model.isValid, model.totalDurationS, playIntent.speed, onStopLocalPlay]);

  // 動態等比例畫布尺度（紙帶與虛擬直尺共用同一 pxPerCm）
  const displaySpanCm = useMemo(() => {
    const raw = Math.max(8, model.totalLengthCm + 3);
    return Math.ceil(raw / 2) * 2;
  }, [model.totalLengthCm]);

  const pxPerCm = TAPE_DRAW_W / displaySpanCm;
  const cmToTapeX = (cm: number): number => TAPE_ORIGIN_X + cm * pxPerCm;

  const rulerLengthCm = Math.max(8, Math.min(20, Math.ceil(displaySpanCm * 0.65)));
  const rulerReading = formatRulerReading(caliperOffsetCm, minScaleCm);

  // 已揭露之紙帶點與段
  const revealedDots = useMemo(
    () => model.dots.filter((d) => d.timeS <= pullTimeS + 1e-7),
    [model.dots, pullTimeS],
  );
  const currentTipCm =
    revealedDots.length > 0
      ? revealedDots[revealedDots.length - 1].positionCm
      : 0;
  const isTapeCompleted =
    model.isValid && pullTimeS >= model.totalDurationS - 1e-6;

  // 學生以虛擬直尺量測完成之段長分析
  const completedMeasured = useMemo(
    () => measuredStripsCm.filter((v): v is number => v !== null),
    [measuredStripsCm],
  );

  const measuredAnalysis = useMemo(
    () =>
      analyzeMeasuredTickerStrips({
        stripLengthsCm: completedMeasured,
        frequencyHz,
        dotsPerInterval,
      }),
    [completedMeasured, frequencyHz, dotsPerInterval],
  );

  // 回報觀測狀態給 M11Module（預留任務 2 檢核）
  useEffect(() => {
    onObservationChange?.({
      frequencyHz,
      dotsPerInterval,
      intervalDurationS: model.intervalDurationS,
      initialVelocityMps,
      accelerationMps2,
      isValidTape: model.isValid,
      isCutHistogramVisible: isHistogramCut,
      measuredStripCount: completedMeasured.length,
      measuredAccelerationMps2: measuredAnalysis.derivedAccelerationMps2,
      theoreticalAccelerationMps2: model.meanAccelerationMps2,
    });
  }, [
    onObservationChange,
    frequencyHz,
    dotsPerInterval,
    model.intervalDurationS,
    model.isValid,
    model.meanAccelerationMps2,
    initialVelocityMps,
    accelerationMps2,
    isHistogramCut,
    completedMeasured.length,
    measuredAnalysis.derivedAccelerationMps2,
  ]);

  const applyPreset = (presetId: string) => {
    const found = M11_TICKER_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    onStopLocalPlay();
    setSelectedPresetId(found.id);
    setInitialVelocityMps(found.initialVelocityMps);
    setAccelerationMps2(found.accelerationMps2);
  };

  // 直尺與紅色游標水平拖曳（同一 pxPerCm 比例尺）
  const handleStagePointerDown = (
    kind: 'ruler' | 'caliper',
    e: React.PointerEvent<HTMLElement | SVGElement>,
  ) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 忽略合成事件 capture 限制
    }
    dragTargetRef.current = {
      kind,
      startClientX: e.clientX,
      baseCm: kind === 'ruler' ? rulerOffsetCm : caliperOffsetCm,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragTargetRef.current || !tapeStageRef.current) return;
    const rect = tapeStageRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgDx = ((e.clientX - dragTargetRef.current.startClientX) / rect.width) * TAPE_SVG_W;
    const deltaCm = svgDx / pxPerCm;
    const nextRaw = dragTargetRef.current.baseCm + deltaCm;
    const snapStep = minScaleCm === 0.1 ? 0.05 : 0.1;
    const snapped = Math.round(nextRaw / snapStep) * snapStep;

    if (dragTargetRef.current.kind === 'ruler') {
      setRulerOffsetCm(clamp(snapped, 0, Math.max(0, displaySpanCm - 2)));
    } else {
      setCaliperOffsetCm(clamp(snapped, 0, rulerLengthCm));
    }
  };

  const handleStagePointerUp = () => {
    dragTargetRef.current = null;
  };

  const alignRulerToStrip = (stripIdx: number) => {
    const strip = model.strips[stripIdx];
    if (!strip) return;
    setActiveMeasureIdx(stripIdx);
    setRulerOffsetCm(Number(strip.startPositionCm.toFixed(2)));
    setCaliperOffsetCm(
      clamp(Number(strip.lengthCm.toFixed(2)), 0, rulerLengthCm),
    );
  };

  const recordCurrentStripMeasurement = () => {
    if (!model.isValid || activeMeasureIdx >= model.strips.length) return;
    const measuredVal = Number(caliperOffsetCm.toFixed(minScaleCm === 1 ? 1 : 2));
    setMeasuredStripsCm((prev) =>
      prev.map((v, i) => (i === activeMeasureIdx ? measuredVal : v)),
    );
    if (activeMeasureIdx + 1 < model.strips.length) {
      const nextStrip = model.strips[activeMeasureIdx + 1];
      setActiveMeasureIdx(activeMeasureIdx + 1);
      setRulerOffsetCm(Number(nextStrip.startPositionCm.toFixed(2)));
      setCaliperOffsetCm(
        clamp(Number(nextStrip.lengthCm.toFixed(2)), 0, rulerLengthCm),
      );
    }
  };

  const autoMeasureAllStrips = () => {
    if (!model.isValid) return;
    setMeasuredStripsCm(
      model.strips.map((s) => Number(s.lengthCm.toFixed(2))),
    );
  };

  const handleRecordToDataTable = () => {
    if (!model.isValid) return;
    onRecordDataPoint?.({
      id: `m11-tape-${Date.now()}`,
      t: Number(model.totalDurationS.toFixed(3)),
      series: {
        acceleration: physicalValue(model.meanAccelerationMps2 ?? 0, {
          unit: 'm/s²',
          precision: 2,
        }),
        deltaDxCm: physicalValue(model.meanDeltaDxCm ?? 0, {
          unit: 'cm',
          precision: 2,
        }),
        intervalS: physicalValue(model.intervalDurationS, {
          unit: 's',
          precision: 4,
        }),
      },
      note: `${frequencyHz} Hz 每 ${dotsPerInterval} 點 (T=${formatFractionT(frequencyHz, dotsPerInterval)}), a=${(model.meanAccelerationMps2 ?? 0).toFixed(2)} m/s²`,
    });
  };

  // 構建直尺刻度
  const rulerTicks = useMemo(() => {
    const out: Array<{ cm: number; h: number; major: boolean; label?: string }> = [];
    const subSteps = minScaleCm === 0.1 ? 10 : 1;
    const count = rulerLengthCm * subSteps;
    for (let i = 0; i <= count; i += 1) {
      const cm = i / subSteps;
      const major = i % subSteps === 0;
      const half = subSteps === 10 && i % 5 === 0 && !major;
      out.push({
        cm,
        h: major ? 20 : half ? 13 : 8,
        major,
        label: major ? String(cm) : undefined,
      });
    }
    return out;
  }, [rulerLengthCm, minScaleCm]);

  const accelFormatted = formatPhysicalState(model.accelerationState);

  // 直方圖 SVG 幾何參數
  const histW = 760;
  const histH = 225;
  const histPadL = 56;
  const histPadR = 32;
  const histPadT = 26;
  const histPadB = 34;
  const histPlotW = histW - histPadL - histPadR;
  const histPlotH = histH - histPadT - histPadB;
  const maxStripCm = Math.max(
    0.2,
    ...model.strips.map((s) => s.lengthCm),
  );
  const rawHistMax = maxStripCm * 1.18;
  const histMaxY =
    rawHistMax <= 1.2
      ? Math.max(0.4, Number((Math.ceil(rawHistMax * 5) / 5).toFixed(1)))
      : Math.ceil(rawHistMax / 2) * 2;

  const [showTableDrawer, setShowTableDrawer] = useState(false);

  return (
    <div
      data-testid="m11-sub2-ticker"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2 text-slate-900"
    >
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <div role="group" aria-label="電源頻率切換" className="inline-flex items-center gap-0.5 rounded-xl border border-slate-300 bg-slate-50 p-0.5">
            {([60, 50] as const).map((freq) => (
              <button
                key={freq}
                type="button"
                data-testid={`m11-freq-${freq}`}
                aria-pressed={frequencyHz === freq}
                onClick={() => {
                  onStopLocalPlay();
                  setFrequencyHz(freq);
                }}
                className={`min-h-[44px] min-w-[44px] rounded-lg px-2 font-mono text-xs font-bold transition-colors ${
                  frequencyHz === freq ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {freq}Hz
              </button>
            ))}
          </div>

          <div role="group" aria-label="計時點取點間隔" className="inline-flex items-center gap-0.5 rounded-xl border border-slate-300 bg-slate-50 p-0.5">
            {([1, 5] as const).map((dots) => (
              <button
                key={dots}
                type="button"
                data-testid={`m11-dots-${dots}`}
                aria-pressed={dotsPerInterval === dots}
                onClick={() => {
                  onStopLocalPlay();
                  setDotsPerInterval(dots);
                }}
                className={`min-h-[44px] min-w-[44px] rounded-lg px-2 text-xs font-bold transition-colors ${
                  dotsPerInterval === dots ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                每{dots}點
              </button>
            ))}
          </div>

          <span data-testid="m11-ticker-period-badge" className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 font-mono text-xs font-extrabold text-teal-950">
            T={formatFractionT(frequencyHz, dotsPerInterval)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="m11-ticker-play-btn"
            disabled={!model.isValid}
            onClick={onToggleLocalPlay}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap shadow-sm disabled:opacity-50 ${
              isPlaying ? 'bg-amber-600 text-white hover:bg-amber-700' : 'bg-teal-700 text-white hover:bg-teal-800'
            }`}
          >
            {isPlaying ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
            {isPlaying ? '暫停' : '拉出'}
          </button>

          {!isTapeCompleted && model.isValid ? (
            <button
              type="button"
              data-testid="m11-ticker-complete-btn"
              onClick={() => {
                onStopLocalPlay();
                setPullTimeS(model.totalDurationS);
              }}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
              拉完
            </button>
          ) : null}

          <button
            type="button"
            data-testid="m11-ticker-cut-btn"
            disabled={!model.isValid || !isTapeCompleted}
            aria-pressed={isHistogramCut}
            onClick={() => setIsHistogramCut((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap shadow-sm transition-colors disabled:opacity-50 ${
              isHistogramCut ? 'border-amber-700 bg-amber-600 text-white' : 'border-amber-600 bg-amber-50 text-amber-950 hover:bg-amber-100'
            }`}
          >
            <Scissors className="h-4 w-4" aria-hidden="true" />
            {isHistogramCut ? '回紙帶' : '剪段直方圖'}
          </button>

          <button
            type="button"
            aria-expanded={showTableDrawer}
            onClick={() => setShowTableDrawer((v) => !v)}
            className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
              showTableDrawer ? 'border-indigo-700 bg-indigo-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            各段數據
          </button>

          <button
            type="button"
            data-testid="m11-ticker-reset-btn"
            onClick={() => {
              onStopLocalPlay();
              setPullTimeS(0);
              setIsHistogramCut(false);
            }}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {!model.isValid ? (
        <div data-testid="m11-ticker-invalid-banner" className="shrink-0 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-900">
          物理不成立：{model.statusNote}
        </div>
      ) : model.isStationary ? (
        <div className="shrink-0 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900">
          靜止：v₀ = 0 且 a = 0，紙帶未拉動。
        </div>
      ) : null}

      {/* 超大 100% 寬主舞台：紙帶＋1:1 直尺 或 剪段直方圖 */}
      <div className="relative flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
        <div className="shrink-0 mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="flex items-center gap-1.5 text-base font-extrabold text-slate-900">
              <RulerIcon className="h-4 w-4 text-amber-700" aria-hidden="true" />
              {isHistogramCut ? '剪段並排直方圖 (Δx = aT²)' : '打點紙帶與 1:1 虛擬直尺'}
            </span>
            <div data-testid="m11-tape-ruler-reading" className="flex items-center gap-1 font-mono text-lg font-extrabold tabular-nums">
              <span className="text-slate-600">Δx =</span>
              <span className="text-slate-900">{rulerReading.accurateText}</span>
              <span className="rounded bg-rose-100 px-1 text-rose-700">{rulerReading.estimatedDigit}</span>
              <span className="text-slate-600">{rulerReading.unit}</span>
            </div>
            <span data-testid="m11-derived-accel-value" className="font-mono text-base font-extrabold text-teal-800 tabular-nums">
              a = {accelFormatted.text}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              data-testid="m11-ruler-scale-1"
              aria-pressed={minScaleCm === 1}
              onClick={() => setMinScaleCm(1)}
              className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-xs font-bold ${
                minScaleCm === 1 ? 'border-amber-700 bg-amber-600 text-white' : 'border-slate-300 bg-slate-50 text-slate-700'
              }`}
            >
              1cm
            </button>
            <button
              type="button"
              data-testid="m11-ruler-scale-01"
              aria-pressed={minScaleCm === 0.1}
              onClick={() => setMinScaleCm(0.1)}
              className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-xs font-bold ${
                minScaleCm === 0.1 ? 'border-amber-700 bg-amber-600 text-white' : 'border-slate-300 bg-slate-50 text-slate-700'
              }`}
            >
              0.1cm
            </button>
            <button
              type="button"
              data-testid="m11-record-strip-btn"
              disabled={!model.isValid}
              onClick={recordCurrentStripMeasurement}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-teal-700 px-2.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              記#{activeMeasureIdx + 1}
            </button>
            <button
              type="button"
              data-testid="m11-auto-measure-btn"
              disabled={!model.isValid}
              onClick={autoMeasureAllStrips}
              className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
            >
              帶入全部
            </button>
            {onRecordDataPoint ? (
              <button
                type="button"
                data-testid="m11-tape-log-data-btn"
                disabled={!model.isValid}
                onClick={handleRecordToDataTable}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-sky-700 bg-sky-50 px-2.5 text-xs font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
              >
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                寫入
              </button>
            ) : null}
          </div>
        </div>

        {/* 主畫布：未剪段顯示紙帶+直尺；剪段顯示直方圖 */}
        {!isHistogramCut ? (
          <div
            ref={tapeStageRef}
            data-testid="m11-tape-stage"
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            style={{ touchAction: 'none' }}
            className="relative flex flex-1 min-h-0 w-full items-center justify-center select-none rounded-xl border border-slate-200 lab-grid-light overflow-hidden"
          >
            <svg
              viewBox={`0 0 ${TAPE_SVG_W} ${TAPE_SVG_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full"
              role="img"
              aria-label="打點計時器紙帶與虛擬直尺量測畫布"
            >
              <rect x={10} y={20} width={TIMER_BOX_W} height={84} rx={8} fill="#334155" stroke="#0f172a" strokeWidth={2} />
              <text x={10 + TIMER_BOX_W / 2} y={42} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#f8fafc">打點計時器</text>
              <text x={10 + TIMER_BOX_W / 2} y={57} textAnchor="middle" fontSize="10.5" fontWeight="700" fontFamily="ui-monospace, monospace" fill="#5eead4">{frequencyHz} Hz</text>
              <circle cx={TAPE_ORIGIN_X - 8} cy={62} r={10} fill="#0f172a" stroke="#94a3b8" strokeWidth={1.5} />
              <circle cx={TAPE_ORIGIN_X - 8} cy={62} r={3} fill={isPlaying ? '#f43f5e' : '#cbd5e1'} />
              <rect data-testid="m11-paper-tape-strip" x={TAPE_ORIGIN_X - 6} y={38} width={Math.max(18, currentTipCm * pxPerCm + 18)} height={48} rx={3} fill="#ffffff" stroke="#475569" strokeWidth={1.6} />
              {model.isValid && model.strips.map((strip, idx) => {
                const x1 = cmToTapeX(strip.startPositionCm);
                const x2 = cmToTapeX(strip.endPositionCm);
                const spanPx = x2 - x1;
                const visible = pullTimeS >= strip.endTimeS - 1e-7;
                if (!visible) return null;
                return (
                  <g key={`seg-lbl-${strip.index}`}>
                    <line x1={x2} y1={36} x2={x2} y2={94} stroke="#0f766e" strokeWidth={1.2} strokeDasharray="3 2" />
                    {spanPx >= 24 ? (
                      <text x={0.5 * (x1 + x2)} y={spanPx >= 76 ? 28 : idx % 2 === 0 ? 22 : 33} textAnchor="middle" fontSize="10" fontWeight="700" fill="#0f766e">
                        {spanPx >= 76 ? `第${strip.index}段 (${strip.lengthCm.toFixed(1)}cm)` : `#${strip.index}`}
                      </text>
                    ) : null}
                  </g>
                );
              })}
              {revealedDots.map((dot) => {
                const cx = cmToTapeX(dot.positionCm);
                return (
                  <g key={`dot-${dot.dotIndex}`}>
                    <circle cx={cx} cy={62} r={dot.isSelectedMark ? 4.2 : 2} fill={dot.isSelectedMark ? '#0f766e' : '#334155'} stroke={dot.isSelectedMark ? '#ffffff' : 'none'} strokeWidth={1} />
                    {dot.isSelectedMark && dot.markIndex !== null ? (
                      <text x={cx} y={dot.markIndex % 2 === 0 ? 102 : 113} textAnchor="middle" fontSize="9.5" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#0f172a">
                        P{dot.markIndex}
                      </text>
                    ) : null}
                  </g>
                );
              })}
              <g data-testid="m11-tape-virtual-ruler" transform={`translate(${cmToTapeX(rulerOffsetCm)}, 122)`} onPointerDown={(e) => handleStagePointerDown('ruler', e)} className="cursor-grab active:cursor-grabbing">
                <rect x={-14} y={0} width={rulerLengthCm * pxPerCm + 28} height={78} rx={7} fill="#fef3c7" stroke="#b45309" strokeWidth={1.8} />
                {rulerTicks.map((tk, idx) => {
                  const tx = tk.cm * pxPerCm;
                  return (
                    <g key={`rt-${idx}`}>
                      <line x1={tx} y1={0} x2={tx} y2={tk.h} stroke="#78350f" strokeWidth={tk.major ? 1.5 : 0.9} />
                      {tk.label !== undefined ? (
                        <text x={tx} y={36} textAnchor="middle" fontSize="11" fontWeight="700" fontFamily="ui-monospace, monospace" fill="#78350f">{tk.label}</text>
                      ) : null}
                    </g>
                  );
                })}
                <text x={rulerLengthCm * pxPerCm + 6} y={66} textAnchor="end" fontSize="10" fontWeight="700" fill="#92400e">cm（拖曳直尺對齊 0 刻度）</text>
                <line x1={0} y1={-78} x2={0} y2={78} stroke="#0369a1" strokeWidth={1.6} strokeDasharray="4 2" />
              </g>
              <g data-testid="m11-tape-caliper" transform={`translate(${cmToTapeX(rulerOffsetCm + caliperOffsetCm)}, 44)`} onPointerDown={(e) => handleStagePointerDown('caliper', e)} className="cursor-ew-resize">
                <rect x={-32} y={0} width={64} height={175} fill="transparent" />
                <line x1={0} y1={0} x2={0} y2={156} stroke="#dc2626" strokeWidth={2} />
                <rect x={-26} y={156} width={52} height={20} rx={5} fill="#dc2626" />
                <text x={0} y={169.5} textAnchor="middle" fontSize="10" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#ffffff">{rulerReading.fullText}</text>
              </g>
            </svg>
          </div>
        ) : (
          <div data-testid="m11-ticker-histogram-panel" className="flex flex-1 min-h-0 flex-col items-center justify-center rounded-xl border border-amber-300 bg-slate-50/70 p-2">
            <svg viewBox={`0 0 ${histW} ${histH}`} preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full" role="img" aria-label="打點紙帶剪段並排直方圖與相鄰段差標示">
              <line x1={histPadL} y1={histPadT} x2={histPadL} y2={histH - histPadB} stroke="#334155" strokeWidth={1.6} />
              <line x1={histPadL} y1={histH - histPadB} x2={histW - histPadR} y2={histH - histPadB} stroke="#334155" strokeWidth={1.6} />
              <text x={histPadL - 8} y={histPadT - 8} textAnchor="end" fontSize="11" fontWeight="700" fill="#334155">Δx (cm)</text>
              {[0.25, 0.5, 0.75, 1].map((frac) => {
                const val = histMaxY * frac;
                const py = histH - histPadB - frac * histPlotH;
                return (
                  <g key={`hg-${frac}`}>
                    <line x1={histPadL} y1={py} x2={histW - histPadR} y2={py} stroke="#cbd5e1" strokeDasharray="3 3" />
                    <text x={histPadL - 6} y={py + 4} textAnchor="end" fontSize="10.5" fontFamily="ui-monospace, monospace" fill="#475569">{val.toFixed(1)}</text>
                  </g>
                );
              })}
              {(() => {
                const n = model.strips.length;
                const slotW = histPlotW / Math.max(1, n);
                const barW = Math.min(72, slotW * 0.62);
                const baselineY = histH - histPadB;
                const topMidpoints: Array<{ x: number; y: number }> = [];
                return (
                  <>
                    {model.strips.map((strip, idx) => {
                      const barH = Math.max(4, (strip.lengthCm / histMaxY) * histPlotH);
                      const bx = histPadL + idx * slotW + (slotW - barW) / 2;
                      const by = baselineY - barH;
                      topMidpoints.push({ x: bx + barW / 2, y: by });
                      const prevStrip = idx > 0 ? model.strips[idx - 1] : null;
                      const prevTopY = prevStrip ? baselineY - Math.max(4, (prevStrip.lengthCm / histMaxY) * histPlotH) : null;
                      return (
                        <g key={`hist-bar-${strip.index}`}>
                          <rect data-testid={`m11-hist-bar-${idx}`} x={bx} y={by} width={barW} height={barH} rx={3} fill="#fefce8" stroke="#0f766e" strokeWidth={1.8} />
                          <circle cx={bx + barW / 2} cy={baselineY - 5} r={2.8} fill="#0f766e" />
                          <circle cx={bx + barW / 2} cy={by + 5} r={2.8} fill="#0f766e" />
                          <text x={bx + barW / 2} y={by - 6} textAnchor="middle" fontSize="11" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#0f172a">{strip.lengthCm.toFixed(2)}</text>
                          <text x={bx + barW / 2} y={baselineY + 16} textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">第 {strip.index} 段</text>
                          {prevTopY !== null && strip.deltaFromPrevCm !== null ? (
                            <g>
                              <line x1={bx - (slotW - barW)} y1={prevTopY} x2={bx + barW} y2={prevTopY} stroke="#d97706" strokeWidth={1.4} strokeDasharray="4 2" />
                              {Math.abs(strip.deltaFromPrevCm) > 0.01 ? (
                                <text x={bx + barW + 4} y={0.5 * (by + prevTopY) + 3.5} textAnchor="start" fontSize="9.5" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#b45309">
                                  {strip.deltaFromPrevCm > 0 ? '+' : ''}{strip.deltaFromPrevCm.toFixed(2)}
                                </text>
                              ) : null}
                            </g>
                          ) : null}
                        </g>
                      );
                    })}
                    {topMidpoints.length >= 2 ? (
                      <polyline fill="none" stroke="#0369a1" strokeWidth={2} strokeDasharray="5 3" points={topMidpoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} />
                    ) : null}
                  </>
                );
              })()}
            </svg>
          </div>
        )}

        {/* 右上可收合各段數據表抽屜 */}
        {showTableDrawer && model.isValid && (
          <div className="absolute right-3 top-14 z-20 max-h-[82%] w-[min(460px,calc(100%-24px))] overflow-y-auto rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur">
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-800">
              <span>實測核對（{completedMeasured.length}/{model.totalIntervals} 段）</span>
              <span className="font-mono text-sky-900">
                {measuredAnalysis.isValid && measuredAnalysis.derivedAccelerationMps2 !== null
                  ? `實測 a = ${measuredAnalysis.derivedAccelerationMps2.toFixed(2)} m/s²`
                  : `Δ(Δx) = ${model.meanDeltaDxCm !== null ? `${model.meanDeltaDxCm.toFixed(2)} cm` : '—'}`}
              </span>
            </div>
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-1 font-sans font-bold">段</th>
                  <th className="py-1 font-sans font-bold">Δx(cm)</th>
                  <th className="py-1 font-sans font-bold">v(m/s)</th>
                  <th className="py-1 font-sans font-bold">Δ(Δx)</th>
                  <th className="py-1 font-sans font-bold">實測</th>
                </tr>
              </thead>
              <tbody>
                {model.strips.map((s, idx) => {
                  const measured = measuredStripsCm[idx];
                  return (
                    <tr key={s.index} className="border-b border-slate-100 last:border-0">
                      <td className="py-1 font-sans font-bold text-slate-800">#{s.index}</td>
                      <td className="py-1 font-bold text-teal-900">{s.lengthCm.toFixed(2)}</td>
                      <td className="py-1 text-sky-900">{s.averageVelocityMps.toFixed(3)}</td>
                      <td className="py-1 font-bold text-amber-800">
                        {s.deltaFromPrevCm !== null ? `${s.deltaFromPrevCm >= 0 ? '+' : ''}${s.deltaFromPrevCm.toFixed(2)}` : '—'}
                      </td>
                      <td className="py-1 font-bold text-slate-900">{measured !== null ? measured.toFixed(2) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 精簡底部操作列：快速區段對齊 + 運動預設 + v₀ / a 滑桿 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          {M11_TICKER_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`m11-ticker-preset-${preset.id}`}
              aria-pressed={selectedPresetId === preset.id}
              onClick={() => applyPreset(preset.id)}
              className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-xs font-bold transition-colors ${
                selectedPresetId === preset.id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {preset.title}
            </button>
          ))}
          <span className="mx-0.5 h-6 w-px bg-slate-200" aria-hidden="true" />
          <MoveHorizontal className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
          {model.strips.map((strip, idx) => (
            <button
              key={`align-${strip.index}`}
              type="button"
              data-testid={`m11-align-strip-${idx}`}
              onClick={() => alignRulerToStrip(idx)}
              className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 text-xs font-bold ${
                activeMeasureIdx === idx ? 'border-amber-700 bg-amber-100 text-amber-950' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              #{strip.index}
            </button>
          ))}
        </div>

        <div className="flex flex-1 min-w-[260px] items-center gap-3 text-xs">
          <label className="flex flex-1 min-w-[120px] items-center gap-1.5 font-bold text-slate-700">
            <span className="shrink-0">v₀</span>
            <input
              type="range"
              data-testid="m11-ticker-v0-slider"
              min={0}
              max={1.2}
              step={0.06}
              value={initialVelocityMps}
              onChange={(e) => {
                onStopLocalPlay();
                setSelectedPresetId('custom');
                setInitialVelocityMps(Number(e.target.value));
              }}
              className="h-11 min-w-0 flex-1 cursor-pointer accent-teal-700"
            />
            <span className="w-10 shrink-0 text-right font-mono text-slate-900">{initialVelocityMps.toFixed(1)}</span>
          </label>
          <label className="flex flex-1 min-w-[120px] items-center gap-1.5 font-bold text-slate-700">
            <span className="shrink-0">a</span>
            <input
              type="range"
              data-testid="m11-ticker-a-slider"
              min={-1.8}
              max={3.6}
              step={0.24}
              value={accelerationMps2}
              onChange={(e) => {
                onStopLocalPlay();
                setSelectedPresetId('custom');
                setAccelerationMps2(Number(e.target.value));
              }}
              className="h-11 min-w-0 flex-1 cursor-pointer accent-teal-700"
            />
            <span className="w-10 shrink-0 text-right font-mono text-slate-900">{accelerationMps2 >= 0 ? '+' : ''}{accelerationMps2.toFixed(1)}</span>
          </label>
        </div>
      </div>
    </div>
  );
}
