import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_ACTIVATION_ENERGY,
  DEFAULT_LENS_BOUNDS,
  celsiusToKelvin,
  createParticleSystem,
  setParticleSystemTemperature,
  stepParticleSystem,
  type CollisionFlash,
  type Particle,
  type ParticleSimMode,
  type ParticleSystemMetrics,
  type ParticleSystemState,
  type SoluteId,
  type ElectrolyteId,
} from '../../engines/particleEngine';
import {
  formatPhysicalState,
  type PlaybackSpeed,
} from '../../types/simulation';

export interface MicroModeOption {
  id: ParticleSimMode;
  shortLabel: string;
  fullLabel: string;
  description: string;
}

export const MICRO_MODE_OPTIONS: readonly MicroModeOption[] = [
  {
    id: 'thermal',
    shortLabel: '熱運動',
    fullLabel: '熱運動與彈性碰撞',
    description: '分子速率平方與絕對溫度成正比，彈性碰撞維持動能守恆',
  },
  {
    id: 'brownian',
    shortLabel: '布朗',
    fullLabel: '布朗運動',
    description: '大顆花粉微粒受周圍小水分子不對稱撞擊產生隨機軌跡',
  },
  {
    id: 'dissolution',
    shortLabel: '溶解',
    fullLabel: '溶解飽和與動態平衡',
    description: '升溫提高溶解度；飽和時溶解速率等於結晶析出速率',
  },
  {
    id: 'dissociation',
    shortLabel: '離子',
    fullLabel: '離子解離與電中性',
    description: '電解質解離為自由移動的陰陽離子，正負總電荷嚴格等量',
  },
  {
    id: 'reaction',
    shortLabel: '反應',
    fullLabel: '有效碰撞與活化能',
    description: '僅當碰撞動能超越活化能門檻時才形成產物（有效碰撞）',
  },
] as const;

export interface MicroLensOverlayProps {
  /** 目前微觀粒子模擬模式（可受控或非受控） */
  mode?: ParticleSimMode;
  defaultMode?: ParticleSimMode;
  onModeChange?: (mode: ParticleSimMode) => void;
  /** 系統溫度 (°C)，可受控或由內部滑桿控制 */
  temperatureC?: number;
  defaultTemperatureC?: number;
  onTemperatureChange?: (tempC: number) => void;
  /** 溶質種類（dissolution 模式使用） */
  soluteId?: SoluteId;
  /** 電解質種類（dissociation 模式使用） */
  electrolyteId?: ElectrolyteId;
  /** 活化能門檻（reaction 模式使用，供 M08 復用） */
  activationEnergy?: number;
  /** 來自四層狀態 playIntent：預設 false（嚴禁偷偷自動播放） */
  isPlaying?: boolean;
  /** 模擬播放速率倍率 */
  speed?: PlaybackSpeed;
  /** 外部步進計數（按下單步或外部進度推進時驅動粒子步進） */
  stepCount?: number;
  /** 外部累積模擬時間（秒） */
  elapsedTime?: number;
  /** 外部重設訊號 */
  resetSignal?: number;
  /** 隨機種子（確保測試與初始化確定性） */
  seed?: number;
  className?: string;
}

const LOGICAL_SIZE = 240;
const LENS_CX = 114;
const LENS_CY = 114;
const LENS_RADIUS = 102;
const MIN_SLIDER_TEMP_C = -20;
const MAX_SLIDER_TEMP_C = 120;

function drawParticle(
  ctx: CanvasRenderingContext2D,
  p: Particle,
  mode: ParticleSimMode,
  activationEnergy: number,
) {
  const speed = Math.hypot(p.vx, p.vy);

  if (p.species === 'solvent') {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    if (mode === 'dissociation') {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.55)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    return;
  }

  if (p.species === 'solute_solid') {
    const half = p.radius * 0.92;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = '#6d28d9';
    ctx.strokeStyle = '#4c1d95';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-half, -half, half * 2, half * 2, 2.2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(-half + 1.5, -half + 1.5, half * 0.8, 1.8);
    ctx.restore();
    return;
  }

  if (p.species === 'solute_dissolved') {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius + 2.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(139, 92, 246, 0.16)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#8b5cf6';
    ctx.fill();
    ctx.strokeStyle = '#5b21b6';
    ctx.lineWidth = 1;
    ctx.stroke();
    return;
  }

  if (p.species === 'pollen') {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 花粉顆粒表面紋理點與高光
    ctx.fillStyle = 'rgba(146, 64, 14, 0.45)';
    ctx.beginPath();
    ctx.arc(p.x - 4.5, p.y + 3, 1.8, 0, Math.PI * 2);
    ctx.arc(p.x + 5, p.y - 2.5, 1.6, 0, Math.PI * 2);
    ctx.arc(p.x + 1.5, p.y + 5.5, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.beginPath();
    ctx.arc(p.x - 4.5, p.y - 4.5, 3, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (p.species === 'cation' || p.species === 'anion') {
    const isCation = p.species === 'cation';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = isCation ? '#e11d48' : '#0284c7';
    ctx.fill();
    ctx.strokeStyle = isCation ? '#881337' : '#075985';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const chargeText = isCation
      ? p.charge > 1
        ? `${p.charge}+`
        : '+'
      : p.charge < -1
        ? `${Math.abs(p.charge)}-`
        : '−';
    ctx.fillText(chargeText, p.x, p.y + 0.5);
    return;
  }

  // thermal 或 reaction 模式粒子
  const particleKE = 0.5 * p.mass * speed * speed;
  if (
    mode === 'reaction' &&
    (p.species === 'reactant_a' || p.species === 'reactant_b') &&
    particleKE >= activationEnergy * 0.5
  ) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius + 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
    ctx.fill();
  }

  // 輕微速度尾跡線，凸顯高溫快慢差異
  if (speed > 8) {
    const tailLen = Math.min(10, speed * 0.065);
    const ux = p.vx / speed;
    const uy = p.vy / speed;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - ux * tailLen, p.y - uy * tailLen);
    ctx.strokeStyle = 'rgba(15, 118, 110, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  let fillColor = '#0f766e';
  let strokeColor = '#115e59';
  if (p.species === 'gas_b') {
    fillColor = '#0284c7';
    strokeColor = '#0369a1';
  } else if (p.species === 'reactant_a') {
    fillColor = '#f59e0b';
    strokeColor = '#b45309';
  } else if (p.species === 'reactant_b') {
    fillColor = '#2563eb';
    strokeColor = '#1d4ed8';
  } else if (p.species === 'product') {
    fillColor = '#10b981';
    strokeColor = '#047857';
  }

  ctx.beginPath();
  ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(p.x - p.radius * 0.32, p.y - p.radius * 0.32, p.radius * 0.28, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.fill();
}

function drawFlash(ctx: CanvasRenderingContext2D, flash: CollisionFlash) {
  const progress = Math.min(1, flash.age / flash.maxAge);
  const alpha = Math.max(0, 1 - progress);
  const radius = 5 + progress * (flash.kind === 'effective' ? 16 : 9);

  ctx.save();
  ctx.beginPath();
  ctx.arc(flash.x, flash.y, radius, 0, Math.PI * 2);
  if (flash.kind === 'effective') {
    ctx.strokeStyle = `rgba(234, 88, 12, ${alpha})`;
    ctx.lineWidth = 2.4;
  } else if (flash.kind === 'dissolve') {
    ctx.strokeStyle = `rgba(13, 148, 136, ${alpha})`;
    ctx.lineWidth = 1.8;
  } else if (flash.kind === 'precipitate') {
    ctx.strokeStyle = `rgba(124, 58, 237, ${alpha})`;
    ctx.lineWidth = 1.8;
  } else {
    ctx.strokeStyle = `rgba(100, 116, 139, ${alpha * 0.5})`;
    ctx.lineWidth = 1.2;
  }
  ctx.stroke();
  ctx.restore();
}

function renderMicroCanvas(ctx: CanvasRenderingContext2D, state: ParticleSystemState) {
  ctx.clearRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

  ctx.save();
  ctx.beginPath();
  ctx.arc(LENS_CX, LENS_CY, LENS_RADIUS, 0, Math.PI * 2);
  ctx.clip();

  const isAqueous = state.mode === 'dissolution' || state.mode === 'dissociation';
  ctx.fillStyle = isAqueous ? '#eff6ff' : '#f8fafc';
  ctx.fillRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

  // 水溶液半月形液面線（溶解與離子模式）
  if (isAqueous) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(LOGICAL_SIZE, 0);
    ctx.lineTo(LOGICAL_SIZE, 26);
    ctx.quadraticCurveTo(LENS_CX, 33, 0, 26);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, 26);
    ctx.quadraticCurveTo(LENS_CX, 33, LOGICAL_SIZE, 26);
    ctx.strokeStyle = 'rgba(14, 116, 144, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // 顯微鏡十字準線與同心校正圈
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(LENS_CX, 10);
  ctx.lineTo(LENS_CX, LOGICAL_SIZE - 10);
  ctx.moveTo(10, LENS_CY);
  ctx.lineTo(LOGICAL_SIZE - 10, LENS_CY);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(LENS_CX, LENS_CY, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 溶解模式底部晶體託盤底線
  if (state.mode === 'dissolution') {
    const trayY = LENS_CY + LENS_RADIUS * 0.64 + 8;
    ctx.beginPath();
    ctx.moveTo(LENS_CX - 66, trayY);
    ctx.lineTo(LENS_CX + 66, trayY);
    ctx.strokeStyle = 'rgba(109, 40, 217, 0.32)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // 布朗運動花粉隨機軌跡
  if (state.mode === 'brownian' && state.brownianTrail.length > 1) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(state.brownianTrail[0].x, state.brownianTrail[0].y);
    for (let i = 1; i < state.brownianTrail.length; i++) {
      ctx.lineTo(state.brownianTrail[i].x, state.brownianTrail[i].y);
    }
    ctx.strokeStyle = 'rgba(225, 29, 72, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 起點十字標記
    const origin = state.brownianTrail[0];
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#0f766e';
    ctx.fill();
    ctx.restore();
  }

  // 繪製背景溶劑水分子
  for (const p of state.particles) {
    if (p.species === 'solvent') {
      drawParticle(ctx, p, state.mode, state.activationEnergy);
    }
  }

  // 繪製前景粒子（溶質、離子、反應物、花粉）
  for (const p of state.particles) {
    if (p.species !== 'solvent') {
      drawParticle(ctx, p, state.mode, state.activationEnergy);
    }
  }

  // 碰撞閃光與溶解／析出漣漪
  for (const flash of state.collisionFlashes) {
    drawFlash(ctx, flash);
  }

  // 物理不成立遮罩提示
  if (state.validityState.kind === 'invalid') {
    ctx.fillStyle = 'rgba(254, 226, 226, 0.72)';
    ctx.fillRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);
  }

  // 放大鏡玻璃高光弧線
  ctx.beginPath();
  ctx.arc(LENS_CX, LENS_CY, LENS_RADIUS - 7, Math.PI * 1.12, Math.PI * 1.38);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.restore();

  // 放大鏡金屬外環與鏡柄（完全繪製於畫布邊界內避免裁切）
  const handleStart = LENS_CX + (LENS_RADIUS + 2) * Math.SQRT1_2;
  const handleEnd = 225;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(handleStart, handleStart);
  ctx.lineTo(handleEnd, handleEnd);
  ctx.strokeStyle = state.validityState.kind === 'invalid' ? '#be123c' : '#115e59';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(handleStart + 2, handleStart + 2);
  ctx.lineTo(handleEnd - 2, handleEnd - 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(LENS_CX, LENS_CY, LENS_RADIUS, 0, Math.PI * 2);
  ctx.strokeStyle = state.validityState.kind === 'invalid' ? '#be123c' : '#0f766e';
  ctx.lineWidth = 3;
  ctx.stroke();
}

function getModeStatusSummary(
  mode: ParticleSimMode,
  metrics: ParticleSystemMetrics,
): string {
  switch (mode) {
    case 'thermal':
      return `均方根速率 ${metrics.rmsSpeed.toFixed(1)} · 彈性碰撞守恆`;
    case 'brownian':
      return `花粉淨位移 ${metrics.brownianDisplacement.toFixed(1)} · 水分子隨機撞擊`;
    case 'dissolution': {
      const equilibrium =
        metrics.dissolvedCount >= metrics.saturationCapacity && metrics.solidCount > 0;
      const statusText = equilibrium
        ? '動態平衡'
        : metrics.dissolvedCount > metrics.saturationCapacity
          ? '析出結晶中'
          : '淨溶解中';
      return `已溶 ${metrics.dissolvedCount}/${metrics.saturationCapacity} · ${statusText}`;
    }
    case 'dissociation':
      return `+${metrics.totalPositiveCharge} / ${metrics.totalNegativeCharge} · ${
        metrics.isElectricallyNeutral ? '電中性成立' : '電荷未平衡'
      }`;
    case 'reaction': {
      const pct = Math.round(metrics.effectiveCollisionRatio * 100);
      return `有效碰撞 ${metrics.effectiveCollisions}/${metrics.totalCollisions} (${pct}%) · 產物 ${metrics.productCount}`;
    }
  }
}

export function MicroLensOverlay({
  mode: controlledMode,
  defaultMode = 'thermal',
  onModeChange,
  temperatureC: controlledTempC,
  defaultTemperatureC = 25,
  onTemperatureChange,
  soluteId = 'KNO3',
  electrolyteId = 'NaCl',
  activationEnergy = DEFAULT_ACTIVATION_ENERGY,
  isPlaying = false,
  speed = 1,
  stepCount = 0,
  elapsedTime = 0,
  resetSignal = 0,
  seed = 20261216,
  className = '',
}: MicroLensOverlayProps) {
  const [internalMode, setInternalMode] = useState<ParticleSimMode>(defaultMode);
  const [internalTempC, setInternalTempC] = useState<number>(defaultTemperatureC);

  const activeMode = controlledMode ?? internalMode;
  const activeTempC = controlledTempC ?? internalTempC;

  const setMode = useCallback(
    (nextMode: ParticleSimMode) => {
      if (onModeChange) {
        onModeChange(nextMode);
      } else {
        setInternalMode(nextMode);
      }
    },
    [onModeChange],
  );

  const setTemperature = useCallback(
    (nextTemp: number) => {
      if (onTemperatureChange) {
        onTemperatureChange(nextTemp);
      } else {
        setInternalTempC(nextTemp);
      }
    },
    [onTemperatureChange],
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const systemRef = useRef<ParticleSystemState | null>(null);

  if (systemRef.current === null) {
    systemRef.current = createParticleSystem({
      mode: activeMode,
      temperatureC: activeTempC,
      bounds: DEFAULT_LENS_BOUNDS,
      seed,
      soluteId,
      electrolyteId,
      activationEnergy,
    });
  }

  const [metrics, setMetrics] = useState<ParticleSystemMetrics>(
    () => systemRef.current!.metrics,
  );
  const [engineStepCount, setEngineStepCount] = useState<number>(
    () => systemRef.current!.stepCount,
  );
  const [engineElapsedTime, setEngineElapsedTime] = useState<number>(
    () => systemRef.current!.elapsedTime,
  );

  const syncTelemetry = useCallback((sys: ParticleSystemState) => {
    setMetrics(sys.metrics);
    setEngineStepCount(sys.stepCount);
    setEngineElapsedTime(sys.elapsedTime);
  }, []);

  const paintCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const sys = systemRef.current;
    if (!canvas || !sys) return;

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const targetPx = Math.round(LOGICAL_SIZE * dpr);
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderMicroCanvas(ctx, sys);
  }, []);

  // 當模式、溶質、電解質、活化能或重設訊號改變時重建粒子系統（維持暫停，不偷偷播放）
  const prevConfigRef = useRef({
    mode: activeMode,
    soluteId,
    electrolyteId,
    activationEnergy,
    resetSignal,
    seed,
  });

  useEffect(() => {
    const prev = prevConfigRef.current;
    const changed =
      prev.mode !== activeMode ||
      prev.soluteId !== soluteId ||
      prev.electrolyteId !== electrolyteId ||
      prev.activationEnergy !== activationEnergy ||
      prev.resetSignal !== resetSignal ||
      prev.seed !== seed;

    if (changed) {
      prevConfigRef.current = {
        mode: activeMode,
        soluteId,
        electrolyteId,
        activationEnergy,
        resetSignal,
        seed,
      };
      systemRef.current = createParticleSystem({
        mode: activeMode,
        temperatureC: activeTempC,
        bounds: DEFAULT_LENS_BOUNDS,
        seed,
        soluteId,
        electrolyteId,
        activationEnergy,
      });
      syncTelemetry(systemRef.current);
    }
    paintCanvas();
  }, [
    activeMode,
    activeTempC,
    soluteId,
    electrolyteId,
    activationEnergy,
    resetSignal,
    seed,
    paintCanvas,
    syncTelemetry,
  ]);

  // 溫度變化時即時按 √T 比例調整粒子速度與指標，不改變暫停/播放意圖
  useEffect(() => {
    const sys = systemRef.current;
    if (!sys) return;
    if (sys.temperatureC !== activeTempC) {
      systemRef.current = setParticleSystemTemperature(sys, activeTempC);
      syncTelemetry(systemRef.current);
      paintCanvas();
    }
  }, [activeTempC, paintCanvas, syncTelemetry]);

  // 處理外部單步推進與外部歸零重設（僅在 !isPlaying 時同步步進，確保單步後畫布即時更新且保持暫停）
  const prevProgressRef = useRef({ stepCount, elapsedTime });

  useEffect(() => {
    const prev = prevProgressRef.current;
    prevProgressRef.current = { stepCount, elapsedTime };

    // 偵測外部重設回 0 步
    if (stepCount === 0 && prev.stepCount > 0) {
      systemRef.current = createParticleSystem({
        mode: activeMode,
        temperatureC: activeTempC,
        bounds: DEFAULT_LENS_BOUNDS,
        seed,
        soluteId,
        electrolyteId,
        activationEnergy,
      });
      syncTelemetry(systemRef.current);
      paintCanvas();
      return;
    }

    if (!isPlaying && stepCount > prev.stepCount && systemRef.current) {
      const deltaSteps = stepCount - prev.stepCount;
      const rawDt =
        elapsedTime > prev.elapsedTime
          ? elapsedTime - prev.elapsedTime
          : 0.1 * speed * deltaSteps;
      const clampedDt = Math.max(0.03, Math.min(0.4, rawDt));
      systemRef.current = stepParticleSystem(systemRef.current, clampedDt);
      syncTelemetry(systemRef.current);
      paintCanvas();
    }
  }, [
    stepCount,
    elapsedTime,
    isPlaying,
    speed,
    activeMode,
    activeTempC,
    seed,
    soluteId,
    electrolyteId,
    activationEnergy,
    paintCanvas,
    syncTelemetry,
  ]);

  // 60fps requestAnimationFrame 迴圈：嚴格僅在 isPlaying === true 時執行
  useEffect(() => {
    paintCanvas();
    if (!isPlaying) {
      return;
    }

    let rafId = 0;
    let lastTimestamp = performance.now();
    let lastTelemetrySync = lastTimestamp;

    const tick = (now: number) => {
      const rawDt = (now - lastTimestamp) / 1000;
      lastTimestamp = now;
      // 限制單幀最大時間步長避免分頁切換後穿牆，並乘上播放倍率
      const simDt = Math.min(0.035, Math.max(0.001, rawDt)) * speed;

      if (systemRef.current) {
        systemRef.current = stepParticleSystem(systemRef.current, simDt);
        paintCanvas();

        if (now - lastTelemetrySync >= 100) {
          lastTelemetrySync = now;
          syncTelemetry(systemRef.current);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (systemRef.current) {
        syncTelemetry(systemRef.current);
        paintCanvas();
      }
    };
  }, [isPlaying, speed, paintCanvas, syncTelemetry]);

  const kelvinDisplay = useMemo(() => {
    const kState = celsiusToKelvin(activeTempC);
    return formatPhysicalState(kState);
  }, [activeTempC]);

  const activeModeInfo = useMemo(
    () => MICRO_MODE_OPTIONS.find((m) => m.id === activeMode) ?? MICRO_MODE_OPTIONS[0],
    [activeMode],
  );

  const isInvalidTemp = systemRef.current?.validityState.kind === 'invalid';
  const statusSummary = getModeStatusSummary(activeMode, metrics);
  const clampedSliderValue = Math.max(
    MIN_SLIDER_TEMP_C,
    Math.min(MAX_SLIDER_TEMP_C, activeTempC),
  );

  return (
    <div
      data-testid="micro-lens-overlay"
      data-playing={String(isPlaying)}
      data-mode={activeMode}
      data-engine-steps={engineStepCount}
      data-engine-time={engineElapsedTime.toFixed(3)}
      className={`flex flex-1 min-h-0 flex-col gap-1.5 ${className}`}
    >
      {/* 五大微觀模式切換列（全按鈕 >= 44x44 px，支援桌面與平板單指點擊） */}
      <div
        role="tablist"
        aria-label="微觀粒子模擬模式"
        className="grid grid-cols-5 gap-1"
      >
        {MICRO_MODE_OPTIONS.map((option) => {
          const isSelected = option.id === activeMode;
          return (
            <button
              key={option.id}
              type="button"
              role="tab"
              title={`${option.fullLabel}：${option.description}`}
              aria-label={option.fullLabel}
              aria-selected={isSelected}
              data-testid={`micro-mode-${option.id}`}
              onClick={() => setMode(option.id)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border px-1 text-[11px] font-bold leading-none whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                isSelected
                  ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                  : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {option.shortLabel}
            </button>
          );
        })}
      </div>

      {/* 放大鏡 Canvas 視窗 + 粒子數／平均動能／溫度滑桿 */}
      <div className="flex flex-1 min-h-0 items-center gap-2.5">
        <div className="relative h-[118px] w-[118px] shrink-0 sm:h-[124px] sm:w-[124px]">
          <canvas
            ref={canvasRef}
            data-testid="micro-lens-canvas"
            aria-label={`${activeModeInfo.fullLabel} 2D 微觀粒子畫布`}
            className="h-full w-full"
          />
        </div>

        <div className="flex flex-1 min-w-0 flex-col justify-between gap-1">
          {/* 粒子數與平均動能讀數卡 */}
          <div className="grid grid-cols-2 gap-1">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
              <div className="text-[10px] font-semibold text-slate-600">粒子數</div>
              <div
                data-testid="micro-particle-count"
                className="font-mono text-xs font-bold text-slate-900 tabular-nums"
              >
                {metrics.particleCount} 顆
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
              <div className="text-[10px] font-semibold text-slate-600">平均動能</div>
              <div
                data-testid="micro-mean-ke"
                className={`font-mono text-xs font-bold tabular-nums ${
                  isInvalidTemp ? 'text-rose-800' : 'text-teal-900'
                }`}
              >
                {isInvalidTemp
                  ? '物理不成立'
                  : `${metrics.normalizedKineticIndex.toFixed(1)} 單位`}
              </div>
            </div>
          </div>

          {/* 模式動態指標摘要列 */}
          <div
            data-testid="micro-status-summary"
            title={statusSummary}
            className={`truncate rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
              isInvalidTemp
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : 'border-teal-200 bg-teal-50/80 text-teal-900'
            }`}
          >
            {isInvalidTemp ? kelvinDisplay.reason ?? '溫度低於絕對零度' : statusSummary}
          </div>

          {/* 溫度滑桿（高度 44px 符合平板觸控標準） */}
          <label className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-slate-700">
              <span>系統溫度</span>
              <span
                data-testid="micro-temp-readout"
                className={`font-mono font-bold tabular-nums ${
                  isInvalidTemp ? 'text-rose-800' : 'text-slate-900'
                }`}
              >
                {activeTempC} °C ({kelvinDisplay.text})
              </span>
            </div>
            <input
              type="range"
              data-testid="micro-temp-slider"
              min={MIN_SLIDER_TEMP_C}
              max={MAX_SLIDER_TEMP_C}
              step={1}
              value={clampedSliderValue}
              onChange={(e) => setTemperature(Number(e.target.value))}
              aria-label="調整微觀粒子溫度 (°C)"
              aria-valuetext={`${activeTempC} °C (${kelvinDisplay.text})`}
              className="h-11 w-full cursor-pointer touch-none accent-teal-700"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
