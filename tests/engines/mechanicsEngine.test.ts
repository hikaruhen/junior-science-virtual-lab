import { describe, expect, it } from 'vitest';
import {
  analyzeOrbitConservation,
  analyzeSegmentedMotion1D,
  analyzeTickerTape,
  computeArchimedesBuoyancy,
  computeCoupledPulleySystem,
  computeElevatorApparentWeight,
  computeEquivalentSpringConstant,
  computeFrictionState,
  computeHookesLaw,
  computeHydrostaticPressure,
  computeKinematics1D,
  computeNetForce2D,
  computePascalHydraulic,
  computeSolidPressure,
  computeUniformCircularMotion,
  computeUniversalGravitation,
  polarForceToVector2D,
  simulateCentralGravityOrbit2D,
  stepVelocityVerlet2D,
} from '../../src/engines/mechanicsEngine';

describe('mechanicsEngine: 虎克定律、彈性限度與串並聯等效 k', () => {
  it('computes linear extension within elastic limit and preserves observable zero at F = 0', () => {
    const zero = computeHookesLaw({ force: 0, springConstant: 20, restLength: 10, elasticLimitForce: 100 });
    expect(zero.extensionState.kind).toBe('value');
    expect(zero.extension).toBe(0);
    expect(zero.totalLength).toBe(10);

    const stretched = computeHookesLaw({ force: 40, springConstant: 20, restLength: 10, elasticLimitForce: 100 });
    expect(stretched.isWithinElasticLimit).toBe(true);
    expect(stretched.extension).toBeCloseTo(2, 8);
    expect(stretched.totalLength).toBeCloseTo(12, 8);
  });

  it('returns unmodeled ("—") when exceeding elastic limit and validates series/parallel equivalent k', () => {
    const over = computeHookesLaw({
      force: 120,
      springConstant: 20,
      restLength: 10,
      elasticLimitForce: 100,
    });
    expect(over.isWithinElasticLimit).toBe(false);
    expect(over.isDeformed).toBe(true);
    expect(over.extensionState.kind).toBe('unmodeled');
    if (over.extensionState.kind === 'unmodeled') {
      expect(over.extensionState.display).toBe('—');
    }

    // 並聯兩條 k=20, 30 -> k_eq = 50；串聯 -> 1 / (1/20 + 1/30) = 12
    const parallel = computeEquivalentSpringConstant([20, 30], 'parallel');
    const series = computeEquivalentSpringConstant([20, 30], 'series');
    expect(parallel.equivalentK).toBeCloseTo(50, 8);
    expect(series.equivalentK).toBeCloseTo(12, 8);

    expect(computeEquivalentSpringConstant([], 'parallel').state.kind).toBe('invalid');
    expect(computeEquivalentSpringConstant([20, 0], 'series').state.kind).toBe('invalid');
  });
});

describe('mechanicsEngine: 2D 合力向量與靜力平衡判定', () => {
  it('detects 2-force and 3-force static equilibrium and satisfies rotational invariance', () => {
    const f1 = polarForceToVector2D(10, 0)!;
    const f2 = polarForceToVector2D(10, 120)!;
    const f3 = polarForceToVector2D(10, 240)!;
    const eq3 = computeNetForce2D([f1, f2, f3]);
    expect(eq3.isBalanced).toBe(true);
    expect(eq3.magnitude).toBeCloseTo(0, 8);

    // 非平衡時，加上 equilibrant 後必達平衡
    const unbal = computeNetForce2D([{ x: 3, y: 0 }, { x: 0, y: 4 }]);
    expect(unbal.isBalanced).toBe(false);
    expect(unbal.magnitude).toBeCloseTo(5, 8);
    const reBalanced = computeNetForce2D([{ x: 3, y: 0 }, { x: 0, y: 4 }, unbal.equilibrant!]);
    expect(reBalanced.isBalanced).toBe(true);

    // 旋轉不變性：將系統整體旋轉 37°，合力大小維持不變
    const r1 = polarForceToVector2D(3, 37)!;
    const r2 = polarForceToVector2D(4, 127)!;
    const rotated = computeNetForce2D([r1, r2]);
    expect(rotated.magnitude!).toBeCloseTo(unbal.magnitude!, 8);
  });
});

describe('mechanicsEngine: 靜／最大靜／動摩擦狀態機', () => {
  it('transitions cleanly across static, max_static, and kinetic regimes and preserves left-right symmetry', () => {
    const base = { normalForce: 100, muStatic: 0.5, muKinetic: 0.3 }; // fs_max = 50, fk = 30

    const staticLow = computeFrictionState({ ...base, appliedForce: 20 });
    expect(staticLow.regime).toBe('static');
    expect(staticLow.frictionForce).toBeCloseTo(-20, 8);
    expect(staticLow.netForce).toBe(0);
    expect(staticLow.willMove).toBe(false);

    const maxStatic = computeFrictionState({ ...base, appliedForce: 50 });
    expect(maxStatic.regime).toBe('max_static');
    expect(maxStatic.frictionForce).toBeCloseTo(-50, 8);
    expect(maxStatic.willMove).toBe(false);

    const kineticStart = computeFrictionState({ ...base, appliedForce: 60, massKg: 10 });
    expect(kineticStart.regime).toBe('kinetic');
    expect(kineticStart.frictionForce).toBeCloseTo(-30, 8);
    expect(kineticStart.netForce).toBeCloseTo(30, 8);
    expect(kineticStart.accelerationMps2).toBeCloseTo(3, 8);
    expect(kineticStart.willMove).toBe(true);

    // 反向向左拉對稱性
    const kineticLeft = computeFrictionState({ ...base, appliedForce: -60, massKg: 10 });
    expect(kineticLeft.frictionForce).toBeCloseTo(30, 8);
    expect(kineticLeft.netForce).toBeCloseTo(-30, 8);

    // 改變接觸面積不影響最大靜摩擦力
    const smallArea = computeFrictionState({ ...base, appliedForce: 50, contactAreaCm2: 10 });
    const largeArea = computeFrictionState({ ...base, appliedForce: 50, contactAreaCm2: 40 });
    expect(smallArea.maxStaticFriction).toBe(largeArea.maxStaticFriction);

    // 動摩擦係數大於靜摩擦係數物理不成立
    const badMu = computeFrictionState({ appliedForce: 10, normalForce: 100, muStatic: 0.3, muKinetic: 0.4 });
    expect(badMu.frictionState.kind).toBe('invalid');
  });
});

describe('mechanicsEngine: 固體壓力 P=F/A、靜液壓 P=hD 與帕斯卡原理', () => {
  it('computes solid pressure, hydrostatic pressure P=hD, and Pascal hydraulic amplification', () => {
    const solid = computeSolidPressure({ normalForce: 600, contactArea: 12 });
    expect(solid.pressure).toBeCloseTo(50, 8);
    expect(computeSolidPressure({ normalForce: 100, contactArea: 0 }).state.kind).toBe('invalid');

    const surface = computeHydrostaticPressure({ depthCm: 0, liquidDensityGCm3: 1 });
    expect(surface.pressureState.kind).toBe('value');
    expect(surface.gaugePressureGwCm2).toBe(0);

    const deep = computeHydrostaticPressure({
      depthCm: 20,
      liquidDensityGCm3: 1.2,
      atmosphericPressureGwCm2: 1033.6,
    });
    expect(deep.gaugePressureGwCm2).toBeCloseTo(24, 8);
    expect(deep.totalPressureGwCm2).toBeCloseTo(1057.6, 8);
    expect(deep.gaugePressurePa).toBeCloseTo(0.2 * 1200 * 9.8, 6);

    const pascal = computePascalHydraulic({ inputForce: 50, area1: 2, area2: 40 });
    expect(pascal.forceMultiplier).toBeCloseTo(20, 8);
    expect(pascal.outputForce).toBeCloseTo(1000, 8);
  });
});

describe('mechanicsEngine: 阿基米德浮力、浮沉判定與視重計算', () => {
  it('distinguishes floating, neutrally buoyant, and sinking states and verifies displaced weight identity', () => {
    // 浮體：木塊密度 0.6 g/cm³ 置入水 (1.0) -> 沉沒 60%，浮力等於物重，視重 0
    const floating = computeArchimedesBuoyancy({
      objectMassG: 60,
      objectVolumeCm3: 100,
      liquidDensityGCm3: 1.0,
    });
    expect(floating.regime).toBe('floating');
    expect(floating.submergedVolumeCm3).toBeCloseTo(60, 8);
    expect(floating.buoyancyGw).toBeCloseTo(60, 8);
    expect(floating.apparentWeightGw).toBe(0);

    // 強迫將浮體完全壓入水中需額外 40 gw 下壓力
    const forced = computeArchimedesBuoyancy({
      objectMassG: 60,
      objectVolumeCm3: 100,
      liquidDensityGCm3: 1.0,
      submergedVolumeCm3: 100,
    });
    expect(forced.buoyancyGw).toBeCloseTo(100, 8);
    expect(forced.requiredDownwardPushGw).toBeCloseTo(40, 8);

    // 懸浮體：物體密度等於液體密度 -> 懸浮水中央
    const neutral = computeArchimedesBuoyancy({
      objectMassG: 120,
      objectVolumeCm3: 100,
      liquidDensityGCm3: 1.2,
    });
    expect(neutral.regime).toBe('neutrally_buoyant');
    expect(neutral.apparentWeightGw).toBe(0);

    // 沉體：金屬塊 270 g / 100 cm³ 在水中 -> B = 100 gw, W' = 170 gw, B = W - W' = W排
    const sinking = computeArchimedesBuoyancy({
      objectMassG: 270,
      objectVolumeCm3: 100,
      liquidDensityGCm3: 1.0,
    });
    expect(sinking.regime).toBe('sinking');
    expect(sinking.buoyancyGw).toBeCloseTo(100, 8);
    expect(sinking.apparentWeightGw).toBeCloseTo(170, 8);
    expect(sinking.airWeightGw! - sinking.apparentWeightGw!).toBeCloseTo(sinking.displacedLiquidMassG!, 8);

    // 超過物體總體積的排開體積物理不成立
    const badVol = computeArchimedesBuoyancy({
      objectMassG: 100,
      objectVolumeCm3: 50,
      liquidDensityGCm3: 1.0,
      submergedVolumeCm3: 60,
    });
    expect(badVol.buoyancyState.kind).toBe('invalid');
  });
});

describe('mechanicsEngine: 運動學、耦合滑輪、電梯、圓周與 Velocity Verlet 守恆', () => {
  it('verifies 1D kinematics, segmented turn-back path vs displacement, and ticker tape acceleration', () => {
    const k = computeKinematics1D({ initialVelocityMps: 8, accelerationMps2: -2, timeS: 4 });
    expect(k!.velocityMps).toBeCloseTo(0, 8); // t=4s 折返瞬間速度 0
    expect(k!.displacementM).toBeCloseTo(16, 8);

    // 向東 6 m 再向西 10 m -> 路徑長 16 m, 淨位移 -4 m
    const seg = analyzeSegmentedMotion1D([6, -10], [2, 2]);
    expect(seg!.pathLengthM).toBe(16);
    expect(seg!.netDisplacementM).toBe(-4);

    // 紙帶分析：a = 2 m/s², T = 0.1 s (60 Hz 每 6 點), x(t) = 0.5*a*t²
    const positions = [0, 1, 2, 3, 4].map((i) => 0.5 * 2 * Math.pow(i * 0.1, 2));
    const tape = analyzeTickerTape({ positionsM: positions, frequencyHz: 60, dotsPerInterval: 6 });
    expect(tape!.intervalDurationS).toBeCloseTo(0.1, 8);
    expect(tape!.meanAccelerationMps2!).toBeCloseTo(2, 8);
  });

  it('verifies coupled pulley, elevator apparent weight, circular motion f² scaling, and gravity 1/r²', () => {
    const pulley = computeCoupledPulleySystem({ cartMassKg: 0.3, hangingMassKg: 0.2, gravity: 10 });
    // (0.3 + 0.2) a = 0.2 * 10 = 2 -> a = 4 m/s², T = 0.3 * 4 = 1.2 N
    expect(pulley.accelerationMps2).toBeCloseTo(4, 8);
    expect(pulley.tensionN).toBeCloseTo(1.2, 8);

    // 電梯 60 kg 乘客向上減速 (a = -1.96 m/s², g = 9.8) -> 視重 48 kgw
    const elev = computeElevatorApparentWeight({ massKg: 60, elevatorAccelUpMps2: -1.96, gravity: 9.8 });
    expect(elev.apparentMassKgw).toBeCloseTo(48, 8);
    const freeFall = computeElevatorApparentWeight({ massKg: 60, elevatorAccelUpMps2: -9.8, gravity: 9.8 });
    expect(freeFall.isWeightlessOrSeparated).toBe(true);
    expect(freeFall.apparentMassKgw).toBe(0);

    // 手搖橡皮塞轉速加倍 -> 向心力增為 4 倍
    const cm1 = computeUniformCircularMotion({ massKg: 0.1, radiusM: 0.5, frequencyHz: 2 });
    const cm2 = computeUniformCircularMotion({ massKg: 0.1, radiusM: 0.5, frequencyHz: 4 });
    expect(cm2.centripetalForceN / cm1.centripetalForceN).toBeCloseTo(4, 8);

    // 萬有引力距離加倍變為 1/4
    const g1 = computeUniversalGravitation({ m1Kg: 1e10, m2Kg: 1e10, distanceM: 100 });
    const g2 = computeUniversalGravitation({ m1Kg: 1e10, m2Kg: 1e10, distanceM: 200 });
    if (g1.kind === 'value' && g2.kind === 'value') {
      expect(g2.value / g1.value).toBeCloseTo(0.25, 8);
    }
  });

  it('conserves energy, angular momentum, and Kepler equal areas in elliptical Velocity Verlet orbit', () => {
    // 橢圓軌道：μ = 1, r0 = (1, 0), v0 = (0, 1.2) -> 偏心率 e = 0.44 穩定橢圓
    const orbit = simulateCentralGravityOrbit2D({
      initialState: { position: { x: 1, y: 0 }, velocity: { x: 0, y: 1.2 } },
      mu: 1,
      dt: 0.005,
      steps: 4000,
    });
    expect(orbit).toHaveLength(4000);

    const e0 = 0.5 * 1.2 * 1.2 - 1 / 1; // -0.28
    const l0 = 1 * 1.2; // 1.2
    const area0 = orbit[0].sweptAreaDelta;

    let maxEnergyRelErr = 0;
    let maxAngMomRelErr = 0;
    let maxAreaRelErr = 0;
    for (const step of orbit) {
      maxEnergyRelErr = Math.max(maxEnergyRelErr, Math.abs(step.specificEnergy - e0) / Math.abs(e0));
      maxAngMomRelErr = Math.max(maxAngMomRelErr, Math.abs(step.specificAngularMomentum - l0) / l0);
      maxAreaRelErr = Math.max(maxAreaRelErr, Math.abs(step.sweptAreaDelta - area0) / area0);
    }

    expect(maxEnergyRelErr).toBeLessThan(1e-4);
    expect(maxAngMomRelErr).toBeLessThan(1e-10);
    expect(maxAreaRelErr).toBeLessThan(1e-3);
  });

  it('strictly conserves total energy, angular momentum, and Kepler equal areas across 2000-step circular and elliptical Verlet orbits', () => {
    const mu = 4 * Math.PI * Math.PI; // AU³/yr² 標準單位：r0 = 1, 圓軌道速度 v_c = 2π, T = 1 yr
    const dt = 0.002;
    const steps = 2000; // 總時長 4.0 週期，覆蓋多圈長期積分

    // 1. 正圓軌道驗證：r0 = (1, 0), v0 = (0, 2π)
    const circularInit = { position: { x: 1, y: 0 }, velocity: { x: 0, y: 2 * Math.PI } };
    const circularOrbit = simulateCentralGravityOrbit2D({
      initialState: circularInit,
      mu,
      dt,
      steps,
    });
    expect(circularOrbit).toHaveLength(steps);

    const circularSummary = analyzeOrbitConservation(circularOrbit, circularInit, mu, dt)!;
    expect(circularSummary.orbitType).toBe('circular');
    expect(circularSummary.eccentricity).toBeLessThan(1e-12);
    expect(circularSummary.maxEnergyRelativeError).toBeLessThan(1e-4);
    expect(circularSummary.maxAngularMomentumRelativeError).toBeLessThan(1e-11);
    expect(circularSummary.maxSweptAreaRelativeError).toBeLessThan(1e-11);
    expect(Math.abs(circularSummary.minRadius - 1)).toBeLessThan(1e-4);
    expect(Math.abs(circularSummary.maxRadius - 1)).toBeLessThan(1e-4);

    // 2. 橢圓軌道驗證：r0 = (1, 0), v0 = (0, 1.2 * 2π) -> 偏心率 e = 0.44
    const ellipticalInit = {
      position: { x: 1, y: 0 },
      velocity: { x: 0, y: 1.2 * 2 * Math.PI },
    };
    const ellipticalOrbit = simulateCentralGravityOrbit2D({
      initialState: ellipticalInit,
      mu,
      dt,
      steps,
    });
    expect(ellipticalOrbit).toHaveLength(steps);

    const ellipticalSummary = analyzeOrbitConservation(ellipticalOrbit, ellipticalInit, mu, dt)!;
    expect(ellipticalSummary.orbitType).toBe('elliptical');
    expect(ellipticalSummary.eccentricity).toBeCloseTo(0.44, 6);
    expect(ellipticalSummary.maxEnergyRelativeError).toBeLessThan(5e-4);
    expect(ellipticalSummary.maxAngularMomentumRelativeError).toBeLessThan(1e-11);
    expect(ellipticalSummary.maxSweptAreaRelativeError).toBeLessThan(1e-11);
    // 遠日點與近日點距離比 (1+e)/(1-e) = 1.44/0.56 ≈ 2.5714，且能量不發散
    expect(ellipticalSummary.maxRadius / ellipticalSummary.minRadius).toBeGreaterThan(2.5);

    // 克卜勒第二定律等時掃過等面積：比較「近日點附近 50 步」與「遠日點附近 50 步」總掃過面積
    let minRIndex = 0;
    let maxRIndex = 0;
    for (let i = 1; i < ellipticalOrbit.length; i++) {
      if (ellipticalOrbit[i].radius < ellipticalOrbit[minRIndex].radius) minRIndex = i;
      if (ellipticalOrbit[i].radius > ellipticalOrbit[maxRIndex].radius) maxRIndex = i;
    }
    const windowSteps = 50;
    const periStart = Math.max(0, Math.min(steps - windowSteps, minRIndex - 25));
    const apoStart = Math.max(0, Math.min(steps - windowSteps, maxRIndex - 25));
    const periArea = ellipticalOrbit
      .slice(periStart, periStart + windowSteps)
      .reduce((acc, s) => acc + s.sweptAreaDelta, 0);
    const apoArea = ellipticalOrbit
      .slice(apoStart, apoStart + windowSteps)
      .reduce((acc, s) => acc + s.sweptAreaDelta, 0);
    const expectedWindowArea =
      windowSteps * 0.5 * Math.abs(ellipticalSummary.initialSpecificAngularMomentum) * dt;
    expect(Math.abs(periArea - expectedWindowArea) / expectedWindowArea).toBeLessThan(1e-11);
    expect(Math.abs(apoArea - expectedWindowArea) / expectedWindowArea).toBeLessThan(1e-11);
    expect(Math.abs(periArea - apoArea) / expectedWindowArea).toBeLessThan(1e-11);
    // 速度在近日點與遠日點明顯不同，驗證等面積並非等速率造成
    expect(ellipticalOrbit[minRIndex].speed / ellipticalOrbit[maxRIndex].speed).toBeGreaterThan(2.5);

    // 3. Velocity Verlet 時間反演對稱性驗證：正演 200 步再將速度反向積分 200 步應精準回到起點
    const accel = (pos: { x: number; y: number }) => {
      const r2 = pos.x * pos.x + pos.y * pos.y;
      const r = Math.sqrt(r2);
      const factor = -mu / (r2 * r);
      return { x: factor * pos.x, y: factor * pos.y };
    };
    let forward = ellipticalInit;
    for (let i = 0; i < 200; i++) {
      forward = stepVelocityVerlet2D(forward, dt, accel);
    }
    let backward = {
      position: forward.position,
      velocity: { x: -forward.velocity.x, y: -forward.velocity.y },
    };
    for (let i = 0; i < 200; i++) {
      backward = stepVelocityVerlet2D(backward, dt, accel);
    }
    expect(backward.position.x).toBeCloseTo(ellipticalInit.position.x, 10);
    expect(backward.position.y).toBeCloseTo(ellipticalInit.position.y, 10);
    expect(-backward.velocity.x).toBeCloseTo(ellipticalInit.velocity.x, 10);
    expect(-backward.velocity.y).toBeCloseTo(ellipticalInit.velocity.y, 10);
  });

  it('handles extreme mass ratios and static-friction lock boundaries in coupled pulley system', () => {
    const g = 9.8;

    // 極端一：滑車極重 M >> m（質量比 10^9 : 1），加速度趨近 0，繩張力趨近懸掛砝碼重 m*g
    const heavyCart = computeCoupledPulleySystem({
      cartMassKg: 1e6,
      hangingMassKg: 1e-3,
      gravity: g,
    });
    expect(heavyCart.state.kind).toBe('value');
    expect(heavyCart.accelerationMps2).toBeGreaterThan(0);
    expect(heavyCart.accelerationMps2).toBeLessThan(1e-8);
    expect(heavyCart.tensionN).toBeLessThan(1e-3 * g);
    expect(Math.abs(heavyCart.tensionN - 1e-3 * g) / (1e-3 * g)).toBeLessThan(1e-8);
    // 兩隔離體牛頓第二定律一致性：T = M*a 且 m*g - T = m*a
    expect(Math.abs(heavyCart.tensionN - 1e6 * heavyCart.accelerationMps2)).toBeLessThan(1e-14);
    expect(Math.abs(1e-3 * g - heavyCart.tensionN - 1e-3 * heavyCart.accelerationMps2)).toBeLessThan(1e-14);

    // 極端二：懸掛砝碼極重 m >> M（質量比 1 : 10^9），加速度趨近 g，繩張力趨近 M*g（無浮點相消誤差）
    const heavyHanger = computeCoupledPulleySystem({
      cartMassKg: 1e-6,
      hangingMassKg: 1e3,
      gravity: g,
    });
    expect(heavyHanger.state.kind).toBe('value');
    expect(heavyHanger.accelerationMps2).toBeLessThan(g);
    expect(Math.abs(heavyHanger.accelerationMps2 - g) / g).toBeLessThan(1e-8);
    expect(heavyHanger.tensionN).toBeGreaterThan(0);
    expect(Math.abs(heavyHanger.tensionN - 1e-6 * g) / (1e-6 * g)).toBeLessThan(1e-8);
    expect(Math.abs(heavyHanger.tensionN - 1e-6 * heavyHanger.accelerationMps2)).toBeLessThan(1e-14);

    // 極端三：含桌面摩擦力時 T - f = M*a，且驅動力 <= 摩擦力時鎖定靜止
    const withFriction = computeCoupledPulleySystem({
      cartMassKg: 1e-6,
      hangingMassKg: 1e3,
      frictionForceN: 25,
      gravity: g,
    });
    const expectedAccel = (1e3 * g - 25) / (1e3 + 1e-6);
    expect(withFriction.accelerationMps2).toBeCloseTo(expectedAccel, 12);
    expect(withFriction.tensionN - 25).toBeCloseTo(1e-6 * withFriction.accelerationMps2, 12);

    const locked = computeCoupledPulleySystem({
      cartMassKg: 2,
      hangingMassKg: 0.5,
      frictionForceN: 4.9, // 剛好等於 m*g = 4.9 N
      gravity: g,
    });
    expect(locked.accelerationMps2).toBe(0);
    expect(locked.tensionN).toBeCloseTo(4.9, 10);

    // 物理不成立邊界：零質量、負質量或負摩擦力
    expect(computeCoupledPulleySystem({ cartMassKg: 0, hangingMassKg: 1 }).state.kind).toBe('invalid');
    expect(computeCoupledPulleySystem({ cartMassKg: 1, hangingMassKg: -0.5 }).state.kind).toBe('invalid');
    expect(computeCoupledPulleySystem({ cartMassKg: 1, hangingMassKg: 1, frictionForceN: -1 }).state.kind).toBe('invalid');
  });
});
