import { describe, expect, it } from 'vitest';
import {
  M11_MOTION_PRESETS,
  STANDARD_GRAVITY_MPS2,
  analyzeManualTrail,
  analyzeMeasuredTickerStrips,
  buildSegmentedMotionPlan,
  buildSegmentedMotionSamples,
  createInitialFreeFallState,
  generateTickerTapeModel,
  sampleSegmentedMotionAtTime,
  simulateFreeFallTrajectory,
  stepFreeFallState,
} from '../../src/modules/M11_LinearMotionKinematics/m11Engine';

describe('m11Engine: 分段折返運動路徑長、位移、平均速率與平均速度', () => {
  it('computes turn-back motion (east 10 m -> west 4 m) and enforces pathLength >= |displacement| and avgSpeed >= |avgVelocity|', () => {
    const plan = buildSegmentedMotionPlan({
      initialPositionM: 0,
      segments: [
        { id: 's1', displacementM: 10, durationS: 4 },
        { id: 's2', displacementM: -4, durationS: 2 },
      ],
    });

    expect(plan.isValid).toBe(true);
    expect(plan.pathLengthM).toBeCloseTo(14, 10);
    expect(plan.netDisplacementM).toBeCloseTo(6, 10);
    expect(plan.finalPositionM).toBeCloseTo(6, 10);
    expect(plan.totalTimeS).toBeCloseTo(6, 10);
    expect(plan.hasTurnBack).toBe(true);
    expect(plan.averageSpeedMps!).toBeCloseTo(14 / 6, 10);
    expect(plan.averageVelocityMps!).toBeCloseTo(1, 10);
    expect(plan.pathLengthM).toBeGreaterThanOrEqual(Math.abs(plan.netDisplacementM));
    expect(plan.averageSpeedMps!).toBeGreaterThanOrEqual(Math.abs(plan.averageVelocityMps!));

    // 每個取樣時刻皆維持三角不等式且 t=0 時平均速率為條件不足暫停而非偽造 0
    const atZero = sampleSegmentedMotionAtTime(plan, 0)!;
    expect(atZero.positionM).toBe(0);
    expect(atZero.cumulativePathLengthM).toBe(0);
    expect(atZero.displacementFromStartM).toBe(0);
    expect(atZero.averageSpeedState.kind).toBe('paused_condition');

    for (const t of [1, 2, 4, 5, 6]) {
      const sample = sampleSegmentedMotionAtTime(plan, t)!;
      expect(sample.cumulativePathLengthM).toBeGreaterThanOrEqual(
        Math.abs(sample.displacementFromStartM) - 1e-12,
      );
      expect(sample.averageSpeedMps!).toBeGreaterThanOrEqual(
        Math.abs(sample.averageVelocityMps!) - 1e-12,
      );
    }

    const at5s = sampleSegmentedMotionAtTime(plan, 5)!;
    expect(at5s.positionM).toBeCloseTo(8, 10);
    expect(at5s.cumulativePathLengthM).toBeCloseTo(12, 10);
    expect(at5s.displacementFromStartM).toBeCloseTo(8, 10);
    expect(at5s.hasTurnedBack).toBe(true);
  });

  it('supports east 6 m -> west 10 m, round-trip zero displacement, and one-way equality', () => {
    const turnNegative = buildSegmentedMotionPlan({
      initialPositionM: 0,
      segments: [
        { id: 's1', displacementM: 6, durationS: 4 },
        { id: 's2', displacementM: -10, durationS: 4 },
      ],
    });
    expect(turnNegative.pathLengthM).toBe(16);
    expect(turnNegative.netDisplacementM).toBe(-4);
    expect(turnNegative.averageSpeedMps).toBeCloseTo(2, 10);
    expect(turnNegative.averageVelocityMps).toBeCloseTo(-0.5, 10);

    const roundTrip = buildSegmentedMotionPlan({
      initialPositionM: 2,
      segments: [
        { id: 's1', displacementM: 8, durationS: 4 },
        { id: 's2', displacementM: -8, durationS: 4 },
      ],
    });
    expect(roundTrip.finalPositionM).toBe(2);
    expect(roundTrip.pathLengthM).toBe(16);
    expect(roundTrip.netDisplacementM).toBe(0);
    expect(roundTrip.averageSpeedMps).toBeCloseTo(2, 10);
    expect(roundTrip.averageVelocityMps).toBe(0);
    expect(roundTrip.netDisplacementState.kind).toBe('value');

    const oneWay = buildSegmentedMotionPlan({
      initialPositionM: M11_MOTION_PRESETS[3].initialPositionM,
      segments: M11_MOTION_PRESETS[3].segments,
    });
    expect(oneWay.hasTurnBack).toBe(false);
    expect(oneWay.pathLengthM).toBeCloseTo(Math.abs(oneWay.netDisplacementM), 10);
    expect(oneWay.averageSpeedMps!).toBeCloseTo(Math.abs(oneWay.averageVelocityMps!), 10);
  });

  it('satisfies origin-shift invariance, east-west mirror symmetry, manual trail analysis, and invalid checks', () => {
    const base = buildSegmentedMotionPlan({
      initialPositionM: 0,
      segments: [
        { id: 'a', displacementM: 10, durationS: 4 },
        { id: 'b', displacementM: -4, durationS: 2 },
      ],
    });
    const shifted = buildSegmentedMotionPlan({
      initialPositionM: -7,
      segments: [
        { id: 'a', displacementM: 10, durationS: 4 },
        { id: 'b', displacementM: -4, durationS: 2 },
      ],
    });
    expect(shifted.pathLengthM).toBeCloseTo(base.pathLengthM, 10);
    expect(shifted.netDisplacementM).toBeCloseTo(base.netDisplacementM, 10);
    expect(shifted.averageSpeedMps!).toBeCloseTo(base.averageSpeedMps!, 10);
    expect(shifted.averageVelocityMps!).toBeCloseTo(base.averageVelocityMps!, 10);

    const mirrored = buildSegmentedMotionPlan({
      initialPositionM: 0,
      segments: [
        { id: 'a', displacementM: -10, durationS: 4 },
        { id: 'b', displacementM: 4, durationS: 2 },
      ],
    });
    expect(mirrored.pathLengthM).toBeCloseTo(base.pathLengthM, 10);
    expect(mirrored.netDisplacementM).toBeCloseTo(-base.netDisplacementM, 10);
    expect(mirrored.averageSpeedMps!).toBeCloseTo(base.averageSpeedMps!, 10);
    expect(mirrored.averageVelocityMps!).toBeCloseTo(-base.averageVelocityMps!, 10);

    // 手動拖曳軌跡分析：0 -> +6 -> -4，總時長 5 s
    const manual = analyzeManualTrail({
      positionsM: [0, 6, -4],
      totalTimeS: 5,
    });
    expect(manual.isValid).toBe(true);
    expect(manual.pathLengthM).toBe(16);
    expect(manual.netDisplacementM).toBe(-4);
    expect(manual.hasTurnedBack).toBe(true);
    expect(manual.turningPositionsM).toEqual([0, 6, -4]);
    expect(manual.averageSpeedMps).toBeCloseTo(3.2, 10);
    expect(manual.averageVelocityMps).toBeCloseTo(-0.8, 10);

    // 三圖連動樣本轉換
    const samples = buildSegmentedMotionSamples(base, 4);
    expect(samples.length).toBeGreaterThan(2);
    expect(samples[samples.length - 1].x).toBeCloseTo(6, 10);

    // 邊界無效狀態
    expect(
      buildSegmentedMotionPlan({ initialPositionM: 0, segments: [] }).pathLengthState.kind,
    ).toBe('paused_condition');
    expect(
      buildSegmentedMotionPlan({
        initialPositionM: 0,
        segments: [{ id: 'bad', displacementM: 5, durationS: 0 }],
      }).pathLengthState.kind,
    ).toBe('invalid');
    expect(analyzeManualTrail({ positionsM: [0, 2], totalTimeS: -1 }).isValid).toBe(false);
  });
});

describe('m11Engine: 打點計時器紙帶生成與 Δx = aT² 驗證', () => {
  it('computes exact T = 1/12 s and Δx = aT² for 60 Hz with every-5-dot sampling', () => {
    const model = generateTickerTapeModel({
      frequencyHz: 60,
      dotsPerInterval: 5,
      initialVelocityMps: 0.24,
      accelerationMps2: 1.44,
      totalIntervals: 5,
    });

    expect(model.isValid).toBe(true);
    expect(model.intervalDurationS).toBeCloseTo(1 / 12, 12);
    expect(model.dots).toHaveLength(26);
    expect(model.selectedPositionsM).toHaveLength(6);
    expect(model.strips).toHaveLength(5);

    // 驗證各段長度 (2.5, 3.5, 4.5, 5.5, 6.5 cm) 與固定階梯差 Δ(Δx) = 1.00 cm
    const expectedCm = [2.5, 3.5, 4.5, 5.5, 6.5];
    model.strips.forEach((strip, idx) => {
      expect(strip.lengthCm).toBeCloseTo(expectedCm[idx], 8);
      if (idx > 0) {
        expect(strip.deltaFromPrevCm!).toBeCloseTo(1.0, 8);
        expect(strip.deltaFromPrevM!).toBeCloseTo(1.44 * Math.pow(1 / 12, 2), 12);
        expect(strip.derivedAccelerationMps2!).toBeCloseTo(1.44, 10);
      }
    });

    expect(model.isConstantStepDifference).toBe(true);
    expect(model.meanDeltaDxM!).toBeCloseTo(1.44 * Math.pow(1 / 12, 2), 12);
    expect(model.meanAccelerationMps2!).toBeCloseTo(1.44, 10);
  });

  it('supports 60 Hz every-1-dot, 50 Hz (1-dot and 5-dot), uniform motion, deceleration, and measured strips', () => {
    // 60 Hz 每 1 點取點
    const sixtyOneDot = generateTickerTapeModel({
      frequencyHz: 60,
      dotsPerInterval: 1,
      initialVelocityMps: 0.3,
      accelerationMps2: 3.6,
      totalIntervals: 5,
    });
    expect(sixtyOneDot.intervalDurationS).toBeCloseTo(1 / 60, 12);
    expect(sixtyOneDot.meanDeltaDxM!).toBeCloseTo(3.6 * Math.pow(1 / 60, 2), 12);
    expect(sixtyOneDot.meanAccelerationMps2!).toBeCloseTo(3.6, 10);

    // 50 Hz 每 5 點取點 -> T = 0.1 s
    const fiftyFiveDot = generateTickerTapeModel({
      frequencyHz: 50,
      dotsPerInterval: 5,
      initialVelocityMps: 0.2,
      accelerationMps2: 2.0,
      totalIntervals: 5,
    });
    expect(fiftyFiveDot.isValid).toBe(true);
    expect(fiftyFiveDot.intervalDurationS).toBeCloseTo(0.1, 12);
    expect(fiftyFiveDot.meanDeltaDxCm!).toBeCloseTo(2.0, 10); // 2.0 * 0.1^2 = 0.02 m = 2 cm
    expect(fiftyFiveDot.meanAccelerationMps2!).toBeCloseTo(2.0, 10);

    // 50 Hz 每 1 點取點 -> T = 0.02 s
    const fiftyOneDot = generateTickerTapeModel({
      frequencyHz: 50,
      dotsPerInterval: 1,
      initialVelocityMps: 0.5,
      accelerationMps2: 2.5,
      totalIntervals: 4,
    });
    expect(fiftyOneDot.intervalDurationS).toBeCloseTo(0.02, 12);
    expect(fiftyOneDot.meanAccelerationMps2!).toBeCloseTo(2.5, 10);

    // 等速度運動 a = 0 -> 等長直方圖
    const uniform = generateTickerTapeModel({
      frequencyHz: 60,
      dotsPerInterval: 5,
      initialVelocityMps: 0.48,
      accelerationMps2: 0,
      totalIntervals: 5,
    });
    expect(uniform.meanDeltaDxCm).toBeCloseTo(0, 12);
    expect(uniform.meanAccelerationMps2).toBeCloseTo(0, 12);
    expect(uniform.accelerationState.kind).toBe('value');

    // 等減速度運動 a < 0
    const decel = generateTickerTapeModel({
      frequencyHz: 60,
      dotsPerInterval: 5,
      initialVelocityMps: 0.9,
      accelerationMps2: -1.44,
      totalIntervals: 5,
    });
    expect(decel.isValid).toBe(true);
    expect(decel.meanDeltaDxCm!).toBeCloseTo(-1.0, 8);
    expect(decel.meanAccelerationMps2!).toBeCloseTo(-1.44, 10);

    // 學生以直尺量測各段長度反推加速度
    const measured = analyzeMeasuredTickerStrips({
      stripLengthsCm: [2.5, 3.5, 4.5, 5.5, 6.5],
      frequencyHz: 60,
      dotsPerInterval: 5,
    });
    expect(measured.isValid).toBe(true);
    expect(measured.meanDeltaDiffCm!).toBeCloseTo(1.0, 10);
    expect(measured.derivedAccelerationMps2!).toBeCloseTo(1.44, 10);
  });

  it('rejects negative/zero frequency and invalid ticker tape inputs', () => {
    const negFreq = generateTickerTapeModel({
      frequencyHz: -60,
      dotsPerInterval: 5,
      initialVelocityMps: 0.2,
      accelerationMps2: 1.0,
    });
    expect(negFreq.isValid).toBe(false);
    expect(negFreq.accelerationState.kind).toBe('invalid');

    const zeroFreq = generateTickerTapeModel({
      frequencyHz: 0,
      dotsPerInterval: 5,
      initialVelocityMps: 0.2,
      accelerationMps2: 1.0,
    });
    expect(zeroFreq.isValid).toBe(false);
    expect(zeroFreq.accelerationState.kind).toBe('invalid');

    const badDots = generateTickerTapeModel({
      frequencyHz: 60,
      dotsPerInterval: 0,
      initialVelocityMps: 0.2,
      accelerationMps2: 1.0,
    });
    expect(badDots.isValid).toBe(false);
    expect(badDots.accelerationState.kind).toBe('invalid');

    // 減速過劇導致末速小於 0（紙帶倒退重疊）應判為 invalid
    const reverseTape = generateTickerTapeModel({
      frequencyHz: 60,
      dotsPerInterval: 5,
      initialVelocityMps: 0.1,
      accelerationMps2: -2.0,
      totalIntervals: 5,
    });
    expect(reverseTape.isValid).toBe(false);
    expect(reverseTape.accelerationState.kind).toBe('invalid');

    const badMeasured = analyzeMeasuredTickerStrips({
      stripLengthsCm: [2.5, 3.5],
      frequencyHz: -50,
      dotsPerInterval: 5,
    });
    expect(badMeasured.isValid).toBe(false);
    expect(badMeasured.accelerationState.kind).toBe('invalid');
  });
});

describe('m11Engine: 自由落體真空等加速 (g=9.8) 與二次空氣阻力終端速度', () => {
  it('reproduces identical g = 9.8 m/s² acceleration in vacuum regardless of mass', () => {
    const ironCfg = {
      environment: 'vacuum' as const,
      massKg: 10,
      gravityMps2: STANDARD_GRAVITY_MPS2,
    };
    const featherCfg = {
      environment: 'vacuum' as const,
      massKg: 0.002,
      gravityMps2: STANDARD_GRAVITY_MPS2,
      dragFactorKgPerM: 0.005, // 真空中應忽略空氣阻力係數
    };

    let iron = createInitialFreeFallState(ironCfg);
    let feather = createInitialFreeFallState(featherCfg);

    expect(iron.terminalVelocityMps).toBeNull();
    expect(iron.terminalVelocityState.kind).toBe('unmodeled');
    expect(feather.terminalVelocityState.kind).toBe('unmodeled');

    for (let i = 0; i < 30; i += 1) {
      iron = stepFreeFallState(iron, ironCfg, 0.1);
      feather = stepFreeFallState(feather, featherCfg, 0.1);
    }

    // t = 3.0 s -> v = 29.4 m/s, y = 44.1 m, a = 9.8 m/s²
    expect(iron.timeS).toBeCloseTo(3.0, 10);
    expect(iron.velocityMps).toBeCloseTo(9.8 * 3, 10);
    expect(iron.fallDistanceM).toBeCloseTo(0.5 * 9.8 * 9, 10);
    expect(iron.accelerationMps2).toBeCloseTo(9.8, 10);

    expect(feather.velocityMps).toBeCloseTo(iron.velocityMps, 12);
    expect(feather.fallDistanceM).toBeCloseTo(iron.fallDistanceM, 12);
    expect(feather.accelerationMps2).toBeCloseTo(iron.accelerationMps2, 12);
  });

  it('converges accurately to quadratic air-drag terminal velocity v_t = sqrt(mg/k) without overshoot', () => {
    const massKg = 0.002; // 2 g 羽毛
    const dragFactorKgPerM = 0.0049; // 理論終端速度 sqrt(0.002 * 9.8 / 0.0049) = 2.0 m/s
    const airCfg = {
      environment: 'air' as const,
      massKg,
      gravityMps2: STANDARD_GRAVITY_MPS2,
      dragFactorKgPerM,
    };

    const expectedVt = Math.sqrt((massKg * STANDARD_GRAVITY_MPS2) / dragFactorKgPerM);
    expect(expectedVt).toBeCloseTo(2.0, 10);

    let state = createInitialFreeFallState(airCfg);
    expect(state.terminalVelocityMps).toBeCloseTo(expectedVt, 10);

    // 逐步模擬 2.0 秒（約 9.8 倍特徵時間 tau）並核對解析解 v(t) = v_t * tanh(g*t / v_t)
    for (let step = 1; step <= 40; step += 1) {
      state = stepFreeFallState(state, airCfg, 0.05);
      const t = state.timeS;
      const analyticV = expectedVt * Math.tanh((STANDARD_GRAVITY_MPS2 * t) / expectedVt);
      expect(state.velocityMps).toBeCloseTo(analyticV, 6);
      expect(state.velocityMps).toBeLessThanOrEqual(expectedVt + 1e-12);
    }

    // 經過長時間下落後應幾乎完全收斂至終端速度且加速度趨近於 0
    expect(Math.abs(state.velocityMps - expectedVt) / expectedVt).toBeLessThan(1e-6);
    expect(state.accelerationMps2).toBeLessThan(1e-4);

    // 同空間釋放 50 m：鐵球在空氣中比羽毛先落地
    const ironTraj = simulateFreeFallTrajectory({
      config: {
        environment: 'air',
        massKg: 2.0,
        dragFactorKgPerM: 0.002,
        dropHeightM: 50,
      },
      dtS: 0.05,
      steps: 200,
    });
    const featherTraj = simulateFreeFallTrajectory({
      config: {
        environment: 'air',
        massKg: 0.002,
        dragFactorKgPerM: 0.0049,
        dropHeightM: 50,
      },
      dtS: 0.05,
      steps: 600,
    });
    const ironLast = ironTraj.states[ironTraj.states.length - 1];
    const featherLast = featherTraj.states[featherTraj.states.length - 1];
    expect(ironLast.hasLanded).toBe(true);
    expect(featherLast.hasLanded).toBe(true);
    expect(ironLast.impactTimeS!).toBeLessThan(featherLast.impactTimeS!);
    expect(ironTraj.samples.length).toBeGreaterThan(5);
  });

  it('rejects negative/zero mass, negative drag factor, and invalid step sizes', () => {
    const negMass = createInitialFreeFallState({
      environment: 'air',
      massKg: -0.5,
      dragFactorKgPerM: 0.01,
    });
    expect(negMass.isValid).toBe(false);
    expect(negMass.velocityState.kind).toBe('invalid');
    expect(negMass.accelerationState.kind).toBe('invalid');

    const zeroMass = createInitialFreeFallState({
      environment: 'vacuum',
      massKg: 0,
    });
    expect(zeroMass.isValid).toBe(false);
    expect(zeroMass.velocityState.kind).toBe('invalid');

    const negDrag = createInitialFreeFallState({
      environment: 'air',
      massKg: 1.0,
      dragFactorKgPerM: -0.1,
    });
    expect(negDrag.isValid).toBe(false);
    expect(negDrag.accelerationState.kind).toBe('invalid');

    const validCfg = { environment: 'vacuum' as const, massKg: 1.0 };
    const validInit = createInitialFreeFallState(validCfg);
    const badStep = stepFreeFallState(validInit, validCfg, -0.1);
    expect(badStep.isValid).toBe(false);
    expect(badStep.velocityState.kind).toBe('invalid');
  });
});
