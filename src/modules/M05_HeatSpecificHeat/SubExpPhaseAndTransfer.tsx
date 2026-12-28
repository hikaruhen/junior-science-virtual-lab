/**
 * @deprecated 2026-12-24 已拆分為 SubExpPhaseChange.tsx 與 SubExpHeatTransfer.tsx。
 * 本檔目前全專案零引用；因本機尚未初始化 Git，暫留作為歷史備份（詳見 docs/reviews/REVIEW-M05.md）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  ClipboardPlus,
  Flame,
  Snowflake,
  Sun,
  Thermometer,
  Waves,
} from 'lucide-react';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  CONDUCTION_MATERIALS,
  RADIATION_SURFACES,
  WATER_FUSION_LATENT_HEAT_CAL_G,
  WATER_VAPORIZATION_LATENT_HEAT_CAL_G,
  computeConductionRodProfile,
  computeConvectionCycle,
  computeRadiationTransfer,
  evaluateWaterPhaseHeating,
  sampleWaterHeatingCurve,
  type ConductionMaterialId,
  type ConvectionHeaterPosition,
  type RadiationDirection,
  type RadiationSurfaceId,
  type WaterPhaseStage,
} from './m05Engine';

export type HeatTransferTabId = 'conduction' | 'convection' | 'radiation';

export interface SubExpPhaseAndTransferObservation {
  massG: number;
  powerCalPerSec: number;
  heatAddedCal: number;
  tempC: number;
  phase: WaterPhaseStage;
  isLatentHeatPlateau: boolean;
  visitedMeltingPlateau: boolean;
  visitedBoilingPlateau: boolean;
  activeTransferTab: HeatTransferTabId;
  conductionMaterialId: ConductionMaterialId;
  convectionHeaterPosition: ConvectionHeaterPosition;
  radiationDirection: RadiationDirection;
  transferElapsedSec: number;
  visitedTransferTabs: {
    conduction: boolean;
    convection: boolean;
    radiation: boolean;
  };
}

export interface SubExpPhaseAndTransferProps {
  playIntent?: PlayIntentState;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpPhaseAndTransferObservation) => void;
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
const PHASE_POWER_OPTIONS: readonly number[] = [100, 200, 400] as const;
const CONDUCTION_IDS: readonly ConductionMaterialId[] = [
  'copper',
  'aluminum',
  'iron',
  'glass',
] as const;
const RADIATION_IDS: readonly RadiationSurfaceId[] = [
  'black_matte',
  'white_matte',
  'silver_polished',
] as const;
const MAX_TRANSFER_SEC = 60;
const DEFAULT_TRANSFER_SEC = 20;

const CURVE_W = 460;
const CURVE_H = 196;
const PAD_L = 44;
const PAD_R = 16;
const PAD_T = 16;
const PAD_B = 28;
const PLOT_W = CURVE_W - PAD_L - PAD_R;
const PLOT_H = CURVE_H - PAD_T - PAD_B;

const MICRO_W = 240;
const MICRO_H = 172;
const MOLECULE_COLS = 6;
const MOLECULE_ROWS = 4;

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
      const latticeY = 92 + r * 18;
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

function tempToThermalHex(tempC: number): string {
  const ratio = Math.min(1, Math.max(0, (tempC - 25) / 75));
  const r = Math.round(59 + ratio * (225 - 59));
  const g = Math.round(130 + (1 - Math.abs(ratio - 0.45) * 1.4) * 55 - ratio * 65);
  const b = Math.round(246 - ratio * (246 - 45));
  return `rgb(${r}, ${Math.max(40, Math.min(220, g))}, ${b})`;
}

export function SubExpPhaseAndTransfer({
  playIntent = DEFAULT_PLAY_INTENT,
  onRecordDataPoint,
  onObservationChange,
}: SubExpPhaseAndTransferProps) {
  // 1. config：區塊 A 三態相變參數 & 區塊 B 熱傳播參數
  const [massG, setMassG] = useState<number>(10);
  const [powerCalPerSec, setPowerCalPerSec] = useState<number>(200);
  const [activeTransferTab, setActiveTransferTab] =
    useState<HeatTransferTabId>('conduction');
  const [conductionMaterialId, setConductionMaterialId] =
    useState<ConductionMaterialId>('copper');
  const [convectionHeaterPos, setConvectionHeaterPos] =
    useState<ConvectionHeaterPosition>('bottom');
  const [radiationDirection, setRadiationDirection] =
    useState<RadiationDirection>('absorbing');

  // 2. progress：累積輸入熱量 H、觀察時刻、曾造訪過之平台與熱傳播模式
  const [heatAddedCal, setHeatAddedCal] = useState<number>(0);
  const [transferElapsedSec, setTransferElapsedSec] =
    useState<number>(DEFAULT_TRANSFER_SEC);
  const [visitedMeltingPlateau, setVisitedMeltingPlateau] = useState<boolean>(false);
  const [visitedBoilingPlateau, setVisitedBoilingPlateau] = useState<boolean>(false);
  const [visitedTransferTabs, setVisitedTransferTabs] = useState<{
    conduction: boolean;
    convection: boolean;
    radiation: boolean;
  }>({
    conduction: true,
    convection: false,
    radiation: false,
  });
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'phase' | 'transfer'>('phase');

  const prevStepCounterRef = useRef<number>(playIntent.stepCounter);
  const prevResetCounterRef = useRef<number>(playIntent.resetCounter);
  const lastLoggedHeatRef = useRef<number>(-1);
  const hasLoggedBaseRef = useRef<boolean>(false);
  const animClockRef = useRef<number>(0);

  const microCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const moleculesRef = useRef<MicroWaterMolecule[]>(createMicroMolecules());

  // 3. 純物理模型計算：區塊 A 水三態相變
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

  // 區塊 B 純物理計算：傳導 / 對流 / 輻射
  const conductionResult = useMemo(
    () =>
      computeConductionRodProfile({
        materialId: conductionMaterialId,
        sourceTempC: 100,
        ambientTempC: 25,
        rodLengthCm: 20,
        elapsedTimeSec: transferElapsedSec,
        sampleCount: 11,
      }),
    [conductionMaterialId, transferElapsedSec],
  );

  const conductionComparison = useMemo(
    () =>
      CONDUCTION_IDS.map((id) =>
        computeConductionRodProfile({
          materialId: id,
          sourceTempC: 100,
          ambientTempC: 25,
          rodLengthCm: 20,
          elapsedTimeSec: transferElapsedSec,
          sampleCount: 11,
        }),
      ),
    [transferElapsedSec],
  );

  const convectionResult = useMemo(
    () =>
      computeConvectionCycle({
        heaterPowerCalPerSec: 40,
        heaterPosition: convectionHeaterPos,
        waterMassG: 200,
        initialTempC: 25,
        elapsedTimeSec: transferElapsedSec,
      }),
    [convectionHeaterPos, transferElapsedSec],
  );

  const radiationResults = useMemo(() => {
    const initT = radiationDirection === 'absorbing' ? 25 : 80;
    const refT = radiationDirection === 'absorbing' ? 80 : 25;
    return RADIATION_IDS.map((surfaceId) =>
      computeRadiationTransfer({
        surfaceId,
        direction: radiationDirection,
        massG: 100,
        initialTempC: initT,
        referenceTempC: refT,
        elapsedTimeSec: transferElapsedSec,
      }),
    );
  }, [radiationDirection, transferElapsedSec]);

  // 追蹤是否已親手觀察 0°C 與 100°C 潛熱平台
  useEffect(() => {
    if (phaseResult.phase === 'melting_plateau') {
      setVisitedMeltingPlateau(true);
    } else if (phaseResult.phase === 'boiling_plateau') {
      setVisitedBoilingPlateau(true);
    }
  }, [phaseResult.phase]);

  // 監聽外部 resetCounter
  useEffect(() => {
    if (playIntent.resetCounter > prevResetCounterRef.current) {
      prevResetCounterRef.current = playIntent.resetCounter;
      setMassG(10);
      setPowerCalPerSec(200);
      setHeatAddedCal(0);
      setTransferElapsedSec(DEFAULT_TRANSFER_SEC);
      setActiveTransferTab('conduction');
      setConductionMaterialId('copper');
      setConvectionHeaterPos('bottom');
      setRadiationDirection('absorbing');
      setVisitedMeltingPlateau(false);
      setVisitedBoilingPlateau(false);
      setVisitedTransferTabs({
        conduction: true,
        convection: false,
        radiation: false,
      });
      setRecordedNotice(null);
      lastLoggedHeatRef.current = -1;
      hasLoggedBaseRef.current = false;
      moleculesRef.current = createMicroMolecules();
    } else {
      prevResetCounterRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter]);

  // 監聽外部 stepCounter（單步推進 1s × speed）
  useEffect(() => {
    if (playIntent.stepCounter > prevStepCounterRef.current) {
      const stepsDelta = playIntent.stepCounter - prevStepCounterRef.current;
      prevStepCounterRef.current = playIntent.stepCounter;
      const dtSim = 1.0 * playIntent.speed * stepsDelta;
      setHeatAddedCal((prev) =>
        Math.min(maxHeatCal, Math.round(prev + powerCalPerSec * dtSim)),
      );
      setTransferElapsedSec((prev) =>
        Math.min(MAX_TRANSFER_SEC, Number((prev + dtSim).toFixed(2))),
      );
    } else {
      prevStepCounterRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed, powerCalPerSec, maxHeatCal]);

  // 僅於 playIntent.isPlaying === true 時啟動 requestAnimationFrame
  useEffect(() => {
    if (!playIntent.isPlaying) {
      return;
    }
    let rafId = 0;
    let lastTs: number | null = null;

    const tick = (ts: number) => {
      if (lastTs !== null) {
        const dt = Math.min(0.06, Math.max(0, (ts - lastTs) / 1000));
        const dtSim = dt * playIntent.speed;
        animClockRef.current += dtSim;
        setHeatAddedCal((prev) =>
          prev >= maxHeatCal
            ? maxHeatCal
            : Math.min(maxHeatCal, prev + powerCalPerSec * dtSim),
        );
        setTransferElapsedSec((prev) =>
          prev >= MAX_TRANSFER_SEC
            ? MAX_TRANSFER_SEC
            : Math.min(MAX_TRANSFER_SEC, prev + dtSim),
        );
      }
      lastTs = ts;
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [playIntent.isPlaying, playIntent.speed, powerCalPerSec, maxHeatCal]);

  // 推進並繪製水分子三態微觀排列 Canvas
  const paintMicroPhaseCanvas = useCallback(
    (dtAnimSec: number) => {
      const canvas = microCanvasRef.current;
      if (!canvas) return;
      const dpr =
        typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      if (
        canvas.width !== Math.round(MICRO_W * dpr) ||
        canvas.height !== Math.round(MICRO_H * dpr)
      ) {
        canvas.width = Math.round(MICRO_W * dpr);
        canvas.height = Math.round(MICRO_H * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, MICRO_W, MICRO_H);

      // 背景容器與液面高度
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, MICRO_W, MICRO_H);

      const liquidLevelY =
        phaseResult.phase === 'solid_ice' || phaseResult.phase === 'melting_plateau'
          ? 78
          : phaseResult.phase === 'liquid_water'
            ? 74
            : phaseResult.phase === 'boiling_plateau'
              ? 78 + phaseResult.gasFraction * 52
              : MICRO_H - 12;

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
      ctx.lineWidth = 1.5;
      ctx.strokeRect(8, 8, MICRO_W - 16, MICRO_H - 16);

      const molecules = moleculesRef.current;
      const solidCount = Math.round(phaseResult.solidFraction * molecules.length);
      const gasCount = Math.round(phaseResult.gasFraction * molecules.length);
      const liquidCount = Math.max(0, molecules.length - solidCount - gasCount);

      // 依分子角色決定位置與運動
      for (let i = 0; i < molecules.length; i++) {
        const m = molecules[i];
        const latticeX = 36 + m.baseCol * 32 + (m.baseRow % 2 === 1 ? 10 : 0);
        const latticeY = 94 + m.baseRow * 18;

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
          const topBound = Math.max(liquidLevelY + 8, 82);
          const botBound = MICRO_H - 16;
          if (m.x < 18) {
            m.x = 18;
            m.vx = Math.abs(m.vx);
          } else if (m.x > MICRO_W - 18) {
            m.x = MICRO_W - 18;
            m.vx = -Math.abs(m.vx);
          }
          if (m.y < topBound) {
            m.y = topBound;
            m.vy = Math.abs(m.vy);
          } else if (m.y > botBound) {
            m.y = botBound;
            m.vy = -Math.abs(m.vy);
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
          const topBound = 18;
          const botBound =
            phaseResult.phase === 'steam_gas'
              ? MICRO_H - 16
              : Math.max(44, liquidLevelY - 8);
          if (m.x < 18) {
            m.x = 18;
            m.vx = Math.abs(m.vx);
          } else if (m.x > MICRO_W - 18) {
            m.x = MICRO_W - 18;
            m.vx = -Math.abs(m.vx);
          }
          if (m.y < topBound) {
            m.y = topBound;
            m.vy = Math.abs(m.vy);
          } else if (m.y > botBound) {
            m.y = botBound;
            m.vy = -Math.abs(m.vy);
          }
          drawX = m.x;
          drawY = m.y;
        }

        // 晶格鍵結虛線（固態）
        if (role === 'solid' && m.baseCol < MOLECULE_COLS - 1 && i + 1 < solidCount) {
          const nextX = 36 + (m.baseCol + 1) * 32 + (m.baseRow % 2 === 1 ? 10 : 0);
          ctx.strokeStyle = 'rgba(2, 132, 199, 0.32)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(drawX, drawY);
          ctx.lineTo(nextX, latticeY);
          ctx.stroke();
        }

        // 水分子球體 (氧＋雙氫造型)
        ctx.fillStyle =
          role === 'solid'
            ? '#0284c7'
            : role === 'liquid'
              ? '#0d9488'
              : '#ea580c';
        ctx.beginPath();
        ctx.arc(drawX, drawY, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(drawX - 4.2, drawY - 3.6, 2.1, 0, Math.PI * 2);
        ctx.arc(drawX + 4.2, drawY - 3.6, 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }

      // 頂部微觀狀態文字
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
      ctx.fillText(desc, 14, 23);
    },
    [phaseResult.phase, phaseResult.solidFraction, phaseResult.gasFraction, phaseResult.tempC],
  );

  // 靜態更新與播放動畫重繪
  useEffect(() => {
    paintMicroPhaseCanvas(playIntent.isPlaying ? 0.016 * playIntent.speed : 0);
  }, [paintMicroPhaseCanvas, playIntent.isPlaying, playIntent.speed, heatAddedCal]);

  // 同步記錄曲線點至共用 LivePlotter（單一溫度序列避免與千位數熱量共用 Y 軸壓扁曲線）
  const emitPhaseDataPoint = useCallback(
    (heatCal: number, tempVal: number, stageLabel: string, tag: string) => {
      if (!onRecordDataPoint) return;
      onRecordDataPoint({
        id: `m05-phase-${tag}-${Math.round(heatCal)}-${Date.now().toString(36)}`,
        t: Number((heatCal / powerCalPerSec).toFixed(2)),
        series: {
          水樣本溫度: physicalValue(Number(tempVal.toFixed(2)), {
            unit: '°C',
            precision: 2,
          }),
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
    const minStepHeat = Math.max(80, Math.round(maxHeatCal / 25));
    if (
      heatAddedCal - lastLoggedHeatRef.current >= minStepHeat ||
      (!playIntent.isPlaying && heatAddedCal > lastLoggedHeatRef.current)
    ) {
      lastLoggedHeatRef.current = heatAddedCal;
      emitPhaseDataPoint(
        heatAddedCal,
        phaseResult.tempC,
        phaseResult.phaseLabelZh,
        'auto',
      );
    }
  }, [
    heatAddedCal,
    maxHeatCal,
    phaseResult.tempC,
    phaseResult.phaseLabelZh,
    playIntent.isPlaying,
    onRecordDataPoint,
    emitPhaseDataPoint,
  ]);

  // 回報子實驗 3 觀察狀態給 M05Module 與過關任務引擎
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
      activeTransferTab,
      conductionMaterialId,
      convectionHeaterPosition: convectionHeaterPos,
      radiationDirection,
      transferElapsedSec,
      visitedTransferTabs,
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
    activeTransferTab,
    conductionMaterialId,
    convectionHeaterPos,
    radiationDirection,
    transferElapsedSec,
    visitedTransferTabs,
    onObservationChange,
  ]);

  const handleSelectTransferTab = (tab: HeatTransferTabId) => {
    setActiveTransferTab(tab);
    setVisitedTransferTabs((prev) =>
      prev[tab] ? prev : { ...prev, [tab]: true },
    );
  };

  const handleJumpStage = (stage: WaterPhaseStage) => {
    const t = phaseResult.segmentThresholdsCal;
    let targetHeat = 0;
    if (stage === 'solid_ice') {
      targetHeat = Math.round(t.startMeltCal * 0.4);
    } else if (stage === 'melting_plateau') {
      targetHeat = Math.round((t.startMeltCal + t.endMeltCal) / 2);
    } else if (stage === 'liquid_water') {
      targetHeat = Math.round((t.endMeltCal + t.startBoilCal) / 2);
    } else if (stage === 'boiling_plateau') {
      targetHeat = Math.round((t.startBoilCal + t.endBoilCal) / 2);
    } else {
      targetHeat = Math.round((t.endBoilCal + t.reach120Cal) / 2);
    }
    setHeatAddedCal(targetHeat);
  };

  // SVG 相變曲線座標換算
  const xToPx = (h: number) =>
    PAD_L + (maxHeatCal > 0 ? (h / maxHeatCal) * PLOT_W : 0);
  const yToPx = (temp: number) =>
    PAD_T + PLOT_H - ((temp - -25) / (125 - -25)) * PLOT_H;

  const fullCurvePath = curveData.points
    .map(
      (pt, i) =>
        `${i === 0 ? 'M' : 'L'} ${xToPx(pt.heatAddedCal).toFixed(1)} ${yToPx(pt.tempC).toFixed(1)}`,
    )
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
    .map(
      (pt, i) =>
        `${i === 0 ? 'M' : 'L'} ${xToPx(pt.heatAddedCal).toFixed(1)} ${yToPx(pt.tempC).toFixed(1)}`,
    )
    .join(' ');

  const tempFormatted = formatPhysicalState(phaseResult.tempState);
  const thresholds = phaseResult.segmentThresholdsCal;

  return (
    <div
      data-testid="m05-sub3-phase-transfer"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      {/* 頂部主場景切換列：水的三態相變 vs 熱傳播（傳導/對流/輻射） */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
        <div role="tablist" aria-label="相變與熱傳播場景切換" className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'phase'}
            onClick={() => setViewMode('phase')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              viewMode === 'phase'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Snowflake className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>水的三態相變</span>
          </button>
          {(
            [
              { id: 'conduction' as const, label: '熱傳導', icon: Thermometer },
              { id: 'convection' as const, label: '熱對流', icon: ArrowUpDown },
              { id: 'radiation' as const, label: '熱輻射', icon: Sun },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = viewMode === 'transfer' && activeTransferTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m05-transfer-tab-${tab.id}`}
                aria-selected={active}
                onClick={() => {
                  setViewMode('transfer');
                  handleSelectTransferTab(tab.id);
                }}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-3 text-xs font-bold transition-colors ${
                  active
                    ? 'border-amber-700 bg-amber-600 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {recordedNotice ? (
            <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-900">
              {recordedNotice}
            </span>
          ) : null}
          {viewMode === 'phase' ? (
            <button
              type="button"
              data-testid="m05-sub3-record-btn"
              onClick={() => {
                emitPhaseDataPoint(heatAddedCal, phaseResult.tempC, phaseResult.phaseLabelZh, 'manual');
                setRecordedNotice(`已記錄 H=${Math.round(heatAddedCal)} cal, T=${phaseResult.tempC.toFixed(1)}°C`);
              }}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
            >
              <ClipboardPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>記錄數據</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 場景 A：全幅水的三態相變曲線 + 分子微觀排列 */}
      <section
        data-testid="m05-phase-curve-section"
        className={`flex-1 min-h-0 flex-col gap-1.5 overflow-hidden ${viewMode === 'phase' ? 'flex' : 'hidden'}`}
      >
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <span
                data-testid="m05-phase-temp-badge"
                className="flex items-baseline gap-1.5 text-xs font-bold text-slate-700"
              >
                溫度
                <span className="font-mono text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums">
                  {tempFormatted.text}
                </span>
              </span>
              <span className="flex items-baseline gap-1.5 text-xs font-bold text-teal-800">
                累積輸入熱量
                <span className="font-mono text-lg sm:text-xl font-extrabold text-teal-700 tabular-nums">
                  {Math.round(heatAddedCal)} cal
                </span>
              </span>
              <span
                data-testid="m05-phase-stage-badge"
                className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                  phaseResult.isLatentHeatPlateau
                    ? 'border-amber-400 bg-amber-50 text-amber-950'
                    : 'border-teal-300 bg-teal-50 text-teal-900'
                }`}
              >
                {phaseResult.phaseLabelZh}
              </span>
            </div>

            <div className="flex items-center gap-1.5 font-mono text-xs font-bold">
              <span className="rounded-md bg-sky-50 px-2 py-0.5 text-sky-900">固 {Math.round(phaseResult.solidFraction * 100)}%</span>
              <span className="rounded-md bg-teal-50 px-2 py-0.5 text-teal-900">液 {Math.round(phaseResult.liquidFraction * 100)}%</span>
              <span className="rounded-md bg-orange-50 px-2 py-0.5 text-orange-900">氣 {Math.round(phaseResult.gasFraction * 100)}%</span>
            </div>
          </div>

          <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 overflow-hidden p-2 md:grid-cols-12">
            <div className="flex min-h-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50/60 p-1.5 md:col-span-8">
              <svg
                viewBox={`0 0 ${CURVE_W} ${CURVE_H}`}
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full select-none"
                role="img"
                aria-label="水的溫度與累積加熱熱量相變曲線圖"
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
                    <text x={PAD_L - 6} y={yToPx(tMark) + 3.5} textAnchor="end" fontSize="10" fontFamily="ui-monospace, monospace" fontWeight="700" fill="#334155">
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
                  fill={phaseResult.phase === 'melting_plateau' ? 'rgba(14, 165, 233, 0.28)' : 'rgba(14, 165, 233, 0.12)'}
                  stroke="#0284c7"
                  strokeWidth={phaseResult.phase === 'melting_plateau' ? 1.8 : 0.8}
                />
                <text x={(xToPx(thresholds.startMeltCal) + xToPx(thresholds.endMeltCal)) / 2 + 22} y={yToPx(0) - 13} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#0369a1">
                  0°C 熔化潛熱 {WATER_FUSION_LATENT_HEAT_CAL_G} cal/g
                </text>
                <rect
                  x={xToPx(thresholds.startBoilCal)}
                  y={yToPx(100) - 9}
                  width={Math.max(4, xToPx(thresholds.endBoilCal) - xToPx(thresholds.startBoilCal))}
                  height={18}
                  rx={4}
                  fill={phaseResult.phase === 'boiling_plateau' ? 'rgba(245, 158, 11, 0.32)' : 'rgba(245, 158, 11, 0.14)'}
                  stroke="#d97706"
                  strokeWidth={phaseResult.phase === 'boiling_plateau' ? 1.8 : 0.8}
                />
                <text x={(xToPx(thresholds.startBoilCal) + xToPx(thresholds.endBoilCal)) / 2} y={yToPx(100) - 13} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#b45309">
                  100°C 汽化潛熱 {WATER_VAPORIZATION_LATENT_HEAT_CAL_G} cal/g
                </text>
                <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={CURVE_H - PAD_B} stroke="#475569" strokeWidth={1.5} />
                <line x1={PAD_L} y1={CURVE_H - PAD_B} x2={CURVE_W - PAD_R} y2={CURVE_H - PAD_B} stroke="#475569" strokeWidth={1.5} />
                <path d={fullCurvePath} fill="none" stroke="#94a3b8" strokeWidth={1.8} strokeDasharray="4 4" />
                <path d={progressCurvePath} fill="none" stroke="#0f766e" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                <line x1={xToPx(heatAddedCal)} y1={yToPx(phaseResult.tempC)} x2={xToPx(heatAddedCal)} y2={CURVE_H - PAD_B} stroke="#0f766e" strokeWidth={1} strokeDasharray="3 2" />
                <circle cx={xToPx(heatAddedCal)} cy={yToPx(phaseResult.tempC)} r={5.5} fill={phaseResult.isLatentHeatPlateau ? '#d97706' : '#0f766e'} stroke="#ffffff" strokeWidth={2} />
                <text x={(PAD_L + CURVE_W - PAD_R) / 2} y={CURVE_H - 6} textAnchor="middle" fontSize="10" fontWeight="700" fill="#334155">
                  累積輸入熱量 H (0 → {Math.round(maxHeatCal)} cal)
                </text>
              </svg>
            </div>

            <div className="flex min-h-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70 p-2 md:col-span-4">
              <canvas
                ref={microCanvasRef}
                data-testid="m05-phase-micro-canvas"
                className="h-full max-h-full w-full rounded-lg border border-slate-200 bg-white object-contain"
                style={{ aspectRatio: `${MICRO_W} / ${MICRO_H}` }}
              />
              <div
                data-testid="m05-plateau-reason-banner"
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs font-bold text-slate-800"
              >
                {phaseResult.phase === 'melting_plateau'
                  ? '0°C 熔化吸熱破壞晶格，溫度暫停上升'
                  : phaseResult.phase === 'boiling_plateau'
                    ? '100°C 汽化克服分子引力，溫度暫停上升'
                    : '水分子微觀排列與熱運動狀態'}
              </div>
            </div>
          </div>
        </div>

        {/* 底部精簡熱量滑桿與五階段定位列 */}
        <div className="shrink-0 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
          <label className="flex min-w-[180px] flex-1 items-center gap-2 text-xs font-bold text-slate-800">
            <span className="shrink-0">熱量 H</span>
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

          <div className="flex flex-wrap items-center gap-1">
            {([
              { id: 'solid_ice', label: '-12° 冰' },
              { id: 'melting_plateau', label: '0° 熔化' },
              { id: 'liquid_water', label: '50° 水' },
              { id: 'boiling_plateau', label: '100° 汽化' },
              { id: 'steam_gas', label: '110° 蒸氣' },
            ] as const).map((btn) => (
              <button
                key={btn.id}
                type="button"
                data-testid={`m05-phase-jump-${btn.id}`}
                aria-pressed={phaseResult.phase === btn.id}
                onClick={() => handleJumpStage(btn.id)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-xs font-bold ${
                  phaseResult.phase === btn.id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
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
            {PHASE_POWER_OPTIONS.map((pOpt) => (
              <button
                key={pOpt}
                type="button"
                data-testid={`m05-phase-power-${pOpt}`}
                aria-pressed={powerCalPerSec === pOpt}
                onClick={() => setPowerCalPerSec(pOpt)}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                  powerCalPerSec === pOpt ? 'border-amber-700 bg-amber-600 text-white' : 'border-slate-300 bg-white text-slate-800'
                }`}
              >
                {pOpt}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 場景 B：全幅熱傳播觀察盒（傳導 / 對流 / 輻射） */}
      <section
        data-testid="m05-heat-transfer-box"
        className={`flex-1 min-h-0 flex-col gap-1.5 overflow-hidden ${viewMode === 'transfer' ? 'flex' : 'hidden'}`}
      >
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1.5">
            <div className="flex items-center gap-3">
              <Flame className="h-4 w-4 text-amber-600" aria-hidden="true" />
              {activeTransferTab === 'conduction' ? (
                <span className="flex items-baseline gap-1.5 text-xs font-bold text-slate-800">
                  {conductionResult.material.name} 末端 20cm
                  <span className="font-mono text-lg sm:text-xl font-extrabold text-amber-700 tabular-nums">
                    {conductionResult.tipTempC.toFixed(1)} °C
                  </span>
                </span>
              ) : activeTransferTab === 'convection' ? (
                <span className="flex items-baseline gap-2 text-xs font-bold text-slate-800">
                  上層 <span className="font-mono text-lg font-extrabold text-rose-700">{convectionResult.topLayerTempC.toFixed(1)}°C</span>
                  下層 <span className="font-mono text-lg font-extrabold text-sky-700">{convectionResult.bottomLayerTempC.toFixed(1)}°C</span>
                  <span className="inline-flex items-center gap-1 text-teal-800">
                    <Waves className="h-3.5 w-3.5" aria-hidden="true" /> ΔT {convectionResult.verticalTempGradientC.toFixed(1)}°C
                  </span>
                </span>
              ) : (
                <span className="text-sm font-extrabold text-slate-900">
                  {radiationDirection === 'absorbing' ? '燈照吸熱對比（25→80°C）' : '室溫放熱冷卻（80→25°C）'}
                </span>
              )}
            </div>
            <span
              data-testid="m05-transfer-time-badge"
              className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 font-mono text-sm font-extrabold text-slate-800 tabular-nums"
            >
              t = {transferElapsedSec.toFixed(1)} s
            </span>
          </div>

          <div className="flex flex-1 min-h-0 flex-col justify-center overflow-hidden p-3">
            {activeTransferTab === 'conduction' ? (
              <div data-testid="m05-transfer-panel-conduction" className="grid flex-1 min-h-0 grid-cols-1 gap-3 md:grid-cols-12">
                <div className="flex min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50/60 p-2 md:col-span-8">
                  <svg viewBox="0 0 360 116" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full" role="img" aria-label={`${conductionResult.material.name}熱傳導`}>
                    <circle cx="25" cy="52" r="18" fill="#fef3c7" stroke="#d97706" strokeWidth="1.5" />
                    <text x="25" y="48" textAnchor="middle" fontSize="9" fontWeight="700" fill="#b45309">熱源</text>
                    <text x="25" y="61" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#b45309">100°C</text>
                    {conductionResult.nodes.slice(0, -1).map((node, idx) => {
                      const nextNode = conductionResult.nodes[idx + 1];
                      const avgTemp = (node.tempC + nextNode.tempC) / 2;
                      return (
                        <rect key={node.xCm} x={48 + idx * 29} y={42} width={30} height={20} fill={tempToThermalHex(avgTemp)} stroke="#475569" strokeWidth={0.6} />
                      );
                    })}
                    {[2, 4, 6, 8, 10].map((nodeIdx) => {
                      const node = conductionResult.nodes[nodeIdx];
                      if (!node) return null;
                      const cx = 48 + nodeIdx * 29;
                      return (
                        <g key={node.xCm}>
                          <circle cx={cx} cy={node.isWaxMelted ? 75 : 67} r={4.5} fill={node.isWaxMelted ? '#f59e0b' : '#fef08a'} stroke="#92400e" strokeWidth={1} />
                          <text x={cx} y={28} textAnchor="middle" fontSize="9" fontFamily="ui-monospace, monospace" fontWeight="700" fill="#0f172a">{node.tempC.toFixed(0)}°</text>
                          <text x={cx} y={96} textAnchor="middle" fontSize="8.5" fontFamily="ui-monospace, monospace" fill="#475569">{node.xCm.toFixed(0)}cm</text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
                <div className="flex flex-col justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs md:col-span-4">
                  <div className="font-bold text-slate-900">四材質末端溫度對比</div>
                  {conductionComparison.map((item) => {
                    const ratio = Math.min(100, Math.max(4, ((item.tipTempC - 25) / 75) * 100));
                    return (
                      <div key={item.material.id} className="grid grid-cols-12 items-center gap-2">
                        <span className="col-span-3 font-bold text-slate-700">{item.material.name}</span>
                        <div className="col-span-6 h-3 overflow-hidden rounded-full bg-slate-200">
                          <div className="h-full rounded-full" style={{ width: `${ratio}%`, backgroundColor: tempToThermalHex(item.tipTempC) }} />
                        </div>
                        <span className="col-span-3 text-right font-mono font-bold text-slate-800">{item.tipTempC.toFixed(1)}°</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : activeTransferTab === 'convection' ? (
              <div data-testid="m05-transfer-panel-convection" className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50/60 p-2">
                <svg viewBox="0 0 340 164" preserveAspectRatio="xMidYMid meet" className="h-full w-full max-h-full" role="img" aria-label="燒杯水流對流循環示意圖">
                  <defs>
                    <linearGradient id="convWaterGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={tempToThermalHex(convectionResult.topLayerTempC)} stopOpacity="0.45" />
                      <stop offset="100%" stopColor={tempToThermalHex(convectionResult.bottomLayerTempC)} stopOpacity="0.45" />
                    </linearGradient>
                  </defs>
                  <rect x="85" y="24" width="170" height="112" rx="6" fill="url(#convWaterGrad)" stroke="#334155" strokeWidth="2" />
                  {convectionHeaterPos === 'bottom' ? (
                    <g>
                      <rect x="135" y="138" width="70" height="12" rx="4" fill="#ea580c" />
                      <line x1="170" y1="122" x2="170" y2="42" stroke="#dc2626" strokeWidth="3.5" />
                      <polygon points="170,32 163,46 177,46" fill="#dc2626" />
                      <path d="M 156 36 C 122 36, 114 60, 114 114" fill="none" stroke="#0284c7" strokeWidth="2.5" />
                      <polygon points="114,124 108,111 120,111" fill="#0284c7" />
                      <path d="M 184 36 C 218 36, 226 60, 226 114" fill="none" stroke="#0284c7" strokeWidth="2.5" />
                      <polygon points="226,124 220,111 232,111" fill="#0284c7" />
                      <text x="170" y="17" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0f766e">熱水上升、冷水下降 · 循環對流</text>
                    </g>
                  ) : (
                    <g>
                      <rect x="135" y="26" width="70" height="10" rx="4" fill="#ea580c" />
                      <line x1="170" y1="44" x2="170" y2="92" stroke="#94a3b8" strokeWidth="2" strokeDasharray="4 4" />
                      <text x="170" y="17" textAnchor="middle" fontSize="10" fontWeight="700" fill="#c2410c">頂部熱源 · 對流受阻</text>
                    </g>
                  )}
                  <text x="12" y="54" fontSize="11" fontWeight="700" fill="#0f172a">上層 {convectionResult.topLayerTempC.toFixed(1)}°C</text>
                  <text x="12" y="124" fontSize="11" fontWeight="700" fill="#0f172a">下層 {convectionResult.bottomLayerTempC.toFixed(1)}°C</text>
                  <text x="262" y="92" fontSize="11" fontFamily="ui-monospace, monospace" fontWeight="700" fill="#0f766e">
                    {convectionResult.circulationSpeedCmPerSec.toFixed(2)} cm/s
                  </text>
                </svg>
              </div>
            ) : (
              <div data-testid="m05-transfer-panel-radiation" className="mx-auto flex w-full max-w-2xl flex-col gap-3">
                {radiationResults.map((res) => {
                  const spec = RADIATION_SURFACES[res.surface.id];
                  const barWidth = Math.min(100, Math.max(6, (Math.abs(res.deltaTC) / 55) * 100));
                  return (
                    <div key={spec.id} data-testid={`m05-radiation-card-${spec.id}`} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                      <div className="flex items-center justify-between gap-2 text-sm font-bold">
                        <span className="inline-flex items-center gap-2 text-slate-900">
                          <span className="inline-block h-5 w-5 rounded border border-slate-400" style={{ backgroundColor: spec.fillHex }} aria-hidden="true" />
                          {spec.name}（ε = {spec.emissivity.toFixed(2)}）
                        </span>
                        <span className="font-mono text-lg font-extrabold text-slate-900 tabular-nums">
                          {res.finalTempC.toFixed(1)} °C（{res.deltaTC >= 0 ? '+' : ''}{res.deltaTC.toFixed(1)}°）
                        </span>
                      </div>
                      <div className="mt-2 h-4 w-full overflow-hidden rounded-full bg-slate-200">
                        <div className={`h-full rounded-full ${radiationDirection === 'absorbing' ? 'bg-amber-600' : 'bg-sky-600'}`} style={{ width: `${barWidth}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 底部精簡熱傳播控制列 */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
          <div className="flex flex-wrap items-center gap-1">
            {activeTransferTab === 'conduction' ? (
              CONDUCTION_IDS.map((matId) => (
                <button
                  key={matId}
                  type="button"
                  data-testid={`m05-conduction-${matId}`}
                  aria-pressed={conductionMaterialId === matId}
                  onClick={() => setConductionMaterialId(matId)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    conductionMaterialId === matId ? 'border-amber-700 bg-amber-600 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  {CONDUCTION_MATERIALS[matId].name}
                </button>
              ))
            ) : activeTransferTab === 'convection' ? (
              <>
                <button
                  type="button"
                  data-testid="m05-convection-bottom"
                  aria-pressed={convectionHeaterPos === 'bottom'}
                  onClick={() => setConvectionHeaterPos('bottom')}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    convectionHeaterPos === 'bottom' ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  底部加熱（對流）
                </button>
                <button
                  type="button"
                  data-testid="m05-convection-top"
                  aria-pressed={convectionHeaterPos === 'top'}
                  onClick={() => setConvectionHeaterPos('top')}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    convectionHeaterPos === 'top' ? 'border-amber-700 bg-amber-600 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  頂部加熱（停滯）
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="m05-radiation-absorbing"
                  aria-pressed={radiationDirection === 'absorbing'}
                  onClick={() => setRadiationDirection('absorbing')}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    radiationDirection === 'absorbing' ? 'border-amber-700 bg-amber-600 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  吸熱對比
                </button>
                <button
                  type="button"
                  data-testid="m05-radiation-emitting"
                  aria-pressed={radiationDirection === 'emitting'}
                  onClick={() => setRadiationDirection('emitting')}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    radiationDirection === 'emitting' ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  放熱冷卻
                </button>
              </>
            )}
          </div>

          <label className="flex min-w-[180px] flex-1 items-center gap-2 text-xs font-bold text-slate-800">
            <span className="shrink-0">觀察時刻 t</span>
            <input
              type="range"
              data-testid="m05-transfer-time-slider"
              min={0}
              max={MAX_TRANSFER_SEC}
              step={1}
              value={Math.round(transferElapsedSec)}
              onChange={(e) => setTransferElapsedSec(Number(e.target.value))}
              aria-label="熱傳播觀察時刻 (秒)"
              className="h-11 flex-1 cursor-pointer accent-amber-600"
            />
            <button
              type="button"
              data-testid="m05-transfer-reset-time"
              onClick={() => setTransferElapsedSec(0)}
              className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-700"
            >
              歸零
            </button>
          </label>
        </div>
      </section>
    </div>
  );
}
