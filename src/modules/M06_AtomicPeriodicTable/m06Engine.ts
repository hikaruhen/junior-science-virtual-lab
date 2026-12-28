/**
 * M06 物質基本結構、原子與週期表純計算引擎（零 React / DOM 依賴）
 * 只讀復用 chemistryEngine.ts 既有前 20 號元素表、2-8-8-2 電子層、原子／離子分析與同位素比對。
 */
import {
  ELEMENTS_FIRST_20,
  SHELL_CAPACITIES_2882,
  analyzeAtom,
  compareIsotopes,
  distributeElectrons2882,
  getElementByAtomicNumber,
  getElementBySymbol,
  type AtomAnalysisResult,
  type AtomComposition,
  type ElementRecord,
  type ElectronDistributionResult,
  type IsotopeComparisonResult,
  type Metallicity,
} from '../../engines/chemistryEngine';
import {
  physicalInvalid,
  physicalPausedCondition,
  physicalRunning,
  physicalUnmodeled,
  physicalValue,
  type PhysicalState,
} from '../../types/simulation';

export {
  ELEMENTS_FIRST_20,
  SHELL_CAPACITIES_2882,
  analyzeAtom,
  compareIsotopes,
  distributeElectrons2882,
  getElementByAtomicNumber,
  getElementBySymbol,
  type AtomAnalysisResult,
  type AtomComposition,
  type ElementRecord,
  type ElectronDistributionResult,
  type IsotopeComparisonResult,
  type Metallicity,
};

// ==================== 常數定義 ====================

const MOLAR_MASS_H = 1.008;
const MOLAR_MASS_O = 15.999;
const MOLAR_MASS_HG = 200.592;
const MOLAR_MASS_HGO = MOLAR_MASS_HG + MOLAR_MASS_O; // 216.591 g/mol
const MOLAR_MASS_O2 = 2 * MOLAR_MASS_O; // 31.998 g/mol
const MOLAR_MASS_H2O = 2 * MOLAR_MASS_H + MOLAR_MASS_O; // 18.015 g/mol
const MOLAR_MASS_H2 = 2 * MOLAR_MASS_H; // 2.016 g/mol

/** 常溫常壓 (25 °C, 1 atm) 理想氣體莫耳體積 (mL/mol) */
export const MOLAR_GAS_VOLUME_ML_AT_25C = 24500;

// ==================== 1. 六種常見元素樣本分類測試模型 ====================

export type M06ElementSampleId =
  | 'copper'
  | 'iron'
  | 'aluminum'
  | 'graphite'
  | 'sulfur'
  | 'silicon';

export type ElementClassificationCategory =
  | 'metal'
  | 'nonmetal'
  | 'nonmetal_conductive_exception'
  | 'metalloid';

export type ConductivityLevel =
  | 'high_conductor'
  | 'moderate_conductor'
  | 'semiconductor'
  | 'insulator';

export type HammerBehavior = 'malleable' | 'brittle';

export interface M06ElementSample {
  id: M06ElementSampleId;
  symbol: string;
  nameZh: string;
  sampleFormZh: string;
  metallicity: Metallicity;
  expectedCategory: ElementClassificationCategory;
  isConductiveNonmetalException: boolean;
  /** 外觀光澤 */
  hasMetallicLuster: boolean;
  lusterLabelZh: string;
  appearanceColorHex: string;
  /** 導電性測試 */
  conductsElectricity: boolean;
  conductivityLevel: ConductivityLevel;
  conductivityLabelZh: string;
  /** 串聯燈泡相對亮度 (0–1) */
  bulbBrightnessRatio: number;
  /** 鐵鎚敲擊表現 */
  hammerBehavior: HammerBehavior;
  hammerLabelZh: string;
  /** 微觀鍵結結構類別 */
  microStructureKind: 'metallic_lattice' | 'graphite_layers' | 'covalent_network' | 'molecular_solid';
  microExplanationZh: string;
  summaryZh: string;
}

export const M06_ELEMENT_SAMPLES: readonly M06ElementSample[] = [
  {
    id: 'copper',
    symbol: 'Cu',
    nameZh: '銅',
    sampleFormZh: '銅片',
    metallicity: 'metal',
    expectedCategory: 'metal',
    isConductiveNonmetalException: false,
    hasMetallicLuster: true,
    lusterLabelZh: '紅棕色金屬光澤（磨亮後反光明顯）',
    appearanceColorHex: '#c26a3c',
    conductsElectricity: true,
    conductivityLevel: 'high_conductor',
    conductivityLabelZh: '良導體（燈泡極亮）',
    bulbBrightnessRatio: 0.96,
    hammerBehavior: 'malleable',
    hammerLabelZh: '具延展性（敲擊後延展變扁、不斷裂）',
    microStructureKind: 'metallic_lattice',
    microExplanationZh: '整齊排列的銅原子與自由移動電子海，使電易通過且受敲擊時原子層可滑動不斷裂。',
    summaryZh: '典型金屬元素：紅棕色光澤、優良導電與導熱性、具延展性。',
  },
  {
    id: 'iron',
    symbol: 'Fe',
    nameZh: '鐵',
    sampleFormZh: '鐵片',
    metallicity: 'metal',
    expectedCategory: 'metal',
    isConductiveNonmetalException: false,
    hasMetallicLuster: true,
    lusterLabelZh: '銀灰色金屬光澤',
    appearanceColorHex: '#64748b',
    conductsElectricity: true,
    conductivityLevel: 'high_conductor',
    conductivityLabelZh: '導體（燈泡明亮）',
    bulbBrightnessRatio: 0.78,
    hammerBehavior: 'malleable',
    hammerLabelZh: '具延展性（敲擊後壓扁延展）',
    microStructureKind: 'metallic_lattice',
    microExplanationZh: '鐵原子以金屬鍵排列，自由電子可傳導電流，原子層受力滑動時仍維持金屬鍵結合。',
    summaryZh: '典型金屬元素：銀灰色光澤、可導電、具延展性且能被磁鐵吸引。',
  },
  {
    id: 'aluminum',
    symbol: 'Al',
    nameZh: '鋁',
    sampleFormZh: '鋁片',
    metallicity: 'metal',
    expectedCategory: 'metal',
    isConductiveNonmetalException: false,
    hasMetallicLuster: true,
    lusterLabelZh: '銀白色金屬光澤',
    appearanceColorHex: '#cbd5e1',
    conductsElectricity: true,
    conductivityLevel: 'high_conductor',
    conductivityLabelZh: '良導體（燈泡很亮）',
    bulbBrightnessRatio: 0.9,
    hammerBehavior: 'malleable',
    hammerLabelZh: '極佳延展性（可錘打成薄鋁箔）',
    microStructureKind: 'metallic_lattice',
    microExplanationZh: '鋁原子釋出自由電子形成導電通路，密排晶格受敲擊可大範圍延展。',
    summaryZh: '質輕金屬元素：銀白色光澤、導電性佳、延展性極好。',
  },
  {
    id: 'graphite',
    symbol: 'C',
    nameZh: '石墨（碳）',
    sampleFormZh: '石墨碳棒',
    metallicity: 'nonmetal',
    expectedCategory: 'nonmetal_conductive_exception',
    isConductiveNonmetalException: true,
    hasMetallicLuster: false,
    lusterLabelZh: '灰黑色暗光澤（不具典型金屬鏡面光澤）',
    appearanceColorHex: '#334155',
    conductsElectricity: true,
    conductivityLevel: 'moderate_conductor',
    conductivityLabelZh: '可導電（燈泡發亮，非金屬特例）',
    bulbBrightnessRatio: 0.56,
    hammerBehavior: 'brittle',
    hammerLabelZh: '無延展性（敲擊後易碎裂剝落成粉末）',
    microStructureKind: 'graphite_layers',
    microExplanationZh: '碳原子排成六角形平面層狀結構，每層內有可移動的電子，因此能沿層面導電；但層間吸引力弱，敲擊容易碎裂。',
    summaryZh: '非金屬中的關鍵特例：雖然敲擊會碎裂且屬非金屬（碳），卻能讓電路燈泡發亮！',
  },
  {
    id: 'sulfur',
    symbol: 'S',
    nameZh: '硫',
    sampleFormZh: '硫粉／硫塊',
    metallicity: 'nonmetal',
    expectedCategory: 'nonmetal',
    isConductiveNonmetalException: false,
    hasMetallicLuster: false,
    lusterLabelZh: '淡黃色暗啞外觀，無金屬光澤',
    appearanceColorHex: '#eab308',
    conductsElectricity: false,
    conductivityLevel: 'insulator',
    conductivityLabelZh: '絕緣體（燈泡完全不亮，亮度 0%）',
    bulbBrightnessRatio: 0,
    hammerBehavior: 'brittle',
    hammerLabelZh: '無延展性（輕敲即碎裂成細粉）',
    microStructureKind: 'molecular_solid',
    microExplanationZh: '由 S₈ 環狀分子組成，電子緊密束縛於共價鍵中無自由電子，故不導電；分子間作用力弱而易碎裂。',
    summaryZh: '典型非金屬元素：黃色無金屬光澤、完全不導電、受敲擊易碎裂。',
  },
  {
    id: 'silicon',
    symbol: 'Si',
    nameZh: '矽',
    sampleFormZh: '矽晶塊',
    metallicity: 'metalloid',
    expectedCategory: 'metalloid',
    isConductiveNonmetalException: false,
    hasMetallicLuster: true,
    lusterLabelZh: '灰黑色晶體光澤（看似金屬但性質介於兩者之間）',
    appearanceColorHex: '#475569',
    conductsElectricity: false,
    conductivityLevel: 'semiconductor',
    conductivityLabelZh: '半導體（本模型中燈泡微亮）',
    bulbBrightnessRatio: 0.18,
    hammerBehavior: 'brittle',
    hammerLabelZh: '無延展性（敲擊後脆裂成晶體碎片）',
    microStructureKind: 'covalent_network',
    microExplanationZh: '矽原子以具方向性的四面體共價網狀鍵結，受敲擊無法滑動而脆裂；電子須跨越能隙才能移動，屬於重要半導體類金屬。',
    summaryZh: '類金屬（半導體）代表：外表具晶體光澤卻脆裂不具延展性，導電性介於導體與絕緣體之間。',
  },
] as const;

export function getElementSampleById(id: M06ElementSampleId): M06ElementSample {
  const found = M06_ELEMENT_SAMPLES.find((item) => item.id === id);
  if (!found) {
    throw new Error(`Unknown M06 element sample id: ${id}`);
  }
  return found;
}

export interface SampleCircuitTestResult {
  sample: M06ElementSample;
  circuitClosed: boolean;
  isConducting: boolean;
  bulbBrightnessPercentState: PhysicalState<number>;
  statusTextZh: string;
}

/**
 * 評估元素樣本串聯燈泡導電測試結果（區分「未接通暫停」與「絕緣體可觀察零值 0%」）
 */
export function evaluateSampleCircuitTest(
  sampleId: M06ElementSampleId,
  circuitClosed: boolean,
): SampleCircuitTestResult {
  const sample = getElementSampleById(sampleId);
  if (!circuitClosed) {
    return {
      sample,
      circuitClosed: false,
      isConducting: false,
      bulbBrightnessPercentState: physicalPausedCondition('測試夾尚未接通迴路，請按下「接通電源測試」', {
        unit: '%',
        label: '燈泡亮度',
      }),
      statusTextZh: '開關未接通（待命）',
    };
  }

  const brightnessPct = Math.round(sample.bulbBrightnessRatio * 100);
  const isConducting = brightnessPct > 0;
  return {
    sample,
    circuitClosed: true,
    isConducting,
    bulbBrightnessPercentState: physicalValue(brightnessPct, {
      unit: '%',
      precision: 0,
      label: '燈泡亮度',
    }),
    statusTextZh: sample.conductivityLabelZh,
  };
}

export interface ClassificationJudgmentResult {
  sampleId: M06ElementSampleId;
  guessedCategory: ElementClassificationCategory;
  expectedCategory: ElementClassificationCategory;
  isCorrect: boolean;
  feedbackZh: string;
}

/**
 * 驗證學生對樣本「金屬／非金屬／非金屬導電特例／類金屬」的分類判斷
 */
export function evaluateElementSampleClassification(
  sampleId: M06ElementSampleId,
  guessedCategory: ElementClassificationCategory,
): ClassificationJudgmentResult {
  const sample = getElementSampleById(sampleId);
  const isCorrect = guessedCategory === sample.expectedCategory;

  let feedbackZh: string;
  if (isCorrect) {
    if (sample.isConductiveNonmetalException) {
      feedbackZh = `判別正確！${sample.sampleFormZh}屬於非金屬（碳），雖然敲擊會碎裂、無金屬延展性，卻是能導電的重要非金屬特例。`;
    } else if (sample.expectedCategory === 'metalloid') {
      feedbackZh = `判別正確！${sample.nameZh}同時具備晶體光澤與脆裂特性，導電能力介於導體與絕緣體之間，屬於類金屬。`;
    } else if (sample.expectedCategory === 'metal') {
      feedbackZh = `判別正確！${sample.nameZh}具金屬光澤、導電良好且受敲擊可延展不斷裂，屬於金屬元素。`;
    } else {
      feedbackZh = `判別正確！${sample.nameZh}不具金屬光澤、完全不導電且敲擊易碎裂，屬於典型非金屬元素。`;
    }
  } else {
    if (sample.isConductiveNonmetalException && guessedCategory === 'metal') {
      feedbackZh = `常見迷思提醒：${sample.sampleFormZh}雖然可以讓燈泡發亮，但敲擊後會碎裂無延展性，實際上是「非金屬（導電特例）」，不是金屬！`;
    } else if (sample.expectedCategory === 'metalloid') {
      feedbackZh = `${sample.nameZh}外表雖有光澤但敲擊脆裂，常溫導電微弱（半導體），應歸類為「類金屬」。`;
    } else if (sample.expectedCategory === 'metal') {
      feedbackZh = `請再綜合檢視光澤、導電與延展性：${sample.nameZh}敲擊後延展變扁而不碎裂，且能明顯導電，屬於「金屬」。`;
    } else {
      feedbackZh = `請再檢視導電與敲擊結果：${sample.nameZh}不具光澤、不導電且一敲即碎，屬於「一般非金屬」。`;
    }
  }

  return {
    sampleId,
    guessedCategory,
    expectedCategory: sample.expectedCategory,
    isCorrect,
    feedbackZh,
  };
}

// ==================== 2. 化合物分解演示模型（氧化汞加熱分解 & 水電解） ====================

export interface HgODecompositionResult {
  initialHgOMassG: number;
  heaterOn: boolean;
  elapsedSec: number;
  reactionFraction: number;
  remainingHgOMassG: number;
  producedHgMassG: number;
  producedO2MassG: number;
  totalMassAfterG: number;
  massConservationErrorG: number;
  producedO2VolumeMl: number;
  splintTestResultZh: string;
  canTestOxygenSplint: boolean;
  state: PhysicalState<number>;
}

/**
 * 氧化汞加熱分解純模型：2 HgO(s) -> 2 Hg(l) + O2(g)
 * @param initialHgOMassG 初始紅色氧化汞質量 (g)
 * @param heaterOn 酒精燈是否點燃加熱
 * @param elapsedSec 加熱時間 (s)，於 30 s 完成全反應（100% 分解）
 * @param fullReactionDurationSec 完全分解所需加熱秒數（預設 30 s）
 */
export function computeHgODecomposition(input: {
  initialHgOMassG: number;
  heaterOn: boolean;
  elapsedSec: number;
  fullReactionDurationSec?: number;
}): HgODecompositionResult {
  const {
    initialHgOMassG,
    heaterOn,
    elapsedSec,
    fullReactionDurationSec = 30,
  } = input;

  const invalid = (reason: string): HgODecompositionResult => ({
    initialHgOMassG,
    heaterOn,
    elapsedSec,
    reactionFraction: 0,
    remainingHgOMassG: 0,
    producedHgMassG: 0,
    producedO2MassG: 0,
    totalMassAfterG: 0,
    massConservationErrorG: 0,
    producedO2VolumeMl: 0,
    splintTestResultZh: reason,
    canTestOxygenSplint: false,
    state: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(initialHgOMassG) ||
    !Number.isFinite(elapsedSec) ||
    !Number.isFinite(fullReactionDurationSec) ||
    initialHgOMassG <= 0 ||
    elapsedSec < 0 ||
    fullReactionDurationSec <= 0
  ) {
    return invalid('氧化汞初始質量須大於 0 g，且時間不可為負');
  }

  const rawFraction = Math.max(0, Math.min(1, elapsedSec / fullReactionDurationSec));
  const reactionFraction = heaterOn || rawFraction > 0 ? rawFraction : 0;

  const totalMolesHgO = initialHgOMassG / MOLAR_MASS_HGO;
  const reactedMolesHgO = totalMolesHgO * reactionFraction;
  const remainingHgOMassG = initialHgOMassG * (1 - reactionFraction);
  const producedHgMassG = reactedMolesHgO * MOLAR_MASS_HG;
  const producedO2Moles = 0.5 * reactedMolesHgO;
  const producedO2MassG = producedO2Moles * MOLAR_MASS_O2;
  const totalMassAfterG = remainingHgOMassG + producedHgMassG + producedO2MassG;
  const massConservationErrorG = Math.abs(totalMassAfterG - initialHgOMassG);
  const producedO2VolumeMl = producedO2Moles * MOLAR_GAS_VOLUME_ML_AT_25C;

  const canTestOxygenSplint = producedO2VolumeMl >= 5;
  const splintTestResultZh = canTestOxygenSplint
    ? '餘燼線香伸入集氣瓶立即劇烈復燃，證實分解產生助燃性氧氣 (O₂)。'
    : '氧氣收集量尚不足（請先點燃酒精燈並等待氣體收集）。';

  let state: PhysicalState<number>;
  if (!heaterOn && elapsedSec === 0) {
    state = physicalPausedCondition('酒精燈尚未點燃加熱，氧化汞維持紅色固體狀態', {
      unit: 'mL',
    });
  } else if (heaterOn && reactionFraction < 1) {
    state = physicalRunning('加熱分解進行中（2HgO → 2Hg + O₂）', {
      previewValue: producedO2VolumeMl,
      unit: 'mL',
      precision: 1,
    });
  } else {
    state = physicalValue(producedO2VolumeMl, {
      unit: 'mL',
      precision: 1,
      label: '收集氧氣體積',
    });
  }

  return {
    initialHgOMassG,
    heaterOn,
    elapsedSec,
    reactionFraction,
    remainingHgOMassG,
    producedHgMassG,
    producedO2MassG,
    totalMassAfterG,
    massConservationErrorG,
    producedO2VolumeMl,
    splintTestResultZh,
    canTestOxygenSplint,
    state,
  };
}

export interface WaterElectrolysisResult {
  initialWaterMassG: number;
  voltageV: number;
  electrolyteAdded: boolean;
  elapsedSec: number;
  reactedWaterMassG: number;
  remainingWaterMassG: number;
  producedH2MassG: number;
  producedO2MassG: number;
  totalMassAfterG: number;
  massConservationErrorG: number;
  cathodeGasFormula: 'H2';
  anodeGasFormula: 'O2';
  cathodeVolumeMl: number;
  anodeVolumeMl: number;
  /** 體積比 H2 / O2（產氣時嚴格為 2） */
  volumeRatioH2ToO2State: PhysicalState<number>;
  /** 質量比 O2 / H2（約 7.94，區別體積比與質量比） */
  massRatioO2ToH2State: PhysicalState<number>;
  canTestGases: boolean;
  cathodeTestZh: string;
  anodeTestZh: string;
  state: PhysicalState<number>;
}

export interface ElectrolysisProgress {
  elapsedSec: number;
  voltSeconds: number;
}

// Integrate only the current interval. A new voltage must not change collected gas.
export function advanceElectrolysis(prev: ElectrolysisProgress, dt: number, voltageV: number, electrolyteAdded: boolean): ElectrolysisProgress {
  if (!electrolyteAdded || voltageV <= 0 || dt <= 0 || !Number.isFinite(dt + voltageV)) return prev;
  const step = Math.min(dt, 48 - prev.elapsedSec);
  if (step <= 0) return prev;
  return {elapsedSec:prev.elapsedSec + step, voltSeconds:prev.voltSeconds + step * voltageV};
}

/**
 * 水電解純模型：2 H2O(l) -> 2 H2(g) + O2(g)
 * - 負極（陰極）產生氫氣 H2，正極（陽極）產生氧氣 O2，體積比嚴格為 2 : 1
 * - 純水極難導電，需加入少量氫氧化鈉（或硫酸鈉）助導電才會明顯電解產氣
 */
export function computeWaterElectrolysis(input: {
  initialWaterMassG: number;
  voltageV: number;
  electrolyteAdded: boolean;
  elapsedSec: number;
  voltSeconds?: number;
}): WaterElectrolysisResult {
  const { initialWaterMassG, voltageV, electrolyteAdded, elapsedSec } = input;

  const invalid = (reason: string): WaterElectrolysisResult => ({
    initialWaterMassG,
    voltageV,
    electrolyteAdded,
    elapsedSec,
    reactedWaterMassG: 0,
    remainingWaterMassG: 0,
    producedH2MassG: 0,
    producedO2MassG: 0,
    totalMassAfterG: 0,
    massConservationErrorG: 0,
    cathodeGasFormula: 'H2',
    anodeGasFormula: 'O2',
    cathodeVolumeMl: 0,
    anodeVolumeMl: 0,
    volumeRatioH2ToO2State: physicalInvalid(reason),
    massRatioO2ToH2State: physicalInvalid(reason),
    canTestGases: false,
    cathodeTestZh: reason,
    anodeTestZh: reason,
    state: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(initialWaterMassG) ||
    !Number.isFinite(voltageV) ||
    !Number.isFinite(elapsedSec) ||
    initialWaterMassG <= 0 ||
    voltageV < 0 ||
    elapsedSec < 0
  ) {
    return invalid('水的初始質量須大於 0 g，且電壓與時間不可為負');
  }

  // 每伏特每秒電解水之基準速率（g/s/V）；純水未加助電解質時無法形成有效電流
  const BASE_WATER_RATE_G_PER_V_SEC = 0.0025;
  const effectiveVoltage = electrolyteAdded ? voltageV : 0;
  const voltSeconds = input.voltSeconds ?? effectiveVoltage * elapsedSec;
  if (!Number.isFinite(voltSeconds) || voltSeconds < 0) return invalid('無效的電解進度');
  const rawReactedWaterG = BASE_WATER_RATE_G_PER_V_SEC * voltSeconds;
  const reactedWaterMassG = Math.min(initialWaterMassG, rawReactedWaterG);
  const remainingWaterMassG = initialWaterMassG - reactedWaterMassG;

  const reactedMolesH2O = reactedWaterMassG / MOLAR_MASS_H2O;
  const producedH2Moles = reactedMolesH2O; // 2 H2O -> 2 H2
  const producedO2Moles = 0.5 * reactedMolesH2O; // 2 H2O -> 1 O2

  const producedH2MassG = producedH2Moles * MOLAR_MASS_H2;
  const producedO2MassG = producedO2Moles * MOLAR_MASS_O2;
  const totalMassAfterG = remainingWaterMassG + producedH2MassG + producedO2MassG;
  const massConservationErrorG = Math.abs(totalMassAfterG - initialWaterMassG);

  const cathodeVolumeMl = producedH2Moles * MOLAR_GAS_VOLUME_ML_AT_25C;
  const anodeVolumeMl = producedO2Moles * MOLAR_GAS_VOLUME_ML_AT_25C;

  const hasGas = anodeVolumeMl > 1e-12;
  const volumeRatioH2ToO2State = hasGas
    ? physicalValue(cathodeVolumeMl / anodeVolumeMl, { precision: 2, label: 'H₂:O₂ 體積比' })
    : physicalPausedCondition('尚未產生足量氣體以計算體積比');

  const massRatioO2ToH2State = hasGas
    ? physicalValue(producedO2MassG / producedH2MassG, { precision: 2, label: 'O₂:H₂ 質量比' })
    : physicalPausedCondition('尚未產生足量氣體以計算質量比');

  const canTestGases = cathodeVolumeMl >= 4 && anodeVolumeMl >= 2;
  const cathodeTestZh = canTestGases
    ? '負極氣體接近火源發出清脆爆鳴聲並見淡藍色火焰（具可燃性，證實為氫氣 H₂）。'
    : '負極集氣量尚不足（請通電並加入助電解質累積氣體）。';
  const anodeTestZh = canTestGases
    ? '正極氣體使餘燼線香立即復燃（具助燃性，證實為氧氣 O₂）。'
    : '正極集氣量尚不足（請通電並加入助電解質累積氣體）。';

  let state: PhysicalState<number>;
  if (voltageV === 0) {
    state = physicalPausedCondition('直流電源電壓為 0 V，尚未通電進行電解', {
      unit: 'mL',
    });
  } else if (!electrolyteAdded) {
    state = physicalPausedCondition('純水幾乎不導電，請加入少量氫氧化鈉以協助導電', {
      unit: 'mL',
    });
  } else if (elapsedSec === 0) {
    state = physicalPausedCondition('已就緒待命，點擊「開始」或「單步」進行水電解產氣', {
      unit: 'mL',
    });
  } else if (remainingWaterMassG > 0) {
    state = physicalRunning('水電解進行中（負極 H₂ : 正極 O₂ = 2 : 1）', {
      previewValue: cathodeVolumeMl,
      unit: 'mL',
      precision: 1,
    });
  } else {
    state = physicalValue(cathodeVolumeMl, {
      unit: 'mL',
      precision: 1,
      label: '負極氫氣總體積',
    });
  }

  return {
    initialWaterMassG,
    voltageV,
    electrolyteAdded,
    elapsedSec,
    reactedWaterMassG,
    remainingWaterMassG,
    producedH2MassG,
    producedO2MassG,
    totalMassAfterG,
    massConservationErrorG,
    cathodeGasFormula: 'H2',
    anodeGasFormula: 'O2',
    cathodeVolumeMl,
    anodeVolumeMl,
    volumeRatioH2ToO2State,
    massRatioO2ToH2State,
    canTestGases,
    cathodeTestZh,
    anodeTestZh,
    state,
  };
}

// ==================== 3. 原子與離子建構器幾何／挑戰輔助函式（供子實驗 2 使用） ====================

export interface ShellElectronCoord {
  shellIndex: number; // 0..3
  electronIndexInShell: number;
  x: number;
  y: number;
  radius: number;
}

/**
 * 計算 2-8-8-2 同心圓殼層上每顆電子的確定性 SVG 座標
 */
export function computeShellElectronPositions(
  paddedShells: readonly [number, number, number, number],
  centerX: number,
  centerY: number,
  shellRadii: readonly [number, number, number, number] = [56, 86, 116, 146],
): ShellElectronCoord[] {
  const coords: ShellElectronCoord[] = [];
  for (let s = 0; s < 4; s++) {
    const count = paddedShells[s] ?? 0;
    const radius = shellRadii[s];
    const startAngle = -Math.PI / 2 + s * (Math.PI / 11);
    for (let i = 0; i < count; i++) {
      const angle = startAngle + (i / count) * Math.PI * 2;
      coords.push({
        shellIndex: s,
        electronIndexInShell: i,
        x: centerX + radius * Math.cos(angle),
        y: centerY + radius * Math.sin(angle),
        radius,
      });
    }
  }
  return coords;
}

export interface AtomStabilitySummary {
  isOctetOrFullOuterShell: boolean;
  stabilityTitleZh: string;
  stabilityDetailZh: string;
  nuclearNoteZh: string;
}

/**
 * 依原子分析結果產生符合國中理化程度的八隅體與電子組態提示
 */
export function getAtomStabilityHintZh(analysis: AtomAnalysisResult): AtomStabilitySummary {
  if (analysis.state.kind !== 'value' || !analysis.element || !analysis.electronDistribution) {
    const reason =
      analysis.state.kind === 'invalid' || analysis.state.kind === 'unmodeled'
        ? analysis.state.reason
        : '請放入至少 1 顆質子以組成原子核';
    return {
      isOctetOrFullOuterShell: false,
      stabilityTitleZh: '尚未形成有效原子',
      stabilityDetailZh: reason,
      nuclearNoteZh: '原子序 Z 由原子核內質子數決定。',
    };
  }

  const { element, netCharge, electronDistribution, massNumber } = analysis;
  const valence = electronDistribution.valenceElectrons;
  const electronCount = electronDistribution.electronCount;
  const neutrons = (massNumber ?? element.atomicNumber) - element.atomicNumber;

  let nuclearNoteZh = `質子數 Z = ${element.atomicNumber} 決定元素為「${element.nameZh} (${element.symbol})」；質量數 A = ${massNumber}。`;
  if (element.atomicNumber >= 2 && neutrons === 0) {
    nuclearNoteZh += '（提醒：多質子原子核通常需要中子協助穩定原子核！）';
  }

  if (electronCount === 0) {
    return {
      isOctetOrFullOuterShell: false,
      stabilityTitleZh: '裸露原子核（無核外電子）',
      stabilityDetailZh: `目前核外電子數為 0，呈現 +${netCharge} 電荷；例如氫離子 H⁺ 即為單一質子。`,
      nuclearNoteZh,
    };
  }

  if (analysis.isStableOctet) {
    const configLabel = electronCount === 2 ? '第一層 2 個全滿（氦組態）' : '最外層達 8 電子八隅體穩定組態';
    const ionText =
      netCharge === 0
        ? '本身即為鈍氣原子，化學性質極安定。'
        : netCharge! > 0
          ? `失去 ${netCharge} 個電子形成 ${analysis.ionNotation} 陽離子，達到穩定組態。`
          : `獲得 ${Math.abs(netCharge!)} 個電子形成 ${analysis.ionNotation} 陰離子，達到穩定組態。`;
    return {
      isOctetOrFullOuterShell: true,
      stabilityTitleZh: `穩定電子組態（${configLabel}）`,
      stabilityDetailZh: ionText,
      nuclearNoteZh,
    };
  }

  let tendencyZh: string;
  if (valence <= 3) {
    tendencyZh = `最外層有 ${valence} 個價電子（少於 4 個），較容易失去電子形成帶正電的陽離子以達穩定組態。`;
  } else if (valence >= 5) {
    const needed = 8 - valence;
    tendencyZh = `最外層有 ${valence} 個價電子，傾向再獲得或共用 ${needed} 個電子以湊滿 8 個（八隅體）。`;
  } else {
    tendencyZh = '最外層有 4 個價電子（如碳／矽），常以共用電子的方式與其他原子結合。';
  }

  return {
    isOctetOrFullOuterShell: false,
    stabilityTitleZh: `最外層有 ${valence} 個電子`,
    stabilityDetailZh: tendencyZh,
    nuclearNoteZh,
  };
}

export interface AtomIonChallengeTarget {
  id: string;
  titleZh: string;
  protons: number;
  expectedCharge: number;
  expectedMassNumber?: number;
}

export interface AtomIonChallengeCheck {
  isProtonsMatch: boolean;
  isChargeMatch: boolean;
  isMassMatch: boolean;
  isCompleted: boolean;
  feedbackZh: string;
}

/**
 * 檢核學生在建構器組出的原子／離子是否符合目標條件（供子實驗 2 與任務系統使用）
 */
export function evaluateAtomIonChallenge(
  comp: AtomComposition,
  target: AtomIonChallengeTarget,
): AtomIonChallengeCheck {
  const analysis = analyzeAtom(comp);
  if (analysis.state.kind !== 'value' || analysis.atomicNumber === null || analysis.netCharge === null) {
    return {
      isProtonsMatch: false,
      isChargeMatch: false,
      isMassMatch: false,
      isCompleted: false,
      feedbackZh: '請先放入 1–20 個質子組成有效原子。',
    };
  }

  const isProtonsMatch = analysis.atomicNumber === target.protons;
  const isChargeMatch = analysis.netCharge === target.expectedCharge;
  const isMassMatch =
    target.expectedMassNumber === undefined || analysis.massNumber === target.expectedMassNumber;
  const isCompleted = isProtonsMatch && isChargeMatch && isMassMatch;

  if (isCompleted) {
    return {
      isProtonsMatch,
      isChargeMatch,
      isMassMatch,
      isCompleted: true,
      feedbackZh: `建構成功！完成 ${target.titleZh}（${analysis.ionNotation}，質量數 A = ${analysis.massNumber}）。`,
    };
  }

  const missingHints: string[] = [];
  if (!isProtonsMatch) {
    missingHints.push(`質子數應為 ${target.protons}（決定元素種類）`);
  }
  if (!isChargeMatch) {
    missingHints.push(
      `淨電荷應為 ${target.expectedCharge > 0 ? `+${target.expectedCharge}` : target.expectedCharge}（請調整電子數）`,
    );
  }
  if (!isMassMatch) {
    missingHints.push(`質量數 A 應為 ${target.expectedMassNumber}（請調整中子數）`);
  }

  return {
    isProtonsMatch,
    isChargeMatch,
    isMassMatch,
    isCompleted: false,
    feedbackZh: `尚未達標：${missingHints.join('；')}。`,
  };
}

// ==================== 4. 鹼金屬（Li, Na, K）投入水中反應劇烈度模型（供 T17 子實驗 3 復用） ====================

export type AlkaliMetalSymbol = 'Li' | 'Na' | 'K';

export interface AlkaliMetalWaterReactionResult {
  symbol: string;
  nameZh: string;
  atomicNumber: number | null;
  electronShells: readonly number[];
  shellCount: number;
  valenceElectrons: number;
  /** 反應劇烈度等級：Li(1) < Na(2) < K(3) */
  reactivityIndex: number | null;
  /** 模擬參考條件下產氫速率 (mL/s，以標準 0.5 g 金屬塊於 25°C 水面為基準) */
  hydrogenRateMlPerSec: number | null;
  /** 水面反應預估表面溫度 (°C) */
  peakSurfaceTempC: number | null;
  floatsOnWater: boolean;
  meltsIntoSphere: boolean;
  ignitesSpontaneously: boolean;
  flameColorZh: string | null;
  gasProducedFormula: 'H2' | null;
  hydroxideProductFormula: string | null;
  phenolphthaleinColorZh: string | null;
  phenomenonSummaryZh: string;
  state: PhysicalState<number>;
}

interface AlkaliMetalWaterSpec {
  symbol: AlkaliMetalSymbol;
  reactivityIndex: number;
  baseH2RateMlPerSec: number;
  peakSurfaceTempC: number;
  meltsIntoSphere: boolean;
  ignitesSpontaneously: boolean;
  flameColorZh: string | null;
  hydroxideProductFormula: string;
  phenomenonSummaryZh: string;
}

const ALKALI_METAL_SPECS: Readonly<Record<AlkaliMetalSymbol, AlkaliMetalWaterSpec>> = {
  Li: {
    symbol: 'Li',
    reactivityIndex: 1,
    baseH2RateMlPerSec: 12,
    peakSurfaceTempC: 72,
    meltsIntoSphere: false,
    ignitesSpontaneously: false,
    flameColorZh: null,
    hydroxideProductFormula: 'LiOH',
    phenomenonSummaryZh: '浮於水面緩慢移動並持續冒出氫氣氣泡，不熔成球狀亦不自燃；水溶液呈鹼性使酚酞變粉紅。',
  },
  Na: {
    symbol: 'Na',
    reactivityIndex: 2,
    baseH2RateMlPerSec: 38,
    peakSurfaceTempC: 118,
    meltsIntoSphere: true,
    ignitesSpontaneously: false,
    flameColorZh: '劇烈放熱偶見黃火花（點燃時呈黃色焰色）',
    hydroxideProductFormula: 'NaOH',
    phenomenonSummaryZh: '浮於水面立即熔化成銀色小球，伴隨嘶嘶聲快速竄動並劇烈產生氫氣；溶液使酚酞變桃紅色。',
  },
  K: {
    symbol: 'K',
    reactivityIndex: 3,
    baseH2RateMlPerSec: 85,
    peakSurfaceTempC: 420,
    meltsIntoSphere: true,
    ignitesSpontaneously: true,
    flameColorZh: '淡紫色火焰',
    hydroxideProductFormula: 'KOH',
    phenomenonSummaryZh: '投入水中反應最劇烈，瞬間產生大量氫氣並直接點燃發出淡紫色火焰；溶液呈強鹼性使酚酞變桃紅色。',
  },
};

/**
 * 評估鹼金屬（Li, Na, K）投入水中反應現象與劇烈度（同族活性 Li < Na < K）
 */
export function evaluateAlkaliMetalWaterReaction(
  symbol: string,
  options?: { waterTempC?: number; metalMassG?: number },
): AlkaliMetalWaterReactionResult {
  const waterTempC = options?.waterTempC ?? 25;
  const metalMassG = options?.metalMassG ?? 0.5;

  if (
    !Number.isFinite(waterTempC) ||
    !Number.isFinite(metalMassG) ||
    waterTempC < 0 ||
    waterTempC > 100 ||
    metalMassG <= 0
  ) {
    return {
      symbol,
      nameZh: symbol,
      atomicNumber: null,
      electronShells: [],
      shellCount: 0,
      valenceElectrons: 0,
      reactivityIndex: null,
      hydrogenRateMlPerSec: null,
      peakSurfaceTempC: null,
      floatsOnWater: false,
      meltsIntoSphere: false,
      ignitesSpontaneously: false,
      flameColorZh: null,
      gasProducedFormula: null,
      hydroxideProductFormula: null,
      phenolphthaleinColorZh: null,
      phenomenonSummaryZh: '液態水溫度須介於 0–100 °C 且金屬塊質量須大於 0 g。',
      state: physicalInvalid('液態水溫度須介於 0–100 °C 且金屬塊質量須大於 0 g'),
    };
  }

  if (symbol !== 'Li' && symbol !== 'Na' && symbol !== 'K') {
    return {
      symbol,
      nameZh: getElementBySymbol(symbol)?.nameZh ?? symbol,
      atomicNumber: getElementBySymbol(symbol)?.atomicNumber ?? null,
      electronShells: getElementBySymbol(symbol)?.electronShells ?? [],
      shellCount: getElementBySymbol(symbol)?.electronShells.length ?? 0,
      valenceElectrons: getElementBySymbol(symbol)?.valenceElectrons ?? 0,
      reactivityIndex: null,
      hydrogenRateMlPerSec: null,
      peakSurfaceTempC: null,
      floatsOnWater: false,
      meltsIntoSphere: false,
      ignitesSpontaneously: false,
      flameColorZh: null,
      gasProducedFormula: null,
      hydroxideProductFormula: null,
      phenolphthaleinColorZh: null,
      phenomenonSummaryZh: '此鹼金屬水面反應模型僅收錄 Li、Na、K 三種鹼金屬。',
      state: physicalUnmodeled('此元素未收錄於鹼金屬 (Li, Na, K) 投入水中反應模型'),
    };
  }

  const element = getElementBySymbol(symbol)!;
  const spec = ALKALI_METAL_SPECS[symbol];
  const tempFactor = 1 + (waterTempC - 25) * 0.008;
  const massFactor = metalMassG / 0.5;
  const hydrogenRateMlPerSec = Number(
    (spec.baseH2RateMlPerSec * tempFactor * massFactor).toFixed(2),
  );

  return {
    symbol: element.symbol,
    nameZh: element.nameZh,
    atomicNumber: element.atomicNumber,
    electronShells: element.electronShells,
    shellCount: element.electronShells.length,
    valenceElectrons: element.valenceElectrons,
    reactivityIndex: spec.reactivityIndex,
    hydrogenRateMlPerSec,
    peakSurfaceTempC: spec.peakSurfaceTempC,
    floatsOnWater: true,
    meltsIntoSphere: spec.meltsIntoSphere,
    ignitesSpontaneously: spec.ignitesSpontaneously,
    flameColorZh: spec.flameColorZh,
    gasProducedFormula: 'H2',
    hydroxideProductFormula: spec.hydroxideProductFormula,
    phenolphthaleinColorZh: '粉紅／桃紅色（鹼性）',
    phenomenonSummaryZh: spec.phenomenonSummaryZh,
    state: physicalValue(hydrogenRateMlPerSec, {
      unit: 'mL/s',
      precision: 2,
      label: `${element.nameZh}產氫速率`,
    }),
  };
}

/**
 * 依對水反應劇烈度由弱到強排序（Li < Na < K）
 */
export function sortAlkaliMetalsByWaterReactivity(
  symbols: readonly AlkaliMetalSymbol[] = ['K', 'Li', 'Na'],
): AlkaliMetalSymbol[] {
  return [...symbols].sort(
    (a, b) => ALKALI_METAL_SPECS[a].reactivityIndex - ALKALI_METAL_SPECS[b].reactivityIndex,
  );
}

// ==================== 5. 微觀分子與離子晶格組裝驗證器（供 T17 子實驗 3 復用） ====================

export type M06TargetSpeciesId = 'H2O' | 'CO2' | 'O2' | 'CH4' | 'NaCl';

export type MatterSubstanceClass = 'element' | 'compound';

export type AssemblyStructureKind = 'molecule' | 'ionic_lattice';

export interface M06MoleculeTargetSpec {
  id: M06TargetSpeciesId;
  formulaDisplay: string;
  nameZh: string;
  substanceClass: MatterSubstanceClass;
  structureKind: AssemblyStructureKind;
  expectedUnitAtoms: Readonly<Record<string, number>>;
  geometryLabelZh: string;
  descriptionZh: string;
}

export const M06_MOLECULE_TARGETS: readonly M06MoleculeTargetSpec[] = [
  {
    id: 'H2O',
    formulaDisplay: 'H₂O',
    nameZh: '水分子',
    substanceClass: 'compound',
    structureKind: 'molecule',
    expectedUnitAtoms: { H: 2, O: 1 },
    geometryLabelZh: '彎曲形（2 個氫原子與 1 個氧原子結合）',
    descriptionZh: '由氫、氧兩種元素以 2:1 原子數結合而成的純物質（化合物）。',
  },
  {
    id: 'CO2',
    formulaDisplay: 'CO₂',
    nameZh: '二氧化碳分子',
    substanceClass: 'compound',
    structureKind: 'molecule',
    expectedUnitAtoms: { C: 1, O: 2 },
    geometryLabelZh: '直線形（1 個碳原子在中央，兩側各接 1 個氧原子）',
    descriptionZh: '由碳、氧兩種元素以 1:2 原子數結合而成的純物質（化合物）。',
  },
  {
    id: 'O2',
    formulaDisplay: 'O₂',
    nameZh: '氧氣分子',
    substanceClass: 'element',
    structureKind: 'molecule',
    expectedUnitAtoms: { O: 2 },
    geometryLabelZh: '雙原子分子（2 個相同氧原子結合）',
    descriptionZh: '只含氧一種元素，由兩個氧原子結合而成的純物質（元素）。',
  },
  {
    id: 'CH4',
    formulaDisplay: 'CH₄',
    nameZh: '甲烷分子',
    substanceClass: 'compound',
    structureKind: 'molecule',
    expectedUnitAtoms: { C: 1, H: 4 },
    geometryLabelZh: '正四面體形（1 個碳原子中心接 4 個氫原子）',
    descriptionZh: '天然氣主要成分，由碳與氫以 1:4 原子數結合的化合物分子。',
  },
  {
    id: 'NaCl',
    formulaDisplay: 'NaCl（離子晶格）',
    nameZh: '氯化鈉晶格',
    substanceClass: 'compound',
    structureKind: 'ionic_lattice',
    expectedUnitAtoms: { Na: 1, Cl: 1 },
    geometryLabelZh: '正負離子 1:1 交替排列立方晶格（無獨立單一分子）',
    descriptionZh: '由鈉離子 Na⁺ 與氯離子 Cl⁻ 以 1:1 比例規則交替堆積而成的離子化合物晶格。',
  },
] as const;

export function getMoleculeTargetSpec(id: M06TargetSpeciesId): M06MoleculeTargetSpec {
  const found = M06_MOLECULE_TARGETS.find((item) => item.id === id);
  if (!found) {
    throw new Error(`Unknown molecule target id: ${id}`);
  }
  return found;
}

export type MoleculeValidationStatus =
  | 'valid'
  | 'empty'
  | 'invalid_input'
  | 'extra_element'
  | 'wrong_ratio'
  | 'multiple_units';

export interface MoleculeAssemblyValidationResult {
  targetId: M06TargetSpeciesId;
  target: M06MoleculeTargetSpec;
  isValid: boolean;
  status: MoleculeValidationStatus;
  substanceClass: MatterSubstanceClass;
  structureKind: AssemblyStructureKind;
  normalizedCounts: Record<string, number>;
  unitCount: number;
  feedbackZh: string;
  state: PhysicalState<boolean>;
}

/**
 * 驗證微觀分子／離子晶格組裝是否符合目標化學式比例（支援 H2O、CO2、O2、CH4 與 NaCl 晶格）
 */
export function validateMoleculeAssembly(
  targetId: M06TargetSpeciesId,
  atomCounts: Readonly<Record<string, number>>,
): MoleculeAssemblyValidationResult {
  const target = getMoleculeTargetSpec(targetId);
  const normalized: Record<string, number> = {};

  for (const [symbol, rawCount] of Object.entries(atomCounts)) {
    if (!Number.isInteger(rawCount) || rawCount < 0) {
      return {
        targetId,
        target,
        isValid: false,
        status: 'invalid_input',
        substanceClass: target.substanceClass,
        structureKind: target.structureKind,
        normalizedCounts: {},
        unitCount: 0,
        feedbackZh: `元素 ${symbol} 的原子數量須為非負整數`,
        state: physicalInvalid('分子組裝之原子數須為非負整數'),
      };
    }
    if (rawCount > 0) {
      normalized[symbol] = rawCount;
    }
  }

  const presentSymbols = Object.keys(normalized);
  if (presentSymbols.length === 0) {
    return {
      targetId,
      target,
      isValid: false,
      status: 'empty',
      substanceClass: target.substanceClass,
      structureKind: target.structureKind,
      normalizedCounts: normalized,
      unitCount: 0,
      feedbackZh: `組裝盤目前為空，請放入原子組成 ${target.formulaDisplay}。`,
      state: physicalPausedCondition('組裝盤尚未放入任何原子'),
    };
  }

  const expected = target.expectedUnitAtoms;
  const expectedSymbols = Object.keys(expected);

  // 檢查是否包含目標化學式以外的元素
  const unexpected = presentSymbols.filter((sym) => !(sym in expected));
  if (unexpected.length > 0) {
    return {
      targetId,
      target,
      isValid: false,
      status: 'extra_element',
      substanceClass: target.substanceClass,
      structureKind: target.structureKind,
      normalizedCounts: normalized,
      unitCount: 0,
      feedbackZh: `${target.nameZh} (${target.formulaDisplay}) 不含 ${unexpected.join('、')} 原子，請移除多餘元素。`,
      state: physicalValue(false),
    };
  }

  // 檢查是否有缺少的必要元素
  const missing = expectedSymbols.filter((sym) => (normalized[sym] ?? 0) === 0);
  if (missing.length > 0) {
    return {
      targetId,
      target,
      isValid: false,
      status: 'wrong_ratio',
      substanceClass: target.substanceClass,
      structureKind: target.structureKind,
      normalizedCounts: normalized,
      unitCount: 0,
      feedbackZh: `尚缺少 ${missing.join('、')} 原子，無法構成 ${target.formulaDisplay}。`,
      state: physicalValue(false),
    };
  }

  // 計算各元素的倍數是否一致
  const ratios = expectedSymbols.map((sym) => normalized[sym] / expected[sym]);
  const firstRatio = ratios[0];
  const sameProportionalRatio = ratios.every((r) => Math.abs(r - firstRatio) < 1e-9);

  if (!sameProportionalRatio || !Number.isInteger(firstRatio)) {
    const ratioDesc = expectedSymbols.map((s) => `${s}:${expected[s]}`).join('、');
    return {
      targetId,
      target,
      isValid: false,
      status: 'wrong_ratio',
      substanceClass: target.substanceClass,
      structureKind: target.structureKind,
      normalizedCounts: normalized,
      unitCount: 0,
      feedbackZh: `原子數比例錯誤！${target.formulaDisplay} 的組成比例須為 ${ratioDesc}。`,
      state: physicalValue(false),
    };
  }

  // NaCl 為離子晶格，任意 1:1 整數倍 (1:1、2:2、4:4...) 皆代表電中性晶格單元
  if (target.structureKind === 'ionic_lattice') {
    return {
      targetId,
      target,
      isValid: true,
      status: 'valid',
      substanceClass: target.substanceClass,
      structureKind: target.structureKind,
      normalizedCounts: normalized,
      unitCount: firstRatio,
      feedbackZh: `組裝正確！目前構成 ${firstRatio} 組電中性的 Na⁺ : Cl⁻ = 1 : 1 氯化鈉離子晶格單元。`,
      state: physicalValue(true),
    };
  }

  // 共價分子須精準符合 1 顆分子之原子數（避免將 H4O2 當成單一 H2O 分子）
  if (firstRatio !== 1) {
    return {
      targetId,
      target,
      isValid: false,
      status: 'multiple_units',
      substanceClass: target.substanceClass,
      structureKind: target.structureKind,
      normalizedCounts: normalized,
      unitCount: firstRatio,
      feedbackZh: `目前原子比例正確，但數量是 ${firstRatio} 個 ${target.formulaDisplay} 分子；請調整為單一 ${target.formulaDisplay} 分子的原子數。`,
      state: physicalValue(false),
    };
  }

  return {
    targetId,
    target,
    isValid: true,
    status: 'valid',
    substanceClass: target.substanceClass,
    structureKind: target.structureKind,
    normalizedCounts: normalized,
    unitCount: 1,
    feedbackZh: `組裝成功！完成 1 個 ${target.nameZh} (${target.formulaDisplay})，屬於純物質中的「${target.substanceClass === 'element' ? '元素' : '化合物'}」。`,
    state: physicalValue(true),
  };
}

export type MatterMacroCategory = 'pure_element' | 'pure_compound' | 'mixture';

/**
 * 依微觀容器內出現的粒子種類集合，判斷屬於「元素」、「化合物」或「混合物」（供 T17 復用）
 */
export function classifyParticleContainer(
  speciesIds: readonly M06TargetSpeciesId[],
): {
  category: MatterMacroCategory | null;
  categoryZh: string;
  explanationZh: string;
  state: PhysicalState<string>;
} {
  if (speciesIds.length === 0) {
    return {
      category: null,
      categoryZh: '尚未放入粒子',
      explanationZh: '請先放入至少一種粒子以判別純物質或混合物。',
      state: physicalPausedCondition('容器內尚無粒子'),
    };
  }

  const unique = Array.from(new Set(speciesIds));
  if (unique.length > 1) {
    return {
      category: 'mixture',
      categoryZh: '混合物',
      explanationZh: `容器內同時混有 ${unique.length} 種不同分子／物質，屬於混合物（非純物質）。`,
      state: physicalValue('mixture'),
    };
  }

  const onlySpec = getMoleculeTargetSpec(unique[0]);
  if (onlySpec.substanceClass === 'element') {
    return {
      category: 'pure_element',
      categoryZh: '純物質（元素）',
      explanationZh: `只含單一種分子 ${onlySpec.formulaDisplay}，且由同一種元素原子組成，屬於元素。`,
      state: physicalValue('pure_element'),
    };
  }

  return {
    category: 'pure_compound',
    categoryZh: '純物質（化合物）',
    explanationZh: `只含單一種物質 ${onlySpec.formulaDisplay}，且由兩種以上不同元素以固定比例結合，屬於化合物。`,
    state: physicalValue('pure_compound'),
  };
}
