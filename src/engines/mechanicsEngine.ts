/**
 * 力學、流體壓力、運動學與軌道動力學運算引擎（零 React / DOM 依賴）
 * 涵蓋：虎克定律（含彈性限度與串並聯等效 k）、2D 合力向量與靜力平衡、
 * 靜／最大靜／動摩擦狀態機、固體壓力 P=F/A、靜液壓 P=hD、阿基米德浮力與視重、
 * 直線運動學與紙帶分析、滑輪耦合、電梯視重、圓周運動與 Velocity Verlet 2D 積分器。
 */
import {
  physicalInvalid,
  physicalUnmodeled,
  physicalValue,
  type PhysicalState,
} from '../types/simulation';

export interface Vector2D {
  x: number;
  y: number;
}

const EPSILON = 1e-9;
const DEFAULT_GRAVITY = 9.8;
const SI_GRAVITY_CONST = 6.6743e-11;

// ==================== 1. 虎克定律與串並聯等效彈性常數 ====================

export interface HookesLawInput {
  /** 施力（正值為拉伸，負值為壓縮；單位與 springConstant 一致） */
  force: number;
  /** 彈性常數 k (> 0) */
  springConstant: number;
  /** 彈簧原長 (>= 0，預設 0) */
  restLength?: number;
  /** 最大彈性限度施力量值（超過則發生塑性變形） */
  elasticLimitForce?: number;
  /** 最大彈性限度伸長量值 */
  elasticLimitExtension?: number;
  lengthUnit?: string;
}

export interface HookesLawResult {
  force: number;
  springConstant: number;
  restLength: number;
  isWithinElasticLimit: boolean;
  isDeformed: boolean;
  extension: number | null;
  totalLength: number | null;
  extensionState: PhysicalState<number>;
}

/**
 * 計算虎克定律 F = k * Δx，並檢查是否超過彈性限度（超限返回 unmodeled）
 */
export function computeHookesLaw(input: HookesLawInput): HookesLawResult {
  const { force, springConstant } = input;
  const restLength = input.restLength ?? 0;
  const lengthUnit = input.lengthUnit ?? 'cm';

  const invalid = (reason: string): HookesLawResult => ({
    force,
    springConstant,
    restLength,
    isWithinElasticLimit: false,
    isDeformed: false,
    extension: null,
    totalLength: null,
    extensionState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(force) ||
    !Number.isFinite(springConstant) ||
    !Number.isFinite(restLength) ||
    springConstant <= 0 ||
    restLength < 0
  ) {
    return invalid('彈性常數須大於 0 且原長與施力須為有效非負／有限數值');
  }

  if (
    (input.elasticLimitForce !== undefined &&
      (!Number.isFinite(input.elasticLimitForce) || input.elasticLimitForce < 0)) ||
    (input.elasticLimitExtension !== undefined &&
      (!Number.isFinite(input.elasticLimitExtension) || input.elasticLimitExtension < 0))
  ) {
    return invalid('彈性限度不可為負值');
  }

  let effectiveLimitForce = Infinity;
  if (input.elasticLimitForce !== undefined) {
    effectiveLimitForce = Math.min(effectiveLimitForce, input.elasticLimitForce);
  }
  if (input.elasticLimitExtension !== undefined) {
    effectiveLimitForce = Math.min(
      effectiveLimitForce,
      input.elasticLimitExtension * springConstant,
    );
  }

  if (Math.abs(force) > effectiveLimitForce + EPSILON) {
    return {
      force,
      springConstant,
      restLength,
      isWithinElasticLimit: false,
      isDeformed: true,
      extension: null,
      totalLength: null,
      extensionState: physicalUnmodeled('超出彈性限度，彈簧永久變形（非線性區間未納入模型）'),
    };
  }

  const extension = force === 0 ? 0 : force / springConstant;
  const totalLength = restLength + extension;

  if (totalLength < -EPSILON) {
    return invalid('壓縮後總長不可小於 0');
  }

  const safeTotalLength = Math.abs(totalLength) <= EPSILON ? 0 : totalLength;

  return {
    force,
    springConstant,
    restLength,
    isWithinElasticLimit: true,
    isDeformed: false,
    extension,
    totalLength: safeTotalLength,
    extensionState: physicalValue(extension, { unit: lengthUnit, precision: 2 }),
  };
}

/**
 * 計算多條彈簧串聯或並聯之等效彈性常數 k_eq
 */
export function computeEquivalentSpringConstant(
  springConstants: readonly number[],
  arrangement: 'series' | 'parallel',
  unit = 'N/m',
): { equivalentK: number | null; state: PhysicalState<number> } {
  if (springConstants.length === 0) {
    return {
      equivalentK: null,
      state: physicalInvalid('至少需要一條彈簧'),
    };
  }

  for (const k of springConstants) {
    if (!Number.isFinite(k) || k <= 0) {
      return {
        equivalentK: null,
        state: physicalInvalid('各彈簧彈性常數皆須大於 0'),
      };
    }
  }

  const equivalentK =
    arrangement === 'parallel'
      ? springConstants.reduce((acc, k) => acc + k, 0)
      : 1 / springConstants.reduce((acc, k) => acc + 1 / k, 0);

  return {
    equivalentK,
    state: physicalValue(equivalentK, { unit, precision: 2 }),
  };
}

// ==================== 2. 2D 合力向量與靜力平衡判定 ====================

export interface NetForce2DResult {
  netForce: Vector2D;
  magnitude: number | null;
  angleDeg: number | null;
  equilibrant: Vector2D | null;
  isBalanced: boolean;
  magnitudeState: PhysicalState<number>;
}

/**
 * 將極座標力向量（大小與角度，0° 為 +x、90° 為 +y）轉換為直角座標向量
 */
export function polarForceToVector2D(magnitude: number, angleDeg: number): Vector2D | null {
  if (!Number.isFinite(magnitude) || !Number.isFinite(angleDeg) || magnitude < 0) {
    return null;
  }
  const rad = (angleDeg * Math.PI) / 180;
  const x = magnitude * Math.cos(rad);
  const y = magnitude * Math.sin(rad);
  return {
    x: Math.abs(x) <= 1e-12 ? 0 : x,
    y: Math.abs(y) <= 1e-12 ? 0 : y,
  };
}

/**
 * 計算 2D 平面多力向量合成與靜力平衡判定（合力為零則達平衡）
 */
export function computeNetForce2D(
  forces: readonly Vector2D[],
  options?: { equilibriumTolerance?: number; unit?: string },
): NetForce2DResult {
  const tol = options?.equilibriumTolerance ?? 1e-6;
  const unit = options?.unit ?? 'N';

  let sumX = 0;
  let sumY = 0;
  for (const f of forces) {
    if (!Number.isFinite(f.x) || !Number.isFinite(f.y)) {
      return {
        netForce: { x: NaN, y: NaN },
        magnitude: null,
        angleDeg: null,
        equilibrant: null,
        isBalanced: false,
        magnitudeState: physicalInvalid('力向量分量須為有限數值'),
      };
    }
    sumX += f.x;
    sumY += f.y;
  }

  const magnitude = Math.hypot(sumX, sumY);
  const isBalanced = magnitude <= tol;
  const cleanX = Math.abs(sumX) <= 1e-12 ? 0 : sumX;
  const cleanY = Math.abs(sumY) <= 1e-12 ? 0 : sumY;
  const cleanMag = isBalanced && magnitude <= 1e-12 ? 0 : magnitude;
  const rawAngle = cleanMag === 0 ? 0 : (Math.atan2(cleanY, cleanX) * 180) / Math.PI;
  const angleDeg = rawAngle < 0 ? rawAngle + 360 : rawAngle;

  return {
    netForce: { x: cleanX, y: cleanY },
    magnitude: cleanMag,
    angleDeg,
    equilibrant: { x: cleanX === 0 ? 0 : -cleanX, y: cleanY === 0 ? 0 : -cleanY },
    isBalanced,
    magnitudeState: physicalValue(cleanMag, { unit, precision: 2 }),
  };
}

// ==================== 3. 靜 / 最大靜 / 動摩擦狀態機 ====================

export type FrictionRegime = 'static' | 'max_static' | 'kinetic';

export interface FrictionInput {
  /** 水平施力（帶正負號，正向右、負向左） */
  appliedForce: number;
  /** 正向力 N (>= 0) */
  normalForce: number;
  /** 靜摩擦係數 μs (>= 0) */
  muStatic: number;
  /** 動摩擦係數 μk (0 <= μk <= μs) */
  muKinetic: number;
  /** 當前滑動速度（預設 0；非 0 時直接處於動摩擦狀態） */
  velocity?: number;
  /** 若速度為 0 但外部明確指定物體已處於滑動中 */
  isMoving?: boolean;
  /** 接觸面積（僅驗證 > 0；依物理定律不影響乾摩擦力大小） */
  contactAreaCm2?: number;
  massKg?: number;
  unit?: string;
}

export interface FrictionResult {
  regime: FrictionRegime | null;
  maxStaticFriction: number | null;
  kineticFriction: number | null;
  /** 實際摩擦力向量值（帶方向正負號，恆阻礙運動或相對運動趨勢） */
  frictionForce: number | null;
  frictionMagnitude: number | null;
  netForce: number | null;
  accelerationMps2: number | null;
  willMove: boolean;
  frictionState: PhysicalState<number>;
}

/**
 * 靜摩擦／最大靜摩擦／動摩擦狀態機（支援左右反向對稱施力與滑動狀態切換）
 */
export function computeFrictionState(input: FrictionInput): FrictionResult {
  const { appliedForce, normalForce, muStatic, muKinetic } = input;
  const velocity = input.velocity ?? 0;
  const isMoving = input.isMoving ?? false;
  const unit = input.unit ?? 'N';

  const invalid = (reason: string): FrictionResult => ({
    regime: null,
    maxStaticFriction: null,
    kineticFriction: null,
    frictionForce: null,
    frictionMagnitude: null,
    netForce: null,
    accelerationMps2: null,
    willMove: false,
    frictionState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(appliedForce) ||
    !Number.isFinite(normalForce) ||
    !Number.isFinite(muStatic) ||
    !Number.isFinite(muKinetic) ||
    !Number.isFinite(velocity) ||
    normalForce < 0 ||
    muStatic < 0 ||
    muKinetic < 0
  ) {
    return invalid('施力、正向力與摩擦係數須為有效非負數值');
  }

  if (muKinetic > muStatic + EPSILON) {
    return invalid('動摩擦係數不可大於靜摩擦係數');
  }

  if (
    input.contactAreaCm2 !== undefined &&
    (!Number.isFinite(input.contactAreaCm2) || input.contactAreaCm2 <= 0)
  ) {
    return invalid('接觸面積須大於 0');
  }

  if (input.massKg !== undefined && (!Number.isFinite(input.massKg) || input.massKg <= 0)) {
    return invalid('物體質量須大於 0');
  }

  const maxStaticFriction = muStatic * normalForce;
  const kineticFriction = muKinetic * normalForce;
  const currentlyMoving = isMoving || Math.abs(velocity) > 1e-9;

  let regime: FrictionRegime;
  let frictionForce: number;
  let netForce: number;
  let willMove: boolean;

  if (currentlyMoving) {
    regime = 'kinetic';
    const motionSign = Math.abs(velocity) > 1e-9 ? Math.sign(velocity) : Math.sign(appliedForce) || 1;
    frictionForce = kineticFriction === 0 ? 0 : -motionSign * kineticFriction;
    netForce = appliedForce + frictionForce;
    willMove = true;
  } else {
    const absApplied = Math.abs(appliedForce);
    const tol = Math.max(1e-9, maxStaticFriction * 1e-7);

    if (maxStaticFriction === 0) {
      regime = absApplied > EPSILON ? 'kinetic' : 'static';
      frictionForce = 0;
      netForce = appliedForce;
      willMove = absApplied > EPSILON;
    } else if (absApplied < maxStaticFriction - tol) {
      regime = 'static';
      frictionForce = appliedForce === 0 ? 0 : -appliedForce;
      netForce = 0;
      willMove = false;
    } else if (Math.abs(absApplied - maxStaticFriction) <= tol) {
      regime = 'max_static';
      frictionForce = -Math.sign(appliedForce) * maxStaticFriction;
      netForce = 0;
      willMove = false;
    } else {
      regime = 'kinetic';
      frictionForce = kineticFriction === 0 ? 0 : -Math.sign(appliedForce) * kineticFriction;
      netForce = appliedForce + frictionForce;
      willMove = true;
    }
  }

  const cleanFriction = Math.abs(frictionForce) <= 1e-12 ? 0 : frictionForce;
  const cleanNet = Math.abs(netForce) <= 1e-12 ? 0 : netForce;
  const frictionMagnitude = Math.abs(cleanFriction);
  const accelerationMps2 =
    input.massKg !== undefined ? (cleanNet === 0 ? 0 : cleanNet / input.massKg) : null;

  return {
    regime,
    maxStaticFriction,
    kineticFriction,
    frictionForce: cleanFriction,
    frictionMagnitude,
    netForce: cleanNet,
    accelerationMps2,
    willMove,
    frictionState: physicalValue(frictionMagnitude, { unit, precision: 2 }),
  };
}

// ==================== 4. 固體壓力 P=F/A、靜液壓 P=hD 與帕斯卡原理 ====================

export interface SolidPressureResult {
  pressure: number | null;
  state: PhysicalState<number>;
}

/**
 * 計算固體正向壓力 P = F / A
 */
export function computeSolidPressure(input: {
  normalForce: number;
  contactArea: number;
  unit?: string;
}): SolidPressureResult {
  const { normalForce, contactArea } = input;
  const unit = input.unit ?? 'gw/cm²';

  if (!Number.isFinite(normalForce) || !Number.isFinite(contactArea)) {
    return { pressure: null, state: physicalInvalid('正向力與面積須為有限數值') };
  }
  if (normalForce < 0) {
    return { pressure: null, state: physicalInvalid('正向力不可為負值') };
  }
  if (contactArea <= 0) {
    return { pressure: null, state: physicalInvalid('受力面積須大於 0') };
  }

  const pressure = normalForce === 0 ? 0 : normalForce / contactArea;
  return {
    pressure,
    state: physicalValue(pressure, { unit, precision: 2 }),
  };
}

export interface HydrostaticPressureInput {
  /** 液面下垂直深度 h (cm, >= 0) */
  depthCm: number;
  /** 液體密度 D (g/cm³, > 0) */
  liquidDensityGCm3: number;
  /** 液面大氣壓力 (gw/cm²，預設 0 僅算純液壓；1 atm ≈ 1033.6 gw/cm²) */
  atmosphericPressureGwCm2?: number;
  gravity?: number;
}

export interface HydrostaticPressureResult {
  gaugePressureGwCm2: number | null;
  totalPressureGwCm2: number | null;
  gaugePressurePa: number | null;
  totalPressurePa: number | null;
  pressureState: PhysicalState<number>;
}

/**
 * 計算靜止液體壓力 P = h * D (gw/cm²) 及對應 SI 單位帕斯卡 (Pa = ρgh)
 */
export function computeHydrostaticPressure(
  input: HydrostaticPressureInput,
): HydrostaticPressureResult {
  const { depthCm, liquidDensityGCm3 } = input;
  const atmGwCm2 = input.atmosphericPressureGwCm2 ?? 0;
  const gravity = input.gravity ?? DEFAULT_GRAVITY;

  const invalid = (reason: string): HydrostaticPressureResult => ({
    gaugePressureGwCm2: null,
    totalPressureGwCm2: null,
    gaugePressurePa: null,
    totalPressurePa: null,
    pressureState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(depthCm) ||
    !Number.isFinite(liquidDensityGCm3) ||
    !Number.isFinite(atmGwCm2) ||
    !Number.isFinite(gravity)
  ) {
    return invalid('深度、密度與大氣壓須為有限數值');
  }
  if (depthCm < 0) {
    return invalid('液面下深度不可為負值');
  }
  if (liquidDensityGCm3 <= 0 || gravity <= 0) {
    return invalid('液體密度與重力加速度須大於 0');
  }
  if (atmGwCm2 < 0) {
    return invalid('大氣壓力不可為負值');
  }

  const gaugePressureGwCm2 = depthCm === 0 ? 0 : depthCm * liquidDensityGCm3;
  const totalPressureGwCm2 = atmGwCm2 + gaugePressureGwCm2;
  // 1 gw/cm² = (1e-3 kg * g) / (1e-4 m²) = 10 * g Pa
  const gaugePressurePa = (depthCm / 100) * (liquidDensityGCm3 * 1000) * gravity;
  const totalPressurePa = atmGwCm2 * 10 * gravity + gaugePressurePa;

  return {
    gaugePressureGwCm2,
    totalPressureGwCm2,
    gaugePressurePa,
    totalPressurePa,
    pressureState: physicalValue(gaugePressureGwCm2, { unit: 'gw/cm²', precision: 2 }),
  };
}

/**
 * 計算帕斯卡原理液壓機放大力 F2 = F1 * (A2 / A1)
 */
export function computePascalHydraulic(input: {
  inputForce: number;
  area1: number;
  area2: number;
  unit?: string;
}): { outputForce: number | null; forceMultiplier: number | null; state: PhysicalState<number> } {
  const { inputForce, area1, area2 } = input;
  const unit = input.unit ?? 'N';
  if (
    !Number.isFinite(inputForce) ||
    !Number.isFinite(area1) ||
    !Number.isFinite(area2) ||
    inputForce < 0 ||
    area1 <= 0 ||
    area2 <= 0
  ) {
    return {
      outputForce: null,
      forceMultiplier: null,
      state: physicalInvalid('施力不可為負且活塞面積皆須大於 0'),
    };
  }
  const forceMultiplier = area2 / area1;
  const outputForce = inputForce === 0 ? 0 : inputForce * forceMultiplier;
  return {
    outputForce,
    forceMultiplier,
    state: physicalValue(outputForce, { unit, precision: 2 }),
  };
}

// ==================== 5. 阿基米德浮力與浮沉／視重計算 ====================

export type BuoyancyRegime = 'floating' | 'neutrally_buoyant' | 'sinking';

export interface ArchimedesInput {
  /** 物體質量 (g, > 0；即空氣重 gw) */
  objectMassG: number;
  /** 物體總體積 (cm³, > 0) */
  objectVolumeCm3: number;
  /** 液體密度 (g/cm³, > 0) */
  liquidDensityGCm3: number;
  /** 若物體受細繩／探針控制，手動指定浸入液面下體積 (cm³)；省略則算自由平衡態 */
  submergedVolumeCm3?: number;
  gravity?: number;
}

export interface ArchimedesResult {
  objectDensityGCm3: number | null;
  regime: BuoyancyRegime | null;
  submergedVolumeCm3: number | null;
  submergedFraction: number | null;
  airWeightGw: number | null;
  buoyancyGw: number | null;
  displacedLiquidMassG: number | null;
  /** 彈簧秤視重 W' = max(0, W - B) */
  apparentWeightGw: number | null;
  /** 壓入過深時所需額外下壓力（例如壓針將浮體完全壓入水中） */
  requiredDownwardPushGw: number | null;
  airWeightN: number | null;
  buoyancyN: number | null;
  apparentWeightN: number | null;
  buoyancyState: PhysicalState<number>;
  apparentWeightState: PhysicalState<number>;
}

/**
 * 計算阿基米德浮力 B = V_排 * D_液、自由浮沉判定與彈簧秤視重 W' = W - B
 */
export function computeArchimedesBuoyancy(input: ArchimedesInput): ArchimedesResult {
  const { objectMassG, objectVolumeCm3, liquidDensityGCm3 } = input;
  const gravity = input.gravity ?? DEFAULT_GRAVITY;

  const invalid = (reason: string): ArchimedesResult => ({
    objectDensityGCm3: null,
    regime: null,
    submergedVolumeCm3: null,
    submergedFraction: null,
    airWeightGw: null,
    buoyancyGw: null,
    displacedLiquidMassG: null,
    apparentWeightGw: null,
    requiredDownwardPushGw: null,
    airWeightN: null,
    buoyancyN: null,
    apparentWeightN: null,
    buoyancyState: physicalInvalid(reason),
    apparentWeightState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(objectMassG) ||
    !Number.isFinite(objectVolumeCm3) ||
    !Number.isFinite(liquidDensityGCm3) ||
    !Number.isFinite(gravity) ||
    objectMassG <= 0 ||
    objectVolumeCm3 <= 0 ||
    liquidDensityGCm3 <= 0 ||
    gravity <= 0
  ) {
    return invalid('物體質量、體積、液體密度與重力加速度皆須大於 0');
  }

  if (
    input.submergedVolumeCm3 !== undefined &&
    (!Number.isFinite(input.submergedVolumeCm3) ||
      input.submergedVolumeCm3 < 0 ||
      input.submergedVolumeCm3 > objectVolumeCm3 + EPSILON)
  ) {
    return invalid('排開液體體積須介於 0 與物體總體積之間');
  }

  const objectDensityGCm3 = objectMassG / objectVolumeCm3;
  const densityDiff = objectDensityGCm3 - liquidDensityGCm3;
  const regime: BuoyancyRegime =
    Math.abs(densityDiff) <= 1e-6
      ? 'neutrally_buoyant'
      : densityDiff < 0
        ? 'floating'
        : 'sinking';

  const submergedVolumeCm3 =
    input.submergedVolumeCm3 !== undefined
      ? Math.min(objectVolumeCm3, input.submergedVolumeCm3)
      : regime === 'floating'
        ? objectMassG / liquidDensityGCm3
        : objectVolumeCm3;

  const submergedFraction = submergedVolumeCm3 / objectVolumeCm3;
  const airWeightGw = objectMassG;
  const buoyancyGw = submergedVolumeCm3 === 0 ? 0 : submergedVolumeCm3 * liquidDensityGCm3;
  const displacedLiquidMassG = buoyancyGw;

  const rawDiff = airWeightGw - buoyancyGw;
  const apparentWeightGw = rawDiff > EPSILON ? rawDiff : 0;
  const requiredDownwardPushGw = rawDiff < -EPSILON ? -rawDiff : 0;

  const factorN = gravity / 1000;

  return {
    objectDensityGCm3,
    regime,
    submergedVolumeCm3,
    submergedFraction,
    airWeightGw,
    buoyancyGw,
    displacedLiquidMassG,
    apparentWeightGw,
    requiredDownwardPushGw,
    airWeightN: airWeightGw * factorN,
    buoyancyN: buoyancyGw * factorN,
    apparentWeightN: apparentWeightGw * factorN,
    buoyancyState: physicalValue(buoyancyGw, { unit: 'gw', precision: 2 }),
    apparentWeightState: physicalValue(apparentWeightGw, { unit: 'gw', precision: 2 }),
  };
}

// ==================== 6. 九年級延伸：運動學、耦合滑輪、電梯、圓周與 Velocity Verlet ====================

export interface Kinematics1DResult {
  positionM: number;
  velocityMps: number;
  displacementM: number;
}

/**
 * 等加速度直線運動基本公式：x(t) = x0 + v0*t + 0.5*a*t², v(t) = v0 + a*t
 */
export function computeKinematics1D(input: {
  initialPositionM?: number;
  initialVelocityMps: number;
  accelerationMps2: number;
  timeS: number;
}): Kinematics1DResult | null {
  const x0 = input.initialPositionM ?? 0;
  const { initialVelocityMps: v0, accelerationMps2: a, timeS: t } = input;
  if (
    !Number.isFinite(x0) ||
    !Number.isFinite(v0) ||
    !Number.isFinite(a) ||
    !Number.isFinite(t) ||
    t < 0
  ) {
    return null;
  }
  const displacementM = v0 * t + 0.5 * a * t * t;
  return {
    positionM: x0 + displacementM,
    velocityMps: v0 + a * t,
    displacementM,
  };
}

/**
 * 計算分段直線運動之路徑長、淨位移、平均速率與平均速度
 */
export function analyzeSegmentedMotion1D(
  displacementsM: readonly number[],
  durationsS: readonly number[],
): {
  pathLengthM: number;
  netDisplacementM: number;
  totalTimeS: number;
  averageSpeedMps: number | null;
  averageVelocityMps: number | null;
} | null {
  if (displacementsM.length === 0 || displacementsM.length !== durationsS.length) {
    return null;
  }
  let pathLengthM = 0;
  let netDisplacementM = 0;
  let totalTimeS = 0;
  for (let i = 0; i < displacementsM.length; i++) {
    const dx = displacementsM[i];
    const dt = durationsS[i];
    if (!Number.isFinite(dx) || !Number.isFinite(dt) || dt <= 0) {
      return null;
    }
    pathLengthM += Math.abs(dx);
    netDisplacementM += dx;
    totalTimeS += dt;
  }
  return {
    pathLengthM,
    netDisplacementM,
    totalTimeS,
    averageSpeedMps: totalTimeS > 0 ? pathLengthM / totalTimeS : null,
    averageVelocityMps: totalTimeS > 0 ? netDisplacementM / totalTimeS : null,
  };
}

/**
 * 打點計時器紙帶等時距位移與加速度反推 (Δx = a * T²)
 */
export function analyzeTickerTape(input: {
  positionsM: readonly number[];
  frequencyHz?: number;
  dotsPerInterval?: number;
}): {
  intervalDurationS: number;
  intervalDisplacementsM: number[];
  intervalVelocitiesMps: number[];
  intervalAccelerationsMps2: number[];
  meanAccelerationMps2: number | null;
} | null {
  const frequencyHz = input.frequencyHz ?? 60;
  const dotsPerInterval = input.dotsPerInterval ?? 1;
  const { positionsM } = input;
  if (
    !Number.isFinite(frequencyHz) ||
    frequencyHz <= 0 ||
    !Number.isInteger(dotsPerInterval) ||
    dotsPerInterval < 1 ||
    positionsM.length < 2
  ) {
    return null;
  }

  for (const pos of positionsM) {
    if (!Number.isFinite(pos)) return null;
  }

  const intervalDurationS = dotsPerInterval / frequencyHz;
  const intervalDisplacementsM: number[] = [];
  const intervalVelocitiesMps: number[] = [];

  for (let i = 1; i < positionsM.length; i++) {
    const dx = positionsM[i] - positionsM[i - 1];
    intervalDisplacementsM.push(dx);
    intervalVelocitiesMps.push(dx / intervalDurationS);
  }

  const intervalAccelerationsMps2: number[] = [];
  for (let i = 1; i < intervalDisplacementsM.length; i++) {
    const d2x = intervalDisplacementsM[i] - intervalDisplacementsM[i - 1];
    intervalAccelerationsMps2.push(d2x / (intervalDurationS * intervalDurationS));
  }

  const meanAccelerationMps2 =
    intervalAccelerationsMps2.length > 0
      ? intervalAccelerationsMps2.reduce((a, b) => a + b, 0) / intervalAccelerationsMps2.length
      : null;

  return {
    intervalDurationS,
    intervalDisplacementsM,
    intervalVelocitiesMps,
    intervalAccelerationsMps2,
    meanAccelerationMps2,
  };
}

/**
 * 水平桌面滑車－定滑輪懸掛砝碼耦合系統求解：(M + m)a = m*g - f
 */
export function computeCoupledPulleySystem(input: {
  cartMassKg: number;
  hangingMassKg: number;
  frictionForceN?: number;
  gravity?: number;
}): {
  accelerationMps2: number;
  tensionN: number;
  drivingForceN: number;
  state: PhysicalState<number>;
} {
  const { cartMassKg, hangingMassKg } = input;
  const frictionForceN = input.frictionForceN ?? 0;
  const gravity = input.gravity ?? DEFAULT_GRAVITY;

  if (
    !Number.isFinite(cartMassKg) ||
    !Number.isFinite(hangingMassKg) ||
    !Number.isFinite(frictionForceN) ||
    !Number.isFinite(gravity) ||
    cartMassKg <= 0 ||
    hangingMassKg <= 0 ||
    frictionForceN < 0 ||
    gravity <= 0
  ) {
    return {
      accelerationMps2: NaN,
      tensionN: NaN,
      drivingForceN: NaN,
      state: physicalInvalid('滑車與砝碼質量須大於 0，摩擦力不可為負'),
    };
  }

  const drivingForceN = hangingMassKg * gravity;
  if (drivingForceN <= frictionForceN) {
    return {
      accelerationMps2: 0,
      tensionN: drivingForceN,
      drivingForceN,
      state: physicalValue(0, { unit: 'm/s²', precision: 3 }),
    };
  }

  const totalMass = cartMassKg + hangingMassKg;
  const accelerationMps2 = (drivingForceN - frictionForceN) / totalMass;
  // 採用正項分子形式 T = m(Mg + f)/(M + m)，避免 m >> M 時 (g - a) 產生浮點相消誤差
  const tensionN = (hangingMassKg * (cartMassKg * gravity + frictionForceN)) / totalMass;

  return {
    accelerationMps2,
    tensionN,
    drivingForceN,
    state: physicalValue(accelerationMps2, { unit: 'm/s²', precision: 3 }),
  };
}

/**
 * 電梯體重計視重計算：N = m(g + a_up)，a_up <= -g 時完全失重或脫離地板
 */
export function computeElevatorApparentWeight(input: {
  massKg: number;
  elevatorAccelUpMps2: number;
  gravity?: number;
}): {
  trueWeightN: number;
  apparentWeightN: number;
  apparentMassKgw: number;
  isWeightlessOrSeparated: boolean;
  state: PhysicalState<number>;
} {
  const { massKg, elevatorAccelUpMps2 } = input;
  const gravity = input.gravity ?? DEFAULT_GRAVITY;

  if (
    !Number.isFinite(massKg) ||
    !Number.isFinite(elevatorAccelUpMps2) ||
    !Number.isFinite(gravity) ||
    massKg <= 0 ||
    gravity <= 0
  ) {
    return {
      trueWeightN: NaN,
      apparentWeightN: NaN,
      apparentMassKgw: NaN,
      isWeightlessOrSeparated: false,
      state: physicalInvalid('質量與重力加速度須大於 0'),
    };
  }

  const trueWeightN = massKg * gravity;
  const rawNormalN = massKg * (gravity + elevatorAccelUpMps2);
  const isWeightlessOrSeparated = rawNormalN <= EPSILON;
  const apparentWeightN = isWeightlessOrSeparated ? 0 : rawNormalN;
  const apparentMassKgw = apparentWeightN / gravity;

  return {
    trueWeightN,
    apparentWeightN,
    apparentMassKgw,
    isWeightlessOrSeparated,
    state: physicalValue(apparentMassKgw, { unit: 'kgw', precision: 2 }),
  };
}

/**
 * 等速率圓周運動向心加速度與向心力：ac = v²/r = 4π²r/T²，Fc = m*ac
 */
export function computeUniformCircularMotion(input: {
  massKg: number;
  radiusM: number;
  speedMps?: number;
  frequencyHz?: number;
  periodS?: number;
  gravity?: number;
}): {
  speedMps: number;
  periodS: number;
  frequencyHz: number;
  centripetalAccelMps2: number;
  centripetalForceN: number;
  equivalentCounterweightKg: number;
  state: PhysicalState<number>;
} {
  const { massKg, radiusM } = input;
  const gravity = input.gravity ?? DEFAULT_GRAVITY;
  const fail = (reason: string) => ({
    speedMps: NaN,
    periodS: NaN,
    frequencyHz: NaN,
    centripetalAccelMps2: NaN,
    centripetalForceN: NaN,
    equivalentCounterweightKg: NaN,
    state: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(massKg) ||
    !Number.isFinite(radiusM) ||
    !Number.isFinite(gravity) ||
    massKg <= 0 ||
    radiusM <= 0 ||
    gravity <= 0
  ) {
    return fail('質量、半徑與重力加速度皆須大於 0');
  }

  let speedMps: number;
  let periodS: number;
  let frequencyHz: number;

  if (input.speedMps !== undefined) {
    if (!Number.isFinite(input.speedMps) || input.speedMps < 0) return fail('速率不可為負值');
    speedMps = input.speedMps;
    frequencyHz = speedMps / (2 * Math.PI * radiusM);
    periodS = speedMps > 0 ? (2 * Math.PI * radiusM) / speedMps : Infinity;
  } else if (input.frequencyHz !== undefined) {
    if (!Number.isFinite(input.frequencyHz) || input.frequencyHz < 0) return fail('頻率不可為負值');
    frequencyHz = input.frequencyHz;
    speedMps = 2 * Math.PI * radiusM * frequencyHz;
    periodS = frequencyHz > 0 ? 1 / frequencyHz : Infinity;
  } else if (input.periodS !== undefined) {
    if (!Number.isFinite(input.periodS) || input.periodS <= 0) return fail('週期須大於 0');
    periodS = input.periodS;
    frequencyHz = 1 / periodS;
    speedMps = (2 * Math.PI * radiusM) / periodS;
  } else {
    return fail('須提供切線速率、頻率或週期');
  }

  const centripetalAccelMps2 = (speedMps * speedMps) / radiusM;
  const centripetalForceN = massKg * centripetalAccelMps2;

  return {
    speedMps,
    periodS,
    frequencyHz,
    centripetalAccelMps2,
    centripetalForceN,
    equivalentCounterweightKg: centripetalForceN / gravity,
    state: physicalValue(centripetalForceN, { unit: 'N', precision: 3 }),
  };
}

/**
 * 萬有引力定律計算：F = G * m1 * m2 / r²
 */
export function computeUniversalGravitation(input: {
  m1Kg: number;
  m2Kg: number;
  distanceM: number;
  gravitationalConstant?: number;
}): PhysicalState<number> {
  const G = input.gravitationalConstant ?? SI_GRAVITY_CONST;
  const { m1Kg, m2Kg, distanceM } = input;
  if (
    !Number.isFinite(m1Kg) ||
    !Number.isFinite(m2Kg) ||
    !Number.isFinite(distanceM) ||
    !Number.isFinite(G) ||
    m1Kg <= 0 ||
    m2Kg <= 0 ||
    distanceM <= 0 ||
    G <= 0
  ) {
    return physicalInvalid('質量、距離與引力常數皆須大於 0');
  }
  const force = (G * m1Kg * m2Kg) / (distanceM * distanceM);
  return physicalValue(force, { unit: 'N' });
}

export interface BodyState2D {
  position: Vector2D;
  velocity: Vector2D;
}

/**
 * 單步 Velocity Verlet 2D 辛積分器（具長期能量與角動量守恆特性）
 */
export function stepVelocityVerlet2D(
  state: BodyState2D,
  dt: number,
  computeAcceleration: (position: Vector2D) => Vector2D,
): BodyState2D {
  const a0 = computeAcceleration(state.position);
  const nextPosition: Vector2D = {
    x: state.position.x + state.velocity.x * dt + 0.5 * a0.x * dt * dt,
    y: state.position.y + state.velocity.y * dt + 0.5 * a0.y * dt * dt,
  };
  const a1 = computeAcceleration(nextPosition);
  const nextVelocity: Vector2D = {
    x: state.velocity.x + 0.5 * (a0.x + a1.x) * dt,
    y: state.velocity.y + 0.5 * (a0.y + a1.y) * dt,
  };
  return { position: nextPosition, velocity: nextVelocity };
}

export interface OrbitStepTelemetry {
  t: number;
  position: Vector2D;
  velocity: Vector2D;
  radius: number;
  speed: number;
  specificEnergy: number;
  specificAngularMomentum: number;
  sweptAreaDelta: number;
}

export interface OrbitConservationSummary {
  steps: number;
  initialSpecificEnergy: number;
  initialSpecificAngularMomentum: number;
  maxEnergyRelativeError: number;
  maxAngularMomentumRelativeError: number;
  maxSweptAreaRelativeError: number;
  minRadius: number;
  maxRadius: number;
  eccentricity: number;
  orbitType: 'circular' | 'elliptical' | 'escape';
}

/**
 * 中心萬有引力場（μ = G * M）多步 Velocity Verlet 模擬，輸出能量、角動量與克卜勒面積掃掠遙測
 */
export function simulateCentralGravityOrbit2D(input: {
  initialState: BodyState2D;
  mu: number;
  dt: number;
  steps: number;
}): OrbitStepTelemetry[] {
  const { initialState, mu, dt, steps } = input;
  const initialRadius = Math.hypot(initialState.position.x, initialState.position.y);
  if (
    !Number.isFinite(mu) ||
    mu <= 0 ||
    !Number.isFinite(dt) ||
    dt <= 0 ||
    !Number.isInteger(steps) ||
    steps < 1 ||
    !Number.isFinite(initialState.position.x) ||
    !Number.isFinite(initialState.position.y) ||
    !Number.isFinite(initialState.velocity.x) ||
    !Number.isFinite(initialState.velocity.y) ||
    initialRadius <= EPSILON
  ) {
    return [];
  }

  const centralAccel = (pos: Vector2D): Vector2D => {
    const r2 = pos.x * pos.x + pos.y * pos.y;
    const r = Math.sqrt(r2);
    if (r <= EPSILON) {
      return { x: 0, y: 0 };
    }
    const factor = -mu / (r2 * r);
    return { x: factor * pos.x, y: factor * pos.y };
  };

  const telemetry: OrbitStepTelemetry[] = [];
  let current = initialState;

  for (let i = 0; i < steps; i++) {
    const next = stepVelocityVerlet2D(current, dt, centralAccel);
    const radius = Math.hypot(next.position.x, next.position.y);
    const speed = Math.hypot(next.velocity.x, next.velocity.y);
    const specificEnergy = 0.5 * speed * speed - mu / Math.max(EPSILON, radius);
    const specificAngularMomentum =
      next.position.x * next.velocity.y - next.position.y * next.velocity.x;
    const sweptAreaDelta =
      0.5 *
      Math.abs(
        current.position.x * next.position.y - current.position.y * next.position.x,
      );

    telemetry.push({
      t: (i + 1) * dt,
      position: next.position,
      velocity: next.velocity,
      radius,
      speed,
      specificEnergy,
      specificAngularMomentum,
      sweptAreaDelta,
    });
    current = next;
  }

  return telemetry;
}

/**
 * 統計中心引力軌道模擬之長期守恆誤差（力學能、角動量、等時掃過面積）與軌道類型
 */
export function analyzeOrbitConservation(
  telemetry: readonly OrbitStepTelemetry[],
  initialState: BodyState2D,
  mu: number,
  dt: number,
): OrbitConservationSummary | null {
  if (
    telemetry.length === 0 ||
    !Number.isFinite(mu) ||
    mu <= 0 ||
    !Number.isFinite(dt) ||
    dt <= 0
  ) {
    return null;
  }
  const r0 = Math.hypot(initialState.position.x, initialState.position.y);
  const v0 = Math.hypot(initialState.velocity.x, initialState.velocity.y);
  if (!Number.isFinite(r0) || !Number.isFinite(v0) || r0 <= EPSILON) {
    return null;
  }

  const initialSpecificEnergy = 0.5 * v0 * v0 - mu / r0;
  const initialSpecificAngularMomentum =
    initialState.position.x * initialState.velocity.y -
    initialState.position.y * initialState.velocity.x;
  const expectedSweptAreaPerStep = 0.5 * Math.abs(initialSpecificAngularMomentum) * dt;

  const energyScale = Math.max(EPSILON, Math.abs(initialSpecificEnergy));
  const angMomScale = Math.max(EPSILON, Math.abs(initialSpecificAngularMomentum));
  const areaScale = Math.max(EPSILON, expectedSweptAreaPerStep);

  let maxEnergyRelativeError = 0;
  let maxAngularMomentumRelativeError = 0;
  let maxSweptAreaRelativeError = 0;
  let minRadius = r0;
  let maxRadius = r0;

  for (const step of telemetry) {
    maxEnergyRelativeError = Math.max(
      maxEnergyRelativeError,
      Math.abs(step.specificEnergy - initialSpecificEnergy) / energyScale,
    );
    maxAngularMomentumRelativeError = Math.max(
      maxAngularMomentumRelativeError,
      Math.abs(step.specificAngularMomentum - initialSpecificAngularMomentum) / angMomScale,
    );
    maxSweptAreaRelativeError = Math.max(
      maxSweptAreaRelativeError,
      Math.abs(step.sweptAreaDelta - expectedSweptAreaPerStep) / areaScale,
    );
    if (step.radius < minRadius) minRadius = step.radius;
    if (step.radius > maxRadius) maxRadius = step.radius;
  }

  // 使用 Laplace-Runge-Lenz 偏心率向量 e = (v × h)/μ - r̂，避免在圓軌道 e≈0 時產生 √ε 級精準度損失
  const ex =
    (initialState.velocity.y * initialSpecificAngularMomentum) / mu -
    initialState.position.x / r0;
  const ey =
    (-initialState.velocity.x * initialSpecificAngularMomentum) / mu -
    initialState.position.y / r0;
  const eccentricity = Math.hypot(ex, ey);
  const orbitType: OrbitConservationSummary['orbitType'] =
    initialSpecificEnergy >= -EPSILON
      ? 'escape'
      : eccentricity < 1e-4
        ? 'circular'
        : 'elliptical';

  return {
    steps: telemetry.length,
    initialSpecificEnergy,
    initialSpecificAngularMomentum,
    maxEnergyRelativeError,
    maxAngularMomentumRelativeError,
    maxSweptAreaRelativeError,
    minRadius,
    maxRadius,
    eccentricity,
    orbitType,
  };
}
