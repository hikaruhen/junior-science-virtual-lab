import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowUpDown,
  Droplets,
  Flame,
  Pause,
  RotateCcw,
  Shield,
  Snowflake,
  Sun,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  createDefaultPlayIntentState,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  RADIATION_SURFACES,
  computeConductionRodProfile,
  computeConductionWaxDropTimeSec,
  computeInteractiveConvectionState,
  computeInteractiveRadiationTransfer,
  sampleConvectionVelocityAt,
  type ConductionMaterialId,
  type ConvectionPlacementZone,
  type ConvectionSourceKind,
  type RadiationDirection,
  type RadiationMediumMode,
  type RadiationSurfaceId,
} from './m05Engine';

export type HeatTransferTabId = 'conduction' | 'convection' | 'radiation';

export interface SubExpHeatTransferObservation {
  activeTransferTab: HeatTransferTabId;
  conductionElapsedSec: number;
  conductionWaxDroppedCount: number;
  convectionSourceKind: ConvectionSourceKind;
  convectionZone: ConvectionPlacementZone;
  convectionDyeDropsCount: number;
  radiationDirection: RadiationDirection;
  radiationMedium: RadiationMediumMode;
  radiationShieldEnabled: boolean;
  radiationLampTested: boolean;
  visitedTransferTabs: {
    conduction: boolean;
    convection: boolean;
    radiation: boolean;
  };
}

export interface SubExpHeatTransferProps {
  playIntent?: PlayIntentState;
  onRequestPlay?: () => void;
  onRequestPause?: () => void;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpHeatTransferObservation) => void;
}

interface DyeParticle {
  nx: number; // 0..1
  ny: number; // 0..1
  color: string;
  radius: number;
}

const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);
const CONDUCTION_IDS: readonly ConductionMaterialId[] = ['copper', 'aluminum', 'iron', 'glass'] as const;
const WAX_POSITIONS_CM: readonly number[] = [4, 8, 12, 16, 20] as const;
const RADIATION_IDS: readonly RadiationSurfaceId[] = ['black_matte', 'white_matte', 'silver_polished'] as const;
const MAX_SIM_SEC = 60;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function tempToThermalHex(tempC: number): string {
  const ratio = clamp((tempC - 25) / 75, 0, 1);
  const r = Math.round(59 + ratio * (225 - 59));
  const g = Math.round(130 + (1 - Math.abs(ratio - 0.45) * 1.4) * 55 - ratio * 65);
  const b = Math.round(246 - ratio * (246 - 45));
  return `rgb(${r}, ${clamp(g, 40, 220)}, ${b})`;
}

function createDyeCluster(nx: number, ny: number, color: string): DyeParticle[] {
  const list: DyeParticle[] = [];
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2;
    const rad = 0.015 + (i % 4) * 0.01;
    list.push({
      nx: clamp(nx + Math.cos(angle) * rad, 0.04, 0.96),
      ny: clamp(ny + Math.sin(angle) * rad, 0.05, 0.95),
      color,
      radius: 3.4 + (i % 3) * 0.8,
    });
  }
  return list;
}

export function SubExpHeatTransfer({
  playIntent = DEFAULT_PLAY_INTENT,
  onRequestPlay,
  onRequestPause,
  onObservationChange,
}: SubExpHeatTransferProps) {
  // 共用分頁
  const [activeTab, setActiveTab] = useState<HeatTransferTabId>('conduction');
  const [visitedTabs, setVisitedTabs] = useState({
    conduction: true,
    convection: false,
    radiation: false,
  });

  // 1. 熱傳導狀態（四棒同步賽跑＋可拖曳測溫探針）
  const [conductionTimeSec, setConductionTimeSec] = useState<number>(0);
  const [probeXCm, setProbeXCm] = useState<number>(12);
  const conductionSvgRef = useRef<SVGSVGElement | null>(null);
  const [draggingProbe, setDraggingProbe] = useState<boolean>(false);

  // 2. 熱對流狀態（可切換熱源/冰塊＋拖放位置＋點擊滴入墨水粒子）
  const [convectionSource, setConvectionSource] = useState<ConvectionSourceKind>('heater');
  const [convectionZone, setConvectionZone] = useState<ConvectionPlacementZone>('bottom');
  const [convectionTimeSec, setConvectionTimeSec] = useState<number>(0);
  const [dyeDropsCount, setDyeDropsCount] = useState<number>(1);
  const convectionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dyeParticlesRef = useRef<DyeParticle[]>(createDyeCluster(0.5, 0.78, '#e11d48'));

  // 3. 熱輻射狀態（可開關與拖曳距離之紅外線燈＋真空罩＋不透明擋板）
  const [radiationDirection, setRadiationDirection] = useState<RadiationDirection>('absorbing');
  const [radiationDistanceCm, setRadiationDistanceCm] = useState<number>(20);
  const [radiationMedium, setRadiationMedium] = useState<RadiationMediumMode>('air');
  const [radiationShield, setRadiationShield] = useState<boolean>(false);
  const [radiationTimeSec, setRadiationTimeSec] = useState<number>(0);
  const [radiationLampTested, setRadiationLampTested] = useState<boolean>(false);
  const [waveTick, setWaveTick] = useState<number>(0);

  const prevStepRef = useRef<number>(playIntent.stepCounter);
  const prevResetRef = useRef<number>(playIntent.resetCounter);

  // 預先計算四棒每顆蠟珠的精確物理掉落秒數
  const waxDropTable = useMemo(() => {
    const map: Record<ConductionMaterialId, (number | null)[]> = {
      copper: [],
      aluminum: [],
      iron: [],
      glass: [],
    };
    for (const id of CONDUCTION_IDS) {
      map[id] = WAX_POSITIONS_CM.map((xCm) =>
        computeConductionWaxDropTimeSec({
          materialId: id,
          xCm,
          sourceTempC: 100,
          ambientTempC: 25,
          meltTempC: 55,
          maxTimeSec: MAX_SIM_SEC,
        }),
      );
    }
    return map;
  }, []);

  const conductionProfiles = useMemo(
    () =>
      CONDUCTION_IDS.map((id) =>
        computeConductionRodProfile({
          materialId: id,
          sourceTempC: 100,
          ambientTempC: 25,
          rodLengthCm: 20,
          elapsedTimeSec: conductionTimeSec,
          sampleCount: 11,
        }),
      ),
    [conductionTimeSec],
  );

  const conductionWaxDroppedCount = useMemo(() => {
    let count = 0;
    for (const id of CONDUCTION_IDS) {
      for (const dropT of waxDropTable[id]) {
        if (dropT !== null && conductionTimeSec >= dropT) count += 1;
      }
    }
    return count;
  }, [waxDropTable, conductionTimeSec]);

  const convectionState = useMemo(
    () =>
      computeInteractiveConvectionState({
        sourceKind: convectionSource,
        zone: convectionZone,
        elapsedTimeSec: convectionTimeSec,
        initialTempC: convectionSource === 'heater' ? 25 : 40,
      }),
    [convectionSource, convectionZone, convectionTimeSec],
  );

  const radiationResults = useMemo(() => {
    const initT = radiationDirection === 'absorbing' ? 25 : 80;
    const refT = radiationDirection === 'absorbing' ? 90 : 25;
    return RADIATION_IDS.map((surfaceId) =>
      computeInteractiveRadiationTransfer({
        surfaceId,
        direction: radiationDirection,
        massG: 100,
        initialTempC: initT,
        referenceTempC: refT,
        elapsedTimeSec: radiationTimeSec,
        lampDistanceCm: radiationDistanceCm,
        medium: radiationMedium,
        shieldEnabled: radiationShield,
      }),
    );
  }, [radiationDirection, radiationTimeSec, radiationDistanceCm, radiationMedium, radiationShield]);

  // 監聽 resetCounter
  useEffect(() => {
    if (playIntent.resetCounter > prevResetRef.current) {
      prevResetRef.current = playIntent.resetCounter;
      setConductionTimeSec(0);
      setProbeXCm(12);
      setConvectionSource('heater');
      setConvectionZone('bottom');
      setConvectionTimeSec(0);
      setDyeDropsCount(1);
      dyeParticlesRef.current = createDyeCluster(0.5, 0.78, '#e11d48');
      setRadiationDirection('absorbing');
      setRadiationDistanceCm(20);
      setRadiationMedium('air');
      setRadiationShield(false);
      setRadiationTimeSec(0);
      setRadiationLampTested(false);
    } else {
      prevResetRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter]);

  // 推進對流粒子位置
  const advanceConvectionDye = useCallback(
    (dtSec: number) => {
      const speedScale = convectionState.isStrongConvection ? 0.24 : 0.04;
      for (const p of dyeParticlesRef.current) {
        const vel = sampleConvectionVelocityAt(p.nx, p.ny, convectionSource, convectionZone);
        p.nx = clamp(p.nx + vel.vx * speedScale * dtSec, 0.03, 0.97);
        p.ny = clamp(p.ny + vel.vy * speedScale * dtSec, 0.04, 0.96);
      }
    },
    [convectionSource, convectionZone, convectionState.isStrongConvection],
  );

  // 監聽 stepCounter
  useEffect(() => {
    if (playIntent.stepCounter > prevStepRef.current) {
      const delta = playIntent.stepCounter - prevStepRef.current;
      prevStepRef.current = playIntent.stepCounter;
      const dtSim = 1.0 * playIntent.speed * delta;
      if (activeTab === 'conduction') {
        setConductionTimeSec((t) => Math.min(MAX_SIM_SEC, Number((t + dtSim).toFixed(2))));
      } else if (activeTab === 'convection') {
        setConvectionTimeSec((t) => Math.min(MAX_SIM_SEC, Number((t + dtSim).toFixed(2))));
        advanceConvectionDye(Math.min(0.4, dtSim * 0.4));
      } else {
        setRadiationTimeSec((t) => Math.min(MAX_SIM_SEC, Number((t + dtSim).toFixed(2))));
        setRadiationLampTested(true);
      }
    } else {
      prevStepRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed, activeTab, advanceConvectionDye]);

  // 60fps 主模擬迴圈
  useEffect(() => {
    if (!playIntent.isPlaying) return;
    let rafId = 0;
    let lastTs: number | null = null;

    const tick = (ts: number) => {
      if (lastTs !== null) {
        const dt = Math.min(0.06, Math.max(0, (ts - lastTs) / 1000));
        const dtSim = dt * playIntent.speed;
        if (activeTab === 'conduction') {
          setConductionTimeSec((t) => Math.min(MAX_SIM_SEC, t + dtSim * 2.2));
        } else if (activeTab === 'convection') {
          setConvectionTimeSec((t) => Math.min(MAX_SIM_SEC, t + dtSim * 1.5));
          advanceConvectionDye(dtSim * 1.5);
        } else {
          setRadiationTimeSec((t) => Math.min(MAX_SIM_SEC, t + dtSim * 2.0));
          setWaveTick((w) => w + dt * 5);
          setRadiationLampTested(true);
        }
      }
      lastTs = ts;
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playIntent.isPlaying, playIntent.speed, activeTab, advanceConvectionDye]);

  // 繪製熱對流 2D 流體水槽 Canvas
  const paintConvectionCanvas = useCallback(() => {
    const canvas = convectionCanvasRef.current;
    if (!canvas) return;
    const W = 440;
    const H = 220;
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // 水槽溫度漸層背景
    const grad = ctx.createLinearGradient(0, 12, 0, H - 12);
    grad.addColorStop(0, tempToThermalHex(convectionState.topLayerTempC));
    grad.addColorStop(1, tempToThermalHex(convectionState.bottomLayerTempC));
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = grad;
    ctx.fillRect(16, 16, W - 32, H - 32);
    ctx.globalAlpha = 1;

    // 淡色流場方向箭頭網格
    ctx.strokeStyle = convectionState.isStrongConvection ? 'rgba(15, 118, 110, 0.35)' : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1.4;
    for (let gx = 0.16; gx <= 0.86; gx += 0.17) {
      for (let gy = 0.2; gy <= 0.82; gy += 0.2) {
        const v = sampleConvectionVelocityAt(gx, gy, convectionSource, convectionZone);
        const mag = Math.hypot(v.vx, v.vy);
        if (mag < 0.05) continue;
        const cx = 16 + gx * (W - 32);
        const cy = 16 + gy * (H - 32);
        const len = Math.min(18, mag * 16);
        const ex = cx + (v.vx / mag) * len;
        const ey = cy + (v.vy / mag) * len;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ex, ey, 2, 0, Math.PI * 2);
        ctx.fillStyle = convectionState.isStrongConvection ? 'rgba(15, 118, 110, 0.55)' : 'rgba(148, 163, 184, 0.5)';
        ctx.fill();
      }
    }

    // 繪製柔霧擴散染色墨水羽流（以多層 radialGradient 呈現真實液體絲狀擴散）
    for (const p of dyeParticlesRef.current) {
      const px = 16 + p.nx * (W - 32);
      const py = 16 + p.ny * (H - 32);
      const plumeR = p.radius * 2.4;
      const g = ctx.createRadialGradient(px, py, 0.6, px, py, plumeR);
      g.addColorStop(0, p.color);
      g.addColorStop(0.45, p.color === '#e11d48' ? 'rgba(225, 29, 72, 0.42)' : 'rgba(2, 132, 199, 0.42)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.beginPath();
      ctx.arc(px, py, plumeR, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
    }

    // 繪製立體玻璃水槽外框與高光
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.6;
    ctx.strokeRect(16, 16, W - 32, H - 32);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(22, 24);
    ctx.lineTo(22, H - 24);
    ctx.stroke();

    // 繪製發紅光電熱管線圈 或 晶透冰塊（帶冷熱光暈）
    const isHeater = convectionSource === 'heater';
    const drawSource = (sx: number, sy: number, sw: number, sh: number) => {
      const halo = ctx.createRadialGradient(
        sx + sw / 2,
        sy + sh / 2,
        4,
        sx + sw / 2,
        sy + sh / 2,
        Math.max(sw, sh) * 0.72,
      );
      halo.addColorStop(0, isHeater ? 'rgba(249, 115, 22, 0.45)' : 'rgba(56, 189, 248, 0.45)');
      halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(sx - 24, sy - 24, sw + 48, sh + 48);

      ctx.fillStyle = isHeater ? '#ea580c' : '#bae6fd';
      ctx.strokeStyle = isHeater ? '#9a3412' : '#0284c7';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, 6);
      ctx.fill();
      ctx.stroke();

      // 電熱絲亮線或冰塊斜高光
      ctx.strokeStyle = isHeater ? '#fde047' : '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      if (sw > sh) {
        ctx.moveTo(sx + 10, sy + sh / 2);
        ctx.lineTo(sx + sw - 10, sy + sh / 2);
      } else {
        ctx.moveTo(sx + sw / 2, sy + 10);
        ctx.lineTo(sx + sw / 2, sy + sh - 10);
      }
      ctx.stroke();
    };

    if (convectionZone === 'bottom') drawSource(W / 2 - 58, H - 18, 116, 14);
    else if (convectionZone === 'top') drawSource(W / 2 - 58, 4, 116, 14);
    else if (convectionZone === 'left') drawSource(4, H / 2 - 42, 14, 84);
    else drawSource(W - 18, H / 2 - 42, 14, 84);
  }, [convectionState, convectionSource, convectionZone]);

  useEffect(() => {
    if (activeTab === 'convection') {
      paintConvectionCanvas();
    }
  }, [activeTab, paintConvectionCanvas, convectionTimeSec, dyeDropsCount]);

  // 回報觀察狀態給過關任務
  useEffect(() => {
    onObservationChange?.({
      activeTransferTab: activeTab,
      conductionElapsedSec: conductionTimeSec,
      conductionWaxDroppedCount,
      convectionSourceKind: convectionSource,
      convectionZone,
      convectionDyeDropsCount: dyeDropsCount,
      radiationDirection,
      radiationMedium,
      radiationShieldEnabled: radiationShield,
      radiationLampTested,
      visitedTransferTabs: visitedTabs,
    });
  }, [
    activeTab,
    conductionTimeSec,
    conductionWaxDroppedCount,
    convectionSource,
    convectionZone,
    dyeDropsCount,
    radiationDirection,
    radiationMedium,
    radiationShield,
    radiationLampTested,
    visitedTabs,
    onObservationChange,
  ]);

  const handleSelectTab = (tab: HeatTransferTabId) => {
    setActiveTab(tab);
    setVisitedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
  };

  // 傳導探針拖曳
  const updateProbeFromClientX = (clientX: number) => {
    const svg = conductionSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const svgX = ((clientX - rect.left) / Math.max(1, rect.width)) * 560;
    const cm = clamp(((svgX - 90) / 380) * 20, 0, 20);
    setProbeXCm(Math.round(cm * 2) / 2);
  };

  // 對流水槽點擊滴墨水
  const handleTankPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = convectionCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0.06, 0.94);
    const ny = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0.08, 0.92);
    const color = convectionSource === 'heater' ? '#e11d48' : '#0284c7';
    dyeParticlesRef.current = [
      ...dyeParticlesRef.current.slice(-64),
      ...createDyeCluster(nx, ny, color),
    ];
    setDyeDropsCount((c) => c + 1);
    onRequestPlay?.();
  };

  const probeIdx = Math.min(10, Math.max(0, Math.round((probeXCm / 20) * 10)));

  return (
    <div
      data-testid="m05-sub4-heat-transfer"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-y-auto lg:overflow-hidden"
    >
      {/* 頂部三方式分頁＋即時啟動按鈕 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
        <div role="tablist" aria-label="熱傳播三方式切換" className="flex flex-wrap items-center gap-1">
          {([
            { id: 'conduction' as const, label: '熱傳導 · 四棒蠟珠賽跑', icon: Thermometer },
            { id: 'convection' as const, label: '熱對流 · 滴墨水循環槽', icon: ArrowUpDown },
            { id: 'radiation' as const, label: '熱輻射 · 紅外線燈與真空罩', icon: Sun },
          ] as const).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`m05-transfer-tab-${tab.id}`}
                aria-selected={active}
                onClick={() => handleSelectTab(tab.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
                  active
                    ? 'border-amber-700 bg-amber-600 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="m05-transfer-play-btn"
            aria-pressed={playIntent.isPlaying}
            onClick={() => {
              if (playIntent.isPlaying) {
                onRequestPause?.();
              } else {
                if (activeTab === 'radiation') setRadiationLampTested(true);
                onRequestPlay?.();
              }
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-white shadow-sm ${
              playIntent.isPlaying ? 'bg-amber-600 hover:bg-amber-700' : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {playIntent.isPlaying ? (
              <>
                <Pause className="h-4 w-4" aria-hidden="true" />
                <span>暫停</span>
              </>
            ) : (
              <>
                <Flame className="h-4 w-4" aria-hidden="true" />
                <span>
                  {activeTab === 'conduction'
                    ? '點火開始賽跑'
                    : activeTab === 'convection'
                      ? '啟動對流循環'
                      : '開啟紅外線燈'}
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="m05-transfer-reset-time"
            onClick={() => {
              if (activeTab === 'conduction') setConductionTimeSec(0);
              else if (activeTab === 'convection') {
                setConvectionTimeSec(0);
                dyeParticlesRef.current = createDyeCluster(0.5, 0.72, convectionSource === 'heater' ? '#e11d48' : '#0284c7');
              } else {
                setRadiationTimeSec(0);
              }
            }}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>歸零</span>
          </button>
        </div>
      </div>

      {/* 主沙盒舞台 */}
      <div
        data-testid="m05-heat-transfer-box"
        className="flex min-h-[320px] flex-1 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm lg:min-h-0"
      >
        {/* ========== 1. 熱傳導：四材質同步蠟珠與迴紋針掉落賽跑 ========== */}
        {activeTab === 'conduction' ? (
          <div data-testid="m05-transfer-panel-conduction" className="flex flex-1 min-h-0 flex-col">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1">
              <span className="font-mono text-xs font-extrabold text-amber-900">
                100°C 熱源 · 蠟熔點 55°C
              </span>
              <div className="flex items-center gap-2 font-mono text-xs font-extrabold">
                <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-amber-950">
                  已落：{conductionWaxDroppedCount} / 20
                </span>
                <span data-testid="m05-transfer-time-badge" className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-slate-800">
                  t = {conductionTimeSec.toFixed(1)} s
                </span>
              </div>
            </div>

            <div className="flex flex-1 min-h-0 items-center justify-center bg-gradient-to-b from-slate-50/80 to-slate-100/70 p-2">
              <svg
                ref={conductionSvgRef}
                viewBox="0 0 560 272"
                preserveAspectRatio="xMidYMid meet"
                onPointerMove={(e) => draggingProbe && updateProbeFromClientX(e.clientX)}
                onPointerUp={() => setDraggingProbe(false)}
                onPointerLeave={() => setDraggingProbe(false)}
                className="h-full w-full max-h-full select-none touch-none"
                role="img"
                aria-label="四種材質棒同步熱傳導與蠟珠熔化掉落賽跑圖"
              >
                <defs>
                  <linearGradient id="m05-cond-manifold" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#92400e" />
                    <stop offset="40%" stopColor="#f59e0b" />
                    <stop offset="75%" stopColor="#d97706" />
                    <stop offset="100%" stopColor="#78350f" />
                  </linearGradient>
                  <linearGradient id="m05-rod-cyl" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ffffff" stopOpacity="0.52" />
                    <stop offset="28%" stopColor="#ffffff" stopOpacity="0.12" />
                    <stop offset="75%" stopColor="#0f172a" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#0f172a" stopOpacity="0.34" />
                  </linearGradient>
                </defs>

                {/* 左側黃銅共用熱源柱＋下方火焰 */}
                <rect x="26" y="24" width="58" height="214" rx="10" fill="url(#m05-cond-manifold)" stroke="#78350f" strokeWidth="2" />
                <rect x="34" y="30" width="8" height="202" rx="4" fill="#fef3c7" fillOpacity="0.4" />
                <text x="55" y="136" textAnchor="middle" className="fill-white font-mono text-[13px] font-extrabold">100°C</text>
                {playIntent.isPlaying || conductionTimeSec > 0 ? (
                  <g transform="translate(55, 260)">
                    <path d="M 0 0 C -11 -7 -9 -19 0 -24 C 9 -19 11 -7 0 0 Z" fill="#f97316" />
                    <path d="M 0 -2 C -6 -6 -5 -13 0 -17 C 5 -13 6 -6 0 -2 Z" fill="#fde047" />
                  </g>
                ) : null}

                {/* 四根立體圓柱並排棒 */}
                {conductionProfiles.map((prof, rowIdx) => {
                  const yBase = 38 + rowIdx * 54;
                  const drops = waxDropTable[prof.material.id];
                  const probeTemp = prof.nodes[probeIdx]?.tempC ?? 25;

                  return (
                    <g key={prof.material.id} data-testid={`m05-conduction-rod-${prof.material.id}`}>
                      {/* 材質名稱與探針讀數 */}
                      <text x="484" y={yBase + 8} className="fill-slate-900 text-[11.5px] font-extrabold">
                        {prof.material.name}
                      </text>
                      <text x="484" y={yBase + 22} className="fill-amber-800 font-mono text-[11px] font-bold">
                        {probeTemp.toFixed(1)}°C
                      </text>

                      {/* 10 段熱色階棒身 + 圓柱立體高光遮罩 */}
                      {prof.nodes.slice(0, -1).map((node, segIdx) => {
                        const next = prof.nodes[segIdx + 1];
                        const avgT = 0.5 * (node.tempC + next.tempC);
                        return (
                          <rect
                            key={segIdx}
                            x={88 + segIdx * 38}
                            y={yBase}
                            width={39}
                            height={18}
                            fill={tempToThermalHex(avgT)}
                          />
                        );
                      })}
                      <rect
                        x={88}
                        y={yBase}
                        width={380}
                        height={18}
                        rx="4"
                        fill="url(#m05-rod-cyl)"
                        stroke="#334155"
                        strokeWidth="1.3"
                      />

                      {/* 5 組水滴狀蠟塊＋翻滾掉落金屬迴紋針 */}
                      {WAX_POSITIONS_CM.map((xCm, wIdx) => {
                        const dropT = drops[wIdx];
                        const cx = 88 + (xCm / 20) * 380;
                        const fallen = dropT !== null && conductionTimeSec >= dropT;
                        const fallElapsed = fallen ? conductionTimeSec - dropT : 0;
                        const fallDy = fallen ? Math.min(20, 0.5 * 95 * fallElapsed * fallElapsed) : 0;
                        const rotDeg = fallen ? Math.min(72, fallElapsed * 120) : 0;

                        return (
                          <g key={xCm}>
                            {/* 棒底融蠟水滴 */}
                            <path
                              d={`M ${cx - 4} ${yBase + 18} Q ${cx} ${yBase + 25} ${cx + 4} ${yBase + 18} Z`}
                              fill={fallen ? '#f59e0b' : '#fef08a'}
                              stroke="#92400e"
                              strokeWidth="0.9"
                            />
                            {/* 懸掛／掉落金屬迴紋針 */}
                            <g transform={`translate(${cx}, ${yBase + 24 + fallDy}) rotate(${rotDeg})`}>
                              <rect
                                x="-2.2"
                                y="-3"
                                width="4.4"
                                height="11"
                                rx="2.2"
                                fill="none"
                                stroke={fallen ? '#b45309' : '#475569'}
                                strokeWidth="1.5"
                              />
                            </g>
                            {fallen ? (
                              <text
                                x={cx}
                                y={yBase + 43}
                                textAnchor="middle"
                                className="fill-amber-900 font-mono text-[8.5px] font-bold"
                              >
                                {dropT.toFixed(1)}s
                              </text>
                            ) : null}
                          </g>
                        );
                      })}
                    </g>
                  );
                })}

                {/* 距離刻度 */}
                {WAX_POSITIONS_CM.map((xCm) => (
                  <text
                    key={xCm}
                    x={88 + (xCm / 20) * 380}
                    y="264"
                    textAnchor="middle"
                    className="fill-slate-600 font-mono text-[10px] font-bold"
                  >
                    {xCm} cm
                  </text>
                ))}

                {/* 可左右拖曳的紅外線測溫探針線 */}
                <g
                  data-testid="m05-conduction-probe"
                  transform={`translate(${88 + (probeXCm / 20) * 380}, 0)`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    setDraggingProbe(true);
                  }}
                  className="cursor-ew-resize"
                >
                  <rect x="-18" y="8" width="36" height="248" fill="transparent" />
                  <line x1="0" y1="22" x2="0" y2="246" stroke="#0f766e" strokeWidth="2" strokeDasharray="4 3" />
                  <rect x="-32" y="4" width="64" height="18" rx="9" fill="#0f766e" />
                  <text x="0" y="16" textAnchor="middle" className="fill-white font-mono text-[10px] font-bold">
                    ↔ {probeXCm.toFixed(1)}cm
                  </text>
                </g>
              </svg>
            </div>

            {/* 蠟珠掉落時間紀錄條（即時彙整四棒已掉落秒數） */}
            <div
              data-testid="m05-conduction-drop-log"
              className="shrink-0 grid grid-cols-2 gap-1.5 border-t border-slate-200 bg-slate-50 px-3 py-1.5 sm:grid-cols-4"
            >
              {conductionProfiles.map((prof) => {
                const drops = waxDropTable[prof.material.id];
                const droppedEntries = WAX_POSITIONS_CM.map((cm, idx) => {
                  const dt = drops[idx];
                  return dt !== null && conductionTimeSec >= dt ? `${cm}cm:${dt.toFixed(1)}s` : null;
                }).filter((x): x is string => x !== null);
                return (
                  <div
                    key={prof.material.id}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                  >
                    <div className="flex items-center justify-between font-bold text-slate-900">
                      <span>{prof.material.name}</span>
                      <span className="font-mono text-amber-800">{droppedEntries.length}/5 落</span>
                    </div>
                    <div className="truncate font-mono text-[10px] text-slate-600">
                      {droppedEntries.length > 0 ? droppedEntries.join(' · ') : '尚未熔落'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : activeTab === 'convection' ? (
          /* ========== 2. 熱對流：可切換熱源/冰塊＋放置位置＋點擊滴墨水 ========== */
          <div data-testid="m05-transfer-panel-convection" className="flex flex-1 min-h-0 flex-col">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1">
              <span className="text-xs font-bold text-slate-800">{convectionState.flowLabelZh}</span>
              <div className="flex items-center gap-2 font-mono text-xs font-extrabold">
                <span className="text-rose-700">上層 {convectionState.topLayerTempC.toFixed(1)}°C</span>
                <span className="text-sky-700">下層 {convectionState.bottomLayerTempC.toFixed(1)}°C</span>
                <span className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 text-teal-900">
                  流速 {convectionState.circulationSpeedCmPerSec.toFixed(2)} cm/s
                </span>
              </div>
            </div>

            <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 p-2 lg:grid-cols-12">
              <div className="flex min-h-0 flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50/70 p-2 lg:col-span-8">
                <canvas
                  ref={convectionCanvasRef}
                  data-testid="m05-convection-canvas"
                  onPointerDown={handleTankPointerDown}
                  className="h-full max-h-full w-full cursor-crosshair rounded-lg bg-white touch-none"
                  style={{ aspectRatio: '440 / 220' }}
                />
              </div>

              <div className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 lg:col-span-4">
                <div>
                  <div className="mb-1 text-xs font-bold text-slate-900">1. 選擇溫控源</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="m05-conv-source-heater"
                      aria-pressed={convectionSource === 'heater'}
                      onClick={() => {
                        setConvectionSource('heater');
                        setConvectionTimeSec(0);
                      }}
                      className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-bold ${
                        convectionSource === 'heater'
                          ? 'border-orange-700 bg-orange-600 text-white'
                          : 'border-slate-300 bg-white text-slate-800'
                      }`}
                    >
                      <Flame className="h-4 w-4" aria-hidden="true" />
                      <span>加熱器</span>
                    </button>
                    <button
                      type="button"
                      data-testid="m05-conv-source-ice"
                      aria-pressed={convectionSource === 'ice'}
                      onClick={() => {
                        setConvectionSource('ice');
                        setConvectionTimeSec(0);
                      }}
                      className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-bold ${
                        convectionSource === 'ice'
                          ? 'border-sky-700 bg-sky-600 text-white'
                          : 'border-slate-300 bg-white text-slate-800'
                      }`}
                    >
                      <Snowflake className="h-4 w-4" aria-hidden="true" />
                      <span>冰塊(冷氣)</span>
                    </button>
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-xs font-bold text-slate-900">2. 放置位置（試比較底 vs 頂！）</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([
                      { id: 'bottom' as const, label: '放在底部' },
                      { id: 'top' as const, label: '放在頂部' },
                      { id: 'left' as const, label: '放在左側' },
                      { id: 'right' as const, label: '放在右側' },
                    ] as const).map((z) => (
                      <button
                        key={z.id}
                        type="button"
                        data-testid={`m05-convection-${z.id}`}
                        aria-pressed={convectionZone === z.id}
                        onClick={() => {
                          setConvectionZone(z.id);
                          setConvectionTimeSec(0);
                        }}
                        className={`min-h-[44px] min-w-[44px] rounded-xl border text-xs font-bold ${
                          convectionZone === z.id
                            ? 'border-teal-700 bg-teal-700 text-white'
                            : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        {z.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="m05-conv-drop-dye-btn"
                  onClick={() => {
                    const color = convectionSource === 'heater' ? '#e11d48' : '#0284c7';
                    dyeParticlesRef.current = [
                      ...dyeParticlesRef.current.slice(-64),
                      ...createDyeCluster(0.5, convectionSource === 'heater' ? 0.78 : 0.22, color),
                    ];
                    setDyeDropsCount((c) => c + 1);
                    onRequestPlay?.();
                  }}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-extrabold text-white shadow-sm hover:bg-rose-700"
                >
                  <Droplets className="h-4 w-4" aria-hidden="true" />
                  <span>滴入染色墨水並開始循環</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* ========== 3. 熱輻射：拋物面紅外線燈＋立體等距黑白銀三罐＋弧頂玻璃真空鐘罩 ========== */
          <div data-testid="m05-transfer-panel-radiation" className="flex flex-1 min-h-0 flex-col">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1">
              <span className="font-mono text-xs font-extrabold text-slate-800">
                {radiationDirection === 'absorbing' ? '吸熱 (25°C →)' : '放熱 (80°C →)'} · d = {radiationDistanceCm} cm · {radiationMedium === 'vacuum' ? '真空' : '空氣'}
              </span>
              <span data-testid="m05-transfer-time-badge" className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 font-mono text-xs font-extrabold text-slate-800">
                t = {radiationTimeSec.toFixed(1)} s
              </span>
            </div>

            <div className="flex flex-1 min-h-0 items-center justify-center bg-gradient-to-b from-slate-50/80 to-slate-100/70 p-2">
              <svg
                viewBox="0 0 560 238"
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full select-none"
                role="img"
                aria-label="等距紅外線加熱燈、真空罩、遮光擋板與黑白銀三金屬罐熱輻射實驗台"
              >
                <defs>
                  <linearGradient id="m05-rad-bench" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#e2e8f0" />
                    <stop offset="100%" stopColor="#94a3b8" />
                  </linearGradient>
                  <linearGradient id="m05-can-black" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#334155" />
                    <stop offset="30%" stopColor="#0f172a" />
                    <stop offset="100%" stopColor="#020617" />
                  </linearGradient>
                  <linearGradient id="m05-can-white" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="55%" stopColor="#f1f5f9" />
                    <stop offset="100%" stopColor="#cbd5e1" />
                  </linearGradient>
                  <linearGradient id="m05-can-silver" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f8fafc" />
                    <stop offset="22%" stopColor="#94a3b8" />
                    <stop offset="48%" stopColor="#ffffff" />
                    <stop offset="75%" stopColor="#64748b" />
                    <stop offset="100%" stopColor="#cbd5e1" />
                  </linearGradient>
                  <linearGradient id="m05-lamp-housing" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#0f172a" />
                    <stop offset="55%" stopColor="#334155" />
                    <stop offset="100%" stopColor="#475569" />
                  </linearGradient>
                  <radialGradient id="m05-ir-glow" cx="0%" cy="50%" r="90%">
                    <stop offset="0%" stopColor="#fb923c" stopOpacity="0.45" />
                    <stop offset="60%" stopColor="#f97316" stopOpacity="0.12" />
                    <stop offset="100%" stopColor="#f97316" stopOpacity="0" />
                  </radialGradient>
                </defs>

                {/* 實驗桌 */}
                <rect x="0" y="210" width="560" height="28" fill="url(#m05-rad-bench)" />
                <line x1="0" y1="210" x2="560" y2="210" stroke="#64748b" strokeWidth="1.8" />

                {/* 弧頂立體玻璃真空鐘罩（含橡膠底墊與抽氣閥） */}
                {radiationMedium === 'vacuum' ? (
                  <g data-testid="m05-radiation-vacuum-dome">
                    <path
                      d="M 306 206 L 306 44 Q 306 22 332 22 L 522 22 Q 548 22 548 44 L 548 206 Z"
                      fill="rgba(186, 230, 253, 0.16)"
                      stroke="#0284c7"
                      strokeWidth="2.2"
                    />
                    <path d="M 314 196 L 314 48 Q 314 30 334 30" fill="none" stroke="#ffffff" strokeWidth="4" strokeOpacity="0.6" strokeLinecap="round" />
                    <rect x="300" y="204" width="254" height="7" rx="3" fill="#334155" />
                    <text x="427" y="16" textAnchor="middle" className="fill-sky-900 text-[10.5px] font-extrabold">
                      {radiationTimeSec > 0 && Math.abs(radiationResults[0].deltaTC) >= 0.8
                        ? '真空 · 輻射穿透'
                        : '真空罩'}
                    </text>
                  </g>
                ) : null}

                {/* 左側拋物面反射罩等距紅外線燈 */}
                {(() => {
                  const lampX = 210 - ((radiationDistanceCm - 10) / 30) * 140;
                  const lampOn = radiationDirection === 'absorbing' && (playIntent.isPlaying || radiationTimeSec > 0);
                  const rowYs = [62, 120, 178];
                  return (
                    <g>
                      {/* 等距量尺標線 */}
                      <line x1={lampX + 18} y1="224" x2="344" y2="224" stroke="#0f766e" strokeWidth="1.5" strokeDasharray="4 3" />
                      <text x={(lampX + 18 + 344) / 2} y="220" textAnchor="middle" className="fill-teal-900 font-mono text-[10px] font-bold">
                        d = {radiationDistanceCm} cm
                      </text>

                      {/* 發紅輻射光暈 */}
                      {lampOn && !radiationShield ? (
                        <rect x={lampX + 12} y="34" width={Math.max(40, 336 - lampX)} height="170" fill="url(#m05-ir-glow)" />
                      ) : null}

                      {/* 拋物面金屬燈罩＋石英發熱管 */}
                      <path
                        d={`M ${lampX - 20} 44 Q ${lampX - 6} 32 ${lampX + 14} 34 L ${lampX + 14} 202 Q ${lampX - 6} 204 ${lampX - 20} 192 Z`}
                        fill="url(#m05-lamp-housing)"
                        stroke="#0f172a"
                        strokeWidth="1.6"
                      />
                      <rect x={lampX + 6} y="42" width="9" height="152" rx="4.5" fill={lampOn ? '#f97316' : '#94a3b8'} />
                      {lampOn ? (
                        <rect x={lampX + 8.5} y="46" width="3" height="144" rx="1.5" fill="#fef08a" />
                      ) : null}
                      <rect x={lampX - 24} y="200" width="46" height="10" rx="4" fill="#334155" />

                      {/* 三道水平平行紅外線波弧 */}
                      {lampOn ? (
                        <g opacity="0.9">
                          {rowYs.map((ry, rIdx) =>
                            [0, 1, 2].map((wIdx) => {
                              const offset = 20 + ((waveTick * 24 + wIdx * 34 + rIdx * 6) % 108);
                              const wx = lampX + 12 + offset;
                              if (radiationShield && wx > 262) return null;
                              if (wx > 336) return null;
                              return (
                                <path
                                  key={`${rIdx}-${wIdx}`}
                                  d={`M ${wx} ${ry - 10} Q ${wx + 8} ${ry} ${wx} ${ry + 10}`}
                                  fill="none"
                                  stroke="#f97316"
                                  strokeWidth="2.4"
                                  strokeLinecap="round"
                                />
                              );
                            }),
                          )}
                        </g>
                      ) : null}
                    </g>
                  );
                })()}

                {/* 拉絲金屬隔熱擋板 */}
                {radiationShield ? (
                  <g data-testid="m05-radiation-shield-bar">
                    <rect x="268" y="30" width="14" height="180" rx="4" fill="url(#m05-can-silver)" stroke="#334155" strokeWidth="1.6" />
                  </g>
                ) : null}

                {/* 黑／白／亮銀三隻 3D 圓柱金屬罐（垂直等距排列於 x=344） */}
                {radiationResults.map((res, idx) => {
                  const spec = RADIATION_SURFACES[res.surface.id];
                  const cy = 62 + idx * 58;
                  const tempRatio = clamp((res.finalTempC - 20) / 75, 0.06, 1);
                  const barW = 10 + tempRatio * 84;
                  const isDark = spec.id === 'black_matte';
                  const canGrad =
                    spec.id === 'black_matte'
                      ? 'url(#m05-can-black)'
                      : spec.id === 'white_matte'
                        ? 'url(#m05-can-white)'
                        : 'url(#m05-can-silver)';

                  return (
                    <g key={spec.id} data-testid={`m05-radiation-card-${spec.id}`}>
                      <rect
                        x="344"
                        y={cy - 22}
                        width="76"
                        height="44"
                        rx="8"
                        fill={canGrad}
                        stroke="#334155"
                        strokeWidth="1.8"
                      />
                      {spec.id === 'silver_polished' ? (
                        <rect
                          x="351"
                          y={cy - 17}
                          width="62"
                          height="34"
                          rx="6"
                          fill="#ffffff"
                          fillOpacity="0.82"
                        />
                      ) : null}
                      <text x="382" y={cy - 3} textAnchor="middle" className={`${isDark ? 'fill-white' : 'fill-slate-950'} text-[11px] font-extrabold`}>
                        {spec.id === 'black_matte' ? '黑面罐' : spec.id === 'white_matte' ? '白面罐' : '亮銀罐'}
                      </text>
                      <text x="382" y={cy + 13} textAnchor="middle" className={`${isDark ? 'fill-amber-300' : 'fill-teal-900'} font-mono text-[10px] font-extrabold`}>
                        ε={spec.emissivity.toFixed(2)}
                      </text>

                      {/* 水平動態溫度計與純數據讀數 */}
                      <rect x="428" y={cy - 6} width="104" height="12" rx="6" fill="#ffffff" stroke="#334155" strokeWidth="1.3" />
                      <rect x="430" y={cy - 4} width={barW} height="8" rx="4" fill="#e11d48" />
                      <text x="480" y={cy - 11} textAnchor="middle" className="fill-slate-900 font-mono text-[11.5px] font-extrabold">
                        {res.finalTempC.toFixed(1)}°C ({res.deltaTC >= 0 ? '+' : ''}{res.deltaTC.toFixed(1)}°)
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* 底部輻射互動控制條：吸放熱模式、真空罩開關、擋板開關、燈距滑桿 */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  data-testid="m05-radiation-absorbing"
                  aria-pressed={radiationDirection === 'absorbing'}
                  onClick={() => {
                    setRadiationDirection('absorbing');
                    setRadiationTimeSec(0);
                    setRadiationLampTested(true);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                    radiationDirection === 'absorbing' ? 'border-amber-700 bg-amber-600 text-white' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  開燈吸熱
                </button>
                <button
                  type="button"
                  data-testid="m05-radiation-emitting"
                  aria-pressed={radiationDirection === 'emitting'}
                  onClick={() => {
                    setRadiationDirection('emitting');
                    setRadiationTimeSec(0);
                    setRadiationLampTested(true);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                    radiationDirection === 'emitting' ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  關燈散熱
                </button>
                <button
                  type="button"
                  data-testid="m05-radiation-vacuum-toggle"
                  aria-pressed={radiationMedium === 'vacuum'}
                  onClick={() => {
                    setRadiationMedium((m) => (m === 'air' ? 'vacuum' : 'air'));
                    setRadiationLampTested(true);
                  }}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                    radiationMedium === 'vacuum' ? 'border-sky-700 bg-sky-100 text-sky-950' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{radiationMedium === 'vacuum' ? '真空罩：開啟' : '切換真空罩'}</span>
                </button>
                <button
                  type="button"
                  data-testid="m05-radiation-shield-toggle"
                  aria-pressed={radiationShield}
                  onClick={() => {
                    setRadiationShield((s) => !s);
                    setRadiationLampTested(true);
                  }}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                    radiationShield ? 'border-rose-700 bg-rose-100 text-rose-950' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{radiationShield ? '擋板：已插入' : '插入隔熱擋板'}</span>
                </button>
              </div>

              <label className="flex min-w-[160px] flex-1 items-center gap-2 text-xs font-bold text-slate-800">
                <span className="shrink-0">燈距 {radiationDistanceCm}cm</span>
                <input
                  type="range"
                  data-testid="m05-radiation-distance-slider"
                  min={10}
                  max={40}
                  step={2}
                  value={radiationDistanceCm}
                  onChange={(e) => {
                    setRadiationDistanceCm(Number(e.target.value));
                    setRadiationLampTested(true);
                  }}
                  className="h-11 flex-1 cursor-pointer accent-amber-600"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
