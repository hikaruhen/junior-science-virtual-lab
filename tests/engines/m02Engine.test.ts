import { describe, expect, it } from 'vitest';
import { formatPhysicalState } from '../../src/types/simulation';
import {
  computeCoolingCrystallization,
  computeGasGenerationRate,
  computeTargetSoluteAndWater,
  computeWeightPercentConcentration,
  createInitialEvaporationRigState,
  createInitialFilterPaperState,
  createInitialFiltrationRigState,
  createInitialGasCollectionState,
  createInitialSeparationState,
  dissolveSeparationMixture,
  evaluateFiltrationPourStep,
  evaluateGasApparatusLeak,
  evaluateGasTest,
  evaluateSeparationProtocolCompliance,
  evaluateSolutionSaturation,
  filterSeparationMixture,
  getSolubilityCurveSeries,
  heatSeparationEvaporate,
  isThistleFunnelSealed,
  stepGasCollectionState,
  verifySeparationMassConservation,
} from '../../src/modules/M02_AqueousMicroParticles/m02Engine';

describe('M02 物質的世界、水溶液與微觀粒子純物理化學模型 (m02Engine)', () => {
  it('製氧催化劑開關應顯著改變產氣速率但不改變最終可產氧氣總量', () => {
    const withCatalyst = computeGasGenerationRate({
      gasType: 'O2',
      reagentVolumeMl: 25,
      hasCatalyst: true,
      solidMassG: 0,
    });
    const withoutCatalyst = computeGasGenerationRate({
      gasType: 'O2',
      reagentVolumeMl: 25,
      hasCatalyst: false,
      solidMassG: 0,
    });

    expect(withCatalyst.rateState.kind).toBe('value');
    expect(withoutCatalyst.rateState.kind).toBe('value');
    expect(withCatalyst.rateMlPerSec).toBeGreaterThan(withoutCatalyst.rateMlPerSec * 10);
    // 催化劑僅加快反應速率，不改變總產氣上限
    expect(withCatalyst.maxPotentialGasMl).toBeCloseTo(
      withoutCatalyst.maxPotentialGasMl,
      9,
    );

    // 未加入雙氧水應為 paused_condition
    const noReagent = computeGasGenerationRate({
      gasType: 'O2',
      reagentVolumeMl: 0,
      hasCatalyst: true,
      solidMassG: 0,
    });
    expect(noReagent.rateState.kind).toBe('paused_condition');
  });

  it('排水集氣應先排出初始管內空氣以維持純度，並正確對應 O2 與 CO2 檢驗結果', () => {
    // 情境 A：未先排空氣就直接伸入集氣瓶收集，造成初期混入大量空氣
    const unpurgedInit = createInitialGasCollectionState(
      {
        gasType: 'O2',
        reagentVolumeMl: 25,
        hasCatalyst: true,
        solidMassG: 0,
        bottleCapacityMl: 120,
        initialAirDeadVolumeMl: 15,
      },
      true,
    );
    const earlyCollected = stepGasCollectionState(unpurgedInit, 2.5); // 20 mL (含 15 mL 空氣)
    expect(earlyCollected.collectedTotalMl).toBeCloseTo(20, 6);
    expect(earlyCollected.gasPurityRatio).toBeLessThan(0.5);
    expect(evaluateGasTest(earlyCollected, 'glowing_splint').outcome).toBe('low_purity');

    // 情境 B：先於水槽旁排空氣 2 秒（16 mL > 15 mL 死體積），再移入集氣瓶收集
    let purgedState = createInitialGasCollectionState(
      {
        gasType: 'O2',
        reagentVolumeMl: 25,
        hasCatalyst: true,
        solidMassG: 0,
        bottleCapacityMl: 120,
        initialAirDeadVolumeMl: 15,
      },
      false,
    );
    purgedState = stepGasCollectionState(purgedState, 2.0);
    expect(purgedState.hasPurgedInitialAir).toBe(true);
    expect(purgedState.collectedTotalMl).toBe(0);

    purgedState = { ...purgedState, isCollectingIntoBottle: true };
    purgedState = stepGasCollectionState(purgedState, 6.0);
    expect(purgedState.collectedTotalMl).toBeGreaterThanOrEqual(40);
    expect(purgedState.gasPurityRatio).toBeCloseTo(1, 6);

    // O2：餘燼線香劇烈復燃、澄清石灰水維持澄清
    const o2Splint = evaluateGasTest(purgedState, 'glowing_splint');
    expect(o2Splint.outcome).toBe('reignited');
    expect(o2Splint.isPositiveForTarget).toBe(true);
    const o2Lime = evaluateGasTest(purgedState, 'limewater');
    expect(o2Lime.outcome).toBe('remained_clear');
    expect(o2Lime.isPositiveForTarget).toBe(false);

    // 情境 C：CO2 製備與檢驗（大理石 + 稀鹽酸）
    let co2State = createInitialGasCollectionState(
      {
        gasType: 'CO2',
        reagentVolumeMl: 30,
        hasCatalyst: false,
        solidMassG: 10,
        bottleCapacityMl: 120,
        initialAirDeadVolumeMl: 15,
      },
      false,
    );
    co2State = stepGasCollectionState(co2State, 2.5); // 17.5 mL -> 排淨空氣
    expect(co2State.hasPurgedInitialAir).toBe(true);
    co2State = { ...co2State, isCollectingIntoBottle: true };
    co2State = stepGasCollectionState(co2State, 5.0);

    const co2Lime = evaluateGasTest(co2State, 'limewater');
    expect(co2Lime.outcome).toBe('turned_cloudy');
    expect(co2Lime.isPositiveForTarget).toBe(true);
    const co2Splint = evaluateGasTest(co2State, 'glowing_splint');
    expect(co2Splint.outcome).toBe('extinguished');
    expect(co2Splint.isPositiveForTarget).toBe(false);

    // 未集滿 20 mL 時檢驗應回傳 paused_condition
    const emptyO2 = createInitialGasCollectionState(
      { gasType: 'O2', reagentVolumeMl: 25, hasCatalyst: true, solidMassG: 0 },
      true,
    );
    const insufficient = evaluateGasTest(emptyO2, 'glowing_splint');
    expect(insufficient.outcome).toBe('insufficient_gas');
    expect(insufficient.testState.kind).toBe('paused_condition');
  });

  it('食鹽與細砂分離四階段狀態機應阻擋跳步，並在全程嚴格滿足質量守恆', () => {
    const s1Mixed = createInitialSeparationState({
      saltMassG: 10,
      sandMassG: 12,
      temperatureC: 25,
    });
    expect(s1Mixed.stage).toBe('mixed');
    expect(verifySeparationMassConservation(s1Mixed).isTotalMassConserved).toBe(true);

    // 未加水不可直接過濾或加熱
    expect(filterSeparationMixture(s1Mixed).physicalState.kind).toBe('paused_condition');
    expect(heatSeparationEvaporate(s1Mixed, 0.5).physicalState.kind).toBe(
      'paused_condition',
    );

    // 階段 2：加入 50 g 水完全溶解 10 g 食鹽（25°C 下 NaCl 溶解度約 36.075 g/100g，50 g 水最多可溶 > 18 g）
    const s2Dissolved = dissolveSeparationMixture(s1Mixed, 50);
    expect(s2Dissolved.stage).toBe('dissolved');
    expect(s2Dissolved.beakerSaltDissolvedG).toBeCloseTo(10, 6);
    expect(s2Dissolved.beakerSaltSolidG).toBeCloseTo(0, 6);
    expect(s2Dissolved.beakerSandSolidG).toBeCloseTo(12, 6);
    const c2 = verifySeparationMassConservation(s2Dissolved);
    expect(c2.isSaltConserved && c2.isSandConserved && c2.isWaterConserved).toBe(true);

    // 階段 3：傾析過濾（細砂 12 g 截留於濾紙，10 g 食鹽隨 50 g 水流入蒸發皿）
    const s3Filtered = filterSeparationMixture(s2Dissolved);
    expect(s3Filtered.stage).toBe('filtered');
    expect(s3Filtered.filterPaperSandG).toBeCloseTo(12, 6);
    expect(s3Filtered.dishSaltDissolvedG).toBeCloseTo(10, 6);
    expect(s3Filtered.dishWaterG).toBeCloseTo(50, 6);
    const c3 = verifySeparationMassConservation(s3Filtered);
    expect(c3.isTotalMassConserved).toBe(true);

    // 階段 4：蒸發皿加熱半程 (50%) 與完全蒸乾 (100%)
    const s4Half = heatSeparationEvaporate(s3Filtered, 0.5);
    expect(s4Half.evaporatedWaterG).toBeCloseTo(25, 6);
    expect(s4Half.dishWaterG).toBeCloseTo(25, 6);
    expect(verifySeparationMassConservation(s4Half).isTotalMassConserved).toBe(true);

    const s4Done = heatSeparationEvaporate(s4Half, 1);
    expect(s4Done.stage).toBe('crystallized');
    expect(s4Done.dishWaterG).toBeCloseTo(0, 6);
    expect(s4Done.evaporatedWaterG).toBeCloseTo(50, 6);
    expect(s4Done.dishSaltCrystalG).toBeCloseTo(10, 6);

    const c4 = verifySeparationMassConservation(s4Done);
    expect(c4.isSaltConserved).toBe(true);
    expect(c4.isSandConserved).toBe(true);
    expect(c4.isWaterConserved).toBe(true);
    expect(c4.isTotalMassConserved).toBe(true);
    expect(c4.saltRecoveryRatio).toBeCloseTo(1, 6);
    expect(c4.sandRecoveryRatio).toBeCloseTo(1, 6);
  });

  it('重量百分濃度 P% 計算應精確且區分可觀察零值與暫停狀態', () => {
    const p20 = computeWeightPercentConcentration({
      soluteMassG: 30,
      solventMassG: 120,
    });
    expect(p20.solutionMassG).toBeCloseTo(150, 6);
    expect(p20.percent).toBeCloseTo(20, 6);
    expect(formatPhysicalState(p20.percentState).text).toBe('20.00 %');

    const target = computeTargetSoluteAndWater({
      targetPercent: 20,
      targetTotalMassG: 150,
    });
    expect(target.soluteMassG).toBeCloseTo(30, 6);
    expect(target.solventMassG).toBeCloseTo(120, 6);

    // 純水為可觀察零值 0.00 %
    const pureWater = computeWeightPercentConcentration({
      soluteMassG: 0,
      solventMassG: 100,
    });
    expect(pureWater.percentState.kind).toBe('value');
    expect(pureWater.percent).toBe(0);

    // 溶質與溶劑皆為 0 或無水僅有固體，回傳 paused_condition
    expect(
      computeWeightPercentConcentration({ soluteMassG: 0, solventMassG: 0 })
        .percentState.kind,
    ).toBe('paused_condition');
    expect(
      computeWeightPercentConcentration({ soluteMassG: 10, solventMassG: 0 })
        .percentState.kind,
    ).toBe('paused_condition');
  });

  it('0–100°C 溶解度曲線應對食鹽、硝酸鉀、砂糖單調遞增，並精準驗證降溫析出質量守恆', () => {
    for (const soluteId of ['NaCl', 'KNO3', 'sugar'] as const) {
      const series = getSolubilityCurveSeries(soluteId, 10);
      expect(series[0].tempC).toBe(0);
      expect(series[series.length - 1].tempC).toBe(100);
      for (let i = 1; i < series.length; i++) {
        expect(series[i].gramsPer100gWater).toBeGreaterThan(
          series[i - 1].gramsPer100gWater,
        );
      }
    }

    // 80°C 飽和硝酸鉀水溶液（100 g 水溶 169.0 g KNO3）降溫至 20°C（溶解度 31.6 g/100g 水）
    const cooling = computeCoolingCrystallization({
      soluteId: 'KNO3',
      initialTempC: 80,
      finalTempC: 20,
      addedSoluteG: 169.0,
      waterMassG: 100,
    });
    expect(cooling.initialState.status).toBe('saturated');
    expect(cooling.finalState.status).toBe('oversaturated_precipitate');
    expect(cooling.newlyCrystallizedG).toBeCloseTo(169.0 - 31.6, 6);
    expect(cooling.finalState.dissolvedG).toBeCloseTo(31.6, 6);
    expect(cooling.isSoluteMassConserved).toBe(true);

    // 飽和含沉澱時，實際液體重量百分濃度僅計算已溶解的 31.6 g / (100 + 31.6) g
    expect(cooling.finalState.actualConcentrationPct).toBeCloseTo(
      (31.6 / 131.6) * 100,
      6,
    );

    // 超出 0–100°C 液態水範圍應標示為 unmodeled（顯示 '—'）
    const frozen = evaluateSolutionSaturation({
      soluteId: 'KNO3',
      temperatureC: -5,
      addedSoluteG: 10,
      waterMassG: 100,
    });
    expect(frozen.state.kind).toBe('unmodeled');
    expect(formatPhysicalState(frozen.state).text).toBe('—');
  });

  it('負質量、負步長與低於絕對零度等無效輸入應明確回傳 invalid 狀態', () => {
    expect(
      computeGasGenerationRate({
        gasType: 'O2',
        reagentVolumeMl: -10,
        hasCatalyst: true,
        solidMassG: 0,
      }).rateState.kind,
    ).toBe('invalid');

    const gasInit = createInitialGasCollectionState({
      gasType: 'O2',
      reagentVolumeMl: 20,
      hasCatalyst: true,
      solidMassG: 0,
    });
    expect(stepGasCollectionState(gasInit, -1).collectionState.kind).toBe('invalid');

    expect(
      createInitialSeparationState({ saltMassG: -5, sandMassG: 10 }).physicalState
        .kind,
    ).toBe('invalid');

    const sepInit = createInitialSeparationState({ saltMassG: 10, sandMassG: 10 });
    expect(dissolveSeparationMixture(sepInit, -20).physicalState.kind).toBe('invalid');
    expect(
      heatSeparationEvaporate(filterSeparationMixture(dissolveSeparationMixture(sepInit, 50)), 1.5)
        .physicalState.kind,
    ).toBe('invalid');

    expect(
      computeWeightPercentConcentration({ soluteMassG: -1, solventMassG: 100 })
        .percentState.kind,
    ).toBe('invalid');

    expect(
      evaluateSolutionSaturation({
        soluteId: 'NaCl',
        temperatureC: 25,
        addedSoluteG: -3,
        waterMassG: 100,
      }).state.kind,
    ).toBe('invalid');

    expect(
      evaluateSolutionSaturation({
        soluteId: 'NaCl',
        temperatureC: -300,
        addedSoluteG: 10,
        waterMassG: 100,
      }).state.kind,
    ).toBe('invalid');
  });

  it('薊頭漏斗液封與製氣氣密性檢核應正確反映漏氣後果', () => {
    // 未插橡皮塞：完全漏氣
    const noStopper = evaluateGasApparatusLeak({
      stopperInserted: false,
      thistleDepthRatio: 0.9,
      reagentVolumeMl: 25,
    });
    expect(noStopper.isSealed).toBe(false);
    expect(noStopper.deliveryEfficiency).toBe(0);

    // 薊頭漏斗高於液面：氣體從漏斗逸散
    expect(isThistleFunnelSealed(0.35, 25)).toBe(false);
    const unsealed = evaluateGasApparatusLeak({
      stopperInserted: true,
      thistleDepthRatio: 0.35,
      reagentVolumeMl: 25,
    });
    expect(unsealed.isSealed).toBe(false);
    expect(unsealed.deliveryEfficiency).toBeLessThan(0.2);

    // 薊頭漏斗末端浸入液面下：形成液封
    expect(isThistleFunnelSealed(0.88, 25)).toBe(true);
    const sealed = evaluateGasApparatusLeak({
      stopperInserted: true,
      thistleDepthRatio: 0.88,
      reagentVolumeMl: 25,
    });
    expect(sealed.isSealed).toBe(true);
    expect(sealed.deliveryEfficiency).toBe(1);
    expect(sealed.leakReason).toBeNull();
  });

  it('濾紙摺疊撕角、玻棒引流與過濾違規操作應呈現真實物理後果並正確判分', () => {
    const perfectPaper = {
      foldCount: 2 as const,
      cornerTorn: true,
      openedToCone: true,
      placedInFunnel: true,
      wetted: true,
    };
    const unwettedPaper = { ...perfectPaper, cornerTorn: false, wetted: false };

    const readyRig = {
      ...createInitialFiltrationRigState(),
      standPlaced: true,
      funnelOnStand: true,
      receivingBeakerPlaced: true,
      stemTouchingWall: true,
      glassRodPlacement: 'triple_layer' as const,
    };

    // 正常慢倒：流速 1.0、澄清無飛濺
    const okStep = evaluateFiltrationPourStep({
      paper: perfectPaper,
      rig: readyRig,
      pourRate: 'slow',
      dtSec: 1.0,
    });
    expect(okStep.effectiveSpeedMultiplier).toBe(1);
    expect(okStep.nextRig.filtrateTurbid).toBe(false);
    expect(okStep.nextRig.splashingOccurred).toBe(false);
    expect(okStep.warning).toBeNull();

    // 未撕角未潤濕：流速顯著變慢
    const slowStep = evaluateFiltrationPourStep({
      paper: unwettedPaper,
      rig: readyRig,
      pourRate: 'slow',
      dtSec: 1.0,
    });
    expect(slowStep.effectiveSpeedMultiplier).toBeLessThan(0.6);
    expect(slowStep.warning).toContain('氣隙');

    // 未用玻棒引流：沖破濾紙、濾液變混濁
    const noRodStep = evaluateFiltrationPourStep({
      paper: perfectPaper,
      rig: { ...readyRig, glassRodPlacement: 'none' },
      pourRate: 'slow',
      dtSec: 1.0,
    });
    expect(noRodStep.nextRig.paperTornByPour).toBe(true);
    expect(noRodStep.nextRig.filtrateTurbid).toBe(true);

    // 漏斗頸未靠杯壁：飛濺
    const splashStep = evaluateFiltrationPourStep({
      paper: perfectPaper,
      rig: { ...readyRig, stemTouchingWall: false },
      pourRate: 'slow',
      dtSec: 1.0,
    });
    expect(splashStep.nextRig.splashingOccurred).toBe(true);

    // 傾倒過快：液面高於濾紙邊緣、濾液混濁
    const fastStep = evaluateFiltrationPourStep({
      paper: perfectPaper,
      rig: readyRig,
      pourRate: 'fast',
      dtSec: 1.0,
    });
    expect(fastStep.nextRig.filtrateTurbid).toBe(true);

    // 全流程規範檢核
    const fullCompliance = evaluateSeparationProtocolCompliance({
      paper: perfectPaper,
      rig: { ...readyRig, pourProgress: 1 },
      evap: {
        ...createInitialEvaporationRigState(),
        tripodPlaced: true,
        gauzePlaced: true,
        dishPlaced: true,
        filtratePoured: true,
        lampLit: false,
        extinguishedWithCap: true,
      },
    });
    expect(fullCompliance.allCompliant).toBe(true);

    const incompleteCompliance = evaluateSeparationProtocolCompliance({
      paper: createInitialFilterPaperState(),
      rig: readyRig,
      evap: createInitialEvaporationRigState(),
    });
    expect(incompleteCompliance.allCompliant).toBe(false);
  });
});
