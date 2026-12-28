import { describe, expect, it } from 'vitest';
import {
  ABSOLUTE_ZERO_C,
  BASE_KE_AT_REF_TEMP,
  celsiusToKelvin,
  computeExpectedMeanKineticEnergy,
  computeSolubilityPer100gWater,
  computeSystemConservationMetrics,
  computeTemperatureSpeedScale,
  createParticleSystem,
  evaluateCollisionEffectiveness,
  evaluateDissolutionEquilibrium,
  resolveParticlePairElasticCollision,
  resolveWallCollision,
  setParticleSystemTemperature,
  stepParticleSystem,
  verifyElectroneutrality,
  type Particle,
} from '../../src/engines/particleEngine';

describe('particleEngine: 2D 彈性碰撞動量與總動能守恆', () => {
  it('strictly conserves linear momentum and total kinetic energy in 2D oblique unequal-mass collisions', () => {
    const a: Particle = {
      id: 'a',
      species: 'gas_a',
      x: 50,
      y: 50,
      vx: 60,
      vy: 25,
      radius: 8,
      mass: 3,
      charge: 0,
    };
    const b: Particle = {
      id: 'b',
      species: 'gas_b',
      x: 61,
      y: 56,
      vx: -35,
      vy: -15,
      radius: 6,
      mass: 1.5,
      charge: 0,
    };

    const before = computeSystemConservationMetrics([a, b]);
    const result = resolveParticlePairElasticCollision(a, b, 1);
    expect(result.collided).toBe(true);

    const after = computeSystemConservationMetrics([result.nextA, result.nextB]);

    // 動量守恆 (px, py)
    expect(after.totalMomentum.x).toBeCloseTo(before.totalMomentum.x, 9);
    expect(after.totalMomentum.y).toBeCloseTo(before.totalMomentum.y, 9);
    // 總動能守恆
    expect(after.totalKineticEnergy).toBeCloseTo(before.totalKineticEnergy, 9);
    // 碰撞後不再重疊
    const separation = Math.hypot(
      result.nextB.x - result.nextA.x,
      result.nextB.y - result.nextA.y,
    );
    expect(separation).toBeGreaterThanOrEqual(a.radius + b.radius - 1e-9);
  });

  it('conserves kinetic energy across rectangular and circular wall reflections and long multi-particle runs', () => {
    // 矩形邊界反彈
    const rectParticle: Particle = {
      id: 'w1',
      species: 'gas_a',
      x: 2,
      y: 40,
      vx: -50,
      vy: 30,
      radius: 5,
      mass: 2,
      charge: 0,
    };
    const bouncedRect = resolveWallCollision(rectParticle, {
      shape: 'rect',
      width: 100,
      height: 100,
    });
    expect(bouncedRect.x).toBe(5);
    expect(bouncedRect.vx).toBe(50);
    expect(bouncedRect.vy).toBe(30);

    // 圓形放大鏡邊界反彈（維持速率不變）
    const circleParticle: Particle = {
      id: 'w2',
      species: 'gas_a',
      x: 205,
      y: 120,
      vx: 40,
      vy: 30,
      radius: 5,
      mass: 1,
      charge: 0,
    };
    const bouncedCircle = resolveWallCollision(circleParticle, {
      shape: 'circle',
      cx: 120,
      cy: 120,
      radius: 80,
    });
    expect(Math.hypot(bouncedCircle.vx, bouncedCircle.vy)).toBeCloseTo(50, 9);
    expect(bouncedCircle.vx).toBeCloseTo(-40, 9);
    expect(bouncedCircle.vy).toBeCloseTo(30, 9);

    // 24 顆粒子多步模擬總動能嚴格守恆
    let sim = createParticleSystem({
      mode: 'thermal',
      temperatureC: 25,
      bounds: { shape: 'rect', width: 220, height: 220 },
      seed: 12345,
    });
    const initialKE = sim.metrics.totalKineticEnergy;
    expect(initialKE).toBeGreaterThan(0);

    for (let i = 0; i < 240; i++) {
      sim = stepParticleSystem(sim, 1 / 60);
    }

    expect(sim.metrics.totalKineticEnergy).toBeCloseTo(initialKE, 6);
  });
});

describe('particleEngine: 溫度驅動動能與速率平方正比、絕對零度邊界', () => {
  it('scales v_rms^2 and mean kinetic energy strictly proportional to Kelvin temperature', () => {
    const simCold = createParticleSystem({ mode: 'thermal', temperatureC: 0, seed: 77 });
    // 0°C = 273.15 K; 273.15°C = 546.30 K (Kelvin 溫度恰好加倍)
    const simDoubleK = setParticleSystemTemperature(simCold, 273.15);

    const kCold = celsiusToKelvin(0);
    const kDouble = celsiusToKelvin(273.15);
    expect(kCold.kind).toBe('value');
    expect(kDouble.kind).toBe('value');
    if (kCold.kind === 'value' && kDouble.kind === 'value') {
      expect(kDouble.value / kCold.value).toBeCloseTo(2, 6);
    }

    // 速率平方比值與平均動能比值皆精確等於絕對溫度比值 2.0
    const speedSqRatio =
      (simDoubleK.metrics.rmsSpeed * simDoubleK.metrics.rmsSpeed) /
      (simCold.metrics.rmsSpeed * simCold.metrics.rmsSpeed);
    expect(speedSqRatio).toBeCloseTo(2, 6);
    expect(
      simDoubleK.metrics.meanKineticEnergy / simCold.metrics.meanKineticEnergy,
    ).toBeCloseTo(2, 6);

    const scaleState = computeTemperatureSpeedScale(273.15, 0);
    expect(scaleState.kind).toBe('value');
    if (scaleState.kind === 'value') {
      expect(scaleState.value).toBeCloseTo(Math.SQRT2, 4);
    }
  });

  it('handles absolute zero (-273.15°C) as valid zero energy and rejects below absolute zero as invalid', () => {
    const atAbsZero = celsiusToKelvin(ABSOLUTE_ZERO_C);
    expect(atAbsZero.kind).toBe('value');
    if (atAbsZero.kind === 'value') {
      expect(atAbsZero.value).toBe(0);
    }

    let sim = createParticleSystem({ mode: 'thermal', temperatureC: 25, seed: 99 });
    sim = setParticleSystemTemperature(sim, ABSOLUTE_ZERO_C);
    expect(sim.validityState.kind).toBe('value');
    expect(sim.metrics.rmsSpeed).toBe(0);
    expect(sim.metrics.meanKineticEnergy).toBe(0);
    expect(sim.metrics.normalizedKineticIndex).toBe(0);

    // 從絕對零度回溫至 25°C 必須恢復正常熱運動速率
    const reheated = setParticleSystemTemperature(sim, 25);
    expect(reheated.validityState.kind).toBe('value');
    const expectedKE = computeExpectedMeanKineticEnergy(25);
    expect(expectedKE.kind).toBe('value');
    if (expectedKE.kind === 'value') {
      expect(reheated.metrics.meanKineticEnergy).toBeCloseTo(expectedKE.value, 5);
    }

    // 低於絕對零度回傳 physicalInvalid
    expect(celsiusToKelvin(-273.16).kind).toBe('invalid');
    expect(celsiusToKelvin(-300).kind).toBe('invalid');
    expect(celsiusToKelvin(Number.NaN).kind).toBe('invalid');

    const invalidSim = createParticleSystem({ mode: 'thermal', temperatureC: -280 });
    expect(invalidSim.validityState.kind).toBe('invalid');
    const afterStepInvalid = stepParticleSystem(invalidSim, 0.1);
    expect(afterStepInvalid.stepCount).toBe(0);
  });
});

describe('particleEngine: 布朗運動、溶解平衡、離子電中性與活化能判定', () => {
  it('produces stochastic Brownian displacement of a heavy pollen grain driven by solvent impacts', () => {
    let sim = createParticleSystem({ mode: 'brownian', temperatureC: 25, seed: 55 });
    const initialKE = sim.metrics.totalKineticEnergy;
    const pollenStart = sim.particles.find((p) => p.species === 'pollen')!;
    expect(pollenStart.vx).toBe(0);
    expect(pollenStart.vy).toBe(0);

    for (let i = 0; i < 180; i++) {
      sim = stepParticleSystem(sim, 1 / 60);
    }

    expect(sim.metrics.totalKineticEnergy).toBeCloseTo(initialKE, 6);
    expect(sim.metrics.brownianDisplacement).toBeGreaterThan(0);
    expect(sim.brownianTrail.length).toBeGreaterThan(1);
  });

  it('models temperature-dependent solubility and dynamic dissolution vs precipitation rates', () => {
    const kno3Cold = computeSolubilityPer100gWater('KNO3', 20);
    const kno3Hot = computeSolubilityPer100gWater('KNO3', 80);
    expect(kno3Cold.kind).toBe('value');
    expect(kno3Hot.kind).toBe('value');
    if (kno3Cold.kind === 'value' && kno3Hot.kind === 'value') {
      expect(kno3Hot.value).toBeGreaterThan(kno3Cold.value * 4);
    }

    // 未飽和時溶解速率 > 結晶速率
    const unsat = evaluateDissolutionEquilibrium({
      soluteId: 'KNO3',
      temperatureC: 60,
      addedSoluteGrams: 40,
      waterMassGrams: 100,
    });
    expect(unsat.status).toBe('unsaturated');
    expect(unsat.dissolutionRate).toBeGreaterThan(unsat.precipitationRate);
    expect(unsat.precipitateGrams).toBe(0);

    // 飽和共存時溶解速率 == 結晶速率 > 0（動態平衡）
    const sat = evaluateDissolutionEquilibrium({
      soluteId: 'KNO3',
      temperatureC: 20,
      addedSoluteGrams: 60,
      waterMassGrams: 100,
    });
    expect(sat.status).toBe('saturated_equilibrium');
    expect(sat.dissolutionRate).toBeGreaterThan(0);
    expect(sat.dissolutionRate).toBeCloseTo(sat.precipitationRate, 9);
    expect(sat.precipitateGrams).toBeGreaterThan(20);

    // 升溫在微觀粒子系統中會提高飽和容量與溶質溶解數
    let sim = createParticleSystem({
      mode: 'dissolution',
      soluteId: 'KNO3',
      temperatureC: 20,
      seed: 101,
    });
    const capCold = sim.metrics.saturationCapacity;
    sim = setParticleSystemTemperature(sim, 95);
    expect(sim.metrics.saturationCapacity).toBeGreaterThan(capCold);
    for (let i = 0; i < 120; i++) {
      sim = stepParticleSystem(sim, 0.05);
    }
    expect(sim.metrics.dissolvedCount).toBeGreaterThan(capCold);
  });

  it('maintains strict electroneutrality in ion dissociation for both 1:1 (NaCl) and 1:2 (CaCl2) electrolytes', () => {
    const nacl = createParticleSystem({
      mode: 'dissociation',
      electrolyteId: 'NaCl',
      temperatureC: 25,
      seed: 33,
    });
    expect(nacl.metrics.cationCount).toBe(nacl.metrics.anionCount);
    expect(nacl.metrics.netCharge).toBe(0);
    expect(nacl.metrics.isElectricallyNeutral).toBe(true);

    let cacl2 = createParticleSystem({
      mode: 'dissociation',
      electrolyteId: 'CaCl2',
      temperatureC: 40,
      seed: 44,
    });
    // Ca2+ 與 Cl- 粒子數呈 1:2，但正負總電荷和嚴格為 0
    expect(cacl2.metrics.anionCount).toBe(cacl2.metrics.cationCount * 2);
    expect(cacl2.metrics.totalPositiveCharge).toBe(12);
    expect(cacl2.metrics.totalNegativeCharge).toBe(-12);
    expect(cacl2.metrics.netCharge).toBe(0);
    expect(cacl2.metrics.isElectricallyNeutral).toBe(true);

    for (let i = 0; i < 150; i++) {
      cacl2 = stepParticleSystem(cacl2, 1 / 60);
    }
    const report = verifyElectroneutrality(cacl2.particles);
    expect(report.isElectricallyNeutral).toBe(true);
    expect(report.netCharge).toBe(0);
  });

  it('evaluates activation energy threshold and orientation alignment for effective collisions (M08)', () => {
    // 相等質量 mA=mB=2 => 約化質量 mu=1；對撞相對速率 = 10 => 碰撞能 = 0.5*1*100 = 50
    const exactThreshold = evaluateCollisionEffectiveness({
      massA: 2,
      massB: 2,
      velocityA: { x: 6, y: 0 },
      velocityB: { x: -4, y: 0 },
      normal: { x: 1, y: 0 },
      activationEnergy: 50,
      orientationAligned: true,
    });
    expect(exactThreshold.reducedMass).toBeCloseTo(1, 9);
    expect(exactThreshold.collisionEnergy).toBeCloseTo(50, 9);
    expect(exactThreshold.isEffective).toBe(true);

    // 能量略低於活化能門檻 => 無效碰撞
    const belowThreshold = evaluateCollisionEffectiveness({
      massA: 2,
      massB: 2,
      velocityA: { x: 5.9, y: 0 },
      velocityB: { x: -4, y: 0 },
      normal: { x: 1, y: 0 },
      activationEnergy: 50,
      orientationAligned: true,
    });
    expect(belowThreshold.collisionEnergy).toBeLessThan(50);
    expect(belowThreshold.isEffective).toBe(false);

    // 能量足夠但方位角不符 => 仍為無效碰撞
    const badOrientation = evaluateCollisionEffectiveness({
      massA: 2,
      massB: 2,
      velocityA: { x: 12, y: 0 },
      velocityB: { x: -12, y: 0 },
      normal: { x: 1, y: 0 },
      activationEnergy: 50,
      orientationAligned: false,
    });
    expect(badOrientation.collisionEnergy).toBeGreaterThan(50);
    expect(badOrientation.isEffective).toBe(false);

    // 參數不合法回傳 invalid
    expect(
      evaluateCollisionEffectiveness({
        massA: 0,
        massB: 2,
        velocityA: { x: 1, y: 0 },
        velocityB: { x: 0, y: 0 },
        activationEnergy: 10,
      }).state.kind,
    ).toBe('invalid');

    // 反應模擬在相同反應時間內，高溫比低溫產生更多有效碰撞／產物
    let lowTempRx = createParticleSystem({
      mode: 'reaction',
      temperatureC: 0,
      activationEnergy: BASE_KE_AT_REF_TEMP * 1.8,
      seed: 2026,
    });
    let highTempRx = createParticleSystem({
      mode: 'reaction',
      temperatureC: 120,
      activationEnergy: BASE_KE_AT_REF_TEMP * 1.8,
      seed: 2026,
    });
    for (let i = 0; i < 150; i++) {
      lowTempRx = stepParticleSystem(lowTempRx, 1 / 60);
      highTempRx = stepParticleSystem(highTempRx, 1 / 60);
    }
    expect(highTempRx.metrics.effectiveCollisions).toBeGreaterThan(
      lowTempRx.metrics.effectiveCollisions,
    );
    expect(highTempRx.metrics.productCount).toBeGreaterThan(
      lowTempRx.metrics.productCount,
    );
  });
});
