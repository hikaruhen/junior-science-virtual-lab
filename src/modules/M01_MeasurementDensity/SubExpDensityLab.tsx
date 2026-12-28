import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowDownToLine,
  Beaker,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  LineChart,
  Pin,
  PlusCircle,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatPhysicalState,
  physicalValue,
  type DataPoint,
} from '../../types/simulation';
import {
  M01_MATERIALS,
  WATER_DENSITY_G_CM3,
  computeDensityState,
  computeDisplacementVolume,
  computeMaterialMvGroups,
  getM01MaterialById,
  matchMaterialByDensity,
  type BuoyancyStatus,
  type DisplacementMethod,
  type M01MaterialId,
} from './m01Engine';
import type { M01DensityObservation } from './m01Missions';
import { MaterialBlockSvg, MaterialThumbnailSvg } from './M01Visuals';

export interface SubExpDensityLabProps {
  onRecordDataPoint?: (point: DataPoint) => void;
  onDensityObserved?: (obs: M01DensityObservation) => void;
}

interface RecordedDensityRow {
  id: string;
  materialId: M01MaterialId;
  materialName: string;
  method: DisplacementMethod;
  massG: number;
  volumeCm3: number;
  densityGCm3: number;
  isValidFullImmersion: boolean;
}

type DensityPopoverTab = 'mv' | 'inquiry' | 'ref' | null;

type DensityDragPayload =
  | { kind: 'from-tray'; materialId: M01MaterialId }
  | { kind: 'from-scale'; materialId: M01MaterialId }
  | { kind: 'from-cylinder'; materialId: M01MaterialId }
  | { kind: 'sinker-from-tray' }
  | { kind: 'sinker-from-cylinder' };

interface DensityDragState {
  payload: DensityDragPayload;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
  hoverZone: 'scale' | 'cylinder' | null;
}

const SINKER_VOLUME_CM3 = 10.0;
const CYLINDER_MAX_ML = 100;
const CYL_TOP_Y = 26;
const CYL_BOTTOM_Y = 234;

const SIZE_MULTIPLIERS = [
  { id: 'xs', label: '0.5×', factor: 0.5 },
  { id: 'small', label: '0.8×', factor: 0.8 },
  { id: 'standard', label: '1.0×', factor: 1.0 },
  { id: 'large', label: '1.3×', factor: 1.3 },
  { id: 'xl', label: '1.6×', factor: 1.6 },
] as const;

const METHOD_OPTIONS: readonly {
  id: DisplacementMethod;
  label: string;
}[] = [
  { id: 'direct', label: '直接投入' },
  { id: 'needle', label: '壓入細針法' },
  { id: 'sinker', label: '重錘法' },
] as const;

const BUOYANCY_CHOICES: readonly { id: BuoyancyStatus; label: string }[] = [
  { id: 'floating', label: '浮於水面 (D < 1)' },
  { id: 'neutrally_buoyant', label: '懸浮水中 (D = 1)' },
  { id: 'sinking', label: '沉入水底 (D > 1)' },
] as const;

const MATERIAL_GUESS_OPTIONS: readonly M01MaterialId[] = [
  'iron',
  'aluminum',
  'copper',
  'wood',
  'styrofoam',
] as const;

function mlToCylY(ml: number): number {
  const clamped = Math.max(0, Math.min(CYLINDER_MAX_ML, ml));
  return CYL_BOTTOM_Y - (clamped / CYLINDER_MAX_ML) * (CYL_BOTTOM_Y - CYL_TOP_Y);
}

export function SubExpDensityLab({
  onRecordDataPoint,
  onDensityObserved,
}: SubExpDensityLabProps) {
  // 初始狀態：物體皆在托盤上，尚未放上電子秤、也尚未投入量筒水中！
  const [selectedMaterialId, setSelectedMaterialId] = useState<M01MaterialId>('aluminum');
  const [sizeFactor, setSizeFactor] = useState<number>(1.0);
  const [onScale, setOnScale] = useState<boolean>(false);
  const [hasWeighedCurrent, setHasWeighedCurrent] = useState<boolean>(false);
  const [inCylinder, setInCylinder] = useState<boolean>(false);
  const [sinkerInCylinder, setSinkerInCylinder] = useState<boolean>(false);
  const [needlePressed, setNeedlePressed] = useState<boolean>(false);
  const [initialWaterMl, setInitialWaterMl] = useState<number>(40);
  const [method, setMethod] = useState<DisplacementMethod>('direct');

  // 投入水中落下／沉浮物理動畫狀態
  const [blockAnimY, setBlockAnimY] = useState<number>(-40);
  const [sinkerAnimY, setSinkerAnimY] = useState<number>(-40);
  const [splashProgress, setSplashProgress] = useState<number>(0); // 0=無水花, 0..1=水花氣泡擴散
  const blockAnimRef = useRef<{
    y: number;
    vy: number;
    rafId: number | null;
    lastTime: number | null;
    splashed: boolean;
  }>({ y: -40, vy: 0, rafId: null, lastTime: null, splashed: false });
  const sinkerAnimRef = useRef<{
    y: number;
    vy: number;
    rafId: number | null;
    lastTime: number | null;
    splashed: boolean;
  }>({ y: -40, vy: 0, rafId: null, lastTime: null, splashed: false });

  // 按需展開的輔助浮動面板
  const [activePopover, setActivePopover] = useState<DensityPopoverTab>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // 拖曳狀態與落點感應區
  const [dragState, setDragState] = useState<DensityDragState | null>(null);
  const scaleZoneRef = useRef<HTMLDivElement | null>(null);
  const cylinderZoneRef = useRef<HTMLDivElement | null>(null);

  // 沉浮預測與未知材質鑑別狀態
  const [predictedBuoyancy, setPredictedBuoyancy] = useState<BuoyancyStatus | null>(null);
  const [buoyancyFeedback, setBuoyancyFeedback] = useState<{
    correct: boolean;
    message: string;
  } | null>(null);
  const [unknownGuessId, setUnknownGuessId] = useState<M01MaterialId | null>(null);
  const [unknownGuessFeedback, setUnknownGuessFeedback] = useState<{
    correct: boolean;
    message: string;
  } | null>(null);

  const [recordedRows, setRecordedRows] = useState<RecordedDensityRow[]>([]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const selectedMaterial = useMemo(
    () => getM01MaterialById(selectedMaterialId),
    [selectedMaterialId],
  );

  const sampleTrueVolumeCm3 = useMemo(
    () => Number((selectedMaterial.defaultVolumeCm3 * sizeFactor).toFixed(1)),
    [selectedMaterial.defaultVolumeCm3, sizeFactor],
  );
  const sampleTrueMassG = useMemo(
    () => Number((sampleTrueVolumeCm3 * selectedMaterial.densityGCm3).toFixed(1)),
    [sampleTrueVolumeCm3, selectedMaterial.densityGCm3],
  );

  const isFloater = selectedMaterial.densityGCm3 < WATER_DENSITY_G_CM3;
  // 浮體未完全沒入的情況：直接投入、或在壓入細針法中還沒壓下、或在重錘法中還沒放入重錘
  const isPartiallyFloating =
    inCylinder &&
    isFloater &&
    (method === 'direct' ||
      (method === 'needle' && !needlePressed) ||
      (method === 'sinker' && !sinkerInCylinder));

  const submergedVolumeCm3 = useMemo(() => {
    if (!isFloater) {
      return sampleTrueVolumeCm3;
    }
    return Number(
      Math.max(0.5, Math.min(sampleTrueVolumeCm3, sampleTrueMassG / WATER_DENSITY_G_CM3)).toFixed(
        1,
      ),
    );
  }, [isFloater, sampleTrueVolumeCm3, sampleTrueMassG]);

  // 靜態目標排水計算（純物理模型）
  const displacementComputation = useMemo(() => {
    if (method === 'sinker') {
      const v1WithSinker = Number((initialWaterMl + SINKER_VOLUME_CM3).toFixed(1));
      if (!sinkerInCylinder && !inCylinder) {
        return {
          result: {
            method,
            objectVolumeCm3: null,
            sinkerVolumeCm3: null,
            totalDisplacedMl: null,
            volumeState: {
              kind: 'paused_condition' as const,
              reason: '請先拖曳重錘入水測 V₁',
            },
          },
          v0: initialWaterMl,
          v1: null as number | null,
          v2: null as number | null,
          targetWaterMl: initialWaterMl,
        };
      }
      if (sinkerInCylinder && !inCylinder) {
        return {
          result: {
            method,
            objectVolumeCm3: null,
            sinkerVolumeCm3: SINKER_VOLUME_CM3,
            totalDisplacedMl: SINKER_VOLUME_CM3,
            volumeState: {
              kind: 'paused_condition' as const,
              reason: `已測重錘 V₁=${v1WithSinker.toFixed(1)} mL，請再拖曳待測物綁上沒入`,
            },
          },
          v0: initialWaterMl,
          v1: v1WithSinker,
          v2: null as number | null,
          targetWaterMl: v1WithSinker,
        };
      }
      if (!sinkerInCylinder && inCylinder) {
        // 還沒放重錘就把物體丟進去：視同直接投入（浮體會漂浮，沉體可沉底但未完成重錘法）
        const displaced = isFloater ? submergedVolumeCm3 : sampleTrueVolumeCm3;
        const finalMl = Number((initialWaterMl + displaced).toFixed(1));
        return {
          result: computeDisplacementVolume({
            method: 'direct',
            initialWaterMl,
            finalWaterMl: finalMl,
            maxCapacityMl: CYLINDER_MAX_ML,
          }),
          v0: initialWaterMl,
          v1: null as number | null,
          v2: finalMl,
          targetWaterMl: finalMl,
        };
      }

      const v2Both = Number((v1WithSinker + sampleTrueVolumeCm3).toFixed(1));
      const result = computeDisplacementVolume({
        method: 'sinker',
        initialWaterMl,
        waterWithSinkerMl: v1WithSinker,
        waterWithSinkerAndObjectMl: v2Both,
        maxCapacityMl: CYLINDER_MAX_ML,
      });
      return {
        result,
        v0: initialWaterMl,
        v1: v1WithSinker,
        v2: v2Both,
        targetWaterMl: v2Both,
      };
    }

    if (!inCylinder) {
      return {
        result: {
          method,
          objectVolumeCm3: null,
          sinkerVolumeCm3: null,
          totalDisplacedMl: null,
          volumeState: { kind: 'paused_condition' as const, reason: '請拖曳物體投入量筒' },
        },
        v0: initialWaterMl,
        v1: null as number | null,
        v2: null as number | null,
        targetWaterMl: initialWaterMl,
      };
    }

    if (method === 'needle') {
      const displaced = isFloater && !needlePressed ? submergedVolumeCm3 : sampleTrueVolumeCm3;
      const finalWaterWithNeedleMl = Number((initialWaterMl + displaced).toFixed(1));
      const result = computeDisplacementVolume({
        method: 'needle',
        initialWaterMl,
        finalWaterWithNeedleMl,
        needleVolumeCm3: 0,
        maxCapacityMl: CYLINDER_MAX_ML,
      });
      return {
        result,
        v0: initialWaterMl,
        v1: finalWaterWithNeedleMl,
        v2: null as number | null,
        targetWaterMl: finalWaterWithNeedleMl,
      };
    }

    // direct
    const displaced = isFloater ? submergedVolumeCm3 : sampleTrueVolumeCm3;
    const finalWaterMl = Number((initialWaterMl + displaced).toFixed(1));
    const result = computeDisplacementVolume({
      method: 'direct',
      initialWaterMl,
      finalWaterMl,
      maxCapacityMl: CYLINDER_MAX_ML,
    });
    return {
      result,
      v0: initialWaterMl,
      v1: finalWaterMl,
      v2: null as number | null,
      targetWaterMl: finalWaterMl,
    };
  }, [
    method,
    initialWaterMl,
    sinkerInCylinder,
    inCylinder,
    isFloater,
    submergedVolumeCm3,
    sampleTrueVolumeCm3,
    needlePressed,
  ]);

  // 計算方塊幾何尺寸（隨同一物質體積縮放，直觀呈現大小差異）
  const blockW = Math.max(34, Math.min(62, 34 + sizeFactor * 16));
  const blockH = Math.max(22, Math.min(54, 16 + sampleTrueVolumeCm3 * 0.68));
  const blockX = 148 - blockW / 2;
  const sinkerH = 22;
  const sinkerTargetY = CYL_BOTTOM_Y - sinkerH - 4;

  const targetWaterY = mlToCylY(Math.min(CYLINDER_MAX_ML, displacementComputation.targetWaterMl));
  const submergedRatio = isPartiallyFloating
    ? Math.max(0.12, Math.min(0.95, selectedMaterial.densityGCm3 / WATER_DENSITY_G_CM3))
    : 1;

  // 方塊最終平衡位置 Y
  const blockTargetY = useMemo(() => {
    if (method === 'sinker' && sinkerInCylinder) {
      return Math.max(targetWaterY + 10, sinkerTargetY - blockH - 16);
    }
    if (method === 'needle' && needlePressed) {
      return Math.min(CYL_BOTTOM_Y - blockH - 12, targetWaterY + 22);
    }
    if (isPartiallyFloating) {
      return targetWaterY - (1 - submergedRatio) * blockH;
    }
    return CYL_BOTTOM_Y - blockH - 4;
  }, [
    method,
    sinkerInCylinder,
    targetWaterY,
    sinkerTargetY,
    blockH,
    needlePressed,
    isPartiallyFloating,
    submergedRatio,
  ]);

  // 觸發短暫水花與氣泡動畫
  const triggerSplash = useCallback(() => {
    let start: number | null = null;
    const duration = 520;
    const step = (now: number) => {
      if (start === null) start = now;
      const p = Math.min(1, (now - start) / duration);
      setSplashProgress(p < 1 ? p : 0);
      if (p < 1) {
        window.requestAnimationFrame(step);
      }
    };
    window.requestAnimationFrame(step);
  }, []);

  // 啟動重錘落下沉入水中動畫
  const startSinkerDrop = useCallback(
    (fromTop: boolean) => {
      const st = sinkerAnimRef.current;
      if (st.rafId !== null) window.cancelAnimationFrame(st.rafId);
      if (fromTop) {
        st.y = -24;
        st.vy = 110;
        st.splashed = false;
        setSinkerAnimY(-24);
      }
      st.lastTime = null;

      const tick = (now: number) => {
        if (st.lastTime === null) st.lastTime = now;
        const dt = Math.min(0.032, Math.max(0.004, (now - st.lastTime) / 1000));
        st.lastTime = now;

        const waterY = mlToCylY(initialWaterMl);
        const inWater = st.y + sinkerH >= waterY;
        if (inWater && !st.splashed) {
          st.splashed = true;
          st.vy *= 0.42;
          triggerSplash();
        }
        const accel = inWater ? 240 - st.vy * 3.8 : 980;
        st.vy += accel * dt;
        st.y += st.vy * dt;

        if (st.y >= sinkerTargetY) {
          st.y = sinkerTargetY;
          st.vy = 0;
          st.rafId = null;
          setSinkerAnimY(sinkerTargetY);
          return;
        }
        setSinkerAnimY(Number(st.y.toFixed(2)));
        st.rafId = window.requestAnimationFrame(tick);
      };
      st.rafId = window.requestAnimationFrame(tick);
    },
    [initialWaterMl, sinkerTargetY, triggerSplash],
  );

  // 啟動待測物落下與沉浮動畫（也用於細針緩緩壓入水中！）
  const startBlockMotion = useCallback(
    (fromTop: boolean, targetY: number, isFloatingTarget: boolean) => {
      const st = blockAnimRef.current;
      if (st.rafId !== null) window.cancelAnimationFrame(st.rafId);
      if (fromTop) {
        st.y = -blockH - 8;
        st.vy = 95;
        st.splashed = false;
        setBlockAnimY(st.y);
      }
      st.lastTime = null;

      const tick = (now: number) => {
        if (st.lastTime === null) st.lastTime = now;
        const dt = Math.min(0.032, Math.max(0.004, (now - st.lastTime) / 1000));
        st.lastTime = now;

        const waterY = mlToCylY(initialWaterMl);
        const inWater = st.y + blockH >= waterY;
        if (inWater && !st.splashed) {
          st.splashed = true;
          st.vy *= 0.45;
          triggerSplash();
        }

        if (isFloatingTarget && inWater) {
          // 浮體阻尼簡諧浮沉，自然停在水面平衡位置
          const k = 38;
          const c = 7.2;
          const accel = -k * (st.y - targetY) - c * st.vy;
          st.vy += accel * dt;
          st.y += st.vy * dt;
          if (Math.abs(st.y - targetY) < 0.35 && Math.abs(st.vy) < 1.2) {
            st.y = targetY;
            st.vy = 0;
            st.rafId = null;
            setBlockAnimY(targetY);
            return;
          }
        } else if (!fromTop) {
          // 細針緩緩壓入或水位微調：平滑阻尼追蹤
          const k = 28;
          const c = 9.5;
          const accel = -k * (st.y - targetY) - c * st.vy;
          st.vy += accel * dt;
          st.y += st.vy * dt;
          if (Math.abs(st.y - targetY) < 0.3 && Math.abs(st.vy) < 1.0) {
            st.y = targetY;
            st.vy = 0;
            st.rafId = null;
            setBlockAnimY(targetY);
            return;
          }
        } else {
          // 沉體或綁重錘自由落水緩降沉底
          const accel = inWater ? 210 - st.vy * 3.6 : 920;
          st.vy += accel * dt;
          st.y += st.vy * dt;
          if (st.y >= targetY) {
            st.y = targetY;
            st.vy = 0;
            st.rafId = null;
            setBlockAnimY(targetY);
            return;
          }
        }

        setBlockAnimY(Number(st.y.toFixed(2)));
        st.rafId = window.requestAnimationFrame(tick);
      };

      st.rafId = window.requestAnimationFrame(tick);
    },
    [blockH, initialWaterMl, triggerSplash],
  );

  // 清除動畫資源
  useEffect(() => {
    const bSt = blockAnimRef.current;
    const sSt = sinkerAnimRef.current;
    return () => {
      if (bSt.rafId !== null) window.cancelAnimationFrame(bSt.rafId);
      if (sSt.rafId !== null) window.cancelAnimationFrame(sSt.rafId);
    };
  }, []);

  // 當已在量筒內的物體因「壓入細針／改變水位／改變尺寸」目標位置變動時，平滑過渡
  useEffect(() => {
    if (!inCylinder) return;
    if (blockAnimRef.current.y < -10) return; // 正在從頂部掉落中
    startBlockMotion(false, blockTargetY, isPartiallyFloating);
  }, [inCylinder, blockTargetY, isPartiallyFloating, startBlockMotion]);

  // 根據當前動畫位置即時計算動態液面高度（讓液面隨著物體入水同步平滑上升！）
  const animatedWaterMl = useMemo(() => {
    let ml = initialWaterMl;
    const baseWaterY = mlToCylY(initialWaterMl);
    if (sinkerInCylinder) {
      const sinkerSubFrac = Math.max(
        0,
        Math.min(1, (sinkerAnimY + sinkerH - baseWaterY) / sinkerH),
      );
      ml += SINKER_VOLUME_CM3 * sinkerSubFrac;
    }
    if (inCylinder) {
      const currentWaterYBeforeBlock = mlToCylY(ml);
      const rawSubFrac = Math.max(
        0,
        Math.min(1, (blockAnimY + blockH - currentWaterYBeforeBlock) / blockH),
      );
      // 浮體未壓入時最大浸入不超過實際排水比例（略允許入水瞬間輕微波動）
      const effectiveDisplaced = isPartiallyFloating
        ? Math.min(sampleTrueVolumeCm3, sampleTrueVolumeCm3 * rawSubFrac)
        : sampleTrueVolumeCm3 * rawSubFrac;
      ml += effectiveDisplaced;
    }
    // 當動畫已停止且位於目標處，精準回傳物理計算值避免浮點毛邊
    if (
      blockAnimRef.current.rafId === null &&
      sinkerAnimRef.current.rafId === null
    ) {
      return displacementComputation.targetWaterMl;
    }
    return Number(Math.min(CYLINDER_MAX_ML + 5, ml).toFixed(1));
  }, [
    initialWaterMl,
    sinkerInCylinder,
    sinkerAnimY,
    inCylinder,
    blockAnimY,
    blockH,
    isPartiallyFloating,
    sampleTrueVolumeCm3,
    displacementComputation.targetWaterMl,
  ]);

  const knownMassG = onScale || hasWeighedCurrent ? sampleTrueMassG : null;
  const scaleDisplayMassG = onScale ? sampleTrueMassG : 0;
  const measuredVolumeCm3 = displacementComputation.result.objectVolumeCm3;

  const densityResult = useMemo(() => {
    if (knownMassG === null || measuredVolumeCm3 === null) {
      return computeDensityState(knownMassG ?? 0, 0);
    }
    return computeDensityState(knownMassG, measuredVolumeCm3);
  }, [knownMassG, measuredVolumeCm3]);

  const volumeFormatted =
    measuredVolumeCm3 !== null
      ? formatPhysicalState(displacementComputation.result.volumeState)
      : { kind: 'paused_condition' as const, text: '—', reason: '請投入量筒測體積' };
  const densityFormatted =
    knownMassG !== null && measuredVolumeCm3 !== null
      ? formatPhysicalState(densityResult.densityState)
      : { kind: 'paused_condition' as const, text: '—', reason: '請完成秤重與排水' };

  const canRecordMeasurement =
    knownMassG !== null &&
    displacementComputation.result.volumeState.kind === 'value' &&
    measuredVolumeCm3 !== null &&
    measuredVolumeCm3 > 0 &&
    densityResult.densityGCm3 !== null;

  const resetInquiryForMaterial = useCallback((matId: M01MaterialId) => {
    setSelectedMaterialId(matId);
    setPredictedBuoyancy(null);
    setBuoyancyFeedback(null);
    setUnknownGuessId(null);
    setUnknownGuessFeedback(null);
  }, []);

  const handleSelectMethod = useCallback((nextMethod: DisplacementMethod) => {
    setMethod(nextMethod);
    setNeedlePressed(false);
    if (nextMethod !== 'sinker') {
      setSinkerInCylinder(false);
    }
  }, []);

  const handleSizeFactorChange = useCallback(
    (nextFactor: number) => {
      setSizeFactor(nextFactor);
      setBuoyancyFeedback(null);
      if (!onScale) {
        // 改變尺寸後質量已變，若不在電子秤上則要求重新秤重
        setHasWeighedCurrent(false);
      }
    },
    [onScale],
  );

  const detectHoverZone = useCallback(
    (clientX: number, clientY: number): 'scale' | 'cylinder' | null => {
      const scaleRect = scaleZoneRef.current?.getBoundingClientRect();
      if (
        scaleRect &&
        clientX >= scaleRect.left &&
        clientX <= scaleRect.right &&
        clientY >= scaleRect.top &&
        clientY <= scaleRect.bottom
      ) {
        return 'scale';
      }
      const cylRect = cylinderZoneRef.current?.getBoundingClientRect();
      if (
        cylRect &&
        clientX >= cylRect.left &&
        clientX <= cylRect.right &&
        clientY >= cylRect.top &&
        clientY <= cylRect.bottom
      ) {
        return 'cylinder';
      }
      return null;
    },
    [],
  );

  // 全域 Pointer 拖曳事件
  useEffect(() => {
    if (!dragState) return;

    const handleMove = (e: PointerEvent) => {
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      const moved = dragState.moved || Math.hypot(dx, dy) >= 6;
      const hoverZone = detectHoverZone(e.clientX, e.clientY);
      setDragState((prev) =>
        prev ? { ...prev, x: e.clientX, y: e.clientY, moved, hoverZone } : null,
      );
    };

    const handleUp = (e: PointerEvent) => {
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      const didDrag = dragState.moved || Math.hypot(dx, dy) >= 6;
      const dropZone = detectHoverZone(e.clientX, e.clientY);
      const { payload } = dragState;

      if (payload.kind === 'sinker-from-tray') {
        if (didDrag && dropZone === 'cylinder') {
          if (method !== 'sinker') {
            setMethod('sinker');
          }
          setSinkerInCylinder(true);
          startSinkerDrop(true);
          showToast(`已投入重錘，水位升至 ${(initialWaterMl + SINKER_VOLUME_CM3).toFixed(1)} mL（V₁）`);
        } else if (!didDrag) {
          showToast('請按住重錘並拖曳投入量筒測出 V₁');
        }
      } else if (payload.kind === 'sinker-from-cylinder') {
        if (!didDrag || dropZone !== 'cylinder') {
          setSinkerInCylinder(false);
          if (method === 'sinker' && inCylinder) {
            // 取出重錘時若浮體仍在水中則會浮上水面
            showToast('已取出重錘');
          }
        }
      } else if (payload.kind === 'from-tray') {
        if (didDrag && dropZone === 'scale') {
          const isNew = payload.materialId !== selectedMaterialId;
          if (isNew) {
            resetInquiryForMaterial(payload.materialId);
            setInCylinder(false);
            setNeedlePressed(false);
          }
          setOnScale(true);
          setHasWeighedCurrent(true);
        } else if (didDrag && dropZone === 'cylinder') {
          const mat = getM01MaterialById(payload.materialId);
          const isNew = payload.materialId !== selectedMaterialId;
          if (isNew) {
            resetInquiryForMaterial(payload.materialId);
            setOnScale(false);
            setHasWeighedCurrent(false);
          }
          setNeedlePressed(false);
          setInCylinder(true);
          const willFloat =
            mat.densityGCm3 < WATER_DENSITY_G_CM3 &&
            (method !== 'sinker' || !sinkerInCylinder);
          const vol = Number((mat.defaultVolumeCm3 * sizeFactor).toFixed(1));
          const bH = Math.max(22, Math.min(54, 16 + vol * 0.68));
          const subR = Math.max(0.12, Math.min(0.95, mat.densityGCm3 / WATER_DENSITY_G_CM3));
          const estWaterMl =
            initialWaterMl +
            (sinkerInCylinder ? SINKER_VOLUME_CM3 : 0) +
            (willFloat ? Math.max(0.5, vol * subR) : vol);
          const estWaterY = mlToCylY(Math.min(CYLINDER_MAX_ML, estWaterMl));
          const estTargetY =
            method === 'sinker' && sinkerInCylinder
              ? Math.max(estWaterY + 10, sinkerTargetY - bH - 16)
              : willFloat
                ? estWaterY - (1 - subR) * bH
                : CYL_BOTTOM_Y - bH - 4;
          startBlockMotion(true, estTargetY, willFloat);

          if (method === 'sinker' && !sinkerInCylinder && mat.densityGCm3 < WATER_DENSITY_G_CM3) {
            showToast('請先將「重錘」拖入量筒測出 V₁，再綁上待測物沒入水中！');
          } else if (method === 'sinker' && sinkerInCylinder) {
            showToast('已將待測物綁上重錘並一同沒入水中（測得 V₂）');
          } else if (method === 'needle' && mat.densityGCm3 < WATER_DENSITY_G_CM3) {
            showToast('浮體先浮在水面，請點擊「用細針壓入水中」觀察水位上升');
          }
        } else if (!didDrag) {
          showToast('請按住待測物並拖曳放上電子秤或投入量筒');
        }
      } else if (payload.kind === 'from-scale') {
        if (didDrag && dropZone === 'cylinder') {
          setOnScale(false);
          setHasWeighedCurrent(true);
          setNeedlePressed(false);
          setInCylinder(true);
          const willFloat = isFloater && (method !== 'sinker' || !sinkerInCylinder);
          const estWaterMl =
            initialWaterMl +
            (sinkerInCylinder ? SINKER_VOLUME_CM3 : 0) +
            (willFloat ? submergedVolumeCm3 : sampleTrueVolumeCm3);
          const estWaterY = mlToCylY(Math.min(CYLINDER_MAX_ML, estWaterMl));
          const estTargetY =
            method === 'sinker' && sinkerInCylinder
              ? Math.max(estWaterY + 10, sinkerTargetY - blockH - 16)
              : willFloat
                ? estWaterY - (1 - Math.max(0.12, selectedMaterial.densityGCm3)) * blockH
                : CYL_BOTTOM_Y - blockH - 4;
          startBlockMotion(true, estTargetY, willFloat);
          if (method === 'sinker' && !sinkerInCylinder && isFloater) {
            showToast('請先將「重錘」拖入量筒測出 V₁，再綁上待測物！');
          } else if (method === 'needle' && isFloater) {
            showToast('請點擊「用細針壓入水中」讓浮體完全沒入');
          }
        } else if (!didDrag || dropZone !== 'scale') {
          setOnScale(false);
        }
      } else if (payload.kind === 'from-cylinder') {
        if (didDrag && dropZone === 'scale') {
          setInCylinder(false);
          setNeedlePressed(false);
          setOnScale(true);
          setHasWeighedCurrent(true);
        } else if (!didDrag || dropZone !== 'cylinder') {
          setInCylinder(false);
          setNeedlePressed(false);
        }
      }

      setDragState(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [
    dragState,
    detectHoverZone,
    selectedMaterialId,
    selectedMaterial.densityGCm3,
    resetInquiryForMaterial,
    showToast,
    method,
    sinkerInCylinder,
    inCylinder,
    initialWaterMl,
    sizeFactor,
    isFloater,
    submergedVolumeCm3,
    sampleTrueVolumeCm3,
    blockH,
    sinkerTargetY,
    startSinkerDrop,
    startBlockMotion,
  ]);

  const startDrag = useCallback(
    (payload: DensityDragPayload, e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragState({
        payload,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: false,
        hoverZone: detectHoverZone(e.clientX, e.clientY),
      });
    },
    [detectHoverZone],
  );

  const handleRecordPoint = useCallback(() => {
    if (
      !canRecordMeasurement ||
      knownMassG === null ||
      measuredVolumeCm3 === null ||
      densityResult.densityGCm3 === null
    ) {
      showToast('請先將待測物分別拖曳至電子秤與量筒完成量測');
      return;
    }

    const obsId = `m01-vm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const isValidFullImmersion = !isPartiallyFloating;
    const methodLabel =
      method === 'direct' ? '直接排水' : method === 'needle' ? '壓入細針法' : '重錘法';

    const newRow: RecordedDensityRow = {
      id: obsId,
      materialId: selectedMaterial.id,
      materialName: selectedMaterial.name,
      method,
      massG: knownMassG,
      volumeCm3: measuredVolumeCm3,
      densityGCm3: densityResult.densityGCm3,
      isValidFullImmersion,
    };

    setRecordedRows((prev) => [...prev, newRow]);

    onDensityObserved?.({
      id: obsId,
      materialId: selectedMaterial.id,
      materialName: selectedMaterial.name,
      isUnknown: selectedMaterial.isUnknown,
      massG: knownMassG,
      volumeCm3: measuredVolumeCm3,
      measuredDensityGCm3: densityResult.densityGCm3,
      method,
      isValidFullImmersion,
    });

    onRecordDataPoint?.({
      id: obsId,
      t: measuredVolumeCm3,
      series: {
        mass: physicalValue(knownMassG, { unit: 'g', precision: 1 }),
      },
      note: `${selectedMaterial.name} · ${methodLabel}${isPartiallyFloating ? '（未完全沒入）' : ''} · D=${densityResult.densityGCm3.toFixed(2)}`,
    });
    showToast(`已記錄 ${selectedMaterial.name} (V=${measuredVolumeCm3.toFixed(1)}, M=${knownMassG.toFixed(1)})`);
  }, [
    canRecordMeasurement,
    knownMassG,
    measuredVolumeCm3,
    densityResult.densityGCm3,
    isPartiallyFloating,
    method,
    selectedMaterial,
    onDensityObserved,
    onRecordDataPoint,
    showToast,
  ]);

  const handleVerifyBuoyancy = useCallback(() => {
    if (!predictedBuoyancy) {
      setBuoyancyFeedback({
        correct: false,
        message: '請先點選一個沉浮預測選項，再進行驗證。',
      });
      return;
    }
    const actualBuoyancy = computeDensityState(
      sampleTrueMassG,
      sampleTrueVolumeCm3,
    ).buoyancy;
    const correct = predictedBuoyancy === actualBuoyancy;
    const dStr = selectedMaterial.densityGCm3.toFixed(2);
    setBuoyancyFeedback({
      correct,
      message: correct
        ? `預測正確！${selectedMaterial.name}密度 ${dStr} g/cm³（${
            actualBuoyancy === 'floating' ? '< 水 1.00' : '> 水 1.00'
          }），會${actualBuoyancy === 'floating' ? '浮於水面' : '沉入水底'}。`
        : `預測與實際不符：${selectedMaterial.name}密度 ${dStr} g/cm³，應${
            actualBuoyancy === 'floating' ? '浮於水面' : '沉入水底'
          }。`,
    });
  }, [predictedBuoyancy, sampleTrueMassG, sampleTrueVolumeCm3, selectedMaterial]);

  const handleCheckUnknownMaterial = useCallback(
    (guessId: M01MaterialId) => {
      setUnknownGuessId(guessId);
      const matched = matchMaterialByDensity(selectedMaterial.densityGCm3);
      const guessedMat = getM01MaterialById(guessId);
      const isCorrect =
        selectedMaterial.actualMaterialId === guessId || matched?.id === guessId;

      setUnknownGuessFeedback({
        correct: isCorrect,
        message: isCorrect
          ? `鑑別正確！${selectedMaterial.name} 測得密度約 ${selectedMaterial.densityGCm3.toFixed(2)} g/cm³，對應材質為「${guessedMat.name}」。`
          : `再比對看看：${guessedMat.name} 密度為 ${guessedMat.densityGCm3.toFixed(2)} g/cm³，與測得的 ${
              densityResult.densityGCm3 !== null ? densityResult.densityGCm3.toFixed(2) : '—'
            } g/cm³ 不同。`,
      });
    },
    [selectedMaterial, densityResult.densityGCm3],
  );

  // 依材質分組的 M-V 正比資料
  const mvGroups = useMemo(() => computeMaterialMvGroups(recordedRows), [recordedRows]);

  const currentWaterMlClamped = Math.min(CYLINDER_MAX_ML, animatedWaterMl);
  const waterSurfaceY = mlToCylY(currentWaterMlClamped);
  const isOverflow = displacementComputation.result.volumeState.kind === 'unmodeled';

  const togglePopover = (tab: Exclude<DensityPopoverTab, null>) => {
    setActivePopover((prev) => (prev === tab ? null : tab));
  };

  const isDragging = dragState !== null && dragState.moved;
  const isDraggingSinker =
    dragState?.payload.kind === 'sinker-from-tray' ||
    dragState?.payload.kind === 'sinker-from-cylinder';
  const scaleHighlighted = isDragging && !isDraggingSinker && dragState.hoverZone === 'scale';
  const cylinderHighlighted = isDragging && dragState.hoverZone === 'cylinder';

  // 重錘法步驟進度
  const sinkerStepIndex = !sinkerInCylinder ? 1 : !inCylinder ? 2 : 3;

  return (
    <div
      data-testid="m01-subexp-density"
      className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      {/* 頂部控制列：排水方式 ＋ 同一物質尺寸調整 ＋ 按需面板 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-300 bg-white px-2.5 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 排水方式切換 */}
          <div
            role="tablist"
            aria-label="排水法測量方式"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
          >
            {METHOD_OPTIONS.map((opt) => {
              const active = method === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  data-testid={`m01-method-${opt.id}`}
                  aria-selected={active}
                  onClick={() => handleSelectMethod(opt.id)}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-sky-700 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {opt.id === 'needle' ? (
                    <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : opt.id === 'sinker' ? (
                    <Anchor className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Beaker className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* 顯眼的同一物質大小調整列（驗證 M-V 成正比） */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50/70 px-1.5 py-0.5">
            <span className="px-1 text-xs font-extrabold text-sky-950 whitespace-nowrap">
              樣本大小
            </span>
            {SIZE_MULTIPLIERS.map((sz) => {
              const active = Math.abs(sizeFactor - sz.factor) < 0.01;
              return (
                <button
                  key={sz.id}
                  type="button"
                  data-testid={`m01-size-${sz.id}`}
                  aria-pressed={active}
                  onClick={() => handleSizeFactorChange(sz.factor)}
                  className={`min-h-[44px] min-w-[44px] rounded-lg px-2 font-mono text-xs font-extrabold transition-colors ${
                    active ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-800 hover:bg-white'
                  }`}
                >
                  {sz.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 右側按需展開面板鈕 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m01-density-toggle-inquiry"
            aria-pressed={activePopover === 'inquiry'}
            onClick={() => togglePopover('inquiry')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
              activePopover === 'inquiry'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{selectedMaterial.isUnknown ? '未知鑑別' : '沉浮預測'}</span>
          </button>

          <button
            type="button"
            data-testid="m01-density-toggle-mv"
            aria-pressed={activePopover === 'mv'}
            onClick={() => togglePopover('mv')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
              activePopover === 'mv'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <LineChart className="h-3.5 w-3.5" aria-hidden="true" />
            <span>M-V 正比圖</span>
            {recordedRows.length > 0 ? (
              <span className="rounded-full bg-teal-600 px-1.5 py-0.5 font-mono text-[11px] leading-none text-white">
                {recordedRows.length}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            data-testid="m01-ref-density-toggle"
            aria-expanded={activePopover === 'ref'}
            onClick={() => togglePopover('ref')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
              activePopover === 'ref'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>密度表</span>
          </button>
        </div>
      </div>

      {/* ==================== 巨幅雙儀器主舞台 ==================== */}
      <div className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
        {/* 教室投影級超大字讀數條 */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 font-mono">
            <span className="rounded-xl border-2 border-slate-300 bg-slate-50 px-3.5 py-1 text-xl font-black text-slate-900 tabular-nums sm:text-2xl">
              M ={' '}
              <span data-testid="m01-density-mass-value">
                {knownMassG !== null ? `${knownMassG.toFixed(1)} g` : '—'}
              </span>
            </span>
            <span className="rounded-xl border-2 border-sky-300 bg-sky-50 px-3.5 py-1 text-xl font-black text-sky-900 tabular-nums sm:text-2xl">
              V = <span data-testid="m01-density-volume-value">{volumeFormatted.text}</span>
            </span>
            <span className="rounded-xl border-2 border-teal-400 bg-teal-50 px-3.5 py-1 text-xl font-black text-teal-950 tabular-nums sm:text-2xl">
              D = <span data-testid="m01-density-result-value">{densityFormatted.text}</span>
            </span>
          </div>

          <label className="flex min-h-[44px] items-center gap-2.5 text-base font-black text-slate-800 sm:text-lg">
            <span className="shrink-0 font-mono">V₀ = {initialWaterMl} mL</span>
            <input
              type="range"
              data-testid="m01-initial-water-slider"
              min={25}
              max={60}
              step={5}
              value={initialWaterMl}
              onChange={(e) => setInitialWaterMl(Number(e.target.value))}
              className="h-11 w-28 cursor-pointer accent-sky-700 sm:w-36"
              aria-label="調整量筒初始水量"
            />
          </label>
        </div>

        {/* 重錘法即時步驟導引條 */}
        {method === 'sinker' ? (
          <div
            data-testid="m01-sinker-guide-bar"
            className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-300 bg-teal-50/90 px-3 py-1 text-xs font-bold text-teal-950 sm:text-sm"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-teal-700 px-2 py-0.5 text-white">
                ① 裝水 V₀={initialWaterMl} mL
              </span>
              <span>→</span>
              <span
                className={`rounded-md px-2 py-0.5 ${
                  sinkerStepIndex >= 2
                    ? 'bg-teal-700 text-white'
                    : 'border border-teal-400 bg-white text-teal-900'
                }`}
              >
                ② 拖入重錘 {sinkerInCylinder ? `V₁=${(initialWaterMl + SINKER_VOLUME_CM3).toFixed(1)} mL` : '（待放入）'}
              </span>
              <span>→</span>
              <span
                className={`rounded-md px-2 py-0.5 ${
                  sinkerStepIndex >= 3
                    ? 'bg-teal-700 text-white'
                    : 'border border-teal-400 bg-white text-teal-900'
                }`}
              >
                ③ 綁上待測物沒入 {sinkerInCylinder && inCylinder && displacementComputation.v2 !== null ? `V₂=${displacementComputation.v2.toFixed(1)} mL` : '（待投入）'}
              </span>
            </div>
            {sinkerInCylinder && inCylinder && displacementComputation.v1 !== null && displacementComputation.v2 !== null ? (
              <span className="font-mono text-sm font-black text-teal-900">
                V物 = V₂ − V₁ = {(displacementComputation.v2 - displacementComputation.v1).toFixed(1)} cm³
              </span>
            ) : null}
          </div>
        ) : null}

        {/* 浮體直接投入誤差警告（或壓入細針法下壓動作條） */}
        {isPartiallyFloating ? (
          <div
            data-testid="m01-floating-error-warning"
            className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-950 sm:text-sm"
          >
            <div className="flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                {method === 'needle'
                  ? `浮體目前浮於水面（僅浸入 ${submergedVolumeCm3.toFixed(1)} cm³），請用細針將其壓入水中！`
                  : method === 'sinker'
                    ? '尚未先放入重錘！請先從下方托盤拖曳「重錘」投入量筒測出 V₁。'
                    : `浮體僅浸入 ${submergedVolumeCm3.toFixed(1)} / ${sampleTrueVolumeCm3.toFixed(1)} cm³，請改用壓入細針法或重錘法`}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {method === 'needle' ? (
                <button
                  type="button"
                  data-testid="m01-needle-press-btn"
                  onClick={() => setNeedlePressed(true)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg bg-rose-700 px-3 text-xs font-bold text-white shadow-sm hover:bg-rose-800"
                >
                  <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
                  <span>用細針壓入水中</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="m01-switch-to-needle-btn"
                    onClick={() => handleSelectMethod('needle')}
                    className="min-h-[44px] min-w-[44px] rounded-lg border border-amber-700 bg-white px-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
                  >
                    改用壓入細針法
                  </button>
                  <button
                    type="button"
                    data-testid="m01-switch-to-sinker-btn"
                    onClick={() => handleSelectMethod('sinker')}
                    className="min-h-[44px] min-w-[44px] rounded-lg border border-amber-700 bg-white px-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
                  >
                    改用重錘法
                  </button>
                </>
              )}
            </div>
          </div>
        ) : null}

        {/* 輕量操作提示 */}
        {toastMsg ? (
          <div
            data-testid="m01-density-toast"
            className="pointer-events-none absolute left-1/2 top-14 z-20 -translate-x-1/2 rounded-full border border-slate-700 bg-slate-900/90 px-4 py-1.5 text-sm font-bold text-white shadow-lg"
          >
            {toastMsg}
          </div>
        ) : null}

        {/* 雙儀器並排大畫布 */}
        <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 sm:grid-cols-12">
          {/* 左：電子天平拖曳放置區 */}
          <div
            ref={scaleZoneRef}
            data-testid="m01-density-scale-dropzone"
            className={`relative flex min-h-0 flex-col items-center justify-center overflow-hidden rounded-xl border-2 p-2 transition-colors sm:col-span-5 ${
              scaleHighlighted
                ? 'border-dashed border-sky-600 bg-sky-50/90'
                : isDragging && !isDraggingSinker
                  ? 'border-dashed border-sky-300 bg-sky-50/40'
                  : 'border-slate-200 bg-slate-50/75'
            }`}
          >
            {isDragging && !isDraggingSinker ? (
              <span className="pointer-events-none absolute left-3 top-2 rounded-full bg-sky-700 px-3 py-1 text-xs font-bold text-white">
                放開以測質量
              </span>
            ) : !onScale && hasWeighedCurrent ? (
              <span className="pointer-events-none absolute left-3 top-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1 font-mono text-sm font-extrabold text-emerald-900">
                已記質量 {sampleTrueMassG.toFixed(1)} g
              </span>
            ) : null}

            <svg
              viewBox="0 0 260 210"
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full select-none"
              role="img"
              aria-label={`電子天平讀數 ${scaleDisplayMassG.toFixed(1)} 公克`}
            >
              {/* 秤體與超大字 LED 螢幕 */}
              <rect x={22} y={130} width={216} height={66} rx={12} fill="#334155" />
              <rect x={38} y={141} width={184} height={44} rx={8} fill="#0f172a" />
              <text
                x={130}
                y={173}
                textAnchor="middle"
                fill="#34d399"
                fontFamily="ui-monospace, monospace"
                fontSize={30}
                fontWeight={900}
              >
                {scaleDisplayMassG.toFixed(1)} g
              </text>
              {/* 支撐柱與不鏽鋼秤盤 */}
              <rect x={112} y={110} width={36} height={22} fill="#64748b" />
              <path
                d="M 46 102 H 214 L 204 112 H 56 Z"
                fill="#cbd5e1"
                stroke="#475569"
                strokeWidth={1.6}
              />

              {onScale ? (
                <g
                  data-testid="m01-density-scale-object"
                  onPointerDown={(e) =>
                    startDrag({ kind: 'from-scale', materialId: selectedMaterial.id }, e)
                  }
                  style={{ touchAction: 'none' }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <MaterialBlockSvg
                    materialId={selectedMaterial.id}
                    x={130 - (blockW * 1.25) / 2}
                    y={102 - blockH * 1.25}
                    width={blockW * 1.25}
                    height={blockH * 1.25}
                    idPrefix="density-scale"
                  />
                </g>
              ) : (
                <text
                  x={130}
                  y={76}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize={16}
                  fontWeight={800}
                >
                  拖曳待測物至此秤重
                </text>
              )}
            </svg>
          </div>

          {/* 右：100 mL 量筒拖曳排水大視窗 */}
          <div
            ref={cylinderZoneRef}
            data-testid="m01-density-cylinder-dropzone"
            className={`relative flex min-h-0 flex-col items-center justify-center overflow-hidden rounded-xl border-2 p-2 transition-colors sm:col-span-7 ${
              cylinderHighlighted
                ? 'border-dashed border-teal-600 bg-teal-50/85'
                : isDragging
                  ? 'border-dashed border-teal-300 bg-teal-50/35'
                  : 'border-slate-200 bg-slate-50/75'
            }`}
          >
            {isDragging ? (
              <span className="pointer-events-none absolute left-3 top-2 rounded-full bg-teal-700 px-3 py-1 text-xs font-bold text-white">
                {isDraggingSinker ? '放開以投入重錘測 V₁' : '放開以投入量筒'}
              </span>
            ) : !inCylinder && !sinkerInCylinder ? (
              <span className="pointer-events-none absolute left-3 top-2 rounded-xl border border-slate-200 bg-white/90 px-3 py-1 text-xs font-bold text-slate-600">
                {method === 'sinker'
                  ? '步驟：先拖曳「重錘」投入，再拖曳待測物綁上'
                  : '拖曳待測物至量筒上方放開，觀察落水與水位變化'}
              </span>
            ) : null}

            {/* 教室投影級超大字液面讀數 */}
            <div className="pointer-events-none absolute right-3 top-2 rounded-xl border-2 border-sky-300 bg-white/95 px-3 py-1 font-mono text-xl font-black text-sky-900 shadow-sm sm:text-2xl">
              {isOverflow
                ? '超出 100 mL'
                : `液面 ${animatedWaterMl.toFixed(1)} mL`}
            </div>

            {/* 壓入細針法已壓下時提供鬆開鈕 */}
            {method === 'needle' && inCylinder && isFloater && needlePressed ? (
              <button
                type="button"
                data-testid="m01-needle-release-btn"
                onClick={() => setNeedlePressed(false)}
                className="absolute bottom-2.5 right-3 z-10 inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 shadow-sm hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>移開細針</span>
              </button>
            ) : null}

            <svg
              viewBox="0 0 390 264"
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full max-h-full select-none"
              role="img"
              aria-label={`量筒排水法，初始水位 ${initialWaterMl} mL，目前液面 ${animatedWaterMl.toFixed(1)} mL`}
            >
              <defs>
                <clipPath id="density-cyl-interior">
                  <rect x={95} y={-40} width={106} height={278} />
                </clipPath>
              </defs>

              {/* 底座 */}
              <rect x={78} y={242} width={140} height={15} rx={5} fill="#64748b" />
              {/* 玻璃筒身 */}
              <rect
                x={94}
                y={18}
                width={108}
                height={224}
                rx={6}
                fill="#ffffff"
                stroke="#334155"
                strokeWidth={2.4}
              />

              {/* 水柱與凹液面 */}
              {!isOverflow ? (
                <g>
                  <path
                    d={`M 96 ${waterSurfaceY - 3} Q 148 ${waterSurfaceY + 5} 200 ${waterSurfaceY - 3} L 200 240 L 96 240 Z`}
                    fill="#bae6fd"
                    opacity={0.82}
                  />
                  <path
                    d={`M 96 ${waterSurfaceY - 3} Q 148 ${waterSurfaceY + 5} 200 ${waterSurfaceY - 3}`}
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth={2.8}
                  />
                </g>
              ) : (
                <rect x={96} y={20} width={104} height={220} fill="#fecdd3" opacity={0.7} />
              )}

              {/* 入水水花波紋與氣泡特效 */}
              {splashProgress > 0 && !isOverflow ? (
                <g opacity={1 - splashProgress}>
                  <ellipse
                    cx={148}
                    cy={waterSurfaceY}
                    rx={12 + splashProgress * 34}
                    ry={3 + splashProgress * 4}
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth={2}
                  />
                  <circle cx={136 - splashProgress * 12} cy={waterSurfaceY - 6 - splashProgress * 18} r={3} fill="#38bdf8" />
                  <circle cx={162 + splashProgress * 10} cy={waterSurfaceY - 4 - splashProgress * 22} r={2.5} fill="#38bdf8" />
                  <circle cx={148} cy={waterSurfaceY + 12 - splashProgress * 10} r={2.5} fill="#ffffff" />
                </g>
              ) : null}

              {/* V0 虛線基準與大字標示 */}
              <line
                x1={94}
                y1={mlToCylY(initialWaterMl)}
                x2={202}
                y2={mlToCylY(initialWaterMl)}
                stroke="#0f766e"
                strokeWidth={2}
                strokeDasharray="5 4"
              />
              <text
                x={212}
                y={mlToCylY(initialWaterMl) + 6}
                fill="#0f766e"
                fontFamily="ui-monospace, monospace"
                fontSize={17}
                fontWeight={900}
              >
                V₀ = {initialWaterMl} mL
              </text>

              {/* 重錘法 V1 虛線基準（當 V2 也存在時同步顯示 V1 方便相減！） */}
              {method === 'sinker' && sinkerInCylinder && inCylinder && !isOverflow && displacementComputation.v1 !== null ? (
                <g>
                  <line
                    x1={94}
                    y1={mlToCylY(displacementComputation.v1)}
                    x2={202}
                    y2={mlToCylY(displacementComputation.v1)}
                    stroke="#7c3aed"
                    strokeWidth={1.8}
                    strokeDasharray="4 4"
                  />
                  <text
                    x={212}
                    y={mlToCylY(displacementComputation.v1) + 6}
                    fill="#7c3aed"
                    fontFamily="ui-monospace, monospace"
                    fontSize={16}
                    fontWeight={900}
                  >
                    V₁ = {displacementComputation.v1.toFixed(1)} mL
                  </text>
                </g>
              ) : null}

              {/* 目前液面大字標記 */}
              {!isOverflow && animatedWaterMl > initialWaterMl + 0.2 ? (
                <g>
                  <line
                    x1={202}
                    y1={waterSurfaceY}
                    x2={220}
                    y2={waterSurfaceY}
                    stroke="#0369a1"
                    strokeWidth={2.6}
                  />
                  <text
                    x={224}
                    y={waterSurfaceY + 6}
                    fill="#0369a1"
                    fontFamily="ui-monospace, monospace"
                    fontSize={17}
                    fontWeight={900}
                  >
                    {method === 'sinker' && sinkerInCylinder && inCylinder
                      ? `V₂ = ${animatedWaterMl.toFixed(1)} mL`
                      : `V₁ = ${animatedWaterMl.toFixed(1)} mL`}
                  </text>
                </g>
              ) : null}

              {/* 0~100 mL 大字刻度 */}
              {Array.from({ length: 11 }, (_, idx) => idx * 10).map((ml) => {
                const y = mlToCylY(ml);
                return (
                  <g key={ml}>
                    <line x1={94} y1={y} x2={114} y2={y} stroke="#334155" strokeWidth={1.8} />
                    <text
                      x={86}
                      y={y + 5.5}
                      textAnchor="end"
                      fill="#0f172a"
                      fontFamily="ui-monospace, monospace"
                      fontSize={15}
                      fontWeight={800}
                    >
                      {ml}
                    </text>
                  </g>
                );
              })}

              {/* 筒內物件層（剪裁於筒內，含重錘、細線、待測物與細針） */}
              <g clipPath="url(#density-cyl-interior)">
                {/* 重錘 */}
                {sinkerInCylinder && !isOverflow ? (
                  <g
                    data-testid="m01-density-cylinder-sinker"
                    onPointerDown={(e) => startDrag({ kind: 'sinker-from-cylinder' }, e)}
                    style={{ touchAction: 'none' }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <rect
                      x={128}
                      y={sinkerAnimY}
                      width={40}
                      height={sinkerH}
                      rx={5}
                      fill="#334155"
                      stroke="#0f172a"
                      strokeWidth={1.6}
                    />
                    <text
                      x={148}
                      y={sinkerAnimY + 15}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize={11.5}
                      fontWeight={800}
                    >
                      重錘
                    </text>
                    {/* 細線連接重錘與待測物 */}
                    {method === 'sinker' && inCylinder ? (
                      <line
                        x1={148}
                        y1={blockAnimY + blockH}
                        x2={148}
                        y2={sinkerAnimY}
                        stroke="#475569"
                        strokeWidth={2}
                      />
                    ) : null}
                  </g>
                ) : null}

                {/* 待測物方塊 */}
                {inCylinder && !isOverflow ? (
                  <g
                    data-testid="m01-density-cylinder-object"
                    onPointerDown={(e) =>
                      startDrag({ kind: 'from-cylinder', materialId: selectedMaterial.id }, e)
                    }
                    style={{ touchAction: 'none' }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <MaterialBlockSvg
                      materialId={selectedMaterial.id}
                      x={blockX}
                      y={blockAnimY}
                      width={blockW}
                      height={blockH}
                      idPrefix="density-cyl"
                    />
                  </g>
                ) : null}

                {/* 壓入細針（壓下時插入方塊頂端；未壓下時懸於上方等待點擊壓入） */}
                {method === 'needle' && inCylinder && isFloater && !isOverflow ? (
                  <g
                    onClick={() => setNeedlePressed((prev) => !prev)}
                    className="cursor-pointer"
                  >
                    <line
                      x1={148}
                      y1={needlePressed ? 0 : -14}
                      x2={148}
                      y2={needlePressed ? blockAnimY + 6 : Math.max(24, blockAnimY - 12)}
                      stroke="#be123c"
                      strokeWidth={2.8}
                    />
                    <circle
                      cx={148}
                      cy={needlePressed ? 10 : 12}
                      r={6}
                      fill="#be123c"
                    />
                  </g>
                ) : null}
              </g>
            </svg>
          </div>
        </div>
      </div>

      {/* ==================== 底部擬真材質拖曳托盤（重錘法時附獨立「重錘」）+ 記錄鈕 ==================== */}
      <div
        data-testid="m01-density-specimen-tray"
        className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-300 bg-white px-2 py-1.5 shadow-sm"
      >
        <div
          className={`grid flex-1 gap-1.5 ${
            method === 'sinker'
              ? 'grid-cols-4 sm:grid-cols-8'
              : 'grid-cols-4 sm:grid-cols-7'
          }`}
        >
          {method === 'sinker' ? (
            <button
              type="button"
              data-testid="m01-drag-sinker"
              aria-pressed={sinkerInCylinder}
              onPointerDown={(e) => startDrag({ kind: 'sinker-from-tray' }, e)}
              style={{ touchAction: 'none' }}
              className={`flex min-h-[54px] min-w-[44px] cursor-grab select-none flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-1 py-1 text-xs font-extrabold transition-colors active:cursor-grabbing ${
                sinkerInCylinder
                  ? 'border-teal-700 bg-teal-50 text-teal-950'
                  : 'border-slate-700 bg-slate-800 text-white hover:bg-slate-700'
              }`}
            >
              <Anchor className="h-6 w-6 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full leading-tight">
                {sinkerInCylinder ? '重錘(在水中)' : '重錘 10cm³'}
              </span>
            </button>
          ) : null}

          {M01_MATERIALS.map((mat) => {
            const isSelected = mat.id === selectedMaterialId && (onScale || inCylinder);
            return (
              <button
                key={mat.id}
                type="button"
                data-testid={`m01-material-${mat.id}`}
                aria-pressed={isSelected}
                onPointerDown={(e) =>
                  startDrag({ kind: 'from-tray', materialId: mat.id }, e)
                }
                style={{ touchAction: 'none' }}
                className={`flex min-h-[54px] min-w-[44px] cursor-grab select-none flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1 text-xs font-bold transition-colors active:cursor-grabbing ${
                  isSelected
                    ? 'border-teal-700 bg-teal-50 text-teal-950 ring-1 ring-teal-600/30'
                    : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-teal-400 hover:bg-white'
                }`}
              >
                <MaterialThumbnailSvg materialId={mat.id} className="h-7 w-8 shrink-0" />
                <span className="truncate max-w-full leading-tight">
                  {mat.id === 'unknown_a'
                    ? '未知 A'
                    : mat.id === 'unknown_b'
                      ? '未知 B'
                      : mat.id === 'styrofoam'
                        ? '保麗龍'
                        : mat.name}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="m01-record-vm-btn"
          disabled={!canRecordMeasurement}
          onClick={handleRecordPoint}
          className="inline-flex min-h-[54px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 text-sm font-bold text-white shadow-sm hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          <span>記錄 (V, M)</span>
        </button>
      </div>

      {/* ==================== 按需展開的輔助面板 ==================== */}
      {activePopover !== null ? (
        <div
          data-testid={`m01-density-popover-${activePopover}`}
          className="absolute right-2 top-14 z-30 w-[min(94vw,460px)] rounded-2xl border border-slate-300 bg-white p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-sm font-extrabold text-slate-900">
              {activePopover === 'mv'
                ? 'M-V 正比關係圖（依材質分色 · 斜率 ＝ 密度 D）'
                : activePopover === 'ref'
                  ? '常見物質參考密度表 (g/cm³)'
                  : selectedMaterial.isUnknown
                    ? `${selectedMaterial.name} 材質鑑別`
                    : '沉浮預測與驗證'}
            </span>
            <div className="flex items-center gap-1">
              {activePopover === 'mv' ? (
                <button
                  type="button"
                  data-testid="m01-clear-vm-btn"
                  disabled={recordedRows.length === 0}
                  onClick={() => setRecordedRows([])}
                  aria-label="清除 M-V 紀錄"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setActivePopover(null)}
                aria-label="關閉輔助面板"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {activePopover === 'mv' ? (
            <div data-testid="m01-mv-plotter-card" className="flex flex-col gap-2">
              {mvGroups.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs font-semibold text-slate-600">
                  <p className="text-sm font-bold text-slate-800">尚未記錄 (V, M) 數據點</p>
                  <p className="mt-1">
                    調整同一物質的「樣本大小（0.5×～1.6×）」，分別秤重與排水並按下「記錄 (V, M)」，即可看到通過原點的 M-V 正比直線！
                  </p>
                </div>
              ) : (
                <>
                  <GroupedMvChart groups={mvGroups} />
                  <div className="flex flex-col gap-1 text-xs">
                    {mvGroups.map((g) => (
                      <div
                        key={g.materialId}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                      >
                        <div className="flex items-center gap-1.5 font-bold text-slate-900">
                          <span
                            className="inline-block h-3 w-3 rounded-full"
                            style={{ backgroundColor: g.colorHex }}
                          />
                          <span>{g.materialName}</span>
                          <span className="font-mono text-slate-500">({g.points.length} 點)</span>
                        </div>
                        <div className="font-mono font-extrabold text-slate-800">
                          {g.hasProportionalEvidence ? (
                            <span className="text-emerald-800">
                              ✓ 正比 · 斜率 D = {g.proportionalSlopeGCm3?.toFixed(2)} g/cm³
                            </span>
                          ) : (
                            <span className="text-amber-800">
                              再測不同大小以驗證正比 (D≈{g.proportionalSlopeGCm3?.toFixed(2)})
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : activePopover === 'ref' ? (
            <div
              data-testid="m01-ref-density-table"
              className="grid grid-cols-2 gap-1.5 font-mono text-base text-slate-800"
            >
              {MATERIAL_GUESS_OPTIONS.map((matId) => {
                const mat = getM01MaterialById(matId);
                return (
                  <div
                    key={mat.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                  >
                    <span className="inline-flex items-center gap-1.5 font-sans font-bold">
                      <MaterialThumbnailSvg materialId={mat.id} className="h-5 w-6" />
                      {mat.name}
                    </span>
                    <span className="font-extrabold">{mat.densityGCm3.toFixed(2)}</span>
                  </div>
                );
              })}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-sky-950">
                <span className="font-sans font-bold">純水</span>
                <span className="font-extrabold">1.00</span>
              </div>
            </div>
          ) : selectedMaterial.isUnknown ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-1.5">
                {MATERIAL_GUESS_OPTIONS.map((matId) => {
                  const mat = getM01MaterialById(matId);
                  return (
                    <button
                      key={mat.id}
                      type="button"
                      data-testid={`m01-guess-mat-${mat.id}`}
                      aria-pressed={unknownGuessId === mat.id}
                      onClick={() => handleCheckUnknownMaterial(mat.id)}
                      className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold ${
                        unknownGuessId === mat.id
                          ? 'border-sky-700 bg-sky-700 text-white'
                          : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <MaterialThumbnailSvg materialId={mat.id} className="h-5 w-6" />
                      <span>
                        {mat.name} ({mat.densityGCm3})
                      </span>
                    </button>
                  );
                })}
              </div>
              {unknownGuessFeedback ? (
                <div
                  data-testid="m01-unknown-guess-feedback"
                  className={`flex items-start gap-1.5 rounded-xl border p-2.5 text-xs font-semibold ${
                    unknownGuessFeedback.correct
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-amber-300 bg-amber-50 text-amber-950'
                  }`}
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{unknownGuessFeedback.message}</span>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                {BUOYANCY_CHOICES.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    data-testid={`m01-buoyancy-choice-${ch.id}`}
                    aria-pressed={predictedBuoyancy === ch.id}
                    onClick={() => {
                      setPredictedBuoyancy(ch.id);
                      setBuoyancyFeedback(null);
                    }}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-xs font-bold ${
                      predictedBuoyancy === ch.id
                        ? 'border-sky-700 bg-sky-50 text-sky-950 ring-1 ring-sky-700'
                        : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="m01-buoyancy-verify-btn"
                onClick={handleVerifyBuoyancy}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800"
              >
                驗證沉浮預測
              </button>
              {buoyancyFeedback ? (
                <div
                  data-testid="m01-buoyancy-feedback"
                  className={`rounded-xl border p-2.5 text-xs font-semibold ${
                    buoyancyFeedback.correct
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-rose-300 bg-rose-50 text-rose-950'
                  }`}
                >
                  {buoyancyFeedback.message}
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {/* 跟隨滑鼠／手指的拖曳影子 */}
      {isDragging ? (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: dragState.x,
            top: dragState.y,
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none',
            zIndex: 60,
          }}
          className="rounded-xl bg-white/90 p-1.5 shadow-xl ring-2 ring-teal-600/60"
        >
          {isDraggingSinker ? (
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-slate-800 text-xs font-extrabold text-white">
              重錘
            </div>
          ) : (
            <MaterialThumbnailSvg
              materialId={
                dragState.payload.kind === 'from-tray' ||
                dragState.payload.kind === 'from-scale' ||
                dragState.payload.kind === 'from-cylinder'
                  ? dragState.payload.materialId
                  : selectedMaterialId
              }
              className="h-12 w-12"
            />
          )}
        </div>
      ) : null}
    </div>
  );
}

/** 依材質分色之 M-V 通過原點正比關係圖 */
function GroupedMvChart({
  groups,
}: {
  groups: ReturnType<typeof computeMaterialMvGroups>;
}) {
  const allPoints = groups.flatMap((g) => g.points);
  const maxV = Math.max(40, ...allPoints.map((p) => p.volumeCm3)) * 1.15;
  const maxM = Math.max(60, ...allPoints.map((p) => p.massG)) * 1.15;

  const w = 410;
  const h = 230;
  const padL = 48;
  const padR = 18;
  const padT = 16;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xOf = (v: number) => padL + (v / maxV) * plotW;
  const yOf = (m: number) => padT + plotH - (m / maxM) * plotH;

  // 純水參考線 (D = 1.0)
  const waterEndV = Math.min(maxV, maxM / WATER_DENSITY_G_CM3);
  const waterEndM = waterEndV * WATER_DENSITY_G_CM3;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full rounded-xl border border-slate-200 bg-slate-50"
      role="img"
      aria-label="依材質分色之 M-V 正比關係圖"
    >
      {/* 網格與座標軸 */}
      {[0.25, 0.5, 0.75, 1].map((frac) => {
        const vx = padL + frac * plotW;
        const my = padT + (1 - frac) * plotH;
        return (
          <g key={frac}>
            <line x1={vx} y1={padT} x2={vx} y2={padT + plotH} stroke="#e2e8f0" strokeWidth={1} />
            <line x1={padL} y1={my} x2={padL + plotW} y2={my} stroke="#e2e8f0" strokeWidth={1} />
            <text
              x={vx}
              y={padT + plotH + 14}
              textAnchor="middle"
              fill="#475569"
              fontSize={10.5}
              fontWeight={700}
              fontFamily="ui-monospace, monospace"
            >
              {(maxV * frac).toFixed(0)}
            </text>
            <text
              x={padL - 6}
              y={my + 4}
              textAnchor="end"
              fill="#475569"
              fontSize={10.5}
              fontWeight={700}
              fontFamily="ui-monospace, monospace"
            >
              {(maxM * frac).toFixed(0)}
            </text>
          </g>
        );
      })}

      <line x1={padL} y1={padT + plotH} x2={padL + plotW} y2={padT + plotH} stroke="#334155" strokeWidth={1.8} />
      <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#334155" strokeWidth={1.8} />
      <text x={padL - 6} y={padT + plotH + 14} textAnchor="end" fill="#334155" fontSize={10.5} fontWeight={800}>
        0
      </text>
      <text x={padL + plotW / 2} y={h - 4} textAnchor="middle" fill="#0f172a" fontSize={11.5} fontWeight={800}>
        體積 V (cm³)
      </text>
      <text
        x={14}
        y={padT + plotH / 2}
        textAnchor="middle"
        fill="#0f172a"
        fontSize={11.5}
        fontWeight={800}
        transform={`rotate(-90 14 ${padT + plotH / 2})`}
      >
        質量 M (g)
      </text>

      {/* 純水 D=1 參考線 */}
      <line
        x1={xOf(0)}
        y1={yOf(0)}
        x2={xOf(waterEndV)}
        y2={yOf(waterEndM)}
        stroke="#0f766e"
        strokeWidth={1.6}
        strokeDasharray="5 4"
      />
      <text
        x={Math.min(padL + plotW - 4, xOf(waterEndV) - 4)}
        y={Math.max(padT + 12, yOf(waterEndM) - 4)}
        textAnchor="end"
        fill="#0f766e"
        fontSize={10}
        fontWeight={800}
      >
        水 D=1.0
      </text>

      {/* 各材質通過原點之正比直線與實測點 */}
      {groups.map((g) => {
        const slope = g.proportionalSlopeGCm3;
        const maxGroupV = Math.max(...g.points.map((p) => p.volumeCm3));
        const lineEndV = slope && slope > 0 ? Math.min(maxV, Math.max(maxGroupV * 1.08, maxM / slope)) : maxGroupV;
        const clampedEndV = slope && slope > 0 ? Math.min(lineEndV, maxM / slope) : maxGroupV;
        const clampedEndM = slope ? clampedEndV * slope : 0;

        return (
          <g key={g.materialId}>
            {slope !== null && slope > 0 ? (
              <line
                x1={xOf(0)}
                y1={yOf(0)}
                x2={xOf(clampedEndV)}
                y2={yOf(clampedEndM)}
                stroke={g.colorHex}
                strokeWidth={g.hasProportionalEvidence ? 2.4 : 1.5}
                strokeDasharray={g.hasProportionalEvidence ? undefined : '4 3'}
                opacity={0.9}
              />
            ) : null}
            {g.points.map((pt) => (
              <circle
                key={pt.id}
                cx={xOf(pt.volumeCm3)}
                cy={yOf(pt.massG)}
                r={5}
                fill={g.colorHex}
                stroke="#ffffff"
                strokeWidth={1.6}
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
