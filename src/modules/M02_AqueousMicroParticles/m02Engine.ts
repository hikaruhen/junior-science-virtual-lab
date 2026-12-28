/**
 * M02 物質的世界、水溶液與微觀粒子純物理化學模型（零 React / DOM 依賴）
 * 涵蓋：
 * 1. 製氧（雙氧水 + 二氧化錳催化）與製二氧化碳（大理石 + 稀鹽酸）、排水集氣與初始空氣排除判斷、線香／石灰水檢驗
 * 2. 食鹽＋細砂混合物四階段分離狀態機（混合 → 溶解 → 濾紙傾析過濾 → 蒸發皿加熱結晶）與質量守恆檢核
 * 3. 重量百分濃度 P%、0–100°C 飽和溶解度曲線與降溫結晶析出模型（供 T09 子實驗 3 復用）
 */
import {
  computeSolubilityPer100gWater,
  type SoluteId,
} from '../../engines/particleEngine';
import {
  physicalInvalid,
  physicalPausedCondition,
  physicalUnmodeled,
  physicalValue,
  type PhysicalState,
} from '../../types/simulation';

export type { SoluteId };

const EPSILON = 1e-9;

// ==================== 1. 製氧／製二氧化碳與排水集氣模型 ====================

export type GasReactionType = 'O2' | 'CO2';
export type GasTestTool = 'glowing_splint' | 'limewater';

export interface GasReactionConfig {
  gasType: GasReactionType;
  /** O2: 雙氧水體積 (mL)；CO2: 稀鹽酸體積 (mL) */
  reagentVolumeMl: number;
  /** O2 專用：是否加入二氧化錳催化劑 */
  hasCatalyst: boolean;
  /** CO2 專用：大理石 (CaCO3) 質量 (g) */
  solidMassG: number;
  /** 集氣瓶滿瓶容量 (mL)，預設 120 mL */
  bottleCapacityMl?: number;
  /** 反應瓶與導管內初始殘留空氣死體積 (mL)，預設 15 mL */
  initialAirDeadVolumeMl?: number;
}

export interface GasReactionRateResult {
  gasType: GasReactionType;
  rateMlPerSec: number;
  maxPotentialGasMl: number;
  rateState: PhysicalState<number>;
  catalysisSummary: string;
}

export interface GasCollectionState {
  gasType: GasReactionType;
  reagentVolumeMl: number;
  hasCatalyst: boolean;
  solidMassG: number;
  bottleCapacityMl: number;
  initialAirDeadVolumeMl: number;
  elapsedTimeSec: number;
  /** 自反應開始以來累積排出的總氣體體積（含最初導管內殘留空氣）(mL) */
  totalEmittedMl: number;
  /** 已排出的管內初始空氣體積 (mL) */
  purgedAirMl: number;
  /** 是否已完全排出反應瓶與導管內的初始空氣 */
  hasPurgedInitialAir: boolean;
  /** 集氣瓶是否已就位於導管出口收集氣體 */
  isCollectingIntoBottle: boolean;
  /** 集氣瓶內累積氣體總體積 (mL) */
  collectedTotalMl: number;
  /** 集氣瓶內真正屬於目標氣體 (O2 或 CO2) 的體積 (mL) */
  collectedTargetGasMl: number;
  /** 集氣瓶內混入的初期管內空氣體積 (mL) */
  collectedAirMl: number;
  /** 集氣瓶內剩餘水的體積 (mL) */
  waterRemainingInBottleMl: number;
  /** 集氣瓶是否已集滿 */
  isBottleFull: boolean;
  /** 瓶內氣體純度比 (0–1) */
  gasPurityRatio: number;
  /** 當前產氣速率 (mL/s) */
  rateMlPerSec: number;
  /** 藥品總可產氣體上限 (mL) */
  maxPotentialGasMl: number;
  /** 尚未反應完之剩餘潛在產氣量 (mL) */
  remainingPotentialGasMl: number;
  collectionState: PhysicalState<number>;
}

export type GasTestOutcome =
  | 'reignited'
  | 'extinguished'
  | 'turned_cloudy'
  | 'remained_clear'
  | 'insufficient_gas'
  | 'low_purity';

export interface GasTestEvaluation {
  tool: GasTestTool;
  outcome: GasTestOutcome;
  label: string;
  description: string;
  isPositiveForTarget: boolean;
  testState: PhysicalState<string>;
}

const DEFAULT_BOTTLE_CAPACITY_ML = 120;
const DEFAULT_DEAD_AIR_ML = 30;
const O2_RATE_WITH_MNO2_ML_PER_SEC = 8.0;
const O2_RATE_WITHOUT_MNO2_ML_PER_SEC = 0.4;
const CO2_RATE_ML_PER_SEC = 7.0;

/**
 * 計算製氧（雙氧水 ± 二氧化錳）或製二氧化碳（大理石＋稀鹽酸）之產氣速率與總氣體產量
 */
export function computeGasGenerationRate(
  config: GasReactionConfig,
): GasReactionRateResult {
  const {
    gasType,
    reagentVolumeMl,
    hasCatalyst,
    solidMassG,
    bottleCapacityMl = DEFAULT_BOTTLE_CAPACITY_ML,
    initialAirDeadVolumeMl = DEFAULT_DEAD_AIR_ML,
  } = config;

  if (
    !Number.isFinite(reagentVolumeMl) ||
    !Number.isFinite(solidMassG) ||
    !Number.isFinite(bottleCapacityMl) ||
    !Number.isFinite(initialAirDeadVolumeMl) ||
    reagentVolumeMl < 0 ||
    solidMassG < 0 ||
    bottleCapacityMl <= 0 ||
    initialAirDeadVolumeMl < 0
  ) {
    return {
      gasType,
      rateMlPerSec: 0,
      maxPotentialGasMl: 0,
      rateState: physicalInvalid('藥品量、瓶容量或管內體積參數不可為負數或無效值'),
      catalysisSummary: '輸入參數不合法',
    };
  }

  if (gasType === 'O2') {
    if (reagentVolumeMl <= EPSILON) {
      return {
        gasType,
        rateMlPerSec: 0,
        maxPotentialGasMl: 0,
        rateState: physicalPausedCondition('尚未加入雙氧水，暫無氧氣產生'),
        catalysisSummary: '請先注入雙氧水；二氧化錳作為催化劑可加快分解速率',
      };
    }

    const maxPotentialGasMl = reagentVolumeMl * 6;
    const rateMlPerSec = hasCatalyst
      ? O2_RATE_WITH_MNO2_ML_PER_SEC
      : O2_RATE_WITHOUT_MNO2_ML_PER_SEC;

    return {
      gasType,
      rateMlPerSec,
      maxPotentialGasMl,
      rateState: physicalValue(rateMlPerSec, { unit: 'mL/s', precision: 2 }),
      catalysisSummary: hasCatalyst
        ? '已加入二氧化錳催化劑：大幅加快雙氧水分解速率，且催化劑本身質量不變'
        : '未加二氧化錳催化劑：雙氧水在常溫下分解極為緩慢，僅見極少量氣泡',
    };
  }

  // CO2：大理石（CaCO3）＋稀鹽酸（HCl）
  if (reagentVolumeMl <= EPSILON || solidMassG <= EPSILON) {
    return {
      gasType,
      rateMlPerSec: 0,
      maxPotentialGasMl: 0,
      rateState: physicalPausedCondition('請同時備妥大理石與稀鹽酸以產生二氧化碳'),
      catalysisSummary: '需同時具有大理石與稀鹽酸才會產生二氧化碳氣泡',
    };
  }

  const maxPotentialGasMl = Math.min(reagentVolumeMl * 5, solidMassG * 25);
  return {
    gasType,
    rateMlPerSec: CO2_RATE_ML_PER_SEC,
    maxPotentialGasMl,
    rateState: physicalValue(CO2_RATE_ML_PER_SEC, { unit: 'mL/s', precision: 2 }),
    catalysisSummary: '大理石與稀鹽酸反應持續冒出二氧化碳氣泡',
  };
}

/**
 * 建立排水集氣實驗初始狀態
 */
export function createInitialGasCollectionState(
  config: GasReactionConfig,
  isCollectingIntoBottle = false,
): GasCollectionState {
  const bottleCapacityMl = config.bottleCapacityMl ?? DEFAULT_BOTTLE_CAPACITY_ML;
  const initialAirDeadVolumeMl = config.initialAirDeadVolumeMl ?? DEFAULT_DEAD_AIR_ML;
  const rateInfo = computeGasGenerationRate({
    ...config,
    bottleCapacityMl,
    initialAirDeadVolumeMl,
  });

  return {
    gasType: config.gasType,
    reagentVolumeMl: config.reagentVolumeMl,
    hasCatalyst: config.hasCatalyst,
    solidMassG: config.solidMassG,
    bottleCapacityMl,
    initialAirDeadVolumeMl,
    elapsedTimeSec: 0,
    totalEmittedMl: 0,
    purgedAirMl: 0,
    hasPurgedInitialAir: initialAirDeadVolumeMl <= EPSILON,
    isCollectingIntoBottle,
    collectedTotalMl: 0,
    collectedTargetGasMl: 0,
    collectedAirMl: 0,
    waterRemainingInBottleMl: Math.max(0, bottleCapacityMl),
    isBottleFull: false,
    gasPurityRatio: 0,
    rateMlPerSec: rateInfo.rateMlPerSec,
    maxPotentialGasMl: rateInfo.maxPotentialGasMl,
    remainingPotentialGasMl: rateInfo.maxPotentialGasMl,
    collectionState:
      rateInfo.rateState.kind === 'value'
        ? physicalValue(0, { unit: 'mL', precision: 1 })
        : rateInfo.rateState,
  };
}

/**
 * 推進排水集氣實驗時間步長 dtSec (秒)
 */
export function stepGasCollectionState(
  state: GasCollectionState,
  dtSec: number,
): GasCollectionState {
  if (!Number.isFinite(dtSec) || dtSec < 0) {
    return {
      ...state,
      collectionState: physicalInvalid('模擬時間步長不可為負數'),
    };
  }

  const rateInfo = computeGasGenerationRate({
    gasType: state.gasType,
    reagentVolumeMl: state.reagentVolumeMl,
    hasCatalyst: state.hasCatalyst,
    solidMassG: state.solidMassG,
    bottleCapacityMl: state.bottleCapacityMl,
    initialAirDeadVolumeMl: state.initialAirDeadVolumeMl,
  });

  if (rateInfo.rateState.kind === 'invalid') {
    return {
      ...state,
      rateMlPerSec: 0,
      collectionState: rateInfo.rateState,
    };
  }

  if (rateInfo.rateState.kind === 'paused_condition') {
    return {
      ...state,
      rateMlPerSec: 0,
      collectionState: rateInfo.rateState,
    };
  }

  if (dtSec === 0 || state.remainingPotentialGasMl <= EPSILON) {
    return {
      ...state,
      rateMlPerSec: rateInfo.rateMlPerSec,
      collectionState: physicalValue(state.collectedTotalMl, {
        unit: 'mL',
        precision: 1,
      }),
    };
  }

  const producedMl = Math.min(
    state.remainingPotentialGasMl,
    rateInfo.rateMlPerSec * dtSec,
  );

  // 將本步產出的氣體拆分為「仍在排出的初始死體積空氣」與「純目標氣體」
  const airRemainingToPurge = Math.max(
    0,
    state.initialAirDeadVolumeMl - state.purgedAirMl,
  );
  const airSegmentMl = Math.min(producedMl, airRemainingToPurge);

  const nextPurgedAirMl = state.purgedAirMl + airSegmentMl;
  const nextTotalEmittedMl = state.totalEmittedMl + producedMl;
  const nextHasPurgedInitialAir =
    nextPurgedAirMl >= state.initialAirDeadVolumeMl - EPSILON;

  let nextCollectedTotalMl = state.collectedTotalMl;
  let nextCollectedAirMl = state.collectedAirMl;
  let nextCollectedTargetGasMl = state.collectedTargetGasMl;

  if (state.isCollectingIntoBottle && !state.isBottleFull) {
    const availableBottleSpace = Math.max(
      0,
      state.bottleCapacityMl - state.collectedTotalMl,
    );
    const capturedTotal = Math.min(producedMl, availableBottleSpace);
    const airRatioInProduced = producedMl > EPSILON ? airSegmentMl / producedMl : 0;
    const capturedAir = capturedTotal * airRatioInProduced;
    const capturedTarget = capturedTotal - capturedAir;

    nextCollectedTotalMl += capturedTotal;
    nextCollectedAirMl += capturedAir;
    nextCollectedTargetGasMl += capturedTarget;
  }

  const nextWaterRemaining = Math.max(
    0,
    state.bottleCapacityMl - nextCollectedTotalMl,
  );
  const nextIsBottleFull = nextWaterRemaining <= 1e-6;
  const nextPurity =
    nextCollectedTotalMl > EPSILON
      ? nextCollectedTargetGasMl / nextCollectedTotalMl
      : 0;

  return {
    ...state,
    elapsedTimeSec: state.elapsedTimeSec + dtSec,
    totalEmittedMl: nextTotalEmittedMl,
    purgedAirMl: nextPurgedAirMl,
    hasPurgedInitialAir: nextHasPurgedInitialAir,
    collectedTotalMl: nextCollectedTotalMl,
    collectedTargetGasMl: nextCollectedTargetGasMl,
    collectedAirMl: nextCollectedAirMl,
    waterRemainingInBottleMl: nextWaterRemaining,
    isBottleFull: nextIsBottleFull,
    gasPurityRatio: nextPurity,
    rateMlPerSec: rateInfo.rateMlPerSec,
    remainingPotentialGasMl: Math.max(0, state.remainingPotentialGasMl - producedMl),
    collectionState: physicalValue(nextCollectedTotalMl, {
      unit: 'mL',
      precision: 1,
    }),
  };
}

/**
 * 以餘燼線香或澄清石灰水檢驗已收集之氣體樣本
 */
export function evaluateGasTest(
  state: GasCollectionState,
  tool: GasTestTool,
): GasTestEvaluation {
  if (state.collectedTotalMl < 20) {
    return {
      tool,
      outcome: 'insufficient_gas',
      label: '瓶內氣體不足',
      description: '請先用排水集氣法收集至少 20 mL 氣體，再進行氣體檢驗。',
      isPositiveForTarget: false,
      testState: physicalPausedCondition('集氣量不足，尚無法完成檢驗'),
    };
  }

  if (state.gasPurityRatio < 0.75) {
    return {
      tool,
      outcome: 'low_purity',
      label: '純度不足（混入初始空氣）',
      description:
        '因未先排掉反應瓶與導管內的初始空氣便直接集氣，瓶內混有過多空氣，檢驗現象不明顯。',
      isPositiveForTarget: false,
      testState: physicalPausedCondition('混入初期管內空氣，請重新先排氣再收集'),
    };
  }

  if (tool === 'glowing_splint') {
    if (state.gasType === 'O2') {
      return {
        tool,
        outcome: 'reignited',
        label: '餘燼線香劇烈復燃',
        description: '帶火星的線香伸入集氣瓶後立刻劇烈復燃，證實氣體具助燃性（氧氣）。',
        isPositiveForTarget: true,
        testState: physicalValue('劇烈復燃'),
      };
    }
    return {
      tool,
      outcome: 'extinguished',
      label: '餘燼線香立即熄滅',
      description: '線香火星伸入瓶內後立即熄滅，表示此氣體不可燃也不具助燃性。',
      isPositiveForTarget: false,
      testState: physicalValue('立即熄滅'),
    };
  }

  // tool === 'limewater'
  if (state.gasType === 'CO2') {
    return {
      tool,
      outcome: 'turned_cloudy',
      label: '澄清石灰水變混濁',
      description: '倒入澄清石灰水搖晃後產生白色沉澱而變混濁，證實此氣體為二氧化碳。',
      isPositiveForTarget: true,
      testState: physicalValue('變混濁'),
    };
  }

  return {
    tool,
    outcome: 'remained_clear',
    label: '澄清石灰水維持澄清',
    description: '澄清石灰水沒有變混濁，表示此氣體不是二氧化碳。',
    isPositiveForTarget: false,
    testState: physicalValue('維持澄清'),
  };
}

// ==================== 2. 食鹽＋細砂混合物四階段分離狀態機 ====================

export type SeparationStage = 'mixed' | 'dissolved' | 'filtered' | 'crystallized';

export interface SeparationState {
  stage: SeparationStage;
  temperatureC: number;
  initialSaltMassG: number;
  initialSandMassG: number;
  addedWaterMassG: number;
  /** 燒杯內尚未溶解的食鹽晶體質量 (g) */
  beakerSaltSolidG: number;
  /** 燒杯內已溶解的食鹽質量 (g) */
  beakerSaltDissolvedG: number;
  /** 燒杯內細砂質量 (g) */
  beakerSandSolidG: number;
  /** 燒杯內液態水質量 (g) */
  beakerWaterG: number;
  /** 濾紙截留的細砂質量 (g) */
  filterPaperSandG: number;
  /** 濾紙截留的未溶食鹽質量 (g) */
  filterPaperSaltG: number;
  /** 蒸發皿（濾液）內剩餘水質量 (g) */
  dishWaterG: number;
  /** 蒸發皿內仍溶解於水中的食鹽質量 (g) */
  dishSaltDissolvedG: number;
  /** 蒸發皿內已結晶析出的食鹽質量 (g) */
  dishSaltCrystalG: number;
  /** 已蒸發散失的水蒸氣質量 (g) */
  evaporatedWaterG: number;
  /** 加熱蒸發進度 (0–1) */
  evaporationFraction: number;
  statusMessage: string;
  physicalState: PhysicalState<number>;
}

export interface SeparationMassConservationCheck {
  initialSaltMassG: number;
  accountedSaltMassG: number;
  initialSandMassG: number;
  accountedSandMassG: number;
  addedWaterMassG: number;
  accountedWaterMassG: number;
  totalInitialMassG: number;
  totalAccountedMassG: number;
  isSaltConserved: boolean;
  isSandConserved: boolean;
  isWaterConserved: boolean;
  isTotalMassConserved: boolean;
  saltRecoveryRatio: number;
  sandRecoveryRatio: number;
}

/**
 * 建立食鹽與細砂分離四階段狀態機起始狀態（階段 1：mixed）
 */
export function createInitialSeparationState(input?: {
  saltMassG?: number;
  sandMassG?: number;
  temperatureC?: number;
}): SeparationState {
  const initialSaltMassG = input?.saltMassG ?? 10.0;
  const initialSandMassG = input?.sandMassG ?? 10.0;
  const temperatureC = input?.temperatureC ?? 25;

  if (
    !Number.isFinite(initialSaltMassG) ||
    !Number.isFinite(initialSandMassG) ||
    !Number.isFinite(temperatureC) ||
    initialSaltMassG < 0 ||
    initialSandMassG < 0
  ) {
    return {
      stage: 'mixed',
      temperatureC,
      initialSaltMassG: Math.max(0, initialSaltMassG),
      initialSandMassG: Math.max(0, initialSandMassG),
      addedWaterMassG: 0,
      beakerSaltSolidG: 0,
      beakerSaltDissolvedG: 0,
      beakerSandSolidG: 0,
      beakerWaterG: 0,
      filterPaperSandG: 0,
      filterPaperSaltG: 0,
      dishWaterG: 0,
      dishSaltDissolvedG: 0,
      dishSaltCrystalG: 0,
      evaporatedWaterG: 0,
      evaporationFraction: 0,
      statusMessage: '食鹽與細砂質量不可為負數',
      physicalState: physicalInvalid('食鹽與細砂質量不可為負數'),
    };
  }

  if (initialSaltMassG === 0 && initialSandMassG === 0) {
    return {
      stage: 'mixed',
      temperatureC,
      initialSaltMassG: 0,
      initialSandMassG: 0,
      addedWaterMassG: 0,
      beakerSaltSolidG: 0,
      beakerSaltDissolvedG: 0,
      beakerSandSolidG: 0,
      beakerWaterG: 0,
      filterPaperSandG: 0,
      filterPaperSaltG: 0,
      dishWaterG: 0,
      dishSaltDissolvedG: 0,
      dishSaltCrystalG: 0,
      evaporatedWaterG: 0,
      evaporationFraction: 0,
      statusMessage: '燒杯內目前沒有食鹽與細砂樣本',
      physicalState: physicalPausedCondition('請設定食鹽與細砂起始質量'),
    };
  }

  return {
    stage: 'mixed',
    temperatureC,
    initialSaltMassG,
    initialSandMassG,
    addedWaterMassG: 0,
    beakerSaltSolidG: initialSaltMassG,
    beakerSaltDissolvedG: 0,
    beakerSandSolidG: initialSandMassG,
    beakerWaterG: 0,
    filterPaperSandG: 0,
    filterPaperSaltG: 0,
    dishWaterG: 0,
    dishSaltDissolvedG: 0,
    dishSaltCrystalG: 0,
    evaporatedWaterG: 0,
    evaporationFraction: 0,
    statusMessage: '階段 1／4：食鹽與細砂均勻混合於燒杯中，請加水並攪拌溶解食鹽。',
    physicalState: physicalValue(initialSaltMassG + initialSandMassG, {
      unit: 'g',
      precision: 1,
    }),
  };
}

/**
 * 階段 2：加水溶解與攪拌（細砂不溶於水，食鹽依該溫度之溶解度溶入水中）
 */
export function dissolveSeparationMixture(
  state: SeparationState,
  waterMassG: number,
): SeparationState {
  if (!Number.isFinite(waterMassG) || waterMassG < 0) {
    return {
      ...state,
      statusMessage: '加入水量不可為負數',
      physicalState: physicalInvalid('加入水量不可為負數'),
    };
  }
  if (waterMassG === 0) {
    return {
      ...state,
      statusMessage: '請加入大於 0 g 的純水以溶解食鹽',
      physicalState: physicalPausedCondition('尚未加入水量'),
    };
  }
  if (state.stage === 'filtered' || state.stage === 'crystallized') {
    return {
      ...state,
      statusMessage: '已完成過濾，若需重新加水請先重設分離流程',
      physicalState: physicalPausedCondition('目前處於過濾後階段，需重設才能再於燒杯加水'),
    };
  }

  const solState = computeSolubilityPer100gWater('NaCl', state.temperatureC);
  if (solState.kind !== 'value') {
    return {
      ...state,
      statusMessage: '目前溫度超出液態水溶解度範圍',
      physicalState: solState,
    };
  }

  const nextTotalWaterG = state.addedWaterMassG + waterMassG;
  const maxSolubleSaltG = (solState.value * nextTotalWaterG) / 100;
  const dissolvedSaltG = Math.min(state.initialSaltMassG, maxSolubleSaltG);
  const undissolvedSaltG = Math.max(0, state.initialSaltMassG - dissolvedSaltG);

  const statusMessage =
    undissolvedSaltG > 1e-6
      ? `水量不足！${nextTotalWaterG.toFixed(1)} g 水最多溶解 ${dissolvedSaltG.toFixed(1)} g 食鹽，尚有 ${undissolvedSaltG.toFixed(1)} g 未溶解。`
      : `階段 2／4：食鹽 (${dissolvedSaltG.toFixed(1)} g) 已完全溶於水中，細砂 (${state.initialSandMassG.toFixed(1)} g) 不溶於水並沉於杯底。`;

  return {
    ...state,
    stage: 'dissolved',
    addedWaterMassG: nextTotalWaterG,
    beakerWaterG: nextTotalWaterG,
    beakerSaltDissolvedG: dissolvedSaltG,
    beakerSaltSolidG: undissolvedSaltG,
    beakerSandSolidG: state.initialSandMassG,
    statusMessage,
    physicalState: physicalValue(dissolvedSaltG, { unit: 'g', precision: 2 }),
  };
}

/**
 * 階段 3：傾析與濾紙過濾（玻棒引流：細砂截留於濾紙，食鹽水通過濾紙進入蒸發皿）
 */
export function filterSeparationMixture(state: SeparationState): SeparationState {
  if (state.stage === 'mixed' || state.addedWaterMassG <= EPSILON) {
    return {
      ...state,
      statusMessage: '尚未加水溶解食鹽，無法進行傾析與過濾操作',
      physicalState: physicalPausedCondition('請先完成「加水溶解」再進行濾紙過濾'),
    };
  }

  if (state.stage === 'filtered' || state.stage === 'crystallized') {
    return state;
  }

  const trappedSandG = state.beakerSandSolidG;
  const trappedSaltG = state.beakerSaltSolidG;
  const passedWaterG = state.beakerWaterG;
  const passedSaltG = state.beakerSaltDissolvedG;

  const statusMessage =
    trappedSaltG > 1e-6
      ? `階段 3／4：細砂 (${trappedSandG.toFixed(1)} g) 與未溶食鹽 (${trappedSaltG.toFixed(1)} g) 被濾紙截留；已溶食鹽水通過濾紙流入蒸發皿。`
      : `階段 3／4：過濾完成！細砂 (${trappedSandG.toFixed(1)} g) 粒徑大於濾紙孔隙而被截留；食鹽粒子隨水通過濾紙進入蒸發皿。`;

  return {
    ...state,
    stage: 'filtered',
    beakerWaterG: 0,
    beakerSaltDissolvedG: 0,
    beakerSaltSolidG: 0,
    beakerSandSolidG: 0,
    filterPaperSandG: trappedSandG,
    filterPaperSaltG: trappedSaltG,
    dishWaterG: passedWaterG,
    dishSaltDissolvedG: passedSaltG,
    dishSaltCrystalG: 0,
    evaporatedWaterG: 0,
    evaporationFraction: 0,
    statusMessage,
    physicalState: physicalValue(trappedSandG, { unit: 'g', precision: 2 }),
  };
}

/**
 * 階段 4：蒸發皿加熱蒸發水分，結晶回收食鹽（evaporationFraction 介於 0 與 1 之間）
 */
export function heatSeparationEvaporate(
  state: SeparationState,
  evaporationFraction: number,
): SeparationState {
  if (!Number.isFinite(evaporationFraction) || evaporationFraction < 0 || evaporationFraction > 1) {
    return {
      ...state,
      statusMessage: '蒸發進度必須介於 0 與 1 之間',
      physicalState: physicalInvalid('蒸發進度必須介於 0 與 1 之間'),
    };
  }

  if (state.stage === 'mixed' || state.stage === 'dissolved') {
    return {
      ...state,
      statusMessage: '請先完成濾紙過濾分離細砂，再加熱蒸發皿結晶食鹽',
      physicalState: physicalPausedCondition('尚未完成濾紙過濾'),
    };
  }

  const totalFiltrateWaterG = state.dishWaterG + state.evaporatedWaterG;
  const totalFiltrateSaltG = state.dishSaltDissolvedG + state.dishSaltCrystalG;

  const nextEvaporatedWaterG = totalFiltrateWaterG * evaporationFraction;
  const nextDishWaterG = Math.max(0, totalFiltrateWaterG - nextEvaporatedWaterG);

  const boilingSol = computeSolubilityPer100gWater('NaCl', 100);
  const solAt100 = boilingSol.kind === 'value' ? boilingSol.value : 39.8;
  const maxDissolvedInRemaining =
    nextDishWaterG <= 1e-9 ? 0 : (solAt100 * nextDishWaterG) / 100;

  const nextDishSaltDissolvedG = Math.min(totalFiltrateSaltG, maxDissolvedInRemaining);
  const nextDishSaltCrystalG = Math.max(0, totalFiltrateSaltG - nextDishSaltDissolvedG);

  const completed = evaporationFraction >= 1 - 1e-9;
  const nextStage: SeparationStage = completed ? 'crystallized' : 'filtered';

  const statusMessage = completed
    ? `階段 4／4 完成：水分完全蒸發，蒸發皿回收食鹽晶體 ${nextDishSaltCrystalG.toFixed(1)} g，濾紙截留細砂 ${state.filterPaperSandG.toFixed(1)} g。`
    : `階段 4／4 加熱蒸發中（${Math.round(evaporationFraction * 100)}%）：水分子持續氣化逸散，食鹽結晶析出 ${nextDishSaltCrystalG.toFixed(1)} g。`;

  return {
    ...state,
    stage: nextStage,
    dishWaterG: completed ? 0 : nextDishWaterG,
    dishSaltDissolvedG: completed ? 0 : nextDishSaltDissolvedG,
    dishSaltCrystalG: completed ? totalFiltrateSaltG : nextDishSaltCrystalG,
    evaporatedWaterG: completed ? totalFiltrateWaterG : nextEvaporatedWaterG,
    evaporationFraction,
    statusMessage,
    physicalState: physicalValue(
      completed ? totalFiltrateSaltG : nextDishSaltCrystalG,
      { unit: 'g', precision: 2 },
    ),
  };
}

/**
 * 檢核分離全流程中食鹽、細砂與水是否嚴格滿足質量守恆
 */
export function verifySeparationMassConservation(
  state: SeparationState,
): SeparationMassConservationCheck {
  const accountedSaltMassG =
    state.beakerSaltSolidG +
    state.beakerSaltDissolvedG +
    state.filterPaperSaltG +
    state.dishSaltDissolvedG +
    state.dishSaltCrystalG;

  const accountedSandMassG = state.beakerSandSolidG + state.filterPaperSandG;
  const accountedWaterMassG =
    state.beakerWaterG + state.dishWaterG + state.evaporatedWaterG;

  const totalInitialMassG =
    state.initialSaltMassG + state.initialSandMassG + state.addedWaterMassG;
  const totalAccountedMassG =
    accountedSaltMassG + accountedSandMassG + accountedWaterMassG;

  const isSaltConserved =
    Math.abs(accountedSaltMassG - state.initialSaltMassG) <= 1e-6;
  const isSandConserved =
    Math.abs(accountedSandMassG - state.initialSandMassG) <= 1e-6;
  const isWaterConserved =
    Math.abs(accountedWaterMassG - state.addedWaterMassG) <= 1e-6;
  const isTotalMassConserved =
    Math.abs(totalAccountedMassG - totalInitialMassG) <= 1e-6;

  const saltRecoveryRatio =
    state.initialSaltMassG > EPSILON
      ? state.dishSaltCrystalG / state.initialSaltMassG
      : 0;
  const sandRecoveryRatio =
    state.initialSandMassG > EPSILON
      ? state.filterPaperSandG / state.initialSandMassG
      : 0;

  return {
    initialSaltMassG: state.initialSaltMassG,
    accountedSaltMassG,
    initialSandMassG: state.initialSandMassG,
    accountedSandMassG,
    addedWaterMassG: state.addedWaterMassG,
    accountedWaterMassG,
    totalInitialMassG,
    totalAccountedMassG,
    isSaltConserved,
    isSandConserved,
    isWaterConserved,
    isTotalMassConserved,
    saltRecoveryRatio,
    sandRecoveryRatio,
  };
}

// ==================== 3. 重量百分濃度 P% 與 0–100°C 溶解度曲線模型（供 T09 子實驗 3 復用） ====================

export interface SoluteMetadata {
  id: SoluteId;
  formula: string;
  nameZh: string;
  colorHex: string;
  solubilityNote: string;
}

export const M02_SOLUTES: Record<SoluteId, SoluteMetadata> = {
  NaCl: {
    id: 'NaCl',
    formula: 'NaCl',
    nameZh: '食鹽（氯化鈉）',
    colorHex: '#0284c7',
    solubilityNote: '溶解度受溫度影響極小（0°C 約 35.7 g → 100°C 約 39.8 g / 100 g 水）',
  },
  KNO3: {
    id: 'KNO3',
    formula: 'KNO₃',
    nameZh: '硝酸鉀',
    colorHex: '#dc2626',
    solubilityNote: '溶解度隨溫度升高劇烈增大（降溫極易結晶析出）',
  },
  sugar: {
    id: 'sugar',
    formula: 'C₁₂H₂₂O₁₁',
    nameZh: '砂糖（蔗糖）',
    colorHex: '#d97706',
    solubilityNote: '極易溶於水，且隨溫度升高溶解度顯著增加',
  },
} as const;

export interface WeightPercentResult {
  soluteMassG: number;
  solventMassG: number;
  solutionMassG: number;
  percent: number;
  percentState: PhysicalState<number>;
}

/**
 * 計算日常重量百分濃度 P% = m_solute / (m_solute + m_solvent) × 100%
 */
export function computeWeightPercentConcentration(input: {
  soluteMassG: number;
  solventMassG: number;
}): WeightPercentResult {
  const { soluteMassG, solventMassG } = input;
  const fail = (
    percentState: PhysicalState<number>,
  ): WeightPercentResult => ({
    soluteMassG,
    solventMassG,
    solutionMassG: 0,
    percent: 0,
    percentState,
  });

  if (
    !Number.isFinite(soluteMassG) ||
    !Number.isFinite(solventMassG) ||
    soluteMassG < 0 ||
    solventMassG < 0
  ) {
    return fail(physicalInvalid('溶質與溶劑質量不可為負數'));
  }

  if (soluteMassG === 0 && solventMassG === 0) {
    return fail(physicalPausedCondition('尚未加入溶質與溶劑水，溶液總質量不可為 0'));
  }

  if (solventMassG <= EPSILON && soluteMassG > 0) {
    return fail(physicalPausedCondition('尚未加入溶劑水，無法配製水溶液'));
  }

  const solutionMassG = soluteMassG + solventMassG;
  const percent = (soluteMassG / solutionMassG) * 100;

  return {
    soluteMassG,
    solventMassG,
    solutionMassG,
    percent,
    percentState: physicalValue(percent, { unit: '%', precision: 2 }),
  };
}

/**
 * 依目標重量百分濃度與總質量反推所需溶質與水質量
 */
export function computeTargetSoluteAndWater(input: {
  targetPercent: number;
  targetTotalMassG: number;
}): {
  soluteMassG: number;
  solventMassG: number;
  state: PhysicalState<number>;
} {
  const { targetPercent, targetTotalMassG } = input;
  if (
    !Number.isFinite(targetPercent) ||
    !Number.isFinite(targetTotalMassG) ||
    targetPercent < 0 ||
    targetPercent > 100 ||
    targetTotalMassG <= 0
  ) {
    return {
      soluteMassG: 0,
      solventMassG: 0,
      state: physicalInvalid('目標濃度須為 0–100%，且溶液總質量必須大於 0'),
    };
  }

  const soluteMassG = (targetTotalMassG * targetPercent) / 100;
  const solventMassG = targetTotalMassG - soluteMassG;
  return {
    soluteMassG,
    solventMassG,
    state: physicalValue(soluteMassG, { unit: 'g', precision: 2 }),
  };
}

export type SaturationStatus =
  | 'unsaturated'
  | 'saturated'
  | 'oversaturated_precipitate';

export interface SolutionSaturationResult {
  soluteId: SoluteId;
  temperatureC: number;
  waterMassG: number;
  addedSoluteG: number;
  solubilityPer100gWater: number;
  maxSolubleG: number;
  dissolvedG: number;
  precipitateG: number;
  /** 以實際已溶解溶質計算之水溶液重量百分濃度 P% */
  actualConcentrationPct: number;
  status: SaturationStatus;
  statusLabelZh: string;
  state: PhysicalState<number>;
}

/**
 * 評估 0–100°C 下特定溶質水溶液之溶解度、飽和狀態、沉澱析出克數與實際濃度 P%
 */
export function evaluateSolutionSaturation(input: {
  soluteId: SoluteId;
  temperatureC: number;
  addedSoluteG: number;
  waterMassG: number;
}): SolutionSaturationResult {
  const { soluteId, temperatureC, addedSoluteG, waterMassG } = input;

  const fail = (state: PhysicalState<number>): SolutionSaturationResult => ({
    soluteId,
    temperatureC,
    waterMassG,
    addedSoluteG,
    solubilityPer100gWater: 0,
    maxSolubleG: 0,
    dissolvedG: 0,
    precipitateG: 0,
    actualConcentrationPct: 0,
    status: 'unsaturated',
    statusLabelZh: '條件無效',
    state,
  });

  if (
    !Number.isFinite(temperatureC) ||
    !Number.isFinite(addedSoluteG) ||
    !Number.isFinite(waterMassG)
  ) {
    return fail(physicalInvalid('溫度、溶質與水質量必須為有效數值'));
  }

  if (addedSoluteG < 0 || waterMassG < 0) {
    return fail(physicalInvalid('溶質與水質量不可為負數'));
  }

  if (waterMassG === 0) {
    return fail(physicalPausedCondition('溶劑水質量必須大於 0 g'));
  }

  if (temperatureC < -273.15) {
    return fail(physicalInvalid('溫度不可低於絕對零度 (-273.15°C)'));
  }

  if (temperatureC < 0 || temperatureC > 100) {
    return fail(
      physicalUnmodeled('水溶液溶解度曲線模型僅適用 0°C–100°C 液態水範圍'),
    );
  }

  const solState = computeSolubilityPer100gWater(soluteId, temperatureC);
  if (solState.kind !== 'value') {
    return fail(solState);
  }

  const solubilityPer100gWater = solState.value;
  const maxSolubleG = (solubilityPer100gWater * waterMassG) / 100;
  const dissolvedG = Math.min(addedSoluteG, maxSolubleG);
  const precipitateG = Math.max(0, addedSoluteG - maxSolubleG);

  const conc = computeWeightPercentConcentration({
    soluteMassG: dissolvedG,
    solventMassG: waterMassG,
  });

  let status: SaturationStatus;
  let statusLabelZh: string;
  if (precipitateG > 1e-6) {
    status = 'oversaturated_precipitate';
    statusLabelZh = '過量飽和（析出結晶沉澱）';
  } else if (Math.abs(addedSoluteG - maxSolubleG) <= 1e-6) {
    status = 'saturated';
    statusLabelZh = '恰好飽和';
  } else {
    status = 'unsaturated';
    statusLabelZh = '未飽和';
  }

  return {
    soluteId,
    temperatureC,
    waterMassG,
    addedSoluteG,
    solubilityPer100gWater,
    maxSolubleG,
    dissolvedG,
    precipitateG,
    actualConcentrationPct: conc.percent,
    status,
    statusLabelZh,
    state: physicalValue(dissolvedG, { unit: 'g', precision: 2 }),
  };
}

export interface CoolingCrystallizationResult {
  initialState: SolutionSaturationResult;
  finalState: SolutionSaturationResult;
  /** 降溫後新析出之結晶克數（若升溫再溶解則為 0） */
  newlyCrystallizedG: number;
  /** 若升溫使原本沉澱再溶解之克數 */
  newlyDissolvedG: number;
  /** 總析出沉澱量 (g) */
  totalPrecipitateG: number;
  /** 溶質總質量守恆：溶解量 + 析出量 === 總加入溶質質量 */
  isSoluteMassConserved: boolean;
  crystallizedState: PhysicalState<number>;
}

/**
 * 計算溶液在溫度變化（例如 80°C 降溫至 20°C）後之析出結晶克數與質量守恆檢核
 */
export function computeCoolingCrystallization(input: {
  soluteId: SoluteId;
  initialTempC: number;
  finalTempC: number;
  addedSoluteG: number;
  waterMassG: number;
}): CoolingCrystallizationResult {
  const initialState = evaluateSolutionSaturation({
    soluteId: input.soluteId,
    temperatureC: input.initialTempC,
    addedSoluteG: input.addedSoluteG,
    waterMassG: input.waterMassG,
  });

  const finalState = evaluateSolutionSaturation({
    soluteId: input.soluteId,
    temperatureC: input.finalTempC,
    addedSoluteG: input.addedSoluteG,
    waterMassG: input.waterMassG,
  });

  if (initialState.state.kind !== 'value') {
    return {
      initialState,
      finalState,
      newlyCrystallizedG: 0,
      newlyDissolvedG: 0,
      totalPrecipitateG: 0,
      isSoluteMassConserved: false,
      crystallizedState: initialState.state,
    };
  }

  if (finalState.state.kind !== 'value') {
    return {
      initialState,
      finalState,
      newlyCrystallizedG: 0,
      newlyDissolvedG: 0,
      totalPrecipitateG: 0,
      isSoluteMassConserved: false,
      crystallizedState: finalState.state,
    };
  }

  const newlyCrystallizedG = Math.max(
    0,
    finalState.precipitateG - initialState.precipitateG,
  );
  const newlyDissolvedG = Math.max(
    0,
    finalState.dissolvedG - initialState.dissolvedG,
  );
  const isSoluteMassConserved =
    Math.abs(finalState.dissolvedG + finalState.precipitateG - input.addedSoluteG) <=
      1e-6 &&
    Math.abs(
      initialState.dissolvedG + initialState.precipitateG - input.addedSoluteG,
    ) <= 1e-6;

  return {
    initialState,
    finalState,
    newlyCrystallizedG,
    newlyDissolvedG,
    totalPrecipitateG: finalState.precipitateG,
    isSoluteMassConserved,
    crystallizedState: physicalValue(newlyCrystallizedG, {
      unit: 'g',
      precision: 2,
    }),
  };
}

export interface SolubilityCurvePoint {
  tempC: number;
  gramsPer100gWater: number;
}

/**
 * 取得 0–100°C 指定步階之溶解度曲線點列（供繪製 S-T 曲線）
 */
export function getSolubilityCurveSeries(
  soluteId: SoluteId,
  stepC = 10,
): SolubilityCurvePoint[] {
  const safeStep = Math.max(1, Math.min(50, Math.round(stepC)));
  const points: SolubilityCurvePoint[] = [];
  for (let t = 0; t <= 100; t += safeStep) {
    const res = computeSolubilityPer100gWater(soluteId, t);
    if (res.kind === 'value') {
      points.push({ tempC: t, gramsPer100gWater: res.value });
    }
  }
  if (points.length === 0 || points[points.length - 1].tempC !== 100) {
    const res = computeSolubilityPer100gWater(soluteId, 100);
    if (res.kind === 'value') {
      points.push({ tempC: 100, gramsPer100gWater: res.value });
    }
  }
  return points;
}

// ==================== 4. 真實器材組裝、濾紙摺疊撕角與物理後果模型 ====================

export interface GasApparatusLeakCheck {
  isSealed: boolean;
  /** 實際進入導氣管的氣體比例 (0–1) */
  deliveryEfficiency: number;
  leakReason: string | null;
}

/**
 * 計算錐形瓶液面高度比（0–0.65，相對於瓶底到瓶頸高度）
 */
export function computeFlaskLiquidLevelRatio(reagentVolumeMl: number): number {
  if (!Number.isFinite(reagentVolumeMl) || reagentVolumeMl <= EPSILON) {
    return 0;
  }
  return Math.min(0.65, 0.14 + (reagentVolumeMl / 50) * 0.36);
}

/**
 * 判斷薊頭漏斗長管末端是否已浸入液面下形成液封
 * thistleDepthRatio: 0（最頂端、高於液面）至 1（最底端、貼近瓶底）
 */
export function isThistleFunnelSealed(
  thistleDepthRatio: number,
  reagentVolumeMl: number,
): boolean {
  if (!Number.isFinite(thistleDepthRatio) || !Number.isFinite(reagentVolumeMl)) {
    return false;
  }
  if (reagentVolumeMl <= EPSILON) {
    return false;
  }
  const clampedDepth = Math.max(0, Math.min(1, thistleDepthRatio));
  const tipHeightFromBottom = Math.max(0.04, 1 - clampedDepth);
  const liquidHeightFromBottom = computeFlaskLiquidLevelRatio(reagentVolumeMl);
  return tipHeightFromBottom < liquidHeightFromBottom;
}

/**
 * 評估製氣裝置氣密性與漏氣物理後果
 */
export function evaluateGasApparatusLeak(input: {
  stopperInserted: boolean;
  thistleDepthRatio: number;
  reagentVolumeMl: number;
}): GasApparatusLeakCheck {
  if (!input.stopperInserted) {
    return {
      isSealed: false,
      deliveryEfficiency: 0,
      leakReason: '尚未塞上橡皮塞與導氣管，氣體直接從錐形瓶口逸散！',
    };
  }
  if (input.reagentVolumeMl <= EPSILON) {
    return {
      isSealed: false,
      deliveryEfficiency: 0,
      leakReason: '尚未從薊頭漏斗注入液體藥品，無反應進行。',
    };
  }
  if (!isThistleFunnelSealed(input.thistleDepthRatio, input.reagentVolumeMl)) {
    return {
      isSealed: false,
      deliveryEfficiency: 0.08,
      leakReason:
        '薊頭漏斗長管末端未伸入液面下！氣體從漏斗口直接漏出，導管幾乎收不到氣泡。請向下拖曳薊頭漏斗至液面下。',
    };
  }
  return {
    isSealed: true,
    deliveryEfficiency: 1,
    leakReason: null,
  };
}

// ---------- 子實驗 2：濾紙摺疊撕角、過濾架組裝與加熱規範模型 ----------

export interface FilterPaperState {
  /** 0=圓形未摺, 1=對摺一次(半圓), 2=再對摺(1/4扇形) */
  foldCount: 0 | 1 | 2;
  /** 是否已撕去外層一角以利貼合漏斗內壁 */
  cornerTorn: boolean;
  /** 是否已撐開成三層／一層圓錐狀 */
  openedToCone: boolean;
  /** 是否已放入漏斗中 */
  placedInFunnel: boolean;
  /** 是否已用純水潤濕使濾紙緊貼漏斗內壁 */
  wetted: boolean;
}

export function createInitialFilterPaperState(): FilterPaperState {
  return {
    foldCount: 0,
    cornerTorn: false,
    openedToCone: false,
    placedInFunnel: false,
    wetted: false,
  };
}

export type GlassRodPlacement = 'none' | 'single_layer' | 'triple_layer';

export interface FiltrationRigState {
  standPlaced: boolean;
  funnelOnStand: boolean;
  receivingBeakerPlaced: boolean;
  /** 漏斗頸斜口是否緊靠下方燒杯內壁 */
  stemTouchingWall: boolean;
  /** 玻棒引流靠放位置 */
  glassRodPlacement: GlassRodPlacement;
  /** 濾液是否因違規操作導致細砂漏入而混濁 */
  filtrateTurbid: boolean;
  /** 濾紙是否被液柱沖破或戳破 */
  paperTornByPour: boolean;
  /** 是否發生液滴飛濺 */
  splashingOccurred: boolean;
  /** 傾倒過濾進度 (0–1) */
  pourProgress: number;
  /** 最近一次物理回饋／警告 */
  lastWarning: string | null;
}

export function createInitialFiltrationRigState(): FiltrationRigState {
  return {
    standPlaced: false,
    funnelOnStand: false,
    receivingBeakerPlaced: false,
    stemTouchingWall: false,
    glassRodPlacement: 'none',
    filtrateTurbid: false,
    paperTornByPour: false,
    splashingOccurred: false,
    pourProgress: 0,
    lastWarning: null,
  };
}

export interface FiltrationPourStepResult {
  nextRig: FiltrationRigState;
  effectiveSpeedMultiplier: number;
  warning: string | null;
}

/**
 * 評估傾倒過濾單步物理結果（流速、飛濺、破紙、濾液混濁）
 */
export function evaluateFiltrationPourStep(input: {
  paper: FilterPaperState;
  rig: FiltrationRigState;
  pourRate: 'slow' | 'fast';
  dtSec: number;
}): FiltrationPourStepResult {
  const { paper, rig, pourRate, dtSec } = input;
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return { nextRig: rig, effectiveSpeedMultiplier: 0, warning: null };
  }

  if (!rig.standPlaced || !rig.funnelOnStand || !paper.placedInFunnel || !rig.receivingBeakerPlaced) {
    const warning = '過濾裝置尚未組裝完成（請確認漏斗架、含濾紙漏斗與接液燒杯皆已就位）！';
    return {
      nextRig: { ...rig, lastWarning: warning },
      effectiveSpeedMultiplier: 0,
      warning,
    };
  }

  const warnings: string[] = [];
  let speedMult = 1.0;
  let splashingOccurred = rig.splashingOccurred;
  let paperTornByPour = rig.paperTornByPour;
  let filtrateTurbid = rig.filtrateTurbid;

  if (!paper.cornerTorn || !paper.wetted) {
    speedMult = 0.45;
    warnings.push('濾紙未撕角或未滴水潤濕貼合，留有氣隙導致過濾流速明顯變慢！');
  }

  if (!rig.stemTouchingWall) {
    splashingOccurred = true;
    warnings.push('漏斗頸斜口未緊靠燒杯內壁，濾液滴落產生飛濺！');
  }

  if (rig.glassRodPlacement === 'none') {
    paperTornByPour = true;
    filtrateTurbid = true;
    warnings.push('未以玻璃棒引流！液柱直接沖破濾紙，細砂漏入下方燒杯使濾液變混濁。');
  } else if (rig.glassRodPlacement === 'single_layer') {
    paperTornByPour = true;
    filtrateTurbid = true;
    warnings.push('玻璃棒靠在單層濾紙側容易戳破濾紙！細砂漏入濾液變混濁，請改靠三層濾紙側。');
  }

  if (pourRate === 'fast') {
    filtrateTurbid = true;
    warnings.push('傾倒過快使液面高於濾紙邊緣，細砂從縫隙流下導致濾液變混濁！');
  }

  const nextProgress = Math.min(1, rig.pourProgress + dtSec * 0.32 * speedMult);
  const combinedWarning = warnings.length > 0 ? warnings[0] : null;

  return {
    nextRig: {
      ...rig,
      splashingOccurred,
      paperTornByPour,
      filtrateTurbid,
      pourProgress: nextProgress,
      lastWarning: combinedWarning,
    },
    effectiveSpeedMultiplier: speedMult,
    warning: combinedWarning,
  };
}

export interface EvaporationRigState {
  tripodPlaced: boolean;
  gauzePlaced: boolean;
  dishPlaced: boolean;
  filtratePoured: boolean;
  lampLit: boolean;
  extinguishedWithCap: boolean;
  blowAttempted: boolean;
  crackedWarning: boolean;
  spatterWarning: boolean;
}

export function createInitialEvaporationRigState(): EvaporationRigState {
  return {
    tripodPlaced: false,
    gauzePlaced: false,
    dishPlaced: false,
    filtratePoured: false,
    lampLit: false,
    extinguishedWithCap: false,
    blowAttempted: false,
    crackedWarning: false,
    spatterWarning: false,
  };
}

export interface SeparationProtocolCompliance {
  filterPaperFoldedAndTorn: boolean;
  filterPaperWetted: boolean;
  stemTouchingWall: boolean;
  glassRodOnTripleLayer: boolean;
  filtrateClear: boolean;
  gauzeUsed: boolean;
  extinguishedWithCap: boolean;
  allCompliant: boolean;
}

/**
 * 檢核子實驗 2 全流程是否符合標準實驗操作規範（供過關任務 M02-T2 判分）
 */
export function evaluateSeparationProtocolCompliance(input: {
  paper: FilterPaperState;
  rig: FiltrationRigState;
  evap: EvaporationRigState;
}): SeparationProtocolCompliance {
  const filterPaperFoldedAndTorn =
    input.paper.foldCount === 2 &&
    input.paper.cornerTorn &&
    input.paper.openedToCone &&
    input.paper.placedInFunnel;
  const filterPaperWetted = input.paper.wetted;
  const stemTouchingWall = input.rig.stemTouchingWall && !input.rig.splashingOccurred;
  const glassRodOnTripleLayer =
    input.rig.glassRodPlacement === 'triple_layer' && !input.rig.paperTornByPour;
  const filtrateClear = input.rig.pourProgress >= 0.99 && !input.rig.filtrateTurbid;
  const gauzeUsed = input.evap.gauzePlaced && !input.evap.crackedWarning;
  const extinguishedWithCap = input.evap.extinguishedWithCap && !input.evap.lampLit;

  return {
    filterPaperFoldedAndTorn,
    filterPaperWetted,
    stemTouchingWall,
    glassRodOnTripleLayer,
    filtrateClear,
    gauzeUsed,
    extinguishedWithCap,
    allCompliant:
      filterPaperFoldedAndTorn &&
      filterPaperWetted &&
      stemTouchingWall &&
      glassRodOnTripleLayer &&
      filtrateClear &&
      gauzeUsed &&
      extinguishedWithCap,
  };
}
