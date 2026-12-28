import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ClipboardPlus,
  Droplets,
  RotateCcw,
  ShieldCheck,
  Wind,
} from 'lucide-react';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  KELVIN_OFFSET,
  M05_SUBSTANCES,
  computeAdiabaticThermalEquilibrium,
  createThermalEquilibriumState,
  getM05SubstanceById,
  stepThermalEquilibriumState,
  type CalorimeterCupMode,
  type M05SubstanceId,
} from './m05Engine';

export interface SubExpThermalEquilibriumObservation {
  body1SubstanceId: M05SubstanceId;
  body1MassG: number;
  body1InitialTempC: number;
  body1CurrentTempC: number;
  body2SubstanceId: M05SubstanceId;
  body2MassG: number;
  body2InitialTempC: number;
  body2CurrentTempC: number;
  cupMode: CalorimeterCupMode;
  ambientTempC: number;
  elapsedTimeSec: number;
  adiabaticEquilibriumTempC: number;
  warmerHeatReleasedCal: number;
  coolerHeatAbsorbedCal: number;
  heatLossToAmbientCal: number;
  isThermalEquilibriumReached: boolean;
  predictionVerified: boolean;
}

export interface SubExpThermalEquilibriumProps {
  playIntent?: PlayIntentState;
  onRequestPlay?: () => void;
  onRequestPause?: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpThermalEquilibriumObservation) => void;
}

interface MicroParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);
const MAX_MIXING_TIME_SEC = 60;
const CHAMBER_W = 148;
const CHAMBER_H = 104;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function blendTempColor(tempC: number): string {
  const ratio = clamp((tempC - 10) / 80, 0, 1);
  const r = Math.round(56 + ratio * (239 - 56));
  const g = Math.round(189 - Math.abs(ratio - 0.5) * 40 - ratio * 100);
  const b = Math.round(248 - ratio * (248 - 80));
  return `rgb(${r}, ${clamp(g, 60, 210)}, ${b})`;
}

function createSeededParticles(count: number, seedBase: number): MicroParticle[] {
  const list: MicroParticle[] = [];
  let s = seedBase >>> 0;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  for (let i = 0; i < count; i++) {
    const angle = nextRand() * Math.PI * 2;
    list.push({
      x: 16 + nextRand() * (CHAMBER_W - 32),
      y: 26 + nextRand() * (CHAMBER_H - 40),
      vx: Math.cos(angle),
      vy: Math.sin(angle),
      radius: 4.4,
    });
  }
  return list;
}

function advanceChamberParticles(
  particles: MicroParticle[],
  tempC: number,
  dtSec: number,
) {
  const kelvin = Math.max(1, tempC + KELVIN_OFFSET);
  const targetSpeed = 62 * Math.sqrt(kelvin / 298.15);
  for (const p of particles) {
    const mag = Math.hypot(p.vx, p.vy) || 1;
    p.vx = (p.vx / mag) * targetSpeed;
    p.vy = (p.vy / mag) * targetSpeed;
    p.x += p.vx * dtSec;
    p.y += p.vy * dtSec;
    if (p.x < p.radius + 4) {
      p.x = p.radius + 4;
      p.vx = Math.abs(p.vx);
    } else if (p.x > CHAMBER_W - p.radius - 4) {
      p.x = CHAMBER_W - p.radius - 4;
      p.vx = -Math.abs(p.vx);
    }
    if (p.y < 24) {
      p.y = 24;
      p.vy = Math.abs(p.vy);
    } else if (p.y > CHAMBER_H - p.radius - 4) {
      p.y = CHAMBER_H - p.radius - 4;
      p.vy = -Math.abs(p.vy);
    }
  }
}

export function SubExpThermalEquilibrium({
  playIntent = DEFAULT_PLAY_INTENT,
  onRequestPlay,
  onRecordDataPoint,
  onObservationChange,
}: SubExpThermalEquilibriumProps) {
  // 1. config
  const [body1Id, setBody1Id] = useState<M05SubstanceId>('water');
  const [body1MassG, setBody1MassG] = useState<number>(100);
  const [body1InitialTempC, setBody1InitialTempC] = useState<number>(80);

  const [body2Id, setBody2Id] = useState<M05SubstanceId>('water');
  const [body2MassG, setBody2MassG] = useState<number>(100);
  const [body2InitialTempC, setBody2InitialTempC] = useState<number>(20);

  const [cupMode, setCupMode] = useState<CalorimeterCupMode>('adiabatic');
  const [ambientTempC, setAmbientTempC] = useState<number>(25);

  // 2. progress
  const [isDropped, setIsDropped] = useState<boolean>(false);
  const [splashProgress, setSplashProgress] = useState<number>(0);
  const [elapsedTimeSec, setElapsedTimeSec] = useState<number>(0);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);
  const [predictedTempInput, setPredictedTempInput] = useState<string>('');
  const [predictionFeedback, setPredictionFeedback] = useState<{
    correct: boolean;
    message: string;
  } | null>(null);

  // 3. ephemeral drag
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingSample, setDraggingSample] = useState<boolean>(false);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);

  const prevStepCounterRef = useRef<number>(playIntent.stepCounter);
  const prevResetCounterRef = useRef<number>(playIntent.resetCounter);
  const lastLoggedSecRef = useRef<number>(-1);
  const hasLoggedBaselineRef = useRef<boolean>(false);

  const microCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const particles1Ref = useRef<MicroParticle[]>(createSeededParticles(14, 1051));
  const particles2Ref = useRef<MicroParticle[]>(createSeededParticles(14, 2089));

  const body1Preset = useMemo(() => getM05SubstanceById(body1Id), [body1Id]);
  const body2Preset = useMemo(() => getM05SubstanceById(body2Id), [body2Id]);

  const adiabaticSummary = useMemo(
    () =>
      computeAdiabaticThermalEquilibrium(
        {
          label: body1Preset.name,
          massG: body1MassG,
          specificHeatCalPerGC: body1Preset.specificHeatCalPerGC,
          tempC: body1InitialTempC,
        },
        {
          label: body2Preset.name,
          massG: body2MassG,
          specificHeatCalPerGC: body2Preset.specificHeatCalPerGC,
          tempC: body2InitialTempC,
        },
      ),
    [body1Preset, body1MassG, body1InitialTempC, body2Preset, body2MassG, body2InitialTempC],
  );

  const simState = useMemo(() => {
    const init = createThermalEquilibriumState({
      body1: {
        label: body1Preset.name,
        massG: body1MassG,
        specificHeatCalPerGC: body1Preset.specificHeatCalPerGC,
        tempC: body1InitialTempC,
      },
      body2: {
        label: body2Preset.name,
        massG: body2MassG,
        specificHeatCalPerGC: body2Preset.specificHeatCalPerGC,
        tempC: body2InitialTempC,
      },
      cupMode,
      ambientTempC,
    });
    return stepThermalEquilibriumState(init, elapsedTimeSec);
  }, [
    body1Preset,
    body1MassG,
    body1InitialTempC,
    body2Preset,
    body2MassG,
    body2InitialTempC,
    cupMode,
    ambientTempC,
    elapsedTimeSec,
  ]);

  const latestTempsRef = useRef<{ temp1C: number; temp2C: number }>({
    temp1C: simState.temp1C,
    temp2C: simState.temp2C,
  });
  latestTempsRef.current = { temp1C: simState.temp1C, temp2C: simState.temp2C };

  const resetMixingTimeline = useCallback(() => {
    setIsDropped(false);
    setSplashProgress(0);
    setElapsedTimeSec(0);
    setRecordedNotice(null);
    lastLoggedSecRef.current = -1;
    hasLoggedBaselineRef.current = false;
    particles1Ref.current = createSeededParticles(14, 1051);
    particles2Ref.current = createSeededParticles(14, 2089);
  }, []);

  useEffect(() => {
    if (playIntent.resetCounter > prevResetCounterRef.current) {
      prevResetCounterRef.current = playIntent.resetCounter;
      setBody1Id('water');
      setBody1MassG(100);
      setBody1InitialTempC(80);
      setBody2Id('water');
      setBody2MassG(100);
      setBody2InitialTempC(20);
      setCupMode('adiabatic');
      setAmbientTempC(25);
      setPredictedTempInput('');
      setPredictionFeedback(null);
      resetMixingTimeline();
    } else {
      prevResetCounterRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter, resetMixingTimeline]);

  useEffect(() => {
    if (playIntent.stepCounter > prevStepCounterRef.current) {
      const stepsDelta = playIntent.stepCounter - prevStepCounterRef.current;
      prevStepCounterRef.current = playIntent.stepCounter;
      setIsDropped(true);
      const stepDt = 1.0 * playIntent.speed * stepsDelta;
      setElapsedTimeSec((prev) =>
        Math.min(MAX_MIXING_TIME_SEC, Number((prev + stepDt).toFixed(3))),
      );
      advanceChamberParticles(particles1Ref.current, latestTempsRef.current.temp1C, Math.min(0.25, stepDt * 0.25));
      advanceChamberParticles(particles2Ref.current, latestTempsRef.current.temp2C, Math.min(0.25, stepDt * 0.25));
    } else {
      prevStepCounterRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed]);

  useEffect(() => {
    if (!playIntent.isPlaying) return;
    setIsDropped(true);
    let rafId = 0;
    let lastTimestamp: number | null = null;

    const tick = (timestamp: number) => {
      if (lastTimestamp !== null) {
        const dtSec = Math.min(0.06, Math.max(0, (timestamp - lastTimestamp) / 1000));
        const simDt = dtSec * playIntent.speed;
        setElapsedTimeSec((prev) =>
          prev >= MAX_MIXING_TIME_SEC ? MAX_MIXING_TIME_SEC : Math.min(MAX_MIXING_TIME_SEC, prev + simDt),
        );
        setSplashProgress((prev) => Math.min(1, prev + dtSec * 1.4));
        advanceChamberParticles(particles1Ref.current, latestTempsRef.current.temp1C, simDt);
        advanceChamberParticles(particles2Ref.current, latestTempsRef.current.temp2C, simDt);
      }
      lastTimestamp = timestamp;
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playIntent.isPlaying, playIntent.speed]);

  const paintMicroComparison = useCallback(() => {
    const canvas = microCanvasRef.current;
    if (!canvas) return;
    const logicalW = 320;
    const logicalH = 112;
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    if (canvas.width !== Math.round(logicalW * dpr) || canvas.height !== Math.round(logicalH * dpr)) {
      canvas.width = Math.round(logicalW * dpr);
      canvas.height = Math.round(logicalH * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, logicalW, logicalH);

    const drawChamber = (
      offsetX: number,
      particles: MicroParticle[],
      tempC: number,
      label: string,
      colorHex: string,
    ) => {
      ctx.save();
      ctx.translate(offsetX, 4);
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(0, 0, CHAMBER_W, CHAMBER_H, 10);
      ctx.fill();
      ctx.stroke();

      const speedScale = Math.sqrt(Math.max(1, tempC + KELVIN_OFFSET) / 298.15);
      for (const p of particles) {
        const tail = Math.min(13, speedScale * 6.5);
        const mag = Math.hypot(p.vx, p.vy) || 1;
        const tailGrad = ctx.createLinearGradient(
          p.x,
          p.y,
          p.x - (p.vx / mag) * tail,
          p.y - (p.vy / mag) * tail,
        );
        tailGrad.addColorStop(0, colorHex);
        tailGrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - (p.vx / mag) * tail, p.y - (p.vy / mag) * tail);
        ctx.strokeStyle = tailGrad;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.globalAlpha = 1;

        // 3D 立體高光球體
        const sphereGrad = ctx.createRadialGradient(
          p.x - p.radius * 0.35,
          p.y - p.radius * 0.35,
          p.radius * 0.15,
          p.x,
          p.y,
          p.radius,
        );
        sphereGrad.addColorStop(0, '#ffffff');
        sphereGrad.addColorStop(0.35, colorHex);
        sphereGrad.addColorStop(1, '#0f172a');
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius + 0.5, 0, Math.PI * 2);
        ctx.fillStyle = sphereGrad;
        ctx.fill();
      }

      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(6, 4, CHAMBER_W - 12, 17);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 10.5px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, 10, 16);
      ctx.font = '700 10.5px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${tempC.toFixed(1)}°C`, CHAMBER_W - 10, 16);
      ctx.restore();
    };

    drawChamber(4, particles1Ref.current, simState.temp1C, body1Preset.name, '#e11d48');
    drawChamber(168, particles2Ref.current, simState.temp2C, body2Preset.name, '#0284c7');

    const diff = simState.temp1C - simState.temp2C;
    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 14px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(Math.abs(diff) <= 0.15 ? '⇄' : diff > 0 ? '→' : '←', 160, 62);
    ctx.restore();
  }, [simState.temp1C, simState.temp2C, body1Preset.name, body2Preset.name]);

  useEffect(() => {
    paintMicroComparison();
  }, [paintMicroComparison, elapsedTimeSec]);

  const emitDataPoint = useCallback(
    (tSec: number, t1: number, t2: number, tag: string) => {
      if (!onRecordDataPoint) return;
      onRecordDataPoint({
        id: `m05-eq-${tag}-${Math.round(tSec * 1000)}-${Date.now().toString(36)}`,
        t: Number(tSec.toFixed(2)),
        series: {
          樣本1溫度: physicalValue(Number(t1.toFixed(2)), { unit: '°C', precision: 2 }),
          樣本2溫度: physicalValue(Number(t2.toFixed(2)), { unit: '°C', precision: 2 }),
        },
        note: `${cupMode === 'adiabatic' ? '絕熱理想杯' : '散熱真實杯'}：${body1Preset.name} + ${body2Preset.name}`,
      });
    },
    [onRecordDataPoint, cupMode, body1Preset.name, body2Preset.name],
  );

  useEffect(() => {
    if (elapsedTimeSec <= 0 || !onRecordDataPoint) return;
    if (!hasLoggedBaselineRef.current) {
      hasLoggedBaselineRef.current = true;
      emitDataPoint(0, body1InitialTempC, body2InitialTempC, 'base');
      lastLoggedSecRef.current = 0;
    }
    const wholeSec = Math.floor(elapsedTimeSec);
    if (
      wholeSec > lastLoggedSecRef.current ||
      (!playIntent.isPlaying && elapsedTimeSec > lastLoggedSecRef.current)
    ) {
      lastLoggedSecRef.current = elapsedTimeSec;
      emitDataPoint(elapsedTimeSec, simState.temp1C, simState.temp2C, 'step');
    }
  }, [
    elapsedTimeSec,
    simState.temp1C,
    simState.temp2C,
    body1InitialTempC,
    body2InitialTempC,
    playIntent.isPlaying,
    onRecordDataPoint,
    emitDataPoint,
  ]);

  const predictionVerified = Boolean(predictionFeedback?.correct);

  useEffect(() => {
    onObservationChange?.({
      body1SubstanceId: body1Id,
      body1MassG,
      body1InitialTempC,
      body1CurrentTempC: simState.temp1C,
      body2SubstanceId: body2Id,
      body2MassG,
      body2InitialTempC,
      body2CurrentTempC: simState.temp2C,
      cupMode,
      ambientTempC,
      elapsedTimeSec,
      adiabaticEquilibriumTempC: simState.adiabaticEquilibriumTempC,
      warmerHeatReleasedCal: simState.warmerHeatReleasedCal,
      coolerHeatAbsorbedCal: simState.coolerHeatAbsorbedCal,
      heatLossToAmbientCal: simState.heatLossToAmbientCal,
      isThermalEquilibriumReached: simState.isThermalEquilibriumReached,
      predictionVerified,
    });
  }, [
    body1Id,
    body1MassG,
    body1InitialTempC,
    body2Id,
    body2MassG,
    body2InitialTempC,
    cupMode,
    ambientTempC,
    elapsedTimeSec,
    simState,
    predictionVerified,
    onObservationChange,
  ]);

  const triggerMixDrop = () => {
    setIsDropped(true);
    setSplashProgress(0.1);
    onRequestPlay?.();
  };

  const handleApplyPreset = (preset: 'hot_cold_water' | 'hot_copper_water' | 'hot_aluminum_water') => {
    setPredictionFeedback(null);
    if (preset === 'hot_cold_water') {
      setBody1Id('water');
      setBody1MassG(100);
      setBody1InitialTempC(80);
      setBody2Id('water');
      setBody2MassG(100);
      setBody2InitialTempC(20);
      resetMixingTimeline();
      return;
    }
    if (preset === 'hot_copper_water') {
      setBody1Id('copper');
      setBody1MassG(100);
      setBody1InitialTempC(100);
      setBody2Id('water');
      setBody2MassG(100);
      setBody2InitialTempC(20);
      resetMixingTimeline();
      return;
    }
    setBody1Id('aluminum');
    setBody1MassG(100);
    setBody1InitialTempC(90);
    setBody2Id('water');
    setBody2MassG(150);
    setBody2InitialTempC(25);
    resetMixingTimeline();
  };

  // SVG 拖曳投料（viewBox 560 x 300）
  const clientToSvgPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 120, y: 120 };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * 560,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * 300,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingSample) return;
    const pt = clientToSvgPoint(e.clientX, e.clientY);
    setDragPos({ x: clamp(pt.x, 50, 500), y: clamp(pt.y, 35, 250) });
  };

  const handlePointerUp = () => {
    if (!draggingSample) return;
    setDraggingSample(false);
    // 拖到右側量熱杯區（x > 250）就自動投料／傾倒並啟動混合！
    if (dragPos && dragPos.x > 250) {
      triggerMixDrop();
    }
    setDragPos(null);
  };

  const handleCheckPrediction = () => {
    const val = Number.parseFloat(predictedTempInput);
    if (!Number.isFinite(val)) {
      setPredictionFeedback({ correct: false, message: '請先輸入預測末溫 (°C)。' });
      return;
    }
    const target = adiabaticSummary.equilibriumTempC;
    const diff = Math.abs(val - target);
    if (diff <= 0.5) {
      setPredictionFeedback({
        correct: true,
        message: `預測準確！絕熱末溫為 ${target.toFixed(2)} °C。`,
      });
    } else {
      setPredictionFeedback({
        correct: false,
        message: `偏差 ${diff.toFixed(2)}°C（提示：m₁s₁ΔT₁ = m₂s₂ΔT₂）`,
      });
    }
  };

  const maxHeatScale = Math.max(
    1,
    Math.abs(simState.warmerHeatReleasedCal),
    Math.abs(simState.coolerHeatAbsorbedCal) + Math.max(0, simState.heatLossToAmbientCal),
    adiabaticSummary.heatReleasedCal,
  );
  const releasedPct = Math.min(100, (Math.max(0, simState.warmerHeatReleasedCal) / maxHeatScale) * 100);
  const absorbedPct = Math.min(100, (Math.max(0, simState.coolerHeatAbsorbedCal) / maxHeatScale) * 100);
  const lostPct = Math.min(
    100 - absorbedPct,
    (Math.max(0, simState.heatLossToAmbientCal) / maxHeatScale) * 100,
  );

  const eqFormatted = formatPhysicalState(adiabaticSummary.equilibriumState);
  const isSolidBody1 = body1Preset.phase === 'solid';
  const liquidLevelH = isDropped && !isSolidBody1
    ? clamp(55 + ((body1MassG + body2MassG) / 400) * 65, 58, 122)
    : clamp(46 + (body2MassG / 250) * 58, 46, 108);
  const liquidTopY = 248 - liquidLevelH;
  const cupLiquidColor = isDropped
    ? blendTempColor(simState.temp2C)
    : blendTempColor(body2InitialTempC);

  const hotSamplePos = dragPos ?? { x: 118, y: 158 };
  const isOverCup = Boolean(dragPos && dragPos.x > 250);

  return (
    <div
      data-testid="m05-sub2-thermal-equilibrium"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-y-auto lg:overflow-hidden"
    >
      {/* 頂部精簡預設與杯蓋切換列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="m05-cupmode-adiabatic"
            aria-pressed={cupMode === 'adiabatic'}
            onClick={() => setCupMode('adiabatic')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
              cupMode === 'adiabatic'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>蓋上絕熱蓋</span>
          </button>
          <button
            type="button"
            data-testid="m05-cupmode-heat_loss"
            aria-pressed={cupMode === 'heat_loss'}
            onClick={() => setCupMode('heat_loss')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
              cupMode === 'heat_loss'
                ? 'border-amber-700 bg-amber-600 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Wind className="h-3.5 w-3.5" aria-hidden="true" />
            <span>掀開散熱杯</span>
          </button>
          <button
            type="button"
            data-testid="m05-eq-preset-water"
            onClick={() => handleApplyPreset('hot_cold_water')}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-900 hover:border-teal-600 hover:bg-teal-50"
          >
            冷熱水
          </button>
          <button
            type="button"
            data-testid="m05-eq-preset-copper"
            onClick={() => handleApplyPreset('hot_copper_water')}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-900 hover:border-amber-600 hover:bg-amber-50"
          >
            熱銅塊+水
          </button>
          <button
            type="button"
            data-testid="m05-eq-preset-aluminum"
            onClick={() => handleApplyPreset('hot_aluminum_water')}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-900 hover:border-slate-600 hover:bg-slate-100"
          >
            熱鋁塊+水
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!isDropped ? (
            <button
              type="button"
              data-testid="m05-sub2-drop-btn"
              onClick={triggerMixDrop}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-extrabold text-white shadow-sm hover:bg-rose-700"
            >
              <Droplets className="h-4 w-4" aria-hidden="true" />
              <span>{isSolidBody1 ? '投入金屬塊' : '倒入熱水混合'}</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="m05-sub2-remake-btn"
              onClick={resetMixingTimeline}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>重新投料</span>
            </button>
          )}
          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="m05-sub2-record-btn"
              onClick={() => {
                emitDataPoint(elapsedTimeSec, simState.temp1C, simState.temp2C, 'manual');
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

      {/* 主工作區：左 7 欄實體投料量熱台 ＋ 右 5 欄常駐微觀粒子與能量守恆條 */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-visible lg:grid-cols-12 lg:overflow-hidden">
        {/* 左側：量熱器互動舞台 */}
        <div className="flex min-h-[340px] flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm lg:col-span-7 lg:min-h-0">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1">
            <span
              data-testid="m05-sub2-mode-badge"
              className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                cupMode === 'adiabatic'
                  ? 'border-teal-300 bg-teal-50 text-teal-950'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              {cupMode === 'adiabatic' ? '絕熱理想杯' : `散熱真實杯 (${ambientTempC}°C)`}
            </span>
            <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-extrabold text-slate-800 tabular-nums">
              t = {elapsedTimeSec.toFixed(1)} s
            </span>
          </div>

          <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden bg-gradient-to-b from-slate-50/80 to-slate-100/70 p-1.5">
            <svg
              ref={svgRef}
              viewBox="0 0 560 300"
              preserveAspectRatio="xMidYMid meet"
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="h-full w-full max-h-full select-none touch-none"
              role="img"
              aria-label="冷熱混合量熱器互動投料實驗台"
            >
              <defs>
                <linearGradient id="m05-cal-bench" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#e2e8f0" />
                  <stop offset="30%" stopColor="#cbd5e1" />
                  <stop offset="100%" stopColor="#94a3b8" />
                </linearGradient>
                <linearGradient id="m05-cal-steel" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#0f766e" />
                  <stop offset="22%" stopColor="#2dd4bf" />
                  <stop offset="55%" stopColor="#0d9488" />
                  <stop offset="85%" stopColor="#14b8a6" />
                  <stop offset="100%" stopColor="#115e59" />
                </linearGradient>
                <linearGradient id="m05-copper-metal" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#fed7aa" />
                  <stop offset="35%" stopColor="#ea580c" />
                  <stop offset="75%" stopColor="#c2410c" />
                  <stop offset="100%" stopColor="#7c2d12" />
                </linearGradient>
                <linearGradient id="m05-alu-metal" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#f8fafc" />
                  <stop offset="40%" stopColor="#cbd5e1" />
                  <stop offset="80%" stopColor="#94a3b8" />
                  <stop offset="100%" stopColor="#475569" />
                </linearGradient>
                <linearGradient id="m05-hotpad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ef4444" />
                  <stop offset="100%" stopColor="#7f1d1d" />
                </linearGradient>
                <linearGradient id="m05-cal-glass" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.6" />
                  <stop offset="18%" stopColor="#ffffff" stopOpacity="0.1" />
                  <stop offset="85%" stopColor="#ffffff" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.5" />
                </linearGradient>
                <pattern id="m05-vacuum-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="8" stroke="#0d9488" strokeWidth="1" strokeOpacity="0.22" />
                </pattern>
              </defs>

              {/* 實驗桌面 */}
              <rect x="0" y="256" width="560" height="44" fill="url(#m05-cal-bench)" />
              <line x1="0" y1="256" x2="560" y2="256" stroke="#64748b" strokeWidth="1.8" />

              {/* 左側預熱墊與陰影 */}
              <ellipse cx="118" cy="259" rx="70" ry="5" fill="#0f172a" fillOpacity="0.14" />
              <rect x="56" y="242" width="124" height="14" rx="5" fill="url(#m05-hotpad)" stroke="#7f1d1d" strokeWidth="1.2" />
              <rect x="74" y="245" width="88" height="3" rx="1.5" fill="#fca5a5" opacity="0.65" />

              {/* 拖曳拋物軌跡虛線（純視覺手勢引導，零文字） */}
              {!isDropped ? (
                <g opacity={draggingSample ? 0.95 : 0.6}>
                  <path
                    d="M 184 142 Q 252 68 325 100"
                    fill="none"
                    stroke={isOverCup ? '#0f766e' : '#e11d48'}
                    strokeWidth="2.5"
                    strokeDasharray="6 5"
                  />
                  <polygon points="335,105 320,94 324,109" fill={isOverCup ? '#0f766e' : '#e11d48'} />
                </g>
              ) : null}

              {/* 右側雙層量熱器 */}
              <g>
                <ellipse cx="380" cy="260" rx="108" ry="7" fill="#0f172a" fillOpacity="0.16" />
                {cupMode === 'adiabatic' ? (
                  <g data-testid="svg-adiabatic-calorimeter">
                    {/* 不鏽鋼雙層絕熱外殼＋真空斜紋夾層 */}
                    <rect x="276" y="96" width="208" height="160" rx="16" fill="url(#m05-cal-steel)" stroke="#115e59" strokeWidth="2.2" />
                    <rect x="284" y="102" width="192" height="148" rx="11" fill="#f0fdfa" />
                    <rect x="284" y="102" width="192" height="148" rx="11" fill="url(#m05-vacuum-hatch)" />
                  </g>
                ) : (
                  <g data-testid="svg-heat-loss-beaker">
                    {isDropped && Math.abs(simState.meanMixtureTempC - ambientTempC) > 0.5 ? (
                      <g opacity="0.85">
                        {[-48, -16, 16, 48].map((dx, i) => (
                          <path
                            key={dx}
                            d={`M ${380 + dx} 88 Q ${372 + dx} ${64 - ((elapsedTimeSec * 12 + i * 7) % 14)} ${380 + dx} 38`}
                            fill="none"
                            stroke="#d97706"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeDasharray="5 4"
                          />
                        ))}
                      </g>
                    ) : null}
                  </g>
                )}

                {/* 內玻璃杯與液體 */}
                <rect
                  x="296"
                  y="108"
                  width="168"
                  height="140"
                  rx="9"
                  fill="#ffffff"
                  stroke={isOverCup ? '#0f766e' : '#334155'}
                  strokeWidth={isOverCup ? '3.2' : '2.2'}
                />
                <rect
                  x="299"
                  y={liquidTopY}
                  width="162"
                  height={Math.max(12, 246 - liquidTopY)}
                  rx="6"
                  fill={cupLiquidColor}
                  fillOpacity="0.88"
                />
                {/* 3D 橢圓彎液面 */}
                <ellipse cx="380" cy={liquidTopY} rx="81" ry="4.5" fill="#ffffff" fillOpacity="0.45" />
                {/* 玻璃反光 */}
                <rect x="306" y="114" width="7" height="126" rx="3.5" fill="url(#m05-cal-glass)" pointerEvents="none" />

                {/* 攪拌棒（金屬環與細柄） */}
                <g opacity="0.72">
                  <line x1="322" y1="68" x2="322" y2="232" stroke="#475569" strokeWidth="2.2" />
                  <ellipse cx="322" cy="232" rx="14" ry="3.5" fill="none" stroke="#475569" strokeWidth="2" />
                  <circle cx="322" cy="66" r="4" fill="#334155" />
                </g>

                {/* 投入瞬間水花 */}
                {isDropped && splashProgress > 0 && splashProgress < 0.95 ? (
                  <g opacity={1 - splashProgress}>
                    <circle cx="352" cy={liquidTopY - splashProgress * 24} r="5" fill="#bae6fd" />
                    <circle cx="380" cy={liquidTopY - splashProgress * 32} r="6.5" fill="#e0f2fe" />
                    <circle cx="408" cy={liquidTopY - splashProgress * 22} r="5" fill="#bae6fd" />
                  </g>
                ) : null}

                {/* 沉入水底的立體金屬塊 */}
                {isDropped && isSolidBody1 ? (
                  <g>
                    <rect
                      x="348"
                      y="204"
                      width="64"
                      height="38"
                      rx="6"
                      fill={body1Id === 'copper' ? 'url(#m05-copper-metal)' : 'url(#m05-alu-metal)'}
                      stroke="#334155"
                      strokeWidth="1.8"
                    />
                    <rect x="353" y="209" width="54" height="5" rx="2.5" fill="#ffffff" fillOpacity="0.35" />
                    <text x="380" y="229" textAnchor="middle" className="fill-white font-mono text-[11px] font-extrabold">
                      {simState.temp1C.toFixed(1)}°C
                    </text>
                  </g>
                ) : null}

                {/* 內杯精密玻璃溫度計 */}
                <g transform="translate(444, 68)">
                  <rect x="-5" y="0" width="10" height="142" rx="5" fill="#ffffff" stroke="#334155" strokeWidth="1.5" />
                  {[16, 36, 56, 76, 96, 116].map((ty) => (
                    <line key={ty} x1="-5" y1={ty} x2="-1" y2={ty} stroke="#64748b" strokeWidth="0.9" />
                  ))}
                  <rect
                    x="-2.5"
                    y={134 - clamp((simState.temp2C / 100) * 116, 10, 116)}
                    width="5"
                    height={clamp((simState.temp2C / 100) * 116, 10, 116)}
                    rx="2.5"
                    fill="#e11d48"
                  />
                  <circle cx="0" cy="142" r="7.5" fill="#e11d48" stroke="#334155" strokeWidth="1.4" />
                  <circle cx="-2" cy="140" r="2" fill="#fda4af" />
                </g>

                {/* 可點擊開關的立體絕熱密封蓋 */}
                <g
                  data-testid="m05-calorimeter-lid"
                  onClick={() => setCupMode((m) => (m === 'adiabatic' ? 'heat_loss' : 'adiabatic'))}
                  className="cursor-pointer"
                  transform={
                    cupMode === 'adiabatic'
                      ? 'translate(272, 82)'
                      : 'translate(476, 52) rotate(24)'
                  }
                >
                  <rect x="0" y="0" width="216" height="16" rx="6" fill={cupMode === 'adiabatic' ? '#0f766e' : '#64748b'} stroke="#0f172a" strokeWidth="1.2" />
                  <rect x="12" y="3" width="192" height="3" rx="1.5" fill="#ffffff" fillOpacity="0.28" />
                  <rect x="86" y="-11" width="44" height="11" rx="4" fill={cupMode === 'adiabatic' ? '#115e59' : '#475569'} />
                </g>

                {/* 精簡水溫讀數牌 */}
                <rect x="332" y="120" width="96" height="40" rx="8" fill="rgba(255,255,255,0.93)" stroke="#0f766e" strokeWidth="1.5" />
                <text x="380" y="135" textAnchor="middle" className="fill-slate-600 text-[10px] font-bold">
                  {body2Preset.name} · {body2MassG}g
                </text>
                <text x="380" y="153" textAnchor="middle" className="fill-slate-900 font-mono text-[15px] font-extrabold">
                  {simState.temp2C.toFixed(2)} °C
                </text>

                {/* 理論平衡末溫標牌（預測通過或達熱平衡後揭曉） */}
                <text
                  x="380"
                  y="276"
                  textAnchor="middle"
                  data-testid="svg-adiabatic-teq"
                  className="fill-teal-900 font-mono text-[11.5px] font-extrabold"
                >
                  {predictionVerified || (isDropped && simState.isThermalEquilibriumReached)
                    ? `絕熱理論末溫：${eqFormatted.text}`
                    : '理論末溫：驗證／平衡後揭曉'}
                </text>
              </g>

              {/* 左側可拖曳高溫金屬塊／傾倒熱水杯 */}
              {!isDropped ? (
                <g
                  data-testid="m05-draggable-hot-sample"
                  transform={`translate(${hotSamplePos.x}, ${hotSamplePos.y}) ${isOverCup && !isSolidBody1 ? 'rotate(34)' : ''}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    setDraggingSample(true);
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  {isSolidBody1 ? (
                    <>
                      {/* 懸吊棉線環 */}
                      <path d="M 0 -54 L 0 -34" stroke="#64748b" strokeWidth="2" strokeDasharray="3 2" />
                      <circle cx="0" cy="-56" r="4" fill="none" stroke="#475569" strokeWidth="1.8" />
                      <rect
                        x="-40"
                        y="-34"
                        width="80"
                        height="66"
                        rx="9"
                        fill={body1Id === 'copper' ? 'url(#m05-copper-metal)' : 'url(#m05-alu-metal)'}
                        stroke="#334155"
                        strokeWidth="2.2"
                      />
                      <rect x="-34" y="-28" width="68" height="7" rx="3.5" fill="#ffffff" fillOpacity="0.32" />
                      <text x="0" y="-4" textAnchor="middle" className="fill-white text-[12px] font-extrabold">
                        {body1Preset.name}
                      </text>
                      <text x="0" y="14" textAnchor="middle" className="fill-amber-100 font-mono text-[13px] font-extrabold">
                        {body1InitialTempC}°C · {body1MassG}g
                      </text>
                    </>
                  ) : (
                    <>
                      {/* 傾倒水柱（拖到量熱杯上方時立即出現傾倒弧線） */}
                      {isOverCup ? (
                        <path d="M 42 -36 Q 66 -26 70 40" fill="none" stroke="#fb7185" strokeWidth="7" strokeLinecap="round" opacity="0.85" />
                      ) : null}
                      {/* 帶傾倒嘴玻璃燒杯 */}
                      <path
                        d="M -44 -44 L -40 -38 L -40 42 Q -40 48 -32 48 L 32 48 Q 40 48 40 42 L 40 -38 L 46 -44"
                        fill="#ffffff"
                        fillOpacity="0.92"
                        stroke="#e11d48"
                        strokeWidth="2.2"
                      />
                      <rect x="-37" y="-12" width="74" height="57" rx="4" fill="#fda4af" fillOpacity="0.9" />
                      <ellipse cx="0" cy="-12" rx="37" ry="4" fill="#ffffff" fillOpacity="0.45" />
                      <text x="0" y="-21" textAnchor="middle" className="fill-rose-900 text-[10.5px] font-extrabold">
                        {body1Preset.name} · {body1MassG}g
                      </text>
                      <text x="0" y="20" textAnchor="middle" className="fill-rose-950 font-mono text-[15px] font-extrabold">
                        {body1InitialTempC}°C
                      </text>
                    </>
                  )}
                </g>
              ) : null}
            </svg>
          </div>

          {/* 底部快速調整條：樣本 1（高溫體）與樣本 2（冷水）質量／初溫 */}
          <div className="shrink-0 grid grid-cols-1 gap-1.5 border-t border-slate-200 bg-slate-50 px-2.5 py-1.5 sm:grid-cols-2">
            <div className="rounded-xl border border-rose-200 bg-white px-2.5 py-1">
              <div className="flex items-center justify-between text-xs font-bold text-rose-900">
                <span>高溫：{body1Preset.name} ({body1MassG}g · {body1InitialTempC}°C)</span>
                <select
                  aria-label="高溫樣本材質"
                  value={body1Id}
                  onChange={(e) => {
                    setBody1Id(e.target.value as M05SubstanceId);
                    resetMixingTimeline();
                  }}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-slate-50 px-2 text-xs font-bold text-slate-900"
                >
                  {M05_SUBSTANCES.filter((s) => !s.isUnknown).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <label className="flex flex-col text-[10px] font-bold text-slate-600">
                  質量 {body1MassG}g
                  <input
                    type="range"
                    data-testid="m05-body1-mass-slider"
                    min={50}
                    max={250}
                    step={10}
                    value={body1MassG}
                    onChange={(e) => {
                      setBody1MassG(Number(e.target.value));
                      resetMixingTimeline();
                    }}
                    className="h-11 w-full cursor-pointer accent-rose-600"
                  />
                </label>
                <label className="flex flex-col text-[10px] font-bold text-slate-600">
                  初溫 {body1InitialTempC}°C
                  <input
                    type="range"
                    data-testid="m05-body1-temp-slider"
                    min={30}
                    max={100}
                    step={5}
                    value={body1InitialTempC}
                    onChange={(e) => {
                      setBody1InitialTempC(Number(e.target.value));
                      resetMixingTimeline();
                    }}
                    className="h-11 w-full cursor-pointer accent-rose-600"
                  />
                </label>
              </div>
            </div>

            <div className="rounded-xl border border-sky-200 bg-white px-2.5 py-1">
              <div className="flex items-center justify-between text-xs font-bold text-sky-900">
                <span>低溫：{body2Preset.name} ({body2MassG}g · {body2InitialTempC}°C)</span>
                <span className="font-mono text-[11px] text-sky-700">s={body2Preset.specificHeatCalPerGC.toFixed(2)}</span>
              </div>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <label className="flex flex-col text-[10px] font-bold text-slate-600">
                  質量 {body2MassG}g
                  <input
                    type="range"
                    data-testid="m05-body2-mass-slider"
                    min={50}
                    max={250}
                    step={10}
                    value={body2MassG}
                    onChange={(e) => {
                      setBody2MassG(Number(e.target.value));
                      resetMixingTimeline();
                    }}
                    className="h-11 w-full cursor-pointer accent-sky-600"
                  />
                </label>
                <label className="flex flex-col text-[10px] font-bold text-slate-600">
                  初溫 {body2InitialTempC}°C
                  <input
                    type="range"
                    data-testid="m05-body2-temp-slider"
                    min={5}
                    max={60}
                    step={5}
                    value={body2InitialTempC}
                    onChange={(e) => {
                      setBody2InitialTempC(Number(e.target.value));
                      resetMixingTimeline();
                    }}
                    className="h-11 w-full cursor-pointer accent-sky-600"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* 右側：常駐微觀動能趨同視窗 ＋ 吸放熱能量平衡條 ＋ 末溫預測 */}
        <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto lg:col-span-5">
          {/* 1. 微觀粒子動能趨同雙腔室 */}
          <div className="shrink-0 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="mb-1 flex items-center justify-between text-xs font-bold text-slate-900">
              <span>微觀粒子熱運動（高動能 → 低動能趨同）</span>
              <span className="font-mono text-[11px] text-teal-800">
                {simState.isThermalEquilibriumReached ? '已達熱平衡' : '熱能傳遞中'}
              </span>
            </div>
            <canvas
              ref={microCanvasRef}
              className="w-full rounded-xl border border-slate-200 bg-slate-50"
              style={{ aspectRatio: '320 / 112' }}
            />
          </div>

          {/* 2. 即時吸放熱守恆能量條 */}
          <div className="shrink-0 rounded-2xl border border-slate-300 bg-white p-2.5 shadow-sm">
            <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-slate-900">
              <span>能量帳本：{cupMode === 'adiabatic' ? 'H放 = H吸' : 'H放 = H吸 + H散失'}</span>
              <span className="font-mono text-[11px] text-slate-600">
                殘差 {simState.energyConservationResidualCal.toFixed(2)} cal
              </span>
            </div>
            <div className="space-y-1.5 text-[11px] font-bold">
              <div>
                <div className="mb-0.5 flex justify-between text-rose-800">
                  <span>高溫體放熱 H放</span>
                  <span className="font-mono">{simState.warmerHeatReleasedCal.toFixed(0)} cal</span>
                </div>
                <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-rose-500 transition-all duration-150" style={{ width: `${releasedPct}%` }} />
                </div>
              </div>
              <div>
                <div className="mb-0.5 flex justify-between text-sky-800">
                  <span>低溫體吸熱 H吸 {cupMode === 'heat_loss' ? '+ 環境散失 H散' : ''}</span>
                  <span className="font-mono">
                    {simState.coolerHeatAbsorbedCal.toFixed(0)} cal
                    {cupMode === 'heat_loss' ? ` (+${Math.max(0, simState.heatLossToAmbientCal).toFixed(0)})` : ''}
                  </span>
                </div>
                <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full bg-sky-500 transition-all duration-150" style={{ width: `${absorbedPct}%` }} />
                  {cupMode === 'heat_loss' ? (
                    <div className="h-full bg-amber-400 transition-all duration-150" style={{ width: `${lostPct}%` }} />
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          {/* 3. 混合前末溫預測小挑戰 */}
          <div className="shrink-0 rounded-2xl border border-slate-300 bg-white p-2.5 shadow-sm">
            <div className="mb-1 text-xs font-bold text-slate-900">先算再倒：預測絕熱平衡末溫</div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                inputMode="decimal"
                placeholder="輸入 °C"
                value={predictedTempInput}
                onChange={(e) => setPredictedTempInput(e.target.value)}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-2.5 font-mono text-xs font-bold text-slate-900"
              />
              <button
                type="button"
                onClick={handleCheckPrediction}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
              >
                驗證
              </button>
            </div>
            {predictionFeedback ? (
              <div
                className={`mt-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${
                  predictionFeedback.correct ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'
                }`}
              >
                {predictionFeedback.message}
              </div>
            ) : recordedNotice ? (
              <div className="mt-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-900">
                {recordedNotice}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
