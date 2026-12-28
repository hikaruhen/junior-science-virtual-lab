/**
 * 共用虛擬儀器純函式數學模型（零 React / DOM 依賴）
 * 嚴格遵守物理計算與顯示分離原則：所有讀值、誤差、偏轉與狀態判定均由此模組輸出。
 */
import {
  physicalInvalid,
  physicalUnmodeled,
  physicalValue,
  type PhysicalState,
} from '../types/simulation';

// ==================== 1. Ruler（直尺） ====================

export type RulerMinScaleCm = 1 | 0.1;

export interface RulerReading {
  valueCm: number;
  minScaleCm: RulerMinScaleCm;
  decimalPlaces: number;
  accurateText: string;
  estimatedDigit: string;
  fullText: string;
  unit: 'cm';
}

export function formatRulerReading(
  valueCm: number,
  minScaleCm: RulerMinScaleCm,
): RulerReading {
  const safeVal = Number.isFinite(valueCm) ? Math.max(0, valueCm) : 0;
  // 最小刻度為 1 cm 時估計至 0.1 cm（1 位小數）；最小刻度為 0.1 cm 時估計至 0.01 cm（2 位小數）
  const decimalPlaces = minScaleCm === 1 ? 1 : 2;
  const fixed = safeVal.toFixed(decimalPlaces);
  const accurateText = fixed.slice(0, -1);
  const estimatedDigit = fixed.slice(-1);

  return {
    valueCm: safeVal,
    minScaleCm,
    decimalPlaces,
    accurateText,
    estimatedDigit,
    fullText: `${fixed} cm`,
    unit: 'cm',
  };
}

export function measureRulerSpanCm(startCm: number, endCm: number): number {
  return Math.abs(endCm - startCm);
}

// ==================== 2. Protractor（量角器） ====================

export function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) {
    return 0;
  }
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

export function computeIncludedAngleDeg(angleADeg: number, angleBDeg: number): number {
  const diff = Math.abs(normalizeAngleDeg(angleADeg) - normalizeAngleDeg(angleBDeg));
  return diff > 180 ? 360 - diff : diff;
}

export function computeAngleFromPoints(
  cx: number,
  cy: number,
  px: number,
  py: number,
): number {
  const rad = Math.atan2(cy - py, px - cx);
  return normalizeAngleDeg((rad * 180) / Math.PI);
}

// ==================== 3. Stopwatch（碼錶） ====================

export interface StopwatchLap {
  index: number;
  totalSeconds: number;
  deltaSeconds: number;
}

export function formatStopwatchTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalCentiseconds = Math.round(safe * 100);
  const cs = totalCentiseconds % 100;
  const totalSec = Math.floor(totalCentiseconds / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);

  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function appendStopwatchLap(
  laps: readonly StopwatchLap[],
  currentSeconds: number,
): StopwatchLap[] {
  const safeCurrent = Number.isFinite(currentSeconds) ? Math.max(0, currentSeconds) : 0;
  const prevTotal = laps.length > 0 ? laps[laps.length - 1].totalSeconds : 0;
  const delta = Math.max(0, safeCurrent - prevTotal);
  return [
    ...laps,
    {
      index: laps.length + 1,
      totalSeconds: safeCurrent,
      deltaSeconds: delta,
    },
  ];
}

// ==================== 4. Thermometer（溫度計） ====================

export type TemperatureUnit = 'C' | 'F';

export interface ThermometerState {
  tempC: number;
  displayState: PhysicalState<number>;
  columnRatio: number;
  isOutOfRange: boolean;
}

export function celsiusToFahrenheit(c: number): number {
  return (c * 9) / 5 + 32;
}

export function fahrenheitToCelsius(f: number): number {
  return ((f - 32) * 5) / 9;
}

export function celsiusToKelvin(c: number): number {
  return c + 273.15;
}

export function computeThermometerState(
  tempC: number,
  options?: { minC?: number; maxC?: number; unit?: TemperatureUnit },
): ThermometerState {
  const minC = options?.minC ?? -20;
  const maxC = options?.maxC ?? 120;
  const unit = options?.unit ?? 'C';

  if (!Number.isFinite(tempC) || tempC < -273.15) {
    return {
      tempC,
      displayState: physicalInvalid('低於絕對零度 (-273.15 °C)'),
      columnRatio: 0,
      isOutOfRange: true,
    };
  }

  if (tempC < minC || tempC > maxC) {
    const clampedRatio = tempC < minC ? 0 : 1;
    return {
      tempC,
      displayState: physicalUnmodeled(`超出溫度計量程 (${minC}～${maxC} °C)`),
      columnRatio: clampedRatio,
      isOutOfRange: true,
    };
  }

  const ratio = (tempC - minC) / (maxC - minC);
  const displayVal = unit === 'C' ? tempC : celsiusToFahrenheit(tempC);
  const unitLabel = unit === 'C' ? '°C' : '°F';

  return {
    tempC,
    displayState: physicalValue(displayVal, { unit: unitLabel, precision: 1 }),
    columnRatio: Math.min(1, Math.max(0, ratio)),
    isOutOfRange: false,
  };
}

// ==================== 5. Scale（上皿天平／等臂天平／三梁天平） ====================

export type BalanceType = 'top_pan' | 'equal_arm' | 'triple_beam';

export interface BalanceScaleInput {
  /** 左盤待測物真實質量 (g) */
  leftMassG: number;
  /** 右盤標準砝碼總質量 (g) */
  rightWeightsG: number;
  /** 騎碼讀數 (0 ~ 10 g)；上皿天平無騎碼時傳入 0 */
  riderG: number;
  /** 歸零偏移量 (g)；0 代表已精準歸零，正值代表右側偏重、負值代表左側偏重 */
  zeroOffsetG: number;
}

export interface TripleBeamScaleInput {
  /** 左盤待測物真實質量 (g) */
  panMassG: number;
  /** 百克梁騎碼 (0, 100, 200, 300, 400, 500 g) */
  beam100G: number;
  /** 十克梁騎碼 (0, 10, 20, ..., 100 g) */
  beam10G: number;
  /** 個位細刻梁騎碼 (0.0 ~ 10.0 g，最小刻度 0.1 g) */
  beam1G: number;
  /** 歸零偏移量 (g)；0 代表已精準歸零 */
  zeroOffsetG: number;
}

export interface BalanceScaleResult {
  netDiffG: number;
  pointerAngleDeg: number;
  isBalanced: boolean;
  isZeroCalibrated: boolean;
  apparentReadingG: number;
  trueMassG: number;
  readingState: PhysicalState<number>;
}

const BALANCE_TOLERANCE_G = 0.05;
const MAX_POINTER_ANGLE_DEG = 16;

export function computeBalanceScaleState(input: BalanceScaleInput): BalanceScaleResult {
  const leftMassG = Math.max(0, input.leftMassG);
  const rightWeightsG = Math.max(0, input.rightWeightsG);
  const riderG = Math.min(10, Math.max(0, input.riderG));
  const zeroOffsetG = input.zeroOffsetG;

  const apparentReadingG = rightWeightsG + riderG;
  // 正值代表右盤＋騎碼＋偏移比左盤重，指針向右偏；負值代表左盤重，指針向左偏
  const netDiffG = apparentReadingG + zeroOffsetG - leftMassG;
  const isBalanced = Math.abs(netDiffG) <= BALANCE_TOLERANCE_G;
  const isZeroCalibrated = Math.abs(zeroOffsetG) <= BALANCE_TOLERANCE_G;

  // 非線性平滑偏轉：小誤差有清晰靈敏度，大誤差限幅在 ±16°
  const normalized = Math.tanh(netDiffG / 8);
  const pointerAngleDeg = Number((normalized * MAX_POINTER_ANGLE_DEG).toFixed(2));

  return {
    netDiffG: Number(netDiffG.toFixed(3)),
    pointerAngleDeg,
    isBalanced,
    isZeroCalibrated,
    apparentReadingG: Number(apparentReadingG.toFixed(2)),
    trueMassG: Number(leftMassG.toFixed(2)),
    readingState: physicalValue(apparentReadingG, { unit: 'g', precision: 1 }),
  };
}

export function computeTripleBeamScaleState(
  input: TripleBeamScaleInput,
): BalanceScaleResult {
  const panMassG = Math.max(0, input.panMassG);
  const beam100G = Math.min(500, Math.max(0, Math.round(input.beam100G / 100) * 100));
  const beam10G = Math.min(100, Math.max(0, Math.round(input.beam10G / 10) * 10));
  const beam1G = Math.min(10, Math.max(0, Number(input.beam1G.toFixed(1))));
  const zeroOffsetG = input.zeroOffsetG;

  const apparentReadingG = Number((beam100G + beam10G + beam1G).toFixed(2));
  const netDiffG = apparentReadingG + zeroOffsetG - panMassG;
  const isBalanced = Math.abs(netDiffG) <= BALANCE_TOLERANCE_G;
  const isZeroCalibrated = Math.abs(zeroOffsetG) <= BALANCE_TOLERANCE_G;

  const normalized = Math.tanh(netDiffG / 8);
  const pointerAngleDeg = Number((normalized * MAX_POINTER_ANGLE_DEG).toFixed(2));

  return {
    netDiffG: Number(netDiffG.toFixed(3)),
    pointerAngleDeg,
    isBalanced,
    isZeroCalibrated,
    apparentReadingG,
    trueMassG: Number(panMassG.toFixed(2)),
    readingState: physicalValue(apparentReadingG, { unit: 'g', precision: 1 }),
  };
}

// ==================== 6. SpringScale（彈簧秤） ====================

export type ForceUnit = 'gw' | 'N';

export interface SpringScaleInput {
  /** 懸掛負載（以克重 gw 等效質量表示） */
  loadGw: number;
  /** 最大量程 (gw)，預設 500 gw */
  maxLoadGw?: number;
  /** 重力加速度 (m/s²)，預設 9.8 */
  gravity?: number;
  /** 顯示單位 */
  unit?: ForceUnit;
}

export interface SpringScaleResult {
  loadGw: number;
  forceNewtons: number;
  extensionRatio: number;
  isOverloaded: boolean;
  readingState: PhysicalState<number>;
}

export function computeSpringScaleState(input: SpringScaleInput): SpringScaleResult {
  const maxLoadGw = input.maxLoadGw ?? 500;
  const gravity = input.gravity ?? 9.8;
  const unit = input.unit ?? 'gw';

  if (!Number.isFinite(input.loadGw) || input.loadGw < 0) {
    return {
      loadGw: input.loadGw,
      forceNewtons: 0,
      extensionRatio: 0,
      isOverloaded: false,
      readingState: physicalInvalid('拉力不可為負值'),
    };
  }

  const forceNewtons = (input.loadGw / 1000) * gravity;

  if (input.loadGw > maxLoadGw) {
    return {
      loadGw: input.loadGw,
      forceNewtons,
      extensionRatio: 1,
      isOverloaded: true,
      readingState: physicalUnmodeled(`超出彈性量程 (>${maxLoadGw} gw)`),
    };
  }

  const extensionRatio = maxLoadGw > 0 ? input.loadGw / maxLoadGw : 0;
  const readingState =
    unit === 'gw'
      ? physicalValue(input.loadGw, { unit: 'gw', precision: 1 })
      : physicalValue(forceNewtons, { unit: 'N', precision: 2 });

  return {
    loadGw: input.loadGw,
    forceNewtons: Number(forceNewtons.toFixed(4)),
    extensionRatio: Math.min(1, Math.max(0, extensionRatio)),
    isOverloaded: false,
    readingState,
  };
}
