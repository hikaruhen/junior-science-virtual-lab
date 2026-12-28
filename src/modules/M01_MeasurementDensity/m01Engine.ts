/**
 * M01 基礎測量與密度實驗室純數學與物理模型（零 React / DOM 依賴）
 * 嚴格遵守物理計算與視圖分離原則：所有讀數、視角系統誤差、離群值剔除、密度與浮體排水法均由此輸出。
 */
import {
  formatRulerReading,
  type BalanceScaleResult,
  type BalanceType,
  type RulerMinScaleCm,
  type RulerReading,
} from '../../engines/instrumentMath';
import {
  physicalInvalid,
  physicalPausedCondition,
  physicalUnmodeled,
  physicalValue,
  type PhysicalState,
} from '../../types/simulation';

// ==================== 1. 材質與密度資料庫 ====================

export type M01MaterialId =
  | 'iron'
  | 'aluminum'
  | 'copper'
  | 'wood'
  | 'styrofoam'
  | 'unknown_a'
  | 'unknown_b';

export interface M01MaterialPreset {
  id: M01MaterialId;
  name: string;
  isUnknown: boolean;
  /** 真實密度 (g/cm³) */
  densityGCm3: number;
  /** 預設樣本體積 (cm³) */
  defaultVolumeCm3: number;
  /** 預設樣本質塊質量 (g) */
  defaultMassG: number;
  /** 若為未知材質，其對應之真實材質 ID */
  actualMaterialId?: Exclude<M01MaterialId, 'unknown_a' | 'unknown_b'>;
  colorHex: string;
  appearanceNote: string;
}

export const WATER_DENSITY_G_CM3 = 1.0;

export const M01_MATERIALS: readonly M01MaterialPreset[] = [
  {
    id: 'iron',
    name: '鐵塊',
    isUnknown: false,
    densityGCm3: 7.9,
    defaultVolumeCm3: 10.0,
    defaultMassG: 79.0,
    colorHex: '#475569',
    appearanceNote: '深灰金屬光澤，沉於水底',
  },
  {
    id: 'aluminum',
    name: '鋁塊',
    isUnknown: false,
    densityGCm3: 2.7,
    defaultVolumeCm3: 15.0,
    defaultMassG: 40.5,
    colorHex: '#94a3b8',
    appearanceNote: '銀白輕金屬，沉於水底',
  },
  {
    id: 'copper',
    name: '銅塊',
    isUnknown: false,
    densityGCm3: 8.9,
    defaultVolumeCm3: 10.0,
    defaultMassG: 89.0,
    colorHex: '#b45309',
    appearanceNote: '紅棕金屬光澤，沉於水底',
  },
  {
    id: 'wood',
    name: '木塊',
    isUnknown: false,
    densityGCm3: 0.6,
    defaultVolumeCm3: 25.0,
    defaultMassG: 15.0,
    colorHex: '#d97706',
    appearanceNote: '木質紋理，浮於水面',
  },
  {
    id: 'styrofoam',
    name: '保麗龍塊',
    isUnknown: false,
    densityGCm3: 0.05,
    defaultVolumeCm3: 40.0,
    defaultMassG: 2.0,
    colorHex: '#f1f5f9',
    appearanceNote: '白色多孔輕質材料，大幅浮於水面',
  },
  {
    id: 'unknown_a',
    name: '未知金屬 A',
    isUnknown: true,
    densityGCm3: 2.7,
    defaultVolumeCm3: 20.0,
    defaultMassG: 54.0,
    actualMaterialId: 'aluminum',
    colorHex: '#64748b',
    appearanceNote: '銀灰色未知金屬樣本',
  },
  {
    id: 'unknown_b',
    name: '未知金屬 B',
    isUnknown: true,
    densityGCm3: 8.9,
    defaultVolumeCm3: 12.0,
    defaultMassG: 106.8,
    actualMaterialId: 'copper',
    colorHex: '#92400e',
    appearanceNote: '暗銅色未知金屬樣本',
  },
] as const;

export function getM01MaterialById(id: M01MaterialId): M01MaterialPreset {
  const found = M01_MATERIALS.find((m) => m.id === id);
  if (!found) {
    throw new Error(`Unknown M01 material id: ${id}`);
  }
  return found;
}

// ==================== 2. 量筒凹液面視角誤差與估計位數模型 ====================

export type CylinderMinScaleMl = 1 | 2;
export type ViewingAngleMode = 'eye_level' | 'look_down' | 'look_up';

export interface CylinderReadingInput {
  /** 真實液體體積 (mL) */
  trueVolumeMl: number;
  /** 量筒最小刻度：1 mL 或 2 mL */
  minScaleMl: CylinderMinScaleMl;
  /** 量筒最大量程 (mL)，預設 100 mL */
  maxCapacityMl?: number;
  /** 視角模式：平視 / 俯視 / 仰視 */
  viewMode: ViewingAngleMode;
  /** 視線仰俯角 (deg)：0 為平視，>0 為俯視（由上往下），<0 為仰視（由下往上） */
  eyeAngleDeg?: number;
}

export interface FormattedVolumeReading {
  valueMl: number;
  minScaleMl: CylinderMinScaleMl;
  decimalPlaces: number;
  accurateText: string;
  estimatedDigit: string;
  readingGuide: string;
  fullText: string;
  unit: 'mL';
}

export interface CylinderParallaxResult {
  trueVolumeMl: number;
  apparentVolumeMl: number;
  parallaxErrorMl: number;
  viewMode: ViewingAngleMode;
  eyeAngleDeg: number;
  biasDirection: 'zero' | 'overestimate' | 'underestimate';
  formattedTrue: FormattedVolumeReading;
  formattedApparent: FormattedVolumeReading;
  readingState: PhysicalState<number>;
}

const DEFAULT_VIEW_ANGLE_DEG: Record<ViewingAngleMode, number> = {
  eye_level: 0,
  look_down: 20,
  look_up: -20,
};

/** 視差換算等效半徑係數 (mL / tan(deg))：20° 約造成 ±2.2 mL 系統誤差 */
const PARALLAX_GEOMETRY_FACTOR_ML = 6.0;

export function formatCylinderReading(
  valueMl: number,
  minScaleMl: CylinderMinScaleMl,
): FormattedVolumeReading {
  const safeVal = Number.isFinite(valueMl) ? Math.max(0, valueMl) : 0;
  // 1 mL 最小刻度可估計至小數第 1 位 (0.1 mL)；2 mL 最小刻度刻線為偶數，估計至個位數 1 mL（不可誤拆十位數）
  const decimalPlaces = minScaleMl === 1 ? 1 : 0;
  const fixed = safeVal.toFixed(decimalPlaces);

  if (minScaleMl === 2) {
    return {
      valueMl: Number(fixed),
      minScaleMl,
      decimalPlaces,
      accurateText: fixed,
      estimatedDigit: '',
      readingGuide: '最小刻度 2 mL，估計至個位數 1 mL',
      fullText: `${fixed} mL`,
      unit: 'mL',
    };
  }

  const accurateText = fixed.length > 1 ? fixed.slice(0, -1) : '';
  const estimatedDigit = fixed.slice(-1);

  return {
    valueMl: Number(fixed),
    minScaleMl,
    decimalPlaces,
    accurateText,
    estimatedDigit,
    readingGuide: `最小刻度 1 mL，準確值「${accurateText || '0.'}」＋估計值「${estimatedDigit}」`,
    fullText: `${fixed} mL`,
    unit: 'mL',
  };
}

export function resolveViewingAngleDeg(
  viewMode: ViewingAngleMode,
  explicitAngleDeg?: number,
): number {
  if (viewMode === 'eye_level') {
    return 0;
  }
  if (explicitAngleDeg !== undefined && Number.isFinite(explicitAngleDeg)) {
    const mag = Math.min(35, Math.max(5, Math.abs(explicitAngleDeg)));
    return viewMode === 'look_down' ? mag : -mag;
  }
  return DEFAULT_VIEW_ANGLE_DEG[viewMode];
}

export function computeCylinderParallaxState(
  input: CylinderReadingInput,
): CylinderParallaxResult {
  const maxCapacityMl = input.maxCapacityMl ?? 100;
  const eyeAngleDeg = resolveViewingAngleDeg(input.viewMode, input.eyeAngleDeg);

  if (!Number.isFinite(input.trueVolumeMl) || input.trueVolumeMl < 0) {
    const zeroFormatted = formatCylinderReading(0, input.minScaleMl);
    return {
      trueVolumeMl: input.trueVolumeMl,
      apparentVolumeMl: 0,
      parallaxErrorMl: 0,
      viewMode: input.viewMode,
      eyeAngleDeg,
      biasDirection: 'zero',
      formattedTrue: zeroFormatted,
      formattedApparent: zeroFormatted,
      readingState: physicalInvalid('液體體積不可為負值'),
    };
  }

  if (input.trueVolumeMl > maxCapacityMl) {
    const clampedFormatted = formatCylinderReading(maxCapacityMl, input.minScaleMl);
    return {
      trueVolumeMl: input.trueVolumeMl,
      apparentVolumeMl: maxCapacityMl,
      parallaxErrorMl: 0,
      viewMode: input.viewMode,
      eyeAngleDeg,
      biasDirection: 'zero',
      formattedTrue: clampedFormatted,
      formattedApparent: clampedFormatted,
      readingState: physicalUnmodeled(`超出量筒最大刻度 (${maxCapacityMl} mL)`),
    };
  }

  // 視線通過中心凹液面最低處與前壁刻度交會：
  // 俯視 (eyeAngleDeg > 0) 交點偏高 -> 讀值偏大；仰視 (eyeAngleDeg < 0) 交點偏低 -> 讀值偏小
  const rad = (eyeAngleDeg * Math.PI) / 180;
  const rawShiftMl =
    eyeAngleDeg === 0 ? 0 : PARALLAX_GEOMETRY_FACTOR_ML * Math.tan(rad);
  const apparentRaw = Math.min(maxCapacityMl, Math.max(0, input.trueVolumeMl + rawShiftMl));
  const actualError = apparentRaw - input.trueVolumeMl;

  const biasDirection: CylinderParallaxResult['biasDirection'] =
    Math.abs(actualError) < 1e-6
      ? 'zero'
      : actualError > 0
        ? 'overestimate'
        : 'underestimate';

  const formattedTrue = formatCylinderReading(input.trueVolumeMl, input.minScaleMl);
  const formattedApparent = formatCylinderReading(apparentRaw, input.minScaleMl);

  return {
    trueVolumeMl: Number(input.trueVolumeMl.toFixed(2)),
    apparentVolumeMl: Number(apparentRaw.toFixed(2)),
    parallaxErrorMl: Number(actualError.toFixed(2)),
    viewMode: input.viewMode,
    eyeAngleDeg,
    biasDirection,
    formattedTrue,
    formattedApparent,
    readingState: physicalValue(formattedApparent.valueMl, {
      unit: 'mL',
      precision: formattedApparent.decimalPlaces,
    }),
  };
}

// ==================== 3. 學生讀數與估計位數即時判別 ====================

export interface ReadingEvaluationResult {
  isValidFormat: boolean;
  isNumericallyAccurate: boolean;
  isPrecisionCorrect: boolean;
  isCorrect: boolean;
  expectedDecimalPlaces: number;
  actualDecimalPlaces: number | null;
  expectedReadingText: string;
  feedback: string;
}

function countDecimalPlaces(rawText: string): number | null {
  const trimmed = rawText.trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const dotIdx = trimmed.indexOf('.');
  return dotIdx === -1 ? 0 : trimmed.length - dotIdx - 1;
}

export function evaluateRulerInput(
  rawInput: string,
  trueLengthCm: number,
  minScaleCm: RulerMinScaleCm,
): ReadingEvaluationResult {
  const expected: RulerReading = formatRulerReading(trueLengthCm, minScaleCm);
  const actualDecimalPlaces = countDecimalPlaces(rawInput);

  if (actualDecimalPlaces === null) {
    return {
      isValidFormat: false,
      isNumericallyAccurate: false,
      isPrecisionCorrect: false,
      isCorrect: false,
      expectedDecimalPlaces: expected.decimalPlaces,
      actualDecimalPlaces: null,
      expectedReadingText: expected.fullText,
      feedback: '請輸入數字讀數（例如 6.4 或 6.45）。',
    };
  }

  const parsed = Number(rawInput.trim());
  const tolerance = minScaleCm === 1 ? 0.35 : 0.05;
  const isNumericallyAccurate = Math.abs(parsed - trueLengthCm) <= tolerance;
  const isPrecisionCorrect = actualDecimalPlaces === expected.decimalPlaces;
  const isCorrect = isNumericallyAccurate && isPrecisionCorrect;

  let feedback: string;
  if (isCorrect) {
    feedback = `判讀完全正確！準確值「${expected.accurateText}」＋ 估計值「${expected.estimatedDigit}」＝ ${expected.fullText}。`;
  } else if (!isPrecisionCorrect && isNumericallyAccurate) {
    feedback = `數值接近，但估計位數不符：最小刻度為 ${minScaleCm} cm 時，必須記錄到小數點後第 ${expected.decimalPlaces} 位（例如 ${expected.fullText}）。`;
  } else if (isPrecisionCorrect && !isNumericallyAccurate) {
    feedback = `位數正確（小數 ${expected.decimalPlaces} 位），但數值與物體端點有落差，請再對齊刻度判讀（參考讀數約 ${expected.fullText}）。`;
  } else {
    feedback = `數值與位數皆須調整：請對齊物體右端點，並記錄至最小刻度的下一位（小數 ${expected.decimalPlaces} 位）。`;
  }

  return {
    isValidFormat: true,
    isNumericallyAccurate,
    isPrecisionCorrect,
    isCorrect,
    expectedDecimalPlaces: expected.decimalPlaces,
    actualDecimalPlaces,
    expectedReadingText: expected.fullText,
    feedback,
  };
}

export function evaluateCylinderInput(
  rawInput: string,
  parallaxResult: CylinderParallaxResult,
): ReadingEvaluationResult {
  const expected = parallaxResult.formattedTrue;
  const apparent = parallaxResult.formattedApparent;
  const actualDecimalPlaces = countDecimalPlaces(rawInput);

  if (actualDecimalPlaces === null) {
    return {
      isValidFormat: false,
      isNumericallyAccurate: false,
      isPrecisionCorrect: false,
      isCorrect: false,
      expectedDecimalPlaces: expected.decimalPlaces,
      actualDecimalPlaces: null,
      expectedReadingText: expected.fullText,
      feedback: '請輸入量筒液面數字讀數。',
    };
  }

  const parsed = Number(rawInput.trim());
  const tolerance = expected.minScaleMl === 1 ? 0.35 : 1.0;
  const matchesTrue = Math.abs(parsed - parallaxResult.trueVolumeMl) <= tolerance;
  const matchesApparent =
    parallaxResult.viewMode !== 'eye_level' &&
    Math.abs(parsed - parallaxResult.apparentVolumeMl) <= tolerance;
  const isPrecisionCorrect = actualDecimalPlaces === expected.decimalPlaces;

  if (parallaxResult.viewMode !== 'eye_level') {
    const biasDesc =
      parallaxResult.viewMode === 'look_down'
        ? '俯視時視線偏高，會使讀數偏大'
        : '仰視時視線偏低，會使讀數偏小';
    if (matchesApparent) {
      return {
        isValidFormat: true,
        isNumericallyAccurate: false,
        isPrecisionCorrect,
        isCorrect: false,
        expectedDecimalPlaces: expected.decimalPlaces,
        actualDecimalPlaces,
        expectedReadingText: expected.fullText,
        feedback: `你讀出了目前視角看到的 ${apparent.fullText}，但${biasDesc}！請切換回「平視」並對準凹液面最低處。`,
      };
    }
    return {
      isValidFormat: true,
      isNumericallyAccurate: false,
      isPrecisionCorrect,
      isCorrect: false,
      expectedDecimalPlaces: expected.decimalPlaces,
      actualDecimalPlaces,
      expectedReadingText: expected.fullText,
      feedback: `目前並非平視（${biasDesc}），請先將視線調整至「平視」再讀取凹液面最低處。`,
    };
  }

  const isCorrect = matchesTrue && isPrecisionCorrect;
  let feedback: string;
  if (isCorrect) {
    feedback =
      expected.minScaleMl === 2
        ? `平視判讀正確！凹液面最低處為 ${expected.fullText}（${expected.readingGuide}）。`
        : `平視判讀正確！凹液面最低處為 ${expected.fullText}（準確值「${expected.accurateText || '無'}」＋估計值「${expected.estimatedDigit}」）。`;
  } else if (!isPrecisionCorrect && matchesTrue) {
    feedback =
      expected.minScaleMl === 1
        ? `數值正確，但最小刻度為 1 mL 時須估計到小數第 1 位（如 ${expected.fullText}）。`
        : `數值接近，但最小刻度為 2 mL 時，個位數已是估計值，應記為整數（如 ${expected.fullText}），無須補小數位。`;
  } else {
    feedback = `請沿水平視線對準凹液面中央最低處讀取（最小刻度 ${expected.minScaleMl} mL，應記為 ${expected.decimalPlaces} 位小數）。`;
  }

  return {
    isValidFormat: true,
    isNumericallyAccurate: matchesTrue,
    isPrecisionCorrect,
    isCorrect,
    expectedDecimalPlaces: expected.decimalPlaces,
    actualDecimalPlaces,
    expectedReadingText: expected.fullText,
    feedback,
  };
}

// ==================== 4. 多次測量平均值與離群值處理 ====================

export interface RepeatedMeasurementStats {
  rawValues: number[];
  keptValues: number[];
  outliers: Array<{ index: number; value: number }>;
  rawMean: number | null;
  cleanedMean: number | null;
  meanAbsoluteDeviation: number | null;
  meanState: PhysicalState<number>;
}

function computeMedian(sorted: readonly number[]): number {
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  if (n % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeRepeatedMeasurementStats(
  values: readonly number[],
  options?: { precision?: number; unit?: string },
): RepeatedMeasurementStats {
  const precision = options?.precision ?? 2;
  const validEntries = values
    .map((v, index) => ({ index, value: v }))
    .filter((item) => Number.isFinite(item.value));

  if (validEntries.length === 0) {
    return {
      rawValues: [],
      keptValues: [],
      outliers: [],
      rawMean: null,
      cleanedMean: null,
      meanAbsoluteDeviation: null,
      meanState: physicalPausedCondition('至少需要 1 筆有效測量數據'),
    };
  }

  const rawValues = validEntries.map((item) => item.value);
  const rawMean = rawValues.reduce((acc, v) => acc + v, 0) / rawValues.length;

  let keptEntries = validEntries;
  let outliers: Array<{ index: number; value: number }> = [];

  // 至少 3 筆測量時，使用中位數與中位絕對偏差 (MAD) 自動標記明顯離群誤差值
  if (validEntries.length >= 3) {
    const sorted = [...rawValues].sort((a, b) => a - b);
    const median = computeMedian(sorted);
    const absDevs = sorted.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
    const mad = computeMedian(absDevs);
    const threshold = Math.max(3.5 * (mad * 1.4826), Math.abs(median) * 0.15, 0.5);

    const candidateKept = validEntries.filter(
      (item) => Math.abs(item.value - median) <= threshold,
    );
    const candidateOutliers = validEntries.filter(
      (item) => Math.abs(item.value - median) > threshold,
    );

    if (candidateKept.length >= 1) {
      keptEntries = candidateKept;
      outliers = candidateOutliers;
    }
  }

  const keptValues = keptEntries.map((item) => item.value);
  const cleanedMean = keptValues.reduce((acc, v) => acc + v, 0) / keptValues.length;
  const madError =
    keptValues.reduce((acc, v) => acc + Math.abs(v - cleanedMean), 0) / keptValues.length;

  return {
    rawValues,
    keptValues,
    outliers,
    rawMean: Number(rawMean.toFixed(4)),
    cleanedMean: Number(cleanedMean.toFixed(4)),
    meanAbsoluteDeviation: Number(madError.toFixed(4)),
    meanState: physicalValue(Number(cleanedMean.toFixed(precision)), {
      unit: options?.unit,
      precision,
    }),
  };
}

// ==================== 5. 上皿天平未歸零系統誤差對照 ====================

export interface BalanceErrorComparison {
  apparentMassG: number;
  trueMassG: number;
  /** 表觀讀數減去真實質量：未歸零偏移為 +z 時，少放 z g 就平衡，故誤差為 -z */
  systematicErrorG: number;
  isBalanced: boolean;
  isZeroCalibrated: boolean;
  explanation: string;
}

export function analyzeBalanceSystematicError(
  scaleResult: BalanceScaleResult,
  hasObjectOnLeftPan: boolean,
  balanceType: BalanceType = 'top_pan',
): BalanceErrorComparison {
  const apparentMassG = scaleResult.apparentReadingG;
  const trueMassG = hasObjectOnLeftPan ? scaleResult.trueMassG : 0;
  const systematicErrorG = Number((apparentMassG - trueMassG).toFixed(2));

  let explanation: string;
  if (!hasObjectOnLeftPan) {
    if (scaleResult.isZeroCalibrated) {
      explanation = '空盤已精準歸零，可直接放置待測物進行測量。';
    } else if (balanceType === 'triple_beam') {
      explanation =
        scaleResult.netDiffG > 0
          ? '空盤時右側偏重（指針偏下）：請旋轉歸零螺絲向左調整。'
          : '空盤時左側偏重（指針偏上）：請旋轉歸零螺絲向右調整。';
    } else if (scaleResult.netDiffG > 0) {
      explanation =
        '空盤時右側偏重：可將右側校準螺絲向內旋入，或將左側校準螺絲向外旋出。';
    } else {
      explanation =
        '空盤時左側偏重：可將右側校準螺絲向外旋出，或將左側校準螺絲向內旋入。';
    }
  } else if (!scaleResult.isBalanced) {
    if (balanceType === 'top_pan') {
      explanation =
        scaleResult.netDiffG > 0
          ? '目前右側偏重，請減少右盤砝碼（上皿天平無騎碼，可用小砝碼微調）。'
          : '目前左側偏重，請夾取砝碼放上右盤。';
    } else if (balanceType === 'triple_beam') {
      explanation =
        scaleResult.netDiffG > 0
          ? '目前橫梁騎碼過重（指針偏下），請將騎碼向左移。'
          : '目前待測物較重（指針偏上），請依序由大到小向右移動三根橫梁騎碼。';
    } else {
      explanation =
        scaleResult.netDiffG > 0
          ? '目前右側偏重（等臂天平指針偏左），請減少砝碼或將騎碼向左移。'
          : '目前左側偏重（等臂天平指針偏右），請放上右盤砝碼或向右移動騎碼。';
    }
  } else if (scaleResult.isZeroCalibrated) {
    explanation = `已歸零且達成平衡，表觀讀數 ${apparentMassG.toFixed(1)} g 即為待測物真實質量。`;
  } else {
    const absErr = Math.abs(systematicErrorG).toFixed(1);
    const direction = systematicErrorG < 0 ? '偏小' : '偏大';
    explanation = `警告：天平未先歸零造成假平衡！讀數 ${apparentMassG.toFixed(1)} g 比真實質量 ${trueMassG.toFixed(1)} g ${direction} ${absErr} g。`;
  }

  return {
    apparentMassG,
    trueMassG,
    systematicErrorG,
    isBalanced: scaleResult.isBalanced,
    isZeroCalibrated: scaleResult.isZeroCalibrated,
    explanation,
  };
}

// ==================== 6. 密度公式與沉浮判別模型 ====================

export type BuoyancyStatus = 'floating' | 'neutrally_buoyant' | 'sinking';

export interface DensityCalculationResult {
  massG: number;
  volumeCm3: number;
  densityGCm3: number | null;
  buoyancy: BuoyancyStatus | null;
  buoyancyLabel: string;
  densityState: PhysicalState<number>;
}

const BUOYANCY_LABELS: Record<BuoyancyStatus, string> = {
  floating: '浮體（密度 < 水 1.0 g/cm³，浮於水面）',
  neutrally_buoyant: '懸浮體（密度 ＝ 水 1.0 g/cm³，懸浮於水中）',
  sinking: '沉體（密度 > 水 1.0 g/cm³，沉入水底）',
};

export function classifyBuoyancy(densityGCm3: number): BuoyancyStatus {
  if (densityGCm3 < WATER_DENSITY_G_CM3 - 1e-6) {
    return 'floating';
  }
  if (Math.abs(densityGCm3 - WATER_DENSITY_G_CM3) <= 1e-6) {
    return 'neutrally_buoyant';
  }
  return 'sinking';
}

export function computeDensityState(
  massG: number,
  volumeCm3: number,
): DensityCalculationResult {
  if (!Number.isFinite(massG) || massG < 0) {
    return {
      massG,
      volumeCm3,
      densityGCm3: null,
      buoyancy: null,
      buoyancyLabel: '無法判別',
      densityState: physicalInvalid('質量不可為負值或無效數值'),
    };
  }

  if (!Number.isFinite(volumeCm3) || volumeCm3 <= 0) {
    return {
      massG,
      volumeCm3,
      densityGCm3: null,
      buoyancy: null,
      buoyancyLabel: '無法判別',
      densityState: physicalInvalid('體積必須大於 0 cm³，無法計算密度'),
    };
  }

  const density = massG / volumeCm3;
  const buoyancy = classifyBuoyancy(density);

  return {
    massG: Number(massG.toFixed(4)),
    volumeCm3: Number(volumeCm3.toFixed(4)),
    densityGCm3: Number(density.toFixed(4)),
    buoyancy,
    buoyancyLabel: BUOYANCY_LABELS[buoyancy],
    densityState: physicalValue(Number(density.toFixed(2)), {
      unit: 'g/cm³',
      precision: 2,
    }),
  };
}

export function matchMaterialByDensity(
  densityGCm3: number,
  toleranceRatio = 0.08,
): M01MaterialPreset | null {
  if (!Number.isFinite(densityGCm3) || densityGCm3 <= 0) {
    return null;
  }
  const knownMaterials = M01_MATERIALS.filter((m) => !m.isUnknown);
  let best: M01MaterialPreset | null = null;
  let bestRelErr = Infinity;

  for (const mat of knownMaterials) {
    const relErr = Math.abs(densityGCm3 - mat.densityGCm3) / mat.densityGCm3;
    if (relErr <= toleranceRatio && relErr < bestRelErr) {
      best = mat;
      bestRelErr = relErr;
    }
  }
  return best;
}

// ==================== 7. 排水法與浮體壓入細針法 / 重錘法（供 T07 復用） ====================

export type DisplacementMethod = 'direct' | 'needle' | 'sinker';

export type DisplacementVolumeInput =
  | {
      method: 'direct';
      initialWaterMl: number;
      finalWaterMl: number;
      maxCapacityMl?: number;
    }
  | {
      method: 'needle';
      initialWaterMl: number;
      finalWaterWithNeedleMl: number;
      /** 細針浸入體積預設為 0（細針極細可忽略） */
      needleVolumeCm3?: number;
      maxCapacityMl?: number;
    }
  | {
      method: 'sinker';
      /** 初始純水體積 V0 */
      initialWaterMl: number;
      /** 僅重錘沒入水中的液面刻度 V1 */
      waterWithSinkerMl: number;
      /** 重錘與浮體一同完全沒入水中的液面刻度 V2 */
      waterWithSinkerAndObjectMl: number;
      maxCapacityMl?: number;
    };

export interface DisplacementVolumeResult {
  method: DisplacementMethod;
  objectVolumeCm3: number | null;
  sinkerVolumeCm3: number | null;
  totalDisplacedMl: number | null;
  volumeState: PhysicalState<number>;
}

export function computeDisplacementVolume(
  input: DisplacementVolumeInput,
): DisplacementVolumeResult {
  const maxCap = input.maxCapacityMl ?? 100;

  if (input.method === 'direct') {
    const { initialWaterMl, finalWaterMl } = input;
    if (
      !Number.isFinite(initialWaterMl) ||
      !Number.isFinite(finalWaterMl) ||
      initialWaterMl <= 0 ||
      finalWaterMl <= initialWaterMl
    ) {
      return {
        method: 'direct',
        objectVolumeCm3: null,
        sinkerVolumeCm3: null,
        totalDisplacedMl: null,
        volumeState: physicalInvalid('排水後液面必須高於初始水位'),
      };
    }
    if (finalWaterMl > maxCap) {
      return {
        method: 'direct',
        objectVolumeCm3: null,
        sinkerVolumeCm3: null,
        totalDisplacedMl: null,
        volumeState: physicalUnmodeled(`液面超出量筒量程 (${maxCap} mL)`),
      };
    }
    const vol = Number((finalWaterMl - initialWaterMl).toFixed(3));
    return {
      method: 'direct',
      objectVolumeCm3: vol,
      sinkerVolumeCm3: null,
      totalDisplacedMl: vol,
      volumeState: physicalValue(vol, { unit: 'cm³', precision: 1 }),
    };
  }

  if (input.method === 'needle') {
    const { initialWaterMl, finalWaterWithNeedleMl, needleVolumeCm3 = 0 } = input;
    if (
      !Number.isFinite(initialWaterMl) ||
      !Number.isFinite(finalWaterWithNeedleMl) ||
      !Number.isFinite(needleVolumeCm3) ||
      initialWaterMl <= 0 ||
      needleVolumeCm3 < 0 ||
      finalWaterWithNeedleMl - needleVolumeCm3 <= initialWaterMl
    ) {
      return {
        method: 'needle',
        objectVolumeCm3: null,
        sinkerVolumeCm3: null,
        totalDisplacedMl: null,
        volumeState: physicalInvalid('壓入細針後液面高度不足，無法測得正體積'),
      };
    }
    if (finalWaterWithNeedleMl > maxCap) {
      return {
        method: 'needle',
        objectVolumeCm3: null,
        sinkerVolumeCm3: null,
        totalDisplacedMl: null,
        volumeState: physicalUnmodeled(`液面超出量筒量程 (${maxCap} mL)`),
      };
    }
    const vol = Number((finalWaterWithNeedleMl - initialWaterMl - needleVolumeCm3).toFixed(3));
    return {
      method: 'needle',
      objectVolumeCm3: vol,
      sinkerVolumeCm3: null,
      totalDisplacedMl: Number((finalWaterWithNeedleMl - initialWaterMl).toFixed(3)),
      volumeState: physicalValue(vol, { unit: 'cm³', precision: 1 }),
    };
  }

  // 重錘法：V_object = V2 - V1，總排水量 V2 - V0 = V_sinker + V_object（體積守恆）
  const { initialWaterMl, waterWithSinkerMl, waterWithSinkerAndObjectMl } = input;
  if (
    !Number.isFinite(initialWaterMl) ||
    !Number.isFinite(waterWithSinkerMl) ||
    !Number.isFinite(waterWithSinkerAndObjectMl) ||
    initialWaterMl <= 0 ||
    waterWithSinkerMl <= initialWaterMl ||
    waterWithSinkerAndObjectMl <= waterWithSinkerMl
  ) {
    return {
      method: 'sinker',
      objectVolumeCm3: null,
      sinkerVolumeCm3: null,
      totalDisplacedMl: null,
      volumeState: physicalInvalid('重錘法水位須嚴格遞增 (V0 < V1 < V2)'),
    };
  }

  if (waterWithSinkerAndObjectMl > maxCap) {
    return {
      method: 'sinker',
      objectVolumeCm3: null,
      sinkerVolumeCm3: null,
      totalDisplacedMl: null,
      volumeState: physicalUnmodeled(`液面超出量筒量程 (${maxCap} mL)`),
    };
  }

  const sinkerVolumeCm3 = Number((waterWithSinkerMl - initialWaterMl).toFixed(3));
  const objectVolumeCm3 = Number((waterWithSinkerAndObjectMl - waterWithSinkerMl).toFixed(3));
  const totalDisplacedMl = Number((waterWithSinkerAndObjectMl - initialWaterMl).toFixed(3));

  return {
    method: 'sinker',
    objectVolumeCm3,
    sinkerVolumeCm3,
    totalDisplacedMl,
    volumeState: physicalValue(objectVolumeCm3, { unit: 'cm³', precision: 1 }),
  };
}

// ==================== 8. M-V 依材質分組正比關係分析 ====================

export interface MvSamplePoint {
  id: string;
  materialId: M01MaterialId;
  materialName: string;
  volumeCm3: number;
  massG: number;
  densityGCm3: number;
  isValidFullImmersion: boolean;
}

export interface MaterialMvSeriesGroup {
  materialId: M01MaterialId;
  materialName: string;
  colorHex: string;
  points: MvSamplePoint[];
  /** 通過原點最小平方法斜率 D = Σ(V·M) / Σ(V²) */
  proportionalSlopeGCm3: number | null;
  hasProportionalEvidence: boolean;
}

const MV_GROUP_COLORS: Record<M01MaterialId, string> = {
  iron: '#334155',
  aluminum: '#0284c7',
  copper: '#c2410c',
  wood: '#ca8a04',
  styrofoam: '#7c3aed',
  unknown_a: '#0d9488',
  unknown_b: '#be123c',
};

export function computeMaterialMvGroups(
  samples: readonly MvSamplePoint[],
): MaterialMvSeriesGroup[] {
  const byMat = new Map<M01MaterialId, MvSamplePoint[]>();
  for (const s of samples) {
    if (!Number.isFinite(s.volumeCm3) || !Number.isFinite(s.massG) || s.volumeCm3 <= 0) {
      continue;
    }
    const list = byMat.get(s.materialId) ?? [];
    list.push(s);
    byMat.set(s.materialId, list);
  }

  const groups: MaterialMvSeriesGroup[] = [];
  for (const [materialId, list] of byMat.entries()) {
    const sorted = [...list].sort((a, b) => a.volumeCm3 - b.volumeCm3);
    const validForSlope = sorted.filter((p) => p.isValidFullImmersion);
    const slopeSource = validForSlope.length > 0 ? validForSlope : sorted;
    const sumVM = slopeSource.reduce((acc, p) => acc + p.volumeCm3 * p.massG, 0);
    const sumV2 = slopeSource.reduce((acc, p) => acc + p.volumeCm3 * p.volumeCm3, 0);
    const slope = sumV2 > 0 ? Number((sumVM / sumV2).toFixed(2)) : null;

    // 至少 2 個不同體積點才具 M-V 正比線性證據
    const distinctVolumes = new Set(slopeSource.map((p) => p.volumeCm3.toFixed(1)));
    groups.push({
      materialId,
      materialName: sorted[0].materialName,
      colorHex: MV_GROUP_COLORS[materialId],
      points: sorted,
      proportionalSlopeGCm3: slope,
      hasProportionalEvidence: distinctVolumes.size >= 2,
    });
  }
  return groups;
}
