/**
 * M05 熱學、比熱與熱傳播實驗室純物理模型（零 React / DOM 依賴）
 * 嚴格遵守物理模型與視圖分離原則：
 * 1. 常見物質比熱資料庫（水、甘油、沙拉油、鋁、銅、未知液體 X）
 * 2. 簡易液體溫度計熱脹冷縮與攝氏／華氏／克氏溫標換算
 * 3. 等熱源加熱模型 H = P·t = m·s·ΔT（雙杯同步加熱、斜率 ΔT/t 與斜率比反推比熱）
 * 4. 冷熱混合熱平衡模型（絕熱理想杯嚴格滿足 Q放 = Q吸；散熱真實杯向室溫牛頓冷卻並計算散失熱量）
 * 5. 水的三態加熱相變曲線模型（-20°C 冰 → 0°C 熔化潛熱 80 cal/g → 0–100°C 水 → 100°C 汽化潛熱 540 cal/g → 120°C 水蒸氣）
 * 6. 熱傳播三方式（傳導金屬棒溫度梯度、對流循環、輻射黑白亮面吸放熱速率）純計算函式
 */
import {
  celsiusToFahrenheit,
  celsiusToKelvin,
  computeThermometerState,
  fahrenheitToCelsius,
  type TemperatureUnit,
} from '../../engines/instrumentMath';
import {
  physicalInvalid,
  physicalPausedCondition,
  physicalValue,
  type PhysicalState,
} from '../../types/simulation';

export const ABSOLUTE_ZERO_C = -273.15;
export const KELVIN_OFFSET = 273.15;
export const DEFAULT_AMBIENT_TEMP_C = 25;
export const ICE_SPECIFIC_HEAT_CAL_G_C = 0.5;
export const WATER_SPECIFIC_HEAT_CAL_G_C = 1.0;
export const STEAM_SPECIFIC_HEAT_CAL_G_C = 0.5;
export const WATER_FUSION_LATENT_HEAT_CAL_G = 80;
export const WATER_VAPORIZATION_LATENT_HEAT_CAL_G = 540;

const EPSILON = 1e-9;

export { celsiusToFahrenheit, celsiusToKelvin, fahrenheitToCelsius };
export type { TemperatureUnit };

// ==================== 1. 常見物質比熱資料庫 ====================

export type M05SubstanceId =
  | 'water'
  | 'glycerol'
  | 'salad_oil'
  | 'aluminum'
  | 'copper'
  | 'unknown_x';

export type SubstancePhase = 'liquid' | 'solid';

export interface M05SubstancePreset {
  id: M05SubstanceId;
  name: string;
  phase: SubstancePhase;
  /** 比熱 s (cal / (g·°C)) */
  specificHeatCalPerGC: number;
  /** 密度 (g/cm³)，用於視覺體積參考 */
  densityGCm3: number;
  /** 常壓參考沸點 (°C) */
  boilingPointC: number;
  /** 常壓參考熔點／凝固點 (°C) */
  freezingPointC: number;
  isUnknown: boolean;
  liquidFillHex: string;
  accentHex: string;
  description: string;
}

export const M05_SUBSTANCES: readonly M05SubstancePreset[] = [
  {
    id: 'water',
    name: '純水',
    phase: 'liquid',
    specificHeatCalPerGC: 1.0,
    densityGCm3: 1.0,
    boilingPointC: 100,
    freezingPointC: 0,
    isUnknown: false,
    liquidFillHex: '#bae6fd',
    accentHex: '#0284c7',
    description: '比熱高達 1.00 cal/(g·°C)，吸放相同熱量時溫度變化最慢。',
  },
  {
    id: 'glycerol',
    name: '甘油',
    phase: 'liquid',
    specificHeatCalPerGC: 0.58,
    densityGCm3: 1.26,
    boilingPointC: 290,
    freezingPointC: 18,
    isUnknown: false,
    liquidFillHex: '#ccfbf1',
    accentHex: '#0f766e',
    description: '黏稠無色液體，比熱約 0.58 cal/(g·°C)，等熱源下升溫明顯快於水。',
  },
  {
    id: 'salad_oil',
    name: '沙拉油',
    phase: 'liquid',
    specificHeatCalPerGC: 0.47,
    densityGCm3: 0.92,
    boilingPointC: 230,
    freezingPointC: -10,
    isUnknown: false,
    liquidFillHex: '#fef08a',
    accentHex: '#ca8a04',
    description: '食用油比熱約 0.47 cal/(g·°C)，小於水的一半，加熱升溫十分迅速。',
  },
  {
    id: 'aluminum',
    name: '鋁塊',
    phase: 'solid',
    specificHeatCalPerGC: 0.22,
    densityGCm3: 2.7,
    boilingPointC: 2470,
    freezingPointC: 660,
    isUnknown: false,
    liquidFillHex: '#cbd5e1',
    accentHex: '#475569',
    description: '輕質銀白金屬，比熱 0.22 cal/(g·°C)，較銅更耐升溫。',
  },
  {
    id: 'copper',
    name: '銅塊',
    phase: 'solid',
    specificHeatCalPerGC: 0.09,
    densityGCm3: 8.9,
    boilingPointC: 2562,
    freezingPointC: 1085,
    isUnknown: false,
    liquidFillHex: '#fdba74',
    accentHex: '#b45309',
    description: '紅銅比熱僅 0.09 cal/(g·°C)，投入冷水中降溫幅度大但對水升溫貢獻有限。',
  },
  {
    id: 'unknown_x',
    name: '未知液體 X',
    phase: 'liquid',
    specificHeatCalPerGC: 0.5,
    densityGCm3: 0.85,
    boilingPointC: 160,
    freezingPointC: -5,
    isUnknown: true,
    liquidFillHex: '#e9d5ff',
    accentHex: '#7c3aed',
    description: '未知澄清液體樣本，請透過等熱源雙杯斜率比反推其真實比熱。',
  },
] as const;

export const M05_LIQUID_SUBSTANCES: readonly M05SubstancePreset[] = M05_SUBSTANCES.filter(
  (item) => item.phase === 'liquid',
);

export function getM05SubstanceById(id: M05SubstanceId): M05SubstancePreset {
  const found = M05_SUBSTANCES.find((item) => item.id === id);
  if (!found) {
    throw new Error(`Unknown M05 substance id: ${id}`);
  }
  return found;
}

// ==================== 2. 簡易液體溫度計熱脹冷縮模型 ====================

export interface LiquidThermometerInput {
  tempC: number;
  minC?: number;
  maxC?: number;
  unit?: TemperatureUnit;
  /** 0°C 冰水混合物基準液柱高度 (mm)，預設 20 mm */
  zeroMarkMm?: number;
  /** 100°C 沸水基準液柱高度 (mm)，預設 120 mm */
  hundredMarkMm?: number;
}

export interface LiquidThermometerExpansionResult {
  tempC: number;
  tempF: number;
  tempK: number;
  /** 依 0°C 與 100°C 兩定點線性膨脹推算之毛細管液柱高度 (mm) */
  columnHeightMm: number;
  /** 相對 0°C 基準線之膨脹／收縮長度 (mm) */
  expansionFromZeroMm: number;
  /** 0–1 視覺管柱比例 */
  columnRatio: number;
  isOutOfScale: boolean;
  displayState: PhysicalState<number>;
  kelvinState: PhysicalState<number>;
  calibrationNote: string;
}

/**
 * 計算簡易液體溫度計隨溫度變化的熱脹冷縮液柱高度與溫標讀數
 */
export function computeLiquidThermometerExpansion(
  input: LiquidThermometerInput,
): LiquidThermometerExpansionResult {
  const minC = input.minC ?? -20;
  const maxC = input.maxC ?? 120;
  const unit = input.unit ?? 'C';
  const zeroMarkMm = input.zeroMarkMm ?? 20;
  const hundredMarkMm = input.hundredMarkMm ?? 120;

  if (
    !Number.isFinite(input.tempC) ||
    !Number.isFinite(minC) ||
    !Number.isFinite(maxC) ||
    minC >= maxC ||
    input.tempC < ABSOLUTE_ZERO_C
  ) {
    return {
      tempC: input.tempC,
      tempF: Number.NaN,
      tempK: Number.NaN,
      columnHeightMm: 0,
      expansionFromZeroMm: 0,
      columnRatio: 0,
      isOutOfScale: true,
      displayState: physicalInvalid('溫度不可低於絕對零度 (-273.15 °C)'),
      kelvinState: physicalInvalid('溫度不可低於絕對零度 (0 K)'),
      calibrationNote: '溫度輸入無效',
    };
  }

  const baseState = computeThermometerState(input.tempC, { minC, maxC, unit });
  const tempF = celsiusToFahrenheit(input.tempC);
  const tempK = celsiusToKelvin(input.tempC);
  const mmPerDegC = (hundredMarkMm - zeroMarkMm) / 100;
  const expansionFromZeroMm = input.tempC * mmPerDegC;
  const columnHeightMm = zeroMarkMm + expansionFromZeroMm;

  return {
    tempC: input.tempC,
    tempF,
    tempK,
    columnHeightMm,
    expansionFromZeroMm,
    columnRatio: baseState.columnRatio,
    isOutOfScale: baseState.isOutOfRange,
    displayState: baseState.displayState,
    kelvinState: physicalValue(tempK, { unit: 'K', precision: 2 }),
    calibrationNote: `每升溫 1 °C 液柱上升 ${mmPerDegC.toFixed(2)} mm（0 °C ↔ 32 °F，100 °C ↔ 212 °F）`,
  };
}

// ==================== 3. 等熱源加熱與比熱計算 (H = P·t = m·s·ΔT) ====================

export interface SpecificHeatHeatingInput {
  /** 物質質量 (g)，須 > 0 */
  massG: number;
  /** 比熱 s (cal/(g·°C))，須 > 0 */
  specificHeatCalPerGC: number;
  /** 初始溫度 (°C)，須 >= -273.15 */
  initialTempC: number;
  /** 穩定熱源功率 P (cal/s)，須 >= 0 */
  powerCalPerSec: number;
  /** 加熱時間 t (s)，須 >= 0 */
  elapsedTimeSec: number;
}

export interface SpecificHeatHeatingResult {
  massG: number;
  specificHeatCalPerGC: number;
  initialTempC: number;
  powerCalPerSec: number;
  elapsedTimeSec: number;
  /** 總吸收熱量 H = P · t (cal) */
  absorbedHeatCal: number;
  /** 溫度變化量 ΔT = H / (m · s) (°C) */
  deltaTC: number;
  /** 末溫 T = T0 + ΔT (°C) */
  finalTempC: number;
  /** T-t 圖升溫斜率 ΔT / Δt = P / (m · s) (°C/s) */
  heatingSlopeCPerSec: number;
  /** 熱容量 C = m · s (cal/°C) */
  heatCapacityCalPerC: number;
  tempState: PhysicalState<number>;
  deltaTState: PhysicalState<number>;
  heatState: PhysicalState<number>;
  slopeState: PhysicalState<number>;
}

/**
 * 單杯等熱源線性加熱模型：嚴格遵守 H = P·t = m·s·ΔT
 */
export function computeSpecificHeatHeating(
  input: SpecificHeatHeatingInput,
): SpecificHeatHeatingResult {
  const {
    massG,
    specificHeatCalPerGC,
    initialTempC,
    powerCalPerSec,
    elapsedTimeSec,
  } = input;

  if (
    !Number.isFinite(massG) ||
    !Number.isFinite(specificHeatCalPerGC) ||
    !Number.isFinite(initialTempC) ||
    !Number.isFinite(powerCalPerSec) ||
    !Number.isFinite(elapsedTimeSec) ||
    massG <= 0 ||
    specificHeatCalPerGC <= 0 ||
    powerCalPerSec < 0 ||
    elapsedTimeSec < 0 ||
    initialTempC < ABSOLUTE_ZERO_C
  ) {
    const reason =
      !Number.isFinite(initialTempC) || initialTempC < ABSOLUTE_ZERO_C
        ? '初始溫度不可低於絕對零度 (-273.15 °C)'
        : '質量與比熱須為正數，且熱源功率與時間不可為負值';
    return {
      massG,
      specificHeatCalPerGC,
      initialTempC,
      powerCalPerSec,
      elapsedTimeSec,
      absorbedHeatCal: 0,
      deltaTC: 0,
      finalTempC: initialTempC,
      heatingSlopeCPerSec: 0,
      heatCapacityCalPerC: 0,
      tempState: physicalInvalid(reason),
      deltaTState: physicalInvalid(reason),
      heatState: physicalInvalid(reason),
      slopeState: physicalInvalid(reason),
    };
  }

  const heatCapacityCalPerC = massG * specificHeatCalPerGC;
  const absorbedHeatCal = powerCalPerSec * elapsedTimeSec;
  const heatingSlopeCPerSec = powerCalPerSec / heatCapacityCalPerC;
  const deltaTC = absorbedHeatCal / heatCapacityCalPerC;
  const finalTempC = initialTempC + deltaTC;

  return {
    massG,
    specificHeatCalPerGC,
    initialTempC,
    powerCalPerSec,
    elapsedTimeSec,
    absorbedHeatCal,
    deltaTC,
    finalTempC,
    heatingSlopeCPerSec,
    heatCapacityCalPerC,
    tempState: physicalValue(finalTempC, { unit: '°C', precision: 2 }),
    deltaTState: physicalValue(deltaTC, { unit: '°C', precision: 2 }),
    heatState: physicalValue(absorbedHeatCal, { unit: 'cal', precision: 1 }),
    slopeState:
      powerCalPerSec <= EPSILON
        ? physicalPausedCondition('熱源功率為 0 cal/s，尚未開始加熱')
        : physicalValue(heatingSlopeCPerSec, { unit: '°C/s', precision: 3 }),
  };
}

export interface DualBeakerConfig {
  substanceId: M05SubstanceId;
  massG: number;
  initialTempC: number;
}

export interface DualBeakerHeatingInput {
  cupA: DualBeakerConfig;
  cupB: DualBeakerConfig;
  powerCalPerSec: number;
  elapsedTimeSec: number;
}

export interface DualBeakerHeatingResult {
  cupA: SpecificHeatHeatingResult & { preset: M05SubstancePreset };
  cupB: SpecificHeatHeatingResult & { preset: M05SubstancePreset };
  /** 兩杯升溫斜率比 slopeA / slopeB；若未加熱則為 null */
  slopeRatioAToB: number | null;
  /** 由已知甲杯比熱與雙杯斜率比反推之乙杯比熱 sB = sA · (mA / mB) · (slopeA / slopeB) */
  inferredSpecificHeatB: PhysicalState<number>;
}

/**
 * 雙杯等熱源同步對照加熱（如等質量水 vs 甘油），並支援由斜率比反推未知物質比熱
 */
export function compareDualBeakerHeating(
  input: DualBeakerHeatingInput,
): DualBeakerHeatingResult {
  const presetA = getM05SubstanceById(input.cupA.substanceId);
  const presetB = getM05SubstanceById(input.cupB.substanceId);

  const resA = computeSpecificHeatHeating({
    massG: input.cupA.massG,
    specificHeatCalPerGC: presetA.specificHeatCalPerGC,
    initialTempC: input.cupA.initialTempC,
    powerCalPerSec: input.powerCalPerSec,
    elapsedTimeSec: input.elapsedTimeSec,
  });

  const resB = computeSpecificHeatHeating({
    massG: input.cupB.massG,
    specificHeatCalPerGC: presetB.specificHeatCalPerGC,
    initialTempC: input.cupB.initialTempC,
    powerCalPerSec: input.powerCalPerSec,
    elapsedTimeSec: input.elapsedTimeSec,
  });

  const inferredSpecificHeatB = inferSpecificHeatFromSlopeRatio({
    referenceMassG: input.cupA.massG,
    referenceSpecificHeat: presetA.specificHeatCalPerGC,
    referenceSlopeCPerSec: resA.heatingSlopeCPerSec,
    targetMassG: input.cupB.massG,
    targetSlopeCPerSec: resB.heatingSlopeCPerSec,
  });

  const slopeRatioAToB =
    resA.tempState.kind === 'value' &&
    resB.tempState.kind === 'value' &&
    resB.heatingSlopeCPerSec > EPSILON
      ? resA.heatingSlopeCPerSec / resB.heatingSlopeCPerSec
      : null;

  return {
    cupA: { ...resA, preset: presetA },
    cupB: { ...resB, preset: presetB },
    slopeRatioAToB,
    inferredSpecificHeatB,
  };
}

export interface SlopeRatioInferenceInput {
  referenceMassG: number;
  referenceSpecificHeat: number;
  referenceSlopeCPerSec: number;
  targetMassG: number;
  targetSlopeCPerSec: number;
}

/**
 * 依據相同熱源條件 m1·s1·slope1 = m2·s2·slope2 反推未知物質比熱 s2
 */
export function inferSpecificHeatFromSlopeRatio(
  input: SlopeRatioInferenceInput,
): PhysicalState<number> {
  const {
    referenceMassG,
    referenceSpecificHeat,
    referenceSlopeCPerSec,
    targetMassG,
    targetSlopeCPerSec,
  } = input;

  if (
    !Number.isFinite(referenceMassG) ||
    !Number.isFinite(referenceSpecificHeat) ||
    !Number.isFinite(referenceSlopeCPerSec) ||
    !Number.isFinite(targetMassG) ||
    !Number.isFinite(targetSlopeCPerSec) ||
    referenceMassG <= 0 ||
    referenceSpecificHeat <= 0 ||
    targetMassG <= 0 ||
    referenceSlopeCPerSec < 0 ||
    targetSlopeCPerSec < 0
  ) {
    return physicalInvalid('反推比熱之質量、比熱與斜率參數不合法');
  }

  if (referenceSlopeCPerSec <= EPSILON || targetSlopeCPerSec <= EPSILON) {
    return physicalPausedCondition('需開啟穩定熱源使雙杯產生有效升溫斜率');
  }

  const inferred =
    referenceSpecificHeat *
    (referenceMassG / targetMassG) *
    (referenceSlopeCPerSec / targetSlopeCPerSec);
  return physicalValue(inferred, { unit: 'cal/(g·°C)', precision: 3 });
}

// ==================== 4. 冷熱混合與熱平衡模型（絕熱理想杯 vs 散熱真實杯） ====================

export interface ThermalBodyInput {
  label?: string;
  massG: number;
  specificHeatCalPerGC: number;
  tempC: number;
}

export interface AdiabaticEquilibriumResult {
  equilibriumTempC: number;
  heatCapacity1CalPerC: number;
  heatCapacity2CalPerC: number;
  /** 高溫體放出的總熱量 (>= 0 cal) */
  heatReleasedCal: number;
  /** 低溫體吸收的總熱量 (>= 0 cal) */
  heatAbsorbedCal: number;
  /** 物體 1 的淨熱量變化 C1·(Teq - T1)，正為吸熱、負為放熱 */
  body1HeatDeltaCal: number;
  /** 物體 2 的淨熱量變化 C2·(Teq - T2)，正為吸熱、負為放熱 */
  body2HeatDeltaCal: number;
  /** 能量守恆殘差 |Q放 - Q吸| (cal) */
  energyResidualCal: number;
  equilibriumState: PhysicalState<number>;
  heatExchangeState: PhysicalState<number>;
}

/**
 * 絕熱理想杯熱平衡解析解：嚴格滿足 m1·s1·(T1 - Teq) = m2·s2·(Teq - T2)
 * 且具嚴格物理對稱性：交換 body1 與 body2 所得平衡末溫與吸放熱量完全一致。
 */
export function computeAdiabaticThermalEquilibrium(
  body1: ThermalBodyInput,
  body2: ThermalBodyInput,
): AdiabaticEquilibriumResult {
  if (
    !Number.isFinite(body1.massG) ||
    !Number.isFinite(body1.specificHeatCalPerGC) ||
    !Number.isFinite(body1.tempC) ||
    !Number.isFinite(body2.massG) ||
    !Number.isFinite(body2.specificHeatCalPerGC) ||
    !Number.isFinite(body2.tempC) ||
    body1.massG <= 0 ||
    body1.specificHeatCalPerGC <= 0 ||
    body2.massG <= 0 ||
    body2.specificHeatCalPerGC <= 0 ||
    body1.tempC < ABSOLUTE_ZERO_C ||
    body2.tempC < ABSOLUTE_ZERO_C
  ) {
    const reason =
      !Number.isFinite(body1.tempC) ||
      !Number.isFinite(body2.tempC) ||
      body1.tempC < ABSOLUTE_ZERO_C ||
      body2.tempC < ABSOLUTE_ZERO_C
        ? '物體溫度不可低於絕對零度 (-273.15 °C)'
        : '兩混合體之質量與比熱皆須大於 0';
    return {
      equilibriumTempC: Number.NaN,
      heatCapacity1CalPerC: 0,
      heatCapacity2CalPerC: 0,
      heatReleasedCal: 0,
      heatAbsorbedCal: 0,
      body1HeatDeltaCal: 0,
      body2HeatDeltaCal: 0,
      energyResidualCal: 0,
      equilibriumState: physicalInvalid(reason),
      heatExchangeState: physicalInvalid(reason),
    };
  }

  const c1 = body1.massG * body1.specificHeatCalPerGC;
  const c2 = body2.massG * body2.specificHeatCalPerGC;
  const totalC = c1 + c2;
  const equilibriumTempC = (c1 * body1.tempC + c2 * body2.tempC) / totalC;

  const body1HeatDeltaCal = c1 * (equilibriumTempC - body1.tempC);
  const body2HeatDeltaCal = c2 * (equilibriumTempC - body2.tempC);

  const heatReleasedCal =
    body1.tempC >= body2.tempC
      ? c1 * (body1.tempC - equilibriumTempC)
      : c2 * (body2.tempC - equilibriumTempC);
  const heatAbsorbedCal =
    body1.tempC >= body2.tempC
      ? c2 * (equilibriumTempC - body2.tempC)
      : c1 * (equilibriumTempC - body1.tempC);

  const energyResidualCal = Math.abs(heatReleasedCal - heatAbsorbedCal);

  return {
    equilibriumTempC,
    heatCapacity1CalPerC: c1,
    heatCapacity2CalPerC: c2,
    heatReleasedCal,
    heatAbsorbedCal,
    body1HeatDeltaCal,
    body2HeatDeltaCal,
    energyResidualCal,
    equilibriumState: physicalValue(equilibriumTempC, { unit: '°C', precision: 2 }),
    heatExchangeState: physicalValue(heatAbsorbedCal, { unit: 'cal', precision: 1 }),
  };
}

export type CalorimeterCupMode = 'adiabatic' | 'heat_loss';

export interface ThermalEquilibriumSimConfig {
  body1: ThermalBodyInput;
  body2: ThermalBodyInput;
  cupMode: CalorimeterCupMode;
  /** 室溫環境溫度 (°C)，預設 25°C */
  ambientTempC?: number;
  /** 兩物體內部熱交換傳導係數 (cal/(s·°C))，預設 18 */
  mixingConductanceCalPerSecC?: number;
  /** 散熱真實杯向室溫牛頓冷卻常數 (1/s)，絕熱模式下強制為 0；真實模式下預設 0.025 */
  coolingRatePerSec?: number;
}

export interface ThermalEquilibriumSimState {
  body1Initial: ThermalBodyInput;
  body2Initial: ThermalBodyInput;
  cupMode: CalorimeterCupMode;
  ambientTempC: number;
  mixingConductanceCalPerSecC: number;
  coolingRatePerSec: number;
  elapsedTimeSec: number;
  /** 當前時刻物體 1 溫度 (°C) */
  temp1C: number;
  /** 當前時刻物體 2 溫度 (°C) */
  temp2C: number;
  /** 熱容加權即時平均溫度 (°C) */
  meanMixtureTempC: number;
  /** 若完全絕熱時應達到的理論平衡溫度 (°C) */
  adiabaticEquilibriumTempC: number;
  /** 物體 1 累積熱量變化 C1·(T1(t) - T1(0)) */
  body1HeatChangeCal: number;
  /** 物體 2 累積熱量變化 C2·(T2(t) - T2(0)) */
  body2HeatChangeCal: number;
  /** 高溫體截至目前累積放出的熱量 (cal) */
  warmerHeatReleasedCal: number;
  /** 低溫體截至目前累積吸收的熱量 (cal) */
  coolerHeatAbsorbedCal: number;
  /** 散熱真實杯散失至室溫環境的累積熱量 (cal)；絕熱杯恆為 0；若混合液低於室溫則為負值（向室溫吸熱） */
  heatLossToAmbientCal: number;
  /** 總能量帳本殘差 |ΔE1 + ΔE2 + Q散失| */
  energyConservationResidualCal: number;
  /** 兩物體溫差是否已小於 0.1°C（達成內部熱平衡） */
  isThermalEquilibriumReached: boolean;
  /** 真實散熱杯是否已近似冷卻至室溫 */
  isAmbientEquilibriumReached: boolean;
  validityState: PhysicalState<number>;
}

function evaluateThermalEquilibriumAtTime(
  base: ThermalEquilibriumSimState,
  nextTimeSec: number,
): ThermalEquilibriumSimState {
  const c1 = base.body1Initial.massG * base.body1Initial.specificHeatCalPerGC;
  const c2 = base.body2Initial.massG * base.body2Initial.specificHeatCalPerGC;
  const totalC = c1 + c2;
  const kLoss = base.cupMode === 'heat_loss' ? base.coolingRatePerSec : 0;

  // 兩物體溫差指數衰減率與熱容加權平均溫度向室溫牛頓冷卻解析解
  const lambdaDiff =
    base.mixingConductanceCalPerSecC * (1 / c1 + 1 / c2) + kLoss;
  const initialDiff = base.body1Initial.tempC - base.body2Initial.tempC;
  const diffAtT = initialDiff * Math.exp(-lambdaDiff * nextTimeSec);

  const meanAtT =
    base.ambientTempC +
    (base.adiabaticEquilibriumTempC - base.ambientTempC) *
      Math.exp(-kLoss * nextTimeSec);

  const temp1C = meanAtT + (c2 / totalC) * diffAtT;
  const temp2C = meanAtT - (c1 / totalC) * diffAtT;

  const body1HeatChangeCal = c1 * (temp1C - base.body1Initial.tempC);
  const body2HeatChangeCal = c2 * (temp2C - base.body2Initial.tempC);
  const heatLossToAmbientCal =
    kLoss === 0 ? 0 : totalC * (base.adiabaticEquilibriumTempC - meanAtT);

  const body1IsWarmer = base.body1Initial.tempC >= base.body2Initial.tempC;
  const warmerHeatReleasedCal = body1IsWarmer
    ? c1 * (base.body1Initial.tempC - temp1C)
    : c2 * (base.body2Initial.tempC - temp2C);
  const coolerHeatAbsorbedCal = body1IsWarmer
    ? c2 * (temp2C - base.body2Initial.tempC)
    : c1 * (temp1C - base.body1Initial.tempC);

  const energyConservationResidualCal = Math.abs(
    body1HeatChangeCal + body2HeatChangeCal + heatLossToAmbientCal,
  );

  return {
    ...base,
    elapsedTimeSec: nextTimeSec,
    temp1C,
    temp2C,
    meanMixtureTempC: meanAtT,
    body1HeatChangeCal,
    body2HeatChangeCal,
    warmerHeatReleasedCal,
    coolerHeatAbsorbedCal,
    heatLossToAmbientCal,
    energyConservationResidualCal,
    isThermalEquilibriumReached: Math.abs(temp1C - temp2C) <= 0.1,
    isAmbientEquilibriumReached: Math.abs(meanAtT - base.ambientTempC) <= 0.2,
    validityState: physicalValue(meanAtT, { unit: '°C', precision: 2 }),
  };
}

/**
 * 建立冷熱混合熱平衡時間演化模擬初始狀態 (t = 0)
 */
export function createThermalEquilibriumState(
  config: ThermalEquilibriumSimConfig,
): ThermalEquilibriumSimState {
  const ambientTempC = config.ambientTempC ?? DEFAULT_AMBIENT_TEMP_C;
  const mixingConductanceCalPerSecC = config.mixingConductanceCalPerSecC ?? 18;
  const coolingRatePerSec =
    config.cupMode === 'heat_loss' ? (config.coolingRatePerSec ?? 0.025) : 0;

  const eq = computeAdiabaticThermalEquilibrium(config.body1, config.body2);
  if (
    eq.equilibriumState.kind === 'invalid' ||
    !Number.isFinite(ambientTempC) ||
    ambientTempC < ABSOLUTE_ZERO_C ||
    !Number.isFinite(mixingConductanceCalPerSecC) ||
    mixingConductanceCalPerSecC <= 0 ||
    !Number.isFinite(coolingRatePerSec) ||
    coolingRatePerSec < 0
  ) {
    const reason =
      eq.equilibriumState.kind === 'invalid'
        ? eq.equilibriumState.reason
        : ambientTempC < ABSOLUTE_ZERO_C
          ? '環境室溫不可低於絕對零度 (-273.15 °C)'
          : '熱傳導與冷卻速率參數無效';
    return {
      body1Initial: { ...config.body1 },
      body2Initial: { ...config.body2 },
      cupMode: config.cupMode,
      ambientTempC,
      mixingConductanceCalPerSecC,
      coolingRatePerSec,
      elapsedTimeSec: 0,
      temp1C: config.body1.tempC,
      temp2C: config.body2.tempC,
      meanMixtureTempC: config.body1.tempC,
      adiabaticEquilibriumTempC: Number.NaN,
      body1HeatChangeCal: 0,
      body2HeatChangeCal: 0,
      warmerHeatReleasedCal: 0,
      coolerHeatAbsorbedCal: 0,
      heatLossToAmbientCal: 0,
      energyConservationResidualCal: 0,
      isThermalEquilibriumReached: false,
      isAmbientEquilibriumReached: false,
      validityState: physicalInvalid(reason),
    };
  }

  const base: ThermalEquilibriumSimState = {
    body1Initial: { ...config.body1 },
    body2Initial: { ...config.body2 },
    cupMode: config.cupMode,
    ambientTempC,
    mixingConductanceCalPerSecC,
    coolingRatePerSec,
    elapsedTimeSec: 0,
    temp1C: config.body1.tempC,
    temp2C: config.body2.tempC,
    meanMixtureTempC: eq.equilibriumTempC,
    adiabaticEquilibriumTempC: eq.equilibriumTempC,
    body1HeatChangeCal: 0,
    body2HeatChangeCal: 0,
    warmerHeatReleasedCal: 0,
    coolerHeatAbsorbedCal: 0,
    heatLossToAmbientCal: 0,
    energyConservationResidualCal: 0,
    isThermalEquilibriumReached:
      Math.abs(config.body1.tempC - config.body2.tempC) <= 0.1,
    isAmbientEquilibriumReached:
      Math.abs(eq.equilibriumTempC - ambientTempC) <= 0.2,
    validityState: physicalValue(eq.equilibriumTempC, { unit: '°C', precision: 2 }),
  };

  return evaluateThermalEquilibriumAtTime(base, 0);
}

/**
 * 推進冷熱混合模擬時間 dtSec (秒)
 */
export function stepThermalEquilibriumState(
  state: ThermalEquilibriumSimState,
  dtSec: number,
): ThermalEquilibriumSimState {
  if (state.validityState.kind === 'invalid') {
    return state;
  }
  if (!Number.isFinite(dtSec) || dtSec < 0) {
    return {
      ...state,
      validityState: physicalInvalid('模擬時間步長不可為負數或無效值'),
    };
  }
  if (dtSec === 0) {
    return state;
  }
  return evaluateThermalEquilibriumAtTime(state, state.elapsedTimeSec + dtSec);
}

// ==================== 5. 水的三態加熱相變曲線模型 (供 T15 子實驗 3 復用) ====================

export type WaterPhaseStage =
  | 'solid_ice'
  | 'melting_plateau'
  | 'liquid_water'
  | 'boiling_plateau'
  | 'steam_gas';

export interface WaterPhaseHeatingInput {
  /** 水／冰樣本總質量 (g)，須 > 0 */
  massG: number;
  /** 累積供應總熱量 H (cal)，須 >= 0 */
  heatAddedCal: number;
  /** 起始溫度 (°C)，預設 -20°C */
  initialTempC?: number;
  /** 恰於 0°C 或 100°C 起點時之初始相態 */
  initialBoundaryPhase?: 'solid' | 'liquid' | 'gas';
}

export interface WaterPhaseHeatingResult {
  massG: number;
  initialTempC: number;
  heatAddedCal: number;
  tempC: number;
  phase: WaterPhaseStage;
  phaseLabelZh: string;
  solidFraction: number;
  liquidFraction: number;
  gasFraction: number;
  isLatentHeatPlateau: boolean;
  /** 自 initialTempC 出發之各段熱量門檻 (cal) */
  segmentThresholdsCal: {
    startMeltCal: number;
    endMeltCal: number;
    startBoilCal: number;
    endBoilCal: number;
    reach120Cal: number;
  };
  tempState: PhysicalState<number>;
}

const PHASE_LABELS_ZH: Record<WaterPhaseStage, string> = {
  solid_ice: '固態（冰）',
  melting_plateau: '固液共存（0 °C 熔化潛熱平台）',
  liquid_water: '液態（水）',
  boiling_plateau: '液氣共存（100 °C 汽化潛熱平台）',
  steam_gas: '氣態（水蒸氣）',
};

function computeInitialSpecificEnthalpyCalPerG(
  initialTempC: number,
  boundaryPhase: 'solid' | 'liquid' | 'gas' | undefined,
): number {
  if (initialTempC < 0) {
    return ICE_SPECIFIC_HEAT_CAL_G_C * initialTempC;
  }
  if (initialTempC === 0) {
    return boundaryPhase === 'liquid' ? WATER_FUSION_LATENT_HEAT_CAL_G : 0;
  }
  if (initialTempC < 100) {
    return (
      WATER_FUSION_LATENT_HEAT_CAL_G +
      WATER_SPECIFIC_HEAT_CAL_G_C * initialTempC
    );
  }
  if (initialTempC === 100) {
    const liquidAt100 = WATER_FUSION_LATENT_HEAT_CAL_G + 100 * WATER_SPECIFIC_HEAT_CAL_G_C;
    return boundaryPhase === 'gas'
      ? liquidAt100 + WATER_VAPORIZATION_LATENT_HEAT_CAL_G
      : liquidAt100;
  }
  const steamAt100 =
    WATER_FUSION_LATENT_HEAT_CAL_G +
    100 * WATER_SPECIFIC_HEAT_CAL_G_C +
    WATER_VAPORIZATION_LATENT_HEAT_CAL_G;
  return steamAt100 + STEAM_SPECIFIC_HEAT_CAL_G_C * (initialTempC - 100);
}

/**
 * 水的三態加熱與潛熱相變模型：
 * 涵蓋 -20°C 冰升溫 (s=0.5) → 0°C 熔化潛熱 80 cal/g 平台 → 0–100°C 液態水 (s=1.0)
 * → 100°C 汽化潛熱 540 cal/g 平台 → 120°C 以上水蒸氣 (s=0.5)。
 */
export function evaluateWaterPhaseHeating(
  input: WaterPhaseHeatingInput,
): WaterPhaseHeatingResult {
  const initialTempC = input.initialTempC ?? -20;
  const { massG, heatAddedCal } = input;

  if (
    !Number.isFinite(massG) ||
    !Number.isFinite(heatAddedCal) ||
    !Number.isFinite(initialTempC) ||
    massG <= 0 ||
    heatAddedCal < 0 ||
    initialTempC < ABSOLUTE_ZERO_C
  ) {
    const reason =
      !Number.isFinite(initialTempC) || initialTempC < ABSOLUTE_ZERO_C
        ? '起始溫度不可低於絕對零度 (-273.15 °C)'
        : '質量須大於 0 且供應熱量不可為負值';
    return {
      massG,
      initialTempC,
      heatAddedCal,
      tempC: Number.NaN,
      phase: 'solid_ice',
      phaseLabelZh: '輸入無效',
      solidFraction: 0,
      liquidFraction: 0,
      gasFraction: 0,
      isLatentHeatPlateau: false,
      segmentThresholdsCal: {
        startMeltCal: 0,
        endMeltCal: 0,
        startBoilCal: 0,
        endBoilCal: 0,
        reach120Cal: 0,
      },
      tempState: physicalInvalid(reason),
    };
  }

  const q0 = computeInitialSpecificEnthalpyCalPerG(
    initialTempC,
    input.initialBoundaryPhase,
  );
  const qEndMelt = WATER_FUSION_LATENT_HEAT_CAL_G; // 80
  const qStartBoil = qEndMelt + 100 * WATER_SPECIFIC_HEAT_CAL_G_C; // 180
  const qEndBoil = qStartBoil + WATER_VAPORIZATION_LATENT_HEAT_CAL_G; // 720
  const q120 = qEndBoil + 20 * STEAM_SPECIFIC_HEAT_CAL_G_C; // 730

  const segmentThresholdsCal = {
    startMeltCal: Math.max(0, (0 - q0) * massG),
    endMeltCal: Math.max(0, (qEndMelt - q0) * massG),
    startBoilCal: Math.max(0, (qStartBoil - q0) * massG),
    endBoilCal: Math.max(0, (qEndBoil - q0) * massG),
    reach120Cal: Math.max(0, (q120 - q0) * massG),
  };

  const q = q0 + heatAddedCal / massG;

  let tempC = initialTempC;
  let phase: WaterPhaseStage = 'solid_ice';
  let solidFraction = 1;
  let liquidFraction = 0;
  let gasFraction = 0;
  let isLatentHeatPlateau = false;

  if (q < -EPSILON) {
    phase = 'solid_ice';
    tempC = q / ICE_SPECIFIC_HEAT_CAL_G_C;
    solidFraction = 1;
  } else if (q <= qEndMelt + EPSILON) {
    phase = 'melting_plateau';
    tempC = 0;
    const melted = Math.min(1, Math.max(0, q / WATER_FUSION_LATENT_HEAT_CAL_G));
    liquidFraction = melted;
    solidFraction = 1 - melted;
    isLatentHeatPlateau = true;
  } else if (q < qStartBoil - EPSILON) {
    phase = 'liquid_water';
    tempC = (q - qEndMelt) / WATER_SPECIFIC_HEAT_CAL_G_C;
    solidFraction = 0;
    liquidFraction = 1;
  } else if (q <= qEndBoil + EPSILON) {
    phase = 'boiling_plateau';
    tempC = 100;
    const vaporized = Math.min(
      1,
      Math.max(0, (q - qStartBoil) / WATER_VAPORIZATION_LATENT_HEAT_CAL_G),
    );
    gasFraction = vaporized;
    liquidFraction = 1 - vaporized;
    solidFraction = 0;
    isLatentHeatPlateau = true;
  } else {
    phase = 'steam_gas';
    tempC = 100 + (q - qEndBoil) / STEAM_SPECIFIC_HEAT_CAL_G_C;
    solidFraction = 0;
    liquidFraction = 0;
    gasFraction = 1;
  }

  return {
    massG,
    initialTempC,
    heatAddedCal,
    tempC,
    phase,
    phaseLabelZh: PHASE_LABELS_ZH[phase],
    solidFraction,
    liquidFraction,
    gasFraction,
    isLatentHeatPlateau,
    segmentThresholdsCal,
    tempState: physicalValue(tempC, { unit: '°C', precision: 2 }),
  };
}

export interface WaterHeatingCurvePoint {
  heatAddedCal: number;
  timeSec: number;
  tempC: number;
  phase: WaterPhaseStage;
  solidFraction: number;
  liquidFraction: number;
  gasFraction: number;
}

/**
 * 產生 -20°C 冰塊加熱至 120°C 水蒸氣之完整三態加熱曲線取樣點（含兩潛熱平台精確轉折點）
 */
export function sampleWaterHeatingCurve(options: {
  massG: number;
  powerCalPerSec: number;
  initialTempC?: number;
  targetMaxTempC?: number;
}): {
  points: WaterHeatingCurvePoint[];
  statusState: PhysicalState<number>;
} {
  const initialTempC = options.initialTempC ?? -20;
  const targetMaxTempC = options.targetMaxTempC ?? 120;
  const { massG, powerCalPerSec } = options;

  if (
    !Number.isFinite(massG) ||
    !Number.isFinite(powerCalPerSec) ||
    !Number.isFinite(initialTempC) ||
    !Number.isFinite(targetMaxTempC) ||
    massG <= 0 ||
    powerCalPerSec <= 0 ||
    initialTempC < ABSOLUTE_ZERO_C ||
    targetMaxTempC < initialTempC
  ) {
    return {
      points: [],
      statusState:
        powerCalPerSec === 0 && massG > 0 && initialTempC >= ABSOLUTE_ZERO_C
          ? physicalPausedCondition('熱源功率為 0 cal/s，無法繪製升溫相變曲線')
          : physicalInvalid('相變曲線參數無效'),
    };
  }

  const probe = evaluateWaterPhaseHeating({
    massG,
    heatAddedCal: 0,
    initialTempC,
  });
  const q0 = computeInitialSpecificEnthalpyCalPerG(initialTempC, undefined);
  const qTarget = computeInitialSpecificEnthalpyCalPerG(
    targetMaxTempC,
    targetMaxTempC === 100 ? 'gas' : undefined,
  );
  const maxHeatCal = Math.max(0, (qTarget - q0) * massG);

  const keyHeats = new Set<number>([0, maxHeatCal]);
  const { startMeltCal, endMeltCal, startBoilCal, endBoilCal } =
    probe.segmentThresholdsCal;

  for (const h of [startMeltCal, endMeltCal, startBoilCal, endBoilCal]) {
    if (h >= 0 && h <= maxHeatCal) {
      keyHeats.add(h);
    }
  }

  // 在液態升溫段與汽化平台內補點使曲線與時間線均勻
  const sampleSteps = 24;
  for (let i = 1; i < sampleSteps; i++) {
    keyHeats.add((maxHeatCal * i) / sampleSteps);
  }

  const sortedHeats = [...keyHeats].sort((a, b) => a - b);
  const points: WaterHeatingCurvePoint[] = sortedHeats.map((heatAddedCal) => {
    const res = evaluateWaterPhaseHeating({
      massG,
      heatAddedCal,
      initialTempC,
    });
    return {
      heatAddedCal,
      timeSec: heatAddedCal / powerCalPerSec,
      tempC: res.tempC,
      phase: res.phase,
      solidFraction: res.solidFraction,
      liquidFraction: res.liquidFraction,
      gasFraction: res.gasFraction,
    };
  });

  return {
    points,
    statusState: physicalValue(maxHeatCal / powerCalPerSec, {
      unit: 's',
      precision: 1,
    }),
  };
}

// ==================== 6. 熱傳播三方式（傳導、對流、輻射）純計算函式 (供 T15 復用) ====================

export type ConductionMaterialId = 'copper' | 'aluminum' | 'iron' | 'glass';

export interface ConductionMaterialSpec {
  id: ConductionMaterialId;
  name: string;
  /** 熱傳導係數 k (W/(m·K)) */
  thermalConductivityWPerMK: number;
  /** 熱擴散率 α (cm²/s) */
  thermalDiffusivityCm2PerSec: number;
}

export const CONDUCTION_MATERIALS: Record<ConductionMaterialId, ConductionMaterialSpec> = {
  copper: {
    id: 'copper',
    name: '銅棒',
    thermalConductivityWPerMK: 401,
    thermalDiffusivityCm2PerSec: 1.11,
  },
  aluminum: {
    id: 'aluminum',
    name: '鋁棒',
    thermalConductivityWPerMK: 237,
    thermalDiffusivityCm2PerSec: 0.97,
  },
  iron: {
    id: 'iron',
    name: '鐵棒',
    thermalConductivityWPerMK: 80,
    thermalDiffusivityCm2PerSec: 0.23,
  },
  glass: {
    id: 'glass',
    name: '玻璃棒',
    thermalConductivityWPerMK: 1.0,
    thermalDiffusivityCm2PerSec: 0.0034,
  },
};

/** 誤差互補函式 erfc(z) 高精度近似（用於 1D 半無窮熱傳導瞬態解析解） */
function erfcApprox(z: number): number {
  if (z <= 0) return 1;
  if (z > 6) return 0;
  const t = 1 / (1 + 0.3275911 * z);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t);
  return poly * Math.exp(-z * z);
}

export interface ConductionRodInput {
  materialId: ConductionMaterialId;
  sourceTempC: number;
  ambientTempC?: number;
  rodLengthCm?: number;
  elapsedTimeSec: number;
  sampleCount?: number;
}

export interface ConductionRodNode {
  xCm: number;
  tempC: number;
  /** 蠟燭或奶油指標是否已達 55°C 熔化落點 */
  isWaxMelted: boolean;
}

export interface ConductionRodResult {
  material: ConductionMaterialSpec;
  nodes: ConductionRodNode[];
  tipTempC: number;
  state: PhysicalState<number>;
}

/**
 * 計算金屬棒一維熱傳導溫度梯度剖面 T(x, t)
 */
export function computeConductionRodProfile(
  input: ConductionRodInput,
): ConductionRodResult {
  const material = CONDUCTION_MATERIALS[input.materialId];
  const ambientTempC = input.ambientTempC ?? DEFAULT_AMBIENT_TEMP_C;
  const rodLengthCm = input.rodLengthCm ?? 20;
  const sampleCount = Math.max(2, Math.floor(input.sampleCount ?? 11));

  if (
    !Number.isFinite(input.sourceTempC) ||
    !Number.isFinite(ambientTempC) ||
    !Number.isFinite(rodLengthCm) ||
    !Number.isFinite(input.elapsedTimeSec) ||
    rodLengthCm <= 0 ||
    input.elapsedTimeSec < 0 ||
    input.sourceTempC < ABSOLUTE_ZERO_C ||
    ambientTempC < ABSOLUTE_ZERO_C
  ) {
    return {
      material,
      nodes: [],
      tipTempC: Number.NaN,
      state: physicalInvalid('熱傳導棒長度、時間或溫度參數無效'),
    };
  }

  const nodes: ConductionRodNode[] = [];
  const dtAlpha = material.thermalDiffusivityCm2PerSec * input.elapsedTimeSec;

  for (let i = 0; i < sampleCount; i++) {
    const xCm = (rodLengthCm * i) / (sampleCount - 1);
    let fraction = 0;
    if (xCm === 0) {
      fraction = 1;
    } else if (dtAlpha > EPSILON) {
      fraction = erfcApprox(xCm / (2 * Math.sqrt(dtAlpha)));
    }
    const tempC = ambientTempC + (input.sourceTempC - ambientTempC) * fraction;
    nodes.push({
      xCm,
      tempC,
      isWaxMelted: tempC >= 55,
    });
  }

  const tipTempC = nodes[nodes.length - 1].tempC;
  return {
    material,
    nodes,
    tipTempC,
    state: physicalValue(tipTempC, { unit: '°C', precision: 1 }),
  };
}

export type ConvectionHeaterPosition = 'bottom' | 'top';

export interface ConvectionCycleInput {
  heaterPowerCalPerSec: number;
  heaterPosition: ConvectionHeaterPosition;
  waterMassG: number;
  initialTempC: number;
  elapsedTimeSec: number;
}

export interface ConvectionCycleResult {
  heaterPosition: ConvectionHeaterPosition;
  /** 對流循環流速指標 (cm/s)；底部加熱產生旺盛上下循環，頂部加熱幾無對流 */
  circulationSpeedCmPerSec: number;
  /** 頂部水溫與底部水溫 (°C) */
  topLayerTempC: number;
  bottomLayerTempC: number;
  /** 上下層溫差 (°C) */
  verticalTempGradientC: number;
  flowDirectionLabel: string;
  state: PhysicalState<number>;
}

/**
 * 計算燒杯內流體熱對流循環速率與上下水層溫度分布
 */
export function computeConvectionCycle(
  input: ConvectionCycleInput,
): ConvectionCycleResult {
  const {
    heaterPowerCalPerSec,
    heaterPosition,
    waterMassG,
    initialTempC,
    elapsedTimeSec,
  } = input;

  if (
    !Number.isFinite(heaterPowerCalPerSec) ||
    !Number.isFinite(waterMassG) ||
    !Number.isFinite(initialTempC) ||
    !Number.isFinite(elapsedTimeSec) ||
    heaterPowerCalPerSec < 0 ||
    waterMassG <= 0 ||
    elapsedTimeSec < 0 ||
    initialTempC < ABSOLUTE_ZERO_C
  ) {
    return {
      heaterPosition,
      circulationSpeedCmPerSec: 0,
      topLayerTempC: Number.NaN,
      bottomLayerTempC: Number.NaN,
      verticalTempGradientC: Number.NaN,
      flowDirectionLabel: '無效輸入',
      state: physicalInvalid('對流模擬參數不可為負質量或低於絕對零度'),
    };
  }

  const totalHeatCal = heaterPowerCalPerSec * elapsedTimeSec;
  const meanDeltaT = totalHeatCal / (waterMassG * WATER_SPECIFIC_HEAT_CAL_G_C);

  if (heaterPowerCalPerSec <= EPSILON) {
    return {
      heaterPosition,
      circulationSpeedCmPerSec: 0,
      topLayerTempC: initialTempC,
      bottomLayerTempC: initialTempC,
      verticalTempGradientC: 0,
      flowDirectionLabel: '未加熱，無明顯對流循環',
      state: physicalValue(0, { unit: 'cm/s', precision: 2 }),
    };
  }

  if (heaterPosition === 'bottom') {
    const circulationSpeedCmPerSec = 0.25 * Math.sqrt(heaterPowerCalPerSec);
    // 底部加熱因熱水密度小上升、冷水下降，上下充分混合，頂部僅略高於底部
    const plumeOffset = Math.min(2.0, heaterPowerCalPerSec * 0.04);
    const bottomLayerTempC = initialTempC + meanDeltaT;
    const topLayerTempC = bottomLayerTempC + plumeOffset;
    return {
      heaterPosition,
      circulationSpeedCmPerSec,
      topLayerTempC,
      bottomLayerTempC,
      verticalTempGradientC: plumeOffset,
      flowDirectionLabel: '中央熱水上升、兩側冷水下降形成完整對流環',
      state: physicalValue(circulationSpeedCmPerSec, { unit: 'cm/s', precision: 2 }),
    };
  }

  // 頂部加熱：熱水停留上方，僅靠極微弱傳導向下傳遞，上下對流幾乎停滯
  const topLayerTempC = initialTempC + meanDeltaT * 2.4;
  const bottomLayerTempC = initialTempC + meanDeltaT * 0.1;
  return {
    heaterPosition,
    circulationSpeedCmPerSec: 0.05,
    topLayerTempC,
    bottomLayerTempC,
    verticalTempGradientC: topLayerTempC - bottomLayerTempC,
    flowDirectionLabel: '熱水聚於上層不易下沉，對流循環受阻、底部水溫難升',
    state: physicalValue(0.05, { unit: 'cm/s', precision: 2 }),
  };
}

export type RadiationSurfaceId = 'black_matte' | 'white_matte' | 'silver_polished';
export type RadiationDirection = 'absorbing' | 'emitting';

export interface RadiationSurfaceSpec {
  id: RadiationSurfaceId;
  name: string;
  /** 表面放射率／吸收率 (0–1) */
  emissivity: number;
  fillHex: string;
}

export const RADIATION_SURFACES: Record<RadiationSurfaceId, RadiationSurfaceSpec> = {
  black_matte: {
    id: 'black_matte',
    name: '黑色粗糙面',
    emissivity: 0.92,
    fillHex: '#0f172a',
  },
  white_matte: {
    id: 'white_matte',
    name: '白色霧面',
    emissivity: 0.25,
    fillHex: '#f8fafc',
  },
  silver_polished: {
    id: 'silver_polished',
    name: '亮銀光滑面',
    emissivity: 0.08,
    fillHex: '#cbd5e1',
  },
};

export interface RadiationTransferInput {
  surfaceId: RadiationSurfaceId;
  direction: RadiationDirection;
  massG: number;
  specificHeatCalPerGC?: number;
  initialTempC: number;
  /** 吸熱時代表輻射燈等效溫度/源頭強度，放熱時代表環境室溫 (°C) */
  referenceTempC: number;
  elapsedTimeSec: number;
  /** 基準幾何輻射交換係數 (cal/(s·°C))，預設 0.8 */
  baseRadiationFactorCalPerSecC?: number;
}

export interface RadiationTransferResult {
  surface: RadiationSurfaceSpec;
  direction: RadiationDirection;
  initialTempC: number;
  finalTempC: number;
  deltaTC: number;
  /** 初始瞬時吸／放熱速率 (cal/s) */
  initialHeatRateCalPerSec: number;
  /** 累積淨吸收或放出熱量 (cal) */
  netHeatTransferredCal: number;
  state: PhysicalState<number>;
}

/**
 * 計算不同表面性質（黑面 vs 白面 vs 亮銀面）之熱輻射吸熱與放熱溫度變化
 * 黑面吸收與放射率皆最高（吸熱最快、散熱也最快）；亮銀光滑面反射強、吸放熱皆最慢。
 */
export function computeRadiationTransfer(
  input: RadiationTransferInput,
): RadiationTransferResult {
  const surface = RADIATION_SURFACES[input.surfaceId];
  const specificHeat = input.specificHeatCalPerGC ?? WATER_SPECIFIC_HEAT_CAL_G_C;
  const baseFactor = input.baseRadiationFactorCalPerSecC ?? 0.8;

  if (
    !Number.isFinite(input.massG) ||
    !Number.isFinite(specificHeat) ||
    !Number.isFinite(input.initialTempC) ||
    !Number.isFinite(input.referenceTempC) ||
    !Number.isFinite(input.elapsedTimeSec) ||
    !Number.isFinite(baseFactor) ||
    input.massG <= 0 ||
    specificHeat <= 0 ||
    baseFactor <= 0 ||
    input.elapsedTimeSec < 0 ||
    input.initialTempC < ABSOLUTE_ZERO_C ||
    input.referenceTempC < ABSOLUTE_ZERO_C
  ) {
    return {
      surface,
      direction: input.direction,
      initialTempC: input.initialTempC,
      finalTempC: Number.NaN,
      deltaTC: Number.NaN,
      initialHeatRateCalPerSec: 0,
      netHeatTransferredCal: 0,
      state: physicalInvalid('熱輻射模擬參數不可為負質量或低於絕對零度'),
    };
  }

  const heatCapacity = input.massG * specificHeat;
  const effectiveConductance = surface.emissivity * baseFactor;
  const k = effectiveConductance / heatCapacity;

  const finalTempC =
    input.referenceTempC +
    (input.initialTempC - input.referenceTempC) *
      Math.exp(-k * input.elapsedTimeSec);
  const deltaTC = finalTempC - input.initialTempC;
  const initialHeatRateCalPerSec =
    effectiveConductance * Math.abs(input.referenceTempC - input.initialTempC);
  const netHeatTransferredCal = Math.abs(heatCapacity * deltaTC);

  return {
    surface,
    direction: input.direction,
    initialTempC: input.initialTempC,
    finalTempC,
    deltaTC,
    initialHeatRateCalPerSec,
    netHeatTransferredCal,
    state: physicalValue(finalTempC, { unit: '°C', precision: 2 }),
  };
}

// ==================== 7. 互動沙盒擴充物理計算（蠟珠熔落時刻、2D 對流流場、輻射距離與真空／擋板） ====================

/**
 * 計算金屬棒上距熱源 xCm 處之蠟珠達熔點（預設 55°C）脫落所需的精確秒數；若在 maxTimeSec 內未熔化則回傳 null
 */
export function computeConductionWaxDropTimeSec(options: {
  materialId: ConductionMaterialId;
  xCm: number;
  sourceTempC: number;
  ambientTempC?: number;
  meltTempC?: number;
  maxTimeSec?: number;
}): number | null {
  const material = CONDUCTION_MATERIALS[options.materialId];
  const ambientTempC = options.ambientTempC ?? DEFAULT_AMBIENT_TEMP_C;
  const meltTempC = options.meltTempC ?? 55;
  const maxTimeSec = options.maxTimeSec ?? 120;

  if (
    !Number.isFinite(options.xCm) ||
    !Number.isFinite(options.sourceTempC) ||
    options.xCm < 0 ||
    options.sourceTempC <= meltTempC ||
    ambientTempC >= meltTempC
  ) {
    return null;
  }
  if (options.xCm === 0) {
    return 0;
  }

  const targetFraction = (meltTempC - ambientTempC) / (options.sourceTempC - ambientTempC);
  const evalAt = (t: number) => {
    const dtAlpha = material.thermalDiffusivityCm2PerSec * t;
    if (dtAlpha <= EPSILON) return 0;
    return erfcApprox(options.xCm / (2 * Math.sqrt(dtAlpha)));
  };

  if (evalAt(maxTimeSec) < targetFraction) {
    return null;
  }

  let lo = 0;
  let hi = maxTimeSec;
  for (let i = 0; i < 28; i++) {
    const mid = 0.5 * (lo + hi);
    if (evalAt(mid) >= targetFraction) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return Number(hi.toFixed(2));
}

export type ConvectionSourceKind = 'heater' | 'ice';
export type ConvectionPlacementZone = 'bottom' | 'left' | 'right' | 'top';

export interface ConvectionFieldResult {
  sourceKind: ConvectionSourceKind;
  zone: ConvectionPlacementZone;
  circulationSpeedCmPerSec: number;
  topLayerTempC: number;
  bottomLayerTempC: number;
  verticalTempGradientC: number;
  isStrongConvection: boolean;
  flowLabelZh: string;
}

/**
 * 依據熱源或冰塊放置於水槽之位置（底／左／右／頂），計算對流強度與上下水層溫度
 */
export function computeInteractiveConvectionState(options: {
  sourceKind: ConvectionSourceKind;
  zone: ConvectionPlacementZone;
  elapsedTimeSec: number;
  initialTempC?: number;
  powerCalPerSec?: number;
  waterMassG?: number;
}): ConvectionFieldResult {
  const initialTempC = options.initialTempC ?? 25;
  const power = options.powerCalPerSec ?? 45;
  const massG = options.waterMassG ?? 200;
  const t = Math.max(0, options.elapsedTimeSec);
  const meanDelta = (power * t) / (massG * WATER_SPECIFIC_HEAT_CAL_G_C);

  if (options.sourceKind === 'heater') {
    if (options.zone === 'bottom') {
      const speed = 0.28 * Math.sqrt(power);
      const bottom = Math.min(95, initialTempC + meanDelta);
      const top = Math.min(97, bottom + 1.6);
      return {
        sourceKind: 'heater',
        zone: 'bottom',
        circulationSpeedCmPerSec: speed,
        topLayerTempC: top,
        bottomLayerTempC: bottom,
        verticalTempGradientC: Math.abs(top - bottom),
        isStrongConvection: true,
        flowLabelZh: '底部加熱：熱水受熱膨脹、密度減小而上升，冷水下沉，全槽旺盛對流',
      };
    }
    if (options.zone === 'left' || options.zone === 'right') {
      const speed = 0.22 * Math.sqrt(power);
      const bottom = Math.min(90, initialTempC + meanDelta * 0.85);
      const top = Math.min(94, bottom + 3.2);
      return {
        sourceKind: 'heater',
        zone: options.zone,
        circulationSpeedCmPerSec: speed,
        topLayerTempC: top,
        bottomLayerTempC: bottom,
        verticalTempGradientC: Math.abs(top - bottom),
        isStrongConvection: true,
        flowLabelZh:
          options.zone === 'left'
            ? '左側加熱：左升右降形成順時針單環對流'
            : '右側加熱：右升左降形成逆時針單環對流',
      };
    }
    // 頂部加熱：對流停滯
    const top = Math.min(95, initialTempC + meanDelta * 2.2);
    const bottom = Math.min(95, initialTempC + meanDelta * 0.08);
    return {
      sourceKind: 'heater',
      zone: 'top',
      circulationSpeedCmPerSec: 0.05,
      topLayerTempC: top,
      bottomLayerTempC: bottom,
      verticalTempGradientC: Math.abs(top - bottom),
      isStrongConvection: false,
      flowLabelZh: '頂部加熱：熱水輕浮於上層，對流受阻、下層幾乎不升溫',
    };
  }

  // 冰塊冷源（冷氣原理：上方放冰塊產生強烈向下冷對流，底部放冰塊則冷對流停滯）
  if (options.zone === 'top') {
    const speed = 0.26 * Math.sqrt(power);
    const top = Math.max(2, initialTempC - meanDelta * 0.9);
    const bottom = Math.max(2, top - 1.5);
    return {
      sourceKind: 'ice',
      zone: 'top',
      circulationSpeedCmPerSec: speed,
      topLayerTempC: top,
      bottomLayerTempC: bottom,
      verticalTempGradientC: Math.abs(top - bottom),
      isStrongConvection: true,
      flowLabelZh: '頂部冰塊（冷氣原理）：冷水遇冷收縮、密度增大而下沉，暖水上升，全槽均勻降溫',
    };
  }
  if (options.zone === 'left' || options.zone === 'right') {
    const speed = 0.2 * Math.sqrt(power);
    const top = Math.max(3, initialTempC - meanDelta * 0.7);
    const bottom = Math.max(2, top - 2.8);
    return {
      sourceKind: 'ice',
      zone: options.zone,
      circulationSpeedCmPerSec: speed,
      topLayerTempC: top,
      bottomLayerTempC: bottom,
      verticalTempGradientC: Math.abs(top - bottom),
      isStrongConvection: true,
      flowLabelZh:
        options.zone === 'left'
          ? '左側冰塊：左降右升形成逆時針冷對流循環'
          : '右側冰塊：右降左升形成順時針冷對流循環',
    };
  }
  // 底部冰塊：冷水沉底不動，上層難降溫
  const bottom = Math.max(1, initialTempC - meanDelta * 2.0);
  const top = Math.max(1, initialTempC - meanDelta * 0.08);
  return {
    sourceKind: 'ice',
    zone: 'bottom',
    circulationSpeedCmPerSec: 0.05,
    topLayerTempC: top,
    bottomLayerTempC: bottom,
    verticalTempGradientC: Math.abs(top - bottom),
    isStrongConvection: false,
    flowLabelZh: '底部冰塊：冷水重沉於底部，對流受阻、上層依然溫熱',
  };
}

/**
 * 計算水槽正規化座標 (nx, ny) ∈ [0,1]×[0,1] 處之 2D 對流速度向量（nx 向右、ny 向下）
 */
export function sampleConvectionVelocityAt(
  nx: number,
  ny: number,
  sourceKind: ConvectionSourceKind,
  zone: ConvectionPlacementZone,
): { vx: number; vy: number } {
  const x = Math.min(0.98, Math.max(0.02, nx));
  const y = Math.min(0.98, Math.max(0.02, ny));

  // 底部熱源：中央上升 (vy < 0)、頂部向兩側散開、兩側下沉 (vy > 0)（雙對流環）
  if (sourceKind === 'heater' && zone === 'bottom') {
    const u = -Math.sin(2 * Math.PI * x) * Math.cos(Math.PI * y);
    const v = Math.cos(2 * Math.PI * x) * Math.sin(Math.PI * y);
    return { vx: u * 0.85, vy: v * 1.15 };
  }

  // 頂部冰塊：中央下沉 (vy > 0)、底部向兩側散開、兩側上升 (vy < 0)（雙對流環反向）
  if (sourceKind === 'ice' && zone === 'top') {
    const u = Math.sin(2 * Math.PI * x) * Math.cos(Math.PI * y);
    const v = -Math.cos(2 * Math.PI * x) * Math.sin(Math.PI * y);
    return { vx: u * 0.85, vy: v * 1.15 };
  }

  // 單環對流：左熱／右冰為順時針，右熱／左冰為逆時針
  const isClockwise =
    (sourceKind === 'heater' && zone === 'left') ||
    (sourceKind === 'ice' && zone === 'right');
  const isCounterClockwise =
    (sourceKind === 'heater' && zone === 'right') ||
    (sourceKind === 'ice' && zone === 'left');

  if (isClockwise || isCounterClockwise) {
    const sign = isClockwise ? 1 : -1;
    const vx = sign * Math.sin(Math.PI * x) * Math.cos(Math.PI * y) * 1.05;
    const vy = -sign * Math.cos(Math.PI * x) * Math.sin(Math.PI * y) * 1.05;
    return { vx, vy };
  }

  // 停滯狀態（頂部加熱或底部冰塊）：僅極微弱局部擾動
  return {
    vx: Math.sin(y * Math.PI * 2) * 0.03,
    vy: Math.cos(x * Math.PI * 2) * 0.02,
  };
}

export type RadiationMediumMode = 'air' | 'vacuum';

export interface InteractiveRadiationInput {
  surfaceId: RadiationSurfaceId;
  direction: RadiationDirection;
  massG: number;
  initialTempC: number;
  referenceTempC: number;
  elapsedTimeSec: number;
  /** 紅外線燈距離 (cm)，預設 20 cm（距離越近強度越高） */
  lampDistanceCm?: number;
  /** 介質環境：空氣 vs 真空罩（熱輻射不需介質，真空仍可完整傳遞） */
  medium?: RadiationMediumMode;
  /** 是否在燈與金屬罐間插入不透明隔熱擋板（吸熱時會阻隔紅外線輻射） */
  shieldEnabled?: boolean;
}

/**
 * 支援紅外線燈距離、真空罩與不透明擋板之互動熱輻射計算
 */
export function computeInteractiveRadiationTransfer(
  input: InteractiveRadiationInput,
): RadiationTransferResult {
  const distanceCm = Math.max(10, Math.min(40, input.lampDistanceCm ?? 20));
  const medium = input.medium ?? 'air';
  const shieldEnabled = input.shieldEnabled ?? false;

  // 吸熱模式受距離平方反比（平緩指數 1.35）與擋板影響；真空不阻擋輻射（反而略減少對流散失，維持高效率）
  const distanceGain =
    input.direction === 'absorbing' ? Math.pow(20 / distanceCm, 1.35) : 1;
  const mediumFactor = medium === 'vacuum' ? 0.96 : 1.0;
  const shieldFactor =
    input.direction === 'absorbing' && shieldEnabled ? 0.04 : 1.0;

  return computeRadiationTransfer({
    surfaceId: input.surfaceId,
    direction: input.direction,
    massG: input.massG,
    initialTempC: input.initialTempC,
    referenceTempC: input.referenceTempC,
    elapsedTimeSec: input.elapsedTimeSec,
    baseRadiationFactorCalPerSecC: 0.85 * distanceGain * mediumFactor * shieldFactor,
  });
}
