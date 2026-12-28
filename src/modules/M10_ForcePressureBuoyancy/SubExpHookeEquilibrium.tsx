import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Minus,
  Plus,
  RotateCcw,
  Scale,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { LivePlotter } from '../../components/data-logger';
import type { SeriesMeta } from '../../engines/dataLoggerMath';
import {
  formatPhysicalState,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M10_SPRING_PRESETS,
  M10_UNKNOWN_OBJECT_PRESETS,
  convertForce,
  evaluateHookeExperiment,
  evaluateRingEquilibrium,
  fitHookeSpringConstant,
  inferWeightFromExtension,
  type ForceUnit,
  type RingForceInput,
  type SpringArrangement,
  type SpringPresetId,
  type UnknownObjectId,
} from './m10Engine';

export type HookeEquilibriumSubView = 'hooke' | 'equilibrium';
export type HookeLoadSource = 'weights' | 'unknown_object';

export interface HookeRecordedSample {
  id: string;
  arrangement: SpringArrangement;
  springPresetId: SpringPresetId;
  loadSource: HookeLoadSource;
  unknownObjectId: UnknownObjectId | null;
  forceGf: number;
  forceN: number;
  extensionCm: number | null;
  totalLengthCm: number | null;
  isWithinElasticLimit: boolean;
}

export interface SubExpHookeEquilibriumObservation {
  subView: HookeEquilibriumSubView;
  forceUnit: ForceUnit;
  arrangement: SpringArrangement;
  springPresetId: SpringPresetId;
  isUnknownSpring: boolean;
  trueSpringConstantGfPerCm: number;
  equivalentKGfPerCm: number | null;
  loadSource: HookeLoadSource;
  unknownObjectId: UnknownObjectId;
  trueUnknownWeightGf: number;
  currentForceGf: number;
  currentExtensionCm: number | null;
  currentTotalLengthCm: number | null;
  isWithinElasticLimit: boolean;
  isDeformed: boolean;
  hasTriggeredOverlimit: boolean;
  recordedSamples: HookeRecordedSample[];
  fittedSpringConstantGfPerCm: number | null;
  fittedR2: number | null;
  ringForceCount: 2 | 3;
  ringIsBalanced: boolean;
  ringIsCollinearOpposite: boolean;
  ringNetMagnitudeGf: number | null;
  ringNetAngleDeg: number | null;
}

export interface SubExpHookeEquilibriumProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpHookeEquilibriumObservation) => void;
}

interface RingScaleState {
  id: string;
  label: string;
  color: string;
  magnitudeGf: number;
  angleDeg: number;
}

const HOOKE_SVG_W = 420;
const HOOKE_SVG_H = 440;
const STAND_TOP_Y = 34;
const PX_PER_CM = 10.5;
const MAX_RULER_CM = 34;

const RING_SVG_W = 440;
const RING_SVG_H = 380;
const RING_CX = 220;
const RING_CY = 190;
const TABLE_RADIUS_PX = 148;

const INITIAL_RING_SCALES: readonly RingScaleState[] = [
  { id: 'f1', label: '彈簧秤 F₁', color: '#0284c7', magnitudeGf: 100, angleDeg: 180 },
  { id: 'f2', label: '彈簧秤 F₂', color: '#0f766e', magnitudeGf: 100, angleDeg: 0 },
  { id: 'f3', label: '彈簧秤 F₃', color: '#7c3aed', magnitudeGf: 100, angleDeg: 270 },
];

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function buildCoilPath(
  xCenter: number,
  yTop: number,
  yBottom: number,
  coils: number,
  halfWidth: number,
  deformed: boolean,
): string {
  const safeSpan = Math.max(16, yBottom - yTop);
  const lead = Math.min(10, safeSpan * 0.12);
  const startY = yTop + lead;
  const endY = yBottom - lead;
  const bodySpan = Math.max(8, endY - startY);

  const pts: string[] = [`M ${xCenter.toFixed(1)} ${yTop.toFixed(1)}`, `L ${xCenter.toFixed(1)} ${startY.toFixed(1)}`];
  for (let i = 1; i <= coils; i += 1) {
    const frac = i / (coils + 1);
    const irregularity = deformed ? Math.sin(i * 2.1) * 0.045 : 0;
    const y = startY + (frac + irregularity) * bodySpan;
    const side = i % 2 === 1 ? -1 : 1;
    const widthFactor = deformed ? (i % 3 === 0 ? 0.68 : 0.85) : 1;
    const x = xCenter + side * halfWidth * widthFactor;
    pts.push(`L ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  pts.push(`L ${xCenter.toFixed(1)} ${endY.toFixed(1)}`);
  pts.push(`L ${xCenter.toFixed(1)} ${yBottom.toFixed(1)}`);
  return pts.join(' ');
}

export function SubExpHookeEquilibrium({
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpHookeEquilibriumProps) {
  // 子視圖切換：虎克定律 vs 鋼圈平衡檯
  const [subView, setSubView] = useState<HookeEquilibriumSubView>('hooke');
  const [forceUnit, setForceUnit] = useState<ForceUnit>('gf');

  // === (a) 虎克定律狀態 ===
  const [arrangement, setArrangement] = useState<SpringArrangement>('single');
  const [springPresetId, setSpringPresetId] =
    useState<SpringPresetId>('std_medium');
  const [k1CustomGfPerCm, setK1CustomGfPerCm] = useState<number>(20);
  const [k2CustomGfPerCm, setK2CustomGfPerCm] = useState<number>(20);
  const [loadSource, setLoadSource] = useState<HookeLoadSource>('weights');
  const [weightMassGf, setWeightMassGf] = useState<number>(60);
  const [unknownObjectId, setUnknownObjectId] =
    useState<UnknownObjectId>('obj_x1');
  const [recordedSamples, setRecordedSamples] = useState<HookeRecordedSample[]>(
    [],
  );
  const [hasTriggeredOverlimit, setHasTriggeredOverlimit] =
    useState<boolean>(false);
  const [deformedSpringKeys, setDeformedSpringKeys] = useState<
    Record<string, boolean>
  >({});

  // === (b) 鋼圈二力／三力平衡狀態 ===
  const [ringForceCount, setRingForceCount] = useState<2 | 3>(2);
  const [ringScales, setRingScales] = useState<RingScaleState[]>(() =>
    INITIAL_RING_SCALES.map((s) => ({ ...s })),
  );
  const [showVectorArrows, setShowVectorArrows] = useState<boolean>(true);
  const [draggingScaleId, setDraggingScaleId] = useState<string | null>(null);

  const ringSvgRef = useRef<SVGSVGElement | null>(null);
  const prevResetRef = useRef<number>(resetCounter);

  const activeSpringPreset = useMemo(
    () =>
      M10_SPRING_PRESETS.find((p) => p.id === springPresetId) ??
      M10_SPRING_PRESETS[0],
    [springPresetId],
  );

  const activeUnknownObject = useMemo(
    () =>
      M10_UNKNOWN_OBJECT_PRESETS.find((o) => o.id === unknownObjectId) ??
      M10_UNKNOWN_OBJECT_PRESETS[0],
    [unknownObjectId],
  );

  // 重設處理
  useEffect(() => {
    if (resetCounter === prevResetRef.current) return;
    prevResetRef.current = resetCounter;
    setArrangement('single');
    setSpringPresetId('std_medium');
    setK1CustomGfPerCm(20);
    setK2CustomGfPerCm(20);
    setLoadSource('weights');
    setWeightMassGf(60);
    setUnknownObjectId('obj_x1');
    setRecordedSamples([]);
    setHasTriggeredOverlimit(false);
    setDeformedSpringKeys({});
    setRingForceCount(2);
    setRingScales(INITIAL_RING_SCALES.map((s) => ({ ...s })));
    setShowVectorArrows(true);
    setDraggingScaleId(null);
  }, [resetCounter]);

  const effectiveK1 = activeSpringPreset.isUnknown
    ? activeSpringPreset.springConstantGfPerCm
    : k1CustomGfPerCm;
  const effectiveK2 = activeSpringPreset.isUnknown
    ? activeSpringPreset.springConstantGfPerCm
    : k2CustomGfPerCm;
  const effectiveArrangement: SpringArrangement = activeSpringPreset.isUnknown
    ? 'single'
    : arrangement;

  const activeForceGf =
    loadSource === 'unknown_object'
      ? activeUnknownObject.weightGf
      : weightMassGf;

  const activeSpringKey = `${springPresetId}:${effectiveArrangement}`;
  const isSpringPreviouslyDeformed = Boolean(deformedSpringKeys[activeSpringKey]);

  const hookeResult = useMemo(
    () =>
      evaluateHookeExperiment({
        force: activeForceGf,
        forceUnit: 'gf',
        arrangement: effectiveArrangement,
        k1GfPerCm: effectiveK1,
        k2GfPerCm: effectiveK2,
        restLengthCm: activeSpringPreset.restLengthCm,
        elasticLimit1Gf: activeSpringPreset.elasticLimitForceGf,
        elasticLimit2Gf: activeSpringPreset.elasticLimitForceGf,
        hasPreviouslyExceededLimit: isSpringPreviouslyDeformed,
      }),
    [
      activeForceGf,
      effectiveArrangement,
      effectiveK1,
      effectiveK2,
      activeSpringPreset.restLengthCm,
      activeSpringPreset.elasticLimitForceGf,
      isSpringPreviouslyDeformed,
    ],
  );

  useEffect(() => {
    if (hookeResult.isDeformed) {
      setHasTriggeredOverlimit(true);
      setDeformedSpringKeys((prev) =>
        prev[activeSpringKey] ? prev : { ...prev, [activeSpringKey]: true },
      );
    }
  }, [hookeResult.isDeformed, activeSpringKey]);

  const handleReplaceSpring = () => {
    setDeformedSpringKeys((prev) => {
      const next = { ...prev };
      delete next[activeSpringKey];
      return next;
    });
    setLoadSource('weights');
    setWeightMassGf(0);
    setRecordedSamples((prev) =>
      prev.filter(
        (s) =>
          !(
            s.springPresetId === springPresetId &&
            s.arrangement === effectiveArrangement &&
            !s.isWithinElasticLimit
          ),
      ),
    );
  };

  // 由紀錄點計算回歸斜率 k
  const fittedK = useMemo(() => {
    const validSamples = recordedSamples
      .filter(
        (s) =>
          s.isWithinElasticLimit &&
          s.extensionCm !== null &&
          s.springPresetId === springPresetId &&
          s.arrangement === effectiveArrangement,
      )
      .map((s) => ({
        extensionCm: s.extensionCm as number,
        forceGf: s.forceGf,
      }));
    return fitHookeSpringConstant(validSamples);
  }, [recordedSamples, springPresetId, effectiveArrangement]);

  // 若已測得 k 且掛上未知掛物，顯示反推推算重量
  const inferredUnknownWeightState = useMemo(() => {
    if (
      loadSource !== 'unknown_object' ||
      !fittedK ||
      hookeResult.extensionCm === null
    ) {
      return null;
    }
    return inferWeightFromExtension({
      extensionCm: hookeResult.extensionCm,
      springConstantGfPerCm: fittedK.springConstantGfPerCm,
      unit: forceUnit,
    });
  }, [loadSource, fittedK, hookeResult.extensionCm, forceUnit]);

  // 鋼圈平衡計算
  const activeRingInputs: RingForceInput[] = useMemo(
    () =>
      ringScales.slice(0, ringForceCount).map((s) => ({
        id: s.id,
        label: s.label,
        magnitude:
          forceUnit === 'gf'
            ? s.magnitudeGf
            : convertForce(s.magnitudeGf, 'gf', 'N'),
        angleDeg: s.angleDeg,
        enabled: true,
      })),
    [ringScales, ringForceCount, forceUnit],
  );

  const ringResult = useMemo(
    () =>
      evaluateRingEquilibrium({
        forces: activeRingInputs,
        unit: forceUnit,
        tolerance: forceUnit === 'gf' ? 2.5 : 0.025,
      }),
    [activeRingInputs, forceUnit],
  );

  const ringNetMagnitudeGf = useMemo(() => {
    if (ringResult.netMagnitude === null) return null;
    return forceUnit === 'gf'
      ? ringResult.netMagnitude
      : convertForce(ringResult.netMagnitude, 'N', 'gf');
  }, [ringResult.netMagnitude, forceUnit]);

  // 回報觀察狀態（供未來 T25 過關任務檢核）
  useEffect(() => {
    onObservationChange?.({
      subView,
      forceUnit,
      arrangement: effectiveArrangement,
      springPresetId,
      isUnknownSpring: activeSpringPreset.isUnknown,
      trueSpringConstantGfPerCm: activeSpringPreset.springConstantGfPerCm,
      equivalentKGfPerCm: hookeResult.equivalentKGfPerCm,
      loadSource,
      unknownObjectId,
      trueUnknownWeightGf: activeUnknownObject.weightGf,
      currentForceGf: hookeResult.forceGf,
      currentExtensionCm: hookeResult.extensionCm,
      currentTotalLengthCm: hookeResult.totalLengthCm,
      isWithinElasticLimit: hookeResult.isWithinElasticLimit,
      isDeformed: hookeResult.isDeformed,
      hasTriggeredOverlimit,
      recordedSamples,
      fittedSpringConstantGfPerCm: fittedK?.springConstantGfPerCm ?? null,
      fittedR2: fittedK?.r2 ?? null,
      ringForceCount,
      ringIsBalanced: ringResult.isBalanced,
      ringIsCollinearOpposite: ringResult.isCollinearOpposite,
      ringNetMagnitudeGf,
      ringNetAngleDeg: ringResult.netAngleDeg,
    });
  }, [
    subView,
    forceUnit,
    effectiveArrangement,
    springPresetId,
    activeSpringPreset,
    hookeResult,
    loadSource,
    unknownObjectId,
    activeUnknownObject.weightGf,
    hasTriggeredOverlimit,
    recordedSamples,
    fittedK,
    ringForceCount,
    ringResult.isBalanced,
    ringResult.isCollinearOpposite,
    ringNetMagnitudeGf,
    ringResult.netAngleDeg,
    onObservationChange,
  ]);

  // 切換為未知彈簧預設值
  const handleSelectSpringPreset = (id: SpringPresetId) => {
    const preset = M10_SPRING_PRESETS.find((p) => p.id === id);
    setSpringPresetId(id);
    if (preset) {
      setK1CustomGfPerCm(preset.springConstantGfPerCm);
      setK2CustomGfPerCm(preset.springConstantGfPerCm);
      if (preset.isUnknown) {
        setArrangement('single');
      }
    }
  };

  // 記錄虎克數據點
  const handleRecordHookePoint = () => {
    if (!hookeResult.isValid) return;
    const id = `m10-hooke-${Date.now()}-${recordedSamples.length + 1}`;
    const sample: HookeRecordedSample = {
      id,
      arrangement: effectiveArrangement,
      springPresetId,
      loadSource,
      unknownObjectId: loadSource === 'unknown_object' ? unknownObjectId : null,
      forceGf: hookeResult.forceGf,
      forceN: hookeResult.forceN,
      extensionCm: hookeResult.extensionCm,
      totalLengthCm: hookeResult.totalLengthCm,
      isWithinElasticLimit: hookeResult.isWithinElasticLimit,
    };
    setRecordedSamples((prev) => [...prev, sample]);

    const tVal =
      forceUnit === 'gf'
        ? Number(hookeResult.forceGf.toFixed(1))
        : Number(hookeResult.forceN.toFixed(3));

    onRecordDataPoint?.({
      id,
      t: tVal,
      series: {
        extension: hookeResult.extensionState,
        totalLength: hookeResult.totalLengthState,
      },
      note: `${activeSpringPreset.isUnknown ? activeSpringPreset.label : `${effectiveArrangement} (k_eq=${hookeResult.equivalentKGfPerCm?.toFixed(1)} gf/cm)`}${
        hookeResult.isDeformed ? '・超過彈性限度（永久形變）' : ''
      }`,
    });
  };

  const hookePlotPoints: DataPoint[] = useMemo(
    () =>
      recordedSamples.map((s) => ({
        id: s.id,
        t:
          forceUnit === 'gf'
            ? Number(s.forceGf.toFixed(1))
            : Number(s.forceN.toFixed(3)),
        series: {
          extension:
            s.extensionCm !== null
              ? s.extensionCm
              : {
                  kind: 'unmodeled' as const,
                  display: '—' as const,
                  reason: '超過彈性限度（永久形變）',
                  unit: 'cm',
                },
        },
      })),
    [recordedSamples, forceUnit],
  );

  const hookePlotSeries: SeriesMeta[] = useMemo(
    () => [
      {
        key: 'extension',
        label: '伸長量 Δx',
        unit: 'cm',
        color: '#0f766e',
        precision: 2,
      },
    ],
    [],
  );

  // === 鋼圈平衡拖曳互動 ===
  const updateScaleValue = (
    scaleId: string,
    patch: Partial<Pick<RingScaleState, 'magnitudeGf' | 'angleDeg'>>,
  ) => {
    setRingScales((prev) =>
      prev.map((item) => (item.id === scaleId ? { ...item, ...patch } : item)),
    );
  };

  const handleSelectRingForceCount = (count: 2 | 3) => {
    setRingForceCount(count);
    if (count === 2) {
      setRingScales([
        { id: 'f1', label: '彈簧秤 F₁', color: '#0284c7', magnitudeGf: 100, angleDeg: 180 },
        { id: 'f2', label: '彈簧秤 F₂', color: '#0f766e', magnitudeGf: 100, angleDeg: 0 },
        { id: 'f3', label: '彈簧秤 F₃', color: '#7c3aed', magnitudeGf: 100, angleDeg: 270 },
      ]);
    } else {
      setRingScales([
        { id: 'f1', label: '彈簧秤 F₁', color: '#0284c7', magnitudeGf: 100, angleDeg: 150 },
        { id: 'f2', label: '彈簧秤 F₂', color: '#0f766e', magnitudeGf: 100, angleDeg: 30 },
        { id: 'f3', label: '彈簧秤 F₃', color: '#7c3aed', magnitudeGf: 100, angleDeg: 270 },
      ]);
    }
  };

  const handleRingChallengePreset = () => {
    if (ringForceCount === 2) {
      setRingScales([
        { id: 'f1', label: '彈簧秤 F₁', color: '#0284c7', magnitudeGf: 120, angleDeg: 180 },
        { id: 'f2', label: '彈簧秤 F₂', color: '#0f766e', magnitudeGf: 75, angleDeg: 15 },
        ringScales[2],
      ]);
    } else {
      setRingScales([
        { id: 'f1', label: '彈簧秤 F₁', color: '#0284c7', magnitudeGf: 80, angleDeg: 180 },
        { id: 'f2', label: '彈簧秤 F₂', color: '#0f766e', magnitudeGf: 60, angleDeg: 90 },
        { id: 'f3', label: '彈簧秤 F₃', color: '#7c3aed', magnitudeGf: 65, angleDeg: 305 },
      ]);
    }
  };

  const handleAutoBalanceRing = () => {
    if (ringForceCount === 2) {
      const f1 = ringScales[0];
      updateScaleValue('f2', {
        magnitudeGf: f1.magnitudeGf,
        angleDeg: Math.round((f1.angleDeg + 180) % 360),
      });
    } else {
      // 計算前兩力合力的反向作為第三力
      const firstTwo = evaluateRingEquilibrium({
        forces: ringScales.slice(0, 2).map((s) => ({
          id: s.id,
          magnitude: s.magnitudeGf,
          angleDeg: s.angleDeg,
        })),
        unit: 'gf',
      });
      if (firstTwo.equilibrant) {
        updateScaleValue('f3', {
          magnitudeGf: Math.round(clamp(firstTwo.equilibrant.magnitude, 0, 200)),
          angleDeg: Math.round(firstTwo.equilibrant.angleDeg) % 360,
        });
      }
    }
  };

  const applyPointerToScale = useCallback(
    (clientX: number, clientY: number, scaleId: string) => {
      const svg = ringSvgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const svgX = ((clientX - rect.left) / rect.width) * RING_SVG_W;
      const svgY = ((clientY - rect.top) / rect.height) * RING_SVG_H;
      const dx = svgX - RING_CX;
      const dy = RING_CY - svgY; // 上為 +y
      const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const angleDeg = Math.round((rawDeg < 0 ? rawDeg + 360 : rawDeg)) % 360;
      const distPx = Math.hypot(dx, dy);
      const magRaw = ((distPx - 36) / (TABLE_RADIUS_PX - 36)) * 200;
      const magnitudeGf = Math.round(clamp(magRaw, 0, 200) / 5) * 5;
      updateScaleValue(scaleId, { angleDeg, magnitudeGf });
    },
    [],
  );

  const handleScalePointerDown = (
    e: ReactPointerEvent<SVGGElement>,
    scaleId: string,
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingScaleId(scaleId);
    applyPointerToScale(e.clientX, e.clientY, scaleId);
  };

  const handleScalePointerMove = (e: ReactPointerEvent<SVGGElement>) => {
    if (!draggingScaleId) return;
    applyPointerToScale(e.clientX, e.clientY, draggingScaleId);
  };

  const handleScalePointerUp = () => {
    setDraggingScaleId(null);
  };

  // === 虎克定律 SVG 幾何 ===
  const restBottomY = STAND_TOP_Y + hookeResult.restLengthCm * PX_PER_CM;
  const currentTotalCm =
    hookeResult.restLengthCm + hookeResult.visualExtensionCm;
  const springBottomY = clamp(
    STAND_TOP_Y + currentTotalCm * PX_PER_CM,
    STAND_TOP_Y + 42,
    STAND_TOP_Y + MAX_RULER_CM * PX_PER_CM,
  );

  const extFormatted = formatPhysicalState(hookeResult.extensionState);
  const totalFormatted = formatPhysicalState(hookeResult.totalLengthState);
  const forceFormatted = formatPhysicalState(hookeResult.forceState);
  const kFormatted = formatPhysicalState(hookeResult.equivalentKState);

  const formatUnitText = (text: string) =>
    text.replace(/gf\/cm/g, 'gw/cm').replace(/gf/g, 'gw');

  const displayForce = (gf: number) =>
    forceUnit === 'gf'
      ? `${gf.toFixed(1)} gw`
      : `${convertForce(gf, 'gf', 'N').toFixed(2)} N`;

  // 砝碼堆疊數（每 20 gw 畫一塊，最多 12 塊）
  const weightBlockCount =
    loadSource === 'weights' ? Math.min(12, Math.round(weightMassGf / 20)) : 0;

  // 鋼圈中心 SVG 座標
  const ringDispScalePx = 12;
  const ringPosX = RING_CX + ringResult.ringOffsetCm.x * ringDispScalePx;
  const ringPosY = RING_CY - ringResult.ringOffsetCm.y * ringDispScalePx;

  const [showSpringConfig, setShowSpringConfig] = useState(false);
  const [showRingControls, setShowRingControls] = useState(false);

  return (
    <div
      data-testid="m10-sub1-hooke-equilibrium"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden p-2 text-slate-900"
    >
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div
          role="tablist"
          aria-label="子實驗 1 切換視圖"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            role="tab"
            data-testid="m10-sub1-view-hooke"
            aria-selected={subView === 'hooke'}
            onClick={() => setSubView('hooke')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold transition-colors ${
              subView === 'hooke'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Scale className="h-4 w-4" aria-hidden="true" />
            <span>(a) 虎克定律與串並聯</span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="m10-sub1-view-equilibrium"
            aria-selected={subView === 'equilibrium'}
            onClick={() => setSubView('equilibrium')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold transition-colors ${
              subView === 'equilibrium'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Compass className="h-4 w-4" aria-hidden="true" />
            <span>(b) 鋼圈力平衡檯</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {subView === 'hooke' ? (
            <>
              <button
                type="button"
                aria-expanded={showSpringConfig}
                onClick={() => setShowSpringConfig((v) => !v)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                  showSpringConfig
                    ? 'border-indigo-700 bg-indigo-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                彈簧設定
              </button>
              <button
                type="button"
                data-testid="m10-hooke-record-btn"
                onClick={handleRecordHookePoint}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-teal-700 bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
              >
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                <span>記錄 ({recordedSamples.length})</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="m10-ring-mode-2"
                aria-pressed={ringForceCount === 2}
                onClick={() => handleSelectRingForceCount(2)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                  ringForceCount === 2
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800'
                }`}
              >
                二力
              </button>
              <button
                type="button"
                data-testid="m10-ring-mode-3"
                aria-pressed={ringForceCount === 3}
                onClick={() => handleSelectRingForceCount(3)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                  ringForceCount === 3
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800'
                }`}
              >
                三力
              </button>
              <button
                type="button"
                data-testid="m10-ring-toggle-vectors"
                aria-pressed={showVectorArrows}
                onClick={() => setShowVectorArrows((v) => !v)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                {showVectorArrows ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                <span>向量</span>
              </button>
              <button
                type="button"
                aria-expanded={showRingControls}
                onClick={() => setShowRingControls((v) => !v)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                  showRingControls
                    ? 'border-indigo-700 bg-indigo-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                數值微調
              </button>
            </>
          )}

          <button
            type="button"
            data-testid="m10-unit-gf"
            aria-pressed={forceUnit === 'gf'}
            onClick={() => setForceUnit('gf')}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
              forceUnit === 'gf'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            gw
          </button>
          <button
            type="button"
            data-testid="m10-unit-n"
            aria-pressed={forceUnit === 'N'}
            onClick={() => setForceUnit('N')}
            className={`min-h-[44px] min-w-[44px] rounded-lg border px-2.5 text-xs font-bold ${
              forceUnit === 'N'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            N
          </button>
        </div>
      </div>

      {subView === 'hooke' ? (
        /* ==================== 子視圖 A：虎克定律與彈簧串並聯 ==================== */
        <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="relative grid flex-1 min-h-0 grid-cols-1 gap-2 lg:grid-cols-12">
            {/* 左主舞台：巨幅彈簧拉伸台與刻度尺 */}
            <div className="flex min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm lg:col-span-7">
              <div className="shrink-0 mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                <div className="flex flex-wrap items-baseline gap-3">
                  <span data-testid="m10-hooke-force-readout" className="font-mono text-lg font-extrabold text-slate-900 tabular-nums">
                    F = {loadSource === 'unknown_object' ? '未知物 (?)' : formatUnitText(forceFormatted.text)}
                  </span>
                  <span data-testid="m10-hooke-ext-readout" className={`font-mono text-lg font-extrabold tabular-nums ${hookeResult.isDeformed ? 'text-rose-700' : 'text-teal-800'}`}>
                    Δx = {extFormatted.text}
                  </span>
                  <span data-testid="m10-hooke-total-readout" className="font-mono text-sm font-bold text-slate-600 tabular-nums">
                    L = {totalFormatted.text}
                  </span>
                  <span data-testid="m10-hooke-k-readout" className="font-mono text-sm font-bold text-slate-600 tabular-nums">
                    k = {activeSpringPreset.isUnknown ? '待測' : formatUnitText(kFormatted.text)}
                  </span>
                </div>

                {hookeResult.isDeformed ? (
                  <div className="flex items-center gap-1.5">
                    <span
                      data-testid="m10-hooke-overlimit-badge"
                      className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-800"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{hookeResult.deformationStatusText}</span>
                    </span>
                    <button
                      type="button"
                      data-testid="m10-hooke-replace-spring"
                      onClick={handleReplaceSpring}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-teal-700 bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>更換彈簧</span>
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>彈性限度內</span>
                  </span>
                )}
              </div>

              <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50/70 p-1">
                <svg
                  data-testid="m10-hooke-svg"
                  viewBox={`0 0 ${HOOKE_SVG_W} ${HOOKE_SVG_H}`}
                  preserveAspectRatio="xMidYMid meet"
                  className="h-full w-full max-h-full"
                  role="img"
                  aria-label="虎克定律彈簧與刻度尺實驗裝置"
                >
                  <rect x={24} y={412} width={216} height={14} rx={4} fill="#334155" />
                  <rect x={44} y={14} width={12} height={400} rx={3} fill="#64748b" />
                  <rect x={44} y={14} width={142} height={12} rx={3} fill="#475569" />
                  <circle cx={136} cy={STAND_TOP_Y - 6} r={5} fill="#0f172a" />

                  <g transform="translate(254, 0)">
                    <rect
                      x={0}
                      y={STAND_TOP_Y - 8}
                      width={62}
                      height={MAX_RULER_CM * PX_PER_CM + 16}
                      rx={5}
                      fill="#fef3c7"
                      stroke="#b45309"
                      strokeWidth={1.5}
                    />
                    {Array.from({ length: MAX_RULER_CM * 2 + 1 }, (_, idx) => {
                      const cm = idx * 0.5;
                      const y = STAND_TOP_Y + cm * PX_PER_CM;
                      const isMajor = idx % 2 === 0;
                      const isFive = cm % 5 === 0;
                      return (
                        <g key={cm}>
                          <line
                            x1={0}
                            y1={y}
                            x2={isFive ? 18 : isMajor ? 13 : 8}
                            y2={y}
                            stroke="#78350f"
                            strokeWidth={isFive ? 1.4 : isMajor ? 1.0 : 0.7}
                          />
                          {isFive ? (
                            <text
                              x={22}
                              y={y + 3.5}
                              fontSize={10}
                              fontWeight={700}
                              fontFamily="ui-monospace, monospace"
                              fill="#78350f"
                            >
                              {cm}
                            </text>
                          ) : null}
                        </g>
                      );
                    })}
                    <text x={52} y={STAND_TOP_Y + 6} textAnchor="end" fontSize={10} fontWeight={700} fill="#92400e">
                      cm
                    </text>
                  </g>

                  <line x1={84} y1={restBottomY} x2={258} y2={restBottomY} stroke="#0284c7" strokeWidth={1.4} strokeDasharray="4 3" />
                  <text x={324} y={restBottomY + 4} fontSize={10.5} fontWeight={700} fill="#0369a1">
                    L₀={hookeResult.restLengthCm.toFixed(0)}cm
                  </text>

                  {effectiveArrangement === 'single' ? (
                    <path
                      d={buildCoilPath(136, STAND_TOP_Y, springBottomY, 12, 14, hookeResult.isDeformed)}
                      fill="none"
                      stroke={hookeResult.isDeformed ? '#dc2626' : activeSpringPreset.isUnknown ? '#7c3aed' : '#0f766e'}
                      strokeWidth={3}
                      strokeLinejoin="round"
                    />
                  ) : effectiveArrangement === 'series' ? (
                    (() => {
                      const ext1 = hookeResult.spring1ExtensionCm ?? hookeResult.visualExtensionCm / 2;
                      const midY = clamp(STAND_TOP_Y + (activeSpringPreset.restLengthCm + ext1) * PX_PER_CM, STAND_TOP_Y + 26, springBottomY - 26);
                      return (
                        <g>
                          <path d={buildCoilPath(136, STAND_TOP_Y, midY - 3, 8, 13, hookeResult.isDeformed)} fill="none" stroke={hookeResult.isDeformed ? '#dc2626' : '#0f766e'} strokeWidth={2.8} strokeLinejoin="round" />
                          <circle cx={136} cy={midY} r={4} fill="#ffffff" stroke="#334155" strokeWidth={2} />
                          <path d={buildCoilPath(136, midY + 3, springBottomY, 8, 13, hookeResult.isDeformed)} fill="none" stroke={hookeResult.isDeformed ? '#dc2626' : '#0284c7'} strokeWidth={2.8} strokeLinejoin="round" />
                        </g>
                      );
                    })()
                  ) : (
                    <g>
                      <line x1={109} y1={STAND_TOP_Y} x2={163} y2={STAND_TOP_Y} stroke="#475569" strokeWidth={3} />
                      <path d={buildCoilPath(113, STAND_TOP_Y, springBottomY - 5, 10, 10, hookeResult.isDeformed)} fill="none" stroke={hookeResult.isDeformed ? '#dc2626' : '#0f766e'} strokeWidth={2.6} strokeLinejoin="round" />
                      <path d={buildCoilPath(159, STAND_TOP_Y, springBottomY - 5, 10, 10, hookeResult.isDeformed)} fill="none" stroke={hookeResult.isDeformed ? '#dc2626' : '#0284c7'} strokeWidth={2.6} strokeLinejoin="round" />
                      <rect x={105} y={springBottomY - 6} width={62} height={6} rx={3} fill="#334155" />
                    </g>
                  )}

                  <line x1={136} y1={springBottomY} x2={256} y2={springBottomY} stroke="#e11d48" strokeWidth={2} />
                  <polygon points={`254,${springBottomY - 4} 254,${springBottomY + 4} 246,${springBottomY}`} fill="#e11d48" />
                  {springBottomY > restBottomY + 6 ? (
                    <g>
                      <line x1={236} y1={restBottomY} x2={236} y2={springBottomY} stroke="#e11d48" strokeWidth={2} />
                      <text x={230} y={(restBottomY + springBottomY) / 2 + 3.5} textAnchor="end" fontSize={10.5} fontWeight={700} fill="#be123c">
                        {hookeResult.isDeformed ? '超限!' : `Δx=${hookeResult.extensionCm?.toFixed(1)}`}
                      </text>
                    </g>
                  ) : null}

                  <path d={`M 136 ${springBottomY} L 136 ${springBottomY + 12} C 136 ${springBottomY + 20}, 144 ${springBottomY + 20}, 144 ${springBottomY + 14}`} fill="none" stroke="#334155" strokeWidth={2.5} strokeLinecap="round" />

                  {loadSource === 'unknown_object' ? (
                    <g transform={`translate(114, ${springBottomY + 20})`}>
                      <rect x={0} y={0} width={44} height={38} rx={8} fill="#f59e0b" stroke="#92400e" strokeWidth={2} />
                      <text x={22} y={24} textAnchor="middle" fontSize={16} fontWeight={800} fill="#ffffff">?</text>
                    </g>
                  ) : (
                    Array.from({ length: weightBlockCount }, (_, i) => {
                      const y = springBottomY + 20 + i * 11;
                      if (y > 400) return null;
                      return (
                        <rect key={i} x={118} y={y} width={36} height={9} rx={2} fill={i % 2 === 0 ? '#475569' : '#334155'} stroke="#0f172a" strokeWidth={0.8} />
                      );
                    })
                  )}

                  {weightMassGf === 0 && loadSource === 'weights' ? (
                    <text x={136} y={springBottomY + 34} textAnchor="middle" fontSize={10.5} fontWeight={600} fill="#64748b">
                      未掛砝碼 (0)
                    </text>
                  ) : null}
                </svg>
              </div>
            </div>

            {/* 右側：即時 F-Δx 圖表與斜率擬合 */}
            <div className="flex min-h-0 flex-col gap-1.5 lg:col-span-5">
              <div className="flex flex-1 min-h-0 flex-col">
                <LivePlotter
                  dataPoints={hookePlotPoints}
                  series={hookePlotSeries}
                  xLabel="外力 F"
                  xUnit={forceUnit === 'gf' ? 'gw' : 'N'}
                  xPrecision={forceUnit === 'gf' ? 1 : 2}
                  yLabel="伸長量 Δx"
                  defaultShowTrendline={true}
                  emptyTitle="尚未記錄虎克定律數據"
                  emptyHint="調整砝碼後點擊「記錄」，觀察 Δx 與 F 正比直線"
                />
              </div>
              <div className="shrink-0 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
                {fittedK ? (
                  <div data-testid="m10-hooke-fitted-k" className="font-mono text-xs font-bold text-teal-900">
                    擬合 k ≈ {forceUnit === 'gf' ? `${fittedK.springConstantGfPerCm.toFixed(2)} gw/cm` : `${convertForce(fittedK.springConstantGfPerCm, 'gf', 'N').toFixed(3)} N/cm`} (R²={fittedK.r2.toFixed(3)})
                  </div>
                ) : (
                  <span className="text-xs text-slate-600">記錄 2 筆以上自動擬合斜率 k</span>
                )}
                <button
                  type="button"
                  data-testid="m10-hooke-clear-btn"
                  onClick={() => setRecordedSamples([])}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>清除</span>
                </button>
              </div>
            </div>

            {/* 可收合彈簧規格抽屜 */}
            {showSpringConfig && (
              <div className="absolute right-3 top-2 z-20 w-[min(360px,calc(100%-24px))] space-y-2 rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur">
                <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                  <span>彈簧規格與常數 k</span>
                  <span className="font-mono text-slate-500">限度 {displayForce(hookeResult.effectiveElasticLimitGf ?? 200)}</span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {M10_SPRING_PRESETS.map((preset) => {
                    const selected = springPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`m10-spring-preset-${preset.id}`}
                        aria-pressed={selected}
                        onClick={() => handleSelectSpringPreset(preset.id)}
                        className={`min-h-[44px] min-w-[44px] rounded-lg border px-1.5 text-xs font-bold ${
                          selected
                            ? preset.isUnknown ? 'border-violet-700 bg-violet-700 text-white' : 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {preset.isUnknown ? formatUnitText(preset.label) : preset.label.split(' ')[0]}
                      </button>
                    );
                  })}
                </div>
                {!activeSpringPreset.isUnknown && (
                  <div className="space-y-1">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                      <span className="shrink-0">k₁ {k1CustomGfPerCm}</span>
                      <input type="range" data-testid="m10-hooke-k1-slider" min={10} max={50} step={5} value={k1CustomGfPerCm} onChange={(e) => setK1CustomGfPerCm(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-teal-700" />
                    </label>
                    {effectiveArrangement !== 'single' && (
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                        <span className="shrink-0">k₂ {k2CustomGfPerCm}</span>
                        <input type="range" data-testid="m10-hooke-k2-slider" min={10} max={50} step={5} value={k2CustomGfPerCm} onChange={(e) => setK2CustomGfPerCm(Number(e.target.value))} className="h-11 flex-1 cursor-pointer accent-sky-700" />
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 精簡底部控制列 */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'single', label: '單根' },
                  { id: 'series', label: '串聯' },
                  { id: 'parallel', label: '並聯' },
                ] as const
              ).map((item) => {
                const disabled = activeSpringPreset.isUnknown && item.id !== 'single';
                const active = effectiveArrangement === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={disabled}
                    data-testid={`m10-hooke-arr-${item.id}`}
                    aria-pressed={active}
                    onClick={() => setArrangement(item.id)}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                      disabled ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400' : active ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}

              <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden="true" />

              <button
                type="button"
                data-testid="m10-load-weights"
                aria-pressed={loadSource === 'weights'}
                onClick={() => setLoadSource('weights')}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                  loadSource === 'weights' ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                砝碼
              </button>
              <button
                type="button"
                data-testid="m10-load-unknown"
                aria-pressed={loadSource === 'unknown_object'}
                onClick={() => setLoadSource('unknown_object')}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                  loadSource === 'unknown_object' ? 'border-amber-600 bg-amber-50 text-amber-950' : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                未知物 (?)
              </button>
            </div>

            {loadSource === 'weights' ? (
              <div className="flex flex-1 min-w-[260px] items-center gap-1.5">
                <button
                  type="button"
                  data-testid="m10-hooke-weight-minus"
                  onClick={() => setWeightMassGf((w) => Math.max(0, w - 20))}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                  aria-label="減少 20 克重砝碼"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                  <span>20</span>
                </button>
                <input
                  type="range"
                  data-testid="m10-hooke-weight-slider"
                  min={0}
                  max={320}
                  step={10}
                  value={weightMassGf}
                  onChange={(e) => setWeightMassGf(Number(e.target.value))}
                  aria-label="調整懸掛砝碼重量"
                  className="h-11 flex-1 min-w-[100px] cursor-pointer accent-teal-700"
                />
                <button
                  type="button"
                  data-testid="m10-hooke-weight-plus"
                  onClick={() => setWeightMassGf((w) => Math.min(320, w + 20))}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                  aria-label="增加 20 克重砝碼"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>20</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                {M10_UNKNOWN_OBJECT_PRESETS.map((obj) => (
                  <button
                    key={obj.id}
                    type="button"
                    data-testid={`m10-unknown-obj-${obj.id}`}
                    aria-pressed={unknownObjectId === obj.id}
                    onClick={() => setUnknownObjectId(obj.id)}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                      unknownObjectId === obj.id ? 'border-amber-600 bg-amber-500 text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {obj.label}
                  </button>
                ))}
                {inferredUnknownWeightState && (
                  <span className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-950">
                    推估：{formatUnitText(formatPhysicalState(inferredUnknownWeightState).text)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ==================== 子視圖 B：鋼圈二力／三力平衡檯 ==================== */
        <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="relative flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-baseline gap-3">
                <span data-testid="m10-ring-net-readout" className="font-mono text-lg font-extrabold text-slate-900 tabular-nums">
                  |ΣF| = {formatUnitText(formatPhysicalState(ringResult.netForceState).text)}
                </span>
                <span className="font-mono text-base font-bold text-slate-700 tabular-nums">
                  方向 {formatPhysicalState(ringResult.netAngleState).text}
                </span>
                <span className="font-mono text-sm font-bold text-teal-800 tabular-nums">
                  平衡力：{ringResult.isBalanced || !ringResult.equilibrant
                    ? '已平衡'
                    : `${forceUnit === 'gf' ? `${ringResult.equilibrant.magnitude.toFixed(1)} gw` : `${ringResult.equilibrant.magnitude.toFixed(2)} N`} @ ${ringResult.equilibrant.angleDeg.toFixed(0)}°`}
                </span>
              </div>

              {ringResult.isBalanced ? (
                <span
                  data-testid="m10-ring-balanced-badge"
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>鋼圈靜止平衡</span>
                </span>
              ) : (
                <span
                  data-testid="m10-ring-unbalanced-badge"
                  className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900"
                >
                  <Crosshair className="h-4 w-4" aria-hidden="true" />
                  <span>未平衡・拖曳握把歸中</span>
                </span>
              )}
            </div>

            <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50/70 p-1">
              <svg
                ref={ringSvgRef}
                data-testid="m10-ring-svg"
                viewBox={`0 0 ${RING_SVG_W} ${RING_SVG_H}`}
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full select-none touch-none"
                role="img"
                aria-label="鋼圈二力或三力平衡實驗台"
              >
                <circle cx={RING_CX} cy={RING_CY} r={TABLE_RADIUS_PX + 18} fill="#f8fafc" stroke="#94a3b8" strokeWidth={2} />
                <circle cx={RING_CX} cy={RING_CY} r={TABLE_RADIUS_PX} fill="#ffffff" stroke="#cbd5e1" strokeWidth={1.5} />
                {[50, 100, 150].map((ringVal) => {
                  const r = 36 + (ringVal / 200) * (TABLE_RADIUS_PX - 36);
                  return (
                    <circle key={ringVal} cx={RING_CX} cy={RING_CY} r={r} fill="none" stroke="#e2e8f0" strokeWidth={1} strokeDasharray="4 3" />
                  );
                })}
                {[0, 90, 180, 270].map((deg) => {
                  const rad = (deg * Math.PI) / 180;
                  const x = RING_CX + (TABLE_RADIUS_PX + 8) * Math.cos(rad);
                  const y = RING_CY - (TABLE_RADIUS_PX + 8) * Math.sin(rad);
                  return (
                    <text key={deg} x={x} y={y + 3.5} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#64748b">
                      {deg}°
                    </text>
                  );
                })}
                <g>
                  <line x1={RING_CX - 14} y1={RING_CY} x2={RING_CX + 14} y2={RING_CY} stroke="#0f172a" strokeWidth={1.5} />
                  <line x1={RING_CX} y1={RING_CY - 14} x2={RING_CX} y2={RING_CY + 14} stroke="#0f172a" strokeWidth={1.5} />
                  <circle cx={RING_CX} cy={RING_CY} r={4} fill={ringResult.isBalanced ? '#10b981' : '#f59e0b'} />
                </g>

                {ringScales.slice(0, ringForceCount).map((s) => {
                  const rad = (s.angleDeg * Math.PI) / 180;
                  const ux = Math.cos(rad);
                  const uy = -Math.sin(rad);
                  const distPx = 36 + (s.magnitudeGf / 200) * (TABLE_RADIUS_PX - 36);
                  const handleX = RING_CX + distPx * ux;
                  const handleY = RING_CY + distPx * uy;
                  const ringEdgeX = ringPosX + 16 * ux;
                  const ringEdgeY = ringPosY + 16 * uy;
                  const arrowLen = 22 + (s.magnitudeGf / 200) * 68;
                  const arrowEndX = ringPosX + arrowLen * ux;
                  const arrowEndY = ringPosY + arrowLen * uy;

                  return (
                    <g key={s.id}>
                      <line x1={ringEdgeX} y1={ringEdgeY} x2={handleX} y2={handleY} stroke="#475569" strokeWidth={2} />
                      {showVectorArrows && s.magnitudeGf > 0 ? (
                        <g>
                          <line x1={ringPosX} y1={ringPosY} x2={arrowEndX} y2={arrowEndY} stroke={s.color} strokeWidth={3.2} strokeLinecap="round" />
                          <polygon
                            points={`${arrowEndX},${arrowEndY} ${arrowEndX - 9 * ux + 4.5 * uy},${arrowEndY - 9 * uy - 4.5 * ux} ${arrowEndX - 9 * ux - 4.5 * uy},${arrowEndY - 9 * uy + 4.5 * ux}`}
                            fill={s.color}
                          />
                        </g>
                      ) : null}
                      <g
                        data-testid={`m10-ring-handle-${s.id}`}
                        onPointerDown={(e) => handleScalePointerDown(e, s.id)}
                        onPointerMove={handleScalePointerMove}
                        onPointerUp={handleScalePointerUp}
                        onPointerCancel={handleScalePointerUp}
                        className="cursor-grab active:cursor-grabbing"
                        style={{ touchAction: 'none' }}
                      >
                        <circle cx={handleX} cy={handleY} r={24} fill="transparent" />
                        <circle cx={handleX} cy={handleY} r={14} fill="#ffffff" stroke={s.color} strokeWidth={3} />
                        <text x={handleX} y={handleY + 3.5} textAnchor="middle" fontSize={9.5} fontWeight={800} fill={s.color}>
                          {s.id.toUpperCase()}
                        </text>
                      </g>
                    </g>
                  );
                })}

                {showVectorArrows && !ringResult.isBalanced && ringNetMagnitudeGf !== null && ringNetMagnitudeGf > 0.5 ? (
                  (() => {
                    const fx = ringResult.netForce.x;
                    const fy = ringResult.netForce.y;
                    const mag = Math.hypot(fx, fy) || 1;
                    const ux = fx / mag;
                    const uy = -fy / mag;
                    const len = clamp(24 + ringNetMagnitudeGf * 0.45, 24, 95);
                    const ex = ringPosX + len * ux;
                    const ey = ringPosY + len * uy;
                    return (
                      <g data-testid="m10-ring-net-arrow">
                        <line x1={ringPosX} y1={ringPosY} x2={ex} y2={ey} stroke="#e11d48" strokeWidth={3.5} strokeDasharray="5 3" strokeLinecap="round" />
                        <polygon points={`${ex},${ey} ${ex - 10 * ux + 5 * uy},${ey - 10 * uy - 5 * ux} ${ex - 10 * ux - 5 * uy},${ey - 10 * uy + 5 * ux}`} fill="#e11d48" />
                      </g>
                    );
                  })()
                ) : null}

                <circle data-testid="m10-steel-ring" cx={ringPosX} cy={ringPosY} r={16} fill="rgba(255,255,255,0.75)" stroke={ringResult.isBalanced ? '#059669' : '#334155'} strokeWidth={4.5} />
                <circle cx={ringPosX} cy={ringPosY} r={3} fill={ringResult.isBalanced ? '#059669' : '#e11d48'} />
              </svg>
            </div>

            {/* 可收合數值微調抽屜 */}
            {showRingControls && (
              <div className="absolute right-3 top-14 z-20 w-[min(380px,calc(100%-24px))] space-y-2 rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur">
                {ringScales.slice(0, ringForceCount).map((s) => (
                  <div key={s.id} className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                    <div className="mb-1 flex items-center justify-between text-xs font-bold">
                      <span style={{ color: s.color }}>{s.label}</span>
                      <span className="font-mono text-slate-900">{displayForce(s.magnitudeGf)} · {s.angleDeg}°</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input type="range" data-testid={`m10-ring-mag-${s.id}`} min={0} max={200} step={5} value={s.magnitudeGf} onChange={(e) => updateScaleValue(s.id, { magnitudeGf: Number(e.target.value) })} className="h-11 w-full cursor-pointer accent-teal-700" aria-label={`${s.label}拉力`} />
                      <input type="range" data-testid={`m10-ring-ang-${s.id}`} min={0} max={355} step={5} value={s.angleDeg} onChange={(e) => updateScaleValue(s.id, { angleDeg: Number(e.target.value) })} className="h-11 w-full cursor-pointer accent-indigo-700" aria-label={`${s.label}角度`} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 精簡底部操作列 */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs font-bold text-slate-700">
              {ringScales.slice(0, ringForceCount).map((s) => (
                <span key={s.id} className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1" style={{ color: s.color }}>
                  {s.id.toUpperCase()} {displayForce(s.magnitudeGf)} @ {s.angleDeg}°
                </span>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="m10-ring-challenge-btn"
                onClick={handleRingChallengePreset}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border border-amber-400 bg-amber-50 px-3 text-xs font-bold text-amber-950 hover:bg-amber-100"
              >
                <Shuffle className="h-4 w-4" aria-hidden="true" />
                <span>失衡題目</span>
              </button>
              <button
                type="button"
                data-testid="m10-ring-autobalance-btn"
                onClick={handleAutoBalanceRing}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border border-teal-700 bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>對齊平衡參考</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
