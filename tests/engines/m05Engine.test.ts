import { describe, expect, it } from 'vitest';
import { formatPhysicalState } from '../../src/types/simulation';
import {
  ABSOLUTE_ZERO_C,
  M05_SUBSTANCES,
  WATER_FUSION_LATENT_HEAT_CAL_G,
  WATER_VAPORIZATION_LATENT_HEAT_CAL_G,
  compareDualBeakerHeating,
  computeAdiabaticThermalEquilibrium,
  computeConductionRodProfile,
  computeConductionWaxDropTimeSec,
  computeConvectionCycle,
  computeInteractiveConvectionState,
  computeInteractiveRadiationTransfer,
  computeLiquidThermometerExpansion,
  computeRadiationTransfer,
  computeSpecificHeatHeating,
  createThermalEquilibriumState,
  evaluateWaterPhaseHeating,
  getM05SubstanceById,
  inferSpecificHeatFromSlopeRatio,
  sampleConvectionVelocityAt,
  sampleWaterHeatingCurve,
  stepThermalEquilibriumState,
} from '../../src/modules/M05_HeatSpecificHeat/m05Engine';

describe('M05 熱學、比熱與熱傳播純物理模型 (m05Engine)', () => {
  it('常見物質比熱資料庫與簡易液體溫度計熱脹冷縮模型應精確無誤', () => {
    expect(M05_SUBSTANCES.map((s) => s.id)).toEqual([
      'water',
      'glycerol',
      'salad_oil',
      'aluminum',
      'copper',
      'unknown_x',
    ]);
    expect(getM05SubstanceById('water').specificHeatCalPerGC).toBeCloseTo(1.0, 6);
    expect(getM05SubstanceById('glycerol').specificHeatCalPerGC).toBeCloseTo(0.58, 6);
    expect(getM05SubstanceById('salad_oil').specificHeatCalPerGC).toBeCloseTo(0.47, 6);
    expect(getM05SubstanceById('aluminum').specificHeatCalPerGC).toBeCloseTo(0.22, 6);
    expect(getM05SubstanceById('copper').specificHeatCalPerGC).toBeCloseTo(0.09, 6);
    expect(getM05SubstanceById('unknown_x').specificHeatCalPerGC).toBeCloseTo(0.5, 6);

    // 簡易液體溫度計 0°C ↔ 32°F 與 100°C ↔ 212°F 兩定點線性膨脹
    const icePoint = computeLiquidThermometerExpansion({ tempC: 0, unit: 'F' });
    const midPoint = computeLiquidThermometerExpansion({ tempC: 50, unit: 'C' });
    const boilPoint = computeLiquidThermometerExpansion({ tempC: 100, unit: 'F' });

    expect(icePoint.tempF).toBeCloseTo(32, 6);
    expect(boilPoint.tempF).toBeCloseTo(212, 6);
    expect(midPoint.columnHeightMm).toBeCloseTo(
      (icePoint.columnHeightMm + boilPoint.columnHeightMm) / 2,
      6,
    );
    expect(boilPoint.expansionFromZeroMm).toBeCloseTo(
      2 * midPoint.expansionFromZeroMm,
      6,
    );

    // 超出量程為 unmodeled ('—')；低於絕對零度為 invalid
    const tooHot = computeLiquidThermometerExpansion({
      tempC: 140,
      minC: -20,
      maxC: 120,
    });
    expect(tooHot.displayState.kind).toBe('unmodeled');
    expect(formatPhysicalState(tooHot.displayState).text).toBe('—');

    const belowAbsZero = computeLiquidThermometerExpansion({ tempC: -280 });
    expect(belowAbsZero.displayState.kind).toBe('invalid');
  });

  it('等熱源模型 H = P·t = m·s·ΔT 應嚴格滿足時間線性、質量反比與斜率比反推比熱', () => {
    // 1. 時間線性：相同質量水加熱 2 倍時間，ΔT 嚴格為 2 倍
    const t10 = computeSpecificHeatHeating({
      massG: 100,
      specificHeatCalPerGC: 1.0,
      initialTempC: 25,
      powerCalPerSec: 25,
      elapsedTimeSec: 10,
    });
    const t20 = computeSpecificHeatHeating({
      massG: 100,
      specificHeatCalPerGC: 1.0,
      initialTempC: 25,
      powerCalPerSec: 25,
      elapsedTimeSec: 20,
    });
    expect(t10.absorbedHeatCal).toBeCloseTo(250, 6);
    expect(t10.deltaTC).toBeCloseTo(2.5, 6);
    expect(t20.absorbedHeatCal).toBeCloseTo(500, 6);
    expect(t20.deltaTC).toBeCloseTo(5.0, 6);
    expect(t20.deltaTC).toBeCloseTo(2 * t10.deltaTC, 6);

    // 2. 功率 0 cal/s 時為可觀察零值 ΔT = 0 且斜率為 paused_condition
    const zeroPower = computeSpecificHeatHeating({
      massG: 100,
      specificHeatCalPerGC: 1.0,
      initialTempC: 25,
      powerCalPerSec: 0,
      elapsedTimeSec: 20,
    });
    expect(zeroPower.deltaTState.kind).toBe('value');
    expect(zeroPower.deltaTC).toBe(0);
    expect(zeroPower.slopeState.kind).toBe('paused_condition');

    // 3. 質量反比：同物質 (水) 200 g vs 100 g，ΔT 與斜率嚴格呈現 1 : 2 反比
    const massCompare = compareDualBeakerHeating({
      cupA: { substanceId: 'water', massG: 200, initialTempC: 25 },
      cupB: { substanceId: 'water', massG: 100, initialTempC: 25 },
      powerCalPerSec: 40,
      elapsedTimeSec: 30,
    });
    expect(massCompare.cupA.absorbedHeatCal).toBeCloseTo(
      massCompare.cupB.absorbedHeatCal,
      9,
    );
    expect(massCompare.cupB.deltaTC).toBeCloseTo(2 * massCompare.cupA.deltaTC, 6);
    expect(massCompare.slopeRatioAToB).toBeCloseTo(0.5, 6);

    // 4. 等質量水 vs 甘油：甘油升溫斜率應高於水 (1.00 / 0.58 倍)
    const waterVsGlycerol = compareDualBeakerHeating({
      cupA: { substanceId: 'water', massG: 100, initialTempC: 25 },
      cupB: { substanceId: 'glycerol', massG: 100, initialTempC: 25 },
      powerCalPerSec: 25,
      elapsedTimeSec: 40,
    });
    expect(waterVsGlycerol.cupB.finalTempC).toBeGreaterThan(
      waterVsGlycerol.cupA.finalTempC,
    );
    expect(waterVsGlycerol.cupB.heatingSlopeCPerSec / waterVsGlycerol.cupA.heatingSlopeCPerSec).toBeCloseTo(
      1.0 / 0.58,
      6,
    );

    // 5. 由雙杯斜率比反推未知液體 X (s = 0.50)，即使質量不同亦精準還原
    const waterVsUnknown = compareDualBeakerHeating({
      cupA: { substanceId: 'water', massG: 100, initialTempC: 25 },
      cupB: { substanceId: 'unknown_x', massG: 200, initialTempC: 25 },
      powerCalPerSec: 50,
      elapsedTimeSec: 20,
    });
    expect(waterVsUnknown.inferredSpecificHeatB.kind).toBe('value');
    if (waterVsUnknown.inferredSpecificHeatB.kind === 'value') {
      expect(waterVsUnknown.inferredSpecificHeatB.value).toBeCloseTo(0.5, 6);
    }

    const directInfer = inferSpecificHeatFromSlopeRatio({
      referenceMassG: 100,
      referenceSpecificHeat: 1.0,
      referenceSlopeCPerSec: 0.5,
      targetMassG: 100,
      targetSlopeCPerSec: 1.0,
    });
    expect(directInfer.kind).toBe('value');
    if (directInfer.kind === 'value') {
      expect(directInfer.value).toBeCloseTo(0.5, 6);
    }
  });

  it('絕熱理想杯熱平衡應嚴格滿足能量守恆與高低溫交換對稱性，散熱真實杯應向室溫冷卻並計入散失熱量', () => {
    const hotCopper = { label: '銅塊', massG: 100, specificHeatCalPerGC: 0.09, tempC: 100 };
    const coldWater = { label: '冷水', massG: 100, specificHeatCalPerGC: 1.0, tempC: 20 };

    // 1. 絕熱理想杯：m1·s1·(T1-Teq) === m2·s2·(Teq-T2)
    const eqForward = computeAdiabaticThermalEquilibrium(hotCopper, coldWater);
    const eqSwapped = computeAdiabaticThermalEquilibrium(coldWater, hotCopper);

    // Teq = (9*100 + 100*20) / 109 = 2900 / 109 ≈ 26.6055°C
    expect(eqForward.equilibriumTempC).toBeCloseTo(2900 / 109, 6);
    expect(eqForward.energyResidualCal).toBeLessThan(1e-9);
    expect(eqForward.heatReleasedCal).toBeCloseTo(eqForward.heatAbsorbedCal, 9);
    expect(eqForward.body1HeatDeltaCal + eqForward.body2HeatDeltaCal).toBeCloseTo(0, 9);

    // 高低溫兩體交換位置應具嚴格對稱性
    expect(eqSwapped.equilibriumTempC).toBeCloseTo(eqForward.equilibriumTempC, 9);
    expect(eqSwapped.heatReleasedCal).toBeCloseTo(eqForward.heatReleasedCal, 9);
    expect(eqSwapped.heatAbsorbedCal).toBeCloseTo(eqForward.heatAbsorbedCal, 9);

    // 同溫混合應為可觀察零交換熱量
    const sameTemp = computeAdiabaticThermalEquilibrium(
      { massG: 100, specificHeatCalPerGC: 1.0, tempC: 25 },
      { massG: 150, specificHeatCalPerGC: 0.58, tempC: 25 },
    );
    expect(sameTemp.equilibriumTempC).toBeCloseTo(25, 6);
    expect(sameTemp.heatReleasedCal).toBe(0);
    expect(sameTemp.heatExchangeState.kind).toBe('value');

    // 2. 絕熱 vs 散熱時間演化與對稱性
    const hotWater = { label: '熱水', massG: 100, specificHeatCalPerGC: 1.0, tempC: 80 };
    const coolWater = { label: '冷水', massG: 100, specificHeatCalPerGC: 1.0, tempC: 20 };

    const adiabaticSim = stepThermalEquilibriumState(
      createThermalEquilibriumState({
        body1: hotWater,
        body2: coolWater,
        cupMode: 'adiabatic',
      }),
      15,
    );
    const adiabaticSwapped = stepThermalEquilibriumState(
      createThermalEquilibriumState({
        body1: coolWater,
        body2: hotWater,
        cupMode: 'adiabatic',
      }),
      15,
    );
    expect(adiabaticSim.heatLossToAmbientCal).toBe(0);
    expect(adiabaticSim.energyConservationResidualCal).toBeLessThan(1e-9);
    expect(adiabaticSim.warmerHeatReleasedCal).toBeCloseTo(
      adiabaticSim.coolerHeatAbsorbedCal,
      9,
    );
    expect(adiabaticSwapped.temp1C).toBeCloseTo(adiabaticSim.temp2C, 9);
    expect(adiabaticSwapped.temp2C).toBeCloseTo(adiabaticSim.temp1C, 9);

    // 散熱真實杯向 25°C 室溫牛頓冷卻，末溫低於絕熱理論值 50°C，且嚴格滿足 Q放 = Q吸 + Q散失
    const realSim = stepThermalEquilibriumState(
      createThermalEquilibriumState({
        body1: hotWater,
        body2: coolWater,
        cupMode: 'heat_loss',
        ambientTempC: 25,
      }),
      15,
    );
    expect(realSim.heatLossToAmbientCal).toBeGreaterThan(0);
    expect(realSim.meanMixtureTempC).toBeLessThan(50);
    expect(realSim.meanMixtureTempC).toBeGreaterThan(25);
    expect(realSim.warmerHeatReleasedCal).toBeCloseTo(
      realSim.coolerHeatAbsorbedCal + realSim.heatLossToAmbientCal,
      9,
    );
    expect(realSim.energyConservationResidualCal).toBeLessThan(1e-9);

    // 長時間冷卻應趨近室溫 25°C
    const longRealSim = stepThermalEquilibriumState(realSim, 600);
    expect(longRealSim.meanMixtureTempC).toBeCloseTo(25, 2);
  });

  it('水的三態加熱曲線應精確呈現 0°C (80 cal/g) 與 100°C (540 cal/g) 潛熱平台吸熱不升溫', () => {
    const massG = 10;
    const baseline = evaluateWaterPhaseHeating({
      massG,
      heatAddedCal: 0,
      initialTempC: -20,
    });
    expect(baseline.tempC).toBeCloseTo(-20, 6);
    expect(baseline.phase).toBe('solid_ice');

    // -20°C -> 0°C 冰升溫需 10 * 0.5 * 20 = 100 cal
    expect(baseline.segmentThresholdsCal.startMeltCal).toBeCloseTo(100, 6);
    // 0°C 熔化潛熱平台需 10 * 80 = 800 cal (總熱量 100 -> 900 cal)
    expect(baseline.segmentThresholdsCal.endMeltCal).toBeCloseTo(900, 6);
    // 0°C -> 100°C 液態水需 10 * 1.0 * 100 = 1000 cal (總熱量 900 -> 1900 cal)
    expect(baseline.segmentThresholdsCal.startBoilCal).toBeCloseTo(1900, 6);
    // 100°C 汽化潛熱平台需 10 * 540 = 5400 cal (總熱量 1900 -> 7300 cal)
    expect(baseline.segmentThresholdsCal.endBoilCal).toBeCloseTo(7300, 6);

    // 0°C 熔化潛熱平台吸熱不升溫（100 -> 500 -> 900 cal 全程保持 0°C）
    const meltMid = evaluateWaterPhaseHeating({ massG, heatAddedCal: 500, initialTempC: -20 });
    expect(meltMid.phase).toBe('melting_plateau');
    expect(meltMid.isLatentHeatPlateau).toBe(true);
    expect(meltMid.tempC).toBe(0);
    expect(meltMid.solidFraction).toBeCloseTo(0.5, 6);
    expect(meltMid.liquidFraction).toBeCloseTo(0.5, 6);

    // 液態水升溫中點 (900 + 500 = 1400 cal -> 50°C)
    const liquidMid = evaluateWaterPhaseHeating({ massG, heatAddedCal: 1400, initialTempC: -20 });
    expect(liquidMid.phase).toBe('liquid_water');
    expect(liquidMid.tempC).toBeCloseTo(50, 6);
    expect(liquidMid.isLatentHeatPlateau).toBe(false);

    // 100°C 汽化潛熱平台吸熱不升溫（1900 -> 4600 -> 7300 cal 全程保持 100°C）
    const boilStart = evaluateWaterPhaseHeating({ massG, heatAddedCal: 1900, initialTempC: -20 });
    const boilMid = evaluateWaterPhaseHeating({ massG, heatAddedCal: 4600, initialTempC: -20 });
    const boilEnd = evaluateWaterPhaseHeating({ massG, heatAddedCal: 7300, initialTempC: -20 });
    expect(boilStart.tempC).toBe(100);
    expect(boilMid.phase).toBe('boiling_plateau');
    expect(boilMid.isLatentHeatPlateau).toBe(true);
    expect(boilMid.tempC).toBe(100);
    expect(boilMid.liquidFraction).toBeCloseTo(0.5, 6);
    expect(boilMid.gasFraction).toBeCloseTo(0.5, 6);
    expect(boilEnd.tempC).toBe(100);
    expect(boilEnd.gasFraction).toBeCloseTo(1, 6);
    expect(WATER_FUSION_LATENT_HEAT_CAL_G).toBe(80);
    expect(WATER_VAPORIZATION_LATENT_HEAT_CAL_G).toBe(540);

    // 120°C 水蒸氣 (7300 + 10 * 0.5 * 20 = 7400 cal)
    const steam = evaluateWaterPhaseHeating({ massG, heatAddedCal: 7400, initialTempC: -20 });
    expect(steam.phase).toBe('steam_gas');
    expect(steam.tempC).toBeCloseTo(120, 6);
    expect(steam.gasFraction).toBe(1);

    // 完整加熱曲線取樣非遞減且涵蓋 -20°C 至 120°C
    const curve = sampleWaterHeatingCurve({
      massG: 10,
      powerCalPerSec: 100,
      initialTempC: -20,
      targetMaxTempC: 120,
    });
    expect(curve.points[0].tempC).toBeCloseTo(-20, 6);
    expect(curve.points[curve.points.length - 1].tempC).toBeCloseTo(120, 6);
    for (let i = 1; i < curve.points.length; i++) {
      expect(curve.points[i].tempC).toBeGreaterThanOrEqual(curve.points[i - 1].tempC);
    }
  });

  it('熱傳播三方式（傳導、對流、輻射）純計算函式應反映材質導電傳熱梯度、對流方位與表面吸放熱差異', () => {
    // 1. 傳導：銅 > 鋁 > 鐵 > 玻璃，且距離熱源越近溫度越高
    const copperRod = computeConductionRodProfile({
      materialId: 'copper',
      sourceTempC: 100,
      elapsedTimeSec: 20,
      sampleCount: 11,
    });
    const ironRod = computeConductionRodProfile({
      materialId: 'iron',
      sourceTempC: 100,
      elapsedTimeSec: 20,
      sampleCount: 11,
    });
    const glassRod = computeConductionRodProfile({
      materialId: 'glass',
      sourceTempC: 100,
      elapsedTimeSec: 20,
      sampleCount: 11,
    });
    expect(copperRod.tipTempC).toBeGreaterThan(ironRod.tipTempC);
    expect(ironRod.tipTempC).toBeGreaterThan(glassRod.tipTempC);
    for (let i = 1; i < copperRod.nodes.length; i++) {
      expect(copperRod.nodes[i].tempC).toBeLessThanOrEqual(copperRod.nodes[i - 1].tempC);
    }

    // 2. 對流：底部加熱形成高速循環且上下溫差小；頂部加熱對流受阻且上下溫差大
    const bottomConv = computeConvectionCycle({
      heaterPowerCalPerSec: 40,
      heaterPosition: 'bottom',
      waterMassG: 200,
      initialTempC: 25,
      elapsedTimeSec: 30,
    });
    const topConv = computeConvectionCycle({
      heaterPowerCalPerSec: 40,
      heaterPosition: 'top',
      waterMassG: 200,
      initialTempC: 25,
      elapsedTimeSec: 30,
    });
    expect(bottomConv.circulationSpeedCmPerSec).toBeGreaterThan(
      topConv.circulationSpeedCmPerSec * 10,
    );
    expect(topConv.verticalTempGradientC).toBeGreaterThan(
      bottomConv.verticalTempGradientC,
    );

    // 3. 輻射：吸熱與放熱速率皆滿足 黑面 > 白面 > 亮銀面
    const blackAbsorb = computeRadiationTransfer({
      surfaceId: 'black_matte',
      direction: 'absorbing',
      massG: 100,
      initialTempC: 25,
      referenceTempC: 90,
      elapsedTimeSec: 60,
    });
    const whiteAbsorb = computeRadiationTransfer({
      surfaceId: 'white_matte',
      direction: 'absorbing',
      massG: 100,
      initialTempC: 25,
      referenceTempC: 90,
      elapsedTimeSec: 60,
    });
    const silverAbsorb = computeRadiationTransfer({
      surfaceId: 'silver_polished',
      direction: 'absorbing',
      massG: 100,
      initialTempC: 25,
      referenceTempC: 90,
      elapsedTimeSec: 60,
    });
    expect(blackAbsorb.finalTempC).toBeGreaterThan(whiteAbsorb.finalTempC);
    expect(whiteAbsorb.finalTempC).toBeGreaterThan(silverAbsorb.finalTempC);

    const blackEmit = computeRadiationTransfer({
      surfaceId: 'black_matte',
      direction: 'emitting',
      massG: 100,
      initialTempC: 80,
      referenceTempC: 25,
      elapsedTimeSec: 60,
    });
    const silverEmit = computeRadiationTransfer({
      surfaceId: 'silver_polished',
      direction: 'emitting',
      massG: 100,
      initialTempC: 80,
      referenceTempC: 25,
      elapsedTimeSec: 60,
    });
    expect(blackEmit.finalTempC).toBeLessThan(silverEmit.finalTempC);
  });

  it('負質量、零質量、負時間或低於絕對零度等極端無效邊界應明確回傳 invalid 狀態', () => {
    expect(
      computeSpecificHeatHeating({
        massG: -50,
        specificHeatCalPerGC: 1,
        initialTempC: 25,
        powerCalPerSec: 20,
        elapsedTimeSec: 10,
      }).tempState.kind,
    ).toBe('invalid');

    expect(
      computeSpecificHeatHeating({
        massG: 0,
        specificHeatCalPerGC: 1,
        initialTempC: 25,
        powerCalPerSec: 20,
        elapsedTimeSec: 10,
      }).tempState.kind,
    ).toBe('invalid');

    expect(
      computeSpecificHeatHeating({
        massG: 100,
        specificHeatCalPerGC: 1,
        initialTempC: ABSOLUTE_ZERO_C - 1,
        powerCalPerSec: 20,
        elapsedTimeSec: 10,
      }).tempState.kind,
    ).toBe('invalid');

    expect(
      computeAdiabaticThermalEquilibrium(
        { massG: -10, specificHeatCalPerGC: 1, tempC: 80 },
        { massG: 100, specificHeatCalPerGC: 1, tempC: 20 },
      ).equilibriumState.kind,
    ).toBe('invalid');

    expect(
      computeAdiabaticThermalEquilibrium(
        { massG: 100, specificHeatCalPerGC: 1, tempC: -300 },
        { massG: 100, specificHeatCalPerGC: 1, tempC: 20 },
      ).equilibriumState.kind,
    ).toBe('invalid');

    const eqInit = createThermalEquilibriumState({
      body1: { massG: 100, specificHeatCalPerGC: 1, tempC: 80 },
      body2: { massG: 100, specificHeatCalPerGC: 1, tempC: 20 },
      cupMode: 'adiabatic',
    });
    expect(stepThermalEquilibriumState(eqInit, -5).validityState.kind).toBe('invalid');

    expect(
      evaluateWaterPhaseHeating({
        massG: -5,
        heatAddedCal: 100,
        initialTempC: -20,
      }).tempState.kind,
    ).toBe('invalid');

    expect(
      evaluateWaterPhaseHeating({
        massG: 10,
        heatAddedCal: -10,
        initialTempC: -20,
      }).tempState.kind,
    ).toBe('invalid');

    expect(
      evaluateWaterPhaseHeating({
        massG: 10,
        heatAddedCal: 100,
        initialTempC: -275,
      }).tempState.kind,
    ).toBe('invalid');

    expect(
      computeConductionRodProfile({
        materialId: 'copper',
        sourceTempC: -280,
        elapsedTimeSec: 10,
      }).state.kind,
    ).toBe('invalid');

    expect(
      computeConvectionCycle({
        heaterPowerCalPerSec: -5,
        heaterPosition: 'bottom',
        waterMassG: 100,
        initialTempC: 25,
        elapsedTimeSec: 10,
      }).state.kind,
    ).toBe('invalid');

    expect(
      computeRadiationTransfer({
        surfaceId: 'black_matte',
        direction: 'absorbing',
        massG: 0,
        initialTempC: 25,
        referenceTempC: 80,
        elapsedTimeSec: 10,
      }).state.kind,
    ).toBe('invalid');
  });

  it('互動沙盒物理擴充（蠟珠熔落時刻、2D 對流熱源/冰塊流場、輻射距離與真空/擋板）應符合物理規律', () => {
    // 1. 銅棒蠟珠熔落時間遠短於鐵棒（4cm 處），玻璃棒在 120s 內 8cm 處不會熔落
    const copperDrop4 = computeConductionWaxDropTimeSec({
      materialId: 'copper',
      xCm: 4,
      sourceTempC: 100,
    });
    const ironDrop4 = computeConductionWaxDropTimeSec({
      materialId: 'iron',
      xCm: 4,
      sourceTempC: 100,
    });
    const glassDrop8 = computeConductionWaxDropTimeSec({
      materialId: 'glass',
      xCm: 8,
      sourceTempC: 100,
    });
    expect(copperDrop4).not.toBeNull();
    expect(ironDrop4).not.toBeNull();
    expect(copperDrop4!).toBeLessThan(ironDrop4!);
    expect(glassDrop8).toBeNull();

    // 2. 對流：底部加熱與頂部放冰塊（冷氣原理）產生旺盛對流，頂部加熱與底部放冰塊對流受阻
    const heatBottom = computeInteractiveConvectionState({
      sourceKind: 'heater',
      zone: 'bottom',
      elapsedTimeSec: 20,
    });
    const heatTop = computeInteractiveConvectionState({
      sourceKind: 'heater',
      zone: 'top',
      elapsedTimeSec: 20,
    });
    const iceTop = computeInteractiveConvectionState({
      sourceKind: 'ice',
      zone: 'top',
      elapsedTimeSec: 20,
    });
    const iceBottom = computeInteractiveConvectionState({
      sourceKind: 'ice',
      zone: 'bottom',
      elapsedTimeSec: 20,
    });
    expect(heatBottom.isStrongConvection).toBe(true);
    expect(heatTop.isStrongConvection).toBe(false);
    expect(iceTop.isStrongConvection).toBe(true);
    expect(iceBottom.isStrongConvection).toBe(false);

    // 底部加熱中央向上 (vy < 0)，頂部冰塊中央向下 (vy > 0)
    const centerUp = sampleConvectionVelocityAt(0.5, 0.5, 'heater', 'bottom');
    const centerDown = sampleConvectionVelocityAt(0.5, 0.5, 'ice', 'top');
    expect(centerUp.vy).toBeLessThan(0);
    expect(centerDown.vy).toBeGreaterThan(0);

    // 3. 輻射：真空罩仍可有效傳熱；不透明擋板顯著阻隔；燈距越近升溫越快
    const airNear = computeInteractiveRadiationTransfer({
      surfaceId: 'black_matte',
      direction: 'absorbing',
      massG: 100,
      initialTempC: 25,
      referenceTempC: 90,
      elapsedTimeSec: 30,
      lampDistanceCm: 12,
      medium: 'air',
      shieldEnabled: false,
    });
    const airFar = computeInteractiveRadiationTransfer({
      surfaceId: 'black_matte',
      direction: 'absorbing',
      massG: 100,
      initialTempC: 25,
      referenceTempC: 90,
      elapsedTimeSec: 30,
      lampDistanceCm: 36,
      medium: 'air',
      shieldEnabled: false,
    });
    const vacuumNoShield = computeInteractiveRadiationTransfer({
      surfaceId: 'black_matte',
      direction: 'absorbing',
      massG: 100,
      initialTempC: 25,
      referenceTempC: 90,
      elapsedTimeSec: 30,
      lampDistanceCm: 20,
      medium: 'vacuum',
      shieldEnabled: false,
    });
    const airShielded = computeInteractiveRadiationTransfer({
      surfaceId: 'black_matte',
      direction: 'absorbing',
      massG: 100,
      initialTempC: 25,
      referenceTempC: 90,
      elapsedTimeSec: 30,
      lampDistanceCm: 20,
      medium: 'air',
      shieldEnabled: true,
    });
    expect(airNear.finalTempC).toBeGreaterThan(airFar.finalTempC);
    expect(vacuumNoShield.deltaTC).toBeGreaterThan(5);
    expect(vacuumNoShield.deltaTC).toBeGreaterThan(airShielded.deltaTC * 10);
  });
});
