/**
 * 微觀粒子 2D 物理與化學動力引擎（零 React / DOM 依賴）
 * 涵蓋：
 * 1. 2D 彈性碰撞（動量守恆與總動能守恆，含矩形／圓形容器牆壁反彈與粒子對碰撞）
 * 2. 溫度驅動動能與速度分布（升溫加速、降溫減速、v_rms 平方正比於絕對溫度；低於 -273.15°C 回傳 invalid）
 * 3. 布朗運動（大顆花粉微粒受周圍小水分子不對稱彈性撞擊產生隨機軌跡）
 * 4. 溶解飽和與動態平衡（溶解速率 vs 結晶析出速率隨溫度與飽和度變化）
 * 5. 電解質離子解離（陽離子與陰離子自由移動並嚴格維持電中性）
 * 6. 碰撞學說有效碰撞與活化能門檻判定（供反應速率模組 M08 復用）
 */
import {
  physicalInvalid,
  physicalPausedCondition,
  physicalValue,
  type PhysicalState,
} from '../types/simulation';

export const ABSOLUTE_ZERO_C = -273.15;
export const REFERENCE_TEMP_C = 25;
export const REFERENCE_TEMP_K = 298.15;
/** 參考溫度 (25°C) 下單位質量熱運動粒子之基準均方根速率 (模擬單位/s) */
export const BASE_SPEED_AT_REF_TEMP = 84;
/** 參考溫度 (25°C) 下單位質量粒子平均動能 */
export const BASE_KE_AT_REF_TEMP = 0.5 * BASE_SPEED_AT_REF_TEMP * BASE_SPEED_AT_REF_TEMP;
/** 預設活化能門檻（相當於 25°C 基準粒子平均動能的 1.1 倍） */
export const DEFAULT_ACTIVATION_ENERGY = BASE_KE_AT_REF_TEMP * 1.1;

const EPSILON = 1e-10;

export type ParticleSimMode =
  | 'thermal'
  | 'brownian'
  | 'dissolution'
  | 'dissociation'
  | 'reaction';

export type ParticleSpecies =
  | 'gas_a'
  | 'gas_b'
  | 'solvent'
  | 'pollen'
  | 'solute_solid'
  | 'solute_dissolved'
  | 'cation'
  | 'anion'
  | 'reactant_a'
  | 'reactant_b'
  | 'product';

export type SoluteId = 'KNO3' | 'NaCl' | 'sugar';
export type ElectrolyteId = 'NaCl' | 'CaCl2' | 'HCl' | 'NaOH' | 'MgOH2';

export interface Vec2 {
  x: number;
  y: number;
}

export type ContainerBounds =
  | { shape: 'rect'; width: number; height: number }
  | { shape: 'circle'; cx: number; cy: number; radius: number };

export const DEFAULT_LENS_BOUNDS: ContainerBounds = {
  shape: 'circle',
  cx: 114,
  cy: 114,
  radius: 102,
};

export interface Particle {
  id: string;
  species: ParticleSpecies;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  /** 淨電荷（單位電荷數：陽離子 > 0，陰離子 < 0，中性 = 0） */
  charge: number;
  label?: string;
  latticeHome?: Vec2;
}

export interface CollisionFlash {
  id: string;
  x: number;
  y: number;
  kind: 'effective' | 'ineffective' | 'dissolve' | 'precipitate';
  age: number;
  maxAge: number;
}

export interface ParticleSystemConfig {
  mode: ParticleSimMode;
  temperatureC: number;
  bounds?: ContainerBounds;
  seed?: number;
  soluteId?: SoluteId;
  electrolyteId?: ElectrolyteId;
  activationEnergy?: number;
  electricFieldX?: number;
}

export interface ParticleSystemMetrics {
  particleCount: number;
  mobileCount: number;
  totalMass: number;
  totalMomentum: Vec2;
  totalKineticEnergy: number;
  meanKineticEnergy: number;
  /** 正規化平均動能指標：25°C (298.15 K) 對應 29.82，絕對零度對應 0 */
  normalizedKineticIndex: number;
  rmsSpeed: number;
  meanSpeed: number;
  kelvin: PhysicalState<number>;
  meanKineticState: PhysicalState<number>;
  brownianDisplacement: number;
  dissolvedCount: number;
  solidCount: number;
  saturationCapacity: number;
  dissolutionRate: number;
  precipitationRate: number;
  cationCount: number;
  anionCount: number;
  totalPositiveCharge: number;
  totalNegativeCharge: number;
  netCharge: number;
  isElectricallyNeutral: boolean;
  totalCollisions: number;
  effectiveCollisions: number;
  effectiveCollisionRatio: number;
  reactantCount: number;
  productCount: number;
}

export interface ParticleSystemState {
  mode: ParticleSimMode;
  temperatureC: number;
  bounds: ContainerBounds;
  soluteId: SoluteId;
  electrolyteId: ElectrolyteId;
  activationEnergy: number;
  electricFieldX: number;
  elapsedTime: number;
  stepCount: number;
  particles: Particle[];
  brownianTrail: Vec2[];
  brownianOrigin: Vec2 | null;
  collisionFlashes: CollisionFlash[];
  metrics: ParticleSystemMetrics;
  rngState: number;
  dissolutionAccumulator: number;
  precipitationAccumulator: number;
  totalCollisions: number;
  effectiveCollisions: number;
  validityState: PhysicalState<number>;
}

// ==================== 確定性亂數產生器 (Mulberry32) ====================

function nextRandom(seed: number): { value: number; nextSeed: number } {
  let t = (seed + 0x6d2b79f5) | 0;
  let next = Math.imul(t ^ (t >>> 15), t | 1);
  next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
  const value = ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  return { value, nextSeed: t };
}

function nextGaussianPair(seed: number): { z0: number; z1: number; nextSeed: number } {
  const r1 = nextRandom(seed);
  const r2 = nextRandom(r1.nextSeed);
  const u1 = Math.max(1e-7, r1.value);
  const u2 = r2.value;
  const mag = Math.sqrt(-2 * Math.log(u1));
  return {
    z0: mag * Math.cos(2 * Math.PI * u2),
    z1: mag * Math.sin(2 * Math.PI * u2),
    nextSeed: r2.nextSeed,
  };
}

// ==================== 1. 溫度換算與絕對零度驗證 ====================

export function celsiusToKelvin(tempC: number): PhysicalState<number> {
  if (!Number.isFinite(tempC)) {
    return physicalInvalid('溫度必須為有效數值');
  }
  if (tempC < ABSOLUTE_ZERO_C - 1e-9) {
    return physicalInvalid(`溫度不可低於絕對零度 (${ABSOLUTE_ZERO_C} °C)`);
  }
  const kelvin = Math.max(0, tempC - ABSOLUTE_ZERO_C);
  return physicalValue(kelvin, { unit: 'K', precision: 2 });
}

export function computeTemperatureSpeedScale(
  tempC: number,
  referenceTempC = REFERENCE_TEMP_C,
): PhysicalState<number> {
  const targetK = celsiusToKelvin(tempC);
  if (targetK.kind !== 'value') {
    return targetK;
  }
  const refK = celsiusToKelvin(referenceTempC);
  if (refK.kind !== 'value' || refK.value <= 0) {
    return physicalInvalid('參考溫度必須高於絕對零度');
  }
  return physicalValue(Math.sqrt(targetK.value / refK.value), { precision: 4 });
}

export function computeExpectedMeanKineticEnergy(tempC: number): PhysicalState<number> {
  const targetK = celsiusToKelvin(tempC);
  if (targetK.kind !== 'value') {
    return targetK;
  }
  const energy = BASE_KE_AT_REF_TEMP * (targetK.value / REFERENCE_TEMP_K);
  return physicalValue(energy, { precision: 3 });
}

export function toNormalizedKineticIndex(meanKineticEnergy: number): number {
  if (!Number.isFinite(meanKineticEnergy) || meanKineticEnergy <= 0) {
    return 0;
  }
  return (meanKineticEnergy / BASE_KE_AT_REF_TEMP) * (REFERENCE_TEMP_K * 0.1);
}

// ==================== 2. 2D 彈性碰撞與守恆計算 ====================

export interface ParticlePairCollisionResult {
  collided: boolean;
  resolvedOverlap: boolean;
  nextA: Particle;
  nextB: Particle;
  normal: Vec2;
  relativeNormalSpeed: number;
  reducedMass: number;
  collisionEnergy: number;
}

/**
 * 計算兩顆 2D 剛體圓球之彈性碰撞（嚴格維持總動量與總動能守恆）
 */
export function resolveParticlePairElasticCollision(
  a: Particle,
  b: Particle,
  restitution = 1,
): ParticlePairCollisionResult {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = a.radius + b.radius;

  if (dist >= minDist) {
    return {
      collided: false,
      resolvedOverlap: false,
      nextA: a,
      nextB: b,
      normal: { x: 1, y: 0 },
      relativeNormalSpeed: 0,
      reducedMass: 0,
      collisionEnergy: 0,
    };
  }

  const nx = dist > 1e-12 ? dx / dist : 1;
  const ny = dist > 1e-12 ? dy / dist : 0;
  const overlap = minDist - dist;

  const aFixed = !Number.isFinite(a.mass) || a.species === 'solute_solid';
  const bFixed = !Number.isFinite(b.mass) || b.species === 'solute_solid';

  const invMassA = aFixed ? 0 : 1 / Math.max(1e-9, a.mass);
  const invMassB = bFixed ? 0 : 1 / Math.max(1e-9, b.mass);
  const invMassSum = invMassA + invMassB;

  let ax = a.x;
  let ay = a.y;
  let bx = b.x;
  let by = b.y;

  if (invMassSum > 0 && overlap > 0) {
    const corrA = overlap * (invMassA / invMassSum);
    const corrB = overlap * (invMassB / invMassSum);
    ax -= corrA * nx;
    ay -= corrA * ny;
    bx += corrB * nx;
    by += corrB * ny;
  }

  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const velAlongNormal = rvx * nx + rvy * ny;

  if (velAlongNormal >= 0 || invMassSum <= 0) {
    return {
      collided: false,
      resolvedOverlap: overlap > 0,
      nextA: { ...a, x: ax, y: ay },
      nextB: { ...b, x: bx, y: by },
      normal: { x: nx, y: ny },
      relativeNormalSpeed: 0,
      reducedMass: invMassSum > 0 ? 1 / invMassSum : 0,
      collisionEnergy: 0,
    };
  }

  const e = Math.max(0, Math.min(1, restitution));
  const impulse = (-(1 + e) * velAlongNormal) / invMassSum;
  const reducedMass = 1 / invMassSum;
  const relativeNormalSpeed = -velAlongNormal;
  const collisionEnergy = 0.5 * reducedMass * relativeNormalSpeed * relativeNormalSpeed;

  const nextA: Particle = {
    ...a,
    x: ax,
    y: ay,
    vx: a.vx - impulse * invMassA * nx,
    vy: a.vy - impulse * invMassA * ny,
  };
  const nextB: Particle = {
    ...b,
    x: bx,
    y: by,
    vx: b.vx + impulse * invMassB * nx,
    vy: b.vy + impulse * invMassB * ny,
  };

  return {
    collided: true,
    resolvedOverlap: overlap > 0,
    nextA,
    nextB,
    normal: { x: nx, y: ny },
    relativeNormalSpeed,
    reducedMass,
    collisionEnergy,
  };
}

/**
 * 處理粒子與矩形／圓形容器邊界之鏡面彈性反彈（維持速率與動能守恆）
 */
export function resolveWallCollision(p: Particle, bounds: ContainerBounds): Particle {
  if (p.species === 'solute_solid') {
    return p;
  }

  let { x, y, vx, vy } = p;

  if (bounds.shape === 'rect') {
    const minX = p.radius;
    const maxX = Math.max(p.radius, bounds.width - p.radius);
    const minY = p.radius;
    const maxY = Math.max(p.radius, bounds.height - p.radius);

    if (x < minX) {
      x = minX;
      if (vx < 0) vx = -vx;
    } else if (x > maxX) {
      x = maxX;
      if (vx > 0) vx = -vx;
    }

    if (y < minY) {
      y = minY;
      if (vy < 0) vy = -vy;
    } else if (y > maxY) {
      y = maxY;
      if (vy > 0) vy = -vy;
    }

    return { ...p, x, y, vx, vy };
  }

  const maxR = Math.max(1, bounds.radius - p.radius);
  const dx = x - bounds.cx;
  const dy = y - bounds.cy;
  const dist = Math.hypot(dx, dy);

  if (dist > maxR && dist > 1e-12) {
    const nx = dx / dist;
    const ny = dy / dist;
    x = bounds.cx + nx * maxR;
    y = bounds.cy + ny * maxR;
    const radialVel = vx * nx + vy * ny;
    if (radialVel > 0) {
      vx -= 2 * radialVel * nx;
      vy -= 2 * radialVel * ny;
    }
  }

  return { ...p, x, y, vx, vy };
}

export interface ConservationMetrics {
  particleCount: number;
  mobileCount: number;
  totalMass: number;
  totalMomentum: Vec2;
  totalKineticEnergy: number;
  meanKineticEnergy: number;
  rmsSpeed: number;
  meanSpeed: number;
}

export function computeSystemConservationMetrics(
  particles: readonly Particle[],
): ConservationMetrics {
  let mobileCount = 0;
  let totalMass = 0;
  let px = 0;
  let py = 0;
  let totalKE = 0;
  let sumSqSpeed = 0;
  let sumSpeed = 0;

  for (const p of particles) {
    totalMass += p.mass;
    if (p.species === 'solute_solid') {
      continue;
    }
    mobileCount += 1;
    px += p.mass * p.vx;
    py += p.mass * p.vy;
    const sqSpeed = p.vx * p.vx + p.vy * p.vy;
    totalKE += 0.5 * p.mass * sqSpeed;
    sumSqSpeed += sqSpeed;
    sumSpeed += Math.sqrt(sqSpeed);
  }

  return {
    particleCount: particles.length,
    mobileCount,
    totalMass,
    totalMomentum: { x: px, y: py },
    totalKineticEnergy: totalKE,
    meanKineticEnergy: mobileCount > 0 ? totalKE / mobileCount : 0,
    rmsSpeed: mobileCount > 0 ? Math.sqrt(sumSqSpeed / mobileCount) : 0,
    meanSpeed: mobileCount > 0 ? sumSpeed / mobileCount : 0,
  };
}

// ==================== 3. 活化能與有效碰撞判定（供 M08 復用） ====================

export interface CollisionActivationInput {
  massA: number;
  massB: number;
  velocityA: Vec2;
  velocityB: Vec2;
  /** 由 A 指向 B 的單位法向量；未提供時使用整體相對速度 */
  normal?: Vec2;
  activationEnergy: number;
  orientationAligned?: boolean;
}

export interface CollisionEffectivenessResult {
  isEffective: boolean;
  collisionEnergy: number;
  activationEnergy: number;
  reducedMass: number;
  relativeSpeed: number;
  orientationAligned: boolean;
  energyRatio: number;
  state: PhysicalState<boolean>;
}

/**
 * 判定雙分子碰撞是否構成「有效碰撞」（動能須超越活化能 Ea 且幾何位向符合）
 */
export function evaluateCollisionEffectiveness(
  input: CollisionActivationInput,
): CollisionEffectivenessResult {
  const {
    massA,
    massB,
    velocityA,
    velocityB,
    normal,
    activationEnergy,
    orientationAligned = true,
  } = input;

  const invalid = (reason: string): CollisionEffectivenessResult => ({
    isEffective: false,
    collisionEnergy: 0,
    activationEnergy,
    reducedMass: 0,
    relativeSpeed: 0,
    orientationAligned,
    energyRatio: 0,
    state: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(massA) ||
    !Number.isFinite(massB) ||
    massA <= 0 ||
    massB <= 0
  ) {
    return invalid('碰撞粒子質量必須大於 0');
  }
  if (!Number.isFinite(activationEnergy) || activationEnergy < 0) {
    return invalid('活化能門檻不可為負數或無效值');
  }
  if (
    !Number.isFinite(velocityA.x) ||
    !Number.isFinite(velocityA.y) ||
    !Number.isFinite(velocityB.x) ||
    !Number.isFinite(velocityB.y)
  ) {
    return invalid('粒子速度必須為有限數值');
  }

  const reducedMass = (massA * massB) / (massA + massB);
  const rvx = velocityA.x - velocityB.x;
  const rvy = velocityA.y - velocityB.y;

  let relativeSpeed: number;
  if (normal) {
    const nLen = Math.hypot(normal.x, normal.y);
    if (!Number.isFinite(nLen) || nLen <= EPSILON) {
      return invalid('碰撞法向量長度不可為 0');
    }
    const nx = normal.x / nLen;
    const ny = normal.y / nLen;
    // 由 A 指向 B 的法線上，A 相對 B 的接近分量
    relativeSpeed = Math.max(0, rvx * nx + rvy * ny);
  } else {
    relativeSpeed = Math.hypot(rvx, rvy);
  }

  const collisionEnergy = 0.5 * reducedMass * relativeSpeed * relativeSpeed;
  const meetsEnergy = collisionEnergy >= activationEnergy - 1e-12;
  const isEffective = orientationAligned && meetsEnergy;
  const energyRatio =
    activationEnergy > 0 ? collisionEnergy / activationEnergy : collisionEnergy > 0 ? 1 : 1;

  return {
    isEffective,
    collisionEnergy,
    activationEnergy,
    reducedMass,
    relativeSpeed,
    orientationAligned,
    energyRatio,
    state: physicalValue(isEffective),
  };
}

// ==================== 4. 溶解度曲線與動態平衡判定（供 M02 復用） ====================

interface SolubilityPoint {
  tempC: number;
  gramsPer100gWater: number;
}

const SOLUBILITY_CURVES: Record<SoluteId, readonly SolubilityPoint[]> = {
  KNO3: [
    { tempC: 0, gramsPer100gWater: 13.3 },
    { tempC: 20, gramsPer100gWater: 31.6 },
    { tempC: 40, gramsPer100gWater: 63.9 },
    { tempC: 60, gramsPer100gWater: 110.0 },
    { tempC: 80, gramsPer100gWater: 169.0 },
    { tempC: 100, gramsPer100gWater: 246.0 },
  ],
  NaCl: [
    { tempC: 0, gramsPer100gWater: 35.7 },
    { tempC: 20, gramsPer100gWater: 36.0 },
    { tempC: 40, gramsPer100gWater: 36.6 },
    { tempC: 60, gramsPer100gWater: 37.3 },
    { tempC: 80, gramsPer100gWater: 38.4 },
    { tempC: 100, gramsPer100gWater: 39.8 },
  ],
  sugar: [
    { tempC: 0, gramsPer100gWater: 179.0 },
    { tempC: 20, gramsPer100gWater: 204.0 },
    { tempC: 40, gramsPer100gWater: 238.0 },
    { tempC: 60, gramsPer100gWater: 287.0 },
    { tempC: 80, gramsPer100gWater: 362.0 },
    { tempC: 100, gramsPer100gWater: 487.0 },
  ],
};

export function computeSolubilityPer100gWater(
  soluteId: SoluteId,
  temperatureC: number,
): PhysicalState<number> {
  const kCheck = celsiusToKelvin(temperatureC);
  if (kCheck.kind !== 'value') {
    return kCheck;
  }
  const curve = SOLUBILITY_CURVES[soluteId];
  const clampedT = Math.max(0, Math.min(100, temperatureC));

  for (let i = 1; i < curve.length; i++) {
    if (clampedT <= curve[i].tempC) {
      const p0 = curve[i - 1];
      const p1 = curve[i];
      const t = (clampedT - p0.tempC) / (p1.tempC - p0.tempC);
      return physicalValue(
        p0.gramsPer100gWater + t * (p1.gramsPer100gWater - p0.gramsPer100gWater),
        { unit: 'g/100g水', precision: 1 },
      );
    }
  }
  return physicalValue(curve[curve.length - 1].gramsPer100gWater, {
    unit: 'g/100g水',
    precision: 1,
  });
}

export interface DissolutionEquilibriumResult {
  soluteId: SoluteId;
  temperatureC: number;
  maxSolubleGrams: number;
  dissolvedGrams: number;
  precipitateGrams: number;
  saturationRatio: number;
  status: 'unsaturated' | 'saturated_equilibrium' | 'precipitating';
  dissolutionRate: number;
  precipitationRate: number;
  state: PhysicalState<number>;
}

/**
 * 計算溶質於水溶液中的飽和度、結晶析出量與微觀「溶解速率 vs 析出速率」
 */
export function evaluateDissolutionEquilibrium(input: {
  soluteId: SoluteId;
  temperatureC: number;
  addedSoluteGrams: number;
  waterMassGrams: number;
}): DissolutionEquilibriumResult {
  const { soluteId, temperatureC, addedSoluteGrams, waterMassGrams } = input;
  const solState = computeSolubilityPer100gWater(soluteId, temperatureC);

  const fail = (state: PhysicalState<number>): DissolutionEquilibriumResult => ({
    soluteId,
    temperatureC,
    maxSolubleGrams: 0,
    dissolvedGrams: 0,
    precipitateGrams: 0,
    saturationRatio: 0,
    status: 'unsaturated',
    dissolutionRate: 0,
    precipitationRate: 0,
    state,
  });

  if (solState.kind !== 'value') {
    return fail(solState);
  }
  if (!Number.isFinite(addedSoluteGrams) || addedSoluteGrams < 0) {
    return fail(physicalInvalid('加入溶質質量不可為負數'));
  }
  if (!Number.isFinite(waterMassGrams) || waterMassGrams <= 0) {
    return fail(physicalInvalid('溶劑水質量必須大於 0'));
  }

  const maxSolubleGrams = (solState.value * waterMassGrams) / 100;
  const dissolvedGrams = Math.min(addedSoluteGrams, maxSolubleGrams);
  const precipitateGrams = Math.max(0, addedSoluteGrams - maxSolubleGrams);
  const saturationRatio = maxSolubleGrams > 0 ? addedSoluteGrams / maxSolubleGrams : 0;

  const kelvin = Math.max(0, temperatureC - ABSOLUTE_ZERO_C);
  const thermalFactor = kelvin / REFERENCE_TEMP_K;
  const baseExchangeRate = kelvin <= EPSILON ? 0 : 1.2 * thermalFactor;

  let status: DissolutionEquilibriumResult['status'];
  let dissolutionRate: number;
  let precipitationRate: number;

  if (precipitateGrams <= 1e-6 && saturationRatio < 0.999) {
    status = 'unsaturated';
    dissolutionRate = baseExchangeRate * (1 + (1 - saturationRatio) * 0.6);
    precipitationRate = baseExchangeRate * saturationRatio * 0.45;
  } else if (precipitateGrams > 1e-6 && saturationRatio > 1.001) {
    status = 'saturated_equilibrium';
    dissolutionRate = baseExchangeRate;
    precipitationRate = baseExchangeRate;
  } else {
    status = 'saturated_equilibrium';
    dissolutionRate = baseExchangeRate;
    precipitationRate = baseExchangeRate;
  }

  return {
    soluteId,
    temperatureC,
    maxSolubleGrams,
    dissolvedGrams,
    precipitateGrams,
    saturationRatio,
    status,
    dissolutionRate,
    precipitationRate,
    state: physicalValue(dissolvedGrams, { unit: 'g', precision: 2 }),
  };
}

function computeMicroSaturationCapacity(
  soluteId: SoluteId,
  temperatureC: number,
  totalSoluteCount: number,
): number {
  const solState = computeSolubilityPer100gWater(soluteId, temperatureC);
  if (solState.kind !== 'value') return 0;
  if (temperatureC <= ABSOLUTE_ZERO_C + 1e-6) return 0;

  // 將 0–100°C 溶解度曲線對應至放大鏡容器中的溶質粒子飽和上限
  const maxRef = soluteId === 'KNO3' ? 175 : soluteId === 'sugar' ? 380 : 42;
  const ratio = Math.max(0.14, Math.min(1, solState.value / maxRef));
  return Math.max(2, Math.min(totalSoluteCount, Math.round(totalSoluteCount * ratio)));
}

// ==================== 5. 電解質離子解離與電中性檢驗（供 M08 復用） ====================

export interface ElectrolyteSpec {
  id: ElectrolyteId;
  formula: string;
  nameZh: string;
  cationLabel: string;
  cationCharge: number;
  cationPerUnit: number;
  anionLabel: string;
  anionCharge: number;
  anionPerUnit: number;
}

export const ELECTROLYTE_SPECS: Record<ElectrolyteId, ElectrolyteSpec> = {
  NaCl: {
    id: 'NaCl',
    formula: 'NaCl',
    nameZh: '氯化鈉',
    cationLabel: 'Na+',
    cationCharge: 1,
    cationPerUnit: 1,
    anionLabel: 'Cl-',
    anionCharge: -1,
    anionPerUnit: 1,
  },
  CaCl2: {
    id: 'CaCl2',
    formula: 'CaCl2',
    nameZh: '氯化鈣',
    cationLabel: 'Ca2+',
    cationCharge: 2,
    cationPerUnit: 1,
    anionLabel: 'Cl-',
    anionCharge: -1,
    anionPerUnit: 2,
  },
  HCl: {
    id: 'HCl',
    formula: 'HCl',
    nameZh: '鹽酸',
    cationLabel: 'H+',
    cationCharge: 1,
    cationPerUnit: 1,
    anionLabel: 'Cl-',
    anionCharge: -1,
    anionPerUnit: 1,
  },
  NaOH: {
    id: 'NaOH',
    formula: 'NaOH',
    nameZh: '氫氧化鈉',
    cationLabel: 'Na+',
    cationCharge: 1,
    cationPerUnit: 1,
    anionLabel: 'OH-',
    anionCharge: -1,
    anionPerUnit: 1,
  },
  MgOH2: {
    id: 'MgOH2',
    formula: 'Mg(OH)2',
    nameZh: '氫氧化鎂',
    cationLabel: 'Mg2+',
    cationCharge: 2,
    cationPerUnit: 1,
    anionLabel: 'OH-',
    anionCharge: -1,
    anionPerUnit: 2,
  },
};

export interface ElectroneutralityReport {
  cationCount: number;
  anionCount: number;
  totalPositiveCharge: number;
  totalNegativeCharge: number;
  netCharge: number;
  isElectricallyNeutral: boolean;
  state: PhysicalState<number>;
}

export function verifyElectroneutrality(
  particles: readonly Particle[],
): ElectroneutralityReport {
  let cationCount = 0;
  let anionCount = 0;
  let totalPositiveCharge = 0;
  let totalNegativeCharge = 0;

  for (const p of particles) {
    if (p.charge > 0) {
      cationCount += 1;
      totalPositiveCharge += p.charge;
    } else if (p.charge < 0) {
      anionCount += 1;
      totalNegativeCharge += p.charge;
    }
  }

  const netCharge = totalPositiveCharge + totalNegativeCharge;
  const isElectricallyNeutral = Math.abs(netCharge) <= EPSILON;

  return {
    cationCount,
    anionCount,
    totalPositiveCharge,
    totalNegativeCharge,
    netCharge,
    isElectricallyNeutral,
    state: physicalValue(netCharge, { unit: 'e' }),
  };
}

// ==================== 6. 粒子系統建構、調溫與單步時間積分 ====================

function isInsideBounds(x: number, y: number, r: number, bounds: ContainerBounds): boolean {
  if (bounds.shape === 'rect') {
    return x >= r && x <= bounds.width - r && y >= r && y <= bounds.height - r;
  }
  return Math.hypot(x - bounds.cx, y - bounds.cy) <= bounds.radius - r;
}

function getBoundsCenter(bounds: ContainerBounds): Vec2 {
  return bounds.shape === 'rect'
    ? { x: bounds.width / 2, y: bounds.height / 2 }
    : { x: bounds.cx, y: bounds.cy };
}

function getBoundsSpan(bounds: ContainerBounds): { minX: number; maxX: number; minY: number; maxY: number } {
  return bounds.shape === 'rect'
    ? { minX: 0, maxX: bounds.width, minY: 0, maxY: bounds.height }
    : {
        minX: bounds.cx - bounds.radius,
        maxX: bounds.cx + bounds.radius,
        minY: bounds.cy - bounds.radius,
        maxY: bounds.cy + bounds.radius,
      };
}

function findNonOverlappingPosition(
  existing: readonly Particle[],
  radius: number,
  bounds: ContainerBounds,
  seed: number,
  yRange?: { minY: number; maxY: number },
): { pos: Vec2; nextSeed: number } {
  const span = getBoundsSpan(bounds);
  const minY = yRange ? Math.max(span.minY + radius, yRange.minY) : span.minY + radius;
  const maxY = yRange ? Math.min(span.maxY - radius, yRange.maxY) : span.maxY - radius;
  let curSeed = seed;

  for (let attempt = 0; attempt < 220; attempt++) {
    const rx = nextRandom(curSeed);
    const ry = nextRandom(rx.nextSeed);
    curSeed = ry.nextSeed;

    const x = span.minX + radius + rx.value * Math.max(1, span.maxX - span.minX - 2 * radius);
    const y = minY + ry.value * Math.max(1, maxY - minY);

    if (!isInsideBounds(x, y, radius + 1, bounds)) continue;

    let overlaps = false;
    for (const p of existing) {
      if (Math.hypot(p.x - x, p.y - y) < p.radius + radius + 1.5) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      return { pos: { x, y }, nextSeed: curSeed };
    }
  }

  const center = getBoundsCenter(bounds);
  return { pos: center, nextSeed: curSeed };
}

function sampleThermalVelocity(
  mass: number,
  temperatureC: number,
  seed: number,
): { vx: number; vy: number; nextSeed: number } {
  const kState = celsiusToKelvin(temperatureC);
  if (kState.kind !== 'value' || kState.value <= 0) {
    return { vx: 0, vy: 0, nextSeed: seed };
  }
  const sigma = (BASE_SPEED_AT_REF_TEMP / Math.sqrt(2 * Math.max(0.1, mass))) *
    Math.sqrt(kState.value / REFERENCE_TEMP_K);
  const g = nextGaussianPair(seed);
  return {
    vx: g.z0 * sigma,
    vy: g.z1 * sigma,
    nextSeed: g.nextSeed,
  };
}

/**
 * 將所有可移動熱運動粒子的平均動能精確校準至目標溫度 (E_k ∝ T_K, v_rms^2 ∝ T_K)
 */
function normalizeMobileVelocitiesToTemp(
  particles: Particle[],
  temperatureC: number,
  seed: number,
): { particles: Particle[]; nextSeed: number } {
  const expectedKEState = computeExpectedMeanKineticEnergy(temperatureC);
  if (expectedKEState.kind !== 'value') {
    return { particles, nextSeed: seed };
  }
  const targetMeanKE = expectedKEState.value;

  if (targetMeanKE <= EPSILON) {
    return {
      particles: particles.map((p) =>
        p.species === 'solute_solid' ? p : { ...p, vx: 0, vy: 0 },
      ),
      nextSeed: seed,
    };
  }

  let curSeed = seed;
  let mobileCount = 0;
  let currentTotalKE = 0;

  for (const p of particles) {
    if (p.species === 'solute_solid') continue;
    mobileCount += 1;
    currentTotalKE += 0.5 * p.mass * (p.vx * p.vx + p.vy * p.vy);
  }

  if (mobileCount === 0) {
    return { particles, nextSeed: curSeed };
  }

  // 若先前在 0 K 速度皆為 0，需重新賦予熱分布初速
  if (currentTotalKE <= EPSILON) {
    const seeded = particles.map((p) => {
      if (p.species === 'solute_solid' || p.species === 'pollen') {
        return p.species === 'pollen' ? { ...p, vx: 0, vy: 0 } : p;
      }
      const v = sampleThermalVelocity(p.mass, temperatureC, curSeed);
      curSeed = v.nextSeed;
      return { ...p, vx: v.vx, vy: v.vy };
    });
    return normalizeMobileVelocitiesToTemp(seeded, temperatureC, curSeed);
  }

  const currentMeanKE = currentTotalKE / mobileCount;
  const scale = Math.sqrt(targetMeanKE / currentMeanKE);

  return {
    particles: particles.map((p) =>
      p.species === 'solute_solid'
        ? p
        : { ...p, vx: p.vx * scale, vy: p.vy * scale },
    ),
    nextSeed: curSeed,
  };
}

function buildMetrics(
  particles: readonly Particle[],
  temperatureC: number,
  options: {
    mode: ParticleSimMode;
    soluteId: SoluteId;
    brownianOrigin: Vec2 | null;
    totalCollisions: number;
    effectiveCollisions: number;
  },
): ParticleSystemMetrics {
  const cons = computeSystemConservationMetrics(particles);
  const kelvin = celsiusToKelvin(temperatureC);
  const meanKineticState =
    cons.mobileCount > 0
      ? physicalValue(cons.meanKineticEnergy, { precision: 2 })
      : physicalPausedCondition('尚無可移動粒子');

  const pollen = particles.find((p) => p.species === 'pollen');
  const brownianDisplacement =
    pollen && options.brownianOrigin
      ? Math.hypot(pollen.x - options.brownianOrigin.x, pollen.y - options.brownianOrigin.y)
      : 0;

  let dissolvedCount = 0;
  let solidCount = 0;
  let reactantCount = 0;
  let productCount = 0;

  for (const p of particles) {
    if (p.species === 'solute_dissolved') dissolvedCount += 1;
    else if (p.species === 'solute_solid') solidCount += 1;
    else if (p.species === 'reactant_a' || p.species === 'reactant_b') reactantCount += 1;
    else if (p.species === 'product') productCount += 1;
  }

  const totalSoluteCount = dissolvedCount + solidCount;
  const saturationCapacity =
    options.mode === 'dissolution'
      ? computeMicroSaturationCapacity(options.soluteId, temperatureC, totalSoluteCount)
      : 0;

  const kelvinVal = kelvin.kind === 'value' ? kelvin.value : 0;
  const thermalFactor = kelvinVal / REFERENCE_TEMP_K;
  let dissolutionRate = 0;
  let precipitationRate = 0;

  if (options.mode === 'dissolution' && kelvinVal > EPSILON && totalSoluteCount > 0) {
    const baseRate = 0.85 * thermalFactor;
    if (dissolvedCount < saturationCapacity && solidCount > 0) {
      const deficit = (saturationCapacity - dissolvedCount) / Math.max(1, saturationCapacity);
      dissolutionRate = baseRate * (1 + 1.2 * deficit);
      precipitationRate = baseRate * (1 - deficit) * 0.6;
    } else if (dissolvedCount > saturationCapacity) {
      const excess = (dissolvedCount - saturationCapacity) / Math.max(1, totalSoluteCount);
      dissolutionRate = baseRate * 0.4;
      precipitationRate = baseRate * (1.2 + 1.5 * excess);
    } else {
      dissolutionRate = solidCount > 0 ? baseRate : 0;
      precipitationRate = solidCount > 0 ? baseRate : 0;
    }
  }

  const neutrality = verifyElectroneutrality(particles);
  const effectiveCollisionRatio =
    options.totalCollisions > 0
      ? options.effectiveCollisions / options.totalCollisions
      : 0;

  return {
    particleCount: cons.particleCount,
    mobileCount: cons.mobileCount,
    totalMass: cons.totalMass,
    totalMomentum: cons.totalMomentum,
    totalKineticEnergy: cons.totalKineticEnergy,
    meanKineticEnergy: cons.meanKineticEnergy,
    normalizedKineticIndex: toNormalizedKineticIndex(cons.meanKineticEnergy),
    rmsSpeed: cons.rmsSpeed,
    meanSpeed: cons.meanSpeed,
    kelvin,
    meanKineticState,
    brownianDisplacement,
    dissolvedCount,
    solidCount,
    saturationCapacity,
    dissolutionRate,
    precipitationRate,
    cationCount: neutrality.cationCount,
    anionCount: neutrality.anionCount,
    totalPositiveCharge: neutrality.totalPositiveCharge,
    totalNegativeCharge: neutrality.totalNegativeCharge,
    netCharge: neutrality.netCharge,
    isElectricallyNeutral: neutrality.isElectricallyNeutral,
    totalCollisions: options.totalCollisions,
    effectiveCollisions: options.effectiveCollisions,
    effectiveCollisionRatio,
    reactantCount,
    productCount,
  };
}

/**
 * 依指定實驗模式與溫度初始化微觀粒子系統
 */
export function createParticleSystem(config: ParticleSystemConfig): ParticleSystemState {
  const mode = config.mode;
  const temperatureC = config.temperatureC;
  const bounds = config.bounds ?? DEFAULT_LENS_BOUNDS;
  const soluteId = config.soluteId ?? 'KNO3';
  const electrolyteId = config.electrolyteId ?? 'NaCl';
  const activationEnergy = config.activationEnergy ?? DEFAULT_ACTIVATION_ENERGY;
  const electricFieldX = config.electricFieldX ?? 0;

  const kelvinCheck = celsiusToKelvin(temperatureC);
  const safeTempC = kelvinCheck.kind === 'value' ? temperatureC : REFERENCE_TEMP_C;
  let rngState = config.seed ?? 20261216;
  const particles: Particle[] = [];
  let brownianOrigin: Vec2 | null = null;
  const brownianTrail: Vec2[] = [];

  if (mode === 'thermal') {
    const count = 24;
    for (let i = 0; i < count; i++) {
      const isA = i % 2 === 0;
      const radius = isA ? 5.5 : 4.5;
      const mass = isA ? 1.2 : 0.8;
      const { pos, nextSeed } = findNonOverlappingPosition(particles, radius, bounds, rngState);
      const vel = sampleThermalVelocity(mass, safeTempC, nextSeed);
      rngState = vel.nextSeed;
      particles.push({
        id: `th-${i}`,
        species: isA ? 'gas_a' : 'gas_b',
        x: pos.x,
        y: pos.y,
        vx: vel.vx,
        vy: vel.vy,
        radius,
        mass,
        charge: 0,
      });
    }
  } else if (mode === 'brownian') {
    const center = getBoundsCenter(bounds);
    brownianOrigin = { x: center.x, y: center.y };
    brownianTrail.push({ x: center.x, y: center.y });
    particles.push({
      id: 'pollen-0',
      species: 'pollen',
      x: center.x,
      y: center.y,
      vx: 0,
      vy: 0,
      radius: 12.5,
      mass: 10,
      charge: 0,
      label: '花粉',
    });

    const solventCount = 32;
    for (let i = 0; i < solventCount; i++) {
      const radius = 4.0;
      const mass = 1;
      const { pos, nextSeed } = findNonOverlappingPosition(particles, radius, bounds, rngState);
      const vel = sampleThermalVelocity(mass, safeTempC, nextSeed);
      rngState = vel.nextSeed;
      particles.push({
        id: `sol-${i}`,
        species: 'solvent',
        x: pos.x,
        y: pos.y,
        vx: vel.vx,
        vy: vel.vy,
        radius,
        mass,
        charge: 0,
      });
    }
  } else if (mode === 'dissolution') {
    const center = getBoundsCenter(bounds);
    const span = getBoundsSpan(bounds);
    const totalSolute = 16;
    const satCap = computeMicroSaturationCapacity(soluteId, safeTempC, totalSolute);
    const initialDissolved = Math.max(1, Math.min(totalSolute - 3, Math.round(satCap * 0.55)));
    const cols = 8;
    const spacing = 11.5;
    const startX = center.x - ((cols - 1) * spacing) / 2;
    const baseBottomY =
      bounds.shape === 'circle'
        ? bounds.cy + bounds.radius * 0.64
        : span.maxY - 18;

    for (let i = 0; i < totalSolute; i++) {
      const row = Math.floor(i / cols);
      const col = i % cols;
      const home: Vec2 = {
        x: startX + col * spacing,
        y: baseBottomY - row * spacing,
      };
      const isDissolved = i >= totalSolute - initialDissolved;

      if (!isDissolved) {
        particles.push({
          id: `solute-${i}`,
          species: 'solute_solid',
          x: home.x,
          y: home.y,
          vx: 0,
          vy: 0,
          radius: 5.2,
          mass: 1.5,
          charge: 0,
          latticeHome: home,
        });
      } else {
        const { pos, nextSeed } = findNonOverlappingPosition(
          particles,
          5.2,
          bounds,
          rngState,
          { minY: span.minY + 14, maxY: baseBottomY - 26 },
        );
        const vel = sampleThermalVelocity(1.5, safeTempC, nextSeed);
        rngState = vel.nextSeed;
        particles.push({
          id: `solute-${i}`,
          species: 'solute_dissolved',
          x: pos.x,
          y: pos.y,
          vx: vel.vx,
          vy: vel.vy,
          radius: 5.2,
          mass: 1.5,
          charge: 0,
          latticeHome: home,
        });
      }
    }

    const waterCount = 12;
    for (let i = 0; i < waterCount; i++) {
      const { pos, nextSeed } = findNonOverlappingPosition(
        particles,
        3.5,
        bounds,
        rngState,
        { minY: span.minY + 14, maxY: baseBottomY - 20 },
      );
      const vel = sampleThermalVelocity(0.9, safeTempC, nextSeed);
      rngState = vel.nextSeed;
      particles.push({
        id: `water-${i}`,
        species: 'solvent',
        x: pos.x,
        y: pos.y,
        vx: vel.vx,
        vy: vel.vy,
        radius: 3.5,
        mass: 0.9,
        charge: 0,
      });
    }
  } else if (mode === 'dissociation') {
    const spec = ELECTROLYTE_SPECS[electrolyteId];
    const formulaUnits = 6;
    for (let u = 0; u < formulaUnits; u++) {
      for (let c = 0; c < spec.cationPerUnit; c++) {
        const radius = spec.cationCharge > 1 ? 6.5 : 5.8;
        const { pos, nextSeed } = findNonOverlappingPosition(particles, radius, bounds, rngState);
        const vel = sampleThermalVelocity(1.2, safeTempC, nextSeed);
        rngState = vel.nextSeed;
        particles.push({
          id: `cat-${u}-${c}`,
          species: 'cation',
          x: pos.x,
          y: pos.y,
          vx: vel.vx,
          vy: vel.vy,
          radius,
          mass: 1.2,
          charge: spec.cationCharge,
          label: spec.cationLabel,
        });
      }
      for (let a = 0; a < spec.anionPerUnit; a++) {
        const radius = 6.2;
        const { pos, nextSeed } = findNonOverlappingPosition(particles, radius, bounds, rngState);
        const vel = sampleThermalVelocity(1.3, safeTempC, nextSeed);
        rngState = vel.nextSeed;
        particles.push({
          id: `an-${u}-${a}`,
          species: 'anion',
          x: pos.x,
          y: pos.y,
          vx: vel.vx,
          vy: vel.vy,
          radius,
          mass: 1.3,
          charge: spec.anionCharge,
          label: spec.anionLabel,
        });
      }
    }

    const waterCount = 12;
    for (let i = 0; i < waterCount; i++) {
      const { pos, nextSeed } = findNonOverlappingPosition(particles, 3.2, bounds, rngState);
      const vel = sampleThermalVelocity(0.8, safeTempC, nextSeed);
      rngState = vel.nextSeed;
      particles.push({
        id: `aq-${i}`,
        species: 'solvent',
        x: pos.x,
        y: pos.y,
        vx: vel.vx,
        vy: vel.vy,
        radius: 3.2,
        mass: 0.8,
        charge: 0,
      });
    }
  } else {
    // reaction: 有效碰撞與活化能模式
    const pairs = 14;
    for (let i = 0; i < pairs * 2; i++) {
      const isA = i % 2 === 0;
      const radius = 5.8;
      const mass = 1;
      const { pos, nextSeed } = findNonOverlappingPosition(particles, radius, bounds, rngState);
      const vel = sampleThermalVelocity(mass, safeTempC, nextSeed);
      rngState = vel.nextSeed;
      particles.push({
        id: `rx-${i}`,
        species: isA ? 'reactant_a' : 'reactant_b',
        x: pos.x,
        y: pos.y,
        vx: vel.vx,
        vy: vel.vy,
        radius,
        mass,
        charge: 0,
      });
    }
  }

  const normalized = normalizeMobileVelocitiesToTemp(particles, safeTempC, rngState);
  rngState = normalized.nextSeed;

  const validityState =
    kelvinCheck.kind === 'value'
      ? kelvinCheck
      : physicalInvalid((kelvinCheck as Extract<PhysicalState<number>, { kind: 'invalid' }>).reason);

  const metrics = buildMetrics(normalized.particles, temperatureC, {
    mode,
    soluteId,
    brownianOrigin,
    totalCollisions: 0,
    effectiveCollisions: 0,
  });

  return {
    mode,
    temperatureC,
    bounds,
    soluteId,
    electrolyteId,
    activationEnergy,
    electricFieldX,
    elapsedTime: 0,
    stepCount: 0,
    particles: normalized.particles,
    brownianTrail,
    brownianOrigin,
    collisionFlashes: [],
    metrics,
    rngState,
    dissolutionAccumulator: 0,
    precipitationAccumulator: 0,
    totalCollisions: 0,
    effectiveCollisions: 0,
    validityState,
  };
}

/**
 * 調整系統溫度並按絕對溫度平方根比例即時更新粒子速率分布（低於 -273.15°C 標記 invalid）
 */
export function setParticleSystemTemperature(
  state: ParticleSystemState,
  nextTempC: number,
): ParticleSystemState {
  const kelvinCheck = celsiusToKelvin(nextTempC);
  if (kelvinCheck.kind !== 'value') {
    const metrics = buildMetrics(state.particles, nextTempC, {
      mode: state.mode,
      soluteId: state.soluteId,
      brownianOrigin: state.brownianOrigin,
      totalCollisions: state.totalCollisions,
      effectiveCollisions: state.effectiveCollisions,
    });
    return {
      ...state,
      temperatureC: nextTempC,
      metrics,
      validityState: kelvinCheck,
    };
  }

  const normalized = normalizeMobileVelocitiesToTemp(
    state.particles,
    nextTempC,
    state.rngState,
  );

  const metrics = buildMetrics(normalized.particles, nextTempC, {
    mode: state.mode,
    soluteId: state.soluteId,
    brownianOrigin: state.brownianOrigin,
    totalCollisions: state.totalCollisions,
    effectiveCollisions: state.effectiveCollisions,
  });

  return {
    ...state,
    temperatureC: nextTempC,
    particles: normalized.particles,
    rngState: normalized.nextSeed,
    metrics,
    validityState: kelvinCheck,
  };
}

function handleDissolutionExchange(
  particles: Particle[],
  state: ParticleSystemState,
  dt: number,
  flashes: CollisionFlash[],
): {
  particles: Particle[];
  rngState: number;
  dissolutionAccumulator: number;
  precipitationAccumulator: number;
} {
  const kelvinState = celsiusToKelvin(state.temperatureC);
  if (kelvinState.kind !== 'value' || kelvinState.value <= EPSILON) {
    return {
      particles,
      rngState: state.rngState,
      dissolutionAccumulator: state.dissolutionAccumulator,
      precipitationAccumulator: state.precipitationAccumulator,
    };
  }

  const solidIndices: number[] = [];
  const dissolvedIndices: number[] = [];
  for (let i = 0; i < particles.length; i++) {
    if (particles[i].species === 'solute_solid') solidIndices.push(i);
    else if (particles[i].species === 'solute_dissolved') dissolvedIndices.push(i);
  }

  const totalSolute = solidIndices.length + dissolvedIndices.length;
  const satCap = computeMicroSaturationCapacity(state.soluteId, state.temperatureC, totalSolute);
  const thermalFactor = kelvinState.value / REFERENCE_TEMP_K;

  let dissAcc = state.dissolutionAccumulator;
  let precAcc = state.precipitationAccumulator;
  let curSeed = state.rngState;
  const next = [...particles];

  if (dissolvedIndices.length < satCap && solidIndices.length > 0) {
    const deficit = (satCap - dissolvedIndices.length) / Math.max(1, satCap);
    dissAcc += dt * (1.2 + 1.8 * deficit) * thermalFactor;
    if (dissAcc >= 1) {
      dissAcc -= 1;
      const idx = solidIndices[solidIndices.length - 1];
      const target = next[idx];
      const vel = sampleThermalVelocity(target.mass, state.temperatureC, curSeed);
      curSeed = vel.nextSeed;
      next[idx] = {
        ...target,
        species: 'solute_dissolved',
        y: target.y - 10,
        vx: vel.vx,
        vy: -Math.abs(vel.vy) - 18,
      };
      flashes.push({
        id: `fl-dis-${state.stepCount}-${idx}`,
        x: target.x,
        y: target.y,
        kind: 'dissolve',
        age: 0,
        maxAge: 0.45,
      });
    }
  } else if (dissolvedIndices.length > satCap && dissolvedIndices.length > 0) {
    const excess = (dissolvedIndices.length - satCap) / Math.max(1, totalSolute);
    precAcc += dt * (1.4 + 2.4 * excess) * Math.max(0.4, thermalFactor);
    if (precAcc >= 1) {
      precAcc -= 1;
      const idx = dissolvedIndices[0];
      const target = next[idx];
      const home = target.latticeHome ?? { x: target.x, y: target.y };
      next[idx] = {
        ...target,
        species: 'solute_solid',
        x: home.x,
        y: home.y,
        vx: 0,
        vy: 0,
      };
      flashes.push({
        id: `fl-pre-${state.stepCount}-${idx}`,
        x: home.x,
        y: home.y,
        kind: 'precipitate',
        age: 0,
        maxAge: 0.45,
      });
    }
  } else if (solidIndices.length > 0 && dissolvedIndices.length > 0) {
    // 飽和動態平衡：溶解與結晶析出以相同速率持續同步互換
    const eqRate = dt * 1.1 * thermalFactor;
    dissAcc += eqRate;
    precAcc += eqRate;
    if (dissAcc >= 1 && precAcc >= 1) {
      dissAcc -= 1;
      precAcc -= 1;
      const sIdx = solidIndices[solidIndices.length - 1];
      const dIdx = dissolvedIndices[0];
      const sPart = next[sIdx];
      const dPart = next[dIdx];
      const home = dPart.latticeHome ?? sPart.latticeHome ?? { x: sPart.x, y: sPart.y };
      const vel = sampleThermalVelocity(sPart.mass, state.temperatureC, curSeed);
      curSeed = vel.nextSeed;

      next[sIdx] = {
        ...sPart,
        species: 'solute_dissolved',
        y: sPart.y - 10,
        vx: vel.vx,
        vy: -Math.abs(vel.vy) - 16,
      };
      next[dIdx] = {
        ...dPart,
        species: 'solute_solid',
        x: home.x,
        y: home.y,
        vx: 0,
        vy: 0,
      };
      flashes.push(
        {
          id: `fl-eqd-${state.stepCount}-${sIdx}`,
          x: sPart.x,
          y: sPart.y,
          kind: 'dissolve',
          age: 0,
          maxAge: 0.45,
        },
        {
          id: `fl-eqp-${state.stepCount}-${dIdx}`,
          x: home.x,
          y: home.y,
          kind: 'precipitate',
          age: 0,
          maxAge: 0.45,
        },
      );
    }
  }

  return {
    particles: next,
    rngState: curSeed,
    dissolutionAccumulator: dissAcc,
    precipitationAccumulator: precAcc,
  };
}

/**
 * 推進微觀粒子系統時間積分 dt 秒（支持高溫子步切分防穿牆）
 */
export function stepParticleSystem(
  state: ParticleSystemState,
  dt: number,
): ParticleSystemState {
  if (state.validityState.kind !== 'value') {
    return state;
  }
  if (!Number.isFinite(dt) || dt < 0) {
    return {
      ...state,
      validityState: physicalInvalid('時間步長 dt 必須為非負有限數值'),
    };
  }
  if (dt === 0) {
    return state;
  }

  let maxSpeed = 0;
  for (const p of state.particles) {
    if (p.species === 'solute_solid') continue;
    const speed = Math.hypot(p.vx, p.vy);
    if (speed > maxSpeed) maxSpeed = speed;
  }

  const numSubsteps = Math.max(1, Math.min(24, Math.ceil((maxSpeed * dt) / 2.5)));
  const subDt = dt / numSubsteps;

  let particles = state.particles.map((p) => ({ ...p }));
  const brownianTrail = [...state.brownianTrail];
  let totalCollisions = state.totalCollisions;
  let effectiveCollisions = state.effectiveCollisions;

  const flashes: CollisionFlash[] = state.collisionFlashes
    .map((f) => ({ ...f, age: f.age + dt }))
    .filter((f) => f.age < f.maxAge);

  for (let step = 0; step < numSubsteps; step++) {
    // 1. 位置積分（含離子可選電場漂移）
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.species === 'solute_solid') continue;
      if (state.mode === 'dissociation' && state.electricFieldX !== 0 && p.charge !== 0) {
        p.vx += (p.charge * state.electricFieldX * subDt) / Math.max(0.1, p.mass);
      }
      p.x += p.vx * subDt;
      p.y += p.vy * subDt;
      particles[i] = resolveWallCollision(p, state.bounds);
    }

    // 2. 兩兩粒子彈性碰撞與反應活化能判定
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const a = particles[i];
        const b = particles[j];
        if (a.species === 'solute_solid' && b.species === 'solute_solid') {
          continue;
        }

        const res = resolveParticlePairElasticCollision(a, b, 1);
        if (!res.resolvedOverlap && !res.collided) continue;

        particles[i] = resolveWallCollision(res.nextA, state.bounds);
        particles[j] = resolveWallCollision(res.nextB, state.bounds);

        if (res.collided && state.mode === 'reaction') {
          const isReactantPair =
            (a.species === 'reactant_a' && b.species === 'reactant_b') ||
            (a.species === 'reactant_b' && b.species === 'reactant_a');
          if (isReactantPair) {
            totalCollisions += 1;
            const evalRes = evaluateCollisionEffectiveness({
              massA: a.mass,
              massB: b.mass,
              velocityA: { x: a.vx, y: a.vy },
              velocityB: { x: b.vx, y: b.vy },
              normal: res.normal,
              activationEnergy: state.activationEnergy,
            });
            if (evalRes.isEffective) {
              effectiveCollisions += 1;
              particles[i] = { ...particles[i], species: 'product' };
              particles[j] = { ...particles[j], species: 'product' };
              flashes.push({
                id: `rx-eff-${state.stepCount}-${totalCollisions}`,
                x: (a.x + b.x) / 2,
                y: (a.y + b.y) / 2,
                kind: 'effective',
                age: 0,
                maxAge: 0.55,
              });
            } else {
              flashes.push({
                id: `rx-ineff-${state.stepCount}-${totalCollisions}`,
                x: (a.x + b.x) / 2,
                y: (a.y + b.y) / 2,
                kind: 'ineffective',
                age: 0,
                maxAge: 0.25,
              });
            }
          }
        }
      }
    }

    // 3. 追蹤布朗運動花粉微粒軌跡
    if (state.mode === 'brownian') {
      const pollen = particles.find((p) => p.species === 'pollen');
      if (pollen) {
        const last = brownianTrail[brownianTrail.length - 1];
        if (!last || Math.hypot(pollen.x - last.x, pollen.y - last.y) >= 1.2) {
          brownianTrail.push({ x: pollen.x, y: pollen.y });
          if (brownianTrail.length > 110) {
            brownianTrail.shift();
          }
        }
      }
    }
  }

  let nextRng = state.rngState;
  let dissAcc = state.dissolutionAccumulator;
  let precAcc = state.precipitationAccumulator;

  if (state.mode === 'dissolution') {
    const dissRes = handleDissolutionExchange(particles, state, dt, flashes);
    particles = dissRes.particles;
    nextRng = dissRes.rngState;
    dissAcc = dissRes.dissolutionAccumulator;
    precAcc = dissRes.precipitationAccumulator;
  }

  const trimmedFlashes = flashes.slice(-14);

  const metrics = buildMetrics(particles, state.temperatureC, {
    mode: state.mode,
    soluteId: state.soluteId,
    brownianOrigin: state.brownianOrigin,
    totalCollisions,
    effectiveCollisions,
  });

  return {
    ...state,
    elapsedTime: state.elapsedTime + dt,
    stepCount: state.stepCount + 1,
    particles,
    brownianTrail,
    collisionFlashes: trimmedFlashes,
    metrics,
    rngState: nextRng,
    dissolutionAccumulator: dissAcc,
    precipitationAccumulator: precAcc,
    totalCollisions,
    effectiveCollisions,
  };
}
