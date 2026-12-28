/**
 * M09 有機化學、聚合物與生活清潔劑純運算引擎（零 React / DOM 依賴）
 * 涵蓋：
 * 1. 乾餾樣本資料庫與隔絕空氣乾餾 vs 直接燃燒產物判定
 * 2. 常見有機物（汽油／甘油／香蕉油）水中溶解與分層對照
 * 3. 醇酸水浴酯化合成矩陣（4 種酯類產物與條件不足判定）
 * 4. 鏈狀熱塑性 vs 網狀熱固性聚合物受熱行為模型
 * 5. 肥皂皂化、飽和食鹽水鹽析與微胞乳化去污模型（供子實驗 3 復用）
 */
import {
  physicalInvalid,
  physicalPausedCondition,
  physicalRunning,
  physicalValue,
  type PhysicalState,
} from '../../types/simulation';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// ==================== 1. 乾餾鑑別有機物與無機物 ====================

export type DryDistillationSampleId =
  | 'bamboo_chopstick'
  | 'powdered_sugar'
  | 'flour'
  | 'table_salt'
  | 'unknown_a'
  | 'unknown_b'
  | 'unknown_c';

export interface DryDistillationSample {
  id: DryDistillationSampleId;
  nameZh: string;
  appearanceZh: string;
  isUnknown: boolean;
  underlyingNameZh: string;
  isOrganic: boolean;
  containsCarbon: boolean;
  liquidPhWhenDecomposed: number | null;
  colorClass: string;
  noteZh: string;
}

export const DRY_DISTILLATION_SAMPLES: readonly DryDistillationSample[] = [
  {
    id: 'bamboo_chopstick',
    nameZh: '竹筷',
    appearanceZh: '淡黃色木質長條（切碎後置入鋁箔）',
    isUnknown: false,
    underlyingNameZh: '竹筷（纖維素）',
    isOrganic: true,
    containsCarbon: true,
    liquidPhWhenDecomposed: 3.4,
    colorClass: 'bg-amber-100 border-amber-400',
    noteZh: '富含纖維素與木質素等天然有機聚合物',
  },
  {
    id: 'powdered_sugar',
    nameZh: '糖粉',
    appearanceZh: '細緻白色結晶粉末',
    isUnknown: false,
    underlyingNameZh: '蔗糖（碳水化合物）',
    isOrganic: true,
    containsCarbon: true,
    liquidPhWhenDecomposed: 3.8,
    colorClass: 'bg-slate-50 border-slate-300',
    noteZh: '含碳、氫、氧的有機化合物（醣類）',
  },
  {
    id: 'flour',
    nameZh: '麵粉',
    appearanceZh: '柔細乳白色粉末',
    isUnknown: false,
    underlyingNameZh: '澱粉（多醣類）',
    isOrganic: true,
    containsCarbon: true,
    liquidPhWhenDecomposed: 4.1,
    colorClass: 'bg-stone-50 border-stone-300',
    noteZh: '主要成分為澱粉與植物性蛋白質等有機物',
  },
  {
    id: 'table_salt',
    nameZh: '食鹽',
    appearanceZh: '白色細顆粒晶體',
    isUnknown: false,
    underlyingNameZh: '氯化鈉（NaCl）',
    isOrganic: false,
    containsCarbon: false,
    liquidPhWhenDecomposed: null,
    colorClass: 'bg-white border-sky-300',
    noteZh: '不含碳的離子無機化合物，熔點極高（約 801°C）',
  },
  {
    id: 'unknown_a',
    nameZh: '未知白色粉末 A',
    appearanceZh: '細緻白色粉末（待乾餾鑑別）',
    isUnknown: true,
    underlyingNameZh: '糖粉',
    isOrganic: true,
    containsCarbon: true,
    liquidPhWhenDecomposed: 3.8,
    colorClass: 'bg-slate-50 border-indigo-300',
    noteZh: '外觀為白色粉末，須經乾餾觀察是否碳化與產酸',
  },
  {
    id: 'unknown_b',
    nameZh: '未知白色粉末 B',
    appearanceZh: '白色細顆粒粉末（待乾餾鑑別）',
    isUnknown: true,
    underlyingNameZh: '食鹽',
    isOrganic: false,
    containsCarbon: false,
    liquidPhWhenDecomposed: null,
    colorClass: 'bg-white border-indigo-300',
    noteZh: '外觀與糖粉、麵粉相似，須透過加熱乾餾區分是否為有機物',
  },
  {
    id: 'unknown_c',
    nameZh: '未知白色粉末 C',
    appearanceZh: '微帶乳白的細粉末（待乾餾鑑別）',
    isUnknown: true,
    underlyingNameZh: '麵粉',
    isOrganic: true,
    containsCarbon: true,
    liquidPhWhenDecomposed: 4.1,
    colorClass: 'bg-stone-50 border-indigo-300',
    noteZh: '外觀為白色粉末，須經乾餾檢查氣體、液體與殘渣性質',
  },
] as const;

export function getDryDistillationSample(
  id: DryDistillationSampleId,
): DryDistillationSample {
  const found = DRY_DISTILLATION_SAMPLES.find((s) => s.id === id);
  if (!found) {
    throw new Error(`Unknown dry distillation sample: ${id}`);
  }
  return found;
}

export interface DryDistillationInput {
  sampleId: DryDistillationSampleId;
  /** true = 鋁箔包覆隔絕空氣進行乾餾；false = 未隔絕空氣直接燃燒 */
  isFoilWrapped: boolean;
  /** 加熱溫度 (°C) */
  temperatureC: number;
  /** 是否在白煙出口點火檢驗可燃性 */
  igniteSmoke?: boolean;
  /** 是否以石蕊試紙檢驗液態產物 */
  testLitmus?: boolean;
}

export interface DryDistillationResult {
  sample: DryDistillationSample;
  processMode: 'dry_distillation' | 'open_combustion';
  reactionState: PhysicalState<number>;
  isDecomposed: boolean;
  whiteSmokeProduced: boolean;
  smokeCombustible: boolean;
  smokeFlameLit: boolean;
  liquidProduct: 'none' | 'tar_and_acetic_acid' | 'oxidized_vapor_escaped';
  liquidPh: number | null;
  litmusState: PhysicalState<number>;
  blueLitmusColor: 'blue' | 'red';
  redLitmusColor: 'red';
  solidResidue: 'unchanged' | 'black_carbon' | 'gray_ash';
  carbonized: boolean;
  organicConclusion: 'organic' | 'inorganic' | 'undetermined';
  summaryZh: string;
}

export const DRY_DISTILLATION_ONSET_C = 180;
export const DRY_DISTILLATION_COMPLETE_C = 240;

export function computeDryDistillationState(
  input: DryDistillationInput,
): DryDistillationResult {
  const sample = getDryDistillationSample(input.sampleId);
  const { isFoilWrapped, temperatureC, igniteSmoke = false, testLitmus = false } = input;
  const processMode = isFoilWrapped ? 'dry_distillation' : 'open_combustion';

  const makeBaseline = (
    reactionState: PhysicalState<number>,
    litmusState: PhysicalState<number>,
    summaryZh: string,
  ): DryDistillationResult => ({
    sample,
    processMode,
    reactionState,
    isDecomposed: false,
    whiteSmokeProduced: false,
    smokeCombustible: false,
    smokeFlameLit: false,
    liquidProduct: 'none',
    liquidPh: null,
    litmusState,
    blueLitmusColor: 'blue',
    redLitmusColor: 'red',
    solidResidue: 'unchanged',
    carbonized: false,
    organicConclusion: 'undetermined',
    summaryZh,
  });

  if (!Number.isFinite(temperatureC) || temperatureC < 0 || temperatureC > 1200) {
    return makeBaseline(
      physicalInvalid('加熱溫度須介於 0 °C 至 1200 °C 之間'),
      physicalInvalid('溫度無效，無法檢驗酸鹼'),
      '輸入溫度超出合理範圍，實驗狀態不成立。',
    );
  }

  if (temperatureC < DRY_DISTILLATION_ONSET_C) {
    return makeBaseline(
      physicalPausedCondition('加熱溫度未達分解門檻（需加熱至 240°C 以上才能完整觀察乾餾產物）'),
      physicalPausedCondition('尚未產生液態產物，暫無法以石蕊試紙判定'),
      `目前溫度 ${temperatureC.toFixed(0)}°C 尚在室溫或預熱階段，${sample.nameZh}外觀無明顯變化。`,
    );
  }

  if (temperatureC < DRY_DISTILLATION_COMPLETE_C) {
    return makeBaseline(
      physicalRunning('持續加熱升溫中，樣本接近分解溫度…', {
        previewValue: temperatureC,
        unit: '°C',
        precision: 0,
      }),
      physicalPausedCondition('反應尚未達穩定分解溫度'),
      `溫度升至 ${temperatureC.toFixed(0)}°C，${
        sample.isOrganic ? '樣本開始微焦變色，請繼續升溫至 240°C 以上。' : '樣本仍維持乾燥白色固體。'
      }`,
    );
  }

  // 已達分解溫度 (>= 240°C)
  if (!isFoilWrapped) {
    // 未包覆鋁箔，直接接觸空氣氧氣燃燒
    if (sample.isOrganic) {
      return {
        sample,
        processMode,
        reactionState: physicalValue(temperatureC, { unit: '°C', precision: 0 }),
        isDecomposed: true,
        whiteSmokeProduced: false,
        smokeCombustible: false,
        smokeFlameLit: false,
        liquidProduct: 'oxidized_vapor_escaped',
        liquidPh: null,
        litmusState: physicalPausedCondition('未隔絕空氣直接燃燒，水蒸氣與二氧化碳直接逸散至空氣中，無法收集液態醋酸與焦油'),
        blueLitmusColor: 'blue',
        redLitmusColor: 'red',
        solidResidue: 'gray_ash',
        carbonized: false,
        organicConclusion: 'organic',
        summaryZh: `未包覆鋁箔直接加熱時，${sample.nameZh}與空氣中氧氣結合燃燒，生成二氧化碳與水蒸氣逸散並留下少量灰燼；欲收集可燃白煙、焦油與醋酸並留下純黑炭渣，必須以鋁箔包覆隔絕空氣進行乾餾。`,
      };
    }

    return {
      sample,
      processMode,
      reactionState: physicalValue(temperatureC, { unit: '°C', precision: 0 }),
      isDecomposed: false,
      whiteSmokeProduced: false,
      smokeCombustible: false,
      smokeFlameLit: false,
      liquidProduct: 'none',
      liquidPh: null,
      litmusState: physicalPausedCondition('食鹽不會燃燒亦無液態產物'),
      blueLitmusColor: 'blue',
      redLitmusColor: 'red',
      solidResidue: 'unchanged',
      carbonized: false,
      organicConclusion: 'inorganic',
      summaryZh: `${sample.nameZh}在空氣中直接加熱仍不燃燒、不碳化，維持白色固體外觀，屬於無機化合物。`,
    };
  }

  // 鋁箔包覆隔絕空氣乾餾
  if (sample.isOrganic) {
    const liquidPh = sample.liquidPhWhenDecomposed ?? 3.8;
    const smokeFlameLit = igniteSmoke;
    const blueLitmusColor = testLitmus ? 'red' : 'blue';
    const litmusState = testLitmus
      ? physicalValue(liquidPh, { precision: 1, label: '液態產物 pH' })
      : physicalPausedCondition('請點擊石蕊試紙檢驗液態產物酸鹼性');

    return {
      sample,
      processMode,
      reactionState: physicalValue(temperatureC, { unit: '°C', precision: 0 }),
      isDecomposed: true,
      whiteSmokeProduced: true,
      smokeCombustible: true,
      smokeFlameLit,
      liquidProduct: 'tar_and_acetic_acid',
      liquidPh,
      litmusState,
      blueLitmusColor,
      redLitmusColor: 'red',
      solidResidue: 'black_carbon',
      carbonized: true,
      organicConclusion: 'organic',
      summaryZh: `${sample.nameZh}隔絕空氣乾餾發生吸熱化學分解：冒出含可燃氣體的白煙（點火可燃燒）、鋁箔內壁凝結黑褐色焦油與酸性液體（含醋酸，使藍色石蕊試紙變紅），並殘留黑色固體炭渣，證明含有碳元素，為有機化合物。`,
    };
  }

  // 無機物（食鹽／未知 B）隔絕空氣乾餾
  return {
    sample,
    processMode,
    reactionState: physicalValue(temperatureC, { unit: '°C', precision: 0 }),
    isDecomposed: false,
    whiteSmokeProduced: false,
    smokeCombustible: false,
    smokeFlameLit: false,
    liquidProduct: 'none',
    liquidPh: null,
    litmusState: testLitmus
      ? physicalPausedCondition('食鹽乾餾未產生液態產物，石蕊試紙無變色')
      : physicalPausedCondition('食鹽乾餾無液態產物產生'),
    blueLitmusColor: 'blue',
    redLitmusColor: 'red',
    solidResidue: 'unchanged',
    carbonized: false,
    organicConclusion: 'inorganic',
    summaryZh: `${sample.nameZh}在鋁箔內隔絕空氣加熱至 ${temperatureC.toFixed(
      0,
    )}°C 後，無白煙、無焦油與酸性液體，且外觀仍為白色晶體（無黑色炭渣），判定為無機化合物（不含碳）。`,
  };
}

export interface ClassificationEvaluation {
  isCorrect: boolean;
  actualIsOrganic: boolean;
  feedbackZh: string;
}

export function evaluateDryDistillationClassification(
  sampleId: DryDistillationSampleId,
  guessedIsOrganic: boolean,
): ClassificationEvaluation {
  const sample = getDryDistillationSample(sampleId);
  const isCorrect = sample.isOrganic === guessedIsOrganic;
  const actualLabel = sample.isOrganic ? '有機化合物（含碳）' : '無機化合物（不含碳）';
  const feedbackZh = isCorrect
    ? `判斷正確！${sample.nameZh}實際成分為${sample.underlyingNameZh}，屬於${actualLabel}。`
    : `判斷有誤：${sample.nameZh}經隔絕空氣乾餾後${
        sample.isOrganic
          ? '會產生可燃白煙、酸性液體並留下黑色炭渣，應屬於有機化合物。'
          : '外觀不變、無白煙亦無黑色炭渣，應屬於無機化合物。'
      }`;
  return {
    isCorrect,
    actualIsOrganic: sample.isOrganic,
    feedbackZh,
  };
}

// ==================== 2. 常見有機物性質對照（汽油／甘油／香蕉油） ====================

export type OrganicCompoundId = 'gasoline' | 'glycerol' | 'banana_oil';

export interface OrganicCompoundSpec {
  id: OrganicCompoundId;
  nameZh: string;
  chemicalGroupZh: string;
  densityGCm3: number;
  isMiscibleInWater: boolean;
  odorZh: string;
  usesZh: string;
  colorHex: string;
  noteZh: string;
}

export const ORGANIC_COMPOUNDS: readonly OrganicCompoundSpec[] = [
  {
    id: 'gasoline',
    nameZh: '汽油',
    chemicalGroupZh: '烴類（烷烴混合物）',
    densityGCm3: 0.72,
    isMiscibleInWater: false,
    odorZh: '刺鼻石油氣味，易揮發易燃',
    usesZh: '汽車與機車燃料',
    colorHex: '#fde047',
    noteZh: '僅含碳與氫元素，難溶於水且密度小於水（浮於上層）',
  },
  {
    id: 'glycerol',
    nameZh: '甘油（丙三醇）',
    chemicalGroupZh: '醇類（多元醇）',
    densityGCm3: 1.26,
    isMiscibleInWater: true,
    odorZh: '無色黏稠液體、無明顯氣味',
    usesZh: '護膚保濕劑、潤滑劑與肥皂副產物',
    colorHex: '#e0f2fe',
    noteZh: '分子含三個羥基 (-OH)，能與水以任意比例互溶、不發生分層',
  },
  {
    id: 'banana_oil',
    nameZh: '香蕉油（乙酸戊酯）',
    chemicalGroupZh: '酯類',
    densityGCm3: 0.87,
    isMiscibleInWater: false,
    odorZh: '濃郁香蕉水果香味',
    usesZh: '人工香料、油漆與溶劑',
    colorHex: '#fef08a',
    noteZh: '由酸與醇酯化而成，難溶於水且密度小於水（浮於水面上層）',
  },
] as const;

export function getOrganicCompound(id: OrganicCompoundId): OrganicCompoundSpec {
  const found = ORGANIC_COMPOUNDS.find((c) => c.id === id);
  if (!found) {
    throw new Error(`Unknown organic compound: ${id}`);
  }
  return found;
}

export interface OrganicWaterMixingResult {
  compound: OrganicCompoundSpec;
  isMiscibleInWater: boolean;
  layering: 'floats_upper' | 'miscible_single_phase' | 'sinks_before_mixing';
  upperLayerLabelZh: string;
  lowerLayerLabelZh: string;
  densityState: PhysicalState<number>;
  observationZh: string;
}

export function computeOrganicWaterMixing(
  compoundId: OrganicCompoundId,
  isStirred: boolean,
): OrganicWaterMixingResult {
  const compound = getOrganicCompound(compoundId);
  const densityState = physicalValue(compound.densityGCm3, {
    unit: 'g/cm³',
    precision: 2,
    label: '密度',
  });

  if (compound.isMiscibleInWater) {
    if (!isStirred) {
      return {
        compound,
        isMiscibleInWater: true,
        layering: 'sinks_before_mixing',
        upperLayerLabelZh: '純水（密度 1.00 g/cm³）',
        lowerLayerLabelZh: `${compound.nameZh}（剛倒入時密度較大暫沉底部，攪拌即互溶）`,
        densityState,
        observationZh: `${compound.nameZh}密度 (${compound.densityGCm3.toFixed(
          2,
        )} g/cm³) 大於水，未攪拌剛加入時會先沉入杯底，輕輕攪拌後即完全溶於水形成均勻單一液相。`,
      };
    }

    return {
      compound,
      isMiscibleInWater: true,
      layering: 'miscible_single_phase',
      upperLayerLabelZh: `均勻水溶液（${compound.nameZh}已完全互溶）`,
      lowerLayerLabelZh: '無分層介面',
      densityState,
      observationZh: `${compound.nameZh}屬於醇類，易溶於水，攪拌後與水完全互溶、不出現油水分層。`,
    };
  }

  return {
    compound,
    isMiscibleInWater: false,
    layering: 'floats_upper',
    upperLayerLabelZh: `${compound.nameZh}層（密度 ${compound.densityGCm3.toFixed(2)} g/cm³ < 1）`,
    lowerLayerLabelZh: '純水層（密度 1.00 g/cm³）',
    densityState,
    observationZh: `${compound.nameZh}難溶於水且密度 (${compound.densityGCm3.toFixed(
      2,
    )} g/cm³) 小於水，即使經過搖晃靜置後仍會分層，穩定浮於水面上層。`,
  };
}

// ==================== 3. 酯化反應合成矩陣（醇 × 有機酸） ====================

export type AlcoholId = 'ethanol' | 'pentanol';
export type OrganicAcidId = 'acetic_acid' | 'butyric_acid';
export type EsterId =
  | 'ethyl_acetate'
  | 'pentyl_acetate'
  | 'ethyl_butyrate'
  | 'pentyl_butyrate';

export interface AlcoholSpec {
  id: AlcoholId;
  nameZh: string;
  formula: string;
  densityGCm3: number;
  boilingPointC: number;
}

export interface OrganicAcidSpec {
  id: OrganicAcidId;
  nameZh: string;
  formula: string;
  densityGCm3: number;
  odorZh: string;
}

export interface EsterProductSpec {
  id: EsterId;
  alcoholId: AlcoholId;
  acidId: OrganicAcidId;
  nameZh: string;
  formula: string;
  aromaZh: string;
  aromaKeywordZh: string;
  densityGCm3: number;
  tintHex: string;
}

export const ALCOHOLS: readonly AlcoholSpec[] = [
  {
    id: 'ethanol',
    nameZh: '乙醇',
    formula: 'C₂H₅OH',
    densityGCm3: 0.79,
    boilingPointC: 78,
  },
  {
    id: 'pentanol',
    nameZh: '戊醇',
    formula: 'C₅H₁₁OH',
    densityGCm3: 0.81,
    boilingPointC: 138,
  },
] as const;

export const ORGANIC_ACIDS: readonly OrganicAcidSpec[] = [
  {
    id: 'acetic_acid',
    nameZh: '乙酸（醋酸）',
    formula: 'CH₃COOH',
    densityGCm3: 1.05,
    odorZh: '刺鼻酸醋味',
  },
  {
    id: 'butyric_acid',
    nameZh: '丁酸',
    formula: 'C₃H₇COOH',
    densityGCm3: 0.96,
    odorZh: '強烈酸腐汗臭味',
  },
] as const;

export const ESTER_MATRIX: readonly EsterProductSpec[] = [
  {
    id: 'ethyl_acetate',
    alcoholId: 'ethanol',
    acidId: 'acetic_acid',
    nameZh: '乙酸乙酯',
    formula: 'CH₃COOC₂H₅',
    aromaZh: '蘋果梨子般微甜果香（常用作有機溶劑）',
    aromaKeywordZh: '甜果香',
    densityGCm3: 0.9,
    tintHex: '#fef9c3',
  },
  {
    id: 'pentyl_acetate',
    alcoholId: 'pentanol',
    acidId: 'acetic_acid',
    nameZh: '乙酸戊酯',
    formula: 'CH₃COOC₅H₁₁',
    aromaZh: '濃郁香蕉香味（俗稱香蕉油）',
    aromaKeywordZh: '香蕉香',
    densityGCm3: 0.88,
    tintHex: '#fef08a',
  },
  {
    id: 'ethyl_butyrate',
    alcoholId: 'ethanol',
    acidId: 'butyric_acid',
    nameZh: '丁酸乙酯',
    formula: 'C₃H₇COOC₂H₅',
    aromaZh: '香甜鳳梨香味',
    aromaKeywordZh: '鳳梨香',
    densityGCm3: 0.88,
    tintHex: '#fde047',
  },
  {
    id: 'pentyl_butyrate',
    alcoholId: 'pentanol',
    acidId: 'butyric_acid',
    nameZh: '丁酸戊酯',
    formula: 'C₃H₇COOC₅H₁₁',
    aromaZh: '清甜杏桃香味',
    aromaKeywordZh: '杏桃香',
    densityGCm3: 0.87,
    tintHex: '#fed7aa',
  },
] as const;

export function getEsterProduct(
  alcoholId: AlcoholId,
  acidId: OrganicAcidId,
): EsterProductSpec {
  const found = ESTER_MATRIX.find(
    (item) => item.alcoholId === alcoholId && item.acidId === acidId,
  );
  if (!found) {
    throw new Error(`No ester defined for ${alcoholId} + ${acidId}`);
  }
  return found;
}

export interface EsterificationInput {
  alcoholId: AlcoholId | null;
  acidId: OrganicAcidId | null;
  /** 是否加入數滴濃硫酸作為催化劑兼脫水劑 */
  hasSulfuricAcidCatalyst: boolean;
  /** 隔水加熱溫度 (°C)，建議 60–80°C */
  waterBathTempC: number;
  /** 是否已將反應後試管液體倒入盛水燒杯觀察分層 */
  pouredIntoWater?: boolean;
}

export interface EsterificationResult {
  alcohol: AlcoholSpec | null;
  acid: OrganicAcidSpec | null;
  ester: EsterProductSpec | null;
  reactionState: PhysicalState<number>;
  yieldRatio01: number;
  isOptimalTempRange: boolean;
  isOverheated: boolean;
  esterSynthesized: boolean;
  floatsOnWater: boolean;
  upperLayerNameZh: string | null;
  lowerLayerNameZh: string | null;
  equationZh: string;
  observationZh: string;
}

export const ESTERIFICATION_MIN_TEMP_C = 60;
export const ESTERIFICATION_OPTIMAL_MAX_TEMP_C = 80;

export function computeEsterificationState(
  input: EsterificationInput,
): EsterificationResult {
  const alcohol = input.alcoholId
    ? ALCOHOLS.find((a) => a.id === input.alcoholId) ?? null
    : null;
  const acid = input.acidId
    ? ORGANIC_ACIDS.find((a) => a.id === input.acidId) ?? null
    : null;
  const ester = alcohol && acid ? getEsterProduct(alcohol.id, acid.id) : null;
  const equationZh =
    alcohol && acid && ester
      ? `${acid.nameZh} + ${alcohol.nameZh} ⇌（濃硫酸，隔水加熱） ${ester.nameZh} + 水`
      : '有機酸 + 醇類 ⇌（濃硫酸，隔水加熱） 酯類 + 水';

  const makePaused = (
    reason: string,
    kind: 'paused_condition' | 'invalid' = 'paused_condition',
  ): EsterificationResult => ({
    alcohol,
    acid,
    ester,
    reactionState:
      kind === 'invalid' ? physicalInvalid(reason) : physicalPausedCondition(reason),
    yieldRatio01: 0,
    isOptimalTempRange: false,
    isOverheated: false,
    esterSynthesized: false,
    floatsOnWater: false,
    upperLayerNameZh: null,
    lowerLayerNameZh: null,
    equationZh,
    observationZh: reason,
  });

  if (
    !Number.isFinite(input.waterBathTempC) ||
    input.waterBathTempC < 0 ||
    input.waterBathTempC > 120
  ) {
    return makePaused('水浴溫度須介於 0 °C 至 120 °C 之間', 'invalid');
  }

  if (!alcohol || !acid || !ester) {
    return makePaused('請先選取醇類與有機酸兩種反應物');
  }

  if (!input.hasSulfuricAcidCatalyst) {
    return makePaused(
      '尚未加入濃硫酸催化劑（兼具脫水促進正反應作用），一般條件下幾乎不生成酯類',
    );
  }

  if (input.waterBathTempC < ESTERIFICATION_MIN_TEMP_C) {
    return makePaused(
      `目前水浴溫度 ${input.waterBathTempC.toFixed(0)}°C 低於 60°C，加熱不足使酯化反應速率過慢`,
    );
  }

  const isOptimalTempRange =
    input.waterBathTempC >= ESTERIFICATION_MIN_TEMP_C &&
    input.waterBathTempC <= ESTERIFICATION_OPTIMAL_MAX_TEMP_C;
  const isOverheated = input.waterBathTempC > 85;

  // 60-80°C 產率最佳；超過 85°C 因醇類大量揮發使反應物逸散、產率略降
  const rawYield = isOptimalTempRange
    ? 0.85 + 0.1 * (1 - Math.abs(input.waterBathTempC - 70) / 10)
    : isOverheated
      ? Math.max(0.45, 0.8 - (input.waterBathTempC - 85) * 0.015)
      : 0.82;
  const yieldRatio01 = Number(clamp(rawYield, 0, 1).toFixed(3));
  const poured = input.pouredIntoWater ?? false;

  const observationZh = poured
    ? `成功合成${ester.nameZh}（${ester.aromaZh}）！倒入水中後因難溶於水且密度 (${ester.densityGCm3.toFixed(
        2,
      )} g/cm³) 小於水，明顯浮於水面上層。`
    : `反應條件完備，試管內已生成${ester.nameZh}（${ester.aromaZh}），可點擊倒入燒杯水面上觀察分層。`;

  return {
    alcohol,
    acid,
    ester,
    reactionState: physicalValue(Math.round(yieldRatio01 * 100), {
      unit: '%',
      precision: 0,
      label: '酯化轉化率',
    }),
    yieldRatio01,
    isOptimalTempRange,
    isOverheated,
    esterSynthesized: true,
    floatsOnWater: true,
    upperLayerNameZh: poured
      ? `${ester.nameZh}層（密度 ${ester.densityGCm3.toFixed(2)} g/cm³，浮於上層）`
      : null,
    lowerLayerNameZh: poured ? '水與未反應之微量酸醇混合下層' : null,
    equationZh,
    observationZh,
  };
}

// ==================== 4. 聚合物結構受熱行為模型 ====================

export type PolymerId = 'pe' | 'ps' | 'bakelite' | 'urea_formaldehyde';
export type PolymerStructureType = 'chain_thermoplastic' | 'network_thermosetting';

export interface PolymerSpec {
  id: PolymerId;
  nameZh: string;
  shortCode: string;
  structureType: PolymerStructureType;
  structureLabelZh: string;
  softeningTempC: number | null;
  charringTempC: number;
  examplesZh: string;
  recyclable: boolean;
  tintHex: string;
}

export const POLYMER_SPECS: readonly PolymerSpec[] = [
  {
    id: 'pe',
    nameZh: '聚乙烯 (PE)',
    shortCode: 'PE',
    structureType: 'chain_thermoplastic',
    structureLabelZh: '鏈狀聚合物（熱塑性塑膠）',
    softeningTempC: 110,
    charringTempC: 320,
    examplesZh: '塑膠袋、保鮮膜、洗髮精瓶',
    recyclable: true,
    tintHex: '#bae6fd',
  },
  {
    id: 'ps',
    nameZh: '聚苯乙烯 (PS)',
    shortCode: 'PS',
    structureType: 'chain_thermoplastic',
    structureLabelZh: '鏈狀聚合物（熱塑性塑膠）',
    softeningTempC: 100,
    charringTempC: 300,
    examplesZh: '保麗龍餐具、養樂多瓶、透明光碟盒',
    recyclable: true,
    tintHex: '#ddd6fe',
  },
  {
    id: 'bakelite',
    nameZh: '酚醛樹脂（電木）',
    shortCode: 'PF',
    structureType: 'network_thermosetting',
    structureLabelZh: '網狀聚合物（熱固性塑膠）',
    softeningTempC: null,
    charringTempC: 300,
    examplesZh: '電器插座外殼、鍋具防燙把手',
    recyclable: false,
    tintHex: '#78350f',
  },
  {
    id: 'urea_formaldehyde',
    nameZh: '尿素甲醛樹脂',
    shortCode: 'UF',
    structureType: 'network_thermosetting',
    structureLabelZh: '網狀聚合物（熱固性塑膠）',
    softeningTempC: null,
    charringTempC: 280,
    examplesZh: '美耐皿餐具、電燈開關面板',
    recyclable: false,
    tintHex: '#cbd5e1',
  },
] as const;

export function getPolymerSpec(id: PolymerId): PolymerSpec {
  const found = POLYMER_SPECS.find((p) => p.id === id);
  if (!found) {
    throw new Error(`Unknown polymer id: ${id}`);
  }
  return found;
}

export interface PolymerHeatingResult {
  polymer: PolymerSpec;
  temperatureC: number;
  behaviorPhase:
    | 'rigid_solid'
    | 'softened_flowing'
    | 'rigid_crosslinked'
    | 'charred';
  canSoftenAndRemold: boolean;
  isMeltedOrSoftened: boolean;
  isCharred: boolean;
  chainMobility01: number;
  softnessRatio01: number;
  heatingState: PhysicalState<number>;
  explanationZh: string;
}

export function computePolymerHeatingState(
  polymerId: PolymerId,
  temperatureC: number,
): PolymerHeatingResult {
  const polymer = getPolymerSpec(polymerId);

  if (!Number.isFinite(temperatureC) || temperatureC < 0 || temperatureC > 600) {
    return {
      polymer,
      temperatureC,
      behaviorPhase: 'rigid_solid',
      canSoftenAndRemold: false,
      isMeltedOrSoftened: false,
      isCharred: false,
      chainMobility01: 0,
      softnessRatio01: 0,
      heatingState: physicalInvalid('聚合物加熱溫度須介於 0 °C 至 600 °C 之間'),
      explanationZh: '輸入溫度超出合理範圍。',
    };
  }

  if (polymer.structureType === 'chain_thermoplastic') {
    const softeningTemp = polymer.softeningTempC ?? 105;
    if (temperatureC < softeningTemp) {
      const preMobility = clamp((temperatureC - 25) / (softeningTemp - 25), 0, 1) * 0.25;
      return {
        polymer,
        temperatureC,
        behaviorPhase: 'rigid_solid',
        canSoftenAndRemold: false,
        isMeltedOrSoftened: false,
        isCharred: false,
        chainMobility01: Number(preMobility.toFixed(3)),
        softnessRatio01: 0,
        heatingState: physicalValue(temperatureC, { unit: '°C', precision: 0 }),
        explanationZh: `${polymer.nameZh}為鏈狀聚合物，目前溫度未達軟化點 (${softeningTemp}°C)，呈固態形狀固定。`,
      };
    }

    if (temperatureC < polymer.charringTempC) {
      const softness = clamp(
        (temperatureC - softeningTemp) / 60,
        0.2,
        1,
      );
      return {
        polymer,
        temperatureC,
        behaviorPhase: 'softened_flowing',
        canSoftenAndRemold: true,
        isMeltedOrSoftened: true,
        isCharred: false,
        chainMobility01: Number((0.45 + softness * 0.55).toFixed(3)),
        softnessRatio01: Number(softness.toFixed(3)),
        heatingState: physicalValue(temperatureC, { unit: '°C', precision: 0 }),
        explanationZh: `${polymer.nameZh}受熱超過 ${softeningTemp}°C 後，獨立長鏈之間可克服分子間作用力而相對滑動，因此受熱軟化並可流動重塑回收！`,
      };
    }

    return {
      polymer,
      temperatureC,
      behaviorPhase: 'charred',
      canSoftenAndRemold: false,
      isMeltedOrSoftened: false,
      isCharred: true,
      chainMobility01: 0.2,
      softnessRatio01: 0.5,
      heatingState: physicalValue(temperatureC, { unit: '°C', precision: 0 }),
      explanationZh: `溫度過高（≥ ${polymer.charringTempC}°C），超過鏈狀塑膠耐受上限而開始裂解冒煙碳化。`,
    };
  }

  // 網狀熱固性塑膠
  if (temperatureC < polymer.charringTempC) {
    const vibration = clamp((temperatureC - 25) / (polymer.charringTempC - 25), 0, 1) * 0.12;
    return {
      polymer,
      temperatureC,
      behaviorPhase: 'rigid_crosslinked',
      canSoftenAndRemold: false,
      isMeltedOrSoftened: false,
      isCharred: false,
      chainMobility01: Number(vibration.toFixed(3)),
      softnessRatio01: 0,
      heatingState: physicalValue(temperatureC, { unit: '°C', precision: 0 }),
      explanationZh: `${polymer.nameZh}為立體網狀聚合物，分子鏈間由共價鍵緊密交聯鎖死，受熱僅微幅振動而不軟化、不熔融，無法重塑！`,
    };
  }

  return {
    polymer,
    temperatureC,
    behaviorPhase: 'charred',
    canSoftenAndRemold: false,
    isMeltedOrSoftened: false,
    isCharred: true,
    chainMobility01: 0,
    softnessRatio01: 0,
    heatingState: physicalValue(temperatureC, { unit: '°C', precision: 0 }),
    explanationZh: `${polymer.nameZh}加熱至 ${polymer.charringTempC}°C 以上高溫時，不經過熔融軟化階段而直接斷鍵焦黑碳化。`,
  };
}

// ==================== 5. 肥皂皂化、鹽析與微胞乳化去污純模型 ====================

export interface SaponificationInput {
  oilVolumeMl: number;
  naohAdded: boolean;
  ethanolAdded: boolean;
  temperatureC: number;
  stirringMinutes: number;
}

export interface SaponificationResult {
  reactionState: PhysicalState<number>;
  saponificationComplete: boolean;
  ethanolAssisted: boolean;
  yieldRatio01: number;
  productsZh: readonly string[];
  alkalinityPh: number | null;
  explanationZh: string;
}

export function computeSaponificationState(
  input: SaponificationInput,
): SaponificationResult {
  const { oilVolumeMl, naohAdded, ethanolAdded, temperatureC, stirringMinutes } = input;

  const fail = (
    state: PhysicalState<number>,
    explanationZh: string,
  ): SaponificationResult => ({
    reactionState: state,
    saponificationComplete: false,
    ethanolAssisted: ethanolAdded,
    yieldRatio01: 0,
    productsZh: [],
    alkalinityPh: null,
    explanationZh,
  });

  if (
    !Number.isFinite(oilVolumeMl) ||
    !Number.isFinite(temperatureC) ||
    !Number.isFinite(stirringMinutes) ||
    oilVolumeMl <= 0 ||
    temperatureC < 0 ||
    temperatureC > 120 ||
    stirringMinutes < 0
  ) {
    return fail(
      physicalInvalid('油脂體積、加熱溫度或攪拌時間數值不成立'),
      '請確認油脂體積大於 0、溫度介於 0–120°C 且攪拌時間不為負值。',
    );
  }

  if (!naohAdded) {
    return fail(
      physicalPausedCondition('尚未加入氫氧化鈉 (NaOH) 強鹼，無法進行皂化反應'),
      '油脂須與強鹼（如氫氧化鈉）共熱才能水解生成脂肪酸鈉與甘油。',
    );
  }

  if (temperatureC < 55) {
    return fail(
      physicalPausedCondition('加熱溫度未達 55°C，皂化反應速率過慢'),
      '請將反應槽加熱至 55–85°C 並持續攪拌以完成皂化。',
    );
  }

  if (stirringMinutes < 5) {
    return {
      reactionState: physicalRunning('皂化反應持續進行中…', {
        previewValue: Math.round((stirringMinutes / 5) * 40),
        unit: '%',
        precision: 0,
      }),
      saponificationComplete: false,
      ethanolAssisted: ethanolAdded,
      yieldRatio01: Number(((stirringMinutes / 5) * 0.4).toFixed(3)),
      productsZh: ['反應進行中'],
      alkalinityPh: 11.5,
      explanationZh: '反應尚在進行，請繼續攪拌至少 5 分鐘至黏稠糊狀。',
    };
  }

  // 有加酒精助溶可讓油脂與氫氧化鈉水溶液均勻混合，大幅提升皂化率
  const rawYield = ethanolAdded
    ? clamp(0.75 + ((temperatureC - 55) / 30) * 0.15 + Math.min(stirringMinutes - 5, 10) * 0.01, 0.75, 0.95)
    : 0.25;
  const yieldRatio01 = Number(rawYield.toFixed(3));
  const complete = ethanolAdded && yieldRatio01 >= 0.7;

  return {
    reactionState: physicalValue(Math.round(yieldRatio01 * 100), {
      unit: '%',
      precision: 0,
      label: '皂化轉化率',
    }),
    saponificationComplete: complete,
    ethanolAssisted: ethanolAdded,
    yieldRatio01,
    productsZh: ['肥皂（脂肪酸鈉）', '甘油（丙三醇）'],
    alkalinityPh: 10.2,
    explanationZh: ethanolAdded
      ? '酒精使油脂與氫氧化鈉均勻混合，加熱攪拌完成皂化反應，生成肥皂與甘油（呈弱鹼性）。'
      : '未加入酒精助溶時，油脂與氫氧化鈉水溶液分層不易混合，皂化產率偏低。',
  };
}

export interface SaltingOutInput {
  saponifiedMixtureReady: boolean;
  saturatedBrineAddedMl: number;
}

export interface SaltingOutResult {
  saltingOutState: PhysicalState<number>;
  soapPrecipitated: boolean;
  precipitationRatio01: number;
  soapLayerPosition: 'dissolved' | 'upper';
  glycerolLayerPosition: 'dissolved' | 'lower';
  explanationZh: string;
}

export const SALTING_OUT_THRESHOLD_ML = 30;

export function computeSaltingOutState(input: SaltingOutInput): SaltingOutResult {
  const { saponifiedMixtureReady, saturatedBrineAddedMl } = input;

  if (!Number.isFinite(saturatedBrineAddedMl) || saturatedBrineAddedMl < 0) {
    return {
      saltingOutState: physicalInvalid('飽和食鹽水體積不可為負數'),
      soapPrecipitated: false,
      precipitationRatio01: 0,
      soapLayerPosition: 'dissolved',
      glycerolLayerPosition: 'dissolved',
      explanationZh: '輸入體積無效。',
    };
  }

  if (!saponifiedMixtureReady) {
    return {
      saltingOutState: physicalPausedCondition('請先完成油脂皂化反應後再進行鹽析'),
      soapPrecipitated: false,
      precipitationRatio01: 0,
      soapLayerPosition: 'dissolved',
      glycerolLayerPosition: 'dissolved',
      explanationZh: '尚未獲得完整的皂化混合液。',
    };
  }

  if (saturatedBrineAddedMl === 0) {
    return {
      saltingOutState: physicalPausedCondition('尚未倒入飽和食鹽水，肥皂仍與甘油混合於溶液中'),
      soapPrecipitated: false,
      precipitationRatio01: 0,
      soapLayerPosition: 'dissolved',
      glycerolLayerPosition: 'dissolved',
      explanationZh: '倒入飽和食鹽水可降低肥皂溶解度，使其析出並浮於上層。',
    };
  }

  const ratio = clamp(saturatedBrineAddedMl / 50, 0, 1);
  const soapPrecipitated = saturatedBrineAddedMl >= SALTING_OUT_THRESHOLD_ML;

  return {
    saltingOutState: physicalValue(Math.round(ratio * 100), {
      unit: '%',
      precision: 0,
      label: '鹽析析出比例',
    }),
    soapPrecipitated,
    precipitationRatio01: Number(ratio.toFixed(3)),
    soapLayerPosition: soapPrecipitated ? 'upper' : 'dissolved',
    glycerolLayerPosition: soapPrecipitated ? 'lower' : 'dissolved',
    explanationZh: soapPrecipitated
      ? '肥皂不溶於飽和食鹽水且密度較飽和食鹽水小，發生鹽析凝結浮於上層，甘油則溶於下層水相而成功分離！'
      : '飽和食鹽水加入量尚不足以完全鹽析，請繼續加入至 30 mL 以上。',
  };
}

export interface MicelleCleaningInput {
  /** 介面活性劑／肥皂濃度 (0–100) */
  surfactantConcentrationPct: number;
  /** 搓洗攪動強度 (0–1) */
  agitationLevel01: number;
}

export interface MicelleCleaningResult {
  cleaningState: PhysicalState<number>;
  emulsificationPhase:
    | 'oil_water_separated'
    | 'partial_adsorption'
    | 'emulsified_micelles';
  oilRemovedRatio01: number;
  micellesFormedRatio01: number;
  hydrophobicTailTarget: 'oil_droplet';
  hydrophilicHeadTarget: 'water';
  explanationZh: string;
}

export const MICELLE_THRESHOLD_PCT = 20;
export const MICELLE_MIN_AGITATION = 0.2;

export function computeMicelleCleaningState(
  input: MicelleCleaningInput,
): MicelleCleaningResult {
  const { surfactantConcentrationPct, agitationLevel01 } = input;

  if (
    !Number.isFinite(surfactantConcentrationPct) ||
    !Number.isFinite(agitationLevel01) ||
    surfactantConcentrationPct < 0 ||
    surfactantConcentrationPct > 100 ||
    agitationLevel01 < 0 ||
    agitationLevel01 > 1
  ) {
    return {
      cleaningState: physicalInvalid('介面活性劑濃度須為 0–100%，攪動強度須為 0–1'),
      emulsificationPhase: 'oil_water_separated',
      oilRemovedRatio01: 0,
      micellesFormedRatio01: 0,
      hydrophobicTailTarget: 'oil_droplet',
      hydrophilicHeadTarget: 'water',
      explanationZh: '輸入參數超出有效範圍。',
    };
  }

  if (surfactantConcentrationPct === 0) {
    return {
      cleaningState: physicalValue(0, { unit: '%', precision: 0, label: '油污去除率' }),
      emulsificationPhase: 'oil_water_separated',
      oilRemovedRatio01: 0,
      micellesFormedRatio01: 0,
      hydrophobicTailTarget: 'oil_droplet',
      hydrophilicHeadTarget: 'water',
      explanationZh: '純水與油脂互不相溶，未加入肥皂時油污仍緊附於布面（去除率 0%）。',
    };
  }

  if (
    surfactantConcentrationPct < MICELLE_THRESHOLD_PCT ||
    agitationLevel01 < MICELLE_MIN_AGITATION
  ) {
    const partial = clamp(
      (surfactantConcentrationPct / MICELLE_THRESHOLD_PCT) * 0.25 +
        agitationLevel01 * 0.15,
      0.05,
      0.38,
    );
    return {
      cleaningState: physicalValue(Math.round(partial * 100), {
        unit: '%',
        precision: 0,
        label: '油污去除率',
      }),
      emulsificationPhase: 'partial_adsorption',
      oilRemovedRatio01: Number(partial.toFixed(3)),
      micellesFormedRatio01: Number((partial * 0.8).toFixed(3)),
      hydrophobicTailTarget: 'oil_droplet',
      hydrophilicHeadTarget: 'water',
      explanationZh:
        '肥皂分子親油端已開始嵌入油滴，但濃度尚未達乳化門檻（≥ 20%）或搓洗攪動不足（≥ 0.2），油滴尚未完全脫離。',
    };
  }

  const concFactor = clamp((surfactantConcentrationPct - 10) / 50, 0.2, 1);
  const agitFactor = clamp(agitationLevel01 / 0.7, 0.3, 1);
  const removed = clamp(0.45 + 0.55 * concFactor * agitFactor, 0.45, 1);

  return {
    cleaningState: physicalValue(Math.round(removed * 100), {
      unit: '%',
      precision: 0,
      label: '油污去除率',
    }),
    emulsificationPhase: 'emulsified_micelles',
    oilRemovedRatio01: Number(removed.toFixed(3)),
    micellesFormedRatio01: Number(removed.toFixed(3)),
    hydrophobicTailTarget: 'oil_droplet',
    hydrophilicHeadTarget: 'water',
    explanationZh:
      '肥皂分子親油端（長鏈碳氫基）朝內抓緊油污、親水端（羧酸根離子端）朝外與水分子相吸，形成微胞將油滴乳化帶離布面並懸浮於水中！',
  };
}
