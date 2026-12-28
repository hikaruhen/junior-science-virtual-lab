/**
 * M10 力學、平衡、摩擦力與流體壓力純運算引擎（零 React / DOM 依賴）
 * 只讀復用 src/engines/mechanicsEngine.ts、src/engines/dataLoggerMath.ts 與 src/types/simulation.ts。
 */
import {
  computeArchimedesBuoyancy,
  computeEquivalentSpringConstant,
  computeFrictionState,
  computeHookesLaw,
  computeHydrostaticPressure,
  computeNetForce2D,
  computePascalHydraulic,
  computeSolidPressure,
  polarForceToVector2D,
  type BuoyancyRegime,
  type FrictionRegime,
  type Vector2D,
} from '../../engines/mechanicsEngine';
import { computeLinearRegression } from '../../engines/dataLoggerMath';
import {
  physicalInvalid,
  physicalUnmodeled,
  physicalValue,
  type PhysicalState,
} from '../../types/simulation';

export const M10_DEFAULT_GRAVITY = 9.8;
export const M10_STANDARD_ATM_GW_CM2 = 1033.6; // 76 cm × 13.6 g/cm³
export const M10_STANDARD_ATM_PA = 101325;
const EPSILON = 1e-9;

export type ForceUnit = 'gf' | 'N';

function cleanNearZero(value: number, threshold = 1e-12): number {
  if (!Number.isFinite(value)) return value;
  return Math.abs(value) <= threshold ? 0 : value;
}

function normalizeAngleDeg(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

export function gfToNewtons(
  forceGf: number,
  gravity = M10_DEFAULT_GRAVITY,
): number {
  return cleanNearZero((forceGf / 1000) * gravity);
}

export function newtonsToGf(
  forceN: number,
  gravity = M10_DEFAULT_GRAVITY,
): number {
  return cleanNearZero((forceN / gravity) * 1000);
}

export function convertForce(
  value: number,
  fromUnit: ForceUnit,
  toUnit: ForceUnit,
  gravity = M10_DEFAULT_GRAVITY,
): number {
  if (!Number.isFinite(value) || !Number.isFinite(gravity) || gravity <= 0) {
    return NaN;
  }
  if (fromUnit === toUnit) return cleanNearZero(value);
  return fromUnit === 'gf'
    ? gfToNewtons(value, gravity)
    : newtonsToGf(value, gravity);
}

// ==================== 模組 A：虎克定律與彈簧串並聯 ====================

export type SpringArrangement = 'single' | 'series' | 'parallel';

export type SpringPresetId =
  | 'std_medium'
  | 'std_soft'
  | 'std_stiff'
  | 'unknown_a'
  | 'unknown_b'
  | 'unknown_c';

export interface SpringPresetSpec {
  id: SpringPresetId;
  label: string;
  isUnknown: boolean;
  springConstantGfPerCm: number;
  restLengthCm: number;
  elasticLimitForceGf: number;
}

export const M10_SPRING_PRESETS: readonly SpringPresetSpec[] = [
  {
    id: 'std_medium',
    label: '標準彈簧 (k = 20 gf/cm)',
    isUnknown: false,
    springConstantGfPerCm: 20,
    restLengthCm: 10,
    elasticLimitForceGf: 200,
  },
  {
    id: 'std_soft',
    label: '軟彈簧 (k = 10 gf/cm)',
    isUnknown: false,
    springConstantGfPerCm: 10,
    restLengthCm: 10,
    elasticLimitForceGf: 140,
  },
  {
    id: 'std_stiff',
    label: '硬彈簧 (k = 40 gf/cm)',
    isUnknown: false,
    springConstantGfPerCm: 40,
    restLengthCm: 10,
    elasticLimitForceGf: 320,
  },
  {
    id: 'unknown_a',
    label: '未知彈簧甲',
    isUnknown: true,
    springConstantGfPerCm: 25,
    restLengthCm: 10,
    elasticLimitForceGf: 250,
  },
  {
    id: 'unknown_b',
    label: '未知彈簧乙',
    isUnknown: true,
    springConstantGfPerCm: 12.5,
    restLengthCm: 10,
    elasticLimitForceGf: 175,
  },
  {
    id: 'unknown_c',
    label: '未知彈簧丙',
    isUnknown: true,
    springConstantGfPerCm: 32,
    restLengthCm: 10,
    elasticLimitForceGf: 280,
  },
] as const;

export type UnknownObjectId = 'obj_x1' | 'obj_x2' | 'obj_x3';

export interface UnknownObjectSpec {
  id: UnknownObjectId;
  label: string;
  weightGf: number;
}

export const M10_UNKNOWN_OBJECT_PRESETS: readonly UnknownObjectSpec[] = [
  { id: 'obj_x1', label: '未知掛物甲', weightGf: 75 },
  { id: 'obj_x2', label: '未知掛物乙', weightGf: 130 },
  { id: 'obj_x3', label: '未知掛物丙', weightGf: 185 },
] as const;

export interface HookeExperimentInput {
  /** 施力大小（預設非負拉伸；支援 gf 或 N） */
  force: number;
  forceUnit?: ForceUnit;
  arrangement?: SpringArrangement;
  /** 第一條彈簧彈性常數 (gf/cm) */
  k1GfPerCm: number;
  /** 第二條彈簧彈性常數 (gf/cm，僅 series/parallel 使用，預設等於 k1) */
  k2GfPerCm?: number;
  /** 單條彈簧原長 (cm)，預設 10 cm */
  restLengthCm?: number;
  /** 第一條彈簧彈性限度 (gf)，預設 200 gf */
  elasticLimit1Gf?: number;
  /** 第二條彈簧彈性限度 (gf)，預設等於 elasticLimit1Gf */
  elasticLimit2Gf?: number;
  /** 此彈簧是否曾超過彈性限度（不可逆永久形變歷史；卸載回 0 仍維持形變不復原） */
  hasPreviouslyExceededLimit?: boolean;
  gravity?: number;
}

export interface HookeExperimentResult {
  isValid: boolean;
  arrangement: SpringArrangement;
  forceUnit: ForceUnit;
  forceGf: number;
  forceN: number;
  k1GfPerCm: number;
  k2GfPerCm: number;
  equivalentKGfPerCm: number | null;
  equivalentKNPerCm: number | null;
  equivalentKNPerM: number | null;
  restLengthCm: number;
  effectiveElasticLimitGf: number | null;
  isWithinElasticLimit: boolean;
  isDeformed: boolean;
  deformationStatusText: string | null;
  extensionCm: number | null;
  totalLengthCm: number | null;
  /** 供畫面渲染永久拉長形變用的純幾何示意伸長量（不作為物理計算讀值） */
  visualExtensionCm: number;
  spring1ExtensionCm: number | null;
  spring2ExtensionCm: number | null;
  forceState: PhysicalState<number>;
  equivalentKState: PhysicalState<number>;
  extensionState: PhysicalState<number>;
  totalLengthState: PhysicalState<number>;
}

/**
 * 計算虎克定律 F = k Δx 與雙彈簧串並聯等效彈性常數，並檢查是否超過彈性限度（永久形變）
 */
export function evaluateHookeExperiment(
  input: HookeExperimentInput,
): HookeExperimentResult {
  const arrangement: SpringArrangement = input.arrangement ?? 'single';
  const forceUnit: ForceUnit = input.forceUnit ?? 'gf';
  const gravity = input.gravity ?? M10_DEFAULT_GRAVITY;
  const restLengthSingle = input.restLengthCm ?? 10;
  const k1GfPerCm = input.k1GfPerCm;
  const k2GfPerCm = input.k2GfPerCm ?? k1GfPerCm;
  const limit1Gf = input.elasticLimit1Gf ?? 200;
  const limit2Gf = input.elasticLimit2Gf ?? limit1Gf;

  const fail = (reason: string): HookeExperimentResult => ({
    isValid: false,
    arrangement,
    forceUnit,
    forceGf: NaN,
    forceN: NaN,
    k1GfPerCm,
    k2GfPerCm,
    equivalentKGfPerCm: null,
    equivalentKNPerCm: null,
    equivalentKNPerM: null,
    restLengthCm: restLengthSingle,
    effectiveElasticLimitGf: null,
    isWithinElasticLimit: false,
    isDeformed: false,
    deformationStatusText: null,
    extensionCm: null,
    totalLengthCm: null,
    visualExtensionCm: 0,
    spring1ExtensionCm: null,
    spring2ExtensionCm: null,
    forceState: physicalInvalid(reason),
    equivalentKState: physicalInvalid(reason),
    extensionState: physicalInvalid(reason),
    totalLengthState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(input.force) ||
    !Number.isFinite(k1GfPerCm) ||
    !Number.isFinite(k2GfPerCm) ||
    !Number.isFinite(restLengthSingle) ||
    !Number.isFinite(limit1Gf) ||
    !Number.isFinite(limit2Gf) ||
    !Number.isFinite(gravity) ||
    input.force < 0 ||
    k1GfPerCm <= 0 ||
    k2GfPerCm <= 0 ||
    restLengthSingle < 0 ||
    limit1Gf <= 0 ||
    limit2Gf <= 0 ||
    gravity <= 0
  ) {
    return fail('施力不可為負值，彈性常數、彈性限度與重力加速度須大於 0');
  }

  const forceGf =
    forceUnit === 'gf'
      ? cleanNearZero(input.force)
      : newtonsToGf(input.force, gravity);
  const forceN =
    forceUnit === 'N'
      ? cleanNearZero(input.force)
      : gfToNewtons(input.force, gravity);

  const springList =
    arrangement === 'single' ? [k1GfPerCm] : [k1GfPerCm, k2GfPerCm];
  const eqKRes = computeEquivalentSpringConstant(
    springList,
    arrangement === 'parallel' ? 'parallel' : 'series',
    forceUnit === 'gf' ? 'gf/cm' : 'N/cm',
  );

  if (eqKRes.equivalentK === null) {
    return fail('無法計算等效彈性常數');
  }

  const equivalentKGfPerCm = eqKRes.equivalentK;
  const equivalentKNPerCm = gfToNewtons(equivalentKGfPerCm, gravity);
  const equivalentKNPerM = equivalentKNPerCm * 100;

  const restLengthCm =
    arrangement === 'series' ? restLengthSingle * 2 : restLengthSingle;

  // 串聯時兩彈簧承受相同拉力 F；並聯時兩彈簧伸長量相等，各承擔 (k_i / (k1 + k2)) * F
  const effectiveElasticLimitGf =
    arrangement === 'single'
      ? limit1Gf
      : arrangement === 'series'
        ? Math.min(limit1Gf, limit2Gf)
        : equivalentKGfPerCm * Math.min(limit1Gf / k1GfPerCm, limit2Gf / k2GfPerCm);

  const hooke = computeHookesLaw({
    force: forceGf,
    springConstant: equivalentKGfPerCm,
    restLength: restLengthCm,
    elasticLimitForce: effectiveElasticLimitGf,
    lengthUnit: 'cm',
  });

  const displayForceVal = forceUnit === 'gf' ? forceGf : forceN;
  const displayKVal =
    forceUnit === 'gf' ? equivalentKGfPerCm : equivalentKNPerCm;

  if (hooke.isDeformed || input.hasPreviouslyExceededLimit) {
    const limitExt = effectiveElasticLimitGf / equivalentKGfPerCm;
    const overRatio = forceGf / effectiveElasticLimitGf;
    const visualExtensionCm = hooke.isDeformed
      ? limitExt * (1 + 0.55 * Math.min(1.5, overRatio - 1))
      : limitExt * (0.38 + 0.48 * Math.min(1, overRatio));
    const statusText = hooke.isDeformed
      ? '超過彈性限度（永久形變）'
      : '已永久形變（卸載無法復原，請更換新彈簧）';

    return {
      isValid: true,
      arrangement,
      forceUnit,
      forceGf,
      forceN,
      k1GfPerCm,
      k2GfPerCm,
      equivalentKGfPerCm,
      equivalentKNPerCm,
      equivalentKNPerM,
      restLengthCm,
      effectiveElasticLimitGf,
      isWithinElasticLimit: false,
      isDeformed: true,
      deformationStatusText: statusText,
      extensionCm: null,
      totalLengthCm: null,
      visualExtensionCm,
      spring1ExtensionCm: null,
      spring2ExtensionCm: null,
      forceState: physicalValue(displayForceVal, {
        unit: forceUnit,
        precision: forceUnit === 'gf' ? 1 : 3,
      }),
      equivalentKState: physicalValue(displayKVal, {
        unit: forceUnit === 'gf' ? 'gf/cm' : 'N/cm',
        precision: forceUnit === 'gf' ? 2 : 4,
      }),
      extensionState: physicalUnmodeled(statusText, { unit: 'cm' }),
      totalLengthState: physicalUnmodeled(statusText, { unit: 'cm' }),
    };
  }

  if (hooke.extension === null || hooke.totalLength === null) {
    return fail('虎克定律狀態無效');
  }

  const extensionCm = cleanNearZero(hooke.extension);
  const totalLengthCm = cleanNearZero(hooke.totalLength);
  const spring1ExtensionCm =
    arrangement === 'series'
      ? cleanNearZero(forceGf / k1GfPerCm)
      : extensionCm;
  const spring2ExtensionCm =
    arrangement === 'single'
      ? null
      : arrangement === 'series'
        ? cleanNearZero(forceGf / k2GfPerCm)
        : extensionCm;

  return {
    isValid: true,
    arrangement,
    forceUnit,
    forceGf,
    forceN,
    k1GfPerCm,
    k2GfPerCm,
    equivalentKGfPerCm,
    equivalentKNPerCm,
    equivalentKNPerM,
    restLengthCm,
    effectiveElasticLimitGf,
    isWithinElasticLimit: true,
    isDeformed: false,
    deformationStatusText: null,
    extensionCm,
    totalLengthCm,
    visualExtensionCm: extensionCm,
    spring1ExtensionCm,
    spring2ExtensionCm,
    forceState: physicalValue(displayForceVal, {
      unit: forceUnit,
      precision: forceUnit === 'gf' ? 1 : 3,
    }),
    equivalentKState: physicalValue(displayKVal, {
      unit: forceUnit === 'gf' ? 'gf/cm' : 'N/cm',
      precision: forceUnit === 'gf' ? 2 : 4,
    }),
    extensionState: physicalValue(extensionCm, { unit: 'cm', precision: 2 }),
    totalLengthState: physicalValue(totalLengthCm, { unit: 'cm', precision: 2 }),
  };
}

/**
 * 由多組彈性限度內 (Δx, F) 數據擬合彈簧彈性常數 k = ΔF / Δx
 */
export function fitHookeSpringConstant(
  samples: readonly { extensionCm: number; forceGf: number }[],
): {
  springConstantGfPerCm: number;
  interceptGf: number;
  r2: number;
  count: number;
} | null {
  const reg = computeLinearRegression(
    samples.map((s) => ({ x: s.extensionCm, y: s.forceGf })),
    3,
  );
  if (!reg || reg.slope <= 0) {
    return null;
  }
  return {
    springConstantGfPerCm: reg.slope,
    interceptGf: reg.intercept,
    r2: reg.r2,
    count: reg.count,
  };
}

/**
 * 由已測得彈性常數 k 與伸長量 Δx 反推未知物體重量 F = k * Δx
 */
export function inferWeightFromExtension(input: {
  extensionCm: number;
  springConstantGfPerCm: number;
  unit?: ForceUnit;
  gravity?: number;
}): PhysicalState<number> {
  const { extensionCm, springConstantGfPerCm } = input;
  const unit = input.unit ?? 'gf';
  const gravity = input.gravity ?? M10_DEFAULT_GRAVITY;
  if (
    !Number.isFinite(extensionCm) ||
    !Number.isFinite(springConstantGfPerCm) ||
    !Number.isFinite(gravity) ||
    extensionCm < 0 ||
    springConstantGfPerCm <= 0 ||
    gravity <= 0
  ) {
    return physicalInvalid('伸長量不可為負且彈性常數須大於 0');
  }
  const weightGf = extensionCm * springConstantGfPerCm;
  const val = unit === 'gf' ? weightGf : gfToNewtons(weightGf, gravity);
  return physicalValue(cleanNearZero(val), {
    unit,
    precision: unit === 'gf' ? 1 : 3,
  });
}

// ==================== 模組 B：鋼圈二力／三力平衡 ====================

export interface RingForceInput {
  id: string;
  label?: string;
  magnitude: number;
  angleDeg: number;
  enabled?: boolean;
}

export interface RingForceVectorResolved {
  id: string;
  label: string;
  magnitude: number;
  angleDeg: number;
  fx: number;
  fy: number;
}

export interface RingEquilibriumInput {
  forces: readonly RingForceInput[];
  unit?: ForceUnit;
  /** 判定平衡的合力容許誤差（同 unit 單位；預設 gf 下 2 gf、N 下 0.02 N） */
  tolerance?: number;
  /** 鋼圈偏離中心記號的最大示意位移 (cm) */
  maxDisplayDisplacementCm?: number;
}

export interface RingEquilibriumResult {
  isValid: boolean;
  activeForceCount: number;
  unit: ForceUnit;
  tolerance: number;
  vectors: RingForceVectorResolved[];
  netForce: Vector2D;
  netMagnitude: number | null;
  netAngleDeg: number | null;
  equilibrant: {
    magnitude: number;
    angleDeg: number;
    vector: Vector2D;
  } | null;
  isBalanced: boolean;
  /** 兩力模式時是否滿足「大小相等、方向相反、作用在同一直線」 */
  isCollinearOpposite: boolean;
  ringOffsetCm: Vector2D;
  netForceState: PhysicalState<number>;
  netAngleState: PhysicalState<number>;
}

/**
 * 計算鋼圈受 2 支或 3 支彈簧秤拉力之合力向量與靜力平衡判定
 */
export function evaluateRingEquilibrium(
  input: RingEquilibriumInput,
): RingEquilibriumResult {
  const unit: ForceUnit = input.unit ?? 'gf';
  const defaultTol = unit === 'gf' ? 2.0 : 0.02;
  const tolerance = input.tolerance ?? defaultTol;
  const maxDisp = input.maxDisplayDisplacementCm ?? 3.2;

  const activeInputs = input.forces.filter((f) => f.enabled !== false);

  const fail = (reason: string): RingEquilibriumResult => ({
    isValid: false,
    activeForceCount: activeInputs.length,
    unit,
    tolerance,
    vectors: [],
    netForce: { x: NaN, y: NaN },
    netMagnitude: null,
    netAngleDeg: null,
    equilibrant: null,
    isBalanced: false,
    isCollinearOpposite: false,
    ringOffsetCm: { x: 0, y: 0 },
    netForceState: physicalInvalid(reason),
    netAngleState: physicalInvalid(reason),
  });

  if (
    activeInputs.length < 2 ||
    !Number.isFinite(tolerance) ||
    !Number.isFinite(maxDisp) ||
    tolerance < 0 ||
    maxDisp <= 0
  ) {
    return fail('至少需要 2 支有效拉力，且容許誤差與位移上限須為非負／正值');
  }

  const vectors: RingForceVectorResolved[] = [];
  const rawVecs: Vector2D[] = [];
  let sumMagnitudes = 0;

  for (let i = 0; i < activeInputs.length; i += 1) {
    const f = activeInputs[i];
    const vec = polarForceToVector2D(f.magnitude, f.angleDeg);
    if (!vec) {
      return fail('每支彈簧秤施力大小須為非負有限數值且角度須有效');
    }
    const normAngle = normalizeAngleDeg(f.angleDeg);
    vectors.push({
      id: f.id,
      label: f.label ?? `彈簧秤 ${i + 1}`,
      magnitude: cleanNearZero(f.magnitude),
      angleDeg: cleanNearZero(normAngle),
      fx: cleanNearZero(vec.x),
      fy: cleanNearZero(vec.y),
    });
    rawVecs.push(vec);
    sumMagnitudes += f.magnitude;
  }

  const net = computeNetForce2D(rawVecs, {
    equilibriumTolerance: tolerance,
    unit,
  });

  if (net.magnitude === null || net.angleDeg === null || !net.equilibrant) {
    return fail('無法計算平面合力向量');
  }

  const isBalanced = net.isBalanced;
  const hasZeroNet = net.magnitude <= 1e-9;

  // 二力同直線反向檢核
  let isCollinearOpposite = false;
  if (vectors.length === 2) {
    const angleDiff = Math.abs(
      normalizeAngleDeg(vectors[0].angleDeg - vectors[1].angleDeg),
    );
    const oppositeDiff = Math.abs(angleDiff - 180);
    isCollinearOpposite =
      isBalanced && oppositeDiff <= 3 && (vectors[0].magnitude > 0 || vectors[1].magnitude > 0);
  }

  // 平衡時鋼圈中心精準對準十字記號；不平衡時沿合力方向產生比例偏移
  let ringOffsetCm: Vector2D = { x: 0, y: 0 };
  if (!isBalanced && net.magnitude > EPSILON) {
    const refScale = Math.max(sumMagnitudes / vectors.length, tolerance * 4, unit === 'gf' ? 40 : 0.4);
    const ratio = Math.min(1, net.magnitude / refScale);
    const dispMag = maxDisp * Math.tanh(ratio * 1.4);
    ringOffsetCm = {
      x: cleanNearZero((net.netForce.x / net.magnitude) * dispMag),
      y: cleanNearZero((net.netForce.y / net.magnitude) * dispMag),
    };
  }

  const eqAngleRaw = hasZeroNet
    ? 0
    : normalizeAngleDeg((Math.atan2(net.equilibrant.y, net.equilibrant.x) * 180) / Math.PI);

  return {
    isValid: true,
    activeForceCount: vectors.length,
    unit,
    tolerance,
    vectors,
    netForce: {
      x: cleanNearZero(net.netForce.x),
      y: cleanNearZero(net.netForce.y),
    },
    netMagnitude: cleanNearZero(net.magnitude),
    netAngleDeg: hasZeroNet ? null : cleanNearZero(net.angleDeg),
    equilibrant: {
      magnitude: cleanNearZero(net.magnitude),
      angleDeg: cleanNearZero(eqAngleRaw),
      vector: {
        x: cleanNearZero(net.equilibrant.x),
        y: cleanNearZero(net.equilibrant.y),
      },
    },
    isBalanced,
    isCollinearOpposite,
    ringOffsetCm,
    netForceState: physicalValue(cleanNearZero(net.magnitude), {
      unit,
      precision: unit === 'gf' ? 1 : 3,
    }),
    netAngleState: hasZeroNet
      ? physicalUnmodeled('合力為零時無特定指向')
      : physicalValue(cleanNearZero(net.angleDeg), { unit: '°', precision: 1 }),
  };
}

// ==================== 模組 C：靜／最大靜／動摩擦力 ====================

export type SurfaceMaterialId = 'glass' | 'wood' | 'sandpaper';
export type ContactAreaMode = 'wide' | 'narrow';

export interface SurfaceMaterialSpec {
  id: SurfaceMaterialId;
  label: string;
  muStatic: number;
  muKinetic: number;
  description: string;
}

export const M10_SURFACE_MATERIALS: readonly SurfaceMaterialSpec[] = [
  {
    id: 'glass',
    label: '光滑玻璃',
    muStatic: 0.2,
    muKinetic: 0.12,
    description: '接觸面最光滑，最大靜摩擦與動摩擦力最小',
  },
  {
    id: 'wood',
    label: '木板',
    muStatic: 0.4,
    muKinetic: 0.25,
    description: '中等粗糙度木紋桌面，典型乾摩擦對照組',
  },
  {
    id: 'sandpaper',
    label: '粗砂紙',
    muStatic: 0.75,
    muKinetic: 0.55,
    description: '表面凹凸咬合最劇烈，須極大外力才能啟動滑動',
  },
] as const;

export const M10_BLOCK_GEOMETRY = {
  baseMassG: 200,
  unitWeightMassG: 100,
  wideAreaCm2: 60, // 10 cm × 6 cm
  narrowAreaCm2: 30, // 10 cm × 3 cm
} as const;

export function getSurfaceMaterialSpec(
  surfaceId: SurfaceMaterialId,
): SurfaceMaterialSpec {
  const found = M10_SURFACE_MATERIALS.find((s) => s.id === surfaceId);
  if (!found) {
    throw new Error(`Unknown surface material id: ${surfaceId}`);
  }
  return found;
}

export interface FrictionExperimentInput {
  /** 水平拉力（正向右、負向左；單位依 unit 而定，預設 gf） */
  appliedForce: number;
  surfaceId: SurfaceMaterialId;
  /** 疊加砝碼數（每個 100 g）或直接指定 addedMassG */
  weightCount?: number;
  addedMassG?: number;
  blockMassG?: number;
  contactAreaMode?: ContactAreaMode;
  isMoving?: boolean;
  velocityMps?: number;
  unit?: ForceUnit;
  gravity?: number;
}

export interface FrictionExperimentResult {
  isValid: boolean;
  unit: ForceUnit;
  surfaceId: SurfaceMaterialId;
  surfaceLabel: string;
  muStatic: number;
  muKinetic: number;
  contactAreaMode: ContactAreaMode;
  contactAreaCm2: number;
  totalMassG: number;
  normalForceGf: number;
  normalForceN: number;
  appliedForceGf: number;
  appliedForceN: number;
  regime: FrictionRegime | null;
  regimeLabel: string;
  maxStaticFrictionGf: number | null;
  maxStaticFrictionN: number | null;
  kineticFrictionGf: number | null;
  kineticFrictionN: number | null;
  frictionForceGf: number | null;
  frictionMagnitudeGf: number | null;
  frictionForceN: number | null;
  frictionMagnitudeN: number | null;
  netForceN: number | null;
  accelerationMps2: number | null;
  willMove: boolean;
  contactPressureGwCm2: number | null;
  frictionState: PhysicalState<number>;
  maxStaticState: PhysicalState<number>;
  kineticState: PhysicalState<number>;
  accelerationState: PhysicalState<number>;
}

/**
 * 計算木塊水平拉動之靜摩擦、最大靜摩擦、動摩擦、加速度與正向壓力
 * 嚴格保證：接觸面積（wide vs narrow）絕不改變 f_s,max 與 f_k。
 */
export function evaluateFrictionExperiment(
  input: FrictionExperimentInput,
): FrictionExperimentResult {
  const unit: ForceUnit = input.unit ?? 'gf';
  const gravity = input.gravity ?? M10_DEFAULT_GRAVITY;
  const surface = getSurfaceMaterialSpec(input.surfaceId);
  const blockMassG = input.blockMassG ?? M10_BLOCK_GEOMETRY.baseMassG;
  const addedMassG =
    input.addedMassG ??
    (input.weightCount !== undefined
      ? input.weightCount * M10_BLOCK_GEOMETRY.unitWeightMassG
      : 0);
  const contactAreaMode: ContactAreaMode = input.contactAreaMode ?? 'wide';
  const contactAreaCm2 =
    contactAreaMode === 'wide'
      ? M10_BLOCK_GEOMETRY.wideAreaCm2
      : M10_BLOCK_GEOMETRY.narrowAreaCm2;

  const fail = (reason: string): FrictionExperimentResult => ({
    isValid: false,
    unit,
    surfaceId: surface.id,
    surfaceLabel: surface.label,
    muStatic: surface.muStatic,
    muKinetic: surface.muKinetic,
    contactAreaMode,
    contactAreaCm2,
    totalMassG: NaN,
    normalForceGf: NaN,
    normalForceN: NaN,
    appliedForceGf: NaN,
    appliedForceN: NaN,
    regime: null,
    regimeLabel: '無效狀態',
    maxStaticFrictionGf: null,
    maxStaticFrictionN: null,
    kineticFrictionGf: null,
    kineticFrictionN: null,
    frictionForceGf: null,
    frictionMagnitudeGf: null,
    frictionForceN: null,
    frictionMagnitudeN: null,
    netForceN: null,
    accelerationMps2: null,
    willMove: false,
    contactPressureGwCm2: null,
    frictionState: physicalInvalid(reason),
    maxStaticState: physicalInvalid(reason),
    kineticState: physicalInvalid(reason),
    accelerationState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(input.appliedForce) ||
    !Number.isFinite(blockMassG) ||
    !Number.isFinite(addedMassG) ||
    !Number.isFinite(gravity) ||
    blockMassG <= 0 ||
    addedMassG < 0 ||
    gravity <= 0
  ) {
    return fail('施力、木塊質量、外加砝碼與重力加速度須為有效數值');
  }

  const totalMassG = blockMassG + addedMassG;
  const totalMassKg = totalMassG / 1000;
  const normalForceGf = totalMassG;
  const normalForceN = gfToNewtons(normalForceGf, gravity);

  const appliedForceGf =
    unit === 'gf'
      ? cleanNearZero(input.appliedForce)
      : newtonsToGf(input.appliedForce, gravity);
  const appliedForceN =
    unit === 'N'
      ? cleanNearZero(input.appliedForce)
      : gfToNewtons(input.appliedForce, gravity);

  const engineRes = computeFrictionState({
    appliedForce: appliedForceN,
    normalForce: normalForceN,
    muStatic: surface.muStatic,
    muKinetic: surface.muKinetic,
    velocity: input.velocityMps ?? 0,
    isMoving: input.isMoving ?? false,
    contactAreaCm2,
    massKg: totalMassKg,
    unit: 'N',
  });

  if (
    engineRes.regime === null ||
    engineRes.maxStaticFriction === null ||
    engineRes.kineticFriction === null ||
    engineRes.frictionForce === null ||
    engineRes.frictionMagnitude === null ||
    engineRes.netForce === null ||
    engineRes.accelerationMps2 === null
  ) {
    return fail('摩擦力模型計算失敗');
  }

  const maxStaticFrictionN = cleanNearZero(engineRes.maxStaticFriction);
  const kineticFrictionN = cleanNearZero(engineRes.kineticFriction);
  const frictionForceN = cleanNearZero(engineRes.frictionForce);
  const frictionMagnitudeN = cleanNearZero(engineRes.frictionMagnitude);
  const netForceN = cleanNearZero(engineRes.netForce);
  const accelerationMps2 = cleanNearZero(engineRes.accelerationMps2);

  const maxStaticFrictionGf = newtonsToGf(maxStaticFrictionN, gravity);
  const kineticFrictionGf = newtonsToGf(kineticFrictionN, gravity);
  const frictionForceGf = newtonsToGf(frictionForceN, gravity);
  const frictionMagnitudeGf = newtonsToGf(frictionMagnitudeN, gravity);

  const pressureRes = computeSolidPressure({
    normalForce: normalForceGf,
    contactArea: contactAreaCm2,
    unit: 'gw/cm²',
  });

  const regimeLabel =
    engineRes.regime === 'static'
      ? '靜止（靜摩擦力 f = F）'
      : engineRes.regime === 'max_static'
        ? '臨界將動（最大靜摩擦力 f_s,max）'
        : '滑動中（動摩擦力 f_k）';

  const displayPrecision = unit === 'gf' ? 1 : 3;
  const dispFriction =
    unit === 'gf' ? frictionMagnitudeGf : frictionMagnitudeN;
  const dispMaxStatic =
    unit === 'gf' ? maxStaticFrictionGf : maxStaticFrictionN;
  const dispKinetic = unit === 'gf' ? kineticFrictionGf : kineticFrictionN;

  return {
    isValid: true,
    unit,
    surfaceId: surface.id,
    surfaceLabel: surface.label,
    muStatic: surface.muStatic,
    muKinetic: surface.muKinetic,
    contactAreaMode,
    contactAreaCm2,
    totalMassG,
    normalForceGf,
    normalForceN,
    appliedForceGf,
    appliedForceN,
    regime: engineRes.regime,
    regimeLabel,
    maxStaticFrictionGf,
    maxStaticFrictionN,
    kineticFrictionGf,
    kineticFrictionN,
    frictionForceGf,
    frictionMagnitudeGf,
    frictionForceN,
    frictionMagnitudeN,
    netForceN,
    accelerationMps2,
    willMove: engineRes.willMove,
    contactPressureGwCm2: pressureRes.pressure,
    frictionState: physicalValue(dispFriction, {
      unit,
      precision: displayPrecision,
    }),
    maxStaticState: physicalValue(dispMaxStatic, {
      unit,
      precision: displayPrecision,
    }),
    kineticState: physicalValue(dispKinetic, {
      unit,
      precision: displayPrecision,
    }),
    accelerationState: physicalValue(accelerationMps2, {
      unit: 'm/s²',
      precision: 2,
    }),
  };
}

export interface FrictionCurveSamplePoint {
  appliedForce: number;
  frictionForce: number;
  regime: FrictionRegime;
}

/**
 * 產生繪製完整 f-F 折線圖之準靜態採樣點：
 * 0 -> f_s,max（45° 斜直線）-> 瞬降為 f_k -> 水平動摩擦段
 */
export function sampleFrictionCurve(input: {
  surfaceId: SurfaceMaterialId;
  normalForceGf: number;
  maxForceGf: number;
  unit?: ForceUnit;
  gravity?: number;
  staticSteps?: number;
  kineticSteps?: number;
}): {
  isValid: boolean;
  unit: ForceUnit;
  maxStaticFriction: number;
  kineticFriction: number;
  points: FrictionCurveSamplePoint[];
} {
  const unit: ForceUnit = input.unit ?? 'gf';
  const gravity = input.gravity ?? M10_DEFAULT_GRAVITY;
  const surface = getSurfaceMaterialSpec(input.surfaceId);
  const staticSteps = Math.max(2, input.staticSteps ?? 6);
  const kineticSteps = Math.max(2, input.kineticSteps ?? 6);

  if (
    !Number.isFinite(input.normalForceGf) ||
    !Number.isFinite(input.maxForceGf) ||
    !Number.isFinite(gravity) ||
    input.normalForceGf < 0 ||
    input.maxForceGf <= 0 ||
    gravity <= 0
  ) {
    return {
      isValid: false,
      unit,
      maxStaticFriction: NaN,
      kineticFriction: NaN,
      points: [],
    };
  }

  const normalDisplay =
    unit === 'gf'
      ? input.normalForceGf
      : gfToNewtons(input.normalForceGf, gravity);
  const maxForceDisplay =
    unit === 'gf' ? input.maxForceGf : gfToNewtons(input.maxForceGf, gravity);
  const maxStatic = cleanNearZero(surface.muStatic * normalDisplay);
  const kinetic = cleanNearZero(surface.muKinetic * normalDisplay);

  const points: FrictionCurveSamplePoint[] = [];

  if (maxForceDisplay <= maxStatic + EPSILON) {
    for (let i = 0; i <= staticSteps; i += 1) {
      const fApp = (maxForceDisplay * i) / staticSteps;
      const isPeak = Math.abs(fApp - maxStatic) <= 1e-6;
      points.push({
        appliedForce: cleanNearZero(fApp),
        frictionForce: cleanNearZero(fApp),
        regime: isPeak ? 'max_static' : 'static',
      });
    }
    return {
      isValid: true,
      unit,
      maxStaticFriction: maxStatic,
      kineticFriction: kinetic,
      points,
    };
  }

  // 靜摩擦 45° 線段
  for (let i = 0; i < staticSteps; i += 1) {
    const fApp = (maxStatic * i) / staticSteps;
    points.push({
      appliedForce: cleanNearZero(fApp),
      frictionForce: cleanNearZero(fApp),
      regime: 'static',
    });
  }

  // 峰值點 (f_s,max, f_s,max)
  points.push({
    appliedForce: maxStatic,
    frictionForce: maxStatic,
    regime: 'max_static',
  });

  // 剛突破最大靜摩擦的瞬降起點 + 水平動摩擦線段
  const dropEpsilon = Math.min(
    (maxForceDisplay - maxStatic) * 0.02,
    unit === 'gf' ? 0.5 : 0.005,
  );
  const kineticStart = maxStatic + dropEpsilon;
  for (let i = 0; i <= kineticSteps; i += 1) {
    const fApp =
      kineticStart + ((maxForceDisplay - kineticStart) * i) / kineticSteps;
    points.push({
      appliedForce: cleanNearZero(fApp),
      frictionForce: kinetic,
      regime: 'kinetic',
    });
  }

  return {
    isValid: true,
    unit,
    maxStaticFriction: maxStatic,
    kineticFriction: kinetic,
    points,
  };
}

// ==================== 模組 D：流體壓力與阿基米德浮力純引擎（供 T25 直接復用） ====================

export interface SolidPressureLabInput {
  normalForceGf: number;
  contactAreaCm2: number;
  spongeStiffnessGwPerCm3?: number;
  gravity?: number;
}

export interface SolidPressureLabResult {
  isValid: boolean;
  normalForceGf: number;
  normalForceN: number;
  contactAreaCm2: number;
  pressureGwCm2: number | null;
  pressurePa: number | null;
  /** 海綿壓痕深度指標 (cm)，與固體壓力 P = F/A 成正比 */
  spongeIndentationCm: number | null;
  pressureState: PhysicalState<number>;
  pressurePaState: PhysicalState<number>;
}

/**
 * 計算固體壓力 P = F / A 與海綿受壓下陷深度指標
 */
export function evaluateSolidPressure(
  input: SolidPressureLabInput,
): SolidPressureLabResult {
  const { normalForceGf, contactAreaCm2 } = input;
  const spongeStiffness = input.spongeStiffnessGwPerCm3 ?? 12.5;
  const gravity = input.gravity ?? M10_DEFAULT_GRAVITY;

  const fail = (reason: string): SolidPressureLabResult => ({
    isValid: false,
    normalForceGf,
    normalForceN: NaN,
    contactAreaCm2,
    pressureGwCm2: null,
    pressurePa: null,
    spongeIndentationCm: null,
    pressureState: physicalInvalid(reason),
    pressurePaState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(normalForceGf) ||
    !Number.isFinite(contactAreaCm2) ||
    !Number.isFinite(spongeStiffness) ||
    !Number.isFinite(gravity) ||
    spongeStiffness <= 0 ||
    gravity <= 0
  ) {
    return fail('受力、面積、海綿勁度與重力加速度須為有效正值');
  }

  const res = computeSolidPressure({
    normalForce: normalForceGf,
    contactArea: contactAreaCm2,
    unit: 'gw/cm²',
  });

  if (res.pressure === null) {
    return fail(
      res.state.kind === 'invalid' ? res.state.reason : '固體壓力參數無效',
    );
  }

  const pressureGwCm2 = cleanNearZero(res.pressure);
  // 1 gw/cm² = 10 * g Pa
  const pressurePa = cleanNearZero(pressureGwCm2 * 10 * gravity);
  const spongeIndentationCm = cleanNearZero(pressureGwCm2 / spongeStiffness);

  return {
    isValid: true,
    normalForceGf,
    normalForceN: gfToNewtons(normalForceGf, gravity),
    contactAreaCm2,
    pressureGwCm2,
    pressurePa,
    spongeIndentationCm,
    pressureState: physicalValue(pressureGwCm2, {
      unit: 'gw/cm²',
      precision: 2,
    }),
    pressurePaState: physicalValue(pressurePa, { unit: 'Pa', precision: 1 }),
  };
}

export type LiquidPresetId =
  | 'alcohol'
  | 'water'
  | 'brine'
  | 'glycerin'
  | 'mercury';

export interface LiquidPresetSpec {
  id: LiquidPresetId;
  label: string;
  densityGCm3: number;
}

export const M10_LIQUID_PRESETS: readonly LiquidPresetSpec[] = [
  { id: 'alcohol', label: '酒精', densityGCm3: 0.8 },
  { id: 'water', label: '純水', densityGCm3: 1.0 },
  { id: 'brine', label: '食鹽水', densityGCm3: 1.2 },
  { id: 'glycerin', label: '甘油', densityGCm3: 1.26 },
  { id: 'mercury', label: '水銀', densityGCm3: 13.6 },
] as const;

export type HydrostaticProbeOrientation = 'down' | 'up' | 'side';

export interface HydrostaticProbeInput {
  depthCm: number;
  liquidDensityGCm3: number;
  orientation?: HydrostaticProbeOrientation;
  atmosphericPressureGwCm2?: number;
  manometerFluidDensityGCm3?: number;
  gravity?: number;
}

export interface HydrostaticProbeResult {
  isValid: boolean;
  depthCm: number;
  liquidDensityGCm3: number;
  orientation: HydrostaticProbeOrientation;
  gaugePressureGwCm2: number | null;
  totalPressureGwCm2: number | null;
  gaugePressurePa: number | null;
  totalPressurePa: number | null;
  /** U 型壓力計液面高度差 Δh (cm) */
  manometerDiffCm: number | null;
  pressureState: PhysicalState<number>;
  totalPressureState: PhysicalState<number>;
}

/**
 * 計算靜止液體壓力 P = h × D（同深度各方向壓力相等）
 */
export function evaluateHydrostaticProbe(
  input: HydrostaticProbeInput,
): HydrostaticProbeResult {
  const orientation: HydrostaticProbeOrientation = input.orientation ?? 'down';
  const atmosphericPressureGwCm2 =
    input.atmosphericPressureGwCm2 ?? M10_STANDARD_ATM_GW_CM2;
  const manometerFluidDensityGCm3 = input.manometerFluidDensityGCm3 ?? 1.0;
  const gravity = input.gravity ?? M10_DEFAULT_GRAVITY;

  const fail = (reason: string): HydrostaticProbeResult => ({
    isValid: false,
    depthCm: input.depthCm,
    liquidDensityGCm3: input.liquidDensityGCm3,
    orientation,
    gaugePressureGwCm2: null,
    totalPressureGwCm2: null,
    gaugePressurePa: null,
    totalPressurePa: null,
    manometerDiffCm: null,
    pressureState: physicalInvalid(reason),
    totalPressureState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(manometerFluidDensityGCm3) ||
    manometerFluidDensityGCm3 <= 0
  ) {
    return fail('壓力計液體密度須大於 0');
  }

  const hydro = computeHydrostaticPressure({
    depthCm: input.depthCm,
    liquidDensityGCm3: input.liquidDensityGCm3,
    atmosphericPressureGwCm2,
    gravity,
  });

  if (
    hydro.gaugePressureGwCm2 === null ||
    hydro.totalPressureGwCm2 === null ||
    hydro.gaugePressurePa === null ||
    hydro.totalPressurePa === null
  ) {
    return fail(
      hydro.pressureState.kind === 'invalid'
        ? hydro.pressureState.reason
        : '靜液壓參數無效',
    );
  }

  const gaugePressureGwCm2 = cleanNearZero(hydro.gaugePressureGwCm2);
  const manometerDiffCm = cleanNearZero(
    gaugePressureGwCm2 / manometerFluidDensityGCm3,
  );

  return {
    isValid: true,
    depthCm: input.depthCm,
    liquidDensityGCm3: input.liquidDensityGCm3,
    orientation,
    gaugePressureGwCm2,
    totalPressureGwCm2: cleanNearZero(hydro.totalPressureGwCm2),
    gaugePressurePa: cleanNearZero(hydro.gaugePressurePa),
    totalPressurePa: cleanNearZero(hydro.totalPressurePa),
    manometerDiffCm,
    pressureState: physicalValue(gaugePressureGwCm2, {
      unit: 'gw/cm²',
      precision: 2,
    }),
    totalPressureState: physicalValue(cleanNearZero(hydro.totalPressureGwCm2), {
      unit: 'gw/cm²',
      precision: 2,
    }),
  };
}

export interface TorricelliInput {
  /** 大氣壓（atm，標準一大氣壓為 1.0） */
  atmosphericPressureAtm?: number;
  /** 管內液體密度（g/cm³，預設水銀 13.6） */
  liquidDensityGCm3?: number;
  /** 玻璃管傾斜角度（度，0° 為鉛直，須小於 90°） */
  tubeTiltDeg?: number;
  /** 槽面以上玻璃管總長 (cm)，預設 100 cm */
  tubeLengthCm?: number;
}

export interface TorricelliResult {
  isValid: boolean;
  atmosphericPressureAtm: number;
  atmosphericPressureGwCm2: number;
  liquidDensityGCm3: number;
  tubeTiltDeg: number;
  tubeLengthCm: number;
  /** 理論垂直液柱高度 (cm) */
  theoreticalVerticalHeightCm: number | null;
  /** 實際管內垂直液柱高度 (cm) */
  actualVerticalHeightCm: number | null;
  /** 管內沿斜邊液柱長度 (cm) */
  slantColumnLengthCm: number | null;
  /** 頂端是否出現托里切利真空 */
  hasVacuumSpace: boolean;
  verticalHeightState: PhysicalState<number>;
}

/**
 * 托里切利大氣壓水銀柱：h_vert = P_atm / D_液，傾斜角度不改變垂直高度
 */
export function computeTorricelliBarometer(
  input: TorricelliInput = {},
): TorricelliResult {
  const atmosphericPressureAtm = input.atmosphericPressureAtm ?? 1;
  const liquidDensityGCm3 = input.liquidDensityGCm3 ?? 13.6;
  const tubeTiltDeg = input.tubeTiltDeg ?? 0;
  const tubeLengthCm = input.tubeLengthCm ?? 100;

  const fail = (reason: string): TorricelliResult => ({
    isValid: false,
    atmosphericPressureAtm,
    atmosphericPressureGwCm2: NaN,
    liquidDensityGCm3,
    tubeTiltDeg,
    tubeLengthCm,
    theoreticalVerticalHeightCm: null,
    actualVerticalHeightCm: null,
    slantColumnLengthCm: null,
    hasVacuumSpace: false,
    verticalHeightState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(atmosphericPressureAtm) ||
    !Number.isFinite(liquidDensityGCm3) ||
    !Number.isFinite(tubeTiltDeg) ||
    !Number.isFinite(tubeLengthCm) ||
    atmosphericPressureAtm < 0 ||
    liquidDensityGCm3 <= 0 ||
    tubeTiltDeg < 0 ||
    tubeTiltDeg >= 89.9 ||
    tubeLengthCm <= 0
  ) {
    return fail('大氣壓不可為負、密度與管長須大於 0，傾角須介於 0° 與 90° 之間');
  }

  const atmosphericPressureGwCm2 =
    atmosphericPressureAtm * M10_STANDARD_ATM_GW_CM2;
  const theoreticalVerticalHeightCm =
    atmosphericPressureGwCm2 / liquidDensityGCm3;
  const cosTilt = Math.cos((tubeTiltDeg * Math.PI) / 180);
  const maxTubeVerticalCm = tubeLengthCm * cosTilt;

  const hasVacuumSpace = maxTubeVerticalCm > theoreticalVerticalHeightCm + EPSILON;
  const actualVerticalHeightCm = hasVacuumSpace
    ? theoreticalVerticalHeightCm
    : maxTubeVerticalCm;
  const slantColumnLengthCm = hasVacuumSpace
    ? theoreticalVerticalHeightCm / cosTilt
    : tubeLengthCm;

  return {
    isValid: true,
    atmosphericPressureAtm,
    atmosphericPressureGwCm2: cleanNearZero(atmosphericPressureGwCm2),
    liquidDensityGCm3,
    tubeTiltDeg,
    tubeLengthCm,
    theoreticalVerticalHeightCm: cleanNearZero(theoreticalVerticalHeightCm),
    actualVerticalHeightCm: cleanNearZero(actualVerticalHeightCm),
    slantColumnLengthCm: cleanNearZero(slantColumnLengthCm),
    hasVacuumSpace,
    verticalHeightState: physicalValue(cleanNearZero(actualVerticalHeightCm), {
      unit: 'cm',
      precision: 1,
    }),
  };
}

export interface CommunicatingVesselsInput {
  /** 左管液柱高 (cm) */
  leftHeightCm: number;
  /** 左管液體密度 (g/cm³，預設 1.0) */
  leftDensityGCm3?: number;
  /** 右管液體密度 (g/cm³，預設等於左管即單一液體連通管) */
  rightDensityGCm3?: number;
}

export interface CommunicatingVesselsResult {
  isValid: boolean;
  leftHeightCm: number;
  rightHeightCm: number | null;
  leftDensityGCm3: number;
  rightDensityGCm3: number;
  interfacePressureGwCm2: number | null;
  isSameLevel: boolean;
  rightHeightState: PhysicalState<number>;
}

/**
 * 連通管與 U 型雙液柱平衡：h1 * D1 = h2 * D2（同液體必等高）
 */
export function computeCommunicatingVessels(
  input: CommunicatingVesselsInput,
): CommunicatingVesselsResult {
  const leftDensityGCm3 = input.leftDensityGCm3 ?? 1.0;
  const rightDensityGCm3 = input.rightDensityGCm3 ?? leftDensityGCm3;

  if (
    !Number.isFinite(input.leftHeightCm) ||
    !Number.isFinite(leftDensityGCm3) ||
    !Number.isFinite(rightDensityGCm3) ||
    input.leftHeightCm < 0 ||
    leftDensityGCm3 <= 0 ||
    rightDensityGCm3 <= 0
  ) {
    const err = physicalInvalid('液柱高度不可為負且液體密度須大於 0');
    return {
      isValid: false,
      leftHeightCm: input.leftHeightCm,
      rightHeightCm: null,
      leftDensityGCm3,
      rightDensityGCm3,
      interfacePressureGwCm2: null,
      isSameLevel: false,
      rightHeightState: err,
    };
  }

  const interfacePressureGwCm2 = cleanNearZero(
    input.leftHeightCm * leftDensityGCm3,
  );
  const rightHeightCm = cleanNearZero(
    interfacePressureGwCm2 / rightDensityGCm3,
  );
  const isSameLevel = Math.abs(rightHeightCm - input.leftHeightCm) <= 1e-6;

  return {
    isValid: true,
    leftHeightCm: input.leftHeightCm,
    rightHeightCm,
    leftDensityGCm3,
    rightDensityGCm3,
    interfacePressureGwCm2,
    isSameLevel,
    rightHeightState: physicalValue(rightHeightCm, {
      unit: 'cm',
      precision: 2,
    }),
  };
}

export interface PascalJackInput {
  inputForce: number;
  area1Cm2: number;
  area2Cm2: number;
  piston1StrokeCm?: number;
  unit?: ForceUnit;
}

export interface PascalJackResult {
  isValid: boolean;
  unit: ForceUnit;
  inputForce: number;
  area1Cm2: number;
  area2Cm2: number;
  outputForce: number | null;
  forceMultiplier: number | null;
  hydraulicPressurePerCm2: number | null;
  piston2StrokeCm: number | null;
  outputForceState: PhysicalState<number>;
}

/**
 * 帕斯卡液壓千斤頂：F1 / A1 = F2 / A2 且體積位移守恆 A1 * d1 = A2 * d2
 */
export function computePascalHydraulicJack(
  input: PascalJackInput,
): PascalJackResult {
  const unit: ForceUnit = input.unit ?? 'gf';
  const piston1StrokeCm = input.piston1StrokeCm ?? 0;

  if (!Number.isFinite(piston1StrokeCm) || piston1StrokeCm < 0) {
    return {
      isValid: false,
      unit,
      inputForce: input.inputForce,
      area1Cm2: input.area1Cm2,
      area2Cm2: input.area2Cm2,
      outputForce: null,
      forceMultiplier: null,
      hydraulicPressurePerCm2: null,
      piston2StrokeCm: null,
      outputForceState: physicalInvalid('活塞行程不可為負值'),
    };
  }

  const pascal = computePascalHydraulic({
    inputForce: input.inputForce,
    area1: input.area1Cm2,
    area2: input.area2Cm2,
    unit,
  });

  if (pascal.outputForce === null || pascal.forceMultiplier === null) {
    return {
      isValid: false,
      unit,
      inputForce: input.inputForce,
      area1Cm2: input.area1Cm2,
      area2Cm2: input.area2Cm2,
      outputForce: null,
      forceMultiplier: null,
      hydraulicPressurePerCm2: null,
      piston2StrokeCm: null,
      outputForceState: pascal.state,
    };
  }

  const pressureRes = computeSolidPressure({
    normalForce: input.inputForce,
    contactArea: input.area1Cm2,
    unit: `${unit}/cm²`,
  });

  const piston2StrokeCm = cleanNearZero(
    piston1StrokeCm * (input.area1Cm2 / input.area2Cm2),
  );

  return {
    isValid: true,
    unit,
    inputForce: input.inputForce,
    area1Cm2: input.area1Cm2,
    area2Cm2: input.area2Cm2,
    outputForce: cleanNearZero(pascal.outputForce),
    forceMultiplier: cleanNearZero(pascal.forceMultiplier),
    hydraulicPressurePerCm2:
      pressureRes.pressure !== null ? cleanNearZero(pressureRes.pressure) : null,
    piston2StrokeCm,
    outputForceState: pascal.state,
  };
}

export interface ArchimedesLabInput {
  objectMassG: number;
  objectVolumeCm3: number;
  liquidDensityGCm3: number;
  /** 若指定浸入體積比例 (0~1)，代表受彈簧秤懸吊或下壓控制；省略則算自由平衡態 */
  immersionFraction?: number;
  gravity?: number;
}

export interface ArchimedesLabResult {
  isValid: boolean;
  objectDensityGCm3: number | null;
  regime: BuoyancyRegime | null;
  regimeLabel: string;
  submergedVolumeCm3: number | null;
  submergedFraction: number | null;
  airWeightGw: number | null;
  buoyancyGw: number | null;
  apparentWeightGw: number | null;
  overflowWeightGw: number | null;
  weightLossGw: number | null;
  requiredDownwardPushGw: number | null;
  airWeightN: number | null;
  buoyancyN: number | null;
  apparentWeightN: number | null;
  buoyancyState: PhysicalState<number>;
  apparentWeightState: PhysicalState<number>;
}

/**
 * 阿基米德浮力實驗：B = V_sub * D_fluid = W - W' = 溢水重 W_排
 */
export function evaluateArchimedesImmersion(
  input: ArchimedesLabInput,
): ArchimedesLabResult {
  const gravity = input.gravity ?? M10_DEFAULT_GRAVITY;

  const fail = (reason: string): ArchimedesLabResult => ({
    isValid: false,
    objectDensityGCm3: null,
    regime: null,
    regimeLabel: '無效狀態',
    submergedVolumeCm3: null,
    submergedFraction: null,
    airWeightGw: null,
    buoyancyGw: null,
    apparentWeightGw: null,
    overflowWeightGw: null,
    weightLossGw: null,
    requiredDownwardPushGw: null,
    airWeightN: null,
    buoyancyN: null,
    apparentWeightN: null,
    buoyancyState: physicalInvalid(reason),
    apparentWeightState: physicalInvalid(reason),
  });

  if (
    input.immersionFraction !== undefined &&
    (!Number.isFinite(input.immersionFraction) ||
      input.immersionFraction < 0 ||
      input.immersionFraction > 1 + EPSILON)
  ) {
    return fail('浸入比例須介於 0 與 1 之間');
  }

  const submergedVolumeCm3 =
    input.immersionFraction !== undefined &&
    Number.isFinite(input.objectVolumeCm3)
      ? Math.min(1, Math.max(0, input.immersionFraction)) *
        input.objectVolumeCm3
      : undefined;

  const arch = computeArchimedesBuoyancy({
    objectMassG: input.objectMassG,
    objectVolumeCm3: input.objectVolumeCm3,
    liquidDensityGCm3: input.liquidDensityGCm3,
    submergedVolumeCm3,
    gravity,
  });

  if (
    arch.regime === null ||
    arch.buoyancyGw === null ||
    arch.apparentWeightGw === null ||
    arch.airWeightGw === null
  ) {
    return fail(
      arch.buoyancyState.kind === 'invalid'
        ? arch.buoyancyState.reason
        : '浮力參數無效',
    );
  }

  const regimeLabel =
    arch.regime === 'floating'
      ? '浮體（D_物 < D_液）'
      : arch.regime === 'neutrally_buoyant'
        ? '懸浮體（D_物 = D_液，懸浮在水中央）'
        : '沉體（D_物 > D_液）';

  const weightLossGw = cleanNearZero(arch.airWeightGw - arch.apparentWeightGw);

  return {
    isValid: true,
    objectDensityGCm3: arch.objectDensityGCm3,
    regime: arch.regime,
    regimeLabel,
    submergedVolumeCm3: arch.submergedVolumeCm3,
    submergedFraction: arch.submergedFraction,
    airWeightGw: arch.airWeightGw,
    buoyancyGw: arch.buoyancyGw,
    apparentWeightGw: arch.apparentWeightGw,
    overflowWeightGw: arch.displacedLiquidMassG,
    weightLossGw,
    requiredDownwardPushGw: arch.requiredDownwardPushGw,
    airWeightN: arch.airWeightN,
    buoyancyN: arch.buoyancyN,
    apparentWeightN: arch.apparentWeightN,
    buoyancyState: arch.buoyancyState,
    apparentWeightState: arch.apparentWeightState,
  };
}

export interface SubmarineBallastInput {
  /** 潛水艇船殼總體積 (cm³) */
  hullVolumeCm3: number;
  /** 空載結構質量 (g) */
  hullEmptyMassG: number;
  /** 壓載水艙注水質量 (g) */
  ballastWaterMassG: number;
  /** 外界液體密度 (g/cm³) */
  liquidDensityGCm3: number;
  /** 判定「剛好懸浮在水中央」的質量／力容許誤差 (gw) */
  neutralToleranceGw?: number;
}

export interface SubmarineBallastResult {
  isValid: boolean;
  totalMassG: number | null;
  effectiveDensityGCm3: number | null;
  maxBuoyancyGw: number | null;
  /** 正值代表上浮淨力 (B - W > 0)，負值代表下沉，接近 0 代表懸浮平衡 */
  netVerticalForceGw: number | null;
  targetTotalMassG: number | null;
  targetBallastWaterMassG: number | null;
  regime: BuoyancyRegime | null;
  isNeutrallySuspended: boolean;
  buoyancyState: PhysicalState<number>;
  weightState: PhysicalState<number>;
}

/**
 * 潛水艇排水／注水配重平衡模型：調整壓載水使總重 W = B = V_船殼 * D_液，達成懸浮在水中央
 */
export function computeSubmarineBallast(
  input: SubmarineBallastInput,
): SubmarineBallastResult {
  const {
    hullVolumeCm3,
    hullEmptyMassG,
    ballastWaterMassG,
    liquidDensityGCm3,
  } = input;
  const tol = input.neutralToleranceGw ?? 2.0;

  const fail = (reason: string): SubmarineBallastResult => ({
    isValid: false,
    totalMassG: null,
    effectiveDensityGCm3: null,
    maxBuoyancyGw: null,
    netVerticalForceGw: null,
    targetTotalMassG: null,
    targetBallastWaterMassG: null,
    regime: null,
    isNeutrallySuspended: false,
    buoyancyState: physicalInvalid(reason),
    weightState: physicalInvalid(reason),
  });

  if (
    !Number.isFinite(hullVolumeCm3) ||
    !Number.isFinite(hullEmptyMassG) ||
    !Number.isFinite(ballastWaterMassG) ||
    !Number.isFinite(liquidDensityGCm3) ||
    !Number.isFinite(tol) ||
    hullVolumeCm3 <= 0 ||
    hullEmptyMassG <= 0 ||
    ballastWaterMassG < 0 ||
    liquidDensityGCm3 <= 0 ||
    tol < 0
  ) {
    return fail('潛水艇體積、空載質量與液體密度須大於 0，壓載水量不可為負');
  }

  const totalMassG = hullEmptyMassG + ballastWaterMassG;
  const effectiveDensityGCm3 = totalMassG / hullVolumeCm3;
  const maxBuoyancyGw = hullVolumeCm3 * liquidDensityGCm3;
  const netVerticalForceGw = cleanNearZero(maxBuoyancyGw - totalMassG);
  const targetTotalMassG = maxBuoyancyGw;
  const targetBallastWaterMassG = targetTotalMassG - hullEmptyMassG;

  const isNeutrallySuspended = Math.abs(netVerticalForceGw) <= tol;
  const regime: BuoyancyRegime = isNeutrallySuspended
    ? 'neutrally_buoyant'
    : netVerticalForceGw > 0
      ? 'floating'
      : 'sinking';

  const arch = computeArchimedesBuoyancy({
    objectMassG: totalMassG,
    objectVolumeCm3: hullVolumeCm3,
    liquidDensityGCm3,
  });

  return {
    isValid: true,
    totalMassG,
    effectiveDensityGCm3: cleanNearZero(effectiveDensityGCm3),
    maxBuoyancyGw: cleanNearZero(maxBuoyancyGw),
    netVerticalForceGw,
    targetTotalMassG: cleanNearZero(targetTotalMassG),
    targetBallastWaterMassG: cleanNearZero(targetBallastWaterMassG),
    regime,
    isNeutrallySuspended,
    buoyancyState: arch.buoyancyState,
    weightState: physicalValue(totalMassG, { unit: 'gw', precision: 1 }),
  };
}
