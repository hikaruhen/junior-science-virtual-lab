/**
 * M08 電解質、酸鹼鹽、反應速率與化學平衡 — 純函式科學模型（零 React / DOM 依賴）
 * 復用 chemistryEngine.ts（pH、指示劑、中和放熱）與 particleEngine.ts（電解質離子、活化能）。
 */
import {
  computeStrongAcidBaseNeutralization,
  evaluatePHAndIndicators,
  type NeutralizationThermalResult,
  type PHIndicatorAnalysis,
} from '../../engines/chemistryEngine';
import {
  ABSOLUTE_ZERO_C,
  DEFAULT_ACTIVATION_ENERGY,
  ELECTROLYTE_SPECS,
  celsiusToKelvin,
  toNormalizedKineticIndex,
  type ElectrolyteId,
} from '../../engines/particleEngine';
import {
  physicalInvalid,
  physicalPausedCondition,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PhysicalState,
} from '../../types/simulation';

// ==================== 1. 電解質導電與離子解離電中性 ====================

export type ConductivitySpecimenId =
  | 'hcl_aq'
  | 'naoh_aq'
  | 'nacl_aq'
  | 'ch3cooh_aq'
  | 'cacl2_aq'
  | 'sugar_aq'
  | 'ethanol_aq'
  | 'nacl_solid';

export type ElectrolyteCategory =
  | 'acidic_electrolyte'
  | 'basic_electrolyte'
  | 'neutral_electrolyte'
  | 'non_electrolyte';

export type BulbBrightness = 'bright' | 'dim' | 'off';

export interface ConductivitySpecimenSpec {
  id: ConductivitySpecimenId;
  nameZh: string;
  formula: string;
  phaseLabel: string;
  isElectrolyte: boolean;
  isAqueous: boolean;
  hasFreeIons: boolean;
  strength: 'strong' | 'weak' | 'none';
  pH: number | null;
  category: ElectrolyteCategory;
  particleElectrolyteId: ElectrolyteId | null;
  cationLabel: string;
  cationCharge: number;
  cationCount: number;
  anionLabel: string;
  anionCharge: number;
  anionCount: number;
  neutralMoleculeLabel: string | null;
  neutralMoleculeCount: number;
  electrodeObservationZh: string;
  explanationZh: string;
}

export const CONDUCTIVITY_SPECIMENS: readonly ConductivitySpecimenSpec[] = [
  {
    id: 'hcl_aq',
    nameZh: '鹽酸水溶液',
    formula: 'HCl(aq)',
    phaseLabel: '水溶液',
    isElectrolyte: true,
    isAqueous: true,
    hasFreeIons: true,
    strength: 'strong',
    pH: 1.0,
    category: 'acidic_electrolyte',
    particleElectrolyteId: 'HCl',
    cationLabel: 'H⁺',
    cationCharge: 1,
    cationCount: 6,
    anionLabel: 'Cl⁻',
    anionCharge: -1,
    anionCount: 6,
    neutralMoleculeLabel: null,
    neutralMoleculeCount: 0,
    electrodeObservationZh: '燈泡強亮，電極附近可見細微氣泡',
    explanationZh: '氯化氫溶於水完全解離為 H⁺ 與 Cl⁻，自由移動離子多且維持電中性。',
  },
  {
    id: 'naoh_aq',
    nameZh: '氫氧化鈉水溶液',
    formula: 'NaOH(aq)',
    phaseLabel: '水溶液',
    isElectrolyte: true,
    isAqueous: true,
    hasFreeIons: true,
    strength: 'strong',
    pH: 13.0,
    category: 'basic_electrolyte',
    particleElectrolyteId: 'NaOH',
    cationLabel: 'Na⁺',
    cationCharge: 1,
    cationCount: 6,
    anionLabel: 'OH⁻',
    anionCharge: -1,
    anionCount: 6,
    neutralMoleculeLabel: null,
    neutralMoleculeCount: 0,
    electrodeObservationZh: '燈泡強亮，石蕊試紙呈藍色',
    explanationZh: '氫氧化鈉溶於水完全解離為 Na⁺ 與 OH⁻，正負總電荷相等。',
  },
  {
    id: 'nacl_aq',
    nameZh: '食鹽水',
    formula: 'NaCl(aq)',
    phaseLabel: '水溶液',
    isElectrolyte: true,
    isAqueous: true,
    hasFreeIons: true,
    strength: 'strong',
    pH: 7.0,
    category: 'neutral_electrolyte',
    particleElectrolyteId: 'NaCl',
    cationLabel: 'Na⁺',
    cationCharge: 1,
    cationCount: 6,
    anionLabel: 'Cl⁻',
    anionCharge: -1,
    anionCount: 6,
    neutralMoleculeLabel: null,
    neutralMoleculeCount: 0,
    electrodeObservationZh: '燈泡強亮，溶液呈中性',
    explanationZh: '食鹽溶於水後，結晶中的 Na⁺ 與 Cl⁻ 脫離晶格束縛而自由移動導電。',
  },
  {
    id: 'ch3cooh_aq',
    nameZh: '醋酸水溶液',
    formula: 'CH₃COOH(aq)',
    phaseLabel: '水溶液',
    isElectrolyte: true,
    isAqueous: true,
    hasFreeIons: true,
    strength: 'weak',
    pH: 3.2,
    category: 'acidic_electrolyte',
    particleElectrolyteId: 'HCl',
    cationLabel: 'H⁺',
    cationCharge: 1,
    cationCount: 2,
    anionLabel: 'CH₃COO⁻',
    anionCharge: -1,
    anionCount: 2,
    neutralMoleculeLabel: 'CH₃COOH',
    neutralMoleculeCount: 8,
    electrodeObservationZh: '燈泡微亮（弱電解質，部分解離）',
    explanationZh: '醋酸僅部分解離出 H⁺ 與 CH₃COO⁻，多數仍以分子形式存在，導電度較低。',
  },
  {
    id: 'cacl2_aq',
    nameZh: '氯化鈣水溶液',
    formula: 'CaCl₂(aq)',
    phaseLabel: '水溶液',
    isElectrolyte: true,
    isAqueous: true,
    hasFreeIons: true,
    strength: 'strong',
    pH: 7.0,
    category: 'neutral_electrolyte',
    particleElectrolyteId: 'CaCl2',
    cationLabel: 'Ca²⁺',
    cationCharge: 2,
    cationCount: 4,
    anionLabel: 'Cl⁻',
    anionCharge: -1,
    anionCount: 8,
    neutralMoleculeLabel: null,
    neutralMoleculeCount: 0,
    electrodeObservationZh: '燈泡強亮，陰陽離子數比 1:2 仍保持電中性',
    explanationZh: '1 個 Ca²⁺ 帶 +2 電荷，需搭配 2 個 Cl⁻（總電荷 -2），離子數不相等但總電量為 0。',
  },
  {
    id: 'sugar_aq',
    nameZh: '蔗糖水溶液',
    formula: 'C₁₂H₂₂O₁₁(aq)',
    phaseLabel: '水溶液',
    isElectrolyte: false,
    isAqueous: true,
    hasFreeIons: false,
    strength: 'none',
    pH: 7.0,
    category: 'non_electrolyte',
    particleElectrolyteId: null,
    cationLabel: '',
    cationCharge: 0,
    cationCount: 0,
    anionLabel: '',
    anionCharge: 0,
    anionCount: 0,
    neutralMoleculeLabel: 'C₁₂H₂₂O₁₁',
    neutralMoleculeCount: 10,
    electrodeObservationZh: '燈泡完全不亮，無氣泡',
    explanationZh: '蔗糖雖溶於水但以中性分子分散，無法解離出自由移動的陰陽離子。',
  },
  {
    id: 'ethanol_aq',
    nameZh: '酒精水溶液',
    formula: 'C₂H₅OH(aq)',
    phaseLabel: '水溶液',
    isElectrolyte: false,
    isAqueous: true,
    hasFreeIons: false,
    strength: 'none',
    pH: 7.0,
    category: 'non_electrolyte',
    particleElectrolyteId: null,
    cationLabel: '',
    cationCharge: 0,
    cationCount: 0,
    anionLabel: '',
    anionCharge: 0,
    anionCount: 0,
    neutralMoleculeLabel: 'C₂H₅OH',
    neutralMoleculeCount: 10,
    electrodeObservationZh: '燈泡完全不亮，呈中性',
    explanationZh: '酒精（乙醇）為分子化合物，溶於水不解離出離子，屬於非電解質。',
  },
  {
    id: 'nacl_solid',
    nameZh: '固態食鹽晶體',
    formula: 'NaCl(s)',
    phaseLabel: '乾燥固體',
    isElectrolyte: true,
    isAqueous: false,
    hasFreeIons: false,
    strength: 'strong',
    pH: null,
    category: 'neutral_electrolyte',
    particleElectrolyteId: 'NaCl',
    cationLabel: 'Na⁺',
    cationCharge: 1,
    cationCount: 6,
    anionLabel: 'Cl⁻',
    anionCharge: -1,
    anionCount: 6,
    neutralMoleculeLabel: null,
    neutralMoleculeCount: 0,
    electrodeObservationZh: '燈泡不亮！離子受限於固態晶格無法自由移動',
    explanationZh: '食鹽雖為電解質，但乾燥固態時 Na⁺ 與 Cl⁻ 被規則晶格固定而不能移動，需溶於水或熔融才能導電。',
  },
] as const;

export interface ConductivityEvaluationResult {
  spec: ConductivitySpecimenSpec;
  isPowerOn: boolean;
  bulbBrightness: BulbBrightness;
  conductsElectricity: boolean;
  relativeCurrentIndex: number;
  phAnalysis: PHIndicatorAnalysis | null;
  phDisplayState: PhysicalState<number>;
  totalPositiveCharge: number;
  totalNegativeCharge: number;
  netCharge: number;
  isElectricallyNeutral: boolean;
  electroneutralityText: string;
  conductivityState: PhysicalState<number>;
}

export function getConductivitySpecimen(
  id: ConductivitySpecimenId,
): ConductivitySpecimenSpec {
  return (
    CONDUCTIVITY_SPECIMENS.find((item) => item.id === id) ?? CONDUCTIVITY_SPECIMENS[0]
  );
}

/**
 * 評估樣本導電性、燈泡亮度、酸鹼指示劑表現與離子電中性
 */
export function evaluateConductivitySpecimen(
  specimenId: ConductivitySpecimenId,
  isPowerOn = true,
): ConductivityEvaluationResult {
  const spec = getConductivitySpecimen(specimenId);
  const totalPositiveCharge = spec.cationCount * spec.cationCharge;
  const totalNegativeCharge = spec.anionCount * spec.anionCharge;
  const netCharge = totalPositiveCharge + totalNegativeCharge;
  const isElectricallyNeutral = Math.abs(netCharge) <= 1e-9;

  const phAnalysis = spec.pH !== null ? evaluatePHAndIndicators(spec.pH) : null;
  const phDisplayState =
    spec.pH !== null && phAnalysis
      ? phAnalysis.state
      : physicalUnmodeled('乾燥固態樣本無法以水溶液 pH 指示劑測定');

  const conductsElectricity = isPowerOn && spec.hasFreeIons;
  const bulbBrightness: BulbBrightness = !conductsElectricity
    ? 'off'
    : spec.strength === 'strong'
      ? 'bright'
      : 'dim';
  const relativeCurrentIndex = !conductsElectricity
    ? 0
    : spec.strength === 'strong'
      ? spec.id === 'cacl2_aq'
        ? 1.15
        : 1.0
      : 0.25;

  const conductivityState = !isPowerOn
    ? physicalPausedCondition('電源開關尚未閉合，電路未形成迴路')
    : physicalValue(relativeCurrentIndex, { unit: '相對電流', precision: 2 });

  const electroneutralityText =
    spec.cationCount === 0
      ? '無解離陰陽離子（全為中性分子，總電量 = 0）'
      : `${spec.cationCount} × (${spec.cationCharge >= 0 ? '+' : ''}${spec.cationCharge}) + ${spec.anionCount} × (${spec.anionCharge}) = ${netCharge}`;

  return {
    spec,
    isPowerOn,
    bulbBrightness,
    conductsElectricity,
    relativeCurrentIndex,
    phAnalysis,
    phDisplayState,
    totalPositiveCharge,
    totalNegativeCharge,
    netCharge,
    isElectricallyNeutral,
    electroneutralityText,
    conductivityState,
  };
}

export interface UnknownBeakerSpec {
  id: 'unknown_a' | 'unknown_b' | 'unknown_c' | 'unknown_d' | 'unknown_e';
  label: string;
  mappedSpecimenId: ConductivitySpecimenId;
  expectedCategory: ElectrolyteCategory;
}

export const UNKNOWN_BEAKER_SPECS: readonly UnknownBeakerSpec[] = [
  { id: 'unknown_a', label: '未知液 A', mappedSpecimenId: 'hcl_aq', expectedCategory: 'acidic_electrolyte' },
  { id: 'unknown_b', label: '未知液 B', mappedSpecimenId: 'naoh_aq', expectedCategory: 'basic_electrolyte' },
  { id: 'unknown_c', label: '未知液 C', mappedSpecimenId: 'nacl_aq', expectedCategory: 'neutral_electrolyte' },
  { id: 'unknown_d', label: '未知液 D', mappedSpecimenId: 'sugar_aq', expectedCategory: 'non_electrolyte' },
  { id: 'unknown_e', label: '未知液 E', mappedSpecimenId: 'ethanol_aq', expectedCategory: 'non_electrolyte' },
] as const;

// ==================== 2. 酸鹼中和、指示劑、放熱與蒸發結晶 ====================

export interface NeutralizationExperimentInput {
  acidVolumeMl: number;
  baseVolumeMl: number;
  ambientTempC?: number;
  isEvaporated?: boolean;
}

export interface NeutralizationIonCounts {
  hPlus: number;
  ohMinus: number;
  naPlus: number;
  clMinus: number;
  waterProduced: number;
  netCharge: number;
}

export interface NeutralizationExperimentResult {
  isValid: boolean;
  thermal: NeutralizationThermalResult;
  ionCounts: NeutralizationIonCounts;
  hasSaltCrystal: boolean;
  crystalSummaryZh: string;
  statusLabelZh: string;
}

/**
 * 評估 HCl(aq) 與 NaOH(aq) 等當量基準（1.0 M，國中聚焦體積操作而非複雜莫耳濃度計算）之中和反應
 */
export function evaluateNeutralizationExperiment(
  input: NeutralizationExperimentInput,
): NeutralizationExperimentResult {
  const { acidVolumeMl, baseVolumeMl, ambientTempC = 25, isEvaporated = false } = input;
  const thermal = computeStrongAcidBaseNeutralization({
    acidVolumeMl,
    acidMolarity: 1.0,
    baseVolumeMl,
    baseMolarity: 1.0,
    ambientTempC,
  });

  if (!thermal.isValid) {
    return {
      isValid: false,
      thermal,
      ionCounts: {
        hPlus: 0,
        ohMinus: 0,
        naPlus: 0,
        clMinus: 0,
        waterProduced: 0,
        netCharge: 0,
      },
      hasSaltCrystal: false,
      crystalSummaryZh: '參數無效',
      statusLabelZh: '物理不成立',
    };
  }

  // 以每 2 mL 對應 1 單位模型粒子，清楚視覺化離子消長與電中性
  const clMinus = Math.round(acidVolumeMl / 2);
  const naPlus = Math.round(baseVolumeMl / 2);
  const waterProduced = Math.min(clMinus, naPlus);
  const hPlus = Math.max(0, clMinus - naPlus);
  const ohMinus = Math.max(0, naPlus - clMinus);
  const netCharge = hPlus + naPlus - (ohMinus + clMinus);

  const pH = thermal.phAnalysis.pH;
  const statusLabelZh =
    Math.abs(pH - 7) <= 0.15
      ? '恰好完全中和（中性，溫度達最高點）'
      : pH < 7
        ? '鹽酸過量（溶液仍呈酸性）'
        : '氫氧化鈉過量（溶液呈鹼性）';

  const hasSaltCrystal = isEvaporated && naPlus > 0 && clMinus > 0;
  const crystalSummaryZh = !isEvaporated
    ? '尚未加熱蒸發水分（離子仍溶於水溶液中）'
    : naPlus === clMinus && naPlus > 0
      ? '水分蒸發後析出純白食鹽晶體（氯化鈉 NaCl）'
      : naPlus > clMinus
        ? '蒸發後析出氯化鈉晶體與過量氫氧化鈉固體'
        : '過量氯化氫隨水蒸氣逸散，蒸發後析出氯化鈉晶體（NaCl）';

  return {
    isValid: true,
    thermal,
    ionCounts: {
      hPlus,
      ohMinus,
      naPlus,
      clMinus,
      waterProduced,
      netCharge,
    },
    hasSaltCrystal,
    crystalSummaryZh,
    statusLabelZh,
  };
}

// ==================== 3. 反應速率控制變因（大理岩、雙氧水、硫代硫酸鈉 1/t） ====================

export type MarbleParticleForm = 'block' | 'granule' | 'powder';

export interface MarbleReactionInput {
  particleForm: MarbleParticleForm;
  hclConcentrationM: number;
  temperatureC: number;
  elapsedTimeS: number;
}

export interface MarbleReactionResult {
  isValid: boolean;
  surfaceAreaFactor: number;
  rateConstantPerS: number;
  initialRateMlPerS: number;
  maxGasVolumeMl: number;
  gasVolumeMl: number;
  completionRatio01: number;
  effectiveCollisionIndex: number;
  gasState: PhysicalState<number>;
}

const MARBLE_SURFACE_FACTORS: Record<MarbleParticleForm, number> = {
  block: 1.0,
  granule: 2.2,
  powder: 4.5,
};

/**
 * 大理岩（碳酸鈣）與鹽酸反應產氣速率模型：同質量大理岩下總產氣量相等，表面積與濃度只改變速率快慢
 */
export function evaluateMarbleHClReaction(
  input: MarbleReactionInput,
): MarbleReactionResult {
  const { particleForm, hclConcentrationM, temperatureC, elapsedTimeS } = input;
  const kelvinState = celsiusToKelvin(temperatureC);

  if (
    kelvinState.kind !== 'value' ||
    !Number.isFinite(hclConcentrationM) ||
    hclConcentrationM <= 0 ||
    !Number.isFinite(elapsedTimeS) ||
    elapsedTimeS < 0
  ) {
    return {
      isValid: false,
      surfaceAreaFactor: 0,
      rateConstantPerS: 0,
      initialRateMlPerS: 0,
      maxGasVolumeMl: 0,
      gasVolumeMl: 0,
      completionRatio01: 0,
      effectiveCollisionIndex: 0,
      gasState: physicalInvalid('鹽酸濃度須大於 0、時間不可為負且溫度須高於絕對零度'),
    };
  }

  const surfaceAreaFactor = MARBLE_SURFACE_FACTORS[particleForm];
  const tempFactor = Math.pow(2, (temperatureC - 25) / 10);
  const rateConstantPerS = 0.045 * surfaceAreaFactor * hclConcentrationM * tempFactor;
  const maxGasVolumeMl = 120;
  const completionRatio01 = 1 - Math.exp(-rateConstantPerS * elapsedTimeS);
  const gasVolumeMl = maxGasVolumeMl * completionRatio01;
  const initialRateMlPerS = maxGasVolumeMl * rateConstantPerS;
  const effectiveCollisionIndex = Math.min(100, surfaceAreaFactor * hclConcentrationM * tempFactor * 12);

  return {
    isValid: true,
    surfaceAreaFactor,
    rateConstantPerS,
    initialRateMlPerS,
    maxGasVolumeMl,
    gasVolumeMl,
    completionRatio01,
    effectiveCollisionIndex,
    gasState: physicalValue(gasVolumeMl, { unit: 'mL', precision: 1 }),
  };
}

export interface H2O2CatalysisInput {
  hasCatalyst: boolean;
  catalystMassG?: number;
  concentrationPct: number;
  elapsedTimeS: number;
}

export interface H2O2CatalysisResult {
  isValid: boolean;
  activationEnergyRelative: number;
  rateConstantPerS: number;
  maxOxygenVolumeMl: number;
  oxygenVolumeMl: number;
  catalystMassBeforeG: number;
  catalystMassAfterG: number;
  effectiveCollisionPercent: number;
  oxygenState: PhysicalState<number>;
}

/**
 * 雙氧水分解與二氧化錳催化模型：催化劑降低活化能提高速率，但反應前後自身質量不變且不增加最終總產氧量
 */
export function evaluateH2O2Catalysis(input: H2O2CatalysisInput): H2O2CatalysisResult {
  const { hasCatalyst, catalystMassG = 1.0, concentrationPct, elapsedTimeS } = input;
  if (
    !Number.isFinite(concentrationPct) ||
    concentrationPct <= 0 ||
    !Number.isFinite(elapsedTimeS) ||
    elapsedTimeS < 0 ||
    !Number.isFinite(catalystMassG) ||
    catalystMassG < 0
  ) {
    return {
      isValid: false,
      activationEnergyRelative: 1,
      rateConstantPerS: 0,
      maxOxygenVolumeMl: 0,
      oxygenVolumeMl: 0,
      catalystMassBeforeG: 0,
      catalystMassAfterG: 0,
      effectiveCollisionPercent: 0,
      oxygenState: physicalInvalid('雙氧水濃度須大於 0，時間與催化劑質量不可為負'),
    };
  }

  const effectiveCatalyst = hasCatalyst && catalystMassG > 0;
  const activationEnergyRelative = effectiveCatalyst ? 0.42 : 1.0;
  const rateConstantPerS =
    (effectiveCatalyst ? 0.16 : 0.004) * (concentrationPct / 6);
  const maxOxygenVolumeMl = 25 * concentrationPct;
  const oxygenVolumeMl = maxOxygenVolumeMl * (1 - Math.exp(-rateConstantPerS * elapsedTimeS));
  const catalystMassBeforeG = effectiveCatalyst ? catalystMassG : 0;
  const catalystMassAfterG = catalystMassBeforeG;
  const effectiveCollisionPercent = effectiveCatalyst
    ? Math.min(92, 48 + concentrationPct * 2.5)
    : Math.min(15, 3 + concentrationPct * 0.4);

  return {
    isValid: true,
    activationEnergyRelative,
    rateConstantPerS,
    maxOxygenVolumeMl,
    oxygenVolumeMl,
    catalystMassBeforeG,
    catalystMassAfterG,
    effectiveCollisionPercent,
    oxygenState: physicalValue(oxygenVolumeMl, { unit: 'mL', precision: 1 }),
  };
}

export interface ThiosulfateExperimentInput {
  temperatureC: number;
  concentrationLevel?: 'low' | 'standard' | 'high';
  elapsedTimeS: number;
}

export interface ThiosulfateExperimentResult {
  isValid: boolean;
  temperatureC: number;
  kelvin: number;
  obscureTimeS: number;
  reciprocalRatePerS: number;
  progressRatio01: number;
  crossVisibility01: number;
  isCrossObscured: boolean;
  effectiveCollisionPercent: number;
  kineticIndex: number;
  particleActivationEnergy: number;
  obscureTimeState: PhysicalState<number>;
  reciprocalRateState: PhysicalState<number>;
}

const CONCENTRATION_MULTIPLIER: Record<'low' | 'standard' | 'high', number> = {
  low: 0.65,
  standard: 1.0,
  high: 1.45,
};

/**
 * 硫代硫酸鈉 + 鹽酸遮蔽底部「＋」字記號反應速率模型（符合阿瑞尼士溫度規律，產出 t 與 1/t）
 */
export function evaluateThiosulfateObscuration(
  input: ThiosulfateExperimentInput,
): ThiosulfateExperimentResult {
  const {
    temperatureC,
    concentrationLevel = 'standard',
    elapsedTimeS,
  } = input;
  const kelvinState = celsiusToKelvin(temperatureC);

  if (
    kelvinState.kind !== 'value' ||
    !Number.isFinite(elapsedTimeS) ||
    elapsedTimeS < 0 ||
    temperatureC <= ABSOLUTE_ZERO_C
  ) {
    const err = physicalInvalid('溫度須高於絕對零度，且碼錶時間不可為負');
    return {
      isValid: false,
      temperatureC,
      kelvin: 0,
      obscureTimeS: 0,
      reciprocalRatePerS: 0,
      progressRatio01: 0,
      crossVisibility01: 1,
      isCrossObscured: false,
      effectiveCollisionPercent: 0,
      kineticIndex: 0,
      particleActivationEnergy: DEFAULT_ACTIVATION_ENERGY,
      obscureTimeState: err,
      reciprocalRateState: err,
    };
  }

  const kelvin = kelvinState.value;
  // 以 25°C (298.15 K) 標準濃度遮蔽時間 40.0 s 校準阿瑞尼士速率
  const refK = 298.15;
  const eaOverR = 5200;
  const arrheniusFactor = Math.exp(-eaOverR * (1 / kelvin - 1 / refK));
  const concFactor = CONCENTRATION_MULTIPLIER[concentrationLevel];
  const obscureTimeS = Math.max(1.2, 40.0 / (arrheniusFactor * concFactor));
  const reciprocalRatePerS = 1 / obscureTimeS;

  const progressRatio01 = Math.min(1.25, elapsedTimeS / obscureTimeS);
  const crossVisibility01 = Math.max(0, Math.exp(-2.6 * (elapsedTimeS / obscureTimeS)));
  const isCrossObscured = elapsedTimeS >= obscureTimeS - 1e-6;

  // 有效碰撞比例隨溫度依波茲曼因子指數遞增
  const effectiveCollisionPercent = Math.min(
    95,
    Math.max(2, 14 * arrheniusFactor * (concFactor ** 0.5)),
  );
  const kineticIndex = toNormalizedKineticIndex(
    0.5 * 84 * 84 * (kelvin / refK),
  );
  const particleActivationEnergy =
    DEFAULT_ACTIVATION_ENERGY / (concFactor ** 0.35);

  return {
    isValid: true,
    temperatureC,
    kelvin,
    obscureTimeS,
    reciprocalRatePerS,
    progressRatio01,
    crossVisibility01,
    isCrossObscured,
    effectiveCollisionPercent,
    kineticIndex,
    particleActivationEnergy,
    obscureTimeState: physicalValue(obscureTimeS, { unit: 's', precision: 2 }),
    reciprocalRateState: physicalValue(reciprocalRatePerS, {
      unit: 's⁻¹',
      precision: 4,
    }),
  };
}

export function buildThiosulfatePlotDataPoint(
  id: string,
  temperatureC: number,
  measuredTimeS: number,
): DataPoint {
  const rate = measuredTimeS > 0 ? 1 / measuredTimeS : 0;
  return {
    id,
    t: Number(temperatureC.toFixed(1)),
    series: {
      reciprocalRate: physicalValue(rate, {
        label: '反應速率 1/t (s⁻¹)',
        unit: 's⁻¹',
        precision: 4,
      }),
      obscureTimeS: physicalValue(measuredTimeS, {
        label: '遮蔽時間 t (s)',
        unit: 's',
        precision: 2,
      }),
    },
    note: `${temperatureC.toFixed(0)}°C 遮蔽時間 ${measuredTimeS.toFixed(2)} s`,
  };
}

// ==================== 4. 可逆反應與化學平衡移動（供 T21 子實驗 3 復用） ====================

export type EquilibriumSystemId = 'chromate_dichromate' | 'no2_n2o4';

export interface ChromateEquilibriumInput {
  /** 淨酸鹼調控指數：負值代表加鹼 (OH⁻ 消耗 H⁺)，正值代表加酸 (H⁺ 增加) */
  acidBaseShift: number;
}

export interface EquilibriumAnalysisResult {
  isValid: boolean;
  systemId: EquilibriumSystemId;
  dominantDirectionZh: string;
  shiftDirection: 'forward' | 'reverse' | 'balanced';
  forwardRatio01: number;
  reverseRatio01: number;
  solutionHex: string;
  colorNameZh: string;
  equationZh: string;
  state: PhysicalState<number>;
}

/**
 * 鉻酸鉀 / 二鉻酸鉀可逆平衡：2 CrO₄²⁻(黃) + 2 H⁺ ⇌ Cr₂O₇²⁻(橘紅) + H₂O
 */
export function evaluateChromateEquilibrium(
  input: ChromateEquilibriumInput,
): EquilibriumAnalysisResult {
  const { acidBaseShift } = input;
  if (!Number.isFinite(acidBaseShift)) {
    return {
      isValid: false,
      systemId: 'chromate_dichromate',
      dominantDirectionZh: '無效數值',
      shiftDirection: 'balanced',
      forwardRatio01: 0.5,
      reverseRatio01: 0.5,
      solutionHex: '#fbbf24',
      colorNameZh: '無效',
      equationZh: '2 CrO₄²⁻ + 2 H⁺ ⇌ Cr₂O₇²⁻ + H₂O',
      state: physicalInvalid('酸鹼調控量須為有限數值'),
    };
  }

  const clamped = Math.max(-5, Math.min(5, acidBaseShift));
  // acidBaseShift > 0 => H+ 增加 => 平衡向右 (橘紅色 Cr2O7^2-); < 0 => 加鹼 => 向左 (黃色 CrO4^2-)
  const forwardRatio01 = 1 / (1 + Math.exp(-0.9 * clamped));
  const reverseRatio01 = 1 - forwardRatio01;
  const shiftDirection =
    Math.abs(clamped) < 0.25 ? 'balanced' : clamped > 0 ? 'forward' : 'reverse';
  const dominantDirectionZh =
    shiftDirection === 'balanced'
      ? '維持動態平衡（正反應速率 r正 = 逆反應速率 r逆）'
      : shiftDirection === 'forward'
        ? '平衡向右移動（生成橘紅色 Cr₂O₇²⁻）'
        : '平衡向左移動（生成黃色 CrO₄²⁻）';

  // 顏色在黃色 (#facc15) 與橘紅色 (#ea580c) 之間平滑內插
  const r = Math.round(250 + (234 - 250) * forwardRatio01);
  const g = Math.round(204 + (88 - 204) * forwardRatio01);
  const b = Math.round(21 + (12 - 21) * forwardRatio01);
  const solutionHex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  const colorNameZh =
    forwardRatio01 >= 0.65 ? '橘紅色' : forwardRatio01 <= 0.35 ? '黃色' : '橙黃過渡色';

  return {
    isValid: true,
    systemId: 'chromate_dichromate',
    dominantDirectionZh,
    shiftDirection,
    forwardRatio01,
    reverseRatio01,
    solutionHex,
    colorNameZh,
    equationZh: '2 CrO₄²⁻(黃) + 2 H⁺ ⇌ Cr₂O₇²⁻(橘紅) + H₂O',
    state: physicalValue(forwardRatio01 * 100, { unit: '%', precision: 1 }),
  };
}

/**
 * N₂O₄(無色) + 熱量 ⇌ 2 NO₂(紅棕色) 溫度平衡移動模型
 */
export function evaluateNo2N2o4Equilibrium(temperatureC: number): EquilibriumAnalysisResult {
  const kelvinState = celsiusToKelvin(temperatureC);
  if (kelvinState.kind !== 'value') {
    return {
      isValid: false,
      systemId: 'no2_n2o4',
      dominantDirectionZh: '物理不成立',
      shiftDirection: 'balanced',
      forwardRatio01: 0.5,
      reverseRatio01: 0.5,
      solutionHex: '#fed7aa',
      colorNameZh: '無效',
      equationZh: 'N₂O₄(無色) + 熱 ⇌ 2 NO₂(紅棕)',
      state: kelvinState,
    };
  }

  const clampedTemp = Math.max(0, Math.min(80, temperatureC));
  const forwardRatio01 = 1 / (1 + Math.exp(-(clampedTemp - 30) / 14));
  const reverseRatio01 = 1 - forwardRatio01;
  const shiftDirection =
    Math.abs(clampedTemp - 25) <= 3
      ? 'balanced'
      : clampedTemp > 25
        ? 'forward'
        : 'reverse';
  const dominantDirectionZh =
    shiftDirection === 'balanced'
      ? '室溫平衡狀態'
      : shiftDirection === 'forward'
        ? '吸熱反應向右移動（紅棕色 NO₂ 增加變深）'
        : '放熱方向向左移動（無色 N₂O₄ 增加變淡）';

  const r = Math.round(248 + (154 - 248) * forwardRatio01);
  const g = Math.round(244 + (52 - 244) * forwardRatio01);
  const b = Math.round(238 + (18 - 238) * forwardRatio01);
  const solutionHex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  const colorNameZh =
    forwardRatio01 >= 0.65 ? '深紅棕色' : forwardRatio01 <= 0.3 ? '極淡淺褐色' : '紅棕色';

  return {
    isValid: true,
    systemId: 'no2_n2o4',
    dominantDirectionZh,
    shiftDirection,
    forwardRatio01,
    reverseRatio01,
    solutionHex,
    colorNameZh,
    equationZh: 'N₂O₄(無色) + 熱量 ⇌ 2 NO₂(紅棕色)',
    state: physicalValue(forwardRatio01 * 100, { unit: '%', precision: 1 }),
  };
}

export interface EquilibriumRatePoint {
  timeS: number;
  rf: number;
  rr: number;
}

/**
 * 模擬擾動發生後，正反應速率 r_f 與逆反應速率 r_r 隨時間重新趨於相等的新平衡曲線
 */
export function simulateEquilibriumRateCurve(
  shiftDirection: 'forward' | 'reverse' | 'balanced',
  durationS = 10,
): EquilibriumRatePoint[] {
  const steps = 20;
  const points: EquilibriumRatePoint[] = [];
  const baseRate = 1.0;

  for (let i = 0; i <= steps; i++) {
    const t = Number(((durationS * i) / steps).toFixed(2));
    if (shiftDirection === 'balanced' || t < 2.0) {
      points.push({ timeS: t, rf: baseRate, rr: baseRate });
      continue;
    }
    const tau = t - 2.0;
    const decay = Math.exp(-0.55 * tau);
    if (shiftDirection === 'forward') {
      const target = 1.35;
      const rf = target + 0.85 * decay;
      const rr = target - 0.35 * decay;
      points.push({
        timeS: t,
        rf: Number(rf.toFixed(3)),
        rr: Number(rr.toFixed(3)),
      });
    } else {
      const target = 0.85;
      const rr = target + 0.75 * decay;
      const rf = target - 0.25 * decay;
      points.push({
        timeS: t,
        rf: Number(rf.toFixed(3)),
        rr: Number(rr.toFixed(3)),
      });
    }
  }
  return points;
}

export { ELECTROLYTE_SPECS };
