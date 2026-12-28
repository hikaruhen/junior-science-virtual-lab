import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPlus,
  Flame,
  GripVertical,
  Thermometer as ThermometerIcon,
} from 'lucide-react';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M05_LIQUID_SUBSTANCES,
  compareDualBeakerHeating,
  computeLiquidThermometerExpansion,
  type M05SubstanceId,
  type TemperatureUnit,
} from './m05Engine';

export interface SubExpSpecificHeatObservation {
  cupASubstanceId: M05SubstanceId;
  cupAMassG: number;
  cupAInitialTempC: number;
  cupATempC: number;
  cupASlopeCPerSec: number;
  cupBSubstanceId: M05SubstanceId;
  cupBMassG: number;
  cupBInitialTempC: number;
  cupBTempC: number;
  cupBSlopeCPerSec: number;
  powerCalPerSec: number;
  elapsedTimeSec: number;
  absorbedHeatCal: number;
  inferredSpecificHeatB: number | null;
  unknownCheckCorrect: boolean;
}

export interface SubExpSpecificHeatProps {
  playIntent?: PlayIntentState;
  onRequestPlay?: () => void;
  onRequestPause?: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpSpecificHeatObservation) => void;
}

interface ChartSamplePoint {
  t: number;
  tempA: number;
  tempB: number;
}

type ThermometerProbeTarget = 'cupA' | 'cupB' | 'room';
type ActiveThermometerId = 'A' | 'B';

const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);
const MAX_HEATING_TIME_SEC = 120;
const POWER_PRESETS_CAL_S: readonly number[] = [10, 25, 50, 80] as const;
const UNKNOWN_GUESS_OPTIONS: readonly number[] = [0.22, 0.47, 0.5, 0.58, 1.0] as const;

const CHART_W = 360;
const CHART_H = 165;
const PAD_L = 40;
const PAD_R = 14;
const PAD_T = 14;
const PAD_B = 24;
const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function nextLiquidSubstance(current: M05SubstanceId): M05SubstanceId {
  const idx = M05_LIQUID_SUBSTANCES.findIndex((s) => s.id === current);
  const next = M05_LIQUID_SUBSTANCES[(idx + 1) % M05_LIQUID_SUBSTANCES.length];
  return next.id;
}

export function SubExpSpecificHeat({
  playIntent = DEFAULT_PLAY_INTENT,
  onRequestPlay,
  onRequestPause,
  onRecordDataPoint,
  onObservationChange,
}: SubExpSpecificHeatProps) {
  // 1. config
  const [cupASubstanceId, setCupASubstanceId] = useState<M05SubstanceId>('water');
  const [cupAMassG, setCupAMassG] = useState<number>(100);
  const [cupAInitialTempC, setCupAInitialTempC] = useState<number>(25);

  const [cupBSubstanceId, setCupBSubstanceId] = useState<M05SubstanceId>('glycerol');
  const [cupBMassG, setCupBMassG] = useState<number>(100);
  const [cupBInitialTempC, setCupBInitialTempC] = useState<number>(25);

  const [powerCalPerSec, setPowerCalPerSec] = useState<number>(25);
  const [thermoATarget, setThermoATarget] = useState<ThermometerProbeTarget>('cupA');
  const [thermoBTarget, setThermoBTarget] = useState<ThermometerProbeTarget>('cupB');
  const [activeThermo, setActiveThermo] = useState<ActiveThermometerId>('B');
  const [tempUnit, setTempUnit] = useState<TemperatureUnit>('C');
  const [unknownGuess, setUnknownGuess] = useState<number | null>(null);

  // 2. progress（原子狀態：分段積分累加熱量 H，換火力只改後續斜率、不倒退歷史熱量與溫度）
  const [heatingProgress, setHeatingProgress] = useState<{
    elapsedTimeSec: number;
    absorbedHeatCal: number;
  }>({ elapsedTimeSec: 0, absorbedHeatCal: 0 });
  const { elapsedTimeSec, absorbedHeatCal } = heatingProgress;
  const [localSamples, setLocalSamples] = useState<ChartSamplePoint[]>(() => [
    { t: 0, tempA: 25, tempB: 25 },
  ]);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);

  // 3. ephemeral direct-manipulation drag state
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragMode, setDragMode] = useState<'none' | 'massA' | 'massB' | 'probeA' | 'probeB'>('none');
  const [probeDragPos, setProbeDragPos] = useState<{ x: number; y: number } | null>(null);
  const [animPhase, setAnimPhase] = useState<number>(0);

  const prevStepCounterRef = useRef<number>(playIntent.stepCounter);
  const prevResetCounterRef = useRef<number>(playIntent.resetCounter);
  const lastLoggedSecondRef = useRef<number>(-1);
  const hasLoggedBaselineRef = useRef<boolean>(false);

  const heatingResult = useMemo(() => {
    // 以累積分段熱量 H 計算精確等效時間（當 power > 0 時 tEff = H / P），
    // 確保切換火力時歷史累積熱量與目前溫度連續不跳變，且當下斜率反映最新火力 P/(m·s)
    const effectiveTimeForHeat =
      powerCalPerSec > 0 ? absorbedHeatCal / powerCalPerSec : 0;
    const base = compareDualBeakerHeating({
      cupA: {
        substanceId: cupASubstanceId,
        massG: cupAMassG,
        initialTempC: cupAInitialTempC,
      },
      cupB: {
        substanceId: cupBSubstanceId,
        massG: cupBMassG,
        initialTempC: cupBInitialTempC,
      },
      powerCalPerSec: powerCalPerSec > 0 ? powerCalPerSec : 1,
      elapsedTimeSec: powerCalPerSec > 0 ? effectiveTimeForHeat : absorbedHeatCal,
    });
    if (powerCalPerSec <= 0) {
      return {
        ...base,
        cupA: {
          ...base.cupA,
          powerCalPerSec: 0,
          elapsedTimeSec,
          heatingSlopeCPerSec: 0,
        },
        cupB: {
          ...base.cupB,
          powerCalPerSec: 0,
          elapsedTimeSec,
          heatingSlopeCPerSec: 0,
        },
      };
    }
    return {
      ...base,
      cupA: { ...base.cupA, elapsedTimeSec },
      cupB: { ...base.cupB, elapsedTimeSec },
    };
  }, [
    cupASubstanceId,
    cupAMassG,
    cupAInitialTempC,
    cupBSubstanceId,
    cupBMassG,
    cupBInitialTempC,
    powerCalPerSec,
    absorbedHeatCal,
    elapsedTimeSec,
  ]);

  const tempForTarget = (target: ThermometerProbeTarget) =>
    target === 'cupA'
      ? heatingResult.cupA.finalTempC
      : target === 'cupB'
        ? heatingResult.cupB.finalTempC
        : 25;

  const thermoAState = useMemo(
    () =>
      computeLiquidThermometerExpansion({
        tempC: tempForTarget(thermoATarget),
        minC: -20,
        maxC: 120,
        unit: tempUnit,
      }),
    [thermoATarget, heatingResult.cupA.finalTempC, heatingResult.cupB.finalTempC, tempUnit],
  );

  const thermoBState = useMemo(
    () =>
      computeLiquidThermometerExpansion({
        tempC: tempForTarget(thermoBTarget),
        minC: -20,
        maxC: 120,
        unit: tempUnit,
      }),
    [thermoBTarget, heatingResult.cupA.finalTempC, heatingResult.cupB.finalTempC, tempUnit],
  );

  const thermometerState = activeThermo === 'A' ? thermoAState : thermoBState;
  const activeProbeTarget = activeThermo === 'A' ? thermoATarget : thermoBTarget;

  const resetTimeline = useCallback((nextInitA: number, nextInitB: number) => {
    setHeatingProgress({ elapsedTimeSec: 0, absorbedHeatCal: 0 });
    setLocalSamples([{ t: 0, tempA: nextInitA, tempB: nextInitB }]);
    setRecordedNotice(null);
    lastLoggedSecondRef.current = -1;
    hasLoggedBaselineRef.current = false;
  }, []);

  useEffect(() => {
    if (playIntent.resetCounter > prevResetCounterRef.current) {
      prevResetCounterRef.current = playIntent.resetCounter;
      setCupASubstanceId('water');
      setCupAMassG(100);
      setCupAInitialTempC(25);
      setCupBSubstanceId('glycerol');
      setCupBMassG(100);
      setCupBInitialTempC(25);
      setPowerCalPerSec(25);
      setThermoATarget('cupA');
      setThermoBTarget('cupB');
      setActiveThermo('B');
      setUnknownGuess(null);
      resetTimeline(25, 25);
    } else {
      prevResetCounterRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter, resetTimeline]);

  useEffect(() => {
    if (playIntent.stepCounter > prevStepCounterRef.current) {
      const stepsDelta = playIntent.stepCounter - prevStepCounterRef.current;
      prevStepCounterRef.current = playIntent.stepCounter;
      const stepDt = 1.0 * playIntent.speed * stepsDelta;
      setHeatingProgress((prev) => {
        const nextTime = Math.min(MAX_HEATING_TIME_SEC, Number((prev.elapsedTimeSec + stepDt).toFixed(3)));
        const appliedDt = Math.max(0, nextTime - prev.elapsedTimeSec);
        return {
          elapsedTimeSec: nextTime,
          absorbedHeatCal: Number((prev.absorbedHeatCal + Math.max(0, powerCalPerSec) * appliedDt).toFixed(3)),
        };
      });
      setAnimPhase((p) => p + 1);
    } else {
      prevStepCounterRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed, powerCalPerSec]);

  useEffect(() => {
    if (!playIntent.isPlaying) {
      return;
    }
    let rafId = 0;
    let lastTimestamp: number | null = null;

    const tick = (timestamp: number) => {
      if (lastTimestamp !== null) {
        const dtSec = Math.min(0.08, Math.max(0, (timestamp - lastTimestamp) / 1000));
        const simDt = dtSec * playIntent.speed;
        setHeatingProgress((prev) => {
          if (prev.elapsedTimeSec >= MAX_HEATING_TIME_SEC) return prev;
          const nextTime = Math.min(MAX_HEATING_TIME_SEC, prev.elapsedTimeSec + simDt);
          const appliedDt = Math.max(0, nextTime - prev.elapsedTimeSec);
          return {
            elapsedTimeSec: nextTime,
            absorbedHeatCal: prev.absorbedHeatCal + Math.max(0, powerCalPerSec) * appliedDt,
          };
        });
        setAnimPhase((p) => p + dtSec * 6);
      }
      lastTimestamp = timestamp;
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playIntent.isPlaying, playIntent.speed, powerCalPerSec]);

  const emitDataPoint = useCallback(
    (tSec: number, tempA: number, tempB: number, tag: string) => {
      if (!onRecordDataPoint) return;
      onRecordDataPoint({
        id: `m05-heat-${tag}-${Math.round(tSec * 1000)}-${Date.now().toString(36)}`,
        t: Number(tSec.toFixed(2)),
        series: {
          甲杯溫度: physicalValue(Number(tempA.toFixed(2)), { unit: '°C', precision: 2 }),
          乙杯溫度: physicalValue(Number(tempB.toFixed(2)), { unit: '°C', precision: 2 }),
        },
        note: `甲:${heatingResult.cupA.preset.name}(${cupAMassG}g) vs 乙:${heatingResult.cupB.preset.name}(${cupBMassG}g) @ P=${powerCalPerSec} cal/s`,
      });
    },
    [
      onRecordDataPoint,
      heatingResult.cupA.preset.name,
      heatingResult.cupB.preset.name,
      cupAMassG,
      cupBMassG,
      powerCalPerSec,
    ],
  );

  useEffect(() => {
    if (elapsedTimeSec <= 0) return;
    const tempA = heatingResult.cupA.finalTempC;
    const tempB = heatingResult.cupB.finalTempC;

    setLocalSamples((prev) => {
      const last = prev[prev.length - 1];
      if (last && Math.abs(elapsedTimeSec - last.t) < 0.25 && elapsedTimeSec < MAX_HEATING_TIME_SEC) {
        return prev;
      }
      return [...prev.slice(-119), { t: elapsedTimeSec, tempA, tempB }];
    });

    if (onRecordDataPoint) {
      if (!hasLoggedBaselineRef.current) {
        hasLoggedBaselineRef.current = true;
        emitDataPoint(0, cupAInitialTempC, cupBInitialTempC, 'base');
        lastLoggedSecondRef.current = 0;
      }
      const wholeSec = Math.floor(elapsedTimeSec);
      if (
        wholeSec > lastLoggedSecondRef.current ||
        (!playIntent.isPlaying && elapsedTimeSec > lastLoggedSecondRef.current)
      ) {
        lastLoggedSecondRef.current = elapsedTimeSec;
        emitDataPoint(elapsedTimeSec, tempA, tempB, 'step');
      }
    }
  }, [
    elapsedTimeSec,
    heatingResult.cupA.finalTempC,
    heatingResult.cupB.finalTempC,
    cupAInitialTempC,
    cupBInitialTempC,
    playIntent.isPlaying,
    onRecordDataPoint,
    emitDataPoint,
  ]);

  const unknownCheckCorrect = useMemo(() => {
    if (unknownGuess === null) return false;
    const unknownTarget =
      cupBSubstanceId === 'unknown_x'
        ? heatingResult.cupB.specificHeatCalPerGC
        : cupASubstanceId === 'unknown_x'
          ? heatingResult.cupA.specificHeatCalPerGC
          : null;
    if (unknownTarget === null) return false;
    return Math.abs(unknownGuess - unknownTarget) <= 0.03;
  }, [
    unknownGuess,
    cupASubstanceId,
    cupBSubstanceId,
    heatingResult.cupA.specificHeatCalPerGC,
    heatingResult.cupB.specificHeatCalPerGC,
  ]);

  useEffect(() => {
    onObservationChange?.({
      cupASubstanceId,
      cupAMassG,
      cupAInitialTempC,
      cupATempC: heatingResult.cupA.finalTempC,
      cupASlopeCPerSec: heatingResult.cupA.heatingSlopeCPerSec,
      cupBSubstanceId,
      cupBMassG,
      cupBInitialTempC,
      cupBTempC: heatingResult.cupB.finalTempC,
      cupBSlopeCPerSec: heatingResult.cupB.heatingSlopeCPerSec,
      powerCalPerSec,
      elapsedTimeSec,
      absorbedHeatCal: heatingResult.cupA.absorbedHeatCal,
      inferredSpecificHeatB:
        heatingResult.inferredSpecificHeatB.kind === 'value'
          ? heatingResult.inferredSpecificHeatB.value
          : null,
      unknownCheckCorrect,
    });
  }, [
    cupASubstanceId,
    cupAMassG,
    cupAInitialTempC,
    cupBSubstanceId,
    cupBMassG,
    cupBInitialTempC,
    powerCalPerSec,
    elapsedTimeSec,
    heatingResult,
    unknownCheckCorrect,
    onObservationChange,
  ]);

  const handleApplyPreset = (preset: 'water_vs_glycerol' | 'water_mass_compare' | 'unknown_x') => {
    setUnknownGuess(null);
    if (preset === 'water_vs_glycerol') {
      setCupASubstanceId('water');
      setCupAMassG(100);
      setCupAInitialTempC(25);
      setCupBSubstanceId('glycerol');
      setCupBMassG(100);
      setCupBInitialTempC(25);
      setPowerCalPerSec(25);
      setThermoATarget('cupA');
      setThermoBTarget('cupB');
      setActiveThermo('B');
      resetTimeline(25, 25);
      return;
    }
    if (preset === 'water_mass_compare') {
      setCupASubstanceId('water');
      setCupAMassG(200);
      setCupAInitialTempC(25);
      setCupBSubstanceId('water');
      setCupBMassG(100);
      setCupBInitialTempC(25);
      setPowerCalPerSec(40);
      setThermoATarget('cupA');
      setThermoBTarget('cupB');
      setActiveThermo('B');
      resetTimeline(25, 25);
      return;
    }
    setCupASubstanceId('water');
    setCupAMassG(100);
    setCupAInitialTempC(25);
    setCupBSubstanceId('unknown_x');
    setCupBMassG(100);
    setCupBInitialTempC(25);
    setPowerCalPerSec(25);
    setThermoATarget('cupA');
    setThermoBTarget('cupB');
    setActiveThermo('B');
    resetTimeline(25, 25);
  };

  // SVG 座標換算（viewBox: 0 0 560 320）
  const clientToSvgPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 280, y: 160 };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * 560,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * 320,
    };
  };

  // 液面高度對應質量 50–250g（燒杯底部 y=198，液面高度 28–100px）
  const massToLiquidTopY = (massG: number) => {
    const h = 28 + ((massG - 50) / 200) * 72;
    return 198 - h;
  };
  const liquidTopYToMass = (y: number) => {
    const h = clamp(198 - y, 28, 100);
    const raw = 50 + ((h - 28) / 72) * 200;
    return Math.round(raw / 10) * 10;
  };

  const handleStagePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (dragMode === 'none') return;
    const pt = clientToSvgPoint(e.clientX, e.clientY);
    if (dragMode === 'massA') {
      const nextMass = liquidTopYToMass(pt.y);
      if (nextMass !== cupAMassG) {
        setCupAMassG(nextMass);
        resetTimeline(cupAInitialTempC, cupBInitialTempC);
      }
      return;
    }
    if (dragMode === 'massB') {
      const nextMass = liquidTopYToMass(pt.y);
      if (nextMass !== cupBMassG) {
        setCupBMassG(nextMass);
        resetTimeline(cupAInitialTempC, cupBInitialTempC);
      }
      return;
    }
    if (dragMode === 'probeA' || dragMode === 'probeB') {
      const clamped = { x: clamp(pt.x, 40, 520), y: clamp(pt.y, 40, 250) };
      setProbeDragPos(clamped);
      const nextTarget: ThermometerProbeTarget =
        clamped.y < 86
          ? 'room'
          : clamped.x < 225
            ? 'cupA'
            : clamped.x > 335
              ? 'cupB'
              : 'room';
      if (dragMode === 'probeA') setThermoATarget(nextTarget);
      else setThermoBTarget(nextTarget);
    }
  };

  const handleStagePointerUp = () => {
    setDragMode('none');
    setProbeDragPos(null);
  };

  const handleToggleIgnite = () => {
    if (playIntent.isPlaying) {
      onRequestPause?.();
    } else {
      if (powerCalPerSec <= 0) setPowerCalPerSec(25);
      onRequestPlay?.();
    }
  };

  // 圖表座標換算
  const chartScale = useMemo(() => {
    const maxT = Math.max(15, ...localSamples.map((p) => p.t));
    const allTemps = localSamples.flatMap((p) => [p.tempA, p.tempB]);
    const minTempRaw = Math.min(cupAInitialTempC, cupBInitialTempC, ...allTemps);
    const maxTempRaw = Math.max(minTempRaw + 15, ...allTemps);
    const yMin = Math.floor(minTempRaw / 5) * 5;
    const yMax = Math.ceil(maxTempRaw / 10) * 10;
    const xMax = Math.ceil(maxT / 10) * 10;
    return { xMin: 0, xMax: Math.max(15, xMax), yMin, yMax: Math.max(yMin + 15, yMax) };
  }, [localSamples, cupAInitialTempC, cupBInitialTempC]);

  const xToPx = (t: number) =>
    PAD_L + ((t - chartScale.xMin) / (chartScale.xMax - chartScale.xMin)) * PLOT_W;
  const yToPx = (temp: number) =>
    PAD_T + PLOT_H - ((temp - chartScale.yMin) / (chartScale.yMax - chartScale.yMin)) * PLOT_H;

  const cupAPath = localSamples
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xToPx(pt.t).toFixed(1)} ${yToPx(pt.tempA).toFixed(1)}`)
    .join(' ');
  const cupBPath = localSamples
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xToPx(pt.t).toFixed(1)} ${yToPx(pt.tempB).toFixed(1)}`)
    .join(' ');

  const cupAFormattedTemp = formatPhysicalState(heatingResult.cupA.tempState);
  const cupBFormattedTemp = formatPhysicalState(heatingResult.cupB.tempState);
  const thermometerFormatted = formatPhysicalState(thermometerState.displayState);
  const unmodeledLossFormatted = formatPhysicalState(
    physicalUnmodeled('理想等熱源，暫不計入容器散熱'),
  );
  const isActivelyHeating =
    playIntent.isPlaying && powerCalPerSec > 0 && elapsedTimeSec < MAX_HEATING_TIME_SEC;
  const hasUnknownCup = cupASubstanceId === 'unknown_x' || cupBSubstanceId === 'unknown_x';
  const cupABoilingWarning =
    heatingResult.cupA.finalTempC >= heatingResult.cupA.preset.boilingPointC;
  const cupBBoilingWarning =
    heatingResult.cupB.finalTempC >= heatingResult.cupB.preset.boilingPointC;

  // 雙獨立玻璃溫度計停靠位置（甲、乙兩杯各插一支，可各自拖出測室溫或點選放大檢視）
  const resolveRestPos = (id: ActiveThermometerId, target: ThermometerProbeTarget) => {
    if (target === 'cupA') return id === 'A' ? { x: 184, y: 142 } : { x: 170, y: 142 };
    if (target === 'cupB') return id === 'B' ? { x: 454, y: 142 } : { x: 440, y: 142 };
    return id === 'A' ? { x: 256, y: 128 } : { x: 304, y: 128 };
  };
  const probeAPos = dragMode === 'probeA' && probeDragPos ? probeDragPos : resolveRestPos('A', thermoATarget);
  const probeBPos = dragMode === 'probeB' && probeDragPos ? probeDragPos : resolveRestPos('B', thermoBTarget);

  return (
    <div
      data-testid="m05-sub1-specific-heat"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-y-auto lg:overflow-hidden"
    >
      {/* 頂部精簡預設列 + 直接點火與火力控制 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="m05-preset-water-glycerol"
            onClick={() => handleApplyPreset('water_vs_glycerol')}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-900 hover:border-teal-600 hover:bg-teal-50"
          >
            水 vs 甘油
          </button>
          <button
            type="button"
            data-testid="m05-preset-water-mass"
            onClick={() => handleApplyPreset('water_mass_compare')}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-900 hover:border-teal-600 hover:bg-teal-50"
          >
            200g vs 100g 水
          </button>
          <button
            type="button"
            data-testid="m05-preset-unknown-x"
            onClick={() => handleApplyPreset('unknown_x')}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-violet-300 bg-violet-50 px-2.5 text-xs font-bold text-violet-950 hover:border-violet-600 hover:bg-violet-100"
          >
            水 vs 未知 X
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m05-sub1-ignite-btn"
            aria-pressed={isActivelyHeating}
            onClick={handleToggleIgnite}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-white shadow-sm transition-colors ${
              isActivelyHeating
                ? 'bg-orange-600 hover:bg-orange-700'
                : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            <Flame className="h-4 w-4" aria-hidden="true" />
            <span>{isActivelyHeating ? '熄火暫停' : '點火加熱'}</span>
          </button>

          <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-0.5">
            <span className="px-1 text-[11px] font-bold text-slate-600">火力</span>
            {POWER_PRESETS_CAL_S.map((p) => (
              <button
                key={p}
                type="button"
                data-testid={`m05-power-${p}`}
                aria-pressed={powerCalPerSec === p}
                onClick={() => setPowerCalPerSec(p)}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                  powerCalPerSec === p
                    ? 'border-amber-700 bg-amber-600 text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-amber-50'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="m05-sub1-record-btn"
              onClick={() => {
                emitDataPoint(
                  elapsedTimeSec,
                  heatingResult.cupA.finalTempC,
                  heatingResult.cupB.finalTempC,
                  'manual',
                );
                setRecordedNotice(`已記錄 t=${elapsedTimeSec.toFixed(1)}s`);
              }}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-700 px-2.5 text-xs font-bold text-white hover:bg-emerald-800"
            >
              <ClipboardPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>記錄</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 主工作區：左側直接操作雙杯加熱台（7欄）＋ 右側常駐即時 T-t 曲線與毛細管溫度計（5欄） */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-visible lg:grid-cols-12 lg:overflow-hidden">
        {/* 左側：互動雙杯加熱台 */}
        <div className="flex min-h-[340px] flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm lg:col-span-7 lg:min-h-0">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold text-slate-800">
              <Flame className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              P = {powerCalPerSec} cal/s
            </span>
            <div className="flex items-center gap-2">
              <span
                data-testid="m05-sub1-heat-badge"
                className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-mono text-xs font-extrabold text-amber-950 tabular-nums"
              >
                H = {heatingResult.cupA.absorbedHeatCal.toFixed(0)} cal
              </span>
              <span
                data-testid="m05-sub1-time-badge"
                className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-extrabold text-slate-800 tabular-nums"
              >
                t = {elapsedTimeSec.toFixed(1)} s
              </span>
              {cupABoilingWarning || cupBBoilingWarning ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-950">
                  <AlertCircle className="h-3 w-3 text-amber-700" aria-hidden="true" />
                  100°C+
                </span>
              ) : null}
            </div>
          </div>

          <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden bg-gradient-to-b from-slate-50/80 to-slate-100/70 p-1.5">
            <svg
              ref={svgRef}
              viewBox="0 0 560 320"
              preserveAspectRatio="xMidYMid meet"
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerLeave={handleStagePointerUp}
              className="h-full w-full max-h-full select-none touch-none"
              role="img"
              aria-label="等熱源雙杯互動加熱實驗台"
            >
              <defs>
                {/* 實驗桌漸層 */}
                <linearGradient id="m05-bench-top" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#e2e8f0" />
                  <stop offset="25%" stopColor="#cbd5e1" />
                  <stop offset="100%" stopColor="#94a3b8" />
                </linearGradient>
                {/* 玻璃燒杯高光 */}
                <linearGradient id="m05-glass-sheen" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.65" />
                  <stop offset="14%" stopColor="#ffffff" stopOpacity="0.18" />
                  <stop offset="50%" stopColor="#e0f2fe" stopOpacity="0.04" />
                  <stop offset="88%" stopColor="#ffffff" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.55" />
                </linearGradient>
                {/* 酒精燈玻璃瓶漸層 */}
                <linearGradient id="m05-lamp-glass" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#f8fafc" stopOpacity="0.95" />
                  <stop offset="35%" stopColor="#e2e8f0" stopOpacity="0.7" />
                  <stop offset="75%" stopColor="#cbd5e1" stopOpacity="0.65" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.9" />
                </linearGradient>
                {/* 黃銅燈芯座 */}
                <linearGradient id="m05-brass" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#b45309" />
                  <stop offset="40%" stopColor="#fbbf24" />
                  <stop offset="100%" stopColor="#92400e" />
                </linearGradient>
                {/* 火焰光暈 */}
                <radialGradient id="m05-flame-glow" cx="50%" cy="60%" r="55%">
                  <stop offset="0%" stopColor="#fb923c" stopOpacity="0.55" />
                  <stop offset="60%" stopColor="#f97316" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#f97316" stopOpacity="0" />
                </radialGradient>
                {/* 金屬三腳架 */}
                <linearGradient id="m05-iron-rod" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#334155" />
                  <stop offset="45%" stopColor="#64748b" />
                  <stop offset="100%" stopColor="#1e293b" />
                </linearGradient>
                {/* 溫度計玻璃管 */}
                <linearGradient id="m05-thermo-tube" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#f1f5f9" />
                  <stop offset="35%" stopColor="#ffffff" />
                  <stop offset="100%" stopColor="#cbd5e1" />
                </linearGradient>
              </defs>

              {/* 實驗桌面與立體陰影 */}
              <rect x="0" y="278" width="560" height="42" fill="url(#m05-bench-top)" />
              <line x1="0" y1="278" x2="560" y2="278" stroke="#64748b" strokeWidth="1.8" />

              {/* 等熱源同步燃氣管線（視覺表達等功率，不塞文字） */}
              <path d="M 145 288 L 415 288" stroke="#d97706" strokeWidth="3.5" strokeLinecap="round" opacity="0.7" />
              <circle cx="280" cy="288" r="10" fill="#fffbeb" stroke="#d97706" strokeWidth="2" />
              <text x="280" y="292" textAnchor="middle" className="fill-amber-900 font-mono text-[10px] font-extrabold">=</text>

              {[
                {
                  key: 'A' as const,
                  cx: 145,
                  res: heatingResult.cupA,
                  massG: cupAMassG,
                  subId: cupASubstanceId,
                  tempText: cupAFormattedTemp.text,
                  boiling: cupABoilingWarning,
                  label: '甲',
                },
                {
                  key: 'B' as const,
                  cx: 415,
                  res: heatingResult.cupB,
                  massG: cupBMassG,
                  subId: cupBSubstanceId,
                  tempText: cupBFormattedTemp.text,
                  boiling: cupBBoilingWarning,
                  label: '乙',
                },
              ].map((cup) => {
                const liquidTopY = massToLiquidTopY(cup.massG);
                const liquidHeight = 198 - liquidTopY;
                const flameFlicker = isActivelyHeating ? 1 + Math.sin(animPhase * 2.2 + cup.cx) * 0.1 : 0.7;
                const flameScale = powerCalPerSec > 0 ? (0.58 + (powerCalPerSec / 100) * 0.62) * flameFlicker : 0;
                const heatIntensity = clamp((cup.res.finalTempC - 25) / 75, 0, 1);

                return (
                  <g key={cup.key} data-testid={`m05-beaker-${cup.key.toLowerCase()}`}>
                    {/* 桌面投射陰影 */}
                    <ellipse cx={cup.cx} cy="282" rx="68" ry="6" fill="#0f172a" fillOpacity="0.14" />

                    {/* 三腳架金屬腳（含後腳透視感） */}
                    <line x1={cup.cx} y1="204" x2={cup.cx} y2="274" stroke="#64748b" strokeWidth="3.5" opacity="0.55" />
                    <line x1={cup.cx - 50} y1="204" x2={cup.cx - 64} y2="280" stroke="url(#m05-iron-rod)" strokeWidth="5.5" strokeLinecap="round" />
                    <line x1={cup.cx + 50} y1="204" x2={cup.cx + 64} y2="280" stroke="url(#m05-iron-rod)" strokeWidth="5.5" strokeLinecap="round" />
                    {/* 陶瓷纖維網＋金屬網框 */}
                    <rect x={cup.cx - 64} y="198" width="128" height="7" rx="3" fill="#475569" stroke="#1e293b" strokeWidth="1" />
                    <ellipse cx={cup.cx} cy="201.5" rx="36" ry="2.5" fill="#e2e8f0" opacity="0.85" />
                    {isActivelyHeating ? (
                      <ellipse cx={cup.cx} cy="202" rx="28" ry="3" fill="#f97316" opacity="0.55" />
                    ) : null}

                    {/* 精細透明玻璃酒精燈（可點擊直接點火／熄火） */}
                    <g onClick={handleToggleIgnite} className="cursor-pointer">
                      {/* 火焰光暈 */}
                      {powerCalPerSec > 0 && isActivelyHeating ? (
                        <circle cx={cup.cx} cy="222" r={26 * flameScale} fill="url(#m05-flame-glow)" />
                      ) : null}
                      {/* 玻璃燈壺 */}
                      <path
                        d={`M ${cup.cx - 26} 278 L ${cup.cx - 32} 254 Q ${cup.cx - 32} 244 ${cup.cx - 14} 242 L ${cup.cx + 14} 242 Q ${cup.cx + 32} 244 ${cup.cx + 32} 254 L ${cup.cx + 26} 278 Z`}
                        fill="url(#m05-lamp-glass)"
                        stroke="#475569"
                        strokeWidth="1.6"
                      />
                      {/* 壺內淡藍酒精液位 */}
                      <path
                        d={`M ${cup.cx - 24} 276 L ${cup.cx - 28} 259 L ${cup.cx + 28} 259 L ${cup.cx + 24} 276 Z`}
                        fill="#7dd3fc"
                        fillOpacity="0.45"
                      />
                      {/* 壺內棉線 */}
                      <path d={`M ${cup.cx} 242 Q ${cup.cx - 3} 258 ${cup.cx + 4} 274`} fill="none" stroke="#f8fafc" strokeWidth="3" strokeLinecap="round" />
                      {/* 黃銅燈頸與外露棉芯 */}
                      <rect x={cup.cx - 10} y="236" width="20" height="7" rx="2" fill="url(#m05-brass)" stroke="#78350f" strokeWidth="1" />
                      <rect x={cup.cx - 3} y="231" width="6" height="6" rx="1.5" fill="#e2e8f0" stroke="#64748b" strokeWidth="0.8" />
                      {/* 三層真實火焰（外焰橘＋內焰黃＋焰心藍） */}
                      {powerCalPerSec > 0 && isActivelyHeating ? (
                        <g transform={`translate(${cup.cx}, 233) scale(${flameScale})`}>
                          <path d="M 0 0 C -13 -9 -11 -26 0 -37 C 11 -26 13 -9 0 0 Z" fill="#f97316" opacity="0.92" />
                          <path d="M 0 -2 C -8 -8 -7 -20 0 -28 C 7 -20 8 -8 0 -2 Z" fill="#fde047" />
                          <path d="M 0 -1 C -4 -4 -4 -10 0 -14 C 4 -10 4 -4 0 -1 Z" fill="#38bdf8" opacity="0.85" />
                        </g>
                      ) : (
                        <circle cx={cup.cx} cy="229" r="3" fill="#64748b" opacity="0.5" />
                      )}
                    </g>

                    {/* 柔霧熱氣（高溫浮現） */}
                    {heatIntensity > 0.35 ? (
                      <g opacity={Math.min(0.85, (heatIntensity - 0.3) * 1.15)}>
                        {[-24, 0, 24].map((dx, i) => {
                          const lift = (animPhase * 8 + i * 11) % 26;
                          return (
                            <path
                              key={dx}
                              d={`M ${cup.cx + dx} ${78 - lift} Q ${cup.cx + dx - 6} ${68 - lift} ${cup.cx + dx} ${58 - lift}`}
                              fill="none"
                              stroke="#94a3b8"
                              strokeWidth="2.4"
                              strokeLinecap="round"
                            />
                          );
                        })}
                      </g>
                    ) : null}

                    {/* 燒杯內液體本體（含 3D 橢圓彎液面，點擊可換液體） */}
                    <g
                      onClick={() => {
                        const nextId = nextLiquidSubstance(cup.subId);
                        if (cup.key === 'A') setCupASubstanceId(nextId);
                        else setCupBSubstanceId(nextId);
                        setUnknownGuess(null);
                        resetTimeline(cupAInitialTempC, cupBInitialTempC);
                      }}
                      className="cursor-pointer"
                    >
                      <rect
                        x={cup.cx - 52}
                        y={liquidTopY}
                        width="104"
                        height={Math.max(8, liquidHeight - 2)}
                        rx="4"
                        fill={cup.res.preset.liquidFillHex}
                        fillOpacity="0.88"
                      />
                      {/* 3D 液體彎液面 */}
                      <ellipse
                        cx={cup.cx}
                        cy={liquidTopY}
                        rx="52"
                        ry="4.5"
                        fill="#ffffff"
                        fillOpacity="0.45"
                        stroke={cup.res.preset.accentHex}
                        strokeWidth="1.6"
                      />
                    </g>

                    {/* 沸騰／對流微氣泡 */}
                    {isActivelyHeating ? (
                      <g opacity={cup.boiling ? 0.95 : 0.7}>
                        {[0, 1, 2, 3, 4].map((idx) => {
                          const speed = cup.boiling ? 26 : 11 + heatIntensity * 12;
                          const offset = (animPhase * speed + idx * 17) % Math.max(12, liquidHeight - 10);
                          return (
                            <circle
                              key={idx}
                              cx={cup.cx - 32 + idx * 16}
                              cy={193 - offset}
                              r={cup.boiling ? 3.6 : 2.3}
                              fill="#ffffff"
                              fillOpacity="0.8"
                              stroke={cup.res.preset.accentHex}
                              strokeWidth="1"
                            />
                          );
                        })}
                      </g>
                    ) : null}

                    {/* 精細玻璃燒杯外框（帶傾倒嘴、雙層高光、50-250 mL 精密刻度線） */}
                    <path
                      d={`M ${cup.cx - 60} 82 L ${cup.cx - 54} 88 L ${cup.cx - 54} 192 Q ${cup.cx - 54} 198 ${cup.cx - 46} 198 L ${cup.cx + 46} 198 Q ${cup.cx + 54} 198 ${cup.cx + 54} 192 L ${cup.cx + 54} 84 L ${cup.cx + 57} 82`}
                      fill="url(#m05-glass-sheen)"
                      stroke={activeProbeTarget === (cup.key === 'A' ? 'cupA' : 'cupB') ? '#0f766e' : '#334155'}
                      strokeWidth={activeProbeTarget === (cup.key === 'A' ? 'cupA' : 'cupB') ? '2.8' : '2.2'}
                      strokeLinejoin="round"
                    />
                    {/* 燒杯精密刻度線（50 / 100 / 150 / 200 / 250） */}
                    {[50, 100, 150, 200, 250].map((mMark) => {
                      const my = massToLiquidTopY(mMark);
                      const isMajor = mMark % 100 === 0;
                      return (
                        <g key={mMark} opacity="0.6">
                          <line
                            x1={cup.cx - 53}
                            y1={my}
                            x2={cup.cx - (isMajor ? 41 : 46)}
                            y2={my}
                            stroke="#334155"
                            strokeWidth={isMajor ? '1.3' : '0.9'}
                          />
                          {isMajor ? (
                            <text x={cup.cx - 38} y={my + 3} className="fill-slate-600 font-mono text-[7.5px] font-bold">
                              {mMark}
                            </text>
                          ) : null}
                        </g>
                      );
                    })}
                    {/* 玻璃垂直反光亮帶 */}
                    <rect x={cup.cx - 46} y="90" width="6" height="100" rx="3" fill="#ffffff" fillOpacity="0.48" pointerEvents="none" />

                    {/* 可上下拖曳的液面質量拉桿（精巧圓膠囊） */}
                    <g
                      data-testid={`m05-cup${cup.key}-mass-handle`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.currentTarget.setPointerCapture?.(e.pointerId);
                        setDragMode(cup.key === 'A' ? 'massA' : 'massB');
                      }}
                      className="cursor-ns-resize"
                    >
                      <rect x={cup.cx - 56} y={liquidTopY - 12} width="112" height="24" fill="transparent" />
                      <rect
                        x={cup.cx - 24}
                        y={liquidTopY - 9}
                        width="48"
                        height="18"
                        rx="9"
                        fill="#ffffff"
                        fillOpacity="0.95"
                        stroke={cup.res.preset.accentHex}
                        strokeWidth="1.6"
                      />
                      <text
                        x={cup.cx}
                        y={liquidTopY + 3.5}
                        textAnchor="middle"
                        className="fill-slate-900 font-mono text-[10px] font-extrabold"
                      >
                        ↕ {cup.massG}g
                      </text>
                    </g>

                    {/* 頂部精簡儀器讀數卡（純名詞＋數字，無多餘說明文字） */}
                    <rect
                      x={cup.cx - 60}
                      y="10"
                      width="120"
                      height="54"
                      rx="10"
                      fill="#ffffff"
                      stroke={cup.res.preset.accentHex}
                      strokeWidth="1.8"
                    />
                    <text x={cup.cx} y="25" textAnchor="middle" className="fill-slate-700 text-[11px] font-extrabold">
                      {cup.label} · {cup.res.preset.name}
                    </text>
                    <text x={cup.cx} y="44" textAnchor="middle" className="fill-slate-900 font-mono text-[16px] font-extrabold">
                      {cup.tempText}
                    </text>
                    <text x={cup.cx} y="58" textAnchor="middle" className="fill-teal-800 font-mono text-[10px] font-bold">
                      {elapsedTimeSec > 0
                        ? `ΔT +${cup.res.deltaTC.toFixed(1)}° · ${cup.res.heatingSlopeCPerSec.toFixed(2)}°/s`
                        : `T₀ = ${cup.res.initialTempC}°C`}
                    </text>
                  </g>
                );
              })}

              {/* 雙獨立可拖曳玻璃溫度計（甲杯與乙杯各插一支，同步上升對照） */}
              {([
                { id: 'A' as const, pos: probeAPos, state: thermoAState, target: thermoATarget, testId: 'm05-draggable-thermometer-a' },
                { id: 'B' as const, pos: probeBPos, state: thermoBState, target: thermoBTarget, testId: 'm05-draggable-thermometer-b' },
              ] as const).map((th) => {
                const isSelected = activeThermo === th.id;
                const colH = clamp(th.state.columnRatio * 62, 8, 62);
                const badgeText =
                  th.target === 'cupA' ? '甲' : th.target === 'cupB' ? '乙' : '室溫';
                return (
                  <g
                    key={th.id}
                    data-testid={th.testId}
                    transform={`translate(${th.pos.x}, ${th.pos.y})`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      setActiveThermo(th.id);
                      setDragMode(th.id === 'A' ? 'probeA' : 'probeB');
                    }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <rect x="-18" y="-42" width="36" height="106" fill="transparent" />
                    <rect
                      x="-6.5"
                      y="-28"
                      width="13"
                      height="76"
                      rx="6.5"
                      fill="url(#m05-thermo-tube)"
                      stroke={isSelected ? '#0f766e' : '#334155'}
                      strokeWidth={isSelected ? '2.2' : '1.5'}
                    />
                    {[-18, -6, 6, 18, 30].map((ty) => (
                      <line key={ty} x1="-6" y1={ty} x2="-2" y2={ty} stroke="#64748b" strokeWidth="0.9" />
                    ))}
                    <rect x="-2.5" y={42 - colH} width="5" height={colH} rx="2.5" fill="#e11d48" />
                    <circle cx="0" cy="48" r="8.5" fill="#e11d48" stroke={isSelected ? '#0f766e' : '#334155'} strokeWidth="1.5" />
                    <circle cx="-2.5" cy="45.5" r="2.2" fill="#fda4af" opacity="0.85" />
                    <rect
                      x="-16"
                      y="-47"
                      width="32"
                      height="16"
                      rx="8"
                      fill={isSelected ? '#0f766e' : '#475569'}
                    />
                    <text x="0" y="-36" textAnchor="middle" className="fill-white font-mono text-[9px] font-bold">
                      {badgeText}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* 底部快速換液體與質量微調條（方便觸控與無障礙操作） */}
          <div className="shrink-0 grid grid-cols-2 gap-1.5 border-t border-slate-200 bg-slate-50 px-2.5 py-1.5">
            {([
              { key: 'A' as const, label: '甲杯', subId: cupASubstanceId, setSub: setCupASubstanceId, mass: cupAMassG, setMass: setCupAMassG },
              { key: 'B' as const, label: '乙杯', subId: cupBSubstanceId, setSub: setCupBSubstanceId, mass: cupBMassG, setMass: setCupBMassG },
            ] as const).map((item) => (
              <div key={item.key} className="flex flex-wrap items-center justify-between gap-1 rounded-xl border border-slate-200 bg-white px-2 py-1">
                <button
                  type="button"
                  data-testid={`m05-cup${item.key}-cycle-substance`}
                  onClick={() => {
                    item.setSub(nextLiquidSubstance(item.subId));
                    setUnknownGuess(null);
                    resetTimeline(cupAInitialTempC, cupBInitialTempC);
                  }}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2 text-xs font-bold text-slate-900 hover:border-teal-600"
                >
                  <GripVertical className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>{item.label}：{M05_LIQUID_SUBSTANCES.find((s) => s.id === item.subId)?.name}</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid={`m05-cup${item.key}-mass-minus`}
                    onClick={() => {
                      item.setMass((m) => Math.max(50, m - 50));
                      resetTimeline(cupAInitialTempC, cupBInitialTempC);
                    }}
                    className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold text-slate-800 hover:bg-slate-100"
                  >
                    -50g
                  </button>
                  <button
                    type="button"
                    data-testid={`m05-cup${item.key}-mass-plus`}
                    onClick={() => {
                      item.setMass((m) => Math.min(250, m + 50));
                      resetTimeline(cupAInitialTempC, cupBInitialTempC);
                    }}
                    className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold text-slate-800 hover:bg-slate-100"
                  >
                    +50g
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 右側：常駐即時 T-t 曲線 ＋ 毛細管溫度計視窗 ＋ 未知液體比熱推算 */}
        <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto lg:col-span-5">
          {/* 1. 即時 T-t 斜率圖 */}
          <div className="flex flex-1 min-h-[165px] flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="mb-1 flex items-center justify-between gap-2 text-xs font-bold">
              <span className="text-slate-900">即時 T-t 升溫斜率比較</span>
              <span
                data-testid="m05-sub1-unmodeled-loss"
                className="font-mono text-[11px] font-semibold text-slate-500"
                title={unmodeledLossFormatted.reason ?? ''}
              >
                容器散熱：{unmodeledLossFormatted.text}
              </span>
            </div>
            <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50/60 p-1">
              <svg
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full"
                role="img"
                aria-label="甲杯與乙杯即時 T-t 溫度時間關係圖"
              >
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const yVal = chartScale.yMin + frac * (chartScale.yMax - chartScale.yMin);
                  const y = yToPx(yVal);
                  return (
                    <g key={frac}>
                      <line x1={PAD_L} y1={y} x2={CHART_W - PAD_R} y2={y} stroke="#e2e8f0" strokeWidth="1" />
                      <text x={PAD_L - 5} y={y + 3.5} textAnchor="end" fontSize="9.5" fontFamily="ui-monospace, monospace" fill="#475569">
                        {Math.round(yVal)}°
                      </text>
                    </g>
                  );
                })}
                <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={CHART_H - PAD_B} stroke="#475569" strokeWidth="1.5" />
                <line x1={PAD_L} y1={CHART_H - PAD_B} x2={CHART_W - PAD_R} y2={CHART_H - PAD_B} stroke="#475569" strokeWidth="1.5" />
                <path d={cupAPath} fill="none" stroke="#0284c7" strokeWidth="2.8" strokeLinecap="round" />
                <path d={cupBPath} fill="none" stroke="#d97706" strokeWidth="2.8" strokeLinecap="round" />
                <circle cx={xToPx(elapsedTimeSec)} cy={yToPx(heatingResult.cupA.finalTempC)} r="4" fill="#0284c7" />
                <circle cx={xToPx(elapsedTimeSec)} cy={yToPx(heatingResult.cupB.finalTempC)} r="4" fill="#d97706" />
                <text x={CHART_W - PAD_R} y={CHART_H - 6} textAnchor="end" fontSize="9.5" fontWeight="700" fill="#475569">
                  加熱時間 t (0 → {chartScale.xMax} s)
                </text>
              </svg>
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold">
              <span className="text-sky-800">
                ● 甲({heatingResult.cupA.preset.name}){' '}
                {elapsedTimeSec > 0 ? `${heatingResult.cupA.heatingSlopeCPerSec.toFixed(3)} °C/s` : '待點火實測'}
              </span>
              <span className="text-amber-800">
                ● 乙({heatingResult.cupB.preset.name}){' '}
                {elapsedTimeSec > 0 ? `${heatingResult.cupB.heatingSlopeCPerSec.toFixed(3)} °C/s` : '待點火實測'}
              </span>
            </div>
          </div>

          {/* 2. 簡易液體溫度計熱脹冷縮視窗 */}
          <div className="shrink-0 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900">
                <ThermometerIcon className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
                溫度計毛細管 ({activeProbeTarget === 'cupA' ? '甲杯' : activeProbeTarget === 'cupB' ? '乙杯' : '室溫'})
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="m05-thermo-unit-c"
                  aria-pressed={tempUnit === 'C'}
                  onClick={() => setTempUnit('C')}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                    tempUnit === 'C' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  °C
                </button>
                <button
                  type="button"
                  data-testid="m05-thermo-unit-f"
                  aria-pressed={tempUnit === 'F'}
                  onClick={() => setTempUnit('F')}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                    tempUnit === 'F' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  °F
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-4 flex-1 overflow-hidden rounded-full border border-slate-300 bg-slate-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-rose-500 to-rose-600 transition-all duration-150"
                  style={{ width: `${Math.max(5, thermometerState.columnRatio * 100)}%` }}
                />
              </div>
              <span
                data-testid="m05-thermo-reading"
                className="font-mono text-sm font-extrabold text-rose-700 tabular-nums"
              >
                {thermometerFormatted.text}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span>液柱高 {thermometerState.columnHeightMm.toFixed(1)} mm</span>
              <span>{thermometerState.tempC.toFixed(1)}°C = {thermometerState.tempF.toFixed(1)}°F</span>
            </div>
          </div>

          {/* 3. 未知液體 X 即時比熱推算驗證條（當選到未知液體 X 時自動展開） */}
          {hasUnknownCup ? (
            <div className="shrink-0 rounded-2xl border border-violet-300 bg-violet-50/70 p-2 shadow-sm">
              <div className="mb-1 flex items-center justify-between text-xs font-bold text-violet-950">
                <span>未知液體 X 比熱推算 (s₂ = s₁·m₁·斜率₁ / (m₂·斜率₂))</span>
                {unknownCheckCorrect ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    答對！0.50
                  </span>
                ) : null}
              </div>
              <div className="grid grid-cols-5 gap-1">
                {UNKNOWN_GUESS_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    data-testid={`m05-unknown-guess-${opt}`}
                    aria-pressed={unknownGuess === opt}
                    onClick={() => setUnknownGuess(opt)}
                    className={`min-h-[44px] min-w-[44px] rounded-lg border font-mono text-xs font-bold ${
                      unknownGuess === opt
                        ? Math.abs(opt - 0.5) <= 0.03
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-rose-700 bg-rose-600 text-white'
                        : 'border-violet-300 bg-white text-violet-950 hover:bg-violet-100'
                    }`}
                  >
                    {opt.toFixed(2)}
                  </button>
                ))}
              </div>
            </div>
          ) : recordedNotice ? (
            <div className="shrink-0 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900">
              {recordedNotice}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
