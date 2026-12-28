import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart2,
  CheckCircle2,
  PlusCircle,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  computeBalanceScaleState,
  computeTripleBeamScaleState,
  type BalanceType,
} from '../../engines/instrumentMath';
import { formatPhysicalState, physicalValue, type DataPoint } from '../../types/simulation';
import {
  M01_MATERIALS,
  analyzeBalanceSystematicError,
  getM01MaterialById,
  type M01MaterialId,
} from './m01Engine';
import {
  MaterialBlockSvg,
  MaterialThumbnailSvg,
  WeightCylinderSvg,
  WeightThumbnailSvg,
} from './M01Visuals';

export interface SubExpBalanceScaleProps {
  onRecordDataPoint?: (point: DataPoint) => void;
  onPracticeVerified?: (kind: 'zeroed' | 'weighed') => void;
}

interface WeightSpec {
  massG: number;
  label: string;
  maxQty: number;
  pieceIds: readonly string[];
}

/** 等臂天平標準砝碼盒（總計 110 g，搭配 10 g 騎碼最大量程 120 g） */
const EQUAL_ARM_WEIGHT_SPECS: readonly WeightSpec[] = [
  { massG: 50, label: '50g', maxQty: 1, pieceIds: ['w-50'] },
  { massG: 20, label: '20g', maxQty: 2, pieceIds: ['w-20a', 'w-20b'] },
  { massG: 10, label: '10g', maxQty: 1, pieceIds: ['w-10'] },
  { massG: 5, label: '5g', maxQty: 1, pieceIds: ['w-5'] },
  { massG: 2, label: '2g', maxQty: 2, pieceIds: ['w-2a', 'w-2b'] },
  { massG: 1, label: '1g', maxQty: 1, pieceIds: ['w-1'] },
] as const;

/** 上皿天平（無騎碼）砝碼盒：補充 0.5g / 0.2g / 0.1g 小砝碼以量測小數質量 */
const TOP_PAN_WEIGHT_SPECS: readonly WeightSpec[] = [
  ...EQUAL_ARM_WEIGHT_SPECS,
  { massG: 0.5, label: '0.5g', maxQty: 1, pieceIds: ['w-05'] },
  { massG: 0.2, label: '0.2g', maxQty: 2, pieceIds: ['w-02a', 'w-02b'] },
  { massG: 0.1, label: '0.1g', maxQty: 1, pieceIds: ['w-01'] },
] as const;

const PIECE_MASS_MAP: Record<string, number> = Object.fromEntries(
  TOP_PAN_WEIGHT_SPECS.flatMap((spec) => spec.pieceIds.map((id) => [id, spec.massG])),
);

const BALANCE_TYPE_OPTIONS: readonly {
  id: BalanceType;
  label: string;
  hint: string;
}[] = [
  { id: 'top_pan', label: '上皿天平（無騎碼）', hint: '指針朝上 · 偏向較重側 · 無騎碼' },
  { id: 'equal_arm', label: '等臂天平（有騎碼）', hint: '懸吊雙盤 · 指針朝下 · 含 10g 騎碼' },
  { id: 'triple_beam', label: '三梁天平（免砝碼）', hint: '單盤 · 三根橫梁騎碼 · 免外加砝碼' },
] as const;

type DragPayload =
  | { kind: 'material-from-tray'; materialId: M01MaterialId }
  | { kind: 'material-from-pan'; materialId: M01MaterialId }
  | { kind: 'weight-from-box'; massG: number; pieceId: string }
  | { kind: 'weight-from-pan'; massG: number; pieceId: string };

interface ActiveDragState {
  payload: DragPayload;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
  hoverZone: 'left-pan' | 'right-pan' | null;
}

export function SubExpBalanceScale({
  onRecordDataPoint,
  onPracticeVerified,
}: SubExpBalanceScaleProps) {
  const [balanceType, setBalanceType] = useState<BalanceType>('top_pan');

  // 校準螺絲模擬：左右螺絲旋出長度 (0 ~ 10 mm，預設皆 5 mm) + 初始機構偏重
  const [baseImbalanceG, setBaseImbalanceG] = useState<number>(-2.0);
  const [leftScrewOutMm, setLeftScrewOutMm] = useState<number>(5);
  const [rightScrewOutMm, setRightScrewOutMm] = useState<number>(5);

  // 左右盤與騎碼狀態
  const [leftMaterialId, setLeftMaterialId] = useState<M01MaterialId | null>(null);
  const [activeWeightIds, setActiveWeightIds] = useState<string[]>([]);
  const [riderG, setRiderG] = useState<number>(0);

  // 三梁天平三根橫梁騎碼狀態
  const [beam100G, setBeam100G] = useState<number>(0);
  const [beam10G, setBeam10G] = useState<number>(0);
  const [beam1G, setBeam1G] = useState<number>(0);

  // 輔助介面狀態
  const [showAnalysisPopover, setShowAnalysisPopover] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [recordedMasses, setRecordedMasses] = useState<
    Array<{
      balanceLabel: string;
      materialName: string;
      apparentG: number;
      trueG: number;
      calibrated: boolean;
    }>
  >([]);

  // 拖曳狀態與落點 Ref
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const leftPanZoneRef = useRef<SVGRectElement | null>(null);
  const rightPanZoneRef = useRef<SVGRectElement | null>(null);
  const draggingRiderKindRef = useRef<'equal_arm' | 'tb100' | 'tb10' | 'tb1' | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleSelectBalanceType = useCallback((nextType: BalanceType) => {
    setBalanceType(nextType);
    // 切換天平種類時清空右盤／騎碼避免讀數殘留（保留左盤待測物與歸零狀態方便比較）
    setActiveWeightIds([]);
    setRiderG(0);
    setBeam100G(0);
    setBeam10G(0);
    setBeam1G(0);
  }, []);

  const hasObjectOnLeftPan = leftMaterialId !== null;
  const leftMaterial = useMemo(
    () => (leftMaterialId ? getM01MaterialById(leftMaterialId) : null),
    [leftMaterialId],
  );

  // 物理模型：右側螺絲旋出越多 (+)，右側力矩越大；左側螺絲旋出越多 (+)，左側力矩越大
  const zeroOffsetG = useMemo(() => {
    const screwEffectG = (rightScrewOutMm - leftScrewOutMm) * 0.5;
    return Number((baseImbalanceG + screwEffectG).toFixed(2));
  }, [baseImbalanceG, leftScrewOutMm, rightScrewOutMm]);

  const activeWeightSpecs =
    balanceType === 'top_pan' ? TOP_PAN_WEIGHT_SPECS : EQUAL_ARM_WEIGHT_SPECS;

  const rightWeightsG = useMemo(
    () => Number(activeWeightIds.reduce((sum, id) => sum + (PIECE_MASS_MAP[id] ?? 0), 0).toFixed(2)),
    [activeWeightIds],
  );

  const effectiveLeftMassG = leftMaterial ? leftMaterial.defaultMassG : 0;

  const scaleResult = useMemo(() => {
    if (balanceType === 'triple_beam') {
      return computeTripleBeamScaleState({
        panMassG: effectiveLeftMassG,
        beam100G,
        beam10G,
        beam1G,
        zeroOffsetG,
      });
    }
    return computeBalanceScaleState({
      leftMassG: effectiveLeftMassG,
      rightWeightsG,
      riderG: balanceType === 'equal_arm' ? riderG : 0,
      zeroOffsetG,
    });
  }, [
    balanceType,
    effectiveLeftMassG,
    rightWeightsG,
    riderG,
    beam100G,
    beam10G,
    beam1G,
    zeroOffsetG,
  ]);

  const errorComparison = useMemo(
    () => analyzeBalanceSystematicError(scaleResult, hasObjectOnLeftPan, balanceType),
    [scaleResult, hasObjectOnLeftPan, balanceType],
  );

  const readingFormatted = formatPhysicalState(scaleResult.readingState);

  // 天平自然阻尼擺動物理動畫狀態
  const [displayAngleDeg, setDisplayAngleDeg] = useState<number>(() =>
    computeBalanceScaleState({
      leftMassG: 0,
      rightWeightsG: 0,
      riderG: 0,
      zeroOffsetG: -2.0,
    }).pointerAngleDeg,
  );
  const animStateRef = useRef<{
    angle: number;
    velocity: number;
    target: number;
    rafId: number | null;
    lastTime: number | null;
  }>({
    angle: computeBalanceScaleState({
      leftMassG: 0,
      rightWeightsG: 0,
      riderG: 0,
      zeroOffsetG: -2.0,
    }).pointerAngleDeg,
    velocity: 0,
    target: computeBalanceScaleState({
      leftMassG: 0,
      rightWeightsG: 0,
      riderG: 0,
      zeroOffsetG: -2.0,
    }).pointerAngleDeg,
    rafId: null,
    lastTime: null,
  });

  const startOscillation = useCallback((targetDeg: number, velocityKickDegPerSec = 0) => {
    const st = animStateRef.current;
    st.target = targetDeg;
    st.velocity += velocityKickDegPerSec;

    if (st.rafId !== null) {
      return;
    }

    const omega = 6.8;
    const zeta = 0.24;
    const maxStop = 20.5;

    const tick = (now: number) => {
      if (st.lastTime === null) {
        st.lastTime = now;
      }
      const dt = Math.min(0.033, Math.max(0.004, (now - st.lastTime) / 1000));
      st.lastTime = now;

      const displacement = st.angle - st.target;
      const accel = -omega * omega * displacement - 2 * zeta * omega * st.velocity;
      st.velocity += accel * dt;
      st.angle += st.velocity * dt;

      if (st.angle > maxStop) {
        st.angle = maxStop;
        if (st.velocity > 0) st.velocity = -st.velocity * 0.32;
      } else if (st.angle < -maxStop) {
        st.angle = -maxStop;
        if (st.velocity < 0) st.velocity = -st.velocity * 0.32;
      }

      if (Math.abs(st.angle - st.target) < 0.03 && Math.abs(st.velocity) < 0.08) {
        st.angle = st.target;
        st.velocity = 0;
        st.rafId = null;
        st.lastTime = null;
        setDisplayAngleDeg(st.target);
        return;
      }

      setDisplayAngleDeg(Number(st.angle.toFixed(3)));
      st.rafId = window.requestAnimationFrame(tick);
    };

    st.lastTime = null;
    st.rafId = window.requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    const st = animStateRef.current;
    return () => {
      if (st.rafId !== null) {
        window.cancelAnimationFrame(st.rafId);
      }
    };
  }, []);

  useEffect(() => {
    startOscillation(scaleResult.pointerAngleDeg);
  }, [scaleResult.pointerAngleDeg, startOscillation]);

  const hasAnyLoadOrRider =
    hasObjectOnLeftPan ||
    rightWeightsG > 0 ||
    riderG > 0 ||
    beam100G > 0 ||
    beam10G > 0 ||
    beam1G > 0;

  const turnScrew = useCallback(
    (side: 'left' | 'right', direction: 'in' | 'out') => {
      if (hasAnyLoadOrRider) {
        showToast('提醒：歸零校準前須先清空秤盤並將騎碼歸零');
      }
      const deltaMm = direction === 'out' ? 1 : -1;
      if (side === 'left') {
        setLeftScrewOutMm((prev) => Math.min(10, Math.max(0, prev + deltaMm)));
      } else {
        setRightScrewOutMm((prev) => Math.min(10, Math.max(0, prev + deltaMm)));
      }
    },
    [hasAnyLoadOrRider, showToast],
  );

  const handleAutoZero = useCallback(() => {
    setLeftMaterialId(null);
    setActiveWeightIds([]);
    setRiderG(0);
    setBeam100G(0);
    setBeam10G(0);
    setBeam1G(0);
    const targetDiffMm = Math.round(-baseImbalanceG / 0.5);
    const nextLeft = Math.max(0, Math.min(10, 5 - Math.floor(targetDiffMm / 2)));
    const nextRight = Math.max(0, Math.min(10, nextLeft + targetDiffMm));
    setLeftScrewOutMm(nextLeft);
    setRightScrewOutMm(nextRight);
    onPracticeVerified?.('zeroed');
  }, [baseImbalanceG, onPracticeVerified]);

  const handleResetImbalance = useCallback((imbalanceG: number) => {
    setBaseImbalanceG(imbalanceG);
    setLeftScrewOutMm(5);
    setRightScrewOutMm(5);
    setLeftMaterialId(null);
    setActiveWeightIds([]);
    setRiderG(0);
    setBeam100G(0);
    setBeam10G(0);
    setBeam1G(0);
  }, []);

  const currentBalanceShortName =
    balanceType === 'top_pan'
      ? '上皿天平'
      : balanceType === 'equal_arm'
        ? '等臂天平'
        : '三梁天平';

  const handleRecordMeasurement = useCallback(() => {
    if (!leftMaterial) {
      showToast('請先拖曳待測物放上秤盤');
      return;
    }
    setRecordedMasses((prev) => [
      {
        balanceLabel: currentBalanceShortName,
        materialName: leftMaterial.name,
        apparentG: errorComparison.apparentMassG,
        trueG: errorComparison.trueMassG,
        calibrated: errorComparison.isZeroCalibrated,
      },
      ...prev.slice(0, 6),
    ]);
    onRecordDataPoint?.({
      id: `m01-mass-${Date.now()}`,
      t: recordedMasses.length + 1,
      series: {
        apparentMassG: physicalValue(errorComparison.apparentMassG, { unit: 'g', precision: 1 }),
        trueMassG: physicalValue(errorComparison.trueMassG, { unit: 'g', precision: 1 }),
      },
      note: `${currentBalanceShortName} · ${leftMaterial.name}${errorComparison.isZeroCalibrated ? '（已歸零）' : '（未歸零）'}`,
    });
    if (errorComparison.isZeroCalibrated && errorComparison.isBalanced) {
      onPracticeVerified?.('weighed');
      showToast(`已記錄 ${leftMaterial.name}：${errorComparison.apparentMassG.toFixed(1)} g（精準平衡）`);
    } else {
      showToast(`已記錄 ${leftMaterial.name}：${errorComparison.apparentMassG.toFixed(1)} g`);
    }
  }, [
    leftMaterial,
    currentBalanceShortName,
    errorComparison,
    recordedMasses.length,
    onRecordDataPoint,
    onPracticeVerified,
    showToast,
  ]);

  // 檢查座標是否落於左盤／右盤感應區
  const detectHoverZone = useCallback(
    (clientX: number, clientY: number): 'left-pan' | 'right-pan' | null => {
      const leftRect = leftPanZoneRef.current?.getBoundingClientRect();
      if (
        leftRect &&
        clientX >= leftRect.left &&
        clientX <= leftRect.right &&
        clientY >= leftRect.top &&
        clientY <= leftRect.bottom
      ) {
        return 'left-pan';
      }
      if (balanceType !== 'triple_beam') {
        const rightRect = rightPanZoneRef.current?.getBoundingClientRect();
        if (
          rightRect &&
          clientX >= rightRect.left &&
          clientX <= rightRect.right &&
          clientY >= rightRect.top &&
          clientY <= rightRect.bottom
        ) {
          return 'right-pan';
        }
      }
      return null;
    },
    [balanceType],
  );

  // 全域 Pointer 追蹤拖曳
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

      if (payload.kind === 'material-from-tray') {
        if (didDrag && dropZone === 'left-pan') {
          setLeftMaterialId(payload.materialId);
          startOscillation(animStateRef.current.target, -22);
        } else if (!didDrag) {
          showToast('請按住待測物並拖曳放上秤盤');
        }
      } else if (payload.kind === 'material-from-pan') {
        if (!didDrag || dropZone !== 'left-pan') {
          setLeftMaterialId(null);
          startOscillation(animStateRef.current.target, 16);
        }
      } else if (payload.kind === 'weight-from-box') {
        if (didDrag && dropZone === 'right-pan') {
          setActiveWeightIds((prev) =>
            prev.includes(payload.pieceId) ? prev : [...prev, payload.pieceId],
          );
          startOscillation(animStateRef.current.target, 18);
        } else if (!didDrag) {
          showToast('請按住砝碼並拖曳放上右盤');
        }
      } else if (payload.kind === 'weight-from-pan') {
        if (!didDrag || dropZone !== 'right-pan') {
          setActiveWeightIds((prev) => prev.filter((id) => id !== payload.pieceId));
          startOscillation(animStateRef.current.target, -14);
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
  }, [dragState, detectHoverZone, showToast, startOscillation]);

  const startDrag = useCallback(
    (payload: DragPayload, e: React.PointerEvent) => {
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

  // 等臂天平騎碼刻度區間 (0 ~ 10 g)
  const eqPivotX = 340;
  const eqPivotY = 78;
  const eqRiderMinX = 368;
  const eqRiderMaxX = 508;

  // 三梁天平橫梁刻度區間
  const tbPivotX = 216;
  const tbPivotY = 152;
  const tbRailMinX = 256;
  const tbRailMaxX = 556;

  const updateRiderFromClientX = useCallback(
    (kind: 'equal_arm' | 'tb100' | 'tb10' | 'tb1', clientX: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((clientX - rect.left) / rect.width) * 680;
      if (kind === 'equal_arm') {
        const ratio = Math.max(0, Math.min(1, (svgX - eqRiderMinX) / (eqRiderMaxX - eqRiderMinX)));
        setRiderG(Math.round(ratio * 100) / 10);
      } else if (kind === 'tb100') {
        const ratio = Math.max(0, Math.min(1, (svgX - tbRailMinX) / (tbRailMaxX - tbRailMinX)));
        setBeam100G(Math.round(ratio * 5) * 100);
      } else if (kind === 'tb10') {
        const ratio = Math.max(0, Math.min(1, (svgX - tbRailMinX) / (tbRailMaxX - tbRailMinX)));
        setBeam10G(Math.round(ratio * 10) * 10);
      } else {
        const ratio = Math.max(0, Math.min(1, (svgX - tbRailMinX) / (tbRailMaxX - tbRailMinX)));
        setBeam1G(Math.round(ratio * 100) / 10);
      }
    },
    [],
  );

  const handleBeamRiderPointerDown = (
    kind: 'equal_arm' | 'tb100' | 'tb10' | 'tb1',
    e: React.PointerEvent<SVGGElement>,
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRiderKindRef.current = kind;
    updateRiderFromClientX(kind, e.clientX);
  };

  const handleBeamRiderPointerMove = (e: React.PointerEvent<SVGGElement>) => {
    if (!draggingRiderKindRef.current) return;
    updateRiderFromClientX(draggingRiderKindRef.current, e.clientX);
  };

  const handleBeamRiderPointerUp = () => {
    draggingRiderKindRef.current = null;
  };

  // 右盤上已放置的砝碼
  const activeWeightPieces = useMemo(
    () =>
      activeWeightIds
        .map((id) => ({ id, massG: PIECE_MASS_MAP[id] ?? 0 }))
        .filter((w) => w.massG > 0)
        .sort((a, b) => b.massG - a.massG),
    [activeWeightIds],
  );

  // 校準螺絲固定長度螺桿 + 螺帽位置
  const screwRodLengthPx = 42;
  const leftNutOffsetPx = 5 + (leftScrewOutMm / 10) * (screwRodLengthPx - 16);
  const rightNutOffsetPx = 5 + (rightScrewOutMm / 10) * (screwRodLengthPx - 16);

  const isDraggingMaterial = dragState?.payload.kind === 'material-from-tray';
  const isDraggingWeight = dragState?.payload.kind === 'weight-from-box';
  const leftPanHighlighted = isDraggingMaterial && dragState.hoverZone === 'left-pan';
  const rightPanHighlighted = isDraggingWeight && dragState.hoverZone === 'right-pan';

  const topPanPivotX = 340;
  const topPanPivotY = 178;

  // 三梁天平阻尼角減半讓右端指針在 ±16° 內對應垂直刻板更自然
  const tbDisplayAngleDeg = Number((displayAngleDeg * 0.45).toFixed(3));

  const readoutLabel =
    balanceType === 'top_pan'
      ? '右盤砝碼'
      : balanceType === 'equal_arm'
        ? '砝碼＋騎碼'
        : '三梁總讀數';

  const currentTypeHint =
    BALANCE_TYPE_OPTIONS.find((opt) => opt.id === balanceType)?.hint ?? '';

  return (
    <div
      data-testid="m01-subexp-balance"
      className="relative flex flex-1 min-h-0 flex-col gap-1.5"
    >
      {/* 精簡頂部工具列：三種天平切換 ＋ 狀態與歸零校準 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-300 bg-white px-2.5 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 天平種類切換 */}
          <div
            role="tablist"
            aria-label="天平種類切換"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
          >
            {BALANCE_TYPE_OPTIONS.map((opt) => {
              const active = balanceType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  data-testid={`m01-balance-type-${opt.id}`}
                  aria-selected={active}
                  onClick={() => handleSelectBalanceType(opt.id)}
                  className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <span
            data-testid="m01-balance-status-badge"
            className={`rounded-full border px-3 py-1 text-sm font-extrabold ${
              scaleResult.isBalanced
                ? scaleResult.isZeroCalibrated
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-amber-400 bg-amber-50 text-amber-950'
                : 'border-slate-300 bg-slate-100 text-slate-800'
            }`}
          >
            {scaleResult.isBalanced
              ? scaleResult.isZeroCalibrated
                ? hasObjectOnLeftPan
                  ? '已歸零且平衡'
                  : '空盤已歸零'
                : hasObjectOnLeftPan
                  ? '假平衡（未歸零）'
                  : '未歸零偏移'
              : scaleResult.netDiffG > 0
                ? '右側偏重'
                : '左側偏重'}
          </span>

          <button
            type="button"
            data-testid="m01-balance-preset-left-heavy"
            onClick={() => handleResetImbalance(-2.0)}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            左偏 -2g
          </button>
          <button
            type="button"
            data-testid="m01-balance-preset-right-heavy"
            onClick={() => handleResetImbalance(2.0)}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            右偏 +2g
          </button>
          <button
            type="button"
            data-testid="m01-balance-auto-zero"
            onClick={handleAutoZero}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-teal-700 bg-teal-50 px-2.5 text-xs font-bold text-teal-950 hover:bg-teal-100"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>空盤歸零</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m01-balance-record"
            disabled={!hasObjectOnLeftPan}
            onClick={handleRecordMeasurement}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>記錄</span>
          </button>

          <button
            type="button"
            data-testid="m01-balance-toggle-analysis"
            aria-pressed={showAnalysisPopover}
            onClick={() => setShowAnalysisPopover((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
              showAnalysisPopover
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>誤差分析</span>
            {recordedMasses.length > 0 ? (
              <span className="rounded-full bg-teal-600 px-1.5 py-0.5 font-mono text-[11px] leading-none text-white">
                {recordedMasses.length}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {/* ==================== 巨幅天平主舞台 ==================== */}
      <div className="relative flex flex-1 min-h-[255px] flex-col rounded-2xl border border-slate-300 bg-white p-1.5 shadow-sm">
        {/* 左上角天平特徵簡短提示 */}
        <div className="pointer-events-none absolute left-3 top-2.5 z-10 rounded-xl border border-slate-200 bg-white/95 px-3 py-1 text-xs font-bold text-slate-700 shadow-sm sm:text-sm">
          {currentTypeHint}
        </div>

        {/* 右上角教室投影級大字表觀讀數膠囊 */}
        <div className="pointer-events-none absolute right-3 top-2 z-10 flex items-center gap-2.5 rounded-2xl border-2 border-teal-300 bg-white/95 px-4 py-1.5 font-mono shadow-sm">
          <span className="text-sm font-bold text-slate-700 sm:text-base">{readoutLabel}</span>
          <span
            data-testid="m01-balance-apparent-mass"
            className="text-2xl font-black text-teal-800 tabular-nums sm:text-3xl"
          >
            {readingFormatted.text}
          </span>
        </div>

        {/* 輕量浮動提示 */}
        {toastMsg ? (
          <div
            data-testid="m01-balance-toast"
            className="pointer-events-none absolute left-1/2 top-2.5 z-20 -translate-x-1/2 rounded-full border border-slate-700 bg-slate-900/90 px-4 py-1.5 text-sm font-bold text-white shadow-lg"
          >
            {toastMsg}
          </div>
        ) : null}

        <svg
          ref={svgRef}
          viewBox="0 0 680 305"
          className="h-full min-h-[245px] w-full flex-1 select-none rounded-xl border border-slate-200 bg-slate-50/75"
          role="img"
          aria-label={`${currentBalanceShortName}，讀數 ${readingFormatted.text}`}
        >
          {/* ==================== 模式 A：上皿天平（無騎碼、指針朝上） ==================== */}
          {balanceType === 'top_pan' ? (
            <>
              <rect
                ref={leftPanZoneRef}
                data-testid="m01-left-pan-dropzone"
                x={42}
                y={14}
                width={236}
                height={180}
                rx={18}
                fill={leftPanHighlighted ? '#e0f2fe' : isDraggingMaterial ? '#f0f9ff' : 'transparent'}
                stroke={leftPanHighlighted ? '#0284c7' : isDraggingMaterial ? '#7dd3fc' : 'none'}
                strokeWidth={leftPanHighlighted ? 2.8 : 1.8}
                strokeDasharray="7 5"
              />
              <rect
                ref={rightPanZoneRef}
                data-testid="m01-right-pan-dropzone"
                x={402}
                y={14}
                width={236}
                height={180}
                rx={18}
                fill={rightPanHighlighted ? '#fef3c7' : isDraggingWeight ? '#fffbeb' : 'transparent'}
                stroke={rightPanHighlighted ? '#d97706' : isDraggingWeight ? '#fcd34d' : 'none'}
                strokeWidth={rightPanHighlighted ? 2.8 : 1.8}
                strokeDasharray="7 5"
              />

              {isDraggingMaterial ? (
                <text x={160} y={38} textAnchor="middle" fill="#0369a1" fontSize={14} fontWeight={800}>
                  放開以放置於左盤
                </text>
              ) : null}
              {isDraggingWeight ? (
                <text x={520} y={38} textAnchor="middle" fill="#b45309" fontSize={14} fontWeight={800}>
                  放開以放入右盤
                </text>
              ) : null}

              {/* 底座與支柱 */}
              <rect x={218} y={264} width={244} height={24} rx={8} fill="#334155" />
              <rect x={236} y={254} width={208} height={12} rx={4} fill="#475569" />
              <rect x={327} y={172} width={26} height={86} rx={4} fill="#475569" />

              {/* 分度盤（朝上，零點大字） */}
              <path
                d="M 278 106 A 72 72 0 0 1 402 106"
                fill="#ffffff"
                stroke="#94a3b8"
                strokeWidth={2}
              />
              {[-20, -15, -10, -5, 0, 5, 10, 15, 20].map((deg) => {
                const rad = ((deg - 90) * Math.PI) / 180;
                const rOut = 72;
                const rIn = deg === 0 ? 52 : deg % 10 === 0 ? 59 : 65;
                return (
                  <line
                    key={deg}
                    x1={topPanPivotX + rOut * Math.cos(rad)}
                    y1={topPanPivotY + rOut * Math.sin(rad)}
                    x2={topPanPivotX + rIn * Math.cos(rad)}
                    y2={topPanPivotY + rIn * Math.sin(rad)}
                    stroke={deg === 0 ? '#0f766e' : '#94a3b8'}
                    strokeWidth={deg === 0 ? 3.2 : deg % 10 === 0 ? 1.8 : 1.1}
                  />
                );
              })}
              <text x={topPanPivotX} y={90} textAnchor="middle" fill="#0f766e" fontSize={16} fontWeight={900}>
                0
              </text>

              {/* 橫樑（無騎碼）、固定螺桿與校準螺帽、上下秤盤、朝上指針 */}
              <g transform={`rotate(${displayAngleDeg} ${topPanPivotX} ${topPanPivotY})`}>
                <rect x={122} y={171} width={436} height={14} rx={5} fill="#64748b" stroke="#334155" strokeWidth={1.2} />

                {/* 左校準螺桿與螺帽 */}
                <rect x={122 - screwRodLengthPx} y={175} width={screwRodLengthPx} height={6} rx={2} fill="#64748b" stroke="#334155" strokeWidth={0.9} />
                {[6, 12, 18, 24, 30, 36].map((dx) => (
                  <line key={`lt-${dx}`} x1={122 - dx} y1={175.5} x2={122 - dx} y2={180.5} stroke="#cbd5e1" strokeWidth={0.9} />
                ))}
                <rect x={122 - leftNutOffsetPx - 11} y={168} width={12} height={20} rx={3} fill="#0284c7" stroke="#0369a1" strokeWidth={1.3} />

                {/* 右校準螺桿與螺帽 */}
                <rect x={558} y={175} width={screwRodLengthPx} height={6} rx={2} fill="#64748b" stroke="#334155" strokeWidth={0.9} />
                {[6, 12, 18, 24, 30, 36].map((dx) => (
                  <line key={`rt-${dx}`} x1={558 + dx} y1={175.5} x2={558 + dx} y2={180.5} stroke="#cbd5e1" strokeWidth={0.9} />
                ))}
                <rect x={558 + rightNutOffsetPx - 1} y={168} width={12} height={20} rx={3} fill="#0284c7" stroke="#0369a1" strokeWidth={1.3} />

                {/* 左盤 */}
                <line x1={164} y1={171} x2={164} y2={132} stroke="#475569" strokeWidth={5} />
                <path d="M 92 124 H 236 L 226 134 H 102 Z" fill="#cbd5e1" stroke="#475569" strokeWidth={1.6} />
                {leftMaterial ? (
                  <g
                    data-testid="m01-left-pan-object"
                    onPointerDown={(e) => startDrag({ kind: 'material-from-pan', materialId: leftMaterial.id }, e)}
                    style={{ touchAction: 'none' }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <MaterialBlockSvg materialId={leftMaterial.id} x={126} y={64} width={76} height={60} idPrefix="pan-left" />
                  </g>
                ) : (
                  <text x={164} y={114} textAnchor="middle" fill="#64748b" fontSize={14} fontWeight={800}>
                    左盤（待測物）
                  </text>
                )}

                {/* 右盤 */}
                <line x1={516} y1={171} x2={516} y2={132} stroke="#475569" strokeWidth={5} />
                <path d="M 444 124 H 588 L 578 134 H 454 Z" fill="#cbd5e1" stroke="#475569" strokeWidth={1.6} />
                {activeWeightPieces.length > 0 ? (
                  activeWeightPieces.map((piece, idx) => {
                    const count = activeWeightPieces.length;
                    const row = idx < 4 ? 0 : 1;
                    const col = row === 0 ? idx : idx - 4;
                    const colsInRow = row === 0 ? Math.min(4, count) : count - 4;
                    const w = piece.massG >= 50 ? 34 : piece.massG >= 20 ? 30 : piece.massG >= 5 ? 27 : 24;
                    const h = piece.massG >= 50 ? 44 : piece.massG >= 20 ? 38 : piece.massG >= 5 ? 32 : 26;
                    const spacing = 32;
                    const startRowX = 516 - ((colsInRow - 1) * spacing) / 2;
                    const cx = startRowX + col * spacing;
                    const bottomY = row === 0 ? 124 : 84;
                    return (
                      <g
                        key={piece.id}
                        data-testid={`m01-pan-weight-${piece.id}`}
                        onPointerDown={(e) =>
                          startDrag({ kind: 'weight-from-pan', massG: piece.massG, pieceId: piece.id }, e)
                        }
                        style={{ touchAction: 'none' }}
                        className="cursor-grab active:cursor-grabbing"
                      >
                        <WeightCylinderSvg
                          massG={piece.massG}
                          x={cx - w / 2}
                          bottomY={bottomY}
                          width={w}
                          height={h}
                          idPrefix={`pan-${piece.id}`}
                        />
                      </g>
                    );
                  })
                ) : (
                  <text x={516} y={114} textAnchor="middle" fill="#64748b" fontSize={14} fontWeight={800}>
                    右盤（砝碼）
                  </text>
                )}

                {/* 朝上中央指針 */}
                <line x1={topPanPivotX} y1={topPanPivotY} x2={topPanPivotX} y2={108} stroke="#dc2626" strokeWidth={3.4} strokeLinecap="round" />
                <polygon points={`${topPanPivotX - 5},116 ${topPanPivotX + 5},116 ${topPanPivotX},101`} fill="#dc2626" />
              </g>

              <circle cx={topPanPivotX} cy={topPanPivotY} r={7.5} fill="#0f172a" />
              <circle cx={topPanPivotX} cy={topPanPivotY} r={3} fill="#cbd5e1" />
            </>
          ) : balanceType === 'equal_arm' ? (
            /* ==================== 模式 B：等臂天平（懸吊雙盤、指針朝下、有騎碼） ==================== */
            <>
              <rect
                ref={leftPanZoneRef}
                data-testid="m01-left-pan-dropzone"
                x={46}
                y={82}
                width={220}
                height={186}
                rx={18}
                fill={leftPanHighlighted ? '#e0f2fe' : isDraggingMaterial ? '#f0f9ff' : 'transparent'}
                stroke={leftPanHighlighted ? '#0284c7' : isDraggingMaterial ? '#7dd3fc' : 'none'}
                strokeWidth={leftPanHighlighted ? 2.8 : 1.8}
                strokeDasharray="7 5"
              />
              <rect
                ref={rightPanZoneRef}
                data-testid="m01-right-pan-dropzone"
                x={414}
                y={82}
                width={220}
                height={186}
                rx={18}
                fill={rightPanHighlighted ? '#fef3c7' : isDraggingWeight ? '#fffbeb' : 'transparent'}
                stroke={rightPanHighlighted ? '#d97706' : isDraggingWeight ? '#fcd34d' : 'none'}
                strokeWidth={rightPanHighlighted ? 2.8 : 1.8}
                strokeDasharray="7 5"
              />

              {/* 底座與高中央立柱 */}
              <rect x={224} y={270} width={232} height={22} rx={8} fill="#334155" />
              <rect x={329} y={76} width={22} height={198} rx={4} fill="#475569" />

              {/* 下方扇形分度盤（等臂天平：指針朝下、偏向較輕一側） */}
              <path
                d="M 278 214 A 78 78 0 0 0 402 214"
                fill="#ffffff"
                stroke="#94a3b8"
                strokeWidth={2}
              />
              {[-20, -15, -10, -5, 0, 5, 10, 15, 20].map((deg) => {
                const rad = ((deg + 90) * Math.PI) / 180;
                const rOut = 152;
                const rIn = deg === 0 ? 132 : deg % 10 === 0 ? 139 : 145;
                return (
                  <line
                    key={deg}
                    x1={eqPivotX + rOut * Math.cos(rad)}
                    y1={eqPivotY + rOut * Math.sin(rad)}
                    x2={eqPivotX + rIn * Math.cos(rad)}
                    y2={eqPivotY + rIn * Math.sin(rad)}
                    stroke={deg === 0 ? '#0f766e' : '#94a3b8'}
                    strokeWidth={deg === 0 ? 3.2 : deg % 10 === 0 ? 1.8 : 1.1}
                  />
                );
              })}
              <text x={eqPivotX} y={248} textAnchor="middle" fill="#0f766e" fontSize={16} fontWeight={900}>
                0
              </text>

              {/* 旋轉橫樑＋騎碼＋朝下指針＋懸吊左右盤 */}
              <g transform={`rotate(${displayAngleDeg} ${eqPivotX} ${eqPivotY})`}>
                <rect x={126} y={71} width={428} height={15} rx={5} fill="#64748b" stroke="#334155" strokeWidth={1.2} />

                {/* 橫樑騎碼刻度尺 (0 ~ 10 g) */}
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((mark) => {
                  const mx = eqRiderMinX + (mark / 10) * (eqRiderMaxX - eqRiderMinX);
                  const major = mark % 2 === 0;
                  return (
                    <g key={mark}>
                      <line x1={mx} y1={71} x2={mx} y2={major ? 81 : 77} stroke="#f8fafc" strokeWidth={major ? 1.8 : 1.1} />
                      {major ? (
                        <text
                          x={mx}
                          y={65}
                          textAnchor="middle"
                          fill="#1e293b"
                          fontSize={12.5}
                          fontWeight={800}
                          fontFamily="ui-monospace, monospace"
                        >
                          {mark}
                        </text>
                      ) : null}
                    </g>
                  );
                })}

                {/* 左右校準螺桿與螺帽 */}
                <rect x={126 - screwRodLengthPx} y={75} width={screwRodLengthPx} height={6} rx={2} fill="#64748b" stroke="#334155" strokeWidth={0.9} />
                <rect x={126 - leftNutOffsetPx - 11} y={68} width={12} height={20} rx={3} fill="#0284c7" stroke="#0369a1" strokeWidth={1.3} />
                <rect x={554} y={75} width={screwRodLengthPx} height={6} rx={2} fill="#64748b" stroke="#334155" strokeWidth={0.9} />
                <rect x={554 + rightNutOffsetPx - 1} y={68} width={12} height={20} rx={3} fill="#0284c7" stroke="#0369a1" strokeWidth={1.3} />

                {/* 朝下指針 */}
                <line x1={eqPivotX} y1={eqPivotY} x2={eqPivotX} y2={212} stroke="#dc2626" strokeWidth={3.4} strokeLinecap="round" />
                <polygon points={`${eqPivotX - 5},204 ${eqPivotX + 5},204 ${eqPivotX},222`} fill="#dc2626" />

                {/* 可拖曳騎碼滑塊 */}
                <g
                  data-testid="m01-balance-rider-handle"
                  transform={`translate(${eqRiderMinX + (riderG / 10) * (eqRiderMaxX - eqRiderMinX)}, 78)`}
                  onPointerDown={(e) => handleBeamRiderPointerDown('equal_arm', e)}
                  onPointerMove={handleBeamRiderPointerMove}
                  onPointerUp={handleBeamRiderPointerUp}
                  onPointerCancel={handleBeamRiderPointerUp}
                  style={{ touchAction: 'none' }}
                  className="cursor-ew-resize"
                >
                  <rect x={-24} y={-24} width={48} height={64} fill="transparent" />
                  <rect x={-7} y={-11} width={14} height={22} rx={3} fill="#e11d48" stroke="#881337" strokeWidth={1.4} />
                  <polygon points="-4,-11 4,-11 0,-18" fill="#e11d48" />
                  <rect x={-30} y={18} width={60} height={22} rx={6} fill="#881337" />
                  <text
                    x={0}
                    y={33}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize={13}
                    fontWeight={800}
                    fontFamily="ui-monospace, monospace"
                  >
                    {riderG.toFixed(1)}g
                  </text>
                </g>

                {/* 左懸吊盤（反向旋轉維持鉛直懸掛） */}
                <g transform={`translate(156, 86) rotate(${-displayAngleDeg})`}>
                  <line x1={0} y1={0} x2={-52} y2={132} stroke="#475569" strokeWidth={2.2} />
                  <line x1={0} y1={0} x2={52} y2={132} stroke="#475569" strokeWidth={2.2} />
                  <path d="M -64 132 H 64 L 54 142 H -54 Z" fill="#cbd5e1" stroke="#475569" strokeWidth={1.6} />
                  {leftMaterial ? (
                    <g
                      data-testid="m01-left-pan-object"
                      onPointerDown={(e) => startDrag({ kind: 'material-from-pan', materialId: leftMaterial.id }, e)}
                      style={{ touchAction: 'none' }}
                      className="cursor-grab active:cursor-grabbing"
                    >
                      <MaterialBlockSvg materialId={leftMaterial.id} x={-36} y={76} width={72} height={56} idPrefix="eq-pan-left" />
                    </g>
                  ) : (
                    <text x={0} y={122} textAnchor="middle" fill="#64748b" fontSize={13.5} fontWeight={800}>
                      左盤（待測物）
                    </text>
                  )}
                </g>

                {/* 右懸吊盤 */}
                <g transform={`translate(524, 86) rotate(${-displayAngleDeg})`}>
                  <line x1={0} y1={0} x2={-52} y2={132} stroke="#475569" strokeWidth={2.2} />
                  <line x1={0} y1={0} x2={52} y2={132} stroke="#475569" strokeWidth={2.2} />
                  <path d="M -64 132 H 64 L 54 142 H -54 Z" fill="#cbd5e1" stroke="#475569" strokeWidth={1.6} />
                  {activeWeightPieces.length > 0 ? (
                    activeWeightPieces.map((piece, idx) => {
                      const count = activeWeightPieces.length;
                      const row = idx < 4 ? 0 : 1;
                      const col = row === 0 ? idx : idx - 4;
                      const colsInRow = row === 0 ? Math.min(4, count) : count - 4;
                      const w = piece.massG >= 50 ? 32 : piece.massG >= 20 ? 28 : 24;
                      const h = piece.massG >= 50 ? 40 : piece.massG >= 20 ? 34 : 28;
                      const spacing = 30;
                      const startRowX = -((colsInRow - 1) * spacing) / 2;
                      const cx = startRowX + col * spacing;
                      const bottomY = row === 0 ? 132 : 94;
                      return (
                        <g
                          key={piece.id}
                          data-testid={`m01-pan-weight-${piece.id}`}
                          onPointerDown={(e) =>
                            startDrag({ kind: 'weight-from-pan', massG: piece.massG, pieceId: piece.id }, e)
                          }
                          style={{ touchAction: 'none' }}
                          className="cursor-grab active:cursor-grabbing"
                        >
                          <WeightCylinderSvg
                            massG={piece.massG}
                            x={cx - w / 2}
                            bottomY={bottomY}
                            width={w}
                            height={h}
                            idPrefix={`eq-pan-${piece.id}`}
                          />
                        </g>
                      );
                    })
                  ) : (
                    <text x={0} y={122} textAnchor="middle" fill="#64748b" fontSize={13.5} fontWeight={800}>
                      右盤（砝碼）
                    </text>
                  )}
                </g>
              </g>

              <circle cx={eqPivotX} cy={eqPivotY} r={7.5} fill="#0f172a" />
              <circle cx={eqPivotX} cy={eqPivotY} r={3} fill="#cbd5e1" />
            </>
          ) : (
            /* ==================== 模式 C：三梁天平（單盤、三根橫梁騎碼、免砝碼） ==================== */
            <>
              <rect
                ref={leftPanZoneRef}
                data-testid="m01-left-pan-dropzone"
                x={32}
                y={22}
                width={176}
                height={186}
                rx={18}
                fill={leftPanHighlighted ? '#e0f2fe' : isDraggingMaterial ? '#f0f9ff' : 'transparent'}
                stroke={leftPanHighlighted ? '#0284c7' : isDraggingMaterial ? '#7dd3fc' : 'none'}
                strokeWidth={leftPanHighlighted ? 2.8 : 1.8}
                strokeDasharray="7 5"
              />

              {/* 底座、左支柱與右端零點指標支架 */}
              <rect x={96} y={266} width={528} height={24} rx={8} fill="#334155" />
              <rect x={202} y={152} width={28} height={116} rx={5} fill="#475569" />
              <rect x={596} y={102} width={22} height={166} rx={5} fill="#475569" />

              {/* 右端零點對準尺 */}
              <rect x={592} y={118} width={52} height={68} rx={6} fill="#ffffff" stroke="#94a3b8" strokeWidth={1.8} />
              {[-20, -10, 0, 10, 20].map((dy) => (
                <line
                  key={dy}
                  x1={596}
                  y1={152 + dy}
                  x2={dy === 0 ? 618 : 610}
                  y2={152 + dy}
                  stroke={dy === 0 ? '#0f766e' : '#94a3b8'}
                  strokeWidth={dy === 0 ? 3.2 : 1.6}
                />
              ))}
              <text x={630} y={158} textAnchor="middle" fill="#0f766e" fontSize={18} fontWeight={900}>
                0
              </text>

              {/* 整體可傾斜三梁橫樑＋左單盤＋右端水平指針 */}
              <g transform={`rotate(${tbDisplayAngleDeg} ${tbPivotX} ${tbPivotY})`}>
                {/* 左側單盤支架與秤盤 */}
                <line x1={120} y1={152} x2={216} y2={152} stroke="#475569" strokeWidth={10} />
                <line x1={120} y1={152} x2={120} y2={122} stroke="#475569" strokeWidth={6} />
                <path d="M 52 114 H 188 L 178 124 H 62 Z" fill="#cbd5e1" stroke="#475569" strokeWidth={1.8} />
                {leftMaterial ? (
                  <g
                    data-testid="m01-left-pan-object"
                    onPointerDown={(e) => startDrag({ kind: 'material-from-pan', materialId: leftMaterial.id }, e)}
                    style={{ touchAction: 'none' }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <MaterialBlockSvg materialId={leftMaterial.id} x={82} y={54} width={76} height={60} idPrefix="tb-pan" />
                  </g>
                ) : (
                  <text x={120} y={102} textAnchor="middle" fill="#64748b" fontSize={14} fontWeight={800}>
                    單盤（待測物）
                  </text>
                )}

                {/* 三梁外框與右端對準指針 */}
                <rect x={216} y={96} width={356} height={112} rx={8} fill="#e2e8f0" stroke="#475569" strokeWidth={1.6} />
                <polygon points="572,146 594,152 572,158" fill="#dc2626" />

                {/* 第 1 梁（上）：百克梁 0 ~ 500 g */}
                <rect x={tbRailMinX} y={110} width={tbRailMaxX - tbRailMinX} height={8} rx={3} fill="#64748b" />
                {[0, 100, 200, 300, 400, 500].map((val) => {
                  const mx = tbRailMinX + (val / 500) * (tbRailMaxX - tbRailMinX);
                  return (
                    <g key={val}>
                      <line x1={mx} y1={110} x2={mx} y2={118} stroke="#f8fafc" strokeWidth={1.8} />
                      <text x={mx} y={106} textAnchor="middle" fill="#1e293b" fontSize={12} fontWeight={800} fontFamily="ui-monospace, monospace">
                        {val}
                      </text>
                    </g>
                  );
                })}
                <g
                  data-testid="m01-tb-rider-100"
                  transform={`translate(${tbRailMinX + (beam100G / 500) * (tbRailMaxX - tbRailMinX)}, 114)`}
                  onPointerDown={(e) => handleBeamRiderPointerDown('tb100', e)}
                  onPointerMove={handleBeamRiderPointerMove}
                  onPointerUp={handleBeamRiderPointerUp}
                  onPointerCancel={handleBeamRiderPointerUp}
                  style={{ touchAction: 'none' }}
                  className="cursor-ew-resize"
                >
                  <rect x={-22} y={-16} width={44} height={32} fill="transparent" />
                  <rect x={-16} y={-9} width={32} height={18} rx={4} fill="#0f766e" stroke="#115e59" strokeWidth={1.4} />
                  <text x={0} y={4} textAnchor="middle" fill="#ffffff" fontSize={10.5} fontWeight={800} fontFamily="ui-monospace, monospace">
                    {beam100G}
                  </text>
                </g>

                {/* 第 2 梁（中）：十克梁 0 ~ 100 g */}
                <rect x={tbRailMinX} y={148} width={tbRailMaxX - tbRailMinX} height={8} rx={3} fill="#64748b" />
                {[0, 20, 40, 60, 80, 100].map((val) => {
                  const mx = tbRailMinX + (val / 100) * (tbRailMaxX - tbRailMinX);
                  return (
                    <g key={val}>
                      <line x1={mx} y1={148} x2={mx} y2={156} stroke="#f8fafc" strokeWidth={1.8} />
                      <text x={mx} y={144} textAnchor="middle" fill="#1e293b" fontSize={12} fontWeight={800} fontFamily="ui-monospace, monospace">
                        {val}
                      </text>
                    </g>
                  );
                })}
                <g
                  data-testid="m01-tb-rider-10"
                  transform={`translate(${tbRailMinX + (beam10G / 100) * (tbRailMaxX - tbRailMinX)}, 152)`}
                  onPointerDown={(e) => handleBeamRiderPointerDown('tb10', e)}
                  onPointerMove={handleBeamRiderPointerMove}
                  onPointerUp={handleBeamRiderPointerUp}
                  onPointerCancel={handleBeamRiderPointerUp}
                  style={{ touchAction: 'none' }}
                  className="cursor-ew-resize"
                >
                  <rect x={-22} y={-16} width={44} height={32} fill="transparent" />
                  <rect x={-15} y={-9} width={30} height={18} rx={4} fill="#0284c7" stroke="#0369a1" strokeWidth={1.4} />
                  <text x={0} y={4} textAnchor="middle" fill="#ffffff" fontSize={10.5} fontWeight={800} fontFamily="ui-monospace, monospace">
                    {beam10G}
                  </text>
                </g>

                {/* 第 3 梁（下）：個位細刻梁 0.0 ~ 10.0 g */}
                <rect x={tbRailMinX} y={186} width={tbRailMaxX - tbRailMinX} height={8} rx={3} fill="#64748b" />
                {[0, 2, 4, 6, 8, 10].map((val) => {
                  const mx = tbRailMinX + (val / 10) * (tbRailMaxX - tbRailMinX);
                  return (
                    <g key={val}>
                      <line x1={mx} y1={186} x2={mx} y2={194} stroke="#f8fafc" strokeWidth={1.8} />
                      <text x={mx} y={182} textAnchor="middle" fill="#1e293b" fontSize={12} fontWeight={800} fontFamily="ui-monospace, monospace">
                        {val}
                      </text>
                    </g>
                  );
                })}
                <g
                  data-testid="m01-tb-rider-1"
                  transform={`translate(${tbRailMinX + (beam1G / 10) * (tbRailMaxX - tbRailMinX)}, 190)`}
                  onPointerDown={(e) => handleBeamRiderPointerDown('tb1', e)}
                  onPointerMove={handleBeamRiderPointerMove}
                  onPointerUp={handleBeamRiderPointerUp}
                  onPointerCancel={handleBeamRiderPointerUp}
                  style={{ touchAction: 'none' }}
                  className="cursor-ew-resize"
                >
                  <rect x={-22} y={-16} width={44} height={32} fill="transparent" />
                  <rect x={-18} y={-9} width={36} height={18} rx={4} fill="#e11d48" stroke="#881337" strokeWidth={1.4} />
                  <text x={0} y={4} textAnchor="middle" fill="#ffffff" fontSize={10.5} fontWeight={800} fontFamily="ui-monospace, monospace">
                    {beam1G.toFixed(1)}
                  </text>
                </g>
              </g>

              <circle cx={tbPivotX} cy={tbPivotY} r={8} fill="#0f172a" />
              <circle cx={tbPivotX} cy={tbPivotY} r={3.2} fill="#cbd5e1" />
            </>
          )}
        </svg>

        {/* 左／右校準螺絲微調鈕 */}
        <div className="pointer-events-none absolute bottom-2.5 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-sm">
            <span className="px-1.5 text-xs font-bold text-slate-700">
              {balanceType === 'triple_beam' ? '歸零螺絲' : '左螺絲'}
            </span>
            <button
              type="button"
              data-testid="m01-left-screw-out"
              aria-label="左側校準螺絲向左旋出"
              onClick={() => turnScrew('left', 'out')}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-sky-700 hover:bg-sky-50"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="m01-left-screw-in"
              aria-label="左側校準螺絲向右旋入"
              onClick={() => turnScrew('left', 'in')}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-teal-700 hover:bg-teal-50"
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {balanceType !== 'triple_beam' ? (
            <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-sm">
              <button
                type="button"
                data-testid="m01-right-screw-in"
                aria-label="右側校準螺絲向左旋入"
                onClick={() => turnScrew('right', 'in')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-teal-700 hover:bg-teal-50"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="m01-right-screw-out"
                aria-label="右側校準螺絲向右旋出"
                onClick={() => turnScrew('right', 'out')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-sky-700 hover:bg-sky-50"
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="px-1.5 text-xs font-bold text-slate-700">右螺絲</span>
            </div>
          ) : null}
        </div>
      </div>

      {/* ==================== 底部雙托盤：待測物 ｜ 砝碼盒（或三梁騎碼微調） ==================== */}
      <div className="shrink-0 grid grid-cols-1 gap-1.5 lg:grid-cols-12">
        {/* 左托盤：待測物 */}
        <div
          data-testid="m01-balance-specimen-tray"
          className="flex flex-col gap-1.5 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-xs font-bold text-slate-800">
              待測物（拖曳放上{balanceType === 'triple_beam' ? '單盤' : '左盤'}）
            </span>
            {hasObjectOnLeftPan ? (
              <button
                type="button"
                data-testid="m01-toggle-left-object"
                onClick={() => setLeftMaterialId(null)}
                className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                取下待測物
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
            {M01_MATERIALS.map((mat) => {
              const onPan = leftMaterialId === mat.id;
              return (
                <button
                  key={mat.id}
                  type="button"
                  data-testid={`m01-balance-mat-${mat.id}`}
                  aria-pressed={onPan}
                  onPointerDown={(e) =>
                    startDrag({ kind: 'material-from-tray', materialId: mat.id }, e)
                  }
                  style={{ touchAction: 'none' }}
                  className={`flex min-h-[56px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1 text-xs font-bold select-none transition-colors ${
                    onPan
                      ? 'border-sky-700 bg-sky-50 text-sky-950 ring-1 ring-sky-600/30 cursor-grab'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-sky-400 hover:bg-white cursor-grab active:cursor-grabbing'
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
        </div>

        {/* 右托盤：上皿／等臂顯示砝碼盒；三梁顯示三根橫梁騎碼精細滑桿 */}
        {balanceType === 'triple_beam' ? (
          <div
            data-testid="m01-triple-beam-controls"
            className="flex flex-col gap-1.5 rounded-2xl border border-teal-300 bg-teal-50/40 p-2 shadow-sm lg:col-span-7"
          >
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-xs font-bold text-teal-950">
                三梁騎碼調整（可直接拖曳上方橫梁騎碼或滑動下方拉桿）
              </span>
              <button
                type="button"
                data-testid="m01-balance-clear-weights"
                onClick={() => {
                  setBeam100G(0);
                  setBeam10G(0);
                  setBeam1G(0);
                }}
                className="min-h-[44px] min-w-[44px] rounded-lg border border-teal-300 bg-white px-2.5 text-xs font-bold text-teal-950 hover:bg-teal-100"
              >
                騎碼歸零
              </button>
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              <label className="flex flex-col gap-1 rounded-xl border border-teal-200 bg-white px-2.5 py-1.5">
                <div className="flex items-center justify-between font-mono text-sm font-extrabold text-teal-900">
                  <span>百克梁</span>
                  <span>{beam100G} g</span>
                </div>
                <input
                  type="range"
                  data-testid="m01-tb-slider-100"
                  min={0}
                  max={500}
                  step={100}
                  value={beam100G}
                  onChange={(e) => setBeam100G(Number(e.target.value))}
                  className="h-9 w-full cursor-pointer accent-teal-700"
                />
              </label>

              <label className="flex flex-col gap-1 rounded-xl border border-sky-200 bg-white px-2.5 py-1.5">
                <div className="flex items-center justify-between font-mono text-sm font-extrabold text-sky-900">
                  <span>十克梁</span>
                  <span>{beam10G} g</span>
                </div>
                <input
                  type="range"
                  data-testid="m01-tb-slider-10"
                  min={0}
                  max={100}
                  step={10}
                  value={beam10G}
                  onChange={(e) => setBeam10G(Number(e.target.value))}
                  className="h-9 w-full cursor-pointer accent-sky-700"
                />
              </label>

              <label className="flex flex-col gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5">
                <div className="flex items-center justify-between font-mono text-sm font-extrabold text-rose-900">
                  <span>個位梁</span>
                  <span>{beam1G.toFixed(1)} g</span>
                </div>
                <input
                  type="range"
                  data-testid="m01-tb-slider-1"
                  min={0}
                  max={10}
                  step={0.1}
                  value={beam1G}
                  onChange={(e) => setBeam1G(Number(e.target.value))}
                  className="h-9 w-full cursor-pointer accent-rose-600"
                />
              </label>
            </div>
          </div>
        ) : (
          <div
            data-testid="m01-balance-weight-box"
            className="flex flex-col gap-1.5 rounded-2xl border border-amber-300/90 bg-amber-50/40 p-2 shadow-sm lg:col-span-7"
          >
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-xs font-bold text-amber-950">
                限量砝碼盒（拖曳放上右盤 · 點擊盤上砝碼可放回）
              </span>
              <button
                type="button"
                data-testid="m01-balance-clear-weights"
                onClick={() => {
                  setActiveWeightIds([]);
                  setRiderG(0);
                }}
                className="min-h-[44px] min-w-[44px] rounded-lg border border-amber-300 bg-white px-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
              >
                全數放回
              </button>
            </div>

            <div
              className={`grid gap-1.5 ${
                balanceType === 'top_pan'
                  ? 'grid-cols-3 sm:grid-cols-9'
                  : 'grid-cols-3 sm:grid-cols-6'
              }`}
            >
              {activeWeightSpecs.map((spec) => {
                const availablePieceId = spec.pieceIds.find((id) => !activeWeightIds.includes(id));
                const remaining = spec.pieceIds.filter((id) => !activeWeightIds.includes(id)).length;
                const depleted = remaining === 0;
                return (
                  <button
                    key={spec.massG}
                    type="button"
                    data-testid={`m01-weight-slot-${spec.massG}g`}
                    data-remaining={remaining}
                    aria-disabled={depleted}
                    disabled={depleted}
                    onPointerDown={(e) => {
                      if (!availablePieceId) return;
                      startDrag(
                        { kind: 'weight-from-box', massG: spec.massG, pieceId: availablePieceId },
                        e,
                      );
                    }}
                    style={{ touchAction: 'none' }}
                    className={`relative flex min-h-[56px] min-w-[44px] flex-col items-center justify-center rounded-xl border px-1 py-1 select-none transition-colors ${
                      depleted
                        ? 'cursor-not-allowed border-dashed border-slate-300 bg-slate-100/80 text-slate-400'
                        : 'cursor-grab border-amber-300 bg-white text-amber-950 hover:border-amber-500 hover:bg-amber-50 active:cursor-grabbing'
                    }`}
                  >
                    <WeightThumbnailSvg
                      massG={spec.massG}
                      depleted={depleted}
                      className="h-6 w-6 shrink-0"
                    />
                    <span className="font-mono text-xs font-extrabold leading-tight">
                      {spec.label}
                    </span>
                    <span
                      data-testid={`m01-weight-qty-${spec.massG}g`}
                      className={`rounded-full px-1 py-0.5 font-mono text-[10px] font-bold leading-none ${
                        depleted ? 'bg-slate-200 text-slate-500' : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {depleted ? '用完' : `${remaining}/${spec.maxQty}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 按需展開的誤差分析與量測紀錄浮動面板 */}
      {showAnalysisPopover ? (
        <div
          data-testid="m01-balance-error-panel"
          className="absolute right-2 top-14 z-30 w-[min(92vw,400px)] rounded-2xl border border-slate-300 bg-white p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              {errorComparison.isZeroCalibrated && errorComparison.isBalanced ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
              )}
              <span>測量讀數與未歸零誤差對照</span>
            </div>
            <button
              type="button"
              onClick={() => setShowAnalysisPopover(false)}
              aria-label="關閉誤差分析面板"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
              <div className="text-xs font-bold text-slate-500">表觀讀數</div>
              <div className="font-mono text-lg font-extrabold text-slate-900 tabular-nums">
                {readingFormatted.text}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
              <div className="text-xs font-bold text-slate-500">真實質量</div>
              <div
                data-testid="m01-balance-true-mass"
                className="font-mono text-lg font-extrabold text-teal-800 tabular-nums"
              >
                {hasObjectOnLeftPan ? `${errorComparison.trueMassG.toFixed(1)} g` : '0.0 g'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
              <div className="text-xs font-bold text-slate-500">未歸零誤差</div>
              <div
                data-testid="m01-balance-sys-error"
                className={`font-mono text-lg font-extrabold tabular-nums ${
                  Math.abs(zeroOffsetG) > 0.05 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {hasObjectOnLeftPan
                  ? `${errorComparison.systematicErrorG >= 0 ? '+' : ''}${errorComparison.systematicErrorG.toFixed(1)} g`
                  : `${zeroOffsetG >= 0 ? '+' : ''}${zeroOffsetG.toFixed(1)} g`}
              </div>
            </div>
          </div>

          <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold leading-relaxed text-slate-700">
            {errorComparison.explanation}
          </p>

          {recordedMasses.length > 0 ? (
            <div className="mt-2 max-h-36 space-y-1 overflow-y-auto border-t border-slate-200 pt-2 text-xs">
              {recordedMasses.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1 font-mono"
                >
                  <span className="font-sans font-semibold text-slate-800">
                    {item.balanceLabel} · {item.materialName}
                  </span>
                  <span className="font-bold text-slate-800">
                    {item.apparentG.toFixed(1)}g / 真實 {item.trueG.toFixed(1)}g{' '}
                    <span className={item.calibrated ? 'text-emerald-700' : 'text-amber-700'}>
                      {item.calibrated ? '(已歸零)' : '(未歸零)'}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 跟隨滑鼠／手指的半透明拖曳預覽影子 */}
      {dragState && dragState.moved ? (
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
          className="rounded-xl bg-white/85 p-1.5 shadow-xl ring-2 ring-teal-600/60"
        >
          {dragState.payload.kind === 'material-from-tray' ||
          dragState.payload.kind === 'material-from-pan' ? (
            <MaterialThumbnailSvg
              materialId={dragState.payload.materialId}
              className="h-12 w-12"
            />
          ) : (
            <WeightThumbnailSvg massG={dragState.payload.massG} className="h-12 w-12" />
          )}
        </div>
      ) : null}
    </div>
  );
}
