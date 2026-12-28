import { describe, expect, it } from 'vitest';
import {
  GALILEO_RIGHT_ANGLES_DEG,
  M12_DEFAULT_GRAVITY,
  PULLEY_CONTROL_PRESETS,
  analyzeElevatorApparentWeight,
  analyzeGalileoRamp,
  analyzePulleySeries,
  computeBusPendulumEquilibrium,
  computeDualSpringScalePull,
  computeIcePushInteraction,
  computeRocketThrust,
  evaluatePulleyTrial,
  sampleBusMotionAtTime,
  sampleCoinTowerAtTime,
  sampleElevatorMotionAtTime,
  sampleGalileoRampAtTime,
  sampleIcePushAtTime,
  samplePulleyMotionAtTime,
  transferPulleyWeights,
  type PulleyTrialResult,
} from '../../src/modules/M12_NewtonsLaws/m12Engine';

describe('m12Engine: 1A 鐵尺敲擊硬幣塔模型', () => {
  it('ejects bottom coin horizontally while upper stack drops vertically near x = 0 on fast strike', () => {
    const cfg = { coinCount: 5, strikeMode: 'fast_strike' as const, strikeSpeedMps: 4.0 };
    const t0 = sampleCoinTowerAtTime(cfg, 0);
    expect(t0.isValid).toBe(true);
    expect(t0.phase).toBe('ready');
    expect(t0.bottomCoinDetached).toBe(false);

    // t = 0.01s 接觸結束時底幣已脫離 4cm 直徑，隨後於 t = 0.10s 上方疊幣已垂直落回桌面原位
    const tEnd = sampleCoinTowerAtTime(cfg, 0.1);
    expect(tEnd.isValid).toBe(true);
    expect(tEnd.phase).toBe('landed');
    expect(tEnd.bottomCoinDetached).toBe(true);
    expect(tEnd.bottomCoinDisplacementXM).toBeCloseTo(0.4, 6);
    expect(tEnd.upperStackDropYM).toBeCloseTo(0.015, 6);
    // 上方疊幣僅受毫秒級滑動摩擦影響，水平偏移遠小於硬幣直徑 (< 3%)
    expect(tEnd.upperStackDriftXM).toBeLessThan(0.002);
    expect(tEnd.coins[0].xM).toBeCloseTo(0.4, 6);
    expect(tEnd.coins[1].yM).toBeCloseTo(0, 6);
    expect(tEnd.coins[4].yM).toBeCloseTo(3 * 0.015, 6);
  });

  it('carries entire stack together under static friction when pushed slowly, and handles zero-friction / invalid inputs', () => {
    const slow = sampleCoinTowerAtTime(
      { coinCount: 4, strikeMode: 'slow_push', strikeSpeedMps: 0.2 },
      0.6,
    );
    expect(slow.isValid).toBe(true);
    expect(slow.phase).toBe('pushing_together');
    expect(slow.bottomCoinDetached).toBe(false);
    expect(slow.upperStackDropYM).toBe(0);
    expect(slow.bottomCoinDisplacementXM).toBeCloseTo(slow.upperStackDriftXM, 10);
    for (let i = 1; i < slow.coins.length; i++) {
      expect(slow.coins[i].xM).toBeCloseTo(slow.coins[0].xM, 10);
    }

    // 接觸面無靜摩擦 (muStatic = 0) 時即使慢推也無法帶動上方疊幣（t = 0.5s 時底幣已滑出直徑距離）
    const frictionlessPush = sampleCoinTowerAtTime(
      { coinCount: 4, strikeMode: 'slow_push', muStatic: 0, muKinetic: 0 },
      0.5,
    );
    expect(frictionlessPush.isValid).toBe(true);
    expect(frictionlessPush.bottomCoinDetached).toBe(true);
    expect(frictionlessPush.upperStackDriftXM).toBe(0);

    // 物理不成立邊界
    expect(sampleCoinTowerAtTime({ coinCount: 1, strikeMode: 'fast_strike' }, 0).isValid).toBe(false);
    expect(
      sampleCoinTowerAtTime({ coinCount: 4, strikeMode: 'fast_strike', coinMassKg: -0.01 }, 0.1).upperDriftState.kind,
    ).toBe('invalid');
    expect(
      sampleCoinTowerAtTime({ coinCount: 4, strikeMode: 'fast_strike' }, -0.1).isValid,
    ).toBe(false);
  });
});

describe('m12Engine: 1B 伽利略雙斜面模型', () => {
  it('conserves exact initial height h0 across 60°/30°/15° frictionless ramps and loses height with friction', () => {
    const h0 = 0.45;
    const inclineAngles = GALILEO_RIGHT_ANGLES_DEG.filter((deg) => deg > 0);
    const distances: number[] = [];

    for (const deg of inclineAngles) {
      const summary = analyzeGalileoRamp({
        leftAngleDeg: 45,
        rightAngleDeg: deg,
        initialHeightM: h0,
        hasFriction: false,
      });
      expect(summary.isValid).toBe(true);
      expect(summary.maxHeightReachedM).toBeCloseTo(h0, 10);
      expect(summary.bottomSpeedMps).toBeCloseTo(Math.sqrt(2 * M12_DEFAULT_GRAVITY * h0), 8);
      distances.push(summary.rightTravelDistanceM!);

      // 於登頂時刻驗算機械能守恆與座標高度
      const peakTime = summary.leftTimeS + summary.rightClimbTimeS!;
      const peakSample = sampleGalileoRampAtTime(
        { leftAngleDeg: 45, rightAngleDeg: deg, initialHeightM: h0, hasFriction: false },
        peakTime,
      );
      expect(peakSample.yM).toBeCloseTo(h0, 8);
      expect(peakSample.speedMps).toBeCloseTo(0, 8);
      expect(peakSample.totalEnergyJ).toBeCloseTo(0.5 * M12_DEFAULT_GRAVITY * h0, 8);
    }

    // 右側斜坡越緩，需滑行更長距離才能回到相同高度 h0
    expect(distances[0]).toBeLessThan(distances[1]);
    expect(distances[1]).toBeLessThan(distances[2]);

    // 有摩擦時回升高度嚴格小於 h0，且傾角愈小損耗愈多
    const rough30 = analyzeGalileoRamp({ rightAngleDeg: 30, initialHeightM: h0, hasFriction: true });
    const rough15 = analyzeGalileoRamp({ rightAngleDeg: 15, initialHeightM: h0, hasFriction: true });
    expect(rough30.maxHeightReachedM).toBeLessThan(h0);
    expect(rough15.maxHeightReachedM).toBeLessThan(rough30.maxHeightReachedM);
  });

  it('maintains constant velocity rectilinear motion forever on 0° frictionless plane and stops with friction', () => {
    const h0 = 0.4;
    const flatIdeal = analyzeGalileoRamp({
      leftAngleDeg: 45,
      rightAngleDeg: 0,
      initialHeightM: h0,
      hasFriction: false,
    });
    expect(flatIdeal.isValid).toBe(true);
    expect(flatIdeal.isConstantVelocityForever).toBe(true);
    expect(flatIdeal.rightTravelDistanceM).toBeNull();
    expect(flatIdeal.rightTravelDistanceState.kind).toBe('unmodeled');
    if (flatIdeal.rightTravelDistanceState.kind === 'unmodeled') {
      expect(flatIdeal.rightTravelDistanceState.display).toBe('—');
    }

    const vExpected = Math.sqrt(2 * M12_DEFAULT_GRAVITY * h0);
    const s1 = sampleGalileoRampAtTime({ rightAngleDeg: 0, initialHeightM: h0, hasFriction: false }, flatIdeal.leftTimeS + 1.0);
    const s2 = sampleGalileoRampAtTime({ rightAngleDeg: 0, initialHeightM: h0, hasFriction: false }, flatIdeal.leftTimeS + 5.0);
    const s3 = sampleGalileoRampAtTime({ rightAngleDeg: 0, initialHeightM: h0, hasFriction: false }, flatIdeal.leftTimeS + 25.0);

    expect(s1.speedMps).toBeCloseTo(vExpected, 8);
    expect(s2.speedMps).toBeCloseTo(vExpected, 8);
    expect(s3.speedMps).toBeCloseTo(vExpected, 8);
    expect(s1.accelAlongTrackMps2).toBe(0);
    expect(s3.xM - s2.xM).toBeCloseTo(vExpected * 20, 8);

    // 0° 有摩擦平面終將減速停止
    const flatRough = analyzeGalileoRamp({
      leftAngleDeg: 45,
      rightAngleDeg: 0,
      initialHeightM: h0,
      hasFriction: true,
    });
    expect(flatRough.isConstantVelocityForever).toBe(false);
    expect(flatRough.rightTravelDistanceM).toBeGreaterThan(0);
    const stopped = sampleGalileoRampAtTime(
      { rightAngleDeg: 0, initialHeightM: h0, hasFriction: true },
      flatRough.leftTimeS + flatRough.rightClimbTimeS! + 1.0,
    );
    expect(stopped.region).toBe('stopped_on_plane');
    expect(stopped.speedMps).toBe(0);
    expect(stopped.xM).toBeCloseTo(flatRough.rightTravelDistanceM!, 8);
  });
});

describe('m12Engine: 1C 公車車廂慣性與雙參考坐標系', () => {
  it('verifies tan(θ) = a/g sign symmetry and observable zero 0° at constant velocity', () => {
    const accel = 3.2;
    const forwardAccel = computeBusPendulumEquilibrium(accel, M12_DEFAULT_GRAVITY);
    const brakingDecel = computeBusPendulumEquilibrium(-accel, M12_DEFAULT_GRAVITY);
    const constVel = computeBusPendulumEquilibrium(0, M12_DEFAULT_GRAVITY);

    // 正負對稱性：加速與等量值煞車偏角等大反向
    expect(forwardAccel.isValid).toBe(true);
    expect(brakingDecel.isValid).toBe(true);
    expect(forwardAccel.pendulumAngleDeg).toBeLessThan(0);
    expect(brakingDecel.pendulumAngleDeg).toBeGreaterThan(0);
    expect(brakingDecel.pendulumAngleDeg).toBeCloseTo(-forwardAccel.pendulumAngleDeg, 10);
    expect(Math.tan(Math.abs(forwardAccel.pendulumAngleRad))).toBeCloseTo(
      accel / M12_DEFAULT_GRAVITY,
      10,
    );
    expect(forwardAccel.leanDirection).toBe('backward');
    expect(brakingDecel.leanDirection).toBe('forward');

    // 等速行駛：嚴格為可觀察零值 0°（非 unmodeled）
    expect(constVel.angleState.kind).toBe('value');
    expect(constVel.pendulumAngleDeg).toBe(0);
    expect(constVel.leanDirection).toBe('upright');

    // 雙參考坐標系轉換與緊急煞停回垂
    const groundView = sampleBusMotionAtTime(
      { scenario: 'emergency_brake', observerFrame: 'ground', accelerationMagMps2: 4, cruiseSpeedMps: 12 },
      1.5,
    );
    const cabinView = sampleBusMotionAtTime(
      { scenario: 'emergency_brake', observerFrame: 'bus_cabin', accelerationMagMps2: 4, cruiseSpeedMps: 12 },
      1.5,
    );
    expect(groundView.pendulumAngleDeg).toBeCloseTo(cabinView.pendulumAngleDeg, 10);
    expect(groundView.busXInFrameXM).toBeGreaterThan(0);
    expect(cabinView.busXInFrameXM).toBe(0);
    expect(cabinView.roadOffsetInFrameXM).toBeCloseTo(-groundView.busPositionXM, 10);

    // 煞停後 (t >= 12/4 = 3s) 擺角回歸 0°
    const afterStop = sampleBusMotionAtTime(
      { scenario: 'emergency_brake', observerFrame: 'bus_cabin', accelerationMagMps2: 4, cruiseSpeedMps: 12 },
      4.0,
    );
    expect(afterStop.hasStoppedAfterBrake).toBe(true);
    expect(afterStop.pendulumAngleDeg).toBe(0);
    expect(afterStop.leanDirection).toBe('upright');
  });
});

describe('m12Engine: 2 牛頓第二運動定律滑車定滑輪控制變因系統', () => {
  it('Mode 1 (fixed total mass): verifies a is directly proportional to F and regression passes through origin', () => {
    // 起始：4 枚車上 + 1 枚吊盤，依序移轉至吊盤產生 5 組固定總質量 1.00 kg 數據
    let cartCnt = 4;
    let hangCnt = 1;
    const trials: PulleyTrialResult[] = [];

    for (let step = 0; step < 5; step++) {
      const cartMassKg =
        PULLEY_CONTROL_PRESETS.cartBaseMassKg +
        cartCnt * PULLEY_CONTROL_PRESETS.unitWeightMassKg;
      const hangingMassKg = hangCnt * PULLEY_CONTROL_PRESETS.unitWeightMassKg;
      const trial = evaluatePulleyTrial({
        mode: 'fixed_total_mass',
        cartMassKg,
        hangingMassKg,
      });
      expect(trial.isValid).toBe(true);
      expect(trial.totalMassKg).toBeCloseTo(1.0, 10);
      // 隔離體驗證：T = M*a 且 mg - T = m*a
      expect(trial.tensionN).toBeCloseTo(cartMassKg * trial.accelerationMps2, 10);
      expect(trial.drivingForceN - trial.tensionN).toBeCloseTo(
        hangingMassKg * trial.accelerationMps2,
        10,
      );
      trials.push(trial);

      const moved = transferPulleyWeights({
        cartWeightCount: cartCnt,
        hangingWeightCount: hangCnt,
        direction: 'cart_to_hanger',
      });
      cartCnt = moved.cartWeightCount;
      hangCnt = moved.hangingWeightCount;
    }

    // 拉力加倍 (m = 0.2 -> 0.4 kg)，加速度精準加倍
    expect(trials[3].drivingForceN / trials[1].drivingForceN).toBeCloseTo(2, 10);
    expect(trials[3].accelerationMps2 / trials[1].accelerationMps2).toBeCloseTo(2, 10);

    const analysis = analyzePulleySeries(trials, 'fixed_total_mass');
    expect(analysis.passesThroughOrigin).toBe(true);
    expect(analysis.regression).not.toBeNull();
    expect(analysis.regression!.intercept).toBeCloseTo(0, 8);
    expect(analysis.regression!.slope).toBeCloseTo(1 / 1.0, 8);
    expect(analysis.regression!.r2).toBeCloseTo(1, 10);

    // 運動時間取樣驗證 x(t) = 0.5*a*t^2
    const mSample = samplePulleyMotionAtTime(
      { mode: 'fixed_total_mass', cartMassKg: 0.8, hangingMassKg: 0.2 },
      0.5,
    );
    expect(mSample.displacementM).toBeCloseTo(0.5 * trials[1].accelerationMps2 * 0.25, 8);
  });

  it('Mode 2 (fixed force): verifies a is inversely proportional to total mass and linear in 1/M_tot through origin', () => {
    const fixedHangerKg = 0.2; // F = 1.96 N
    const totalMasses = [0.5, 1.0, 1.5, 2.0];
    const trials = totalMasses.map((totalM) =>
      evaluatePulleyTrial({
        mode: 'fixed_force',
        cartMassKg: totalM - fixedHangerKg,
        hangingMassKg: fixedHangerKg,
      }),
    );

    // 總質量倍增 (0.5 -> 1.0 -> 2.0)，加速度減半
    expect(trials[0].accelerationMps2 / trials[1].accelerationMps2).toBeCloseTo(2, 10);
    expect(trials[1].accelerationMps2 / trials[3].accelerationMps2).toBeCloseTo(2, 10);

    const analysis = analyzePulleySeries(trials, 'fixed_force');
    expect(analysis.passesThroughOrigin).toBe(true);
    expect(analysis.inverseProductMaxRelError).toBeLessThan(1e-12);
    expect(analysis.regression!.slope).toBeCloseTo(fixedHangerKg * M12_DEFAULT_GRAVITY, 8);
    expect(analysis.regression!.intercept).toBeCloseTo(0, 8);
  });

  it('rejects negative masses and invalid physical bounds across all M12 solvers', () => {
    // 滑車定滑輪負質量 / 零質量檢查
    const negCart = evaluatePulleyTrial({
      mode: 'fixed_force',
      cartMassKg: -0.5,
      hangingMassKg: 0.2,
    });
    expect(negCart.isValid).toBe(false);
    expect(negCart.accelerationState.kind).toBe('invalid');

    const zeroCart = evaluatePulleyTrial({
      mode: 'fixed_force',
      cartMassKg: 0,
      hangingMassKg: 0.2,
    });
    expect(zeroCart.isValid).toBe(false);
    expect(zeroCart.accelerationState.kind).toBe('invalid');

    const negHanger = evaluatePulleyTrial({
      mode: 'fixed_total_mass',
      cartMassKg: 0.5,
      hangingMassKg: -0.1,
    });
    expect(negHanger.isValid).toBe(false);
    expect(negHanger.drivingForceState.kind).toBe('invalid');

    // 零懸掛砝碼 (F = 0) 屬於有效可觀察零值
    const zeroHanger = evaluatePulleyTrial({
      mode: 'fixed_total_mass',
      cartMassKg: 0.5,
      hangingMassKg: 0,
    });
    expect(zeroHanger.isValid).toBe(true);
    expect(zeroHanger.accelerationMps2).toBe(0);
    expect(zeroHanger.accelerationState.kind).toBe('value');

    // 伽利略、電梯、冰面互推與火箭負質量檢查
    expect(analyzeGalileoRamp({ rightAngleDeg: 30, hasFriction: false, ballMassKg: -1 }).isValid).toBe(false);
    expect(analyzeElevatorApparentWeight({ massKg: -60, elevatorAccelUpMps2: 2 }).isValid).toBe(false);
    expect(computeIcePushInteraction({ massAKg: -30, massBKg: 90, pushForceN: 60 }).isValid).toBe(false);
    expect(computeIcePushInteraction({ massAKg: 30, massBKg: 0, pushForceN: 60 }).accelAState.kind).toBe('invalid');
    expect(computeRocketThrust({ exhaustMassRateKgPerS: 2, exhaustSpeedMps: 500, rocketMassKg: -100 }).isValid).toBe(false);
    expect(computeDualSpringScalePull({ pullForceN: -5 }).scaleAState.kind).toBe('invalid');
  });
});

describe('m12Engine: 3 & 4 電梯視重與牛頓第三運動定律輔助函式', () => {
  it('verifies ice push 1:1 equal-and-opposite forces, inverse mass acceleration ratio 3:1, and zero net momentum', () => {
    // 甲 30 kg、乙 90 kg（質量比 1 : 3）互推 120 N
    const push = computeIcePushInteraction({
      massAKg: 30,
      massBKg: 90,
      pushForceN: 120,
      pushDurationS: 0.5,
    });
    expect(push.isValid).toBe(true);
    // 作用力與反作用力大小比 1:1 且方向相反
    expect(push.forceOnAN).toBe(-120);
    expect(push.forceOnBN).toBe(120);
    expect(push.forceMagnitudeRatioAtoB).toBe(1);
    expect(Math.abs(push.forceOnAN) / Math.abs(push.forceOnBN)).toBe(1);

    // 加速度大小比為質量反比 3:1 (|a_A| = 4 m/s², |a_B| = 4/3 m/s²)
    expect(push.accelAMps2).toBeCloseTo(-4, 10);
    expect(push.accelBMps2).toBeCloseTo(4 / 3, 10);
    expect(push.accelMagnitudeRatioAtoB).toBeCloseTo(3, 10);
    expect(push.totalMomentumKgmps).toBeCloseTo(0, 10);

    // 推力結束後等速滑行階段總動量仍嚴格守恆為 0
    const glide = sampleIcePushAtTime({
      massAKg: 30,
      massBKg: 90,
      pushForceN: 120,
      pushDurationS: 0.5,
      timeS: 1.5,
    });
    expect(glide.isPushing).toBe(false);
    expect(glide.accelAMps2).toBe(0);
    expect(glide.totalMomentumKgmps).toBeCloseTo(0, 10);
    expect(Math.abs(glide.velAMps / glide.velBMps)).toBeCloseTo(3, 10);
  });

  it('verifies elevator apparent weight regimes, dual spring scales, and rocket thrust helper', () => {
    // 60 kg 乘客在加速下降 (-1.96 m/s²) 時視重恰為 48 kgw
    const lighter = analyzeElevatorApparentWeight({
      massKg: 60,
      elevatorAccelUpMps2: -1.96,
      gravity: 9.8,
    });
    expect(lighter.isValid).toBe(true);
    expect(lighter.regime).toBe('lighter');
    expect(lighter.apparentMassKgw).toBeCloseTo(48, 8);
    expect(lighter.netForceN).toBeCloseTo(60 * -1.96, 8);

    const heavier = analyzeElevatorApparentWeight({
      massKg: 60,
      elevatorAccelUpMps2: 2.45,
      gravity: 9.8,
    });
    expect(heavier.regime).toBe('heavier');
    expect(heavier.apparentMassKgw).toBeCloseTo(75, 8);

    const freeFall = sampleElevatorMotionAtTime({
      massKg: 60,
      elevatorAccelUpMps2: -9.8,
      timeS: 1.0,
      initialHeightM: 20,
    });
    expect(freeFall.analysis.regime).toBe('weightless');
    expect(freeFall.analysis.apparentMassKgw).toBe(0);
    expect(freeFall.heightM).toBeCloseTo(20 - 4.9, 8);

    // 雙彈簧秤對拉與火箭噴氣（甲在左、乙在右，乙拉甲向右為正，甲拉乙向左為負）
    const scales = computeDualSpringScalePull({ pullForceN: 15, maxScaleN: 50 });
    expect(scales.scaleAReadingN).toBe(15);
    expect(scales.scaleBReadingN).toBe(15);
    expect(scales.forceBonAN).toBe(15);
    expect(scales.forceAonBN).toBe(-15);
    expect(scales.forceAonBN).toBe(-scales.forceBonAN);
    expect(scales.actsOnDifferentObjects).toBe(true);

    const rocket = computeRocketThrust({
      exhaustMassRateKgPerS: 10,
      exhaustSpeedMps: 2500,
      rocketMassKg: 1000,
    });
    expect(rocket.isValid).toBe(true);
    expect(rocket.thrustOnRocketN).toBeCloseTo(25000, 8);
    expect(rocket.forceOnExhaustN).toBeCloseTo(-25000, 8);
    expect(rocket.spaceAccelerationMps2).toBeCloseTo(25, 8);
  });
});
