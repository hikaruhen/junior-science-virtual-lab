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
  Flame,
  Pause,
  Snowflake,
} from 'lucide-react';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  WATER_FUSION_LATENT_HEAT_CAL_G,
  WATER_VAPORIZATION_LATENT_HEAT_CAL_G,
  evaluateWaterPhaseHeating,
  sampleWaterHeatingCurve,
  type WaterPhaseStage,
} from './m05Engine';

export interface SubExpPhaseChangeObservation {
  massG: number;
  powerCalPerSec: number;
  heatAddedCal: number;
  tempC: number;
  phase: WaterPhaseStage;
  isLatentHeatPlateau: boolean;
  visitedMeltingPlateau: boolean;
  visitedBoilingPlateau: boolean;
  thermalDirection: 'heating' | 'cooling';
}

export interface SubExpPhaseChangeProps {
  playIntent?: PlayIntentState;
  onRequestPlay?: () => void;
  onRequestPause?: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpPhaseChangeObservation) => void;
}

interface MicroWaterMolecule {
  baseRow: number;
  baseCol: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phaseOffset: number;
}

const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);
const PHASE_MASS_OPTIONS: readonly number[] = [10, 20, 50] as const;

const CURVE_W = 420;
const CURVE_H = 190;
const PAD_L = 42;
const PAD_R = 14;
const PAD_T = 16;
const PAD_B = 26;
const PLOT_W = CURVE_W - PAD_L - PAD_R;
const PLOT_H = CURVE_H - PAD_T - PAD_B;

const MICRO_W = 240;
const MICRO_H = 152;
const MOLECULE_COLS = 6;
const MOLECULE_ROWS = 4;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function createMicroMolecules(): MicroWaterMolecule[] {
  const list: MicroWaterMolecule[] = [];
  let seed = 739391;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let r = 0; r < MOLECULE_ROWS; r++) {
    for (let c = 0; c < MOLECULE_COLS; c++) {
      const angle = nextRand() * Math.PI * 2;
      const latticeX = 36 + c * 32 + (r % 2 === 1 ? 10 : 0);
      const latticeY = 82 + r * 16;
      list.push({
        baseRow: r,
        baseCol: c,
        x: latticeX,
        y: latticeY,
        vx: Math.cos(angle),
        vy: Math.sin(angle),
        phaseOffset: nextRand() * Math.PI * 2,
      });
    }
  }
  return list;
}

export function SubExpPhaseChange({
  playIntent = DEFAULT_PLAY_INTENT,
  onRequestPlay,
  onRequestPause,
  onRecordDataPoint,
  onObservationChange,
}: SubExpPhaseChangeProps) {
  // 1. config
  const [massG, setMassG] = useState<number>(10);
  const [powerCalPerSec, setPowerCalPerSec] = useState<number>(280);
  const [thermalDirection, setThermalDirection] = useState<'heating' | 'cooling'>('heating');

  // 2. progress
  const [heatAddedCal, setHeatAddedCal] = useState<number>(0);
  const [visitedMeltingPlateau, setVisitedMeltingPlateau] = useState<boolean>(false);
  const [visitedBoilingPlateau, setVisitedBoilingPlateau] = useState<boolean>(false);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);
  const [animTick, setAnimTick] = useState<number>(0);

  // 3. ephemeral drag on curve
  const curveSvgRef = useRef<SVGSVGElement | null>(null);
  const [draggingCurve, setDraggingCurve] = useState<boolean>(false);

  const prevStepCounterRef = useRef<number>(playIntent.stepCounter);
  const prevResetCounterRef = useRef<number>(playIntent.resetCounter);
  const lastLoggedHeatRef = useRef<number>(-1);
  const hasLoggedBaseRef = useRef<boolean>(false);
  const animClockRef = useRef<number>(0);

  const microCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const moleculesRef = useRef<MicroWaterMolecule[]>(createMicroMolecules());

  const curveData = useMemo(
    () =>
      sampleWaterHeatingCurve({
        massG,
        powerCalPerSec,
        initialTempC: -20,
        targetMaxTempC: 120,
      }),
    [massG, powerCalPerSec],
  );

  const phaseResult = useMemo(
    () =>
      evaluateWaterPhaseHeating({
        massG,
        heatAddedCal,
        initialTempC: -20,
      }),
    [massG, heatAddedCal],
  );

  const maxHeatCal = phaseResult.segmentThresholdsCal.reach120Cal;

  useEffect(() => {
    if (phaseResult.phase === 'melting_plateau') setVisitedMeltingPlateau(true);
    else if (phaseResult.phase === 'boiling_plateau') setVisitedBoilingPlateau(true);
  }, [phaseResult.phase]);

  useEffect(() => {
    if (playIntent.resetCounter > prevResetCounterRef.current) {
      prevResetCounterRef.current = playIntent.resetCounter;
      setMassG(10);
      setPowerCalPerSec(280);
      setThermalDirection('heating');
      setHeatAddedCal(0);
      setVisitedMeltingPlateau(false);
      setVisitedBoilingPlateau(false);
      setRecordedNotice(null);
      lastLoggedHeatRef.current = -1;
      hasLoggedBaseRef.current = false;
      moleculesRef.current = createMicroMolecules();
    } else {
      prevResetCounterRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter]);

  useEffect(() => {
    if (playIntent.stepCounter > prevStepCounterRef.current) {
      const stepsDelta = playIntent.stepCounter - prevStepCounterRef.current;
      prevStepCounterRef.current = playIntent.stepCounter;
      const sign = thermalDirection === 'heating' ? 1 : -1;
      const dtSim = 1.0 * playIntent.speed * stepsDelta;
      setHeatAddedCal((prev) =>
        clamp(Math.round(prev + sign * powerCalPerSec * dtSim), 0, maxHeatCal),
      );
      setAnimTick((n) => n + 1);
    } else {
      prevStepCounterRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed, powerCalPerSec, maxHeatCal, thermalDirection]);

  useEffect(() => {
    if (!playIntent.isPlaying) return;
    let rafId = 0;
    let lastTs: number | null = null;

    const tick = (ts: number) => {
      if (lastTs !== null) {
        const dt = Math.min(0.06, Math.max(0, (ts - lastTs) / 1000));
        const dtSim = dt * playIntent.speed;
        animClockRef.current += dtSim;
        const sign = thermalDirection === 'heating' ? 1 : -1;
        setHeatAddedCal((prev) =>
          clamp(prev + sign * powerCalPerSec * dtSim, 0, maxHeatCal),
        );
        setAnimTick((n) => n + dt * 10);
      }
      lastTs = ts;
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playIntent.isPlaying, playIntent.speed, powerCalPerSec, maxHeatCal, thermalDirection]);

  const paintMicroPhaseCanvas = useCallback(
    (dtAnimSec: number) => {
      const canvas = microCanvasRef.current;
      if (!canvas) return;
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      if (canvas.width !== Math.round(MICRO_W * dpr) || canvas.height !== Math.round(MICRO_H * dpr)) {
        canvas.width = Math.round(MICRO_W * dpr);
        canvas.height = Math.round(MICRO_H * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, MICRO_W, MICRO_H);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, MICRO_W, MICRO_H);

      const liquidLevelY =
        phaseResult.phase === 'solid_ice' || phaseResult.phase === 'melting_plateau'
          ? 70
          : phaseResult.phase === 'liquid_water'
            ? 66
            : phaseResult.phase === 'boiling_plateau'
              ? 70 + phaseResult.gasFraction * 48
              : MICRO_H - 10;

      if (phaseResult.phase !== 'steam_gas') {
        ctx.fillStyle =
          phaseResult.phase === 'solid_ice'
            ? 'rgba(186, 230, 253, 0.45)'
            : 'rgba(125, 211, 252, 0.35)';
        ctx.fillRect(8, liquidLevelY, MICRO_W - 16, MICRO_H - liquidLevelY - 8);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(8, liquidLevelY);
        ctx.lineTo(MICRO_W - 8, liquidLevelY);
        ctx.stroke();
      }

      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(8, 8, MICRO_W - 16, MICRO_H - 16);

      const molecules = moleculesRef.current;
      const solidCount = Math.round(phaseResult.solidFraction * molecules.length);
      const gasCount = Math.round(phaseResult.gasFraction * molecules.length);
      const liquidCount = Math.max(0, molecules.length - solidCount - gasCount);

      for (let i = 0; i < molecules.length; i++) {
        const m = molecules[i];
        const latticeX = 36 + m.baseCol * 32 + (m.baseRow % 2 === 1 ? 10 : 0);
        const latticeY = 82 + m.baseRow * 16;

        let drawX = m.x;
        let drawY = m.y;
        let role: 'solid' | 'liquid' | 'gas' = 'liquid';

        if (i < solidCount) {
          role = 'solid';
          const jitterAmp = Math.max(0.8, 1.8 + (phaseResult.tempC + 20) * 0.04);
          const osc = animClockRef.current * 8 + m.phaseOffset;
          drawX = latticeX + Math.sin(osc) * jitterAmp;
          drawY = latticeY + Math.cos(osc * 1.15) * jitterAmp;
          m.x = latticeX;
          m.y = latticeY;
        } else if (i < solidCount + liquidCount) {
          role = 'liquid';
          const liquidSpeed = 28 + Math.max(0, phaseResult.tempC) * 0.65;
          if (dtAnimSec > 0) {
            m.x += m.vx * liquidSpeed * dtAnimSec;
            m.y += m.vy * liquidSpeed * dtAnimSec;
          }
          const topBound = Math.max(liquidLevelY + 10, 74);
          const botBound = MICRO_H - 16;
          if (m.x < 18) { m.x = 18; m.vx = Math.abs(m.vx); }
          else if (m.x > MICRO_W - 18) { m.x = MICRO_W - 18; m.vx = -Math.abs(m.vx); }
          if (m.y < topBound || m.y > botBound) {
            if (dtAnimSec === 0) {
              const spanY = Math.max(8, botBound - topBound);
              const frac = (Math.sin(m.phaseOffset * 3.7 + i * 1.9) * 0.5 + 0.5);
              m.y = topBound + frac * spanY;
              m.x = 24 + (((i * 47 + Math.round(m.phaseOffset * 23)) % (MICRO_W - 48)));
            } else if (m.y < topBound) {
              m.y = topBound;
              m.vy = Math.abs(m.vy);
            } else {
              m.y = botBound;
              m.vy = -Math.abs(m.vy);
            }
          }
          drawX = m.x;
          drawY = m.y;
        } else {
          role = 'gas';
          const gasSpeed = 95 + Math.max(0, phaseResult.tempC - 100) * 1.8;
          if (dtAnimSec > 0) {
            m.x += m.vx * gasSpeed * dtAnimSec;
            m.y += m.vy * gasSpeed * dtAnimSec;
          }
          const topBound = 32;
          const botBound =
            phaseResult.phase === 'steam_gas' ? MICRO_H - 16 : Math.max(46, liquidLevelY - 10);
          if (m.x < 18) { m.x = 18; m.vx = Math.abs(m.vx); }
          else if (m.x > MICRO_W - 18) { m.x = MICRO_W - 18; m.vx = -Math.abs(m.vx); }
          if (m.y < topBound || m.y > botBound) {
            if (dtAnimSec === 0) {
              const spanY = Math.max(10, botBound - topBound);
              const frac = (Math.cos(m.phaseOffset * 2.9 + i * 2.3) * 0.5 + 0.5);
              m.y = topBound + frac * spanY;
              m.x = 24 + (((i * 53 + Math.round(m.phaseOffset * 31)) % (MICRO_W - 48)));
            } else if (m.y < topBound) {
              m.y = topBound;
              m.vy = Math.abs(m.vy);
            } else {
              m.y = botBound;
              m.vy = -Math.abs(m.vy);
            }
          }
          drawX = m.x;
          drawY = m.y;
        }

        // 晶格氫鍵虛線（固態）
        if (role === 'solid' && m.baseCol < MOLECULE_COLS - 1 && i + 1 < solidCount) {
          const nextX = 36 + (m.baseCol + 1) * 32 + (m.baseRow % 2 === 1 ? 10 : 0);
          ctx.strokeStyle = 'rgba(14, 165, 233, 0.45)';
          ctx.setLineDash([3, 2]);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(drawX, drawY);
          ctx.lineTo(nextX, latticeY);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // 3D 立體水分子球體（氧球 radialGradient ＋ 104.5° 雙氫原子高光）
        const baseColor = role === 'solid' ? '#0284c7' : role === 'liquid' ? '#0d9488' : '#ea580c';
        const darkColor = role === 'solid' ? '#075985' : role === 'liquid' ? '#115e59' : '#9a3412';
        const oxyGrad = ctx.createRadialGradient(drawX - 2, drawY - 2, 1, drawX, drawY, 5.8);
        oxyGrad.addColorStop(0, '#ffffff');
        oxyGrad.addColorStop(0.35, baseColor);
        oxyGrad.addColorStop(1, darkColor);
        ctx.fillStyle = oxyGrad;
        ctx.beginPath();
        ctx.arc(drawX, drawY, 5.6, 0, Math.PI * 2);
        ctx.fill();

        for (const hdx of [-4.4, 4.4]) {
          const hx = drawX + hdx;
          const hy = drawY - 3.6;
          const hGrad = ctx.createRadialGradient(hx - 0.8, hy - 0.8, 0.4, hx, hy, 2.5);
          hGrad.addColorStop(0, '#ffffff');
          hGrad.addColorStop(0.7, '#e2e8f0');
          hGrad.addColorStop(1, '#64748b');
          ctx.fillStyle = hGrad;
          ctx.beginPath();
          ctx.arc(hx, hy, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.fillStyle = '#0f172a';
      ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
      const desc =
        phaseResult.phase === 'solid_ice'
          ? '規則晶格 · 原地震動'
          : phaseResult.phase === 'melting_plateau'
            ? '晶格崩解 · 固液共存滑動'
            : phaseResult.phase === 'liquid_water'
              ? '緊密滑動 · 動能隨溫升高'
              : phaseResult.phase === 'boiling_plateau'
                ? '斷鍵逸散 · 液氣共存沸騰'
                : '高速自由碰撞 · 氣態水蒸氣';
      ctx.fillText(desc, 14, 22);
    },
    [phaseResult.phase, phaseResult.solidFraction, phaseResult.gasFraction, phaseResult.tempC],
  );

  useEffect(() => {
    paintMicroPhaseCanvas(playIntent.isPlaying ? 0.016 * playIntent.speed : 0);
  }, [paintMicroPhaseCanvas, playIntent.isPlaying, playIntent.speed, heatAddedCal]);

  const emitPhaseDataPoint = useCallback(
    (heatCal: number, tempVal: number, stageLabel: string, tag: string) => {
      if (!onRecordDataPoint) return;
      onRecordDataPoint({
        id: `m05-phase-${tag}-${Math.round(heatCal)}-${Date.now().toString(36)}`,
        t: Number((heatCal / powerCalPerSec).toFixed(2)),
        series: {
          水樣本溫度: physicalValue(Number(tempVal.toFixed(2)), { unit: '°C', precision: 2 }),
        },
        note: `${massG}g 水樣本 (${stageLabel} · H=${Math.round(heatCal)} cal)`,
      });
    },
    [onRecordDataPoint, powerCalPerSec, massG],
  );

  useEffect(() => {
    if (!onRecordDataPoint || heatAddedCal <= 0) return;
    if (!hasLoggedBaseRef.current) {
      hasLoggedBaseRef.current = true;
      emitPhaseDataPoint(0, -20, '固態（冰）', 'base');
      lastLoggedHeatRef.current = 0;
    }
    const minStepHeat = Math.max(100, Math.round(maxHeatCal / 24));
    if (Math.abs(heatAddedCal - lastLoggedHeatRef.current) >= minStepHeat) {
      lastLoggedHeatRef.current = heatAddedCal;
      emitPhaseDataPoint(heatAddedCal, phaseResult.tempC, phaseResult.phaseLabelZh, 'auto');
    }
  }, [heatAddedCal, maxHeatCal, phaseResult.tempC, phaseResult.phaseLabelZh, onRecordDataPoint, emitPhaseDataPoint]);

  useEffect(() => {
    onObservationChange?.({
      massG,
      powerCalPerSec,
      heatAddedCal,
      tempC: phaseResult.tempC,
      phase: phaseResult.phase,
      isLatentHeatPlateau: phaseResult.isLatentHeatPlateau,
      visitedMeltingPlateau,
      visitedBoilingPlateau,
      thermalDirection,
    });
  }, [
    massG,
    powerCalPerSec,
    heatAddedCal,
    phaseResult.tempC,
    phaseResult.phase,
    phaseResult.isLatentHeatPlateau,
    visitedMeltingPlateau,
    visitedBoilingPlateau,
    thermalDirection,
    onObservationChange,
  ]);

  const handleJumpStage = (stage: WaterPhaseStage) => {
    const t = phaseResult.segmentThresholdsCal;
    let targetHeat = 0;
    if (stage === 'solid_ice') targetHeat = Math.round(t.startMeltCal * 0.4);
    else if (stage === 'melting_plateau') targetHeat = Math.round((t.startMeltCal + t.endMeltCal) / 2);
    else if (stage === 'liquid_water') targetHeat = Math.round((t.endMeltCal + t.startBoilCal) / 2);
    else if (stage === 'boiling_plateau') targetHeat = Math.round((t.startBoilCal + t.endBoilCal) / 2);
    else targetHeat = Math.round((t.endBoilCal + t.reach120Cal) / 2);
    setHeatAddedCal(targetHeat);
  };

  // 直接拖曳相變曲線上的發光點
  const updateHeatFromCurveClientX = (clientX: number) => {
    const svg = curveSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const svgX = ((clientX - rect.left) / Math.max(1, rect.width)) * CURVE_W;
    const frac = clamp((svgX - PAD_L) / PLOT_W, 0, 1);
    setHeatAddedCal(Math.round(frac * maxHeatCal));
  };

  const handleCurvePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDraggingCurve(true);
    updateHeatFromCurveClientX(e.clientX);
  };

  const handleCurvePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingCurve) return;
    updateHeatFromCurveClientX(e.clientX);
  };

  const handleCurvePointerUp = () => {
    setDraggingCurve(false);
  };

  const xToPx = (h: number) => PAD_L + (maxHeatCal > 0 ? (h / maxHeatCal) * PLOT_W : 0);
  const yToPx = (temp: number) => PAD_T + PLOT_H - ((temp - -25) / (125 - -25)) * PLOT_H;

  const fullCurvePath = curveData.points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xToPx(pt.heatAddedCal).toFixed(1)} ${yToPx(pt.tempC).toFixed(1)}`)
    .join(' ');

  const progressPoints = useMemo(() => {
    const base = curveData.points.filter((pt) => pt.heatAddedCal <= heatAddedCal);
    base.push({
      heatAddedCal,
      timeSec: heatAddedCal / powerCalPerSec,
      tempC: phaseResult.tempC,
      phase: phaseResult.phase,
      solidFraction: phaseResult.solidFraction,
      liquidFraction: phaseResult.liquidFraction,
      gasFraction: phaseResult.gasFraction,
    });
    return base;
  }, [curveData.points, heatAddedCal, powerCalPerSec, phaseResult]);

  const progressCurvePath = progressPoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xToPx(pt.heatAddedCal).toFixed(1)} ${yToPx(pt.tempC).toFixed(1)}`)
    .join(' ');

  const tempFormatted = formatPhysicalState(phaseResult.tempState);
  const thresholds = phaseResult.segmentThresholdsCal;

  // 巨觀燒杯液面與冰塊大小計算
  const waterHeightPx = Math.round(phaseResult.liquidFraction * 86);
  const iceScale = Math.sqrt(Math.max(0, phaseResult.solidFraction));
  const isHeatingActive = playIntent.isPlaying && thermalDirection === 'heating';
  const isCoolingActive = playIntent.isPlaying && thermalDirection === 'cooling';

  return (
    <div
      data-testid="m05-sub3-phase-change"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-y-auto lg:overflow-hidden"
    >
      {/* 頂部雙向溫控與階段快速定位列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="m05-phase-btn-heat"
            aria-pressed={isHeatingActive}
            onClick={() => {
              setThermalDirection('heating');
              onRequestPlay?.();
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl px-3 text-xs font-extrabold transition-colors ${
              isHeatingActive
                ? 'bg-orange-600 text-white shadow-sm'
                : 'border border-orange-300 bg-orange-50 text-orange-950 hover:bg-orange-100'
            }`}
          >
            <Flame className="h-4 w-4" aria-hidden="true" />
            <span>加熱吸熱</span>
          </button>
          <button
            type="button"
            data-testid="m05-phase-btn-cool"
            aria-pressed={isCoolingActive}
            onClick={() => {
              setThermalDirection('cooling');
              onRequestPlay?.();
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl px-3 text-xs font-extrabold transition-colors ${
              isCoolingActive
                ? 'bg-sky-600 text-white shadow-sm'
                : 'border border-sky-300 bg-sky-50 text-sky-950 hover:bg-sky-100'
            }`}
          >
            <Snowflake className="h-4 w-4" aria-hidden="true" />
            <span>冷卻放熱</span>
          </button>
          <button
            type="button"
            data-testid="m05-phase-btn-pause"
            onClick={() => onRequestPause?.()}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            <span>暫停</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {([
            { id: 'solid_ice' as const, label: '-12° 冰' },
            { id: 'melting_plateau' as const, label: '0° 熔化' },
            { id: 'liquid_water' as const, label: '50° 水' },
            { id: 'boiling_plateau' as const, label: '100° 汽化' },
            { id: 'steam_gas' as const, label: '110° 蒸氣' },
          ] as const).map((btn) => (
            <button
              key={btn.id}
              type="button"
              data-testid={`m05-phase-jump-${btn.id}`}
              aria-pressed={phaseResult.phase === btn.id}
              onClick={() => handleJumpStage(btn.id)}
              className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-xs font-bold ${
                phaseResult.phase === btn.id
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {btn.label}
            </button>
          ))}
          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="m05-sub3-record-btn"
              onClick={() => {
                emitPhaseDataPoint(heatAddedCal, phaseResult.tempC, phaseResult.phaseLabelZh, 'manual');
                setRecordedNotice(`已記錄 H=${Math.round(heatAddedCal)} cal`);
              }}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-700 px-2.5 text-xs font-bold text-white hover:bg-emerald-800"
            >
              <ClipboardPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>記錄</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 三聯動主工作區：左 5 欄巨觀燒杯 ＋ 右 7 欄可拖曳相變曲線＆微觀晶格 */}
      <div
        data-testid="m05-phase-curve-section"
        className="grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-visible lg:grid-cols-12 lg:overflow-hidden"
      >
        {/* 左側：巨觀三態燒杯與加熱／冷凍盤 */}
        <div className="flex min-h-[300px] flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm lg:col-span-5 lg:min-h-0">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50/90 px-3 py-1">
            <span
              data-testid="m05-phase-temp-badge"
              className="font-mono text-lg font-extrabold text-slate-900 tabular-nums"
            >
              {tempFormatted.text}
            </span>
            <span
              data-testid="m05-phase-stage-badge"
              className={`rounded-full border px-2 py-0.5 text-xs font-bold ${
                phaseResult.isLatentHeatPlateau
                  ? 'border-amber-400 bg-amber-50 text-amber-950'
                  : 'border-teal-300 bg-teal-50 text-teal-900'
              }`}
            >
              {thermalDirection === 'cooling' && phaseResult.phase === 'melting_plateau'
                ? '固液共存（0 °C 凝固潛熱平台）'
                : thermalDirection === 'cooling' && phaseResult.phase === 'boiling_plateau'
                  ? '液氣共存（100 °C 凝結潛熱平台）'
                  : phaseResult.phaseLabelZh}
            </span>
          </div>

          <div className="flex flex-1 min-h-0 items-center justify-center bg-gradient-to-b from-slate-50/80 to-slate-100/70 p-2">
            <svg
              viewBox="0 0 280 270"
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full select-none"
              role="img"
              aria-label="水的三態巨觀燒杯實驗裝置"
            >
              <defs>
                <linearGradient id="m05-p3-bench" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#e2e8f0" />
                  <stop offset="100%" stopColor="#94a3b8" />
                </linearGradient>
                <linearGradient id="m05-p3-glass" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.6" />
                  <stop offset="18%" stopColor="#ffffff" stopOpacity="0.12" />
                  <stop offset="85%" stopColor="#ffffff" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.5" />
                </linearGradient>
                <linearGradient id="m05-p3-ice" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="40%" stopColor="#bae6fd" />
                  <stop offset="100%" stopColor="#38bdf8" />
                </linearGradient>
                <radialGradient id="m05-p3-steam" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
                  <stop offset="60%" stopColor="#fed7aa" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#fb923c" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* 實驗桌 */}
              <rect x="0" y="242" width="280" height="28" fill="url(#m05-p3-bench)" />
              <line x1="0" y1="242" x2="280" y2="242" stroke="#64748b" strokeWidth="1.8" />
              <ellipse cx="140" cy="246" rx="74" ry="5" fill="#0f172a" fillOpacity="0.15" />

              {/* 透明玻璃蒸氣集氣罩 */}
              <path
                d="M 76 92 L 76 34 Q 76 16 96 16 L 184 16 Q 204 16 204 34 L 204 92"
                fill={phaseResult.gasFraction > 0 ? 'rgba(251, 146, 60, 0.1)' : 'url(#m05-p3-glass)'}
                stroke="#64748b"
                strokeWidth="1.6"
              />
              <path d="M 84 86 L 84 36 Q 84 24 96 24" fill="none" stroke="#ffffff" strokeWidth="3" strokeOpacity="0.65" strokeLinecap="round" />

              {/* 柔霧水蒸氣雲 */}
              {phaseResult.gasFraction > 0.02 ? (
                <g opacity={Math.min(0.95, 0.3 + phaseResult.gasFraction * 0.7)}>
                  {[0, 1, 2, 3, 4, 5].map((idx) => {
                    const y = 84 - ((animTick * 12 + idx * 14) % 58);
                    const x = 98 + (idx % 3) * 40 + Math.sin(animTick + idx) * 6;
                    return (
                      <circle
                        key={idx}
                        cx={x}
                        cy={y}
                        r={phaseResult.phase === 'steam_gas' ? 14 : 10}
                        fill="url(#m05-p3-steam)"
                      />
                    );
                  })}
                </g>
              ) : null}

              {/* 液態水層與 3D 橢圓液面 */}
              {waterHeightPx > 0 ? (
                <g>
                  <rect
                    x="81"
                    y={196 - waterHeightPx}
                    width="118"
                    height={waterHeightPx}
                    rx="4"
                    fill={phaseResult.tempC >= 80 ? '#7dd3fc' : '#bae6fd'}
                    fillOpacity="0.88"
                  />
                  <ellipse cx="140" cy={196 - waterHeightPx} rx="59" ry="4" fill="#ffffff" fillOpacity="0.5" />
                </g>
              ) : null}

              {/* 多面折射結晶冰塊（隨固態比例縮放漂浮） */}
              {iceScale > 0.05 ? (
                <g
                  transform={`translate(140, ${
                    waterHeightPx > 14 ? 196 - waterHeightPx + 6 : 164
                  }) scale(${iceScale})`}
                >
                  <polygon points="-36,-16 -12,-24 2,-10 -8,14 -34,8" fill="url(#m05-p3-ice)" stroke="#0284c7" strokeWidth="1.6" strokeLinejoin="round" />
                  <polygon points="4,-20 34,-12 38,12 10,16 -2,-4" fill="url(#m05-p3-ice)" stroke="#0284c7" strokeWidth="1.6" strokeLinejoin="round" />
                  <polygon points="-16,-2 12,-8 22,16 -6,22 -22,10" fill="#e0f2fe" fillOpacity="0.92" stroke="#0369a1" strokeWidth="1.5" strokeLinejoin="round" />
                  <line x1="-26" y1="-12" x2="-14" y2="-16" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" opacity="0.85" />
                  <line x1="12" y1="-12" x2="26" y2="-8" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
                </g>
              ) : null}

              {/* 沸騰翻滾氣泡 */}
              {phaseResult.phase === 'boiling_plateau' ? (
                <g>
                  {[0, 1, 2, 3, 4, 5].map((idx) => {
                    const lift = (animTick * 24 + idx * 15) % Math.max(16, waterHeightPx);
                    return (
                      <circle
                        key={idx}
                        cx={94 + idx * 18}
                        cy={192 - lift}
                        r={3.2 + (idx % 3)}
                        fill="#ffffff"
                        fillOpacity="0.85"
                        stroke="#0284c7"
                        strokeWidth="1.1"
                      />
                    );
                  })}
                </g>
              ) : null}

              {/* 玻璃燒杯本體＋高光＋刻度線 */}
              <path
                d="M 74 92 L 78 96 L 78 192 Q 78 198 86 198 L 194 198 Q 202 198 202 192 L 202 96 L 206 92"
                fill="url(#m05-p3-glass)"
                stroke="#334155"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <rect x="85" y="100" width="6" height="90" rx="3" fill="#ffffff" fillOpacity="0.45" pointerEvents="none" />
              {/* 低於 0°C 時燒杯外壁結霜晶體 */}
              {phaseResult.tempC < 0 ? (
                <g opacity="0.7" stroke="#7dd3fc" strokeWidth="1.4" strokeLinecap="round">
                  <path d="M 80 140 L 88 140 M 84 136 L 84 144" />
                  <path d="M 192 158 L 200 158 M 196 154 L 196 162" />
                  <path d="M 80 174 L 88 174 M 84 170 L 84 178" />
                </g>
              ) : null}

              {/* 精密玻璃溫度計 */}
              <g transform="translate(186, 52)">
                <rect x="-4.5" y="0" width="9" height="126" rx="4.5" fill="#ffffff" stroke="#334155" strokeWidth="1.4" />
                {[18, 42, 66, 90].map((ty) => (
                  <line key={ty} x1="-4.5" y1={ty} x2="-1" y2={ty} stroke="#64748b" strokeWidth="0.9" />
                ))}
                <rect
                  x="-2"
                  y={118 - clamp(((phaseResult.tempC + 20) / 140) * 106, 6, 106)}
                  width="4"
                  height={clamp(((phaseResult.tempC + 20) / 140) * 106, 6, 106)}
                  rx="2"
                  fill="#e11d48"
                />
                <circle cx="0" cy="126" r="6.5" fill="#e11d48" stroke="#334155" strokeWidth="1.3" />
                <circle cx="-1.8" cy="124" r="1.8" fill="#fda4af" />
              </g>

              {/* 底部雙向溫控盤（加熱發紅線圈 vs 冷凍結霜製冷片） */}
              <rect x="70" y="200" width="140" height="12" rx="4" fill={isCoolingActive ? '#0284c7' : isHeatingActive ? '#ea580c' : '#475569'} stroke="#1e293b" strokeWidth="1.2" />
              <rect x="92" y="214" width="96" height="28" rx="6" fill="#334155" stroke="#1e293b" strokeWidth="1.2" />
              {isHeatingActive ? (
                <g transform="translate(140, 214)">
                  <path d="M -22 0 Q -22 -14 -14 -19 Q -6 -14 -6 0 Z" fill="#f97316" />
                  <path d="M -8 0 Q -8 -18 0 -24 Q 8 -18 8 0 Z" fill="#fde047" />
                  <path d="M 6 0 Q 6 -14 14 -19 Q 22 -14 22 0 Z" fill="#f97316" />
                </g>
              ) : isCoolingActive ? (
                <g stroke="#7dd3fc" strokeWidth="1.8" strokeLinecap="round">
                  <line x1="108" y1="228" x2="172" y2="228" strokeDasharray="5 4" />
                  <circle cx="140" cy="228" r="5" fill="#38bdf8" />
                </g>
              ) : (
                <circle cx="140" cy="228" r="4" fill="#94a3b8" />
              )}

              {/* 三態比例精簡數字條 */}
              <text x="140" y="261" textAnchor="middle" className="fill-slate-800 font-mono text-[11px] font-bold">
                固 {Math.round(phaseResult.solidFraction * 100)}% · 液 {Math.round(phaseResult.liquidFraction * 100)}% · 氣 {Math.round(phaseResult.gasFraction * 100)}%
              </text>
            </svg>
          </div>

          {/* 質量選擇與熱量讀數 */}
          <div className="shrink-0 flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-1.5">
            <span className="font-mono text-xs font-extrabold text-teal-800">
              H = {Math.round(heatAddedCal)} / {Math.round(maxHeatCal)} cal
            </span>
            <div className="flex items-center gap-1">
              {PHASE_MASS_OPTIONS.map((mOpt) => (
                <button
                  key={mOpt}
                  type="button"
                  data-testid={`m05-phase-mass-${mOpt}`}
                  aria-pressed={massG === mOpt}
                  onClick={() => {
                    setMassG(mOpt);
                    setHeatAddedCal(0);
                    lastLoggedHeatRef.current = -1;
                    hasLoggedBaseRef.current = false;
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                    massG === mOpt ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  {mOpt}g
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 右側：可直接拖曳的相變曲線（上）＋ 微觀分子排列（下） */}
        <div className="flex min-h-0 flex-col gap-1.5 overflow-hidden lg:col-span-7">
          {/* 相變曲線互動畫布 */}
          <div className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="mb-1 flex items-center justify-between gap-2 text-xs font-bold text-slate-800">
              <span className="font-mono">T-H 相變曲線（-20°C ↔ 120°C）</span>
              {recordedNotice ? (
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                  {recordedNotice}
                </span>
              ) : null}
            </div>
            <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50/60 p-1">
              <svg
                ref={curveSvgRef}
                viewBox={`0 0 ${CURVE_W} ${CURVE_H}`}
                preserveAspectRatio="xMidYMid meet"
                onPointerDown={handleCurvePointerDown}
                onPointerMove={handleCurvePointerMove}
                onPointerUp={handleCurvePointerUp}
                onPointerLeave={handleCurvePointerUp}
                className="h-full w-full max-h-full cursor-ew-resize select-none touch-none"
                role="img"
                aria-label="可拖曳探索之水三態溫度熱量相變曲線圖"
              >
                {[-20, 0, 50, 100, 120].map((tMark) => (
                  <g key={tMark}>
                    <line
                      x1={PAD_L}
                      y1={yToPx(tMark)}
                      x2={CURVE_W - PAD_R}
                      y2={yToPx(tMark)}
                      stroke={tMark === 0 || tMark === 100 ? '#94a3b8' : '#e2e8f0'}
                      strokeWidth={tMark === 0 || tMark === 100 ? 1.2 : 1}
                      strokeDasharray={tMark === 0 || tMark === 100 ? '4 3' : undefined}
                    />
                    <text x={PAD_L - 6} y={yToPx(tMark) + 3.5} textAnchor="end" fontSize="9.5" fontFamily="ui-monospace, monospace" fontWeight="700" fill="#334155">
                      {tMark}°
                    </text>
                  </g>
                ))}
                <rect
                  x={xToPx(thresholds.startMeltCal)}
                  y={yToPx(0) - 9}
                  width={Math.max(4, xToPx(thresholds.endMeltCal) - xToPx(thresholds.startMeltCal))}
                  height={18}
                  rx={4}
                  fill={phaseResult.phase === 'melting_plateau' ? 'rgba(14, 165, 233, 0.3)' : 'rgba(14, 165, 233, 0.12)'}
                  stroke="#0284c7"
                  strokeWidth={phaseResult.phase === 'melting_plateau' ? 1.8 : 0.8}
                />
                <text x={(xToPx(thresholds.startMeltCal) + xToPx(thresholds.endMeltCal)) / 2 + 46} y={yToPx(0) + 19} textAnchor="middle" fontSize="9" fontWeight="700" fill="#0369a1">
                  0°C 熔化 {WATER_FUSION_LATENT_HEAT_CAL_G} cal/g
                </text>
                <rect
                  x={xToPx(thresholds.startBoilCal)}
                  y={yToPx(100) - 9}
                  width={Math.max(4, xToPx(thresholds.endBoilCal) - xToPx(thresholds.startBoilCal))}
                  height={18}
                  rx={4}
                  fill={phaseResult.phase === 'boiling_plateau' ? 'rgba(245, 158, 11, 0.34)' : 'rgba(245, 158, 11, 0.14)'}
                  stroke="#d97706"
                  strokeWidth={phaseResult.phase === 'boiling_plateau' ? 1.8 : 0.8}
                />
                <text x={(xToPx(thresholds.startBoilCal) + xToPx(thresholds.endBoilCal)) / 2} y={yToPx(100) - 12} textAnchor="middle" fontSize="9" fontWeight="700" fill="#b45309">
                  100°C 汽化 {WATER_VAPORIZATION_LATENT_HEAT_CAL_G} cal/g
                </text>

                <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={CURVE_H - PAD_B} stroke="#475569" strokeWidth={1.5} />
                <line x1={PAD_L} y1={CURVE_H - PAD_B} x2={CURVE_W - PAD_R} y2={CURVE_H - PAD_B} stroke="#475569" strokeWidth={1.5} />
                <path d={fullCurvePath} fill="none" stroke="#94a3b8" strokeWidth={1.8} strokeDasharray="4 4" />
                <path d={progressCurvePath} fill="none" stroke="#0f766e" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                <line x1={xToPx(heatAddedCal)} y1={yToPx(phaseResult.tempC)} x2={xToPx(heatAddedCal)} y2={CURVE_H - PAD_B} stroke="#0f766e" strokeWidth={1.2} strokeDasharray="3 2" />
                <circle cx={xToPx(heatAddedCal)} cy={yToPx(phaseResult.tempC)} r={7} fill={phaseResult.isLatentHeatPlateau ? '#d97706' : '#0f766e'} stroke="#ffffff" strokeWidth={2.2} />
                <text x={(PAD_L + CURVE_W - PAD_R) / 2} y={CURVE_H - 6} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#334155">
                  累積熱量 H (0 → {Math.round(maxHeatCal)} cal)
                </text>
              </svg>
            </div>
          </div>

          {/* 微觀水分子排列與潛熱說明 */}
          <div className="shrink-0 grid grid-cols-1 items-center gap-2 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm sm:grid-cols-12">
            <div className="sm:col-span-6">
              <canvas
                ref={microCanvasRef}
                data-testid="m05-phase-micro-canvas"
                className="w-full rounded-xl border border-slate-200 bg-slate-50"
                style={{ aspectRatio: `${MICRO_W} / ${MICRO_H}` }}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-6">
              <div
                data-testid="m05-plateau-reason-banner"
                className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
                  phaseResult.isLatentHeatPlateau
                    ? 'border-amber-300 bg-amber-50 text-amber-950'
                    : 'border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                {phaseResult.phase === 'melting_plateau'
                  ? thermalDirection === 'cooling'
                    ? '0°C 凝固平台 · 晶格重組'
                    : '0°C 熔化平台 · 晶格崩解'
                  : phaseResult.phase === 'boiling_plateau'
                    ? thermalDirection === 'cooling'
                      ? '100°C 凝結平台 · 分子聚攏'
                      : '100°C 汽化平台 · 斷鍵逸散'
                    : '顯熱變化 · 動能隨溫改變'}
              </div>
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                <span className="shrink-0">熱量微調</span>
                <input
                  type="range"
                  data-testid="m05-phase-heat-slider"
                  min={0}
                  max={Math.round(maxHeatCal)}
                  step={Math.max(10, Math.round(maxHeatCal / 148))}
                  value={Math.min(Math.round(maxHeatCal), Math.round(heatAddedCal))}
                  onChange={(e) => setHeatAddedCal(Number(e.target.value))}
                  aria-label="水的三態累積輸入熱量 (cal)"
                  className="h-11 flex-1 cursor-pointer accent-teal-700"
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
