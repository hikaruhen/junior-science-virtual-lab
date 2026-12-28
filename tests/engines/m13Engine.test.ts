import { describe, expect, it } from 'vitest';
import {
  M13_CUT_TARGET_PRESETS,
  M13_ORBIT_PRESETS,
  classifyGravityOrbit,
  computeCosmicVelocities,
  computeIdealTangentCutAngleDeg,
  computeRubberStopperExperiment,
  evaluateTangentTargetHit,
  evaluateUniversalGravitationPair,
  sampleStringCutTrajectory,
  sampleUniformCircularMotionState,
  simulateGravityOrbit,
  stepRubberStopperDynamics,
} from '../../src/modules/M13_CircularMotionGravity/m13Engine';

describe('m13Engine: 等速率圓周運動與剪斷細繩切線飛出', () => {
  it('enforces orthogonality v · ac = 0 across all quadrants and both rotation directions', () => {
    const angles = [0, 37, 90, 135, 180, 212, 270, 330];
    for (const direction of ['ccw', 'cw'] as const) {
      for (const initialAngleDeg of angles) {
        const sample = sampleUniformCircularMotionState({
          massKg: 0.8,
          radiusM: 1.5,
          speedMps: 3.0,
          initialAngleDeg,
          timeS: 0,
          direction,
        });
        expect(sample.isValid).toBe(true);
        expect(sample.isOrthogonal).toBe(true);
        expect(Math.abs(sample.velocityDotAccel)).toBeLessThan(1e-11);
        expect(Math.abs(sample.velocityDotRadius)).toBeLessThan(1e-11);
        // Fc = m * v² / r = 0.8 * 9 / 1.5 = 4.8 N
        expect(sample.centripetalForceN).toBeCloseTo(4.8, 10);
        expect(sample.centripetalAccelMps2).toBeCloseTo(6.0, 10);
        expect(sample.angleState.kind).toBe('value');
      }
    }

    // 速率加倍時，向心力變為 4 倍；速率為 0 時為可觀察零值
    const doubleSpeed = sampleUniformCircularMotionState({
      massKg: 0.8,
      radiusM: 1.5,
      speedMps: 6.0,
    });
    expect(doubleSpeed.centripetalForceN).toBeCloseTo(19.2, 10);

    const zeroSpeed = sampleUniformCircularMotionState({
      massKg: 0.8,
      radiusM: 1.5,
      speedMps: 0,
    });
    expect(zeroSpeed.isValid).toBe(true);
    expect(zeroSpeed.centripetalForceState.kind).toBe('value');
    if (zeroSpeed.centripetalForceState.kind === 'value') {
      expect(zeroSpeed.centripetalForceState.value).toBe(0);
    }
    expect(zeroSpeed.angleState.kind).toBe('unmodeled');
  });

  it('transitions to constant-velocity straight tangent flight after string cut with Fc = 0', () => {
    const massKg = 0.5;
    const radiusM = 1.2;
    const speedMps = 3.6;
    const cutTimeS = 0.5;

    const beforeCut = sampleStringCutTrajectory({
      massKg,
      radiusM,
      speedMps,
      initialAngleDeg: 15,
      direction: 'ccw',
      cutTimeS,
      timeS: 0.3,
    });
    expect(beforeCut.phase).toBe('circular');
    expect(beforeCut.isCut).toBe(false);
    expect(beforeCut.centripetalForceMagnitudeN).toBeCloseTo((0.5 * 3.6 * 3.6) / 1.2, 10);

    const atCut = sampleStringCutTrajectory({
      massKg,
      radiusM,
      speedMps,
      initialAngleDeg: 15,
      direction: 'ccw',
      cutTimeS,
      timeS: cutTimeS,
    });
    expect(atCut.phase).toBe('tangent_flight');
    expect(atCut.isCut).toBe(true);

    const t1 = cutTimeS + 0.4;
    const t2 = cutTimeS + 1.1;
    const after1 = sampleStringCutTrajectory({
      massKg,
      radiusM,
      speedMps,
      initialAngleDeg: 15,
      direction: 'ccw',
      cutTimeS,
      timeS: t1,
    });
    const after2 = sampleStringCutTrajectory({
      massKg,
      radiusM,
      speedMps,
      initialAngleDeg: 15,
      direction: 'ccw',
      cutTimeS,
      timeS: t2,
    });

    for (const s of [after1, after2]) {
      expect(s.phase).toBe('tangent_flight');
      expect(s.isCut).toBe(true);
      expect(s.centripetalForceMagnitudeN).toBe(0);
      expect(s.centripetalForceState.kind).toBe('value');
      if (s.centripetalForceState.kind === 'value') {
        expect(s.centripetalForceState.value).toBe(0);
      }
      // 速率與切線速度向量完全維持剪斷瞬間之值
      expect(s.speedMps).toBeCloseTo(speedMps, 12);
      expect(s.velocityMps.x).toBeCloseTo(atCut.cutVelocityMps!.x, 12);
      expect(s.velocityMps.y).toBeCloseTo(atCut.cutVelocityMps!.y, 12);
      // 嚴格符合 r(t) = r_cut + v_cut * (t - t_cut)
      const dt = s.timeS - cutTimeS;
      expect(s.positionM.x).toBeCloseTo(atCut.cutPositionM!.x + atCut.cutVelocityMps!.x * dt, 12);
      expect(s.positionM.y).toBeCloseTo(atCut.cutPositionM!.y + atCut.cutVelocityMps!.y * dt, 12);
      // 半徑距成長符合畢氏定理 sqrt(r² + (v*dt)²)，且不等於沿半徑往外飛的迷思位置
      expect(s.radialDistanceM).toBeCloseTo(Math.hypot(radiusM, speedMps * dt), 10);
      const mythDiff = Math.hypot(
        s.positionM.x - s.radialMythPositionM!.x,
        s.positionM.y - s.radialMythPositionM!.y,
      );
      expect(mythDiff).toBeGreaterThan(1.0);
    }
  });

  it('hits external tangent target accurately at ideal cut angle in both CCW and CW directions', () => {
    const radiusM = 1.3;
    for (const direction of ['ccw', 'cw'] as const) {
      for (const preset of M13_CUT_TARGET_PRESETS) {
        const idealAngle = computeIdealTangentCutAngleDeg({
          radiusM,
          targetCenterM: preset.centerM,
          direction,
        });
        expect(idealAngle).not.toBeNull();

        const hit = evaluateTangentTargetHit({
          radiusM,
          cutAngleDeg: idealAngle!,
          targetCenterM: preset.centerM,
          targetRadiusM: preset.radiusM,
          direction,
          speedMps: 2.6,
        });
        expect(hit.isValid).toBe(true);
        expect(hit.isHit).toBe(true);
        expect(hit.minDistanceM).toBeLessThan(1e-9);
        expect(hit.forwardDistanceM).toBeGreaterThan(0);
        expect(hit.timeToClosestS).toBeGreaterThan(0);

        const miss = evaluateTangentTargetHit({
          radiusM,
          cutAngleDeg: idealAngle! + 35,
          targetCenterM: preset.centerM,
          targetRadiusM: preset.radiusM,
          direction,
          speedMps: 2.6,
        });
        expect(miss.isValid).toBe(true);
        expect(miss.isHit).toBe(false);
        expect(miss.minDistanceM).toBeGreaterThan(preset.radiusM);
      }
    }
  });
});

describe('m13Engine: 手搖橡皮塞玻璃管向心力實驗', () => {
  it('scales equilibrium frequency by 2x when hanging mass is 4x and by 0.5x when radius or stopper mass is 4x', () => {
    const base = computeRubberStopperExperiment({
      stopperMassKg: 0.02,
      hangingMassKg: 0.05,
      radiusM: 0.4,
      driveFrequencyHz: 1.25,
    });
    expect(base.isValid).toBe(true);
    const fBase = base.equilibriumFrequencyHz!;
    const tBase = base.equilibriumPeriodS!;
    expect(fBase).toBeCloseTo(Math.sqrt((0.05 * 9.8) / (0.02 * 0.4)) / (2 * Math.PI), 12);

    // 砝碼增為 4 倍 -> 穩定頻率精確變為 2 倍，週期減半
    const fourWeights = computeRubberStopperExperiment({
      stopperMassKg: 0.02,
      hangingMassKg: 0.2,
      radiusM: 0.4,
      driveFrequencyHz: fBase * 2,
    });
    expect(fourWeights.equilibriumFrequencyHz! / fBase).toBeCloseTo(2.0, 12);
    expect(fourWeights.equilibriumPeriodS! / tBase).toBeCloseTo(0.5, 12);
    expect(fourWeights.isBalanced).toBe(true);
    expect(fourWeights.requiredCentripetalForceN!).toBeCloseTo(fourWeights.hangingWeightForceN!, 10);

    // 半徑增為 4 倍 -> 穩定頻率變為 0.5 倍
    const fourRadius = computeRubberStopperExperiment({
      stopperMassKg: 0.02,
      hangingMassKg: 0.05,
      radiusM: 1.6,
      driveFrequencyHz: fBase * 0.5,
    });
    expect(fourRadius.equilibriumFrequencyHz! / fBase).toBeCloseTo(0.5, 12);

    // 橡皮塞質量增為 4 倍 -> 穩定頻率變為 0.5 倍
    const fourStopper = computeRubberStopperExperiment({
      stopperMassKg: 0.08,
      hangingMassKg: 0.05,
      radiusM: 0.4,
      driveFrequencyHz: fBase * 0.5,
    });
    expect(fourStopper.equilibriumFrequencyHz! / fBase).toBeCloseTo(0.5, 12);
  });

  it('detects sliding_out, retracting, balanced, and stopped clip motion accurately', () => {
    const probe = computeRubberStopperExperiment({
      stopperMassKg: 0.02,
      hangingMassKg: 0.05,
      radiusM: 0.4,
      driveFrequencyHz: 1.0,
    });
    const fEq = probe.equilibriumFrequencyHz!;

    const tooFast = computeRubberStopperExperiment({
      stopperMassKg: 0.02,
      hangingMassKg: 0.05,
      radiusM: 0.4,
      driveFrequencyHz: fEq + 0.5,
    });
    expect(tooFast.clipStatus).toBe('sliding_out');
    expect(tooFast.clipDirection).toBe(1);
    expect(tooFast.isBalanced).toBe(false);
    const fastStep = stepRubberStopperDynamics({
      stopperMassKg: 0.02,
      hangingMassKg: 0.05,
      radiusM: 0.4,
      driveFrequencyHz: fEq + 0.5,
      currentRadiusM: 0.4,
      dt: 0.2,
    });
    expect(fastStep.nextRadiusM).toBeGreaterThan(0.4);
    expect(fastStep.clipOffsetM).toBeGreaterThan(0);

    const tooSlow = computeRubberStopperExperiment({
      stopperMassKg: 0.02,
      hangingMassKg: 0.05,
      radiusM: 0.4,
      driveFrequencyHz: fEq - 0.5,
    });
    expect(tooSlow.clipStatus).toBe('retracting');
    expect(tooSlow.clipDirection).toBe(-1);
    expect(tooSlow.isBalanced).toBe(false);
    const slowStep = stepRubberStopperDynamics({
      stopperMassKg: 0.02,
      hangingMassKg: 0.05,
      radiusM: 0.4,
      driveFrequencyHz: fEq - 0.5,
      currentRadiusM: 0.4,
      dt: 0.2,
    });
    expect(slowStep.nextRadiusM).toBeLessThan(0.4);
    expect(slowStep.clipOffsetM).toBeLessThan(0);

    const balanced = computeRubberStopperExperiment({
      stopperMassKg: 0.02,
      hangingMassKg: 0.05,
      radiusM: 0.4,
      driveFrequencyHz: fEq,
    });
    expect(balanced.clipStatus).toBe('balanced');
    expect(balanced.clipDirection).toBe(0);
    expect(balanced.isBalanced).toBe(true);

    const stopped = computeRubberStopperExperiment({
      stopperMassKg: 0.02,
      hangingMassKg: 0.05,
      radiusM: 0.4,
      driveFrequencyHz: 0,
    });
    expect(stopped.clipStatus).toBe('stopped');
    expect(stopped.requiredCentripetalForceN).toBe(0);
  });
});

describe('m13Engine: 萬有引力與克卜勒軌道輔助函式', () => {
  it('verifies inverse-square law (double distance -> 1/4 force) and action-reaction symmetry', () => {
    const r0 = 6.4e6;
    const f1 = evaluateUniversalGravitationPair({
      m1Kg: 5.97e24,
      m2Kg: 1000,
      distanceM: r0,
      referenceDistanceM: r0,
    });
    const f2 = evaluateUniversalGravitationPair({
      m1Kg: 5.97e24,
      m2Kg: 1000,
      distanceM: 2 * r0,
      referenceDistanceM: r0,
    });
    expect(f1.isValid).toBe(true);
    expect(f2.isValid).toBe(true);
    expect(f1.inverseSquareFactor).toBeCloseTo(1, 12);
    expect(f2.inverseSquareFactor).toBeCloseTo(0.25, 12);
    expect(f2.forceN! / f1.forceN!).toBeCloseTo(0.25, 12);
    expect(f1.forceOnM1AlongAxisN).toBe(-f1.forceOnM2AlongAxisN!);
  });

  it('classifies and simulates crash, circular, elliptical, and escape orbits with Kepler area conservation', () => {
    const mu = 4 * Math.PI * Math.PI;
    const initialRadius = 1.0;
    const centralBodyRadius = 0.35;
    const cosmic = computeCosmicVelocities({ mu, radiusM: initialRadius });
    expect(cosmic.isValid).toBe(true);
    expect(cosmic.firstCosmicSpeed!).toBeCloseTo(2 * Math.PI, 12);
    expect(cosmic.secondCosmicSpeed!).toBeCloseTo(2 * Math.PI * Math.SQRT2, 12);

    const v1 = cosmic.firstCosmicSpeed!;
    const dt = 0.002;
    const steps = 600;

    const crashSim = simulateGravityOrbit({
      mu,
      initialRadius,
      tangentialSpeed: M13_ORBIT_PRESETS[0].speedFactorOfFirstCosmic * v1,
      centralBodyRadius,
      dt,
      steps,
    });
    expect(crashSim.isValid).toBe(true);
    expect(crashSim.orbitRegime).toBe('crash');
    expect(crashSim.crashed).toBe(true);
    expect(crashSim.impactTime).toBeGreaterThan(0);

    const circularSim = simulateGravityOrbit({
      mu,
      initialRadius,
      tangentialSpeed: M13_ORBIT_PRESETS[1].speedFactorOfFirstCosmic * v1,
      centralBodyRadius,
      dt,
      steps,
    });
    expect(circularSim.isValid).toBe(true);
    expect(circularSim.orbitRegime).toBe('circular');
    expect(circularSim.crashed).toBe(false);
    expect(circularSim.conservation?.orbitType).toBe('circular');
    expect(circularSim.conservation?.eccentricity).toBeLessThan(1e-6);
    expect(circularSim.conservation?.maxEnergyRelativeError).toBeLessThan(1e-4);

    const ellipticalSim = simulateGravityOrbit({
      mu,
      initialRadius,
      tangentialSpeed: M13_ORBIT_PRESETS[2].speedFactorOfFirstCosmic * v1,
      centralBodyRadius,
      dt,
      steps: 1200,
    });
    expect(ellipticalSim.isValid).toBe(true);
    expect(ellipticalSim.orbitRegime).toBe('elliptical');
    expect(ellipticalSim.crashed).toBe(false);
    expect(ellipticalSim.conservation?.orbitType).toBe('elliptical');
    expect(ellipticalSim.conservation?.eccentricity).toBeCloseTo(0.44, 6);
    expect(ellipticalSim.sweptAreaComparison).not.toBeNull();
    expect(ellipticalSim.sweptAreaComparison!.relativeDiff).toBeLessThan(1e-9);

    const escapeSim = simulateGravityOrbit({
      mu,
      initialRadius,
      tangentialSpeed: M13_ORBIT_PRESETS[3].speedFactorOfFirstCosmic * v1,
      centralBodyRadius,
      dt,
      steps,
    });
    expect(escapeSim.isValid).toBe(true);
    expect(escapeSim.orbitRegime).toBe('escape');
    expect(escapeSim.crashed).toBe(false);
    expect(escapeSim.conservation?.orbitType).toBe('escape');
    const lastStep = escapeSim.telemetry[escapeSim.telemetry.length - 1];
    expect(lastStep.radius).toBeGreaterThan(initialRadius * 2);
  });
});

describe('m13Engine: 非法邊界輸入檢查 (invalid)', () => {
  it('returns invalid PhysicalState for negative mass, zero radius, negative time/frequency, and bad orbit geometry', () => {
    const badMass = sampleUniformCircularMotionState({
      massKg: -0.5,
      radiusM: 1,
      speedMps: 2,
    });
    expect(badMass.isValid).toBe(false);
    expect(badMass.centripetalForceState.kind).toBe('invalid');

    const zeroRadius = sampleStringCutTrajectory({
      massKg: 1,
      radiusM: 0,
      speedMps: 2,
      cutTimeS: null,
      timeS: 0,
    });
    expect(zeroRadius.isValid).toBe(false);
    expect(zeroRadius.phase).toBe('invalid');
    expect(zeroRadius.centripetalForceState.kind).toBe('invalid');

    const badCutTime = sampleStringCutTrajectory({
      massKg: 1,
      radiusM: 1,
      speedMps: 2,
      cutTimeS: -0.1,
      timeS: 0.2,
    });
    expect(badCutTime.isValid).toBe(false);
    expect(badCutTime.centripetalForceState.kind).toBe('invalid');

    const targetInsideCircle = evaluateTangentTargetHit({
      radiusM: 2.0,
      cutAngleDeg: 0,
      targetCenterM: { x: 1.0, y: 0.5 },
      targetRadiusM: 0.3,
    });
    expect(targetInsideCircle.isValid).toBe(false);

    const badStopper = computeRubberStopperExperiment({
      stopperMassKg: 0,
      hangingMassKg: 0.05,
      radiusM: 0.4,
      driveFrequencyHz: 1,
    });
    expect(badStopper.isValid).toBe(false);
    expect(badStopper.clipStatus).toBe('invalid');
    expect(badStopper.equilibriumFreqState.kind).toBe('invalid');

    const badStopperNegFreq = computeRubberStopperExperiment({
      stopperMassKg: 0.02,
      hangingMassKg: 0.05,
      radiusM: 0,
      driveFrequencyHz: -1,
    });
    expect(badStopperNegFreq.isValid).toBe(false);
    expect(badStopperNegFreq.requiredForceState.kind).toBe('invalid');

    const badGravity = evaluateUniversalGravitationPair({
      m1Kg: -10,
      m2Kg: 10,
      distanceM: 0,
    });
    expect(badGravity.isValid).toBe(false);
    expect(badGravity.forceState.kind).toBe('invalid');

    const badClassify = classifyGravityOrbit({
      mu: 10,
      initialRadius: 1,
      tangentialSpeed: 2,
      centralBodyRadius: 1.2,
    });
    expect(badClassify.isValid).toBe(false);

    const badOrbit = simulateGravityOrbit({
      mu: -5,
      initialRadius: 1,
      tangentialSpeed: 2,
      dt: 0.01,
      steps: 10,
    });
    expect(badOrbit.isValid).toBe(false);
    expect(badOrbit.state.kind).toBe('invalid');
  });
});
