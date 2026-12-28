/**
 * M13 圓周運動與萬有引力純運算引擎（零 React / DOM 依賴）
 * 只讀復用 src/engines/mechanicsEngine.ts 之圓周運動、萬有引力與 Velocity Verlet 2D 軌道積分器。
 */
import {
  analyzeOrbitConservation,
  computeUniformCircularMotion,
  computeUniversalGravitation,
  simulateCentralGravityOrbit2D,
  type BodyState2D,
  type OrbitConservationSummary,
  type OrbitStepTelemetry,
  type Vector2D,
} from '../../engines/mechanicsEngine';
import {
  physicalInvalid,
  physicalUnmodeled,
  physicalValue,
  type PhysicalState,
} from '../../types/simulation';

const EPSILON = 1e-9;
const DEFAULT_GRAVITY = 9.8;

export type RotationDirection = 'ccw' | 'cw';

function normalizeAngleDeg(angleDeg: number): number {
  const mod = angleDeg % 360;
  return mod < 0 ? mod + 360 : mod;
}

function shortestSignedAngleDiffDeg(actualDeg: number, targetDeg: number): number {
  const diff = normalizeAngleDeg(actualDeg - targetDeg);
  return diff > 180 ? diff - 360 : diff;
}

function cleanNearZero(value: number, threshold = 1e-12): number {
  return Math.abs(value) <= threshold ? 0 : value;
}

function getQuadrantLabel(angleDeg: number): string {
  const norm = normalizeAngleDeg(angleDeg);
  if (Math.abs(norm) < 1e-6 || Math.abs(norm - 360) < 1e-6) return '+x 軸 (0°)';
  if (Math.abs(norm - 90) < 1e-6) return '+y 軸 (90°)';
  if (Math.abs(norm - 180) < 1e-6) return '-x 軸 (180°)';
  if (Math.abs(norm - 270) < 1e-6) return '-y 軸 (270°)';
  if (norm < 90) return '第一象限';
  if (norm < 180) return '第二象限';
  if (norm < 270) return '第三象限';
  return '第四象限';
}

// ==================== 1. 等速率圓周運動與「剪斷細繩」切線飛出 ====================

export interface CircularMotionSampleInput {
  massKg: number;
  radiusM: number;
  speedMps?: number;
  frequencyHz?: number;
  periodS?: number;
  initialAngleDeg?: number;
  timeS?: number;
  direction?: RotationDirection;
}

export interface CircularMotionSampleResult {
  isValid: boolean;
  direction: RotationDirection;
  angleDeg: number;
  angleRad: number;
  radiusM: number;
  massKg: number;
  speedMps: number;
  frequencyHz: number;
  periodS: number;
  angularSpeedRadPerS: number;
  centripetalAccelMps2: number;
  centripetalForceN: number;
  positionM: Vector2D;
  velocityMps: Vector2D;
  centripetalAccelVecMps2: Vector2D;
  centripetalForceVecN: Vector2D;
  radialUnit: Vector2D;
  tangentUnit: Vector2D;
  velocityDotAccel: number;
  velocityDotRadius: number;
  isOrthogonal: boolean;
  quadrantLabel: string;
  centripetalForceState: PhysicalState<number>;
  speedState: PhysicalState<number>;
  accelState: PhysicalState<number>;
  angleState: PhysicalState<number>;
}

/**
 * 依時間取樣等速率圓周運動狀態，並嚴格驗證切線速度與向心加速度正交 (v · ac = 0)
 */
export function sampleUniformCircularMotionState(
  input: CircularMotionSampleInput,
): CircularMotionSampleResult {
  const initialAngleDeg = input.initialAngleDeg ?? 0;
  const timeS = input.timeS ?? 0;
  const direction: RotationDirection = input.direction ?? 'ccw';

  const fail = (reason: string): CircularMotionSampleResult => ({
    isValid: false,
    direction,
    angleDeg: NaN,
    angleRad: NaN,
    radiusM: input.radiusM,
    massKg: input.massKg,
    speedMps: NaN,
    frequencyHz: NaN,
    periodS: NaN,
    angularSpeedRadPerS: NaN,
    centripetalAccelMps2: NaN,
    centripetalForceN: NaN,
    positionM: { x: NaN, y: NaN },
    velocityMps: { x: NaN, y: NaN },
    centripetalAccelVecMps2: { x: NaN, y: NaN },
    centripetalForceVecN: { x: NaN, y: NaN },
    radialUnit: { x: NaN, y: NaN },
    tangentUnit: { x: NaN, y: NaN },
    velocityDotAccel: NaN,
    velocityDotRadius: NaN,
    isOrthogonal: false,
    quadrantLabel: '無效狀態',
    centripetalForceState: physicalInvalid(reason),
    speedState: physicalInvalid(reason),
    accelState: physicalInvalid(reason),
    angleState: physicalInvalid(reason),
  });

  if (!Number.isFinite(initialAngleDeg) || !Number.isFinite(timeS) || timeS < 0) {
    return fail('初始角度須為有限數值且模擬時間不可為負值');
  }

  const ucm = computeUniformCircularMotion({
    massKg: input.massKg,
    radiusM: input.radiusM,
    speedMps: input.speedMps,
    frequencyHz: input.frequencyHz,
    periodS: input.periodS,
  });

  if (ucm.state.kind !== 'value') {
    const reason =
      ucm.state.kind === 'invalid' ? ucm.state.reason : '圓周運動參數不合法';
    return fail(reason);
  }

  const dirSign = direction === 'cw' ? -1 : 1;
  const angularSpeedRadPerS = 2 * Math.PI * ucm.frequencyHz;
  const rawAngleRad = (initialAngleDeg * Math.PI) / 180 + dirSign * angularSpeedRadPerS * timeS;
  const angleDeg = normalizeAngleDeg((rawAngleRad * 180) / Math.PI);
  const angleRad = (angleDeg * Math.PI) / 180;

  const cosA = cleanNearZero(Math.cos(angleRad));
  const sinA = cleanNearZero(Math.sin(angleRad));
  const radialUnit: Vector2D = { x: cosA, y: sinA };
  const tangentUnit: Vector2D = {
    x: cleanNearZero(-dirSign * sinA),
    y: cleanNearZero(dirSign * cosA),
  };

  const positionM: Vector2D = {
    x: cleanNearZero(input.radiusM * radialUnit.x),
    y: cleanNearZero(input.radiusM * radialUnit.y),
  };
  const velocityMps: Vector2D = {
    x: cleanNearZero(ucm.speedMps * tangentUnit.x),
    y: cleanNearZero(ucm.speedMps * tangentUnit.y),
  };
  const centripetalAccelVecMps2: Vector2D = {
    x: cleanNearZero(-ucm.centripetalAccelMps2 * radialUnit.x),
    y: cleanNearZero(-ucm.centripetalAccelMps2 * radialUnit.y),
  };
  const centripetalForceVecN: Vector2D = {
    x: cleanNearZero(-ucm.centripetalForceN * radialUnit.x),
    y: cleanNearZero(-ucm.centripetalForceN * radialUnit.y),
  };

  const velocityDotAccel =
    velocityMps.x * centripetalAccelVecMps2.x +
    velocityMps.y * centripetalAccelVecMps2.y;
  const velocityDotRadius =
    velocityMps.x * positionM.x + velocityMps.y * positionM.y;

  const orthoScale = Math.max(1, ucm.speedMps * ucm.centripetalAccelMps2);
  const isOrthogonal = Math.abs(velocityDotAccel) <= 1e-9 * orthoScale;

  return {
    isValid: true,
    direction,
    angleDeg,
    angleRad,
    radiusM: input.radiusM,
    massKg: input.massKg,
    speedMps: ucm.speedMps,
    frequencyHz: ucm.frequencyHz,
    periodS: ucm.periodS,
    angularSpeedRadPerS,
    centripetalAccelMps2: ucm.centripetalAccelMps2,
    centripetalForceN: ucm.centripetalForceN,
    positionM,
    velocityMps,
    centripetalAccelVecMps2,
    centripetalForceVecN,
    radialUnit,
    tangentUnit,
    velocityDotAccel: cleanNearZero(velocityDotAccel),
    velocityDotRadius: cleanNearZero(velocityDotRadius),
    isOrthogonal,
    quadrantLabel: getQuadrantLabel(angleDeg),
    centripetalForceState: ucm.state,
    speedState: physicalValue(ucm.speedMps, { unit: 'm/s', precision: 2 }),
    accelState: physicalValue(ucm.centripetalAccelMps2, {
      unit: 'm/s²',
      precision: 2,
    }),
    angleState:
      ucm.centripetalAccelMps2 > EPSILON
        ? physicalValue(90, { unit: '°', precision: 1 })
        : physicalUnmodeled('速率為 0 時無向心加速度夾角'),
  };
}

export interface CutTargetPreset {
  id: string;
  label: string;
  centerM: Vector2D;
  radiusM: number;
}

export const M13_CUT_TARGET_PRESETS: readonly CutTargetPreset[] = [
  {
    id: 'target_ne',
    label: '右上靶心',
    centerM: { x: 2.2, y: 2.0 },
    radiusM: 0.35,
  },
  {
    id: 'target_nw',
    label: '左上靶心',
    centerM: { x: -2.4, y: 1.9 },
    radiusM: 0.35,
  },
  {
    id: 'target_se',
    label: '右下靶心',
    centerM: { x: 2.4, y: -1.8 },
    radiusM: 0.35,
  },
] as const;

/**
 * 解析計算欲沿切線飛出命中圓外指定點之理想剪斷角度（度，0°~360°）
 */
export function computeIdealTangentCutAngleDeg(input: {
  radiusM: number;
  targetCenterM: Vector2D;
  direction?: RotationDirection;
}): number | null {
  const { radiusM, targetCenterM } = input;
  const direction: RotationDirection = input.direction ?? 'ccw';
  if (
    !Number.isFinite(radiusM) ||
    !Number.isFinite(targetCenterM.x) ||
    !Number.isFinite(targetCenterM.y) ||
    radiusM <= 0
  ) {
    return null;
  }

  const dist = Math.hypot(targetCenterM.x, targetCenterM.y);
  if (dist <= radiusM + EPSILON) {
    return null;
  }

  const alpha = Math.atan2(targetCenterM.y, targetCenterM.x);
  const ratio = Math.min(1, Math.max(-1, radiusM / dist));
  const delta = Math.acos(ratio);
  const dirSign = direction === 'cw' ? -1 : 1;
  const idealRad = alpha - dirSign * delta;

  return normalizeAngleDeg((idealRad * 180) / Math.PI);
}

export interface TangentHitEvaluation {
  isValid: boolean;
  isHit: boolean;
  cutAngleDeg: number;
  cutPositionM: Vector2D;
  tangentUnit: Vector2D;
  idealCutAngleDeg: number | null;
  angularErrorDeg: number | null;
  minDistanceM: number;
  forwardDistanceM: number;
  closestPointM: Vector2D;
  timeToClosestS: number | null;
  reason?: string;
}

/**
 * 評估在指定角度剪斷細繩後，切線射線與圓外靶心之最小距離及命中判定（誤差 <= 靶心半徑）
 */
export function evaluateTangentTargetHit(input: {
  radiusM: number;
  cutAngleDeg: number;
  targetCenterM: Vector2D;
  targetRadiusM: number;
  direction?: RotationDirection;
  speedMps?: number;
}): TangentHitEvaluation {
  const { radiusM, cutAngleDeg, targetCenterM, targetRadiusM, speedMps } = input;
  const direction: RotationDirection = input.direction ?? 'ccw';

  if (
    !Number.isFinite(radiusM) ||
    !Number.isFinite(cutAngleDeg) ||
    !Number.isFinite(targetCenterM.x) ||
    !Number.isFinite(targetCenterM.y) ||
    !Number.isFinite(targetRadiusM) ||
    radiusM <= 0 ||
    targetRadiusM <= 0
  ) {
    return {
      isValid: false,
      isHit: false,
      cutAngleDeg,
      cutPositionM: { x: NaN, y: NaN },
      tangentUnit: { x: NaN, y: NaN },
      idealCutAngleDeg: null,
      angularErrorDeg: null,
      minDistanceM: NaN,
      forwardDistanceM: NaN,
      closestPointM: { x: NaN, y: NaN },
      timeToClosestS: null,
      reason: '半徑、角度與靶心參數須為有效正值／有限數值',
    };
  }

  const targetDistFromCenter = Math.hypot(targetCenterM.x, targetCenterM.y);
  if (targetDistFromCenter <= radiusM + EPSILON) {
    return {
      isValid: false,
      isHit: false,
      cutAngleDeg: normalizeAngleDeg(cutAngleDeg),
      cutPositionM: { x: NaN, y: NaN },
      tangentUnit: { x: NaN, y: NaN },
      idealCutAngleDeg: null,
      angularErrorDeg: null,
      minDistanceM: NaN,
      forwardDistanceM: NaN,
      closestPointM: { x: NaN, y: NaN },
      timeToClosestS: null,
      reason: '靶心必須位於圓周軌道外部（距圓心大於半徑 r）',
    };
  }

  const normCutDeg = normalizeAngleDeg(cutAngleDeg);
  const rad = (normCutDeg * Math.PI) / 180;
  const dirSign = direction === 'cw' ? -1 : 1;

  const cutPositionM: Vector2D = {
    x: cleanNearZero(radiusM * Math.cos(rad)),
    y: cleanNearZero(radiusM * Math.sin(rad)),
  };
  const tangentUnit: Vector2D = {
    x: cleanNearZero(-dirSign * Math.sin(rad)),
    y: cleanNearZero(dirSign * Math.cos(rad)),
  };

  const dx = targetCenterM.x - cutPositionM.x;
  const dy = targetCenterM.y - cutPositionM.y;
  const forwardProj = dx * tangentUnit.x + dy * tangentUnit.y;
  const forwardDistanceM = Math.max(0, forwardProj);

  const closestPointM: Vector2D = {
    x: cutPositionM.x + forwardDistanceM * tangentUnit.x,
    y: cutPositionM.y + forwardDistanceM * tangentUnit.y,
  };
  const minDistanceM = cleanNearZero(
    Math.hypot(targetCenterM.x - closestPointM.x, targetCenterM.y - closestPointM.y),
  );

  const isHit =
    (forwardProj > 0 || Math.hypot(dx, dy) <= targetRadiusM + 1e-9) &&
    minDistanceM <= targetRadiusM + 1e-9;

  const idealCutAngleDeg = computeIdealTangentCutAngleDeg({
    radiusM,
    targetCenterM,
    direction,
  });
  const angularErrorDeg =
    idealCutAngleDeg !== null
      ? cleanNearZero(shortestSignedAngleDiffDeg(normCutDeg, idealCutAngleDeg))
      : null;

  const timeToClosestS =
    speedMps !== undefined && Number.isFinite(speedMps) && speedMps > 0
      ? forwardDistanceM / speedMps
      : null;

  return {
    isValid: true,
    isHit,
    cutAngleDeg: normCutDeg,
    cutPositionM,
    tangentUnit,
    idealCutAngleDeg,
    angularErrorDeg,
    minDistanceM,
    forwardDistanceM,
    closestPointM,
    timeToClosestS,
  };
}

export interface StringCutTrajectoryInput extends CircularMotionSampleInput {
  /** 剪斷細繩之時刻 (s)；若為 null 表示細繩仍相連 */
  cutTimeS: number | null;
}

export interface StringCutTrajectorySample {
  isValid: boolean;
  phase: 'circular' | 'tangent_flight' | 'invalid';
  isCut: boolean;
  timeS: number;
  flightDurationS: number;
  angleDeg: number;
  cutAngleDeg: number | null;
  cutPositionM: Vector2D | null;
  cutVelocityMps: Vector2D | null;
  positionM: Vector2D;
  velocityMps: Vector2D;
  speedMps: number;
  centripetalAccelVecMps2: Vector2D;
  centripetalForceVecN: Vector2D;
  centripetalForceMagnitudeN: number;
  centripetalAccelMagnitudeMps2: number;
  centripetalForceState: PhysicalState<number>;
  accelState: PhysicalState<number>;
  angleState: PhysicalState<number>;
  radialDistanceM: number;
  radialMythPositionM: Vector2D | null;
  velocityDotAccel: number;
  isOrthogonal: boolean;
}

/**
 * 取樣包含「剪斷細繩前圓周運動」與「剪斷後沿切線等速度直線慣性飛出」之完整軌跡狀態
 */
export function sampleStringCutTrajectory(
  input: StringCutTrajectoryInput,
): StringCutTrajectorySample {
  const { cutTimeS } = input;
  const timeS = input.timeS ?? 0;

  const invalidResult = (reason: string): StringCutTrajectorySample => ({
    isValid: false,
    phase: 'invalid',
    isCut: false,
    timeS,
    flightDurationS: 0,
    angleDeg: NaN,
    cutAngleDeg: null,
    cutPositionM: null,
    cutVelocityMps: null,
    positionM: { x: NaN, y: NaN },
    velocityMps: { x: NaN, y: NaN },
    speedMps: NaN,
    centripetalAccelVecMps2: { x: NaN, y: NaN },
    centripetalForceVecN: { x: NaN, y: NaN },
    centripetalForceMagnitudeN: NaN,
    centripetalAccelMagnitudeMps2: NaN,
    centripetalForceState: physicalInvalid(reason),
    accelState: physicalInvalid(reason),
    angleState: physicalInvalid(reason),
    radialDistanceM: NaN,
    radialMythPositionM: null,
    velocityDotAccel: NaN,
    isOrthogonal: false,
  });

  if (cutTimeS !== null && (!Number.isFinite(cutTimeS) || cutTimeS < 0)) {
    return invalidResult('剪斷時刻不可為負值或非有限數');
  }

  if (cutTimeS === null || timeS < cutTimeS) {
    const circ = sampleUniformCircularMotionState({ ...input, timeS });
    if (!circ.isValid) {
      const reason =
        circ.centripetalForceState.kind === 'invalid'
          ? circ.centripetalForceState.reason
          : '圓周運動參數不合法';
      return invalidResult(reason);
    }

    return {
      isValid: true,
      phase: 'circular',
      isCut: false,
      timeS,
      flightDurationS: 0,
      angleDeg: circ.angleDeg,
      cutAngleDeg: null,
      cutPositionM: null,
      cutVelocityMps: null,
      positionM: circ.positionM,
      velocityMps: circ.velocityMps,
      speedMps: circ.speedMps,
      centripetalAccelVecMps2: circ.centripetalAccelVecMps2,
      centripetalForceVecN: circ.centripetalForceVecN,
      centripetalForceMagnitudeN: circ.centripetalForceN,
      centripetalAccelMagnitudeMps2: circ.centripetalAccelMps2,
      centripetalForceState: circ.centripetalForceState,
      accelState: circ.accelState,
      angleState: circ.angleState,
      radialDistanceM: circ.radiusM,
      radialMythPositionM: null,
      velocityDotAccel: circ.velocityDotAccel,
      isOrthogonal: circ.isOrthogonal,
    };
  }

  const cutState = sampleUniformCircularMotionState({ ...input, timeS: cutTimeS });
  if (!cutState.isValid) {
    const reason =
      cutState.centripetalForceState.kind === 'invalid'
        ? cutState.centripetalForceState.reason
        : '剪斷時狀態不合法';
    return invalidResult(reason);
  }

  if (!Number.isFinite(timeS) || timeS < 0) {
    return invalidResult('模擬時間須為非負有限數值');
  }

  const flightDurationS = timeS - cutTimeS;
  const positionM: Vector2D = {
    x: cleanNearZero(cutState.positionM.x + cutState.velocityMps.x * flightDurationS),
    y: cleanNearZero(cutState.positionM.y + cutState.velocityMps.y * flightDurationS),
  };

  // 破除離心力迷思對照：誤以為斷線瞬間會沿半徑方向往外飛之假想路徑
  const radialMythPositionM: Vector2D = {
    x: cleanNearZero(
      cutState.positionM.x + cutState.speedMps * flightDurationS * cutState.radialUnit.x,
    ),
    y: cleanNearZero(
      cutState.positionM.y + cutState.speedMps * flightDurationS * cutState.radialUnit.y,
    ),
  };

  return {
    isValid: true,
    phase: 'tangent_flight',
    isCut: true,
    timeS,
    flightDurationS,
    angleDeg: cutState.angleDeg,
    cutAngleDeg: cutState.angleDeg,
    cutPositionM: cutState.positionM,
    cutVelocityMps: cutState.velocityMps,
    positionM,
    velocityMps: cutState.velocityMps,
    speedMps: cutState.speedMps,
    centripetalAccelVecMps2: { x: 0, y: 0 },
    centripetalForceVecN: { x: 0, y: 0 },
    centripetalForceMagnitudeN: 0,
    centripetalAccelMagnitudeMps2: 0,
    centripetalForceState: physicalValue(0, { unit: 'N', precision: 3 }),
    accelState: physicalValue(0, { unit: 'm/s²', precision: 2 }),
    angleState: physicalUnmodeled('細繩已斷，向心力為 0（無垂直向心夾角）'),
    radialDistanceM: Math.hypot(positionM.x, positionM.y),
    radialMythPositionM,
    velocityDotAccel: 0,
    isOrthogonal: true,
  };
}

// ==================== 2. 手搖橡皮塞玻璃管向心力實驗模型 ====================

export type StopperBalanceStatus =
  | 'balanced'
  | 'sliding_out'
  | 'retracting'
  | 'stopped'
  | 'invalid';

export interface RubberStopperInput {
  /** 橡皮塞質量 m (kg, > 0) */
  stopperMassKg: number;
  /** 下方懸掛砝碼總質量 M (kg, > 0) */
  hangingMassKg: number;
  /** 目標水平旋轉半徑 r (m, > 0) */
  radiusM: number;
  /** 目前手搖轉動頻率 f (Hz, >= 0) */
  driveFrequencyHz: number;
  gravity?: number;
  relativeTolerance?: number;
  absoluteToleranceHz?: number;
}

export interface RubberStopperResult {
  isValid: boolean;
  stopperMassKg: number;
  hangingMassKg: number;
  radiusM: number;
  driveFrequencyHz: number;
  drivePeriodS: number;
  driveSpeedMps: number;
  equilibriumFrequencyHz: number | null;
  equilibriumPeriodS: number | null;
  equilibriumSpeedMps: number | null;
  hangingWeightForceN: number | null;
  requiredCentripetalForceN: number | null;
  /** F_req - Mg：>0 表示需求大於拉力（橡皮塞滑出），<0 表示拉力大於需求（橡皮塞縮回） */
  netRadialForceN: number | null;
  frequencyDeltaHz: number | null;
  frequencyRatio: number | null;
  toleranceHz: number | null;
  clipStatus: StopperBalanceStatus;
  /** +1：紙夾與砝碼上升（橡皮塞向外滑出）；-1：紙夾與砝碼下降（橡皮塞向內縮回）；0：停穩平衡 */
  clipDirection: -1 | 0 | 1;
  isBalanced: boolean;
  equilibriumFreqState: PhysicalState<number>;
  equilibriumPeriodState: PhysicalState<number>;
  hangingForceState: PhysicalState<number>;
  requiredForceState: PhysicalState<number>;
}

/**
 * 計算手搖橡皮塞玻璃管實驗之平衡頻率 f_eq = (1/2π) * sqrt(Mg / (mr)) 與紙夾升降趨勢
 */
export function computeRubberStopperExperiment(
  input: RubberStopperInput,
): RubberStopperResult {
  const { stopperMassKg, hangingMassKg, radiusM, driveFrequencyHz } = input;
  const gravity = input.gravity ?? DEFAULT_GRAVITY;
  const relativeTolerance = input.relativeTolerance ?? 0.03;
  const absoluteToleranceHz = input.absoluteToleranceHz ?? 0.03;

  const fail = (reason: string): RubberStopperResult => ({
    isValid: false,
    stopperMassKg,
    hangingMassKg,
    radiusM,
    driveFrequencyHz,
    drivePeriodS: NaN,
    driveSpeedMps: NaN,
    equilibriumFrequencyHz: null,
    equilibriumPeriodS: null,
    equilibriumSpeedMps: null,
    hangingWeightForceN: null,
    requiredCentripetalForceN: null,
    netRadialForceN: null,
    frequencyDeltaHz: null,
    frequencyRatio: null,
    toleranceHz: null,
    clipStatus: 'invalid',
    clipDirection: 0,
    isBalanced: false,
    equilibriumFreqState: physicalInvalid(reason),
    equilibriumPeriodState: physicalInvalid(reason),
    hangingForceState: physicalInvalid(reason),
    requiredForceState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(stopperMassKg) ||
    !Number.isFinite(hangingMassKg) ||
    !Number.isFinite(radiusM) ||
    !Number.isFinite(driveFrequencyHz) ||
    !Number.isFinite(gravity) ||
    !Number.isFinite(relativeTolerance) ||
    !Number.isFinite(absoluteToleranceHz) ||
    stopperMassKg <= 0 ||
    hangingMassKg <= 0 ||
    radiusM <= 0 ||
    driveFrequencyHz < 0 ||
    gravity <= 0 ||
    relativeTolerance < 0 ||
    absoluteToleranceHz < 0
  ) {
    return fail('橡皮塞質量、砝碼質量、半徑與重力加速度須大於 0，手搖頻率不可為負');
  }

  const ucm = computeUniformCircularMotion({
    massKg: stopperMassKg,
    radiusM,
    frequencyHz: driveFrequencyHz,
    gravity,
  });
  if (ucm.state.kind !== 'value') {
    return fail(
      ucm.state.kind === 'invalid' ? ucm.state.reason : '圓周運動參數不合法',
    );
  }

  const hangingWeightForceN = hangingMassKg * gravity;
  const requiredCentripetalForceN = ucm.centripetalForceN;
  const netRadialForceN = cleanNearZero(
    requiredCentripetalForceN - hangingWeightForceN,
  );

  const equilibriumFrequencyHz =
    Math.sqrt(hangingWeightForceN / (stopperMassKg * radiusM)) / (2 * Math.PI);
  const equilibriumPeriodS = 1 / equilibriumFrequencyHz;
  const equilibriumSpeedMps = 2 * Math.PI * radiusM * equilibriumFrequencyHz;

  const toleranceHz = Math.max(
    absoluteToleranceHz,
    equilibriumFrequencyHz * relativeTolerance,
  );
  const frequencyDeltaHz = cleanNearZero(
    driveFrequencyHz - equilibriumFrequencyHz,
  );
  const frequencyRatio = driveFrequencyHz / equilibriumFrequencyHz;

  let clipStatus: StopperBalanceStatus;
  let clipDirection: -1 | 0 | 1;
  let isBalanced = false;

  if (driveFrequencyHz <= EPSILON) {
    clipStatus = 'stopped';
    clipDirection = -1;
  } else if (Math.abs(frequencyDeltaHz) <= toleranceHz) {
    clipStatus = 'balanced';
    clipDirection = 0;
    isBalanced = true;
  } else if (frequencyDeltaHz > 0) {
    clipStatus = 'sliding_out';
    clipDirection = 1;
  } else {
    clipStatus = 'retracting';
    clipDirection = -1;
  }

  return {
    isValid: true,
    stopperMassKg,
    hangingMassKg,
    radiusM,
    driveFrequencyHz,
    drivePeriodS: ucm.periodS,
    driveSpeedMps: ucm.speedMps,
    equilibriumFrequencyHz,
    equilibriumPeriodS,
    equilibriumSpeedMps,
    hangingWeightForceN,
    requiredCentripetalForceN,
    netRadialForceN,
    frequencyDeltaHz,
    frequencyRatio,
    toleranceHz,
    clipStatus,
    clipDirection,
    isBalanced,
    equilibriumFreqState: physicalValue(equilibriumFrequencyHz, {
      unit: 'Hz',
      precision: 2,
    }),
    equilibriumPeriodState: physicalValue(equilibriumPeriodS, {
      unit: 's',
      precision: 2,
    }),
    hangingForceState: physicalValue(hangingWeightForceN, {
      unit: 'N',
      precision: 3,
    }),
    requiredForceState: physicalValue(requiredCentripetalForceN, {
      unit: 'N',
      precision: 3,
    }),
  };
}

export interface RubberStopperStepInput extends RubberStopperInput {
  currentRadiusM: number;
  minRadiusM?: number;
  maxRadiusM?: number;
  dt: number;
}

export interface RubberStopperStepResult {
  nextRadiusM: number;
  /** 相對於目標半徑的紙夾位移 (m)：>0 表示紙夾往玻璃管方向上升，<0 表示向下掉 */
  clipOffsetM: number;
  status: StopperBalanceStatus;
}

/**
 * 更新手搖橡皮塞半徑與紙夾上下滑移位置（維持平衡時紙夾停穩於基準線）
 */
export function stepRubberStopperDynamics(
  input: RubberStopperStepInput,
): RubberStopperStepResult {
  const minRadiusM = input.minRadiusM ?? Math.max(0.1, input.radiusM * 0.45);
  const maxRadiusM = input.maxRadiusM ?? Math.min(1.2, input.radiusM * 1.55);
  const analysis = computeRubberStopperExperiment(input);

  if (!analysis.isValid || !Number.isFinite(input.dt) || input.dt <= 0) {
    return {
      nextRadiusM: input.currentRadiusM,
      clipOffsetM: input.currentRadiusM - input.radiusM,
      status: analysis.clipStatus,
    };
  }

  const clampedCurrent = Math.max(
    minRadiusM,
    Math.min(maxRadiusM, input.currentRadiusM),
  );

  if (analysis.isBalanced) {
    // 平衡區間內紙夾停穩並平滑對齊參考基準線
    const blend = Math.min(1, input.dt * 6);
    const nextRadiusM = clampedCurrent + (input.radiusM - clampedCurrent) * blend;
    return {
      nextRadiusM,
      clipOffsetM: cleanNearZero(nextRadiusM - input.radiusM, 1e-4),
      status: 'balanced',
    };
  }

  const driftDirection = analysis.clipDirection;
  const relativeDiff =
    analysis.equilibriumFrequencyHz && analysis.equilibriumFrequencyHz > 0
      ? Math.min(
          1.5,
          Math.abs(analysis.frequencyDeltaHz ?? 0) / analysis.equilibriumFrequencyHz,
        )
      : 1;
  const driftSpeedMps = 0.28 * Math.max(0.18, relativeDiff);
  const nextRadiusM = Math.max(
    minRadiusM,
    Math.min(maxRadiusM, clampedCurrent + driftDirection * driftSpeedMps * input.dt),
  );

  return {
    nextRadiusM,
    clipOffsetM: nextRadiusM - input.radiusM,
    status: analysis.clipStatus,
  };
}

// ==================== 3. 萬有引力與克卜勒行星軌道輔助函式（供 T32 子實驗 3 復用） ====================

export interface UniversalGravitationPairInput {
  m1Kg: number;
  m2Kg: number;
  distanceM: number;
  gravitationalConstant?: number;
  referenceDistanceM?: number;
}

export interface UniversalGravitationPairResult {
  isValid: boolean;
  forceN: number | null;
  forceState: PhysicalState<number>;
  /** 相對基準距離之引力倍率 (r_ref / r)²；未提供基準距離時為 null */
  inverseSquareFactor: number | null;
  /** 質點 1 受質點 2 之引力分量（+x 朝向質點 2） */
  forceOnM1AlongAxisN: number | null;
  /** 質點 2 受質點 1 之引力分量（-x 朝向質點 1，等大反向） */
  forceOnM2AlongAxisN: number | null;
}

/**
 * 封裝 computeUniversalGravitation，輸出成對等大反向萬有引力與平方反比倍率
 */
export function evaluateUniversalGravitationPair(
  input: UniversalGravitationPairInput,
): UniversalGravitationPairResult {
  const { referenceDistanceM } = input;
  if (
    referenceDistanceM !== undefined &&
    (!Number.isFinite(referenceDistanceM) || referenceDistanceM <= 0)
  ) {
    const reason = '基準距離須大於 0';
    return {
      isValid: false,
      forceN: null,
      forceState: physicalInvalid(reason),
      inverseSquareFactor: null,
      forceOnM1AlongAxisN: null,
      forceOnM2AlongAxisN: null,
    };
  }

  const forceState = computeUniversalGravitation({
    m1Kg: input.m1Kg,
    m2Kg: input.m2Kg,
    distanceM: input.distanceM,
    gravitationalConstant: input.gravitationalConstant,
  });

  if (forceState.kind !== 'value') {
    return {
      isValid: false,
      forceN: null,
      forceState,
      inverseSquareFactor: null,
      forceOnM1AlongAxisN: null,
      forceOnM2AlongAxisN: null,
    };
  }

  const forceN = forceState.value;
  const inverseSquareFactor =
    referenceDistanceM !== undefined
      ? (referenceDistanceM / input.distanceM) ** 2
      : null;

  return {
    isValid: true,
    forceN,
    forceState,
    inverseSquareFactor,
    forceOnM1AlongAxisN: forceN,
    forceOnM2AlongAxisN: -forceN,
  };
}

export type GravityOrbitRegime = 'crash' | 'circular' | 'elliptical' | 'escape';

export interface GravityOrbitPreset {
  id: GravityOrbitRegime;
  label: string;
  description: string;
  speedFactorOfFirstCosmic: number;
}

export const M13_ORBIT_PRESETS: readonly GravityOrbitPreset[] = [
  {
    id: 'crash',
    label: '墜落軌道 (v < v₁)',
    description: '初速過慢，衛星近日點小於星體半徑而墜毀表面',
    speedFactorOfFirstCosmic: 0.45,
  },
  {
    id: 'circular',
    label: '正圓軌道 (v = v₁ 第一宇宙速度)',
    description: '萬有引力恰好等於所需向心力，維持等距正圓繞行',
    speedFactorOfFirstCosmic: 1.0,
  },
  {
    id: 'elliptical',
    label: '橢圓軌道 (v₁ < v < v₂)',
    description: '近日點快、遠日點慢，等時間掃過面積相等（克卜勒第二定律）',
    speedFactorOfFirstCosmic: 1.2,
  },
  {
    id: 'escape',
    label: '逃逸軌道 (v ≧ v₂ 第二宇宙速度)',
    description: '總力學能 ≧ 0，克服中心天體引力束縛飛離',
    speedFactorOfFirstCosmic: 1.5,
  },
] as const;

export interface CosmicVelocitiesResult {
  isValid: boolean;
  firstCosmicSpeed: number | null;
  secondCosmicSpeed: number | null;
  firstCosmicState: PhysicalState<number>;
  secondCosmicState: PhysicalState<number>;
}

/**
 * 計算特定軌道半徑處之第一宇宙速度 v₁ = sqrt(μ/r) 與第二宇宙速度 v₂ = sqrt(2μ/r)
 */
export function computeCosmicVelocities(input: {
  mu: number;
  radiusM: number;
  unit?: string;
}): CosmicVelocitiesResult {
  const { mu, radiusM } = input;
  const unit = input.unit ?? 'm/s';
  if (!Number.isFinite(mu) || !Number.isFinite(radiusM) || mu <= 0 || radiusM <= 0) {
    const reason = '中心引力參數 μ 與軌道半徑皆須大於 0';
    return {
      isValid: false,
      firstCosmicSpeed: null,
      secondCosmicSpeed: null,
      firstCosmicState: physicalInvalid(reason),
      secondCosmicState: physicalInvalid(reason),
    };
  }
  const firstCosmicSpeed = Math.sqrt(mu / radiusM);
  const secondCosmicSpeed = Math.sqrt((2 * mu) / radiusM);
  return {
    isValid: true,
    firstCosmicSpeed,
    secondCosmicSpeed,
    firstCosmicState: physicalValue(firstCosmicSpeed, { unit, precision: 3 }),
    secondCosmicState: physicalValue(secondCosmicSpeed, { unit, precision: 3 }),
  };
}

/**
 * 依初速度與星體半徑解析判定衛星軌道類型（墜落 / 正圓 / 橢圓 / 逃逸）
 */
export function classifyGravityOrbit(input: {
  mu: number;
  initialRadius: number;
  tangentialSpeed: number;
  centralBodyRadius?: number;
  circularToleranceRatio?: number;
}): {
  isValid: boolean;
  orbitRegime: GravityOrbitRegime | null;
  firstCosmicSpeed: number | null;
  secondCosmicSpeed: number | null;
  theoreticalPeriapsis: number | null;
  reason?: string;
} {
  const { mu, initialRadius, tangentialSpeed } = input;
  const centralBodyRadius = input.centralBodyRadius ?? initialRadius * 0.35;
  const circularToleranceRatio = input.circularToleranceRatio ?? 1e-3;

  if (
    !Number.isFinite(mu) ||
    !Number.isFinite(initialRadius) ||
    !Number.isFinite(tangentialSpeed) ||
    !Number.isFinite(centralBodyRadius) ||
    !Number.isFinite(circularToleranceRatio) ||
    mu <= 0 ||
    initialRadius <= 0 ||
    tangentialSpeed < 0 ||
    centralBodyRadius <= 0 ||
    centralBodyRadius >= initialRadius
  ) {
    return {
      isValid: false,
      orbitRegime: null,
      firstCosmicSpeed: null,
      secondCosmicSpeed: null,
      theoreticalPeriapsis: null,
      reason: '引力參數、軌道半徑、天體半徑（需小於起點半徑）與速率須為合法數值',
    };
  }

  const v1 = Math.sqrt(mu / initialRadius);
  const v2 = Math.sqrt((2 * mu) / initialRadius);

  if (tangentialSpeed >= v2 - 1e-9 * v2) {
    return {
      isValid: true,
      orbitRegime: 'escape',
      firstCosmicSpeed: v1,
      secondCosmicSpeed: v2,
      theoreticalPeriapsis: initialRadius,
    };
  }

  const vRatio = tangentialSpeed / v1;
  const theoreticalPeriapsis =
    tangentialSpeed >= v1
      ? initialRadius
      : (initialRadius * tangentialSpeed * tangentialSpeed) /
        Math.max(EPSILON, 2 * v1 * v1 - tangentialSpeed * tangentialSpeed);

  if (theoreticalPeriapsis <= centralBodyRadius + EPSILON) {
    return {
      isValid: true,
      orbitRegime: 'crash',
      firstCosmicSpeed: v1,
      secondCosmicSpeed: v2,
      theoreticalPeriapsis,
    };
  }

  if (Math.abs(vRatio - 1) <= circularToleranceRatio) {
    return {
      isValid: true,
      orbitRegime: 'circular',
      firstCosmicSpeed: v1,
      secondCosmicSpeed: v2,
      theoreticalPeriapsis,
    };
  }

  return {
    isValid: true,
    orbitRegime: 'elliptical',
    firstCosmicSpeed: v1,
    secondCosmicSpeed: v2,
    theoreticalPeriapsis,
  };
}

export interface KeplerSweptAreaComparison {
  windowSteps: number;
  periapsisStartIndex: number;
  apoapsisStartIndex: number;
  periapsisArea: number;
  apoapsisArea: number;
  relativeDiff: number;
}

export interface GravityOrbitSimulationInput {
  mu: number;
  initialRadius: number;
  tangentialSpeed: number;
  centralBodyRadius?: number;
  dt: number;
  steps: number;
  circularToleranceRatio?: number;
}

export interface GravityOrbitSimulationResult {
  isValid: boolean;
  orbitRegime: GravityOrbitRegime | null;
  crashed: boolean;
  impactStepIndex: number | null;
  impactTime: number | null;
  firstCosmicSpeed: number | null;
  secondCosmicSpeed: number | null;
  initialState: BodyState2D | null;
  telemetry: OrbitStepTelemetry[];
  conservation: OrbitConservationSummary | null;
  sweptAreaComparison: KeplerSweptAreaComparison | null;
  state: PhysicalState<number>;
}

/**
 * 封裝 simulateCentralGravityOrbit2D 與 analyzeOrbitConservation，
 * 提供墜落／正圓／橢圓／逃逸四狀態判定與克卜勒等時掃掠面積比較（供 T32 子實驗 3 復用）
 */
export function simulateGravityOrbit(
  input: GravityOrbitSimulationInput,
): GravityOrbitSimulationResult {
  const { mu, initialRadius, tangentialSpeed, dt, steps } = input;
  const centralBodyRadius = input.centralBodyRadius ?? initialRadius * 0.35;

  const invalid = (reason: string): GravityOrbitSimulationResult => ({
    isValid: false,
    orbitRegime: null,
    crashed: false,
    impactStepIndex: null,
    impactTime: null,
    firstCosmicSpeed: null,
    secondCosmicSpeed: null,
    initialState: null,
    telemetry: [],
    conservation: null,
    sweptAreaComparison: null,
    state: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(dt) ||
    dt <= 0 ||
    !Number.isInteger(steps) ||
    steps < 1
  ) {
    return invalid('積分步長 dt 須大於 0 且步數須為正整數');
  }

  const classification = classifyGravityOrbit({
    mu,
    initialRadius,
    tangentialSpeed,
    centralBodyRadius,
    circularToleranceRatio: input.circularToleranceRatio,
  });

  if (!classification.isValid || !classification.orbitRegime) {
    return invalid(classification.reason ?? '軌道參數不合法');
  }

  const initialState: BodyState2D = {
    position: { x: initialRadius, y: 0 },
    velocity: { x: 0, y: tangentialSpeed },
  };

  const fullTelemetry = simulateCentralGravityOrbit2D({
    initialState,
    mu,
    dt,
    steps,
  });

  if (fullTelemetry.length === 0) {
    return invalid('無法建立有效引力軌道模擬步序');
  }

  let impactStepIndex: number | null = null;
  for (let i = 0; i < fullTelemetry.length; i++) {
    if (fullTelemetry[i].radius <= centralBodyRadius) {
      impactStepIndex = i;
      break;
    }
  }

  const crashed = impactStepIndex !== null;
  const activeTelemetry = crashed
    ? fullTelemetry.slice(0, impactStepIndex! + 1)
    : fullTelemetry;
  const impactTime = crashed ? fullTelemetry[impactStepIndex!].t : null;

  const conservation = analyzeOrbitConservation(
    activeTelemetry,
    initialState,
    mu,
    dt,
  );

  const orbitRegime: GravityOrbitRegime = crashed
    ? 'crash'
    : classification.orbitRegime;

  let sweptAreaComparison: KeplerSweptAreaComparison | null = null;
  const windowSteps = Math.min(40, Math.floor(activeTelemetry.length / 4));
  if (!crashed && orbitRegime !== 'crash' && windowSteps >= 5) {
    let minRIndex = 0;
    let maxRIndex = 0;
    for (let i = 1; i < activeTelemetry.length; i++) {
      if (activeTelemetry[i].radius < activeTelemetry[minRIndex].radius) {
        minRIndex = i;
      }
      if (activeTelemetry[i].radius > activeTelemetry[maxRIndex].radius) {
        maxRIndex = i;
      }
    }

    const half = Math.floor(windowSteps / 2);
    const periapsisStartIndex = Math.max(
      0,
      Math.min(activeTelemetry.length - windowSteps, minRIndex - half),
    );
    const apoapsisStartIndex = Math.max(
      0,
      Math.min(activeTelemetry.length - windowSteps, maxRIndex - half),
    );

    const periapsisArea = activeTelemetry
      .slice(periapsisStartIndex, periapsisStartIndex + windowSteps)
      .reduce((acc, s) => acc + s.sweptAreaDelta, 0);
    const apoapsisArea = activeTelemetry
      .slice(apoapsisStartIndex, apoapsisStartIndex + windowSteps)
      .reduce((acc, s) => acc + s.sweptAreaDelta, 0);
    const scale = Math.max(EPSILON, Math.max(periapsisArea, apoapsisArea));
    const relativeDiff = Math.abs(periapsisArea - apoapsisArea) / scale;

    sweptAreaComparison = {
      windowSteps,
      periapsisStartIndex,
      apoapsisStartIndex,
      periapsisArea,
      apoapsisArea,
      relativeDiff,
    };
  }

  return {
    isValid: true,
    orbitRegime,
    crashed,
    impactStepIndex,
    impactTime,
    firstCosmicSpeed: classification.firstCosmicSpeed,
    secondCosmicSpeed: classification.secondCosmicSpeed,
    initialState,
    telemetry: activeTelemetry,
    conservation,
    sweptAreaComparison,
    state: physicalValue(tangentialSpeed, { precision: 3 }),
  };
}
