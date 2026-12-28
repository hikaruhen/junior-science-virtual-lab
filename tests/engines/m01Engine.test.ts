import { describe, expect, it } from 'vitest';
import { computeBalanceScaleState } from '../../src/engines/instrumentMath';
import { formatPhysicalState } from '../../src/types/simulation';
import {
  M01_MATERIALS,
  WATER_DENSITY_G_CM3,
  analyzeBalanceSystematicError,
  classifyBuoyancy,
  computeCylinderParallaxState,
  computeDensityState,
  computeDisplacementVolume,
  computeMaterialMvGroups,
  computeRepeatedMeasurementStats,
  evaluateCylinderInput,
  evaluateRulerInput,
  formatCylinderReading,
  getM01MaterialById,
  matchMaterialByDensity,
} from '../../src/modules/M01_MeasurementDensity/m01Engine';

describe('M01 基礎測量與密度實驗室純數學模型 (m01Engine)', () => {
  it('量筒凹液面視角應滿足：平視零誤差、俯視偏大、仰視偏小與角度對稱性', () => {
    const eyeLevel = computeCylinderParallaxState({
      trueVolumeMl: 45.0,
      minScaleMl: 1,
      viewMode: 'eye_level',
    });
    expect(eyeLevel.parallaxErrorMl).toBe(0);
    expect(eyeLevel.apparentVolumeMl).toBeCloseTo(45.0, 6);
    expect(eyeLevel.biasDirection).toBe('zero');

    const lookDown = computeCylinderParallaxState({
      trueVolumeMl: 45.0,
      minScaleMl: 1,
      viewMode: 'look_down',
      eyeAngleDeg: 20,
    });
    expect(lookDown.apparentVolumeMl).toBeGreaterThan(45.0);
    expect(lookDown.parallaxErrorMl).toBeGreaterThan(0);
    expect(lookDown.biasDirection).toBe('overestimate');

    const lookUp = computeCylinderParallaxState({
      trueVolumeMl: 45.0,
      minScaleMl: 1,
      viewMode: 'look_up',
      eyeAngleDeg: 20,
    });
    expect(lookUp.apparentVolumeMl).toBeLessThan(45.0);
    expect(lookUp.parallaxErrorMl).toBeLessThan(0);
    expect(lookUp.biasDirection).toBe('underestimate');

    // ±20° 視線偏差應具嚴格正負對稱性
    expect(lookDown.parallaxErrorMl).toBeCloseTo(-lookUp.parallaxErrorMl, 6);

    // 俯視角度越大，誤差越大（單調性）
    const steeperDown = computeCylinderParallaxState({
      trueVolumeMl: 45.0,
      minScaleMl: 1,
      viewMode: 'look_down',
      eyeAngleDeg: 30,
    });
    expect(steeperDown.parallaxErrorMl).toBeGreaterThan(lookDown.parallaxErrorMl);
  });

  it('量筒最小刻度 1 mL 與 2 mL 應輸出正確準確值與估計位數，並正確處理邊界', () => {
    const fine = formatCylinderReading(24.5, 1);
    expect(fine.decimalPlaces).toBe(1);
    expect(fine.accurateText).toBe('24.');
    expect(fine.estimatedDigit).toBe('5');
    expect(fine.fullText).toBe('24.5 mL');

    const coarse = formatCylinderReading(25, 2);
    expect(coarse.decimalPlaces).toBe(0);
    expect(coarse.accurateText).toBe('25');
    expect(coarse.estimatedDigit).toBe('');
    expect(coarse.readingGuide).toContain('最小刻度 2 mL，估計至個位數 1 mL');
    expect(coarse.fullText).toBe('25 mL');

    const coarseEven = formatCylinderReading(46, 2);
    expect(coarseEven.accurateText).toBe('46');
    expect(coarseEven.estimatedDigit).toBe('');
    expect(coarseEven.fullText).toBe('46 mL');

    const negativeVol = computeCylinderParallaxState({
      trueVolumeMl: -5,
      minScaleMl: 1,
      viewMode: 'eye_level',
    });
    expect(negativeVol.readingState.kind).toBe('invalid');

    const overflowVol = computeCylinderParallaxState({
      trueVolumeMl: 120,
      minScaleMl: 1,
      maxCapacityMl: 100,
      viewMode: 'eye_level',
    });
    expect(overflowVol.readingState.kind).toBe('unmodeled');
    expect(formatPhysicalState(overflowVol.readingState).text).toBe('—');
  });

  it('學生讀數輸入判別應同步驗證數值與估計位數（直尺與量筒）', () => {
    // 直尺 0.1 cm 最小刻度需小數 2 位
    expect(evaluateRulerInput('6.45', 6.45, 0.1).isCorrect).toBe(true);
    const missingDigit = evaluateRulerInput('6.5', 6.45, 0.1);
    expect(missingDigit.isCorrect).toBe(false);
    expect(missingDigit.isPrecisionCorrect).toBe(false);

    // 直尺 1 cm 最小刻度需小數 1 位
    expect(evaluateRulerInput('6.5', 6.45, 1).isCorrect).toBe(true);
    expect(evaluateRulerInput('6.45', 6.45, 1).isPrecisionCorrect).toBe(false);

    // 量筒俯視讀取表觀值應明確駁回並提示切回平視
    const downState = computeCylinderParallaxState({
      trueVolumeMl: 46.5,
      minScaleMl: 1,
      viewMode: 'look_down',
      eyeAngleDeg: 20,
    });
    const apparentInput = downState.formattedApparent.valueMl.toFixed(1);
    const downCheck = evaluateCylinderInput(apparentInput, downState);
    expect(downCheck.isCorrect).toBe(false);
    expect(downCheck.feedback).toContain('偏大');

    // 平視 + 2 mL 刻度應寫為整數
    const eye2ml = computeCylinderParallaxState({
      trueVolumeMl: 47,
      minScaleMl: 2,
      viewMode: 'eye_level',
    });
    expect(evaluateCylinderInput('47', eye2ml).isCorrect).toBe(true);
    expect(evaluateCylinderInput('47.0', eye2ml).isPrecisionCorrect).toBe(false);
  });

  it('多次測量平均值應自動剔除明顯離群值並計算平均誤差', () => {
    const clean = computeRepeatedMeasurementStats([12.4, 12.5, 12.4, 12.3], {
      precision: 2,
      unit: 'cm',
    });
    expect(clean.outliers).toHaveLength(0);
    expect(clean.cleanedMean).toBeCloseTo(12.4, 6);
    expect(clean.meanAbsoluteDeviation).toBeCloseTo(0.05, 6);

    const withOutlier = computeRepeatedMeasurementStats([12.4, 12.5, 12.4, 18.9, 12.3], {
      precision: 2,
      unit: 'cm',
    });
    expect(withOutlier.outliers).toHaveLength(1);
    expect(withOutlier.outliers[0].value).toBe(18.9);
    expect(withOutlier.keptValues).toEqual([12.4, 12.5, 12.4, 12.3]);
    expect(withOutlier.cleanedMean).toBeCloseTo(12.4, 6);
    expect(withOutlier.rawMean).toBeCloseTo(13.7, 6);

    const empty = computeRepeatedMeasurementStats([]);
    expect(empty.meanState.kind).toBe('paused_condition');
  });

  it('上皿天平未歸零系統誤差分析應精確反映假平衡偏差方向', () => {
    // 未歸零偏移 +2.0 g 時，38.5 g 就與 40.5 g 物體假平衡 -> 表觀比真實偏小 2.0 g
    const falseBalance = computeBalanceScaleState({
      leftMassG: 40.5,
      rightWeightsG: 35,
      riderG: 3.5,
      zeroOffsetG: 2.0,
    });
    const err = analyzeBalanceSystematicError(falseBalance, true);
    expect(err.isBalanced).toBe(true);
    expect(err.isZeroCalibrated).toBe(false);
    expect(err.systematicErrorG).toBeCloseTo(-2.0, 4);

    // 歸零完成時誤差為 0
    const trueBalance = computeBalanceScaleState({
      leftMassG: 40.5,
      rightWeightsG: 40,
      riderG: 0.5,
      zeroOffsetG: 0,
    });
    const cleanErr = analyzeBalanceSystematicError(trueBalance, true);
    expect(cleanErr.isZeroCalibrated).toBe(true);
    expect(cleanErr.systematicErrorG).toBe(0);
  });

  it('密度公式 D = M / V、體積 <= 0 physicalInvalid、沉浮判別與未知材質資料庫應精確無誤', () => {
    const al = computeDensityState(40.5, 15.0);
    expect(al.densityState.kind).toBe('value');
    expect(al.densityGCm3).toBeCloseTo(2.7, 6);
    expect(al.buoyancy).toBe('sinking');

    const wood = computeDensityState(15.0, 25.0);
    expect(wood.densityGCm3).toBeCloseTo(0.6, 6);
    expect(wood.buoyancy).toBe('floating');

    const neutral = computeDensityState(25.0, 25.0);
    expect(neutral.densityGCm3).toBeCloseTo(WATER_DENSITY_G_CM3, 6);
    expect(neutral.buoyancy).toBe('neutrally_buoyant');
    expect(classifyBuoyancy(0.999)).toBe('floating');
    expect(classifyBuoyancy(1.001)).toBe('sinking');

    // 可觀察零質量 (M = 0, V > 0) 應回傳有效 0 值
    const zeroMass = computeDensityState(0, 10);
    expect(zeroMass.densityState.kind).toBe('value');
    expect(formatPhysicalState(zeroMass.densityState).text).toBe('0.00 g/cm³');

    // 體積 <= 0 或負質量必須回傳 physicalInvalid
    expect(computeDensityState(50, 0).densityState.kind).toBe('invalid');
    expect(computeDensityState(50, -10).densityState.kind).toBe('invalid');
    expect(computeDensityState(-5, 10).densityState.kind).toBe('invalid');
    expect(computeDensityState(50, Number.NaN).densityState.kind).toBe('invalid');

    // 材質資料庫完整度與未知金屬 A/B 對應檢查
    expect(M01_MATERIALS.map((m) => m.id)).toEqual([
      'iron',
      'aluminum',
      'copper',
      'wood',
      'styrofoam',
      'unknown_a',
      'unknown_b',
    ]);
    const unknownA = getM01MaterialById('unknown_a');
    const matchedA = matchMaterialByDensity(unknownA.defaultMassG / unknownA.defaultVolumeCm3);
    expect(matchedA?.id).toBe('aluminum');

    const unknownB = getM01MaterialById('unknown_b');
    const matchedB = matchMaterialByDensity(unknownB.defaultMassG / unknownB.defaultVolumeCm3);
    expect(matchedB?.id).toBe('copper');
  });

  it('浮體壓入細針法與重錘法應嚴格滿足體積守恆與水位遞增防呆', () => {
    const direct = computeDisplacementVolume({
      method: 'direct',
      initialWaterMl: 50,
      finalWaterMl: 65,
    });
    expect(direct.objectVolumeCm3).toBeCloseTo(15, 6);

    const needle = computeDisplacementVolume({
      method: 'needle',
      initialWaterMl: 40,
      finalWaterWithNeedleMl: 65,
    });
    expect(needle.objectVolumeCm3).toBeCloseTo(25, 6);

    // 重錘法體積守恆：V_sinker + V_object === V2 - V0
    const sinker = computeDisplacementVolume({
      method: 'sinker',
      initialWaterMl: 40,
      waterWithSinkerMl: 52,
      waterWithSinkerAndObjectMl: 77,
    });
    expect(sinker.sinkerVolumeCm3).toBeCloseTo(12, 6);
    expect(sinker.objectVolumeCm3).toBeCloseTo(25, 6);
    expect(sinker.totalDisplacedMl).toBeCloseTo(37, 6);
    expect((sinker.sinkerVolumeCm3 ?? 0) + (sinker.objectVolumeCm3 ?? 0)).toBeCloseTo(
      sinker.totalDisplacedMl ?? 0,
      6,
    );

    // 水位未遞增或超出量程防呆
    const invalidSinker = computeDisplacementVolume({
      method: 'sinker',
      initialWaterMl: 40,
      waterWithSinkerMl: 55,
      waterWithSinkerAndObjectMl: 55,
    });
    expect(invalidSinker.volumeState.kind).toBe('invalid');

    const overflowSinker = computeDisplacementVolume({
      method: 'sinker',
      initialWaterMl: 50,
      waterWithSinkerMl: 75,
      waterWithSinkerAndObjectMl: 108,
      maxCapacityMl: 100,
    });
    expect(overflowSinker.volumeState.kind).toBe('unmodeled');
  });

  it('M-V 依材質分組應分別計算通過原點斜率，且同一物質需 2 個以上不同體積才具正比證據', () => {
    const groups = computeMaterialMvGroups([
      {
        id: '1',
        materialId: 'aluminum',
        materialName: '鋁塊',
        volumeCm3: 7.5,
        massG: 20.25,
        densityGCm3: 2.7,
        isValidFullImmersion: true,
      },
      {
        id: '2',
        materialId: 'aluminum',
        materialName: '鋁塊',
        volumeCm3: 15.0,
        massG: 40.5,
        densityGCm3: 2.7,
        isValidFullImmersion: true,
      },
      {
        id: '3',
        materialId: 'iron',
        materialName: '鐵塊',
        volumeCm3: 10.0,
        massG: 79.0,
        densityGCm3: 7.9,
        isValidFullImmersion: true,
      },
    ]);
    expect(groups).toHaveLength(2);
    const al = groups.find((g) => g.materialId === 'aluminum');
    const fe = groups.find((g) => g.materialId === 'iron');
    expect(al?.proportionalSlopeGCm3).toBeCloseTo(2.7, 2);
    expect(al?.hasProportionalEvidence).toBe(true);
    expect(fe?.proportionalSlopeGCm3).toBeCloseTo(7.9, 2);
    expect(fe?.hasProportionalEvidence).toBe(false);
  });
});
