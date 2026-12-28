import { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  PlusCircle,
  RotateCcw,
  Ruler as RulerIcon,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { Ruler } from '../../components/instruments';
import {
  formatRulerReading,
  type RulerMinScaleCm,
} from '../../engines/instrumentMath';
import { formatPhysicalState, physicalValue, type DataPoint } from '../../types/simulation';
import {
  computeCylinderParallaxState,
  computeRepeatedMeasurementStats,
  evaluateCylinderInput,
  evaluateRulerInput,
  type CylinderMinScaleMl,
  type ViewingAngleMode,
} from './m01Engine';
import {
  RulerObjectIcon,
  RulerObjectSvg,
  type RulerObjectKind,
} from './M01Visuals';

export interface SubExpScaleReadingProps {
  onRecordDataPoint?: (point: DataPoint) => void;
  onPracticeVerified?: (kind: 'ruler' | 'cylinder') => void;
}

interface RulerPresetItem {
  id: 'pencil' | 'eraser' | 'bar';
  kind: RulerObjectKind;
  label: string;
  lengthCm: number;
}

const RULER_PRESETS: readonly RulerPresetItem[] = [
  { id: 'pencil', kind: 'pencil', label: '鉛筆', lengthCm: 6.45 },
  { id: 'eraser', kind: 'eraser', label: '橡皮擦', lengthCm: 4.28 },
  { id: 'bar', kind: 'bar', label: '鋁棒', lengthCm: 9.72 },
] as const;

const RANDOM_OBJECT_POOL: readonly { kind: RulerObjectKind; label: string; min: number; max: number }[] = [
  { kind: 'chalk', label: '粉筆', min: 5.1, max: 8.8 },
  { kind: 'crayon', label: '蠟筆', min: 6.2, max: 9.6 },
  { kind: 'nail', label: '鐵釘', min: 3.4, max: 7.9 },
  { kind: 'pencil', label: '鉛筆', min: 5.5, max: 11.4 },
  { kind: 'bar', label: '金屬棒', min: 4.5, max: 11.8 },
] as const;

const CYLINDER_PRESETS_ML = [24.5, 46.5, 63.5] as const;

/**
 * 產生具真實「估計值微差」的多次測量讀數：
 * 準確值保持一致，僅最後一位估計值在 ±1～±2 個最小估計單位內自然波動，呈現真實實驗隨機誤差。
 */
function sampleWithEstimatedVariance(
  baseValue: number,
  decimalPlaces: number,
  prevSamples: readonly number[],
  minVal: number,
  maxVal: number,
): number {
  const estStep = Math.pow(10, -decimalPlaces);
  // 循環混合偏移，確保連續點擊「記錄」時立即看到估計值自然差異（如 6.45, 6.44, 6.46, 6.43, 6.47）
  const pattern = [0, -1, 1, -2, 2, 1, -1];
  const lastVal = prevSamples.length > 0 ? prevSamples[prevSamples.length - 1] : null;
  let offsetUnits = pattern[prevSamples.length % pattern.length];
  let candidate = Number(
    Math.min(maxVal, Math.max(minVal, baseValue + offsetUnits * estStep)).toFixed(decimalPlaces),
  );
  if (lastVal !== null && Math.abs(candidate - lastVal) < estStep * 0.25) {
    offsetUnits = offsetUnits >= 0 ? -1 : 1;
    candidate = Number(
      Math.min(maxVal, Math.max(minVal, baseValue + offsetUnits * estStep)).toFixed(decimalPlaces),
    );
  }
  return candidate;
}

function splitAccurateAndEstimated(
  value: number,
  decimalPlaces: number,
): { accurate: string; estimated: string } {
  const fixed = value.toFixed(decimalPlaces);
  if (fixed.length <= 1) {
    return { accurate: '', estimated: fixed };
  }
  return {
    accurate: fixed.slice(0, -1),
    estimated: fixed.slice(-1),
  };
}

export function SubExpScaleReading({
  onRecordDataPoint,
  onPracticeVerified,
}: SubExpScaleReadingProps) {
  const [activeStation, setActiveStation] = useState<'ruler' | 'cylinder'>('ruler');
  const [showRecordsPanel, setShowRecordsPanel] = useState<boolean>(false);

  // --- 1A. 直尺狀態 ---
  const [rulerScaleCm, setRulerScaleCm] = useState<RulerMinScaleCm>(0.1);
  const [objectKind, setObjectKind] = useState<RulerObjectKind>('pencil');
  const [objectLabel, setObjectLabel] = useState<string>('鉛筆');
  const [objectLengthCm, setObjectLengthCm] = useState<number>(6.45);
  const [alignedStartCm, setAlignedStartCm] = useState<number>(0);
  const [rulerInputText, setRulerInputText] = useState<string>('');
  const [rulerFeedback, setRulerFeedback] = useState<ReturnType<typeof evaluateRulerInput> | null>(
    null,
  );
  const [showRulerReveal, setShowRulerReveal] = useState<boolean>(false);
  const [rulerSamples, setRulerSamples] = useState<number[]>([]);
  const [rulerLastRecordedInput, setRulerLastRecordedInput] = useState<string | null>(null);
  const [rulerVerified, setRulerVerified] = useState<boolean>(false);

  // --- 1B. 量筒凹液面狀態 ---
  const [cylinderScaleMl, setCylinderScaleMl] = useState<CylinderMinScaleMl>(1);
  const [trueVolumeMl, setTrueVolumeMl] = useState<number>(46.5);
  const [viewMode, setViewMode] = useState<ViewingAngleMode>('look_down');
  const [eyeAngleMagDeg, setEyeAngleMagDeg] = useState<number>(20);
  const [showParallaxReadout, setShowParallaxReadout] = useState<boolean>(false);
  const [cylinderInputText, setCylinderInputText] = useState<string>('');
  const [cylinderFeedback, setCylinderFeedback] =
    useState<ReturnType<typeof evaluateCylinderInput> | null>(null);
  const [cylinderSamples, setCylinderSamples] = useState<number[]>([]);
  const [cylinderLastRecordedInput, setCylinderLastRecordedInput] = useState<string | null>(null);
  const [cylinderVerified, setCylinderVerified] = useState<boolean>(false);

  // 量筒直接上下拖曳眼睛
  const cylSvgRef = useRef<SVGSVGElement | null>(null);
  const draggingEyeRef = useRef<boolean>(false);

  const rulerExpected = useMemo(
    () => formatRulerReading(objectLengthCm, rulerScaleCm),
    [objectLengthCm, rulerScaleCm],
  );

  const parallaxResult = useMemo(
    () =>
      computeCylinderParallaxState({
        trueVolumeMl,
        minScaleMl: cylinderScaleMl,
        maxCapacityMl: 100,
        viewMode,
        eyeAngleDeg: viewMode === 'eye_level' ? 0 : eyeAngleMagDeg,
      }),
    [trueVolumeMl, cylinderScaleMl, viewMode, eyeAngleMagDeg],
  );

  const rulerStats = useMemo(
    () =>
      computeRepeatedMeasurementStats(rulerSamples, {
        precision: rulerScaleCm === 1 ? 1 : 2,
        unit: 'cm',
      }),
    [rulerSamples, rulerScaleCm],
  );

  const cylinderStats = useMemo(
    () =>
      computeRepeatedMeasurementStats(cylinderSamples, {
        precision: cylinderScaleMl === 1 ? 1 : 0,
        unit: 'mL',
      }),
    [cylinderSamples, cylinderScaleMl],
  );

  const handleSelectRulerPreset = useCallback((preset: RulerPresetItem) => {
    setObjectKind(preset.kind);
    setObjectLabel(preset.label);
    setObjectLengthCm(preset.lengthCm);
    setAlignedStartCm(0);
    setRulerFeedback(null);
  }, []);

  const handleRandomRulerObject = useCallback(() => {
    const pick = RANDOM_OBJECT_POOL[Math.floor(Math.random() * RANDOM_OBJECT_POOL.length)];
    const len = Number((pick.min + Math.random() * (pick.max - pick.min)).toFixed(2));
    setObjectKind(pick.kind);
    setObjectLabel(pick.label);
    setObjectLengthCm(len);
    setAlignedStartCm(0);
    setRulerFeedback(null);
  }, []);

  const handleVerifyRuler = useCallback(() => {
    const evalResult = evaluateRulerInput(rulerInputText, objectLengthCm, rulerScaleCm);
    setRulerFeedback(evalResult);
    if (evalResult.isCorrect) {
      setRulerVerified(true);
      onPracticeVerified?.('ruler');
    }
  }, [rulerInputText, objectLengthCm, rulerScaleCm, onPracticeVerified]);

  const handleAddRulerSample = useCallback(
    (forceSimulatedVariance = false) => {
      const decimals = rulerScaleCm === 1 ? 1 : 2;
      const trimmed = rulerInputText.trim();
      const parsed = Number(trimmed);
      const hasFreshManualInput =
        !forceSimulatedVariance &&
        trimmed.length > 0 &&
        Number.isFinite(parsed) &&
        parsed > 0 &&
        trimmed !== rulerLastRecordedInput;

      const valToAdd = hasFreshManualInput
        ? Number(parsed.toFixed(decimals))
        : sampleWithEstimatedVariance(
            rulerExpected.valueCm,
            decimals,
            rulerSamples,
            0.1,
            15,
          );

      if (hasFreshManualInput) {
        setRulerLastRecordedInput(trimmed);
      }
      setRulerSamples((prev) => [...prev, valToAdd]);
      onRecordDataPoint?.({
        id: `m01-ruler-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        t: rulerSamples.length + 1,
        series: {
          lengthCm: physicalValue(valToAdd, {
            unit: 'cm',
            precision: decimals,
          }),
        },
        note: `${objectLabel} (${rulerScaleCm} cm)`,
      });
    },
    [
      rulerInputText,
      rulerLastRecordedInput,
      rulerExpected.valueCm,
      rulerSamples,
      rulerScaleCm,
      objectLabel,
      onRecordDataPoint,
    ],
  );

  const handleVerifyCylinder = useCallback(() => {
    const evalResult = evaluateCylinderInput(cylinderInputText, parallaxResult);
    setCylinderFeedback(evalResult);
    if (evalResult.isCorrect) {
      setCylinderVerified(true);
      onPracticeVerified?.('cylinder');
    }
  }, [cylinderInputText, parallaxResult, onPracticeVerified]);

  const handleAddCylinderSample = useCallback(
    (forceSimulatedVariance = false) => {
      const decimals = cylinderScaleMl === 1 ? 1 : 0;
      const trimmed = cylinderInputText.trim();
      const parsed = Number(trimmed);
      const hasFreshManualInput =
        !forceSimulatedVariance &&
        trimmed.length > 0 &&
        Number.isFinite(parsed) &&
        parsed > 0 &&
        trimmed !== cylinderLastRecordedInput;

      const valToAdd = hasFreshManualInput
        ? Number(parsed.toFixed(decimals))
        : sampleWithEstimatedVariance(
            parallaxResult.formattedApparent.valueMl,
            decimals,
            cylinderSamples,
            1,
            100,
          );

      if (hasFreshManualInput) {
        setCylinderLastRecordedInput(trimmed);
      }
      setCylinderSamples((prev) => [...prev, valToAdd]);
      onRecordDataPoint?.({
        id: `m01-cyl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        t: cylinderSamples.length + 1,
        series: {
          volumeMl: physicalValue(valToAdd, {
            unit: 'mL',
            precision: decimals,
          }),
        },
        note: `量筒 (${viewMode === 'eye_level' ? '平視' : viewMode === 'look_down' ? '俯視' : '仰視'})`,
      });
    },
    [
      cylinderInputText,
      cylinderLastRecordedInput,
      parallaxResult.formattedApparent.valueMl,
      cylinderSamples,
      cylinderScaleMl,
      viewMode,
      onRecordDataPoint,
    ],
  );

  const handleSignedAngleChange = useCallback((signedDeg: number) => {
    const clamped = Math.max(-35, Math.min(35, signedDeg));
    if (Math.abs(clamped) <= 2.5) {
      setViewMode('eye_level');
      setEyeAngleMagDeg(0);
    } else if (clamped > 0) {
      setViewMode('look_down');
      setEyeAngleMagDeg(Math.round(clamped));
    } else {
      setViewMode('look_up');
      setEyeAngleMagDeg(Math.round(Math.abs(clamped)));
    }
    setCylinderFeedback(null);
  }, []);

  // ==================== 1A 直尺端點放大鏡幾何 ====================
  const alignedEndCm = alignedStartCm + objectLengthCm;
  const zoomSpanCm = 2.4;
  const zoomMinCm = Math.max(0, Math.min(15 - zoomSpanCm, alignedEndCm - 1.2));
  const zoomMaxCm = Math.min(15, zoomMinCm + zoomSpanCm);
  const zoomWidth = 640;
  const zoomPad = 36;
  const actualZoomSpan = zoomMaxCm - zoomMinCm || zoomSpanCm;
  const cmToZoomX = (cm: number) =>
    zoomPad + ((cm - zoomMinCm) / actualZoomSpan) * (zoomWidth - zoomPad * 2);

  // ==================== 1B 量筒巨幅視窗幾何 ====================
  const cylSvgW = 580;
  const cylSvgH = 330;
  const cylWindowMin = Math.max(0, Math.floor((trueVolumeMl - 9) / 2) * 2);
  const cylWindowMax = Math.min(100, cylWindowMin + 18);
  const cylWindowSpan = cylWindowMax - cylWindowMin || 18;
  const cylTopY = 30;
  const cylBottomY = 298;
  const mlToCylY = (ml: number) =>
    cylBottomY - ((ml - cylWindowMin) / cylWindowSpan) * (cylBottomY - cylTopY);

  const trueMeniscusY = mlToCylY(trueVolumeMl);
  const apparentScaleY = mlToCylY(parallaxResult.apparentVolumeMl);
  const cylLeftX = 112;
  const frontWallX = 256;
  const centerMeniscusX = (cylLeftX + frontWallX) / 2; // 184
  const eyeX = 468;
  const eyeMinY = 44;
  const eyeMaxY = 286;
  // 視角 > 0 (俯視) 眼睛在上方 (Y 較小)；視角 < 0 (仰視) 眼睛在下方 (Y 較大)
  const eyeY = Math.max(eyeMinY, Math.min(eyeMaxY, trueMeniscusY - parallaxResult.eyeAngleDeg * 3.4));
  const eyePupilX = eyeX - 18;

  const updateEyeFromPointer = useCallback(
    (clientY: number) => {
      const svg = cylSvgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.height <= 0) return;
      const svgY = ((clientY - rect.top) / rect.height) * cylSvgH;
      const signedDeg = (trueMeniscusY - svgY) / 3.4;
      handleSignedAngleChange(signedDeg);
    },
    [trueMeniscusY, handleSignedAngleChange],
  );

  const handleEyePointerDown = (e: React.PointerEvent<SVGGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingEyeRef.current = true;
    updateEyeFromPointer(e.clientY);
  };

  const handleEyePointerMove = (e: React.PointerEvent<SVGGElement>) => {
    if (!draggingEyeRef.current) return;
    updateEyeFromPointer(e.clientY);
  };

  const handleEyePointerUp = () => {
    draggingEyeRef.current = false;
  };

  const sightColor = parallaxResult.biasDirection === 'zero' ? '#0f766e' : '#e11d48';
  const activeSamplesCount = activeStation === 'ruler' ? rulerSamples.length : cylinderSamples.length;

  return (
    <div
      data-testid="m01-subexp-scale-reading"
      className="relative flex flex-1 min-h-0 flex-col gap-1.5"
    >
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-300 bg-white px-2 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 1A / 1B 切換膠囊 */}
          <div
            role="tablist"
            aria-label="刻度測量工具切換"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
          >
            <button
              type="button"
              role="tab"
              data-testid="m01-tab-ruler"
              aria-selected={activeStation === 'ruler'}
              onClick={() => setActiveStation('ruler')}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-bold whitespace-nowrap transition-colors ${
                activeStation === 'ruler'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <RulerIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>直尺</span>
              {rulerVerified ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" aria-label="已完成" />
              ) : null}
            </button>

            <button
              type="button"
              role="tab"
              data-testid="m01-tab-cylinder"
              aria-selected={activeStation === 'cylinder'}
              onClick={() => setActiveStation('cylinder')}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-bold whitespace-nowrap transition-colors ${
                activeStation === 'cylinder'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>量筒</span>
              {cylinderVerified ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" aria-label="已完成" />
              ) : null}
            </button>
          </div>

          {activeStation === 'ruler' ? (
            <>
              {/* 實物選取按鈕（附迷你實物圖示） */}
              <div className="flex flex-wrap items-center gap-1">
                {RULER_PRESETS.map((preset) => {
                  const isSelected =
                    objectKind === preset.kind && Math.abs(objectLengthCm - preset.lengthCm) < 0.01;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`m01-ruler-preset-${preset.id}`}
                      aria-pressed={isSelected}
                      onClick={() => handleSelectRulerPreset(preset)}
                      className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                        isSelected
                          ? 'border-sky-700 bg-sky-50 text-sky-950'
                          : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <RulerObjectIcon kind={preset.kind} className="h-4 w-8 shrink-0" />
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  data-testid="m01-ruler-random"
                  onClick={handleRandomRulerObject}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                >
                  <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>隨機實物</span>
                </button>
              </div>

              {/* 最小刻度切換 */}
              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  data-testid="ruler-scale-1cm"
                  aria-pressed={rulerScaleCm === 1}
                  onClick={() => {
                    setRulerScaleCm(1);
                    setRulerFeedback(null);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold ${
                    rulerScaleCm === 1 ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  1 cm
                </button>
                <button
                  type="button"
                  data-testid="ruler-scale-01cm"
                  aria-pressed={rulerScaleCm === 0.1}
                  onClick={() => {
                    setRulerScaleCm(0.1);
                    setRulerFeedback(null);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold ${
                    rulerScaleCm === 0.1 ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  0.1 cm
                </button>
              </div>

              {alignedStartCm > 0.01 ? (
                <button
                  type="button"
                  data-testid="m01-ruler-align-zero"
                  onClick={() => setAlignedStartCm(0)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-2.5 text-xs font-bold text-sky-900 hover:bg-sky-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>對齊 0 cm</span>
                </button>
              ) : null}
            </>
          ) : (
            <>
              {/* 量筒最小刻度 */}
              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  data-testid="m01-cyl-scale-1ml"
                  aria-pressed={cylinderScaleMl === 1}
                  onClick={() => {
                    setCylinderScaleMl(1);
                    setCylinderFeedback(null);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold ${
                    cylinderScaleMl === 1 ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  1 mL
                </button>
                <button
                  type="button"
                  data-testid="m01-cyl-scale-2ml"
                  aria-pressed={cylinderScaleMl === 2}
                  onClick={() => {
                    setCylinderScaleMl(2);
                    setCylinderFeedback(null);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold ${
                    cylinderScaleMl === 2 ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  2 mL
                </button>
              </div>

              {/* 視角快速切換 */}
              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  data-testid="m01-view-look-down"
                  aria-pressed={viewMode === 'look_down'}
                  onClick={() => {
                    setViewMode('look_down');
                    setEyeAngleMagDeg(20);
                    setCylinderFeedback(null);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold ${
                    viewMode === 'look_down'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  俯視
                </button>
                <button
                  type="button"
                  data-testid="m01-view-eye-level"
                  aria-pressed={viewMode === 'eye_level'}
                  onClick={() => {
                    setViewMode('eye_level');
                    setEyeAngleMagDeg(0);
                    setCylinderFeedback(null);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold ${
                    viewMode === 'eye_level'
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  平視
                </button>
                <button
                  type="button"
                  data-testid="m01-view-look-up"
                  aria-pressed={viewMode === 'look_up'}
                  onClick={() => {
                    setViewMode('look_up');
                    setEyeAngleMagDeg(20);
                    setCylinderFeedback(null);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold ${
                    viewMode === 'look_up'
                      ? 'bg-indigo-700 text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  仰視
                </button>
              </div>

              {/* 液面快捷預設 */}
              <div className="hidden items-center gap-1 xl:flex">
                {CYLINDER_PRESETS_ML.map((vol) => (
                  <button
                    key={vol}
                    type="button"
                    onClick={() => {
                      setTrueVolumeMl(vol);
                      setCylinderFeedback(null);
                    }}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 font-mono text-xs font-bold ${
                      Math.abs(trueVolumeMl - vol) < 0.05
                        ? 'border-sky-700 bg-sky-50 text-sky-950'
                        : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {vol}mL
                  </button>
                ))}
              </div>

              <button
                type="button"
                data-testid="m01-cyl-toggle-readout"
                aria-pressed={showParallaxReadout}
                onClick={() => setShowParallaxReadout((prev) => !prev)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                  showParallaxReadout
                    ? 'border-teal-700 bg-teal-50 text-teal-950'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {showParallaxReadout ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{showParallaxReadout ? '隱藏視差讀數' : '顯示視差讀數'}</span>
              </button>
            </>
          )}
        </div>

        {/* 右端：可收合多次測量表按鈕 */}
        <button
          type="button"
          data-testid="m01-toggle-repeated-panel"
          aria-pressed={showRecordsPanel}
          onClick={() => setShowRecordsPanel((prev) => !prev)}
          className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap ${
            showRecordsPanel
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
          }`}
        >
          <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
          <span>多次紀錄</span>
          {activeSamplesCount > 0 ? (
            <span className="rounded-full bg-teal-600 px-1.5 py-0.5 font-mono text-[11px] leading-none text-white">
              {activeSamplesCount}
            </span>
          ) : null}
        </button>
      </div>

      {/* ==================== 巨幅主舞台區（佔滿畫面主視覺） ==================== */}
      {activeStation === 'ruler' ? (
        <div className="flex flex-1 min-h-0 flex-col justify-between gap-2 rounded-2xl border border-slate-300 bg-white p-2.5 shadow-sm">
          {/* 上半：超大實物＋可拖曳直尺 */}
          <div className="relative flex flex-1 min-h-[175px] flex-col justify-center rounded-xl border border-slate-200 bg-slate-50/75 px-2 py-2">
            <div className="pointer-events-none absolute left-3 top-2 flex items-center gap-2 text-[11px] font-bold text-slate-500">
              <span>{objectLabel}</span>
              <span className="text-slate-300">·</span>
              <span>
                {alignedStartCm > 0.01
                  ? `起點對齊 ${alignedStartCm.toFixed(1)} cm（左右拖曳可調整）`
                  : '左右拖曳直尺可對齊任意刻度'}
              </span>
            </div>

            <Ruler
              frameless
              hideLengthSlider
              hideReadout={!showRulerReveal && !rulerVerified}
              lengthCm={15}
              minScaleCm={rulerScaleCm}
              markStartCm={0}
              markEndCm={objectLengthCm}
              alignedStartCm={alignedStartCm}
              onAlignedStartCmChange={setAlignedStartCm}
              svgClassName="h-36 sm:h-44 w-full"
              objectRenderer={({ startX, endX, baselineY }) => (
                <RulerObjectSvg
                  kind={objectKind}
                  startX={startX}
                  endX={endX}
                  baselineY={baselineY}
                  height={28}
                  idPrefix="main-ruler"
                />
              )}
            />
          </div>

          {/* 下半：超大右端點同步放大鏡 */}
          <div className="relative flex flex-col rounded-xl border border-slate-200 bg-slate-50/75 px-2.5 py-1.5">
            <div className="pointer-events-none absolute left-3 top-2 z-10 inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/90 px-2 py-0.5 text-[11px] font-bold text-slate-700">
              <Search className="h-3 w-3 text-teal-700" aria-hidden="true" />
              <span>右端點放大（最小刻度 {rulerScaleCm} cm）</span>
            </div>

            <svg
              viewBox={`0 0 ${zoomWidth} 126`}
              className="h-28 sm:h-32 w-full"
              role="img"
              aria-label="直尺右端點局部放大刻度"
            >
              <defs>
                <clipPath id="ruler-zoom-clip">
                  <rect x={8} y={4} width={zoomWidth - 16} height={118} rx={6} />
                </clipPath>
              </defs>

              <g clipPath="url(#ruler-zoom-clip)">
                {/* 同步顯示真實待測物體右端 */}
                <RulerObjectSvg
                  kind={objectKind}
                  startX={cmToZoomX(alignedStartCm)}
                  endX={cmToZoomX(alignedEndCm)}
                  baselineY={54}
                  height={34}
                  idPrefix="zoom-ruler"
                />

                {/* 放大直尺本體 */}
                <rect
                  x={8}
                  y={58}
                  width={zoomWidth - 16}
                  height={62}
                  rx={6}
                  fill="#fef3c7"
                  stroke="#b45309"
                  strokeWidth={1.6}
                />
                {(() => {
                  const step = rulerScaleCm === 1 ? 1 : 0.1;
                  const startIdx = Math.ceil(zoomMinCm / step);
                  const endIdx = Math.floor(zoomMaxCm / step);
                  const nodes: JSX.Element[] = [];
                  for (let i = startIdx; i <= endIdx; i += 1) {
                    const cm = Number((i * step).toFixed(2));
                    const x = cmToZoomX(cm);
                    const isMajor = Math.abs(cm - Math.round(cm)) < 1e-6;
                    const isHalf = !isMajor && Math.abs((cm * 10) % 5) < 1e-6;
                    const h = isMajor ? 28 : isHalf ? 20 : 13;
                    nodes.push(
                      <g key={i}>
                        <line
                          x1={x}
                          y1={58}
                          x2={x}
                          y2={58 + h}
                          stroke="#78350f"
                          strokeWidth={isMajor ? 2.2 : isHalf ? 1.5 : 1.1}
                        />
                        {isMajor ? (
                          <text
                            x={x}
                            y={110}
                            textAnchor="middle"
                            fill="#78350f"
                            fontSize={21}
                            fontWeight={900}
                            fontFamily="ui-monospace, monospace"
                          >
                            {cm.toFixed(0)}
                          </text>
                        ) : null}
                      </g>,
                    );
                  }
                  return nodes;
                })()}

                {/* 清晰紅色端點對齊虛線（位於最上層） */}
                <line
                  x1={cmToZoomX(alignedEndCm)}
                  y1={12}
                  x2={cmToZoomX(alignedEndCm)}
                  y2={116}
                  stroke="#dc2626"
                  strokeWidth={2.2}
                  strokeDasharray="5 4"
                />
              </g>
            </svg>
          </div>
        </div>
      ) : (
        /* ==================== 1B 量筒凹液面巨幅舞台 ==================== */
        <div className="relative flex flex-1 min-h-[300px] flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
          {/* 左上角精簡視角狀態膠囊（絕不壓線） */}
          <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5">
            <span
              data-testid="m01-cyl-bias-badge"
              className={`rounded-full border px-3 py-1 text-sm font-extrabold shadow-sm sm:text-base ${
                parallaxResult.biasDirection === 'zero'
                  ? 'border-emerald-300 bg-emerald-50/95 text-emerald-900'
                  : parallaxResult.biasDirection === 'overestimate'
                    ? 'border-amber-300 bg-amber-50/95 text-amber-950'
                    : 'border-indigo-300 bg-indigo-50/95 text-indigo-950'
              }`}
            >
              {parallaxResult.biasDirection === 'zero'
                ? '平視（零誤差）'
                : parallaxResult.biasDirection === 'overestimate'
                  ? `俯視 +${parallaxResult.eyeAngleDeg}°（讀數偏大）`
                  : `仰視 ${parallaxResult.eyeAngleDeg}°（讀數偏小）`}
            </span>
          </div>

          {/* 右上角表觀讀數（預設隱藏以防練習破梗；顯示時置於右上角絕不覆蓋視線虛線） */}
          {showParallaxReadout ? (
            <div
              data-testid="m01-cyl-apparent-badge"
              className={`pointer-events-none absolute right-3 top-3 z-10 rounded-xl border-2 px-4 py-1.5 font-mono text-lg font-extrabold shadow-sm sm:text-xl ${
                parallaxResult.biasDirection === 'zero'
                  ? 'border-emerald-400 bg-emerald-50/95 text-emerald-950'
                  : 'border-rose-400 bg-rose-50/95 text-rose-950'
              }`}
            >
              視角讀數 {parallaxResult.formattedApparent.fullText}
              {parallaxResult.biasDirection !== 'zero' ? (
                <span className="ml-1.5 text-base font-bold">
                  ({parallaxResult.parallaxErrorMl > 0 ? '+' : ''}
                  {parallaxResult.parallaxErrorMl.toFixed(1)} mL)
                </span>
              ) : null}
            </div>
          ) : null}

          <svg
            ref={cylSvgRef}
            viewBox={`0 0 ${cylSvgW} ${cylSvgH}`}
            className="h-full min-h-[290px] w-full flex-1 select-none rounded-xl border border-slate-200 bg-slate-50/75"
            role="img"
            aria-label={`量筒凹液面視角圖，真實體積 ${parallaxResult.formattedTrue.fullText}，目前視角讀數 ${parallaxResult.formattedApparent.fullText}`}
          >
            {/* 單位標示 */}
            <text x={76} y={38} fill="#334155" fontSize={16} fontWeight={800}>
              mL
            </text>

            {/* 量筒玻璃外框 */}
            <rect
              x={cylLeftX}
              y={18}
              width={frontWallX - cylLeftX}
              height={294}
              rx={8}
              fill="#ffffff"
              stroke="#475569"
              strokeWidth={2.2}
            />

            {/* 液體與凹液面 (Meniscus) */}
            {(() => {
              const meniscusEdgeY = trueMeniscusY - 11;
              const fillPath = [
                `M ${cylLeftX + 2} ${meniscusEdgeY}`,
                `Q ${centerMeniscusX} ${trueMeniscusY + 11} ${frontWallX - 2} ${meniscusEdgeY}`,
                `L ${frontWallX - 2} 310`,
                `L ${cylLeftX + 2} 310 Z`,
              ].join(' ');
              const surfacePath = `M ${cylLeftX + 2} ${meniscusEdgeY} Q ${centerMeniscusX} ${trueMeniscusY + 11} ${frontWallX - 2} ${meniscusEdgeY}`;
              return (
                <g>
                  <path d={fillPath} fill="#bae6fd" opacity={0.82} />
                  <path d={surfacePath} fill="none" stroke="#0284c7" strokeWidth={2.8} />
                </g>
              );
            })()}

            {/* 量筒刻度線 */}
            {(() => {
              const step = cylinderScaleMl;
              const nodes: JSX.Element[] = [];
              const start = Math.ceil(cylWindowMin / step) * step;
              for (let v = start; v <= cylWindowMax; v += step) {
                const y = mlToCylY(v);
                const isTen = v % 10 === 0;
                const isFive = !isTen && v % 5 === 0;
                const tickLen = isTen ? 34 : isFive ? 24 : 14;
                nodes.push(
                  <g key={v}>
                    <line
                      x1={frontWallX - tickLen}
                      y1={y}
                      x2={frontWallX}
                      y2={y}
                      stroke="#334155"
                      strokeWidth={isTen ? 1.8 : 1.1}
                    />
                    {v % (cylinderScaleMl === 1 ? 5 : 4) === 0 ? (
                      <text
                        x={frontWallX - tickLen - 6}
                        y={y + 6}
                        textAnchor="end"
                        fill="#0f172a"
                        fontSize={17}
                        fontWeight={800}
                        fontFamily="ui-monospace, monospace"
                      >
                        {v}
                      </text>
                    ) : null}
                  </g>,
                );
              }
              return nodes;
            })()}

            {/* 凹液面最低點水平輔助細線（筒內） */}
            <line
              x1={cylLeftX + 2}
              y1={trueMeniscusY}
              x2={frontWallX - 2}
              y2={trueMeniscusY}
              stroke="#0f766e"
              strokeWidth={1.3}
              strokeDasharray="4 4"
              opacity={0.7}
            />

            {/* 右側眼睛上下拖曳軌道指示 */}
            <line
              x1={eyeX}
              y1={eyeMinY}
              x2={eyeX}
              y2={eyeMaxY}
              stroke="#cbd5e1"
              strokeWidth={2}
              strokeDasharray="4 4"
            />
            <text x={eyeX + 28} y={eyeMinY + 5} fill="#b45309" fontSize={14} fontWeight={800}>
              俯視 ↑
            </text>
            <text x={eyeX + 28} y={trueMeniscusY + 5} fill="#0f766e" fontSize={14} fontWeight={800}>
              平視
            </text>
            <text x={eyeX + 28} y={eyeMaxY + 5} fill="#4338ca" fontSize={14} fontWeight={800}>
              仰視 ↓
            </text>

            {/* 完整貫穿且絕不被遮擋的視線虛線：眼睛瞳孔 ↔ 刻度壁交點 ↔ 凹液面最低處 */}
            <line
              data-testid="m01-cyl-sightline"
              x1={eyePupilX}
              y1={eyeY}
              x2={frontWallX}
              y2={apparentScaleY}
              stroke={sightColor}
              strokeWidth={2.6}
              strokeDasharray="8 5"
              strokeLinecap="round"
            />
            <line
              x1={frontWallX}
              y1={apparentScaleY}
              x2={centerMeniscusX}
              y2={trueMeniscusY}
              stroke={sightColor}
              strokeWidth={2.2}
              strokeDasharray="6 4"
              strokeLinecap="round"
            />

            {/* 凹液面最低處圓點 & 前壁表觀刻度交點 */}
            <circle cx={centerMeniscusX} cy={trueMeniscusY} r={4.5} fill="#0f766e" />
            <circle
              cx={frontWallX}
              cy={apparentScaleY}
              r={5.5}
              fill={sightColor}
              stroke="#ffffff"
              strokeWidth={1.5}
            />

            {/* 可直接上下拖曳的觀察者眼睛（含 >= 56px 觸控命中區） */}
            <g
              data-testid="m01-cyl-eye-handle"
              transform={`translate(${eyeX}, ${eyeY})`}
              onPointerDown={handleEyePointerDown}
              onPointerMove={handleEyePointerMove}
              onPointerUp={handleEyePointerUp}
              onPointerCancel={handleEyePointerUp}
              style={{ touchAction: 'none' }}
              className="cursor-ns-resize"
            >
              {/* 寬大透明觸控命中區 */}
              <circle cx={0} cy={0} r={32} fill="transparent" />
              <ellipse
                cx={0}
                cy={0}
                rx={22}
                ry={13}
                fill="#ffffff"
                stroke={sightColor}
                strokeWidth={2.4}
              />
              <circle cx={-5} cy={0} r={5.5} fill={sightColor} />
              <circle cx={-7} cy={-2} r={1.8} fill="#ffffff" />
              <text
                x={0}
                y={27}
                textAnchor="middle"
                fill="#475569"
                fontSize={10.5}
                fontWeight={700}
              >
                上下拖曳
              </text>
            </g>
          </svg>
        </div>
      )}

      {/* ==================== 底部單行精簡作答與量測列 ==================== */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
        {activeStation === 'ruler' ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  data-testid="m01-ruler-input"
                  value={rulerInputText}
                  onChange={(e) => {
                    setRulerInputText(e.target.value);
                    setRulerFeedback(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleVerifyRuler();
                  }}
                  placeholder={rulerScaleCm === 1 ? '如 6.5' : '如 6.45'}
                  className="min-h-[44px] w-44 rounded-xl border-2 border-slate-300 bg-slate-50 px-3 font-mono text-lg font-extrabold text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 sm:text-xl"
                  aria-label="輸入直尺讀數（公分）"
                />
                <span className="font-mono text-lg font-extrabold text-slate-800">cm</span>
              </div>

              <button
                type="button"
                data-testid="m01-ruler-check"
                onClick={handleVerifyRuler}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800"
              >
                判別讀數
              </button>

              {rulerFeedback ? (
                <span
                  data-testid="m01-ruler-feedback"
                  className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
                    rulerFeedback.isCorrect
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-amber-300 bg-amber-50 text-amber-950'
                  }`}
                >
                  {rulerFeedback.feedback}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {showRulerReveal ? (
                <span className="rounded-xl border-2 border-slate-300 bg-slate-50 px-3 py-1 font-mono text-lg font-extrabold sm:text-xl">
                  <span className="text-slate-900">{rulerExpected.accurateText}</span>
                  <span className="mx-0.5 rounded bg-rose-100 px-1 text-rose-700">
                    {rulerExpected.estimatedDigit}
                  </span>
                  <span className="text-base text-slate-600"> cm</span>
                </span>
              ) : null}

              <button
                type="button"
                data-testid="m01-ruler-reveal"
                onClick={() => setShowRulerReveal((prev) => !prev)}
                className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                {showRulerReveal ? '隱藏拆解' : '位數拆解'}
              </button>

              <button
                type="button"
                data-testid="m01-ruler-add-sample"
                onClick={() => handleAddRulerSample(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-sky-700 bg-sky-50 px-3 text-xs font-bold text-sky-950 hover:bg-sky-100"
              >
                <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>記錄</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  data-testid="m01-cyl-input"
                  value={cylinderInputText}
                  onChange={(e) => {
                    setCylinderInputText(e.target.value);
                    setCylinderFeedback(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleVerifyCylinder();
                  }}
                  placeholder={cylinderScaleMl === 1 ? '如 46.5' : '如 47'}
                  className="min-h-[44px] w-44 rounded-xl border-2 border-slate-300 bg-slate-50 px-3 font-mono text-lg font-extrabold text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 sm:text-xl"
                  aria-label="輸入量筒讀數（毫升）"
                />
                <span className="font-mono text-lg font-extrabold text-slate-800">mL</span>
              </div>

              <button
                type="button"
                data-testid="m01-cyl-check"
                onClick={handleVerifyCylinder}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800"
              >
                判別讀數
              </button>

              {cylinderFeedback ? (
                <span
                  data-testid="m01-cyl-feedback"
                  className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
                    cylinderFeedback.isCorrect
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-amber-300 bg-amber-50 text-amber-950'
                  }`}
                >
                  {cylinderFeedback.feedback}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex min-h-[44px] items-center gap-2 text-xs font-bold text-slate-700">
                <span className="shrink-0">液量</span>
                <input
                  type="range"
                  data-testid="m01-cyl-volume-slider"
                  min={12}
                  max={88}
                  step={0.5}
                  value={trueVolumeMl}
                  onChange={(e) => {
                    setTrueVolumeMl(Number(e.target.value));
                    setCylinderFeedback(null);
                  }}
                  className="h-11 w-28 cursor-pointer accent-teal-700 sm:w-36"
                  aria-label="調整量筒液體體積"
                />
              </label>

              <button
                type="button"
                data-testid="m01-cyl-add-sample"
                onClick={() => handleAddCylinderSample(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-sky-700 bg-sky-50 px-3 text-xs font-bold text-sky-950 hover:bg-sky-100"
              >
                <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>記錄</span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* 按需展開的多次測量平均值浮動面板（預設收合，不擠壓主舞台） */}
      {showRecordsPanel ? (
        <div
          data-testid="m01-repeated-panel-popover"
          className="absolute right-2 top-14 z-30 w-[min(92vw,360px)] rounded-2xl border border-slate-300 bg-white p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900">
              {activeStation === 'ruler' ? '直尺多次測量平均值' : '量筒多次測量平均值'}
            </span>
            <button
              type="button"
              onClick={() => setShowRecordsPanel(false)}
              aria-label="關閉多次測量面板"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {activeStation === 'ruler' ? (
            <RepeatedMeasurementBody
              unit="cm"
              decimalPlaces={rulerScaleCm === 1 ? 1 : 2}
              samples={rulerSamples}
              stats={rulerStats}
              onAddTrial={() => handleAddRulerSample(true)}
              onAddOutlier={() => setRulerSamples((prev) => [...prev, 14.9])}
              onRemoveSample={(idx) =>
                setRulerSamples((prev) => prev.filter((_, i) => i !== idx))
              }
              onResetSamples={() => {
                setRulerSamples([]);
                setRulerLastRecordedInput(null);
              }}
            />
          ) : (
            <RepeatedMeasurementBody
              unit="mL"
              decimalPlaces={cylinderScaleMl === 1 ? 1 : 0}
              samples={cylinderSamples}
              stats={cylinderStats}
              onAddTrial={() => handleAddCylinderSample(true)}
              onAddOutlier={() => setCylinderSamples((prev) => [...prev, 89.5])}
              onRemoveSample={(idx) =>
                setCylinderSamples((prev) => prev.filter((_, i) => i !== idx))
              }
              onResetSamples={() => {
                setCylinderSamples([]);
                setCylinderLastRecordedInput(null);
              }}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}

interface RepeatedMeasurementBodyProps {
  unit: string;
  decimalPlaces: number;
  samples: number[];
  stats: ReturnType<typeof computeRepeatedMeasurementStats>;
  onAddTrial: () => void;
  onAddOutlier: () => void;
  onRemoveSample: (idx: number) => void;
  onResetSamples: () => void;
}

function RepeatedMeasurementBody({
  unit,
  decimalPlaces,
  samples,
  stats,
  onAddTrial,
  onAddOutlier,
  onRemoveSample,
  onResetSamples,
}: RepeatedMeasurementBodyProps) {
  const meanFormatted = formatPhysicalState(stats.meanState);
  const outlierIndexSet = new Set(stats.outliers.map((o) => o.index));
  const keptMin = stats.keptValues.length > 0 ? Math.min(...stats.keptValues) : null;
  const keptMax = stats.keptValues.length > 0 ? Math.max(...stats.keptValues) : null;

  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <button
          type="button"
          data-testid="m01-repeated-add-trial"
          onClick={onAddTrial}
          className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-sky-600 bg-sky-50 px-2.5 text-xs font-bold text-sky-950 hover:bg-sky-100"
        >
          <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
          模擬再測（含估計值差異）
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="m01-repeated-add-outlier"
            onClick={onAddOutlier}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            離群值
          </button>
          <button
            type="button"
            onClick={onResetSamples}
            disabled={samples.length === 0}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            aria-label="清空測量紀錄"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {samples.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-center text-slate-600">
          點選「模擬再測」或底部「記錄」，觀察準確值相同、最後一位<strong className="text-rose-700">估計值</strong>自然波動的平均效果。
        </div>
      ) : (
        <div data-testid="m01-repeated-samples-list" className="flex flex-wrap gap-1.5">
          {samples.map((val, idx) => {
            const isOutlier = outlierIndexSet.has(idx);
            const parts = splitAccurateAndEstimated(val, decimalPlaces);
            return (
              <button
                key={`${idx}-${val}`}
                type="button"
                onClick={() => onRemoveSample(idx)}
                title="點擊移除此筆測量值"
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-2.5 font-mono text-sm font-bold ${
                  isOutlier
                    ? 'border-rose-300 bg-rose-50 text-rose-800 line-through'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span className="text-[11px] text-slate-500">#{idx + 1}</span>
                <span>
                  {parts.accurate}
                  <span
                    className={
                      isOutlier
                        ? ''
                        : 'rounded bg-rose-100 px-0.5 text-rose-700'
                    }
                  >
                    {parts.estimated}
                  </span>
                </span>
                <span className="text-xs text-slate-500">{unit}</span>
                {isOutlier ? <span className="text-[11px] no-underline">(剔除)</span> : null}
              </button>
            );
          })}
        </div>
      )}

      {keptMin !== null && keptMax !== null && stats.keptValues.length >= 2 ? (
        <div className="flex items-center justify-between rounded-lg bg-rose-50/70 px-2.5 py-1.5 text-xs font-semibold text-rose-900">
          <span>估計值自然波動範圍</span>
          <span className="font-mono font-bold">
            {keptMin.toFixed(decimalPlaces)} ～ {keptMax.toFixed(decimalPlaces)} {unit}
          </span>
        </div>
      ) : null}

      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
        <span className="font-semibold text-slate-700">
          平均（有效 {stats.keptValues.length}/{samples.length} 筆）
        </span>
        <span className="font-mono text-base font-extrabold text-teal-800">
          {meanFormatted.text}
        </span>
      </div>
    </div>
  );
}
