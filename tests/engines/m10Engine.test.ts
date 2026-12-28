import { describe, expect, it } from 'vitest';
import {
  M10_DEFAULT_GRAVITY,
  M10_LIQUID_PRESETS,
  M10_SPRING_PRESETS,
  M10_SURFACE_MATERIALS,
  M10_UNKNOWN_OBJECT_PRESETS,
  computeCommunicatingVessels,
  computePascalHydraulicJack,
  computeSubmarineBallast,
  computeTorricelliBarometer,
  convertForce,
  evaluateArchimedesImmersion,
  evaluateFrictionExperiment,
  evaluateHookeExperiment,
  evaluateHydrostaticProbe,
  evaluateRingEquilibrium,
  evaluateSolidPressure,
  fitHookeSpringConstant,
  gfToNewtons,
  inferWeightFromExtension,
  sampleFrictionCurve,
} from '../../src/modules/M10_ForcePressureBuoyancy/m10Engine';

describe('m10Engine: 模組 A — 虎克定律與彈簧串並聯', () => {
  it('verifies Hooke linearity F = k * Δx, unit invariance (gf vs N), and over-limit deformation state', () => {
    const k1GfPerCm = 20;
    const restLengthCm = 10;

    const zeroLoad = evaluateHookeExperiment({
      force: 0,
      forceUnit: 'gf',
      k1GfPerCm,
      restLengthCm,
      elasticLimit1Gf: 200,
    });
    expect(zeroLoad.isValid).toBe(true);
    expect(zeroLoad.isWithinElasticLimit).toBe(true);
    expect(zeroLoad.isDeformed).toBe(false);
    expect(zeroLoad.extensionCm).toBe(0);
    expect(zeroLoad.totalLengthCm).toBe(10);
    expect(zeroLoad.extensionState.kind).toBe('value');

    const load80 = evaluateHookeExperiment({
      force: 80,
      forceUnit: 'gf',
      k1GfPerCm,
      restLengthCm,
      elasticLimit1Gf: 200,
    });
    expect(load80.extensionCm).toBeCloseTo(4.0, 10);
    expect(load80.totalLengthCm).toBeCloseTo(14.0, 10);

    // 同一施力改用牛頓 N 傳入，物理伸長量必須嚴格一致
    const force80InN = gfToNewtons(80, M10_DEFAULT_GRAVITY);
    const load80N = evaluateHookeExperiment({
      force: force80InN,
      forceUnit: 'N',
      k1GfPerCm,
      restLengthCm,
      elasticLimit1Gf: 200,
    });
    expect(load80N.extensionCm).toBeCloseTo(4.0, 10);
    expect(load80N.forceGf).toBeCloseTo(80, 9);

    // 一旦超過彈性限度，即使卸載回 0 gf 仍維持不可逆永久形變（伸長量與總長維持 unmodeled '—'）
    const unloadedAfterOverlimit = evaluateHookeExperiment({
      force: 0,
      forceUnit: 'gf',
      k1GfPerCm,
      restLengthCm,
      elasticLimit1Gf: 200,
      hasPreviouslyExceededLimit: true,
    });
    expect(unloadedAfterOverlimit.isValid).toBe(true);
    expect(unloadedAfterOverlimit.isDeformed).toBe(true);
    expect(unloadedAfterOverlimit.isWithinElasticLimit).toBe(false);
    expect(unloadedAfterOverlimit.extensionCm).toBeNull();
    expect(unloadedAfterOverlimit.totalLengthCm).toBeNull();
    expect(unloadedAfterOverlimit.extensionState.kind).toBe('unmodeled');
    expect(unloadedAfterOverlimit.visualExtensionCm).toBeGreaterThan(0);

    // 超過彈性限度（> 200 gf）：標示「超過彈性限度（永久形變）」且不可回傳假數值
    const overLimit = evaluateHookeExperiment({
      force: 240,
      forceUnit: 'gf',
      k1GfPerCm,
      restLengthCm,
      elasticLimit1Gf: 200,
    });
    expect(overLimit.isValid).toBe(true);
    expect(overLimit.isWithinElasticLimit).toBe(false);
    expect(overLimit.isDeformed).toBe(true);
    expect(overLimit.deformationStatusText).toBe('超過彈性限度（永久形變）');
    expect(overLimit.extensionCm).toBeNull();
    expect(overLimit.totalLengthCm).toBeNull();
    expect(overLimit.extensionState.kind).toBe('unmodeled');
    if (overLimit.extensionState.kind === 'unmodeled') {
      expect(overLimit.extensionState.display).toBe('—');
      expect(overLimit.extensionState.reason).toContain('超過彈性限度');
    }
  });

  it('computes series (1/k = 1/k1 + 1/k2) and parallel (k = k1 + k2) equivalent spring constants accurately', () => {
    const k1 = 20;
    const k2 = 30;
    const force = 60;

    // 串聯：k_eq = (20 * 30) / (20 + 30) = 12 gf/cm -> Δx = 60 / 12 = 5.0 cm (= 3.0 + 2.0)
    const series = evaluateHookeExperiment({
      force,
      arrangement: 'series',
      k1GfPerCm: k1,
      k2GfPerCm: k2,
      restLengthCm: 10,
      elasticLimit1Gf: 200,
      elasticLimit2Gf: 150,
    });
    expect(series.equivalentKGfPerCm).toBeCloseTo(12, 10);
    expect(series.extensionCm).toBeCloseTo(5.0, 10);
    expect(series.spring1ExtensionCm).toBeCloseTo(3.0, 10);
    expect(series.spring2ExtensionCm).toBeCloseTo(2.0, 10);
    expect(series.restLengthCm).toBe(20);
    expect(series.totalLengthCm).toBeCloseTo(25.0, 10);
    // 串聯兩條受力皆為 F，故彈性限度受較弱彈簧限制 min(200, 150) = 150 gf
    expect(series.effectiveElasticLimitGf).toBeCloseTo(150, 10);

    // 並聯：k_eq = 20 + 30 = 50 gf/cm -> Δx = 60 / 50 = 1.2 cm
    const parallel = evaluateHookeExperiment({
      force,
      arrangement: 'parallel',
      k1GfPerCm: k1,
      k2GfPerCm: k2,
      restLengthCm: 10,
      elasticLimit1Gf: 200,
      elasticLimit2Gf: 200,
    });
    expect(parallel.equivalentKGfPerCm).toBeCloseTo(50, 10);
    expect(parallel.extensionCm).toBeCloseTo(1.2, 10);
    expect(parallel.restLengthCm).toBe(10);
    expect(parallel.totalLengthCm).toBeCloseTo(11.2, 10);
    // 並聯相同伸長量下 k2 較大先達限度：50 * min(200/20, 200/30) = 50 * 20/3 = 333.33 gf
    expect(parallel.effectiveElasticLimitGf).toBeCloseTo(1000 / 3, 8);

    // 串聯超限（> 150 gf）與並聯超限（> 333.33 gf）均須標示永久形變
    const seriesOver = evaluateHookeExperiment({
      force: 160,
      arrangement: 'series',
      k1GfPerCm: k1,
      k2GfPerCm: k2,
      elasticLimit1Gf: 200,
      elasticLimit2Gf: 150,
    });
    expect(seriesOver.isDeformed).toBe(true);
    expect(seriesOver.deformationStatusText).toBe('超過彈性限度（永久形變）');
    expect(seriesOver.extensionState.kind).toBe('unmodeled');

    const parallelOver = evaluateHookeExperiment({
      force: 350,
      arrangement: 'parallel',
      k1GfPerCm: k1,
      k2GfPerCm: k2,
      elasticLimit1Gf: 200,
      elasticLimit2Gf: 200,
    });
    expect(parallelOver.isDeformed).toBe(true);
    expect(parallelOver.extensionCm).toBeNull();
  });

  it('fits unknown spring constant k via regression and infers unknown object weight', () => {
    const unknownSpring = M10_SPRING_PRESETS.find((p) => p.id === 'unknown_a')!;
    const unknownObj = M10_UNKNOWN_OBJECT_PRESETS.find((o) => o.id === 'obj_x2')!;

    const trials = [20, 60, 100, 140].map((forceGf) => {
      const res = evaluateHookeExperiment({
        force: forceGf,
        k1GfPerCm: unknownSpring.springConstantGfPerCm,
        elasticLimit1Gf: unknownSpring.elasticLimitForceGf,
      });
      return { forceGf, extensionCm: res.extensionCm! };
    });

    const fit = fitHookeSpringConstant(trials);
    expect(fit).not.toBeNull();
    expect(fit!.springConstantGfPerCm).toBeCloseTo(
      unknownSpring.springConstantGfPerCm,
      10,
    );
    expect(fit!.r2).toBeCloseTo(1.0, 10);

    const unknownMeasure = evaluateHookeExperiment({
      force: unknownObj.weightGf,
      k1GfPerCm: unknownSpring.springConstantGfPerCm,
      elasticLimit1Gf: unknownSpring.elasticLimitForceGf,
    });
    const inferred = inferWeightFromExtension({
      extensionCm: unknownMeasure.extensionCm!,
      springConstantGfPerCm: fit!.springConstantGfPerCm,
      unit: 'gf',
    });
    expect(inferred.kind).toBe('value');
    if (inferred.kind === 'value') {
      expect(inferred.value).toBeCloseTo(unknownObj.weightGf, 10);
    }
  });
});

describe('m10Engine: 模組 B — 鋼圈二力／三力向量平衡', () => {
  it('verifies 2-force collinear opposite equilibrium and unbalanced non-180° / unequal cases', () => {
    const balanced2 = evaluateRingEquilibrium({
      unit: 'gf',
      forces: [
        { id: 'f1', magnitude: 100, angleDeg: 180 },
        { id: 'f2', magnitude: 100, angleDeg: 0 },
      ],
    });
    expect(balanced2.isValid).toBe(true);
    expect(balanced2.isBalanced).toBe(true);
    expect(balanced2.isCollinearOpposite).toBe(true);
    expect(balanced2.netMagnitude).toBeCloseTo(0, 10);
    expect(balanced2.ringOffsetCm).toEqual({ x: 0, y: 0 });
    expect(balanced2.netAngleState.kind).toBe('unmodeled');

    // 同大小但未共線反向（夾角 120°）：合力不為零，鋼圈偏離中心
    const angled2 = evaluateRingEquilibrium({
      unit: 'gf',
      forces: [
        { id: 'f1', magnitude: 100, angleDeg: 0 },
        { id: 'f2', magnitude: 100, angleDeg: 120 },
      ],
    });
    expect(angled2.isBalanced).toBe(false);
    expect(angled2.isCollinearOpposite).toBe(false);
    expect(angled2.netMagnitude).toBeCloseTo(100, 8);
    expect(angled2.netAngleDeg).toBeCloseTo(60, 8);
    expect(Math.hypot(angled2.ringOffsetCm.x, angled2.ringOffsetCm.y)).toBeGreaterThan(0);
  });

  it('verifies 3-force vector equilibrium (symmetric 120° and 3-4-5 triangle) and equilibrant recovery', () => {
    // 120° 對稱三力平衡
    const sym3 = evaluateRingEquilibrium({
      unit: 'gf',
      forces: [
        { id: 'f1', magnitude: 120, angleDeg: 30 },
        { id: 'f2', magnitude: 120, angleDeg: 150 },
        { id: 'f3', magnitude: 120, angleDeg: 270 },
      ],
    });
    expect(sym3.isBalanced).toBe(true);
    expect(sym3.netMagnitude).toBeLessThan(1e-9);

    // 60 gf (+x) + 80 gf (+y) => 合力 100 gf @ 53.13°；加上第三力使合力歸零
    const twoForces = evaluateRingEquilibrium({
      unit: 'gf',
      forces: [
        { id: 'f1', magnitude: 60, angleDeg: 0 },
        { id: 'f2', magnitude: 80, angleDeg: 90 },
      ],
    });
    expect(twoForces.netMagnitude).toBeCloseTo(100, 8);
    expect(twoForces.equilibrant).not.toBeNull();

    const balanced3 = evaluateRingEquilibrium({
      unit: 'gf',
      forces: [
        { id: 'f1', magnitude: 60, angleDeg: 0 },
        { id: 'f2', magnitude: 80, angleDeg: 90 },
        {
          id: 'f3',
          magnitude: twoForces.equilibrant!.magnitude,
          angleDeg: twoForces.equilibrant!.angleDeg,
        },
      ],
    });
    expect(balanced3.isBalanced).toBe(true);
    expect(balanced3.netMagnitude).toBeLessThan(1e-8);
    expect(balanced3.ringOffsetCm).toEqual({ x: 0, y: 0 });
  });
});

describe('m10Engine: 模組 C — 靜／最大靜／動摩擦力與面積無關性', () => {
  it('models 45-degree static line f = F, peak f_s,max, kinetic plateau f_k, acceleration, and full f-F curve', () => {
    // 木板：μs = 0.4, μk = 0.25；木塊 200 g + 100 g 砝碼 => N = 300 gf => f_s,max = 120 gf, f_k = 75 gf
    const staticPull = evaluateFrictionExperiment({
      appliedForce: 70,
      surfaceId: 'wood',
      weightCount: 1,
      contactAreaMode: 'wide',
    });
    expect(staticPull.isValid).toBe(true);
    expect(staticPull.regime).toBe('static');
    expect(staticPull.willMove).toBe(false);
    expect(staticPull.frictionMagnitudeGf).toBeCloseTo(70, 9);
    expect(staticPull.frictionForceGf).toBeCloseTo(-70, 9);
    expect(staticPull.maxStaticFrictionGf).toBeCloseTo(120, 9);
    expect(staticPull.kineticFrictionGf).toBeCloseTo(75, 9);
    expect(staticPull.accelerationMps2).toBe(0);

    // 反向施力對稱性：向左施力 -70 gf 時摩擦力向右 +70 gf
    const reversePull = evaluateFrictionExperiment({
      appliedForce: -70,
      surfaceId: 'wood',
      weightCount: 1,
      contactAreaMode: 'wide',
    });
    expect(reversePull.regime).toBe('static');
    expect(reversePull.frictionForceGf).toBeCloseTo(70, 9);

    // 臨界點 F = f_s,max = 120 gf
    const peakPull = evaluateFrictionExperiment({
      appliedForce: 120,
      surfaceId: 'wood',
      weightCount: 1,
    });
    expect(peakPull.regime).toBe('max_static');
    expect(peakPull.frictionMagnitudeGf).toBeCloseTo(120, 9);
    expect(peakPull.willMove).toBe(false);

    // 超過最大靜摩擦 F = 150 gf > 120 gf：進入動摩擦 f_k = 75 gf，淨力 = 75 gf
    const kineticPull = evaluateFrictionExperiment({
      appliedForce: 150,
      surfaceId: 'wood',
      weightCount: 1,
    });
    expect(kineticPull.regime).toBe('kinetic');
    expect(kineticPull.willMove).toBe(true);
    expect(kineticPull.frictionMagnitudeGf).toBeCloseTo(75, 9);
    const expectedAcc =
      convertForce(150 - 75, 'gf', 'N') / 0.3; // (0.075 * 9.8) / 0.3 = 2.45 m/s²
    expect(kineticPull.accelerationMps2).toBeCloseTo(expectedAcc, 9);

    // 完整 f-F 折線圖採樣驗證
    const curve = sampleFrictionCurve({
      surfaceId: 'wood',
      normalForceGf: 300,
      maxForceGf: 300,
    });
    expect(curve.isValid).toBe(true);
    expect(curve.maxStaticFriction).toBeCloseTo(120, 9);
    expect(curve.kineticFriction).toBeCloseTo(75, 9);
    const staticPts = curve.points.filter((p) => p.regime === 'static');
    for (const pt of staticPts) {
      expect(pt.frictionForce).toBeCloseTo(pt.appliedForce, 9);
    }
    const kineticPts = curve.points.filter((p) => p.regime === 'kinetic');
    expect(kineticPts.length).toBeGreaterThan(2);
    for (const pt of kineticPts) {
      expect(pt.frictionForce).toBeCloseTo(75, 9);
    }
  });

  it('strictly preserves f_s,max, f_k, and friction force when switching contact area (wide vs narrow)', () => {
    for (const mat of M10_SURFACE_MATERIALS) {
      for (const weights of [0, 2, 4]) {
        const wide = evaluateFrictionExperiment({
          appliedForce: 95,
          surfaceId: mat.id,
          weightCount: weights,
          contactAreaMode: 'wide',
        });
        const narrow = evaluateFrictionExperiment({
          appliedForce: 95,
          surfaceId: mat.id,
          weightCount: weights,
          contactAreaMode: 'narrow',
        });

        expect(wide.contactAreaCm2).toBe(60);
        expect(narrow.contactAreaCm2).toBe(30);
        // 面積減半只讓正向壓力變 2 倍，摩擦力絕對不變
        expect(narrow.contactPressureGwCm2).toBeCloseTo(
          wide.contactPressureGwCm2! * 2,
          9,
        );
        expect(narrow.maxStaticFrictionGf).toBeCloseTo(
          wide.maxStaticFrictionGf!,
          12,
        );
        expect(narrow.kineticFrictionGf).toBeCloseTo(
          wide.kineticFrictionGf!,
          12,
        );
        expect(narrow.frictionMagnitudeGf).toBeCloseTo(
          wide.frictionMagnitudeGf!,
          12,
        );
        expect(narrow.regime).toBe(wide.regime);
        expect(narrow.accelerationMps2).toBeCloseTo(wide.accelerationMps2!, 12);
      }
    }

    // 粗糙度排序：光滑玻璃 < 木板 < 粗砂紙
    const g = evaluateFrictionExperiment({ appliedForce: 10, surfaceId: 'glass' });
    const w = evaluateFrictionExperiment({ appliedForce: 10, surfaceId: 'wood' });
    const s = evaluateFrictionExperiment({ appliedForce: 10, surfaceId: 'sandpaper' });
    expect(g.maxStaticFrictionGf!).toBeLessThan(w.maxStaticFrictionGf!);
    expect(w.maxStaticFrictionGf!).toBeLessThan(s.maxStaticFrictionGf!);
  });
});

describe('m10Engine: 模組 D — 流體壓力、連通管、帕斯卡原理與阿基米德浮力（T25 復用）', () => {
  it('computes solid pressure P = F / A and proportional sponge indentation', () => {
    const wide = evaluateSolidPressure({
      normalForceGf: 500,
      contactAreaCm2: 50,
    });
    const narrow = evaluateSolidPressure({
      normalForceGf: 500,
      contactAreaCm2: 25,
    });
    const doubleWeight = evaluateSolidPressure({
      normalForceGf: 1000,
      contactAreaCm2: 50,
    });

    expect(wide.isValid).toBe(true);
    expect(wide.pressureGwCm2).toBeCloseTo(10, 10);
    expect(wide.pressurePa).toBeCloseTo(10 * 10 * M10_DEFAULT_GRAVITY, 8);
    expect(narrow.pressureGwCm2).toBeCloseTo(20, 10);
    expect(narrow.spongeIndentationCm).toBeCloseTo(
      wide.spongeIndentationCm! * 2,
      10,
    );
    expect(doubleWeight.pressureGwCm2).toBeCloseTo(20, 10);
    expect(doubleWeight.spongeIndentationCm).toBeCloseTo(
      wide.spongeIndentationCm! * 2,
      10,
    );
  });

  it('computes hydrostatic pressure P = h * D across alcohol/water/brine and verifies direction isotropy', () => {
    const alcohol = M10_LIQUID_PRESETS.find((l) => l.id === 'alcohol')!;
    const water = M10_LIQUID_PRESETS.find((l) => l.id === 'water')!;
    const brine = M10_LIQUID_PRESETS.find((l) => l.id === 'brine')!;

    // 同一深度各方向液壓完全相等
    const down = evaluateHydrostaticProbe({
      depthCm: 25,
      liquidDensityGCm3: brine.densityGCm3,
      orientation: 'down',
    });
    const up = evaluateHydrostaticProbe({
      depthCm: 25,
      liquidDensityGCm3: brine.densityGCm3,
      orientation: 'up',
    });
    const side = evaluateHydrostaticProbe({
      depthCm: 25,
      liquidDensityGCm3: brine.densityGCm3,
      orientation: 'side',
    });
    expect(down.gaugePressureGwCm2).toBeCloseTo(25 * 1.2, 10);
    expect(up.gaugePressureGwCm2).toBeCloseTo(down.gaugePressureGwCm2!, 12);
    expect(side.gaugePressureGwCm2).toBeCloseTo(down.gaugePressureGwCm2!, 12);

    const waterAt25 = evaluateHydrostaticProbe({
      depthCm: 25,
      liquidDensityGCm3: water.densityGCm3,
    });
    const alcoholAt25 = evaluateHydrostaticProbe({
      depthCm: 25,
      liquidDensityGCm3: alcohol.densityGCm3,
    });
    expect(alcoholAt25.gaugePressureGwCm2!).toBeCloseTo(25 * 0.8, 10);
    expect(alcoholAt25.gaugePressureGwCm2!).toBeLessThan(
      waterAt25.gaugePressureGwCm2!,
    );
    expect(down.gaugePressureGwCm2!).toBeGreaterThan(
      waterAt25.gaugePressureGwCm2!,
    );
  });

  it('computes Torricelli mercury barometer height (76 cmHg at 1 atm) invariant to tube tilt', () => {
    const mercury = M10_LIQUID_PRESETS.find((l) => l.id === 'mercury')!;

    // 托里切利水銀柱：1 atm = 76 cmHg，傾斜玻璃管垂直高度不變，斜邊長度為 76 / cos(θ)
    const verticalHg = computeTorricelliBarometer({
      atmosphericPressureAtm: 1,
      liquidDensityGCm3: mercury.densityGCm3,
      tubeTiltDeg: 0,
      tubeLengthCm: 100,
    });
    expect(verticalHg.isValid).toBe(true);
    expect(verticalHg.hasVacuumSpace).toBe(true);
    expect(verticalHg.actualVerticalHeightCm).toBeCloseTo(76.0, 9);
    expect(verticalHg.slantColumnLengthCm).toBeCloseTo(76.0, 9);

    const tiltedHg = computeTorricelliBarometer({
      atmosphericPressureAtm: 1,
      liquidDensityGCm3: mercury.densityGCm3,
      tubeTiltDeg: 30,
      tubeLengthCm: 100,
    });
    expect(tiltedHg.hasVacuumSpace).toBe(true);
    expect(tiltedHg.actualVerticalHeightCm).toBeCloseTo(76.0, 9);
    expect(tiltedHg.slantColumnLengthCm).toBeCloseTo(
      76.0 / Math.cos((30 * Math.PI) / 180),
      8,
    );
  });

  it('computes communicating vessels equilibrium and Pascal hydraulic jack force/stroke conservation', () => {
    const sameLiquid = computeCommunicatingVessels({
      leftHeightCm: 18,
      leftDensityGCm3: 1.0,
      rightDensityGCm3: 1.0,
    });
    expect(sameLiquid.isSameLevel).toBe(true);
    expect(sameLiquid.rightHeightCm).toBeCloseTo(18, 10);

    // U 型管雙液柱：左油 D=0.8 高 20 cm，右水 D=1.0 應高 16 cm
    const twoLiquids = computeCommunicatingVessels({
      leftHeightCm: 20,
      leftDensityGCm3: 0.8,
      rightDensityGCm3: 1.0,
    });
    expect(twoLiquids.isSameLevel).toBe(false);
    expect(twoLiquids.rightHeightCm).toBeCloseTo(16, 10);

    // 帕斯卡液壓千斤頂：A1 = 5 cm², A2 = 100 cm² (20x), F1 = 50 N -> F2 = 1000 N, 行程 10 cm -> 0.5 cm
    const jack = computePascalHydraulicJack({
      inputForce: 50,
      area1Cm2: 5,
      area2Cm2: 100,
      piston1StrokeCm: 10,
      unit: 'N',
    });
    expect(jack.isValid).toBe(true);
    expect(jack.forceMultiplier).toBeCloseTo(20, 10);
    expect(jack.outputForce).toBeCloseTo(1000, 10);
    expect(jack.piston2StrokeCm).toBeCloseTo(0.5, 10);
    // 功守恆 F1 * d1 = F2 * d2
    expect(jack.inputForce * 10).toBeCloseTo(
      jack.outputForce! * jack.piston2StrokeCm!,
      10,
    );
  });

  it('verifies Archimedes buoyancy B = W - W\' = V_sub * D_fluid and submarine neutral suspension', () => {
    // 沉體鋁塊：質量 270 g，體積 100 cm³ (D=2.7 g/cm³)，浸入純水 (D=1.0)
    const halfSub = evaluateArchimedesImmersion({
      objectMassG: 270,
      objectVolumeCm3: 100,
      liquidDensityGCm3: 1.0,
      immersionFraction: 0.5,
    });
    expect(halfSub.regime).toBe('sinking');
    expect(halfSub.buoyancyGw).toBeCloseTo(50, 10);
    expect(halfSub.apparentWeightGw).toBeCloseTo(220, 10);
    expect(halfSub.overflowWeightGw).toBeCloseTo(50, 10);
    expect(halfSub.weightLossGw).toBeCloseTo(halfSub.buoyancyGw!, 10);

    const fullSub = evaluateArchimedesImmersion({
      objectMassG: 270,
      objectVolumeCm3: 100,
      liquidDensityGCm3: 1.0,
      immersionFraction: 1.0,
    });
    expect(fullSub.buoyancyGw).toBeCloseTo(100, 10);
    expect(fullSub.apparentWeightGw).toBeCloseTo(170, 10);
    expect(fullSub.overflowWeightGw).toBeCloseTo(100, 10);

    // 浮體木塊：質量 60 g，體積 100 cm³ (D=0.6)，自由平衡浸入 60% -> B = 60 gw, W' = 0
    const floating = evaluateArchimedesImmersion({
      objectMassG: 60,
      objectVolumeCm3: 100,
      liquidDensityGCm3: 1.0,
    });
    expect(floating.regime).toBe('floating');
    expect(floating.submergedFraction).toBeCloseTo(0.6, 10);
    expect(floating.buoyancyGw).toBeCloseTo(60, 10);
    expect(floating.apparentWeightGw).toBe(0);
  });

  it('computes submarine ballast equilibrium for neutral mid-water suspension (B = W)', () => {
    // 潛水艇懸浮平衡：船殼 1000 cm³，空重 750 g，在純水 (D=1.0) 下須注水 250 g 使 W = B = 1000 gw
    const subFloat = computeSubmarineBallast({
      hullVolumeCm3: 1000,
      hullEmptyMassG: 750,
      ballastWaterMassG: 100,
      liquidDensityGCm3: 1.0,
    });
    expect(subFloat.regime).toBe('floating');
    expect(subFloat.isNeutrallySuspended).toBe(false);
    expect(subFloat.netVerticalForceGw).toBeCloseTo(150, 10);
    expect(subFloat.targetBallastWaterMassG).toBeCloseTo(250, 10);

    const subNeutral = computeSubmarineBallast({
      hullVolumeCm3: 1000,
      hullEmptyMassG: 750,
      ballastWaterMassG: 250,
      liquidDensityGCm3: 1.0,
    });
    expect(subNeutral.regime).toBe('neutrally_buoyant');
    expect(subNeutral.isNeutrallySuspended).toBe(true);
    expect(subNeutral.netVerticalForceGw).toBeCloseTo(0, 10);

    const subSink = computeSubmarineBallast({
      hullVolumeCm3: 1000,
      hullEmptyMassG: 750,
      ballastWaterMassG: 350,
      liquidDensityGCm3: 1.0,
    });
    expect(subSink.regime).toBe('sinking');
    expect(subSink.netVerticalForceGw).toBeCloseTo(-100, 10);
  });

  it('rejects physically invalid negative or zero inputs with physicalInvalid states', () => {
    const badHooke = evaluateHookeExperiment({ force: -10, k1GfPerCm: 20 });
    expect(badHooke.isValid).toBe(false);
    expect(badHooke.extensionState.kind).toBe('invalid');

    const badK = evaluateHookeExperiment({ force: 20, k1GfPerCm: 0 });
    expect(badK.isValid).toBe(false);

    const badRing = evaluateRingEquilibrium({
      forces: [{ id: 'only1', magnitude: 50, angleDeg: 0 }],
    });
    expect(badRing.isValid).toBe(false);
    expect(badRing.netForceState.kind).toBe('invalid');

    const badFriction = evaluateFrictionExperiment({
      appliedForce: 20,
      surfaceId: 'wood',
      blockMassG: -100,
    });
    expect(badFriction.isValid).toBe(false);
    expect(badFriction.frictionState.kind).toBe('invalid');

    const badArea = evaluateSolidPressure({
      normalForceGf: 100,
      contactAreaCm2: 0,
    });
    expect(badArea.isValid).toBe(false);
    expect(badArea.pressureState.kind).toBe('invalid');

    const badDepth = evaluateHydrostaticProbe({
      depthCm: -5,
      liquidDensityGCm3: 1.0,
    });
    expect(badDepth.isValid).toBe(false);

    const badSub = computeSubmarineBallast({
      hullVolumeCm3: 1000,
      hullEmptyMassG: 750,
      ballastWaterMassG: -20,
      liquidDensityGCm3: 1.0,
    });
    expect(badSub.isValid).toBe(false);
  });
});
