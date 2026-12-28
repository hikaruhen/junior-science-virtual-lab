/**
 * M12 牛頓三大運動定律純函式物理引擎（零 React / DOM 依賴）
 *
 * 涵蓋：
 * 1. 牛頓第一運動定律（慣性現象）：
 *    (a) 鐵尺敲擊硬幣塔模型（快速敲擊底幣飛出 vs 慢速推動整疊移動）
 *    (b) 伽利略雙斜面模型（無摩擦／有摩擦、斜坡高度守恆與水平面等速度直線運動）
 *    (c) 公車車廂慣性與雙參考坐標系（單擺偏角 tan(θ) = a/g 與乘客傾倒方向）
 * 2. 牛頓第二運動定律（滑車－定滑輪耦合系統）：
 *    只讀復用 mechanicsEngine.ts 之 computeCoupledPulleySystem，
 *    支援「固定總質量、移轉砝碼改拉力 F」與「固定拉力 F、改變總質量 M_tot」控制變因分析。
 * 3. 電梯視重與牛頓第三運動定律純計算輔助函式（供子實驗 3/4 復用）：
 *    只讀復用 mechanicsEngine.ts 之 computeElevatorApparentWeight，
 *    並提供雙彈簧秤對拉、冰面互推、火箭噴氣推進之作用力與反作用力模型。
 */
import {
  computeLinearRegression,
  normalizeZero,
  type LinearRegressionResult,
} from '../../engines/dataLoggerMath';
import {
  computeCoupledPulleySystem,
  computeElevatorApparentWeight,
} from '../../engines/mechanicsEngine';
import {
  physicalInvalid,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PhysicalState,
} from '../../types/simulation';

export const M12_DEFAULT_GRAVITY = 9.8;
const EPSILON = 1e-9;

// ==================== 1A. 牛頓第一定律：鐵尺敲擊硬幣塔模型 ====================

export type CoinStrikeMode = 'fast_strike' | 'slow_push';

export type CoinTowerPhase =
  | 'ready'
  | 'striking'
  | 'falling'
  | 'landed'
  | 'pushing_together';

export interface CoinTowerConfig {
  /** 硬幣疊層總數（含最底層，預設 5） */
  coinCount: number;
  /** 單枚硬幣質量 (kg，預設 0.01) */
  coinMassKg?: number;
  /** 單枚硬幣厚度 (m，預設 0.015) */
  coinHeightM?: number;
  /** 硬幣直徑 (m，預設 0.04) */
  coinDiameterM?: number;
  /** 敲擊或推動模式 */
  strikeMode: CoinStrikeMode;
  /** 鐵尺速度 (m/s；未提供時快敲預設 4.0、慢推預設 0.18) */
  strikeSpeedMps?: number;
  /** 硬幣間靜摩擦係數（預設 0.35） */
  muStatic?: number;
  /** 硬幣間動摩擦係數（預設 0.22） */
  muKinetic?: number;
  gravity?: number;
}

export interface CoinPose {
  /** 0 為最底層硬幣，1..N-1 為上方疊幣 */
  index: number;
  xM: number;
  yM: number;
  vxMps: number;
  vyMps: number;
}

export interface CoinTowerSample {
  isValid: boolean;
  phase: CoinTowerPhase | null;
  timeS: number;
  rulerXM: number;
  bottomCoinDetached: boolean;
  upperStackDriftXM: number;
  upperStackDropYM: number;
  bottomCoinDisplacementXM: number;
  contactTimeS: number;
  maxStaticFrictionN: number;
  appliedImpulseAccelMps2: number;
  coins: CoinPose[];
  upperDriftState: PhysicalState<number>;
  bottomDisplacementState: PhysicalState<number>;
}

/**
 * 計算鐵尺敲擊或慢推硬幣塔在時刻 t 的物理狀態。
 * - 快速敲擊：瞬間衝擊加速度遠大於 μ_s * g，底幣克服最大靜摩擦水平飛出，上方疊幣僅受極短滑動衝量而垂直落回原位。
 * - 慢速推動：加速度低於 μ_s * g，靜摩擦力帶動整疊硬幣一同水平移動。
 */
export function sampleCoinTowerAtTime(
  config: CoinTowerConfig,
  timeS: number,
): CoinTowerSample {
  const coinCount = config.coinCount;
  const coinMassKg = config.coinMassKg ?? 0.01;
  const coinHeightM = config.coinHeightM ?? 0.015;
  const coinDiameterM = config.coinDiameterM ?? 0.04;
  const muStatic = config.muStatic ?? 0.35;
  const muKinetic = config.muKinetic ?? 0.22;
  const gravity = config.gravity ?? M12_DEFAULT_GRAVITY;
  const strikeSpeedMps =
    config.strikeSpeedMps ?? (config.strikeMode === 'fast_strike' ? 4.0 : 0.18);

  const fail = (reason: string): CoinTowerSample => ({
    isValid: false,
    phase: null,
    timeS,
    rulerXM: NaN,
    bottomCoinDetached: false,
    upperStackDriftXM: NaN,
    upperStackDropYM: NaN,
    bottomCoinDisplacementXM: NaN,
    contactTimeS: NaN,
    maxStaticFrictionN: NaN,
    appliedImpulseAccelMps2: NaN,
    coins: [],
    upperDriftState: physicalInvalid(reason),
    bottomDisplacementState: physicalInvalid(reason),
  });

  if (
    !Number.isInteger(coinCount) ||
    coinCount < 2 ||
    coinCount > 12 ||
    !Number.isFinite(coinMassKg) ||
    !Number.isFinite(coinHeightM) ||
    !Number.isFinite(coinDiameterM) ||
    !Number.isFinite(strikeSpeedMps) ||
    !Number.isFinite(muStatic) ||
    !Number.isFinite(muKinetic) ||
    !Number.isFinite(gravity) ||
    !Number.isFinite(timeS) ||
    coinMassKg <= 0 ||
    coinHeightM <= 0 ||
    coinDiameterM <= 0 ||
    strikeSpeedMps <= 0 ||
    muStatic < 0 ||
    muKinetic < 0 ||
    muKinetic > muStatic + EPSILON ||
    gravity <= 0 ||
    timeS < 0
  ) {
    return fail('硬幣數量、質量、尺寸、速度、摩擦係數或時間參數不成立');
  }

  const upperMassKg = (coinCount - 1) * coinMassKg;
  const maxStaticFrictionN = muStatic * upperMassKg * gravity;
  const maxStaticAccelMps2 = muStatic * gravity;

  // 快速敲擊於極短接觸時間達到高衝量加速度；慢速推動則以平緩加速度推進（1.2 m/s²）
  const appliedImpulseAccelMps2 =
    config.strikeMode === 'fast_strike'
      ? Math.max(strikeSpeedMps / 0.004, maxStaticAccelMps2 * 8, 120)
      : 1.2;

  const isSlipping =
    config.strikeMode === 'fast_strike' || appliedImpulseAccelMps2 > maxStaticAccelMps2;

  if (!isSlipping) {
    const rampTimeS = strikeSpeedMps / appliedImpulseAccelMps2;
    const sharedXM =
      timeS <= rampTimeS
        ? 0.5 * appliedImpulseAccelMps2 * timeS * timeS
        : 0.5 * appliedImpulseAccelMps2 * rampTimeS * rampTimeS +
          strikeSpeedMps * (timeS - rampTimeS);
    const sharedVx =
      timeS <= rampTimeS ? appliedImpulseAccelMps2 * timeS : strikeSpeedMps;

    const coins: CoinPose[] = Array.from({ length: coinCount }, (_, index) => ({
      index,
      xM: normalizeZero(sharedXM),
      yM: normalizeZero(index * coinHeightM),
      vxMps: normalizeZero(sharedVx),
      vyMps: 0,
    }));

    return {
      isValid: true,
      phase: timeS <= EPSILON ? 'ready' : 'pushing_together',
      timeS,
      rulerXM: normalizeZero(sharedXM),
      bottomCoinDetached: false,
      upperStackDriftXM: normalizeZero(sharedXM),
      upperStackDropYM: 0,
      bottomCoinDisplacementXM: normalizeZero(sharedXM),
      contactTimeS: timeS,
      maxStaticFrictionN,
      appliedImpulseAccelMps2,
      coins,
      upperDriftState: physicalValue(normalizeZero(sharedXM * 100), {
        unit: 'cm',
        precision: 2,
      }),
      bottomDisplacementState: physicalValue(normalizeZero(sharedXM * 100), {
        unit: 'cm',
        precision: 2,
      }),
    };
  }

  // 快速敲擊分離模型：底幣經過直徑距離即脫離上方硬幣支撐
  const contactTimeS = coinDiameterM / strikeSpeedMps;
  const kineticSlideAccelMps2 = muKinetic * gravity;
  const dropDurationS = Math.sqrt((2 * coinHeightM) / gravity);

  if (timeS <= EPSILON) {
    const coins: CoinPose[] = Array.from({ length: coinCount }, (_, index) => ({
      index,
      xM: 0,
      yM: index * coinHeightM,
      vxMps: 0,
      vyMps: 0,
    }));
    return {
      isValid: true,
      phase: 'ready',
      timeS: 0,
      rulerXM: 0,
      bottomCoinDetached: false,
      upperStackDriftXM: 0,
      upperStackDropYM: 0,
      bottomCoinDisplacementXM: 0,
      contactTimeS,
      maxStaticFrictionN,
      appliedImpulseAccelMps2,
      coins,
      upperDriftState: physicalValue(0, { unit: 'cm', precision: 2 }),
      bottomDisplacementState: physicalValue(0, { unit: 'cm', precision: 2 }),
    };
  }

  const bottomCoinXM = strikeSpeedMps * timeS;
  const rulerXM = Math.min(bottomCoinXM, coinDiameterM * 2.2);

  let upperDriftXM: number;
  let upperDropYM: number;
  let upperVxMps: number;
  let upperVyMps: number;
  let phase: CoinTowerPhase;

  if (timeS <= contactTimeS) {
    upperDriftXM = 0.5 * kineticSlideAccelMps2 * timeS * timeS;
    upperDropYM = 0;
    upperVxMps = kineticSlideAccelMps2 * timeS;
    upperVyMps = 0;
    phase = 'striking';
  } else {
    const tAfterExit = timeS - contactTimeS;
    const driftAtExit = 0.5 * kineticSlideAccelMps2 * contactTimeS * contactTimeS;
    const vxAtExit = kineticSlideAccelMps2 * contactTimeS;
    const effectiveFallTime = Math.min(tAfterExit, dropDurationS);
    upperDriftXM = driftAtExit + vxAtExit * effectiveFallTime;
    upperDropYM = Math.min(coinHeightM, 0.5 * gravity * tAfterExit * tAfterExit);
    const hasLanded = tAfterExit >= dropDurationS - EPSILON;
    upperVxMps = hasLanded ? 0 : vxAtExit;
    upperVyMps = hasLanded ? 0 : -gravity * tAfterExit;
    phase = hasLanded ? 'landed' : 'falling';
  }

  const coins: CoinPose[] = Array.from({ length: coinCount }, (_, index) => {
    if (index === 0) {
      return {
        index: 0,
        xM: normalizeZero(bottomCoinXM),
        yM: 0,
        vxMps: normalizeZero(strikeSpeedMps),
        vyMps: 0,
      };
    }
    return {
      index,
      xM: normalizeZero(upperDriftXM),
      yM: normalizeZero(index * coinHeightM - upperDropYM),
      vxMps: normalizeZero(upperVxMps),
      vyMps: normalizeZero(upperVyMps),
    };
  });

  return {
    isValid: true,
    phase,
    timeS,
    rulerXM: normalizeZero(rulerXM),
    bottomCoinDetached: timeS > contactTimeS,
    upperStackDriftXM: normalizeZero(upperDriftXM),
    upperStackDropYM: normalizeZero(upperDropYM),
    bottomCoinDisplacementXM: normalizeZero(bottomCoinXM),
    contactTimeS,
    maxStaticFrictionN,
    appliedImpulseAccelMps2,
    coins,
    upperDriftState: physicalValue(normalizeZero(upperDriftXM * 100), {
      unit: 'cm',
      precision: 2,
    }),
    bottomDisplacementState: physicalValue(normalizeZero(bottomCoinXM * 100), {
      unit: 'cm',
      precision: 2,
    }),
  };
}

// ==================== 1B. 牛頓第一定律：伽利略雙斜面模型 ====================

export const GALILEO_RIGHT_ANGLES_DEG = [60, 30, 15, 0] as const;

export interface GalileoRampConfig {
  /** 左側釋放斜面傾角（度，預設 45°） */
  leftAngleDeg?: number;
  /** 右側斜面傾角（度，0° 代表水平面） */
  rightAngleDeg: number;
  /** 釋放初始垂直高度 h0 (m，預設 0.4) */
  initialHeightM?: number;
  /** 是否啟用摩擦力 */
  hasFriction: boolean;
  /** 動摩擦係數（預設 0.08，僅 hasFriction = true 時作用） */
  frictionCoeff?: number;
  /** 小球質量 (kg，預設 0.5) */
  ballMassKg?: number;
  gravity?: number;
}

export interface GalileoRampSummary {
  isValid: boolean;
  leftAngleDeg: number;
  rightAngleDeg: number;
  initialHeightM: number;
  hasFriction: boolean;
  effectiveFrictionCoeff: number;
  leftSlopeLengthM: number;
  leftAccelMps2: number;
  leftTimeS: number;
  bottomSpeedMps: number;
  rightDecelMagMps2: number;
  rightClimbTimeS: number | null;
  rightTravelDistanceM: number | null;
  maxHeightReachedM: number;
  isConstantVelocityForever: boolean;
  stuckOnLeftRamp: boolean;
  maxHeightState: PhysicalState<number>;
  bottomSpeedState: PhysicalState<number>;
  rightTravelDistanceState: PhysicalState<number>;
}

export interface GalileoRampSample {
  isValid: boolean;
  timeS: number;
  region:
    | 'left_ramp'
    | 'horizontal_plane'
    | 'right_ramp'
    | 'stopped_at_peak'
    | 'stopped_on_plane'
    | 'stuck';
  xM: number;
  yM: number;
  speedMps: number;
  accelAlongTrackMps2: number;
  kineticEnergyJ: number;
  potentialEnergyJ: number;
  totalEnergyJ: number;
  speedState: PhysicalState<number>;
  heightState: PhysicalState<number>;
}

/**
 * 解析計算伽利略雙斜面運動特徵量（不產生任何數值積分漂移）。
 * - 無摩擦且右側斜面傾角 > 0°：必精準回升至原始高度 h0。
 * - 無摩擦且右側放平為 0°：到達最低點後以 v = sqrt(2gh0) 永遠維持等速度直線運動。
 */
export function analyzeGalileoRamp(config: GalileoRampConfig): GalileoRampSummary {
  const leftAngleDeg = config.leftAngleDeg ?? 45;
  const rightAngleDeg = config.rightAngleDeg;
  const initialHeightM = config.initialHeightM ?? 0.4;
  const frictionCoeff = config.frictionCoeff ?? 0.08;
  const ballMassKg = config.ballMassKg ?? 0.5;
  const gravity = config.gravity ?? M12_DEFAULT_GRAVITY;

  const fail = (reason: string): GalileoRampSummary => ({
    isValid: false,
    leftAngleDeg,
    rightAngleDeg,
    initialHeightM,
    hasFriction: config.hasFriction,
    effectiveFrictionCoeff: NaN,
    leftSlopeLengthM: NaN,
    leftAccelMps2: NaN,
    leftTimeS: NaN,
    bottomSpeedMps: NaN,
    rightDecelMagMps2: NaN,
    rightClimbTimeS: null,
    rightTravelDistanceM: null,
    maxHeightReachedM: NaN,
    isConstantVelocityForever: false,
    stuckOnLeftRamp: false,
    maxHeightState: physicalInvalid(reason),
    bottomSpeedState: physicalInvalid(reason),
    rightTravelDistanceState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(leftAngleDeg) ||
    !Number.isFinite(rightAngleDeg) ||
    !Number.isFinite(initialHeightM) ||
    !Number.isFinite(frictionCoeff) ||
    !Number.isFinite(ballMassKg) ||
    !Number.isFinite(gravity) ||
    leftAngleDeg <= 0 ||
    leftAngleDeg >= 90 ||
    rightAngleDeg < 0 ||
    rightAngleDeg >= 90 ||
    initialHeightM <= 0 ||
    frictionCoeff < 0 ||
    ballMassKg <= 0 ||
    gravity <= 0
  ) {
    return fail('斜面角度、初始高度、球質量、摩擦係數與重力須為有效物理量');
  }

  const mu = config.hasFriction ? frictionCoeff : 0;
  const leftRad = (leftAngleDeg * Math.PI) / 180;
  const rightRad = (rightAngleDeg * Math.PI) / 180;
  const leftSlopeLengthM = initialHeightM / Math.sin(leftRad);
  const leftAccelMps2 = gravity * (Math.sin(leftRad) - mu * Math.cos(leftRad));

  if (leftAccelMps2 <= EPSILON) {
    return {
      isValid: true,
      leftAngleDeg,
      rightAngleDeg,
      initialHeightM,
      hasFriction: config.hasFriction,
      effectiveFrictionCoeff: mu,
      leftSlopeLengthM,
      leftAccelMps2: 0,
      leftTimeS: 0,
      bottomSpeedMps: 0,
      rightDecelMagMps2: 0,
      rightClimbTimeS: 0,
      rightTravelDistanceM: 0,
      maxHeightReachedM: initialHeightM,
      isConstantVelocityForever: false,
      stuckOnLeftRamp: true,
      maxHeightState: physicalValue(initialHeightM, { unit: 'm', precision: 3 }),
      bottomSpeedState: physicalValue(0, { unit: 'm/s', precision: 2 }),
      rightTravelDistanceState: physicalValue(0, { unit: 'm', precision: 3 }),
    };
  }

  const leftTimeS = Math.sqrt((2 * leftSlopeLengthM) / leftAccelMps2);
  const bottomSpeedMps = leftAccelMps2 * leftTimeS;

  const isHorizontal = rightAngleDeg <= EPSILON;
  if (isHorizontal) {
    if (mu <= EPSILON) {
      return {
        isValid: true,
        leftAngleDeg,
        rightAngleDeg: 0,
        initialHeightM,
        hasFriction: config.hasFriction,
        effectiveFrictionCoeff: 0,
        leftSlopeLengthM,
        leftAccelMps2,
        leftTimeS,
        bottomSpeedMps,
        rightDecelMagMps2: 0,
        rightClimbTimeS: null,
        rightTravelDistanceM: null,
        maxHeightReachedM: 0,
        isConstantVelocityForever: true,
        stuckOnLeftRamp: false,
        maxHeightState: physicalValue(0, { unit: 'm', precision: 3 }),
        bottomSpeedState: physicalValue(bottomSpeedMps, { unit: 'm/s', precision: 3 }),
        rightTravelDistanceState: physicalUnmodeled(
          '無摩擦水平面維持等速度直線運動，理論滑行距離無限遠',
        ),
      };
    }

    const decelMag = mu * gravity;
    const stopTimeS = bottomSpeedMps / decelMag;
    const stopDistM = (bottomSpeedMps * bottomSpeedMps) / (2 * decelMag);
    return {
      isValid: true,
      leftAngleDeg,
      rightAngleDeg: 0,
      initialHeightM,
      hasFriction: config.hasFriction,
      effectiveFrictionCoeff: mu,
      leftSlopeLengthM,
      leftAccelMps2,
      leftTimeS,
      bottomSpeedMps,
      rightDecelMagMps2: decelMag,
      rightClimbTimeS: stopTimeS,
      rightTravelDistanceM: stopDistM,
      maxHeightReachedM: 0,
      isConstantVelocityForever: false,
      stuckOnLeftRamp: false,
      maxHeightState: physicalValue(0, { unit: 'm', precision: 3 }),
      bottomSpeedState: physicalValue(bottomSpeedMps, { unit: 'm/s', precision: 3 }),
      rightTravelDistanceState: physicalValue(stopDistM, { unit: 'm', precision: 3 }),
    };
  }

  const rightDecelMagMps2 = gravity * (Math.sin(rightRad) + mu * Math.cos(rightRad));
  const rightClimbTimeS = bottomSpeedMps / rightDecelMagMps2;
  const rightTravelDistanceM =
    (bottomSpeedMps * bottomSpeedMps) / (2 * rightDecelMagMps2);
  // 無摩擦時精確化簡為 h0，消除三角函數微小浮點尾差
  const maxHeightReachedM =
    mu <= EPSILON ? initialHeightM : rightTravelDistanceM * Math.sin(rightRad);

  return {
    isValid: true,
    leftAngleDeg,
    rightAngleDeg,
    initialHeightM,
    hasFriction: config.hasFriction,
    effectiveFrictionCoeff: mu,
    leftSlopeLengthM,
    leftAccelMps2,
    leftTimeS,
    bottomSpeedMps,
    rightDecelMagMps2,
    rightClimbTimeS,
    rightTravelDistanceM,
    maxHeightReachedM,
    isConstantVelocityForever: false,
    stuckOnLeftRamp: false,
    maxHeightState: physicalValue(maxHeightReachedM, { unit: 'm', precision: 3 }),
    bottomSpeedState: physicalValue(bottomSpeedMps, { unit: 'm/s', precision: 3 }),
    rightTravelDistanceState: physicalValue(rightTravelDistanceM, {
      unit: 'm',
      precision: 3,
    }),
  };
}

/**
 * 查詢伽利略雙斜面在時刻 t 的球體座標、速度、加速度與力學能。
 */
export function sampleGalileoRampAtTime(
  config: GalileoRampConfig,
  timeS: number,
): GalileoRampSample {
  const summary = analyzeGalileoRamp(config);
  const ballMassKg = config.ballMassKg ?? 0.5;
  const gravity = config.gravity ?? M12_DEFAULT_GRAVITY;

  if (!summary.isValid || !Number.isFinite(timeS) || timeS < 0) {
    const reason = '伽利略斜面配置或模擬時間無效';
    return {
      isValid: false,
      timeS,
      region: 'stuck',
      xM: NaN,
      yM: NaN,
      speedMps: NaN,
      accelAlongTrackMps2: NaN,
      kineticEnergyJ: NaN,
      potentialEnergyJ: NaN,
      totalEnergyJ: NaN,
      speedState: physicalInvalid(reason),
      heightState: physicalInvalid(reason),
    };
  }

  const leftRad = (summary.leftAngleDeg * Math.PI) / 180;
  const rightRad = (summary.rightAngleDeg * Math.PI) / 180;
  const startXM = -summary.initialHeightM / Math.tan(leftRad);

  const pack = (
    region: GalileoRampSample['region'],
    xM: number,
    yM: number,
    speedMps: number,
    accelAlongTrackMps2: number,
  ): GalileoRampSample => {
    const cleanY = Math.max(0, normalizeZero(yM));
    const cleanV = Math.max(0, normalizeZero(speedMps));
    const kineticEnergyJ = 0.5 * ballMassKg * cleanV * cleanV;
    const potentialEnergyJ = ballMassKg * gravity * cleanY;
    return {
      isValid: true,
      timeS,
      region,
      xM: normalizeZero(xM),
      yM: cleanY,
      speedMps: cleanV,
      accelAlongTrackMps2: normalizeZero(accelAlongTrackMps2),
      kineticEnergyJ,
      potentialEnergyJ,
      totalEnergyJ: kineticEnergyJ + potentialEnergyJ,
      speedState: physicalValue(cleanV, { unit: 'm/s', precision: 3 }),
      heightState: physicalValue(cleanY, { unit: 'm', precision: 3 }),
    };
  };

  if (summary.stuckOnLeftRamp) {
    return pack('stuck', startXM, summary.initialHeightM, 0, 0);
  }

  if (timeS <= summary.leftTimeS) {
    const sDown = 0.5 * summary.leftAccelMps2 * timeS * timeS;
    const sRemaining = Math.max(0, summary.leftSlopeLengthM - sDown);
    const xM = -sRemaining * Math.cos(leftRad);
    const yM = sRemaining * Math.sin(leftRad);
    const speed = summary.leftAccelMps2 * timeS;
    return pack('left_ramp', xM, yM, speed, summary.leftAccelMps2);
  }

  const tRight = timeS - summary.leftTimeS;

  if (summary.isConstantVelocityForever) {
    const xM = summary.bottomSpeedMps * tRight;
    return pack('horizontal_plane', xM, 0, summary.bottomSpeedMps, 0);
  }

  const climbTimeS = summary.rightClimbTimeS ?? 0;
  const isHorizontal = summary.rightAngleDeg <= EPSILON;

  if (tRight < climbTimeS) {
    const sUp =
      summary.bottomSpeedMps * tRight -
      0.5 * summary.rightDecelMagMps2 * tRight * tRight;
    const speed = summary.bottomSpeedMps - summary.rightDecelMagMps2 * tRight;
    if (isHorizontal) {
      return pack('horizontal_plane', sUp, 0, speed, -summary.rightDecelMagMps2);
    }
    return pack(
      'right_ramp',
      sUp * Math.cos(rightRad),
      sUp * Math.sin(rightRad),
      speed,
      -summary.rightDecelMagMps2,
    );
  }

  const finalDist = summary.rightTravelDistanceM ?? 0;
  if (isHorizontal) {
    return pack('stopped_on_plane', finalDist, 0, 0, 0);
  }
  return pack(
    'stopped_at_peak',
    finalDist * Math.cos(rightRad),
    summary.maxHeightReachedM,
    0,
    0,
  );
}

// ==================== 1C. 牛頓第一定律：公車車廂慣性與雙參考坐標系模型 ====================

export type BusMotionScenario = 'sudden_start' | 'constant_velocity' | 'emergency_brake';
export type ObserverFrame = 'ground' | 'bus_cabin';
export type PassengerLeanDirection = 'backward' | 'upright' | 'forward';

export interface BusPendulumEquilibrium {
  isValid: boolean;
  accelerationMps2: number;
  gravity: number;
  tanAngleMagnitude: number;
  /** 帶符號偏角（度）：車向右加速為負（擺錘往後方偏轉），等速為 0°，減速煞車為正（往前偏轉） */
  pendulumAngleDeg: number;
  pendulumAngleRad: number;
  leanDirection: PassengerLeanDirection;
  tensionRatioToWeight: number;
  angleState: PhysicalState<number>;
}

/**
 * 計算公車在加速度 a_bus（向右前進為正，煞車減速為負）時車內懸吊單擺平衡偏角。
 * 嚴格滿足 tan(|θ|) = |a| / g、正負對稱性 θ(-a) = -θ(+a) 與等速 a=0 時的可觀察零值 0°。
 */
export function computeBusPendulumEquilibrium(
  accelerationMps2: number,
  gravity = M12_DEFAULT_GRAVITY,
): BusPendulumEquilibrium {
  if (!Number.isFinite(accelerationMps2) || !Number.isFinite(gravity) || gravity <= 0) {
    const reason = '公車加速度須為有限實數且重力加速度須大於 0';
    return {
      isValid: false,
      accelerationMps2,
      gravity,
      tanAngleMagnitude: NaN,
      pendulumAngleDeg: NaN,
      pendulumAngleRad: NaN,
      leanDirection: 'upright',
      tensionRatioToWeight: NaN,
      angleState: physicalInvalid(reason),
    };
  }

  const cleanAccel = Math.abs(accelerationMps2) <= EPSILON ? 0 : accelerationMps2;
  const pendulumAngleRad = cleanAccel === 0 ? 0 : Math.atan2(-cleanAccel, gravity);
  const pendulumAngleDeg = normalizeZero((pendulumAngleRad * 180) / Math.PI);
  const tanAngleMagnitude = Math.abs(cleanAccel) / gravity;
  const tensionRatioToWeight = Math.hypot(1, tanAngleMagnitude);
  const leanDirection: PassengerLeanDirection =
    cleanAccel > 0 ? 'backward' : cleanAccel < 0 ? 'forward' : 'upright';

  return {
    isValid: true,
    accelerationMps2: cleanAccel,
    gravity,
    tanAngleMagnitude,
    pendulumAngleDeg,
    pendulumAngleRad,
    leanDirection,
    tensionRatioToWeight,
    angleState: physicalValue(pendulumAngleDeg, { unit: '°', precision: 1 }),
  };
}

export interface BusMotionConfig {
  scenario: BusMotionScenario;
  observerFrame: ObserverFrame;
  /** 加速或減速量值 (>= 0，預設啟動 2.8、等速 0、煞車 3.5 m/s²) */
  accelerationMagMps2?: number;
  /** 等速或煞車前初速 (m/s，預設 12 m/s) */
  cruiseSpeedMps?: number;
  /** 單擺擺長 (m，預設 0.6) */
  pendulumLengthM?: number;
  gravity?: number;
}

export interface BusMotionSample {
  isValid: boolean;
  timeS: number;
  scenario: BusMotionScenario;
  observerFrame: ObserverFrame;
  busPositionXM: number;
  busVelocityMps: number;
  busAccelerationMps2: number;
  pendulumAngleDeg: number;
  pendulumAngleRad: number;
  leanDirection: PassengerLeanDirection;
  bobRelXM: number;
  bobRelYM: number;
  bobWorldXM: number;
  busXInFrameXM: number;
  roadOffsetInFrameXM: number;
  hasStoppedAfterBrake: boolean;
  angleState: PhysicalState<number>;
  velocityState: PhysicalState<number>;
}

/**
 * 查詢公車在指定情境與觀察者參考系下於時刻 t 的運動與單擺狀態。
 */
export function sampleBusMotionAtTime(
  config: BusMotionConfig,
  timeS: number,
): BusMotionSample {
  const gravity = config.gravity ?? M12_DEFAULT_GRAVITY;
  const pendulumLengthM = config.pendulumLengthM ?? 0.6;
  const cruiseSpeedMps = config.cruiseSpeedMps ?? 12;
  const defaultMag =
    config.scenario === 'sudden_start'
      ? 2.8
      : config.scenario === 'emergency_brake'
        ? 3.5
        : 0;
  const accelMag = config.accelerationMagMps2 ?? defaultMag;

  if (
    !Number.isFinite(timeS) ||
    !Number.isFinite(accelMag) ||
    !Number.isFinite(cruiseSpeedMps) ||
    !Number.isFinite(pendulumLengthM) ||
    !Number.isFinite(gravity) ||
    timeS < 0 ||
    accelMag < 0 ||
    cruiseSpeedMps < 0 ||
    pendulumLengthM <= 0 ||
    gravity <= 0
  ) {
    const reason = '公車參數或模擬時間無效';
    return {
      isValid: false,
      timeS,
      scenario: config.scenario,
      observerFrame: config.observerFrame,
      busPositionXM: NaN,
      busVelocityMps: NaN,
      busAccelerationMps2: NaN,
      pendulumAngleDeg: NaN,
      pendulumAngleRad: NaN,
      leanDirection: 'upright',
      bobRelXM: NaN,
      bobRelYM: NaN,
      bobWorldXM: NaN,
      busXInFrameXM: NaN,
      roadOffsetInFrameXM: NaN,
      hasStoppedAfterBrake: false,
      angleState: physicalInvalid(reason),
      velocityState: physicalInvalid(reason),
    };
  }

  let busPositionXM = 0;
  let busVelocityMps = 0;
  let busAccelerationMps2 = 0;
  let hasStoppedAfterBrake = false;

  if (config.scenario === 'sudden_start') {
    busAccelerationMps2 = accelMag;
    busVelocityMps = accelMag * timeS;
    busPositionXM = 0.5 * accelMag * timeS * timeS;
  } else if (config.scenario === 'constant_velocity') {
    busAccelerationMps2 = 0;
    busVelocityMps = cruiseSpeedMps;
    busPositionXM = cruiseSpeedMps * timeS;
  } else {
    // 緊急煞車：減速至靜止後加速度歸零、擺錘回垂
    if (accelMag <= EPSILON || cruiseSpeedMps <= EPSILON) {
      busAccelerationMps2 = 0;
      busVelocityMps = cruiseSpeedMps;
      busPositionXM = cruiseSpeedMps * timeS;
      hasStoppedAfterBrake = cruiseSpeedMps <= EPSILON;
    } else {
      const stopTimeS = cruiseSpeedMps / accelMag;
      if (timeS < stopTimeS) {
        busAccelerationMps2 = -accelMag;
        busVelocityMps = cruiseSpeedMps - accelMag * timeS;
        busPositionXM = cruiseSpeedMps * timeS - 0.5 * accelMag * timeS * timeS;
      } else {
        busAccelerationMps2 = 0;
        busVelocityMps = 0;
        busPositionXM = (cruiseSpeedMps * cruiseSpeedMps) / (2 * accelMag);
        hasStoppedAfterBrake = true;
      }
    }
  }

  const eq = computeBusPendulumEquilibrium(busAccelerationMps2, gravity);
  const bobRelXM = normalizeZero(pendulumLengthM * Math.sin(eq.pendulumAngleRad));
  const bobRelYM = normalizeZero(-pendulumLengthM * Math.cos(eq.pendulumAngleRad));

  return {
    isValid: true,
    timeS,
    scenario: config.scenario,
    observerFrame: config.observerFrame,
    busPositionXM: normalizeZero(busPositionXM),
    busVelocityMps: normalizeZero(busVelocityMps),
    busAccelerationMps2: eq.accelerationMps2,
    pendulumAngleDeg: eq.pendulumAngleDeg,
    pendulumAngleRad: eq.pendulumAngleRad,
    leanDirection: eq.leanDirection,
    bobRelXM,
    bobRelYM,
    bobWorldXM: normalizeZero(busPositionXM + bobRelXM),
    busXInFrameXM: config.observerFrame === 'ground' ? normalizeZero(busPositionXM) : 0,
    roadOffsetInFrameXM:
      config.observerFrame === 'ground' ? 0 : normalizeZero(-busPositionXM),
    hasStoppedAfterBrake,
    angleState: eq.angleState,
    velocityState: physicalValue(normalizeZero(busVelocityMps), {
      unit: 'm/s',
      precision: 2,
    }),
  };
}

// ==================== 2. 牛頓第二定律：滑車－定滑輪控制變因系統 ====================

export type PulleyExperimentMode = 'fixed_total_mass' | 'fixed_force';

export interface PulleySystemConfig {
  mode: PulleyExperimentMode;
  cartMassKg: number;
  hangingMassKg: number;
  frictionForceN?: number;
  gravity?: number;
  trackLengthM?: number;
}

export interface PulleyTrialResult {
  isValid: boolean;
  mode: PulleyExperimentMode;
  cartMassKg: number;
  hangingMassKg: number;
  totalMassKg: number;
  inverseTotalMassPerKg: number;
  drivingForceN: number;
  frictionForceN: number;
  accelerationMps2: number;
  tensionN: number;
  cartWeightN: number;
  cartNormalN: number;
  cartNetForceN: number;
  hangingWeightN: number;
  hangingNetForceN: number;
  timeToTrackEndS: number | null;
  accelerationState: PhysicalState<number>;
  tensionState: PhysicalState<number>;
  drivingForceState: PhysicalState<number>;
}

export const PULLEY_CONTROL_PRESETS = {
  /** 模式一：固定系統總質量 1.00 kg（空車 0.50 kg + 5 枚 0.10 kg 砝碼自由移轉） */
  cartBaseMassKg: 0.5,
  unitWeightMassKg: 0.1,
  fixedTotalWeightsCount: 5,
  fixedTotalMassKg: 1.0,
  /** 模式二：預設固定吊盤砝碼 0.20 kg（F = 1.96 N） */
  defaultFixedHangerMassKg: 0.2,
  trackLengthM: 1.2,
} as const;

/**
 * 計算水平滑車－定滑輪耦合系統的物理量與兩隔離體受力分解（FBD）。
 * 凡懸掛質量 > 0 一律直接委派 mechanicsEngine.ts 之 computeCoupledPulleySystem。
 */
export function evaluatePulleyTrial(config: PulleySystemConfig): PulleyTrialResult {
  const { mode, cartMassKg, hangingMassKg } = config;
  const frictionForceN = config.frictionForceN ?? 0;
  const gravity = config.gravity ?? M12_DEFAULT_GRAVITY;
  const trackLengthM = config.trackLengthM ?? PULLEY_CONTROL_PRESETS.trackLengthM;

  const fail = (reason: string): PulleyTrialResult => ({
    isValid: false,
    mode,
    cartMassKg,
    hangingMassKg,
    totalMassKg: NaN,
    inverseTotalMassPerKg: NaN,
    drivingForceN: NaN,
    frictionForceN,
    accelerationMps2: NaN,
    tensionN: NaN,
    cartWeightN: NaN,
    cartNormalN: NaN,
    cartNetForceN: NaN,
    hangingWeightN: NaN,
    hangingNetForceN: NaN,
    timeToTrackEndS: null,
    accelerationState: physicalInvalid(reason),
    tensionState: physicalInvalid(reason),
    drivingForceState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(cartMassKg) ||
    !Number.isFinite(hangingMassKg) ||
    !Number.isFinite(frictionForceN) ||
    !Number.isFinite(gravity) ||
    !Number.isFinite(trackLengthM) ||
    cartMassKg <= 0 ||
    hangingMassKg < 0 ||
    frictionForceN < 0 ||
    gravity <= 0 ||
    trackLengthM <= 0
  ) {
    return fail('滑車質量、軌道長與重力須大於 0，吊掛質量與摩擦力不可為負');
  }

  const totalMassKg = cartMassKg + hangingMassKg;
  const inverseTotalMassPerKg = 1 / totalMassKg;
  const cartWeightN = cartMassKg * gravity;

  // 懸掛砝碼為 0 時屬有效零拉力對照點 (F = 0, a = 0)
  if (hangingMassKg === 0) {
    return {
      isValid: true,
      mode,
      cartMassKg,
      hangingMassKg: 0,
      totalMassKg,
      inverseTotalMassPerKg,
      drivingForceN: 0,
      frictionForceN,
      accelerationMps2: 0,
      tensionN: 0,
      cartWeightN,
      cartNormalN: cartWeightN,
      cartNetForceN: 0,
      hangingWeightN: 0,
      hangingNetForceN: 0,
      timeToTrackEndS: null,
      accelerationState: physicalValue(0, { unit: 'm/s²', precision: 3 }),
      tensionState: physicalValue(0, { unit: 'N', precision: 3 }),
      drivingForceState: physicalValue(0, { unit: 'N', precision: 3 }),
    };
  }

  const coupled = computeCoupledPulleySystem({
    cartMassKg,
    hangingMassKg,
    frictionForceN,
    gravity,
  });

  if (coupled.state.kind !== 'value') {
    return fail('耦合滑輪系統輸入參數無效');
  }

  const a = coupled.accelerationMps2;
  const T = coupled.tensionN;
  const drivingForceN = coupled.drivingForceN;
  const timeToTrackEndS = a > EPSILON ? Math.sqrt((2 * trackLengthM) / a) : null;

  return {
    isValid: true,
    mode,
    cartMassKg,
    hangingMassKg,
    totalMassKg,
    inverseTotalMassPerKg,
    drivingForceN,
    frictionForceN,
    accelerationMps2: a,
    tensionN: T,
    cartWeightN,
    cartNormalN: cartWeightN,
    cartNetForceN: cartMassKg * a,
    hangingWeightN: drivingForceN,
    hangingNetForceN: hangingMassKg * a,
    timeToTrackEndS,
    accelerationState: coupled.state,
    tensionState: physicalValue(T, { unit: 'N', precision: 3 }),
    drivingForceState: physicalValue(drivingForceN, { unit: 'N', precision: 3 }),
  };
}

export interface PulleyMotionSample {
  isValid: boolean;
  timeS: number;
  displacementM: number;
  velocityMps: number;
  accelerationMps2: number;
  reachedTrackEnd: boolean;
}

/**
 * 查詢滑車－砝碼系統在時刻 t 的位移與速度（到達軌道終點後停止）。
 */
export function samplePulleyMotionAtTime(
  config: PulleySystemConfig,
  timeS: number,
): PulleyMotionSample {
  const trial = evaluatePulleyTrial(config);
  const trackLengthM = config.trackLengthM ?? PULLEY_CONTROL_PRESETS.trackLengthM;

  if (!trial.isValid || !Number.isFinite(timeS) || timeS < 0) {
    return {
      isValid: false,
      timeS,
      displacementM: NaN,
      velocityMps: NaN,
      accelerationMps2: NaN,
      reachedTrackEnd: false,
    };
  }

  if (trial.accelerationMps2 <= EPSILON || trial.timeToTrackEndS === null) {
    return {
      isValid: true,
      timeS,
      displacementM: 0,
      velocityMps: 0,
      accelerationMps2: 0,
      reachedTrackEnd: false,
    };
  }

  if (timeS >= trial.timeToTrackEndS) {
    return {
      isValid: true,
      timeS,
      displacementM: trackLengthM,
      velocityMps: 0,
      accelerationMps2: 0,
      reachedTrackEnd: true,
    };
  }

  return {
    isValid: true,
    timeS,
    displacementM: normalizeZero(0.5 * trial.accelerationMps2 * timeS * timeS),
    velocityMps: normalizeZero(trial.accelerationMps2 * timeS),
    accelerationMps2: trial.accelerationMps2,
    reachedTrackEnd: false,
  };
}

/**
 * 在「固定總質量」模式下，在滑車與吊盤之間一鍵移轉指定數量的標準砝碼。
 */
export function transferPulleyWeights(input: {
  cartWeightCount: number;
  hangingWeightCount: number;
  direction: 'cart_to_hanger' | 'hanger_to_cart';
  minCartWeights?: number;
  minHangingWeights?: number;
}): { cartWeightCount: number; hangingWeightCount: number; changed: boolean } {
  const minCart = input.minCartWeights ?? 0;
  const minHang = input.minHangingWeights ?? 1;

  if (input.direction === 'cart_to_hanger') {
    if (input.cartWeightCount <= minCart) {
      return {
        cartWeightCount: input.cartWeightCount,
        hangingWeightCount: input.hangingWeightCount,
        changed: false,
      };
    }
    return {
      cartWeightCount: input.cartWeightCount - 1,
      hangingWeightCount: input.hangingWeightCount + 1,
      changed: true,
    };
  }

  if (input.hangingWeightCount <= minHang) {
    return {
      cartWeightCount: input.cartWeightCount,
      hangingWeightCount: input.hangingWeightCount,
      changed: false,
    };
  }
  return {
    cartWeightCount: input.cartWeightCount + 1,
    hangingWeightCount: input.hangingWeightCount - 1,
    changed: true,
  };
}

export interface PulleySeriesAnalysis {
  mode: PulleyExperimentMode;
  sampleCount: number;
  regression: LinearRegressionResult | null;
  passesThroughOrigin: boolean;
  /** 模式一：理論斜率 1/M_tot (kg⁻¹)；模式二：理論斜率 F (N) */
  theoreticalSlope: number | null;
  /** 模式二：各組 a * M_tot 乘積最大相對誤差 */
  inverseProductMaxRelError: number | null;
}

/**
 * 分析多組滑車實驗採集數據的線性回歸斜率、截距是否過原點及反比乘積一致性。
 */
export function analyzePulleySeries(
  trials: readonly PulleyTrialResult[],
  mode: PulleyExperimentMode,
): PulleySeriesAnalysis {
  const validTrials = trials.filter((t) => t.isValid);
  if (validTrials.length === 0) {
    return {
      mode,
      sampleCount: 0,
      regression: null,
      passesThroughOrigin: false,
      theoreticalSlope: null,
      inverseProductMaxRelError: null,
    };
  }

  const points = validTrials.map((t) => ({
    x: mode === 'fixed_total_mass' ? t.drivingForceN : t.inverseTotalMassPerKg,
    y: t.accelerationMps2,
  }));

  const regression = computeLinearRegression(points, 3);
  const passesThroughOrigin =
    regression !== null &&
    Math.abs(regression.intercept) <= 1e-4 &&
    regression.r2 >= 0.999;

  if (mode === 'fixed_total_mass') {
    const meanTotalMass =
      validTrials.reduce((sum, t) => sum + t.totalMassKg, 0) / validTrials.length;
    return {
      mode,
      sampleCount: validTrials.length,
      regression,
      passesThroughOrigin,
      theoreticalSlope: meanTotalMass > 0 ? 1 / meanTotalMass : null,
      inverseProductMaxRelError: null,
    };
  }

  const refForce = validTrials[0].drivingForceN;
  let maxRelError = 0;
  for (const t of validTrials) {
    const product = t.accelerationMps2 * t.totalMassKg;
    const denom = Math.max(EPSILON, Math.abs(t.drivingForceN));
    maxRelError = Math.max(maxRelError, Math.abs(product - t.drivingForceN) / denom);
  }

  return {
    mode,
    sampleCount: validTrials.length,
    regression,
    passesThroughOrigin,
    theoreticalSlope: refForce,
    inverseProductMaxRelError: maxRelError,
  };
}

/**
 * 將滑車試驗結果轉換為可供 LivePlotter / DataTable / CSVExporter 使用之 DataPoint。
 */
export function buildPulleyPlotDataPoint(
  id: string,
  trial: PulleyTrialResult,
  xAxisKind: 'force' | 'total_mass' | 'inv_mass',
  note?: string,
): DataPoint {
  const xVal =
    xAxisKind === 'force'
      ? trial.drivingForceN
      : xAxisKind === 'total_mass'
        ? trial.totalMassKg
        : trial.inverseTotalMassPerKg;

  return {
    id,
    t: normalizeZero(xVal),
    series: {
      acceleration: trial.accelerationState,
      tension: trial.tensionState,
      force: trial.drivingForceState,
      totalMass: physicalValue(trial.totalMassKg, { unit: 'kg', precision: 2 }),
    },
    note,
  };
}

// ==================== 3 & 4. 供 T30 子實驗 3/4 復用之電梯視重與牛頓第三定律純函式 ====================

export type ElevatorWeightRegime = 'normal' | 'heavier' | 'lighter' | 'weightless';

export interface ElevatorAnalysisInput {
  massKg: number;
  elevatorAccelUpMps2: number;
  gravity?: number;
}

export interface ElevatorAnalysisResult {
  isValid: boolean;
  trueMassKgw: number;
  trueWeightN: number;
  apparentWeightN: number;
  apparentMassKgw: number;
  netForceN: number;
  regime: ElevatorWeightRegime | null;
  isWeightlessOrSeparated: boolean;
  apparentMassState: PhysicalState<number>;
  netForceState: PhysicalState<number>;
}

/**
 * 封裝並復用 mechanicsEngine.ts 之 computeElevatorApparentWeight，
 * 補充超重／減重／正常／失重狀態判定與合力 N - W = ma。
 */
export function analyzeElevatorApparentWeight(
  input: ElevatorAnalysisInput,
): ElevatorAnalysisResult {
  const gravity = input.gravity ?? M12_DEFAULT_GRAVITY;
  const base = computeElevatorApparentWeight({
    massKg: input.massKg,
    elevatorAccelUpMps2: input.elevatorAccelUpMps2,
    gravity,
  });

  if (base.state.kind !== 'value') {
    return {
      isValid: false,
      trueMassKgw: input.massKg,
      trueWeightN: NaN,
      apparentWeightN: NaN,
      apparentMassKgw: NaN,
      netForceN: NaN,
      regime: null,
      isWeightlessOrSeparated: false,
      apparentMassState: base.state,
      netForceState: base.state,
    };
  }

  const netForceN = normalizeZero(base.apparentWeightN - base.trueWeightN);
  let regime: ElevatorWeightRegime = 'normal';
  if (base.isWeightlessOrSeparated) {
    regime = 'weightless';
  } else if (netForceN > EPSILON) {
    regime = 'heavier';
  } else if (netForceN < -EPSILON) {
    regime = 'lighter';
  }

  return {
    isValid: true,
    trueMassKgw: input.massKg,
    trueWeightN: base.trueWeightN,
    apparentWeightN: base.apparentWeightN,
    apparentMassKgw: base.apparentMassKgw,
    netForceN,
    regime,
    isWeightlessOrSeparated: base.isWeightlessOrSeparated,
    apparentMassState: base.state,
    netForceState: physicalValue(netForceN, { unit: 'N', precision: 2 }),
  };
}

export interface ElevatorMotionSample {
  isValid: boolean;
  timeS: number;
  heightM: number;
  velocityUpMps: number;
  accelerationUpMps2: number;
  analysis: ElevatorAnalysisResult;
}

/**
 * 查詢電梯在時刻 t 的高度、垂直速度與視重分析。
 */
export function sampleElevatorMotionAtTime(
  input: ElevatorAnalysisInput & {
    timeS: number;
    initialVelocityUpMps?: number;
    initialHeightM?: number;
  },
): ElevatorMotionSample {
  const v0 = input.initialVelocityUpMps ?? 0;
  const h0 = input.initialHeightM ?? 0;
  const analysis = analyzeElevatorApparentWeight(input);

  if (
    !analysis.isValid ||
    !Number.isFinite(input.timeS) ||
    !Number.isFinite(v0) ||
    !Number.isFinite(h0) ||
    input.timeS < 0
  ) {
    return {
      isValid: false,
      timeS: input.timeS,
      heightM: NaN,
      velocityUpMps: NaN,
      accelerationUpMps2: NaN,
      analysis,
    };
  }

  const a = input.elevatorAccelUpMps2;
  const t = input.timeS;
  return {
    isValid: true,
    timeS: t,
    heightM: normalizeZero(h0 + v0 * t + 0.5 * a * t * t),
    velocityUpMps: normalizeZero(v0 + a * t),
    accelerationUpMps2: normalizeZero(a),
    analysis,
  };
}

export interface DualSpringScalePullResult {
  isValid: boolean;
  /** 甲（左秤）拉乙（右秤）的作用力（向左為負） */
  forceAonBN: number;
  /** 乙（右秤）拉甲（左秤）的反作用力（向右為正） */
  forceBonAN: number;
  scaleAReadingN: number;
  scaleBReadingN: number;
  magnitudeRatio: number | null;
  actsOnDifferentObjects: boolean;
  scaleAState: PhysicalState<number>;
  scaleBState: PhysicalState<number>;
}

/**
 * 雙彈簧秤對拉模型（牛頓第三運動定律）：兩秤讀數恆等大反向且作用於不同物體。
 */
export function computeDualSpringScalePull(input: {
  pullForceN: number;
  maxScaleN?: number;
}): DualSpringScalePullResult {
  const { pullForceN, maxScaleN } = input;
  if (
    !Number.isFinite(pullForceN) ||
    pullForceN < 0 ||
    (maxScaleN !== undefined && (!Number.isFinite(maxScaleN) || maxScaleN <= 0))
  ) {
    const reason = '對拉施力不可為負且量程須大於 0';
    return {
      isValid: false,
      forceAonBN: NaN,
      forceBonAN: NaN,
      scaleAReadingN: NaN,
      scaleBReadingN: NaN,
      magnitudeRatio: null,
      actsOnDifferentObjects: true,
      scaleAState: physicalInvalid(reason),
      scaleBState: physicalInvalid(reason),
    };
  }

  if (maxScaleN !== undefined && pullForceN > maxScaleN + EPSILON) {
    const reason = '超出彈簧秤量程上限（超限非線性未納入模型）';
    return {
      isValid: true,
      forceAonBN: -pullForceN,
      forceBonAN: pullForceN,
      scaleAReadingN: NaN,
      scaleBReadingN: NaN,
      magnitudeRatio: 1,
      actsOnDifferentObjects: true,
      scaleAState: physicalUnmodeled(reason, { unit: 'N' }),
      scaleBState: physicalUnmodeled(reason, { unit: 'N' }),
    };
  }

  const cleanForce = normalizeZero(pullForceN);
  return {
    isValid: true,
    forceAonBN: normalizeZero(-cleanForce),
    forceBonAN: cleanForce,
    scaleAReadingN: cleanForce,
    scaleBReadingN: cleanForce,
    magnitudeRatio: 1,
    actsOnDifferentObjects: true,
    scaleAState: physicalValue(cleanForce, { unit: 'N', precision: 2 }),
    scaleBState: physicalValue(cleanForce, { unit: 'N', precision: 2 }),
  };
}

export interface IcePushResult {
  isValid: boolean;
  massAKg: number;
  massBKg: number;
  pushForceN: number;
  pushDurationS: number;
  /** 乙推甲之力（向左為負） */
  forceOnAN: number;
  /** 甲推乙之力（向右為正） */
  forceOnBN: number;
  forceMagnitudeRatioAtoB: number | null;
  accelAMps2: number;
  accelBMps2: number;
  accelMagnitudeRatioAtoB: number | null;
  finalVelocityAMps: number;
  finalVelocityBMps: number;
  totalMomentumKgmps: number;
  accelAState: PhysicalState<number>;
  accelBState: PhysicalState<number>;
}

/**
 * 冰面互推模型：受力大小恆 1:1 等大反向，加速度大小比為質量反比 (|a_A|/|a_B| = m_B/m_A)。
 */
export function computeIcePushInteraction(input: {
  massAKg: number;
  massBKg: number;
  pushForceN: number;
  pushDurationS?: number;
}): IcePushResult {
  const { massAKg, massBKg, pushForceN } = input;
  const pushDurationS = input.pushDurationS ?? 0.5;

  if (
    !Number.isFinite(massAKg) ||
    !Number.isFinite(massBKg) ||
    !Number.isFinite(pushForceN) ||
    !Number.isFinite(pushDurationS) ||
    massAKg <= 0 ||
    massBKg <= 0 ||
    pushForceN < 0 ||
    pushDurationS <= 0
  ) {
    const reason = '甲乙質量與推力時間須大於 0，推力大小不可為負';
    return {
      isValid: false,
      massAKg,
      massBKg,
      pushForceN,
      pushDurationS,
      forceOnAN: NaN,
      forceOnBN: NaN,
      forceMagnitudeRatioAtoB: null,
      accelAMps2: NaN,
      accelBMps2: NaN,
      accelMagnitudeRatioAtoB: null,
      finalVelocityAMps: NaN,
      finalVelocityBMps: NaN,
      totalMomentumKgmps: NaN,
      accelAState: physicalInvalid(reason),
      accelBState: physicalInvalid(reason),
    };
  }

  const cleanForce = normalizeZero(pushForceN);
  const forceOnAN = normalizeZero(-cleanForce);
  const forceOnBN = cleanForce;
  const accelAMps2 = normalizeZero(forceOnAN / massAKg);
  const accelBMps2 = normalizeZero(forceOnBN / massBKg);
  const finalVelocityAMps = normalizeZero(accelAMps2 * pushDurationS);
  const finalVelocityBMps = normalizeZero(accelBMps2 * pushDurationS);
  const totalMomentumKgmps = normalizeZero(
    massAKg * finalVelocityAMps + massBKg * finalVelocityBMps,
  );

  return {
    isValid: true,
    massAKg,
    massBKg,
    pushForceN: cleanForce,
    pushDurationS,
    forceOnAN,
    forceOnBN,
    forceMagnitudeRatioAtoB: 1,
    accelAMps2,
    accelBMps2,
    accelMagnitudeRatioAtoB: cleanForce === 0 ? null : massBKg / massAKg,
    finalVelocityAMps,
    finalVelocityBMps,
    totalMomentumKgmps,
    accelAState: physicalValue(Math.abs(accelAMps2), { unit: 'm/s²', precision: 2 }),
    accelBState: physicalValue(Math.abs(accelBMps2), { unit: 'm/s²', precision: 2 }),
  };
}

export interface IcePushSample {
  isValid: boolean;
  timeS: number;
  isPushing: boolean;
  posAXM: number;
  posBXM: number;
  velAMps: number;
  velBMps: number;
  accelAMps2: number;
  accelBMps2: number;
  totalMomentumKgmps: number;
}

/**
 * 查詢冰面互推在時刻 t 的甲乙位置、速度與即時加速度。
 */
export function sampleIcePushAtTime(input: {
  massAKg: number;
  massBKg: number;
  pushForceN: number;
  pushDurationS?: number;
  timeS: number;
  initialHalfGapM?: number;
}): IcePushSample {
  const base = computeIcePushInteraction(input);
  const halfGap = input.initialHalfGapM ?? 0.35;

  if (
    !base.isValid ||
    !Number.isFinite(input.timeS) ||
    !Number.isFinite(halfGap) ||
    input.timeS < 0 ||
    halfGap < 0
  ) {
    return {
      isValid: false,
      timeS: input.timeS,
      isPushing: false,
      posAXM: NaN,
      posBXM: NaN,
      velAMps: NaN,
      velBMps: NaN,
      accelAMps2: NaN,
      accelBMps2: NaN,
      totalMomentumKgmps: NaN,
    };
  }

  const t = input.timeS;
  if (t <= base.pushDurationS) {
    const posAXM = -halfGap + 0.5 * base.accelAMps2 * t * t;
    const posBXM = halfGap + 0.5 * base.accelBMps2 * t * t;
    const velAMps = base.accelAMps2 * t;
    const velBMps = base.accelBMps2 * t;
    return {
      isValid: true,
      timeS: t,
      isPushing: base.pushForceN > 0,
      posAXM: normalizeZero(posAXM),
      posBXM: normalizeZero(posBXM),
      velAMps: normalizeZero(velAMps),
      velBMps: normalizeZero(velBMps),
      accelAMps2: base.accelAMps2,
      accelBMps2: base.accelBMps2,
      totalMomentumKgmps: normalizeZero(base.massAKg * velAMps + base.massBKg * velBMps),
    };
  }

  const dtGlide = t - base.pushDurationS;
  const xAPushEnd =
    -halfGap + 0.5 * base.accelAMps2 * base.pushDurationS * base.pushDurationS;
  const xBPushEnd =
    halfGap + 0.5 * base.accelBMps2 * base.pushDurationS * base.pushDurationS;
  const posAXM = xAPushEnd + base.finalVelocityAMps * dtGlide;
  const posBXM = xBPushEnd + base.finalVelocityBMps * dtGlide;

  return {
    isValid: true,
    timeS: t,
    isPushing: false,
    posAXM: normalizeZero(posAXM),
    posBXM: normalizeZero(posBXM),
    velAMps: base.finalVelocityAMps,
    velBMps: base.finalVelocityBMps,
    accelAMps2: 0,
    accelBMps2: 0,
    totalMomentumKgmps: normalizeZero(
      base.massAKg * base.finalVelocityAMps + base.massBKg * base.finalVelocityBMps,
    ),
  };
}

export interface RocketThrustResult {
  isValid: boolean;
  /** 氣體反作用於火箭之推力（向上為正） */
  thrustOnRocketN: number;
  /** 火箭推擠排氣之作用力（向下為負） */
  forceOnExhaustN: number;
  /** 無重力太空中之推進加速度 (m/s²) */
  spaceAccelerationMps2: number;
  /** 計入重力時之淨垂直加速度 (m/s²) */
  netVerticalAccelerationMps2: number;
  thrustState: PhysicalState<number>;
}

/**
 * 火箭噴氣推進模型（作用力＝火箭對燃氣向下噴射力，反作用力＝燃氣對火箭向上推力）。
 */
export function computeRocketThrust(input: {
  exhaustMassRateKgPerS: number;
  exhaustSpeedMps: number;
  rocketMassKg: number;
  gravity?: number;
}): RocketThrustResult {
  const { exhaustMassRateKgPerS, exhaustSpeedMps, rocketMassKg } = input;
  const gravity = input.gravity ?? M12_DEFAULT_GRAVITY;

  if (
    !Number.isFinite(exhaustMassRateKgPerS) ||
    !Number.isFinite(exhaustSpeedMps) ||
    !Number.isFinite(rocketMassKg) ||
    !Number.isFinite(gravity) ||
    exhaustMassRateKgPerS < 0 ||
    exhaustSpeedMps < 0 ||
    rocketMassKg <= 0 ||
    gravity < 0
  ) {
    const reason = '火箭質量須大於 0，噴氣率、噴氣速率與重力不可為負';
    return {
      isValid: false,
      thrustOnRocketN: NaN,
      forceOnExhaustN: NaN,
      spaceAccelerationMps2: NaN,
      netVerticalAccelerationMps2: NaN,
      thrustState: physicalInvalid(reason),
    };
  }

  const thrustOnRocketN = normalizeZero(exhaustMassRateKgPerS * exhaustSpeedMps);
  const forceOnExhaustN = normalizeZero(-thrustOnRocketN);
  const spaceAccelerationMps2 = normalizeZero(thrustOnRocketN / rocketMassKg);
  const netVerticalAccelerationMps2 = normalizeZero(spaceAccelerationMps2 - gravity);

  return {
    isValid: true,
    thrustOnRocketN,
    forceOnExhaustN,
    spaceAccelerationMps2,
    netVerticalAccelerationMps2,
    thrustState: physicalValue(thrustOnRocketN, { unit: 'N', precision: 2 }),
  };
}
