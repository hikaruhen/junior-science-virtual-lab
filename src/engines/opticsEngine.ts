/**
 * 幾何光學運算引擎（零 React / DOM 依賴）
 * 涵蓋：反射定律、司乃耳折射與全反射臨界角、視深計算、
 * 薄透鏡與球面鏡高斯成像公式、三條特殊光線追蹤、三稜鏡色散與色光視覺基礎模型。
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

export type OpticalMediumId = 'vacuum' | 'air' | 'water' | 'acrylic' | 'glass' | 'diamond';

export interface OpticalMedium {
  id: OpticalMediumId;
  nameZh: string;
  refractiveIndex: number;
}

export const OPTICAL_MEDIA: Readonly<Record<OpticalMediumId, OpticalMedium>> = {
  vacuum: { id: 'vacuum', nameZh: '真空', refractiveIndex: 1.0 },
  air: { id: 'air', nameZh: '空氣', refractiveIndex: 1.0 },
  water: { id: 'water', nameZh: '水', refractiveIndex: 1.333 },
  acrylic: { id: 'acrylic', nameZh: '壓克力', refractiveIndex: 1.49 },
  glass: { id: 'glass', nameZh: '玻璃', refractiveIndex: 1.5 },
  diamond: { id: 'diamond', nameZh: '鑽石', refractiveIndex: 2.42 },
} as const;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const EPSILON = 1e-9;

function normalizeVector2D(v: Vector2D): Vector2D | null {
  if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) {
    return null;
  }
  const len = Math.hypot(v.x, v.y);
  if (len <= EPSILON) {
    return null;
  }
  return { x: v.x / len, y: v.y / len };
}

// ==================== 1. 反射定律 ====================

export interface ReflectionResult {
  incidentAngleDeg: number;
  reflectedAngleDeg: number;
  deviationAngleDeg: number;
  reflectedState: PhysicalState<number>;
}

/**
 * 計算平面介面反射角（入射角等於反射角，皆以法線為基準 0°–90°）
 */
export function computeReflectionLaw(incidentAngleDeg: number): ReflectionResult {
  if (!Number.isFinite(incidentAngleDeg) || incidentAngleDeg < 0 || incidentAngleDeg > 90) {
    return {
      incidentAngleDeg,
      reflectedAngleDeg: NaN,
      deviationAngleDeg: NaN,
      reflectedState: physicalInvalid('入射角須介於 0° 至 90° 之間'),
    };
  }

  const reflectedAngleDeg = incidentAngleDeg === 0 ? 0 : incidentAngleDeg;
  const deviationAngleDeg = 180 - 2 * reflectedAngleDeg;

  return {
    incidentAngleDeg,
    reflectedAngleDeg,
    deviationAngleDeg,
    reflectedState: physicalValue(reflectedAngleDeg, { unit: '°', precision: 1 }),
  };
}

/**
 * 計算 2D 單位方向向量的反射向量：r = d - 2(d·n)n
 */
export function reflectVector2D(incidentDir: Vector2D, normal: Vector2D): Vector2D | null {
  const d = normalizeVector2D(incidentDir);
  const n = normalizeVector2D(normal);
  if (!d || !n) {
    return null;
  }
  const dot = d.x * n.x + d.y * n.y;
  const reflected = {
    x: d.x - 2 * dot * n.x,
    y: d.y - 2 * dot * n.y,
  };
  return normalizeVector2D(reflected);
}

// ==================== 2. 司乃耳折射定律與臨界角全反射 ====================

export interface SnellInput {
  n1: number;
  n2: number;
  incidentAngleDeg: number;
}

export interface SnellResult {
  n1: number;
  n2: number;
  incidentAngleDeg: number;
  reflectedAngleDeg: number;
  refractedAngleDeg: number | null;
  criticalAngleDeg: number | null;
  isTotalInternalReflection: boolean;
  isAtCriticalAngle: boolean;
  refractedState: PhysicalState<number>;
  criticalAngleState: PhysicalState<number>;
}

/**
 * 計算司乃耳折射定律 n1 * sin(θ1) = n2 * sin(θ2)、臨界角與全反射判定
 */
export function computeSnellRefraction(input: SnellInput): SnellResult {
  const { n1, n2, incidentAngleDeg } = input;

  if (
    !Number.isFinite(n1) ||
    !Number.isFinite(n2) ||
    !Number.isFinite(incidentAngleDeg) ||
    n1 < 1 ||
    n2 < 1
  ) {
    return {
      n1,
      n2,
      incidentAngleDeg,
      reflectedAngleDeg: NaN,
      refractedAngleDeg: null,
      criticalAngleDeg: null,
      isTotalInternalReflection: false,
      isAtCriticalAngle: false,
      refractedState: physicalInvalid('折射率須為大於或等於 1 的有限數值'),
      criticalAngleState: physicalInvalid('折射率須為大於或等於 1 的有限數值'),
    };
  }

  if (incidentAngleDeg < 0 || incidentAngleDeg > 90) {
    return {
      n1,
      n2,
      incidentAngleDeg,
      reflectedAngleDeg: NaN,
      refractedAngleDeg: null,
      criticalAngleDeg: null,
      isTotalInternalReflection: false,
      isAtCriticalAngle: false,
      refractedState: physicalInvalid('入射角須介於 0° 至 90° 之間'),
      criticalAngleState:
        n1 > n2
          ? physicalValue(Math.asin(n2 / n1) * RAD_TO_DEG, { unit: '°', precision: 2 })
          : physicalInvalid('n₁ ≤ n₂ 時不存在全反射臨界角'),
    };
  }

  const criticalAngleDeg = n1 > n2 ? Math.asin(n2 / n1) * RAD_TO_DEG : null;
  const criticalAngleState =
    criticalAngleDeg !== null
      ? physicalValue(criticalAngleDeg, { unit: '°', precision: 2 })
      : physicalInvalid('光由光疏進入光密介質，不存在全反射臨界角');

  const sinTheta1 = Math.sin(incidentAngleDeg * DEG_TO_RAD);
  const sinTheta2 = (n1 / n2) * sinTheta1;

  // 超過臨界角（嚴格大於 1）即發生全反射，無折射光線
  if (sinTheta2 > 1 + 1e-12) {
    return {
      n1,
      n2,
      incidentAngleDeg,
      reflectedAngleDeg: incidentAngleDeg,
      refractedAngleDeg: null,
      criticalAngleDeg,
      isTotalInternalReflection: true,
      isAtCriticalAngle: false,
      refractedState: physicalInvalid('入射角大於臨界角，發生全反射無折射光'),
      criticalAngleState,
    };
  }

  const clampedSin = Math.min(1, Math.max(0, sinTheta2));
  const isAtCriticalAngle = n1 > n2 && Math.abs(sinTheta2 - 1) <= 1e-12;
  const refractedAngleDeg = isAtCriticalAngle ? 90 : Math.asin(clampedSin) * RAD_TO_DEG;

  return {
    n1,
    n2,
    incidentAngleDeg,
    reflectedAngleDeg: incidentAngleDeg,
    refractedAngleDeg,
    criticalAngleDeg,
    isTotalInternalReflection: false,
    isAtCriticalAngle,
    refractedState: physicalValue(refractedAngleDeg, { unit: '°', precision: 2 }),
    criticalAngleState,
  };
}

/**
 * 計算 2D 單位方向向量通過介面的折射向量（發生全反射時回傳 null）
 * @param incidentDir 入射光單位方向向量（指向介面）
 * @param normal 介面法線（指回入射介質側或同側皆可，內部自動對齊）
 */
export function refractVector2D(
  incidentDir: Vector2D,
  normal: Vector2D,
  n1: number,
  n2: number,
): Vector2D | null {
  if (!Number.isFinite(n1) || !Number.isFinite(n2) || n1 < 1 || n2 < 1) {
    return null;
  }
  const d = normalizeVector2D(incidentDir);
  let n = normalizeVector2D(normal);
  if (!d || !n) {
    return null;
  }

  // 確保法線 n 朝向入射光來源側（d·n <= 0）
  let cosI = -(d.x * n.x + d.y * n.y);
  if (cosI < 0) {
    n = { x: -n.x, y: -n.y };
    cosI = -cosI;
  }

  const eta = n1 / n2;
  const sinT2 = eta * eta * (1 - cosI * cosI);
  if (sinT2 > 1 + 1e-12) {
    return null; // 全反射
  }
  const cosT = Math.sqrt(Math.max(0, 1 - sinT2));
  return normalizeVector2D({
    x: eta * d.x + (eta * cosI - cosT) * n.x,
    y: eta * d.y + (eta * cosI - cosT) * n.y,
  });
}

// ==================== 3. 視深計算 ====================

export interface ApparentDepthInput {
  /** 物體所在實際深度 (> 0，例如 cm 或 m) */
  realDepth: number;
  /** 物體所在介質折射率（例如水 1.333） */
  nObject: number;
  /** 觀察者所在介質折射率（例如空氣 1.0） */
  nObserver?: number;
  /** 觀察視線與法線夾角 (度，預設 0° 為近軸正視) */
  viewingAngleDeg?: number;
  unit?: string;
}

export interface ApparentDepthResult {
  realDepth: number;
  apparentDepth: number | null;
  depthRatio: number | null;
  state: PhysicalState<number>;
}

/**
 * 計算不同介質中之視深（正視近軸為 d' = d * (n_observer / n_object)；支援斜視折射回推）
 */
export function computeApparentDepth(input: ApparentDepthInput): ApparentDepthResult {
  const nObserver = input.nObserver ?? 1.0;
  const viewingAngleDeg = input.viewingAngleDeg ?? 0;
  const unit = input.unit ?? 'cm';
  const { realDepth, nObject } = input;

  if (
    !Number.isFinite(realDepth) ||
    !Number.isFinite(nObject) ||
    !Number.isFinite(nObserver) ||
    !Number.isFinite(viewingAngleDeg) ||
    realDepth < 0 ||
    nObject < 1 ||
    nObserver < 1
  ) {
    return {
      realDepth,
      apparentDepth: null,
      depthRatio: null,
      state: physicalInvalid('深度不可為負且折射率須大於或等於 1'),
    };
  }

  if (viewingAngleDeg < 0 || viewingAngleDeg >= 90) {
    return {
      realDepth,
      apparentDepth: null,
      depthRatio: null,
      state: physicalInvalid('觀察視角須介於 0°（含）至 90°（不含）之間'),
    };
  }

  if (realDepth === 0) {
    return {
      realDepth: 0,
      apparentDepth: 0,
      depthRatio: nObserver / nObject,
      state: physicalValue(0, { unit, precision: 2 }),
    };
  }

  if (Math.abs(viewingAngleDeg) <= EPSILON) {
    const ratio = nObserver / nObject;
    const apparentDepth = realDepth * ratio;
    return {
      realDepth,
      apparentDepth,
      depthRatio: ratio,
      state: physicalValue(apparentDepth, { unit, precision: 2 }),
    };
  }

  const sinObs = Math.sin(viewingAngleDeg * DEG_TO_RAD);
  const sinObj = (nObserver / nObject) * sinObs;
  if (sinObj >= 1) {
    return {
      realDepth,
      apparentDepth: null,
      depthRatio: null,
      state: physicalInvalid('此視角方向已發生全反射，無法觀察到物體折射像'),
    };
  }

  const tanObs = Math.tan(viewingAngleDeg * DEG_TO_RAD);
  const thetaObj = Math.asin(sinObj);
  const apparentDepth = realDepth * (Math.tan(thetaObj) / tanObs);

  return {
    realDepth,
    apparentDepth,
    depthRatio: apparentDepth / realDepth,
    state: physicalValue(apparentDepth, { unit, precision: 2 }),
  };
}

// ==================== 4. 透鏡與球面鏡高斯成像 + 三條特殊光線 ====================

export type OpticalElementType =
  | 'convex_lens'
  | 'concave_lens'
  | 'concave_mirror'
  | 'convex_mirror';

export type ObjectSide = 'left' | 'right';
export type ImageNature = 'real' | 'virtual' | 'none';
export type ImageOrientation = 'upright' | 'inverted' | 'none';
export type ImageSizeComparison = 'magnified' | 'same' | 'diminished' | 'point' | 'none';
export type ObjectDistanceZone =
  | 'infinity'
  | 'beyond_2f'
  | 'at_2f'
  | 'between_f_and_2f'
  | 'at_f'
  | 'within_f'
  | 'diverging';

export interface RaySegment2D {
  from: Vector2D;
  to: Vector2D;
}

export interface SpecialRayTrace {
  id: 'parallel_focal' | 'center_vertex' | 'focal_parallel';
  label: string;
  realSegments: RaySegment2D[];
  virtualExtensions: RaySegment2D[];
}

export interface OpticalImagingInput {
  elementType: OpticalElementType;
  /** 焦距量值 |f| (> 0) */
  focalLengthMagnitude: number;
  /** 物距 p (> 0，支援 Infinity) */
  objectDistance: number;
  /** 物高 h_o（預設 10，可正負對稱） */
  objectHeight?: number;
  /** 物體置於光學元件左側或右側（預設 'left'，左右對調結果物理對稱） */
  objectSide?: ObjectSide;
  /** 出射光線繪製延伸距離（預設自動依像距或 3*|f| 估算） */
  rayExtendDistance?: number;
  unit?: string;
}

export interface OpticalImagingResult {
  elementType: OpticalElementType;
  isLens: boolean;
  isConverging: boolean;
  signedFocalLength: number;
  objectDistance: number;
  objectSide: ObjectSide;
  imageDistance: number | null;
  magnification: number | null;
  imageHeight: number | null;
  objectPosition: Vector2D | null;
  imagePosition: Vector2D | null;
  focalPoints: { primary: Vector2D; secondary: Vector2D };
  zone: ObjectDistanceZone;
  nature: ImageNature;
  orientation: ImageOrientation;
  sizeComparison: ImageSizeComparison;
  summaryZh: string;
  specialRays: SpecialRayTrace[];
  imageDistanceState: PhysicalState<number>;
  magnificationState: PhysicalState<number>;
}

function getSignedFocalLength(elementType: OpticalElementType, magnitude: number): number {
  const isConverging = elementType === 'convex_lens' || elementType === 'concave_mirror';
  return isConverging ? magnitude : -magnitude;
}

function classifyOpticalZone(
  isConverging: boolean,
  p: number,
  fMag: number,
): ObjectDistanceZone {
  if (!isConverging) {
    return p === Infinity ? 'infinity' : 'diverging';
  }
  if (p === Infinity) {
    return 'infinity';
  }
  const tol = Math.max(1e-7, fMag * 1e-6);
  if (Math.abs(p - fMag) <= tol) {
    return 'at_f';
  }
  if (Math.abs(p - 2 * fMag) <= tol) {
    return 'at_2f';
  }
  if (p > 2 * fMag) {
    return 'beyond_2f';
  }
  if (p > fMag) {
    return 'between_f_and_2f';
  }
  return 'within_f';
}

function describeImageZh(
  nature: ImageNature,
  orientation: ImageOrientation,
  size: ImageSizeComparison,
): string {
  if (nature === 'none') {
    return '物體位於焦點上，折射／反射光線平行射出，不成像';
  }
  if (size === 'point') {
    return '平行光會聚於焦點，成一點實像';
  }
  const orientLabel = orientation === 'inverted' ? '倒立' : '正立';
  const sizeLabel = size === 'magnified' ? '放大' : size === 'same' ? '等大' : '縮小';
  const natureLabel = nature === 'real' ? '實像' : '虛像';
  return `${orientLabel}${sizeLabel}${natureLabel}`;
}

function buildSpecialRays(params: {
  isLens: boolean;
  signedFocalLength: number;
  p: number;
  q: number | null;
  hO: number;
  hI: number | null;
  dir: number;
  imagePos: Vector2D | null;
  extendDist: number;
}): SpecialRayTrace[] {
  const { isLens, signedFocalLength: f, p, q, hO, hI, dir, imagePos, extendDist } = params;
  const outSign = isLens ? -dir : dir;
  const objectTip: Vector2D = { x: dir * p, y: hO };
  const isVirtual = q !== null && q < 0;
  const rays: SpecialRayTrace[] = [];

  if (!Number.isFinite(p)) {
    // 無窮遠平行光：上下兩條平行主軸光線匯聚或發散於焦點
    const fOut: Vector2D = { x: outSign * f, y: 0 };
    const hitTop: Vector2D = { x: 0, y: hO };
    const dxOut = f > 0 ? fOut.x : -fOut.x;
    const dyOut = f > 0 ? -hO : hO;
    const scale = extendDist / Math.max(EPSILON, Math.abs(dxOut));
    rays.push({
      id: 'parallel_focal',
      label: '平行主軸光線（經焦點）',
      realSegments: [
        { from: { x: dir * extendDist, y: hO }, to: hitTop },
        { from: hitTop, to: { x: hitTop.x + dxOut * scale, y: hitTop.y + dyOut * scale } },
      ],
      virtualExtensions: f < 0 ? [{ from: hitTop, to: fOut }] : [],
    });
    return rays;
  }

  // 1. 平行主軸光線 -> 通過（或延長線通過）焦點
  const hitParallel: Vector2D = { x: 0, y: hO };
  const fOut: Vector2D = { x: outSign * f, y: 0 };
  const dx1 = f > 0 ? fOut.x : -fOut.x;
  const dy1 = f > 0 ? -hO : hO;
  const scale1 = extendDist / Math.max(EPSILON, Math.abs(dx1));
  const ray1Virtual: RaySegment2D[] = [];
  if (isVirtual && imagePos) {
    ray1Virtual.push({ from: hitParallel, to: imagePos });
  } else if (f < 0) {
    ray1Virtual.push({ from: hitParallel, to: fOut });
  }
  rays.push({
    id: 'parallel_focal',
    label: '平行主軸光線',
    realSegments: [
      { from: objectTip, to: hitParallel },
      { from: hitParallel, to: { x: hitParallel.x + dx1 * scale1, y: hitParallel.y + dy1 * scale1 } },
    ],
    virtualExtensions: ray1Virtual,
  });

  // 2. 過鏡心（透鏡直線不偏折）或射向鏡頂（面鏡對稱反射）
  const origin: Vector2D = { x: 0, y: 0 };
  const dx2 = isLens ? -dir * p : dir * p;
  const dy2 = -hO;
  const scale2 = extendDist / Math.max(EPSILON, Math.abs(dx2));
  rays.push({
    id: 'center_vertex',
    label: isLens ? '通過鏡心光線' : '射向鏡頂對稱光線',
    realSegments: [
      { from: objectTip, to: origin },
      { from: origin, to: { x: dx2 * scale2, y: dy2 * scale2 } },
    ],
    virtualExtensions: isVirtual && imagePos ? [{ from: origin, to: imagePos }] : [],
  });

  // 3. 通過（或射向）焦點光線 -> 平行主軸射出（當 p = f 時該光線平行元件平面，不與鏡面相交）
  const tol = Math.max(1e-7, Math.abs(f) * 1e-6);
  if (Math.abs(p - f) > tol && hI !== null) {
    const hitFocalRay: Vector2D = { x: 0, y: hI };
    const ray3Virtual: RaySegment2D[] = [];
    if (isVirtual && imagePos) {
      ray3Virtual.push({ from: hitFocalRay, to: imagePos });
    }
    rays.push({
      id: 'focal_parallel',
      label: '過焦點轉平行光線',
      realSegments: [
        { from: objectTip, to: hitFocalRay },
        { from: hitFocalRay, to: { x: outSign * extendDist, y: hI } },
      ],
      virtualExtensions: ray3Virtual,
    });
  }

  return rays;
}

/**
 * 求解薄透鏡與球面鏡高斯成像公式 (1/p + 1/q = 1/f)，並生成三條特殊光線 2D 座標
 */
export function solveOpticalImaging(input: OpticalImagingInput): OpticalImagingResult {
  const { elementType, focalLengthMagnitude, objectDistance } = input;
  const hO = input.objectHeight ?? 10;
  const objectSide: ObjectSide = input.objectSide ?? 'left';
  const unit = input.unit ?? 'cm';
  const isLens = elementType === 'convex_lens' || elementType === 'concave_lens';
  const isConverging = elementType === 'convex_lens' || elementType === 'concave_mirror';
  const dir = objectSide === 'left' ? -1 : 1;

  if (
    !Number.isFinite(focalLengthMagnitude) ||
    focalLengthMagnitude <= 0 ||
    Number.isNaN(objectDistance) ||
    objectDistance <= 0 ||
    !Number.isFinite(hO)
  ) {
    return {
      elementType,
      isLens,
      isConverging,
      signedFocalLength: NaN,
      objectDistance,
      objectSide,
      imageDistance: null,
      magnification: null,
      imageHeight: null,
      objectPosition: null,
      imagePosition: null,
      focalPoints: { primary: { x: 0, y: 0 }, secondary: { x: 0, y: 0 } },
      zone: 'diverging',
      nature: 'none',
      orientation: 'none',
      sizeComparison: 'none',
      summaryZh: '無效的光學幾何參數',
      specialRays: [],
      imageDistanceState: physicalInvalid('焦距與物距須為大於 0 的有效數值'),
      magnificationState: physicalInvalid('焦距與物距須為大於 0 的有效數值'),
    };
  }

  const f = getSignedFocalLength(elementType, focalLengthMagnitude);
  const fMag = focalLengthMagnitude;
  const outSign = isLens ? -dir : dir;
  const focalPoints = {
    primary: { x: dir * f, y: 0 },
    secondary: { x: outSign * f, y: 0 },
  };
  const zone = classifyOpticalZone(isConverging, objectDistance, fMag);

  // 無窮遠來光
  if (objectDistance === Infinity) {
    const q = f;
    const nature: ImageNature = isConverging ? 'real' : 'virtual';
    const imgX = isLens ? -dir * q : dir * q;
    const extendDist = input.rayExtendDistance ?? fMag * 2.5;
    return {
      elementType,
      isLens,
      isConverging,
      signedFocalLength: f,
      objectDistance,
      objectSide,
      imageDistance: q,
      magnification: 0,
      imageHeight: 0,
      objectPosition: null,
      imagePosition: { x: imgX, y: 0 },
      focalPoints,
      zone,
      nature,
      orientation: 'none',
      sizeComparison: 'point',
      summaryZh: isConverging ? '平行光會聚於焦點，成一點實像' : '發散成看似來自虛焦點的縮小點狀虛像',
      specialRays: buildSpecialRays({
        isLens,
        signedFocalLength: f,
        p: Infinity,
        q,
        hO,
        hI: 0,
        dir,
        imagePos: { x: imgX, y: 0 },
        extendDist,
      }),
      imageDistanceState: physicalValue(q, { unit, precision: 2 }),
      magnificationState: physicalValue(0, { precision: 2 }),
    };
  }

  // 物體在焦點上 (p = f, 僅會聚元件發生)
  if (zone === 'at_f') {
    const extendDist = input.rayExtendDistance ?? Math.max(fMag * 3, objectDistance * 2);
    return {
      elementType,
      isLens,
      isConverging,
      signedFocalLength: f,
      objectDistance,
      objectSide,
      imageDistance: null,
      magnification: null,
      imageHeight: null,
      objectPosition: { x: dir * objectDistance, y: hO },
      imagePosition: null,
      focalPoints,
      zone,
      nature: 'none',
      orientation: 'none',
      sizeComparison: 'none',
      summaryZh: describeImageZh('none', 'none', 'none'),
      specialRays: buildSpecialRays({
        isLens,
        signedFocalLength: f,
        p: objectDistance,
        q: null,
        hO,
        hI: null,
        dir,
        imagePos: null,
        extendDist,
      }),
      imageDistanceState: physicalInvalid('物體位於焦點上，成像於無窮遠（不成像）'),
      magnificationState: physicalInvalid('物體位於焦點上，放大率無定義'),
    };
  }

  const q = (objectDistance * f) / (objectDistance - f);
  const m = -q / objectDistance;
  const hI = m * hO;
  const nature: ImageNature = q > 0 ? 'real' : 'virtual';
  const orientation: ImageOrientation = m < 0 ? 'inverted' : 'upright';
  const absM = Math.abs(m);
  const sizeComparison: ImageSizeComparison =
    Math.abs(absM - 1) <= 1e-6 ? 'same' : absM > 1 ? 'magnified' : 'diminished';

  const imgX = isLens ? -dir * q : dir * q;
  const imagePosition: Vector2D = { x: imgX, y: hI };
  const objectPosition: Vector2D = { x: dir * objectDistance, y: hO };
  const extendDist = input.rayExtendDistance ?? Math.max(Math.abs(q) * 1.4, fMag * 2.5, objectDistance * 1.5);

  return {
    elementType,
    isLens,
    isConverging,
    signedFocalLength: f,
    objectDistance,
    objectSide,
    imageDistance: q,
    magnification: m,
    imageHeight: hI,
    objectPosition,
    imagePosition,
    focalPoints,
    zone,
    nature,
    orientation,
    sizeComparison,
    summaryZh: describeImageZh(nature, orientation, sizeComparison),
    specialRays: buildSpecialRays({
      isLens,
      signedFocalLength: f,
      p: objectDistance,
      q,
      hO,
      hI,
      dir,
      imagePos: imagePosition,
      extendDist,
    }),
    imageDistanceState: physicalValue(q, { unit, precision: 2 }),
    magnificationState: physicalValue(m, { precision: 2 }),
  };
}

// ==================== 5. 視力矯正、色散與色光視覺輔助 ====================

export type EyeVisionType = 'normal' | 'myopia' | 'hyperopia';

export interface EyeCorrectionResult {
  visionType: EyeVisionType;
  recommendedLens: 'none' | 'concave_lens' | 'convex_lens';
  focalOffsetCm: number;
  isCorrected: boolean;
  feedbackZh: string;
}

/**
 * 評估近視（成像於視網膜前，需凹透鏡）與遠視（成像於視網膜後，需凸透鏡）鏡片配對
 */
export function evaluateEyeCorrection(
  visionType: EyeVisionType,
  selectedLens: 'none' | 'concave_lens' | 'convex_lens',
): EyeCorrectionResult {
  if (visionType === 'normal') {
    const ok = selectedLens === 'none';
    return {
      visionType,
      recommendedLens: 'none',
      focalOffsetCm: 0,
      isCorrected: ok,
      feedbackZh: ok ? '正常眼不需配戴矯正鏡片即可清晰成像於視網膜' : '正常眼加上額外鏡片反而會使焦點偏移視網膜',
    };
  }
  if (visionType === 'myopia') {
    const ok = selectedLens === 'concave_lens';
    return {
      visionType,
      recommendedLens: 'concave_lens',
      focalOffsetCm: ok ? 0 : -0.4,
      isCorrected: ok,
      feedbackZh: ok
        ? '近視眼配戴凹透鏡先發散光線，使像點後移落回視網膜上'
        : '近視眼焦點已落在視網膜前，需使用凹透鏡發散光線',
    };
  }
  const ok = selectedLens === 'convex_lens';
  return {
    visionType,
    recommendedLens: 'convex_lens',
    focalOffsetCm: ok ? 0 : 0.4,
    isCorrected: ok,
    feedbackZh: ok
      ? '遠視眼配戴凸透鏡先會聚光線，使像點前移落回視網膜上'
      : '遠視眼焦點落在視網膜後，需使用凸透鏡加強會聚光線',
  };
}

export interface RGBLight {
  r: boolean;
  g: boolean;
  b: boolean;
}

/**
 * 計算三原色光照射不透明物體（依據反射之 RGB 成分）後呈現的視覺顏色
 */
export function computePerceivedObjectColor(
  illumination: RGBLight,
  objectReflectance: RGBLight,
): { reflected: RGBLight; colorNameZh: string } {
  const reflected: RGBLight = {
    r: illumination.r && objectReflectance.r,
    g: illumination.g && objectReflectance.g,
    b: illumination.b && objectReflectance.b,
  };

  const key = `${reflected.r ? 1 : 0}${reflected.g ? 1 : 0}${reflected.b ? 1 : 0}`;
  const map: Record<string, string> = {
    '111': '白色',
    '100': '紅色',
    '010': '綠色',
    '001': '藍色',
    '110': '黃色',
    '101': '洋紅色',
    '011': '青色',
    '000': '黑色',
  };

  return {
    reflected,
    colorNameZh: map[key],
  };
}

/**
 * 檢查多波長色散模型支援狀態（單色幾何追跡中波長相依色散屬額外色散表層）
 */
export function getPrismDispersionOrder(): ReadonlyArray<{
  colorZh: string;
  wavelengthNm: number;
  typicalGlassN: number;
}> {
  // 紅光折射率最小（偏折最小），紫光折射率最大（偏折最大）
  return [
    { colorZh: '紅', wavelengthNm: 650, typicalGlassN: 1.513 },
    { colorZh: '橙', wavelengthNm: 600, typicalGlassN: 1.516 },
    { colorZh: '黃', wavelengthNm: 580, typicalGlassN: 1.518 },
    { colorZh: '綠', wavelengthNm: 530, typicalGlassN: 1.522 },
    { colorZh: '藍', wavelengthNm: 470, typicalGlassN: 1.528 },
    { colorZh: '靛', wavelengthNm: 440, typicalGlassN: 1.532 },
    { colorZh: '紫', wavelengthNm: 400, typicalGlassN: 1.538 },
  ];
}

export function getUnmodeledWaveOpticsNotice(): PhysicalState<number> {
  return physicalUnmodeled('繞射與干涉條紋未納入純幾何光線追跡模型');
}

// ==================== 6. 暗房光跡追跡（反射、半圓介質折射與全反射、水池視深） ====================

function cleanZero(value: number): number {
  return Math.abs(value) <= 1e-12 ? 0 : value;
}

export interface FresnelReflectanceResult {
  reflectance: number;
  transmittance: number;
  isTotalInternalReflection: boolean;
}

/**
 * 計算非偏振光於平坦介面的菲涅耳反射率 R 與穿透率 T（嚴格滿足 R + T = 1）
 */
export function computeFresnelReflectance(
  n1: number,
  n2: number,
  incidentAngleDeg: number,
): FresnelReflectanceResult {
  if (
    !Number.isFinite(n1) ||
    !Number.isFinite(n2) ||
    !Number.isFinite(incidentAngleDeg) ||
    n1 < 1 ||
    n2 < 1 ||
    incidentAngleDeg < 0 ||
    incidentAngleDeg > 90
  ) {
    return {
      reflectance: Number.NaN,
      transmittance: Number.NaN,
      isTotalInternalReflection: false,
    };
  }

  const rad = incidentAngleDeg * DEG_TO_RAD;
  const sinI = Math.sin(rad);
  const cosI = Math.cos(rad);
  const sinT = (n1 / n2) * sinI;

  if (sinT > 1 + 1e-12) {
    return {
      reflectance: 1,
      transmittance: 0,
      isTotalInternalReflection: true,
    };
  }

  const cosT = Math.sqrt(Math.max(0, 1 - sinT * sinT));
  const rsDen = n1 * cosI + n2 * cosT;
  const rpDen = n1 * cosT + n2 * cosI;
  const rs = rsDen > EPSILON ? ((n1 * cosI - n2 * cosT) / rsDen) ** 2 : 1;
  const rp = rpDen > EPSILON ? ((n1 * cosT - n2 * cosI) / rpDen) ** 2 : 1;
  const reflectance = Math.min(1, Math.max(0, 0.5 * (rs + rp)));
  const transmittance = Math.max(0, 1 - reflectance);

  return {
    reflectance,
    transmittance,
    isTotalInternalReflection: false,
  };
}

export interface DarkroomRaySegment {
  id: string;
  kind: 'incident' | 'reflected' | 'refracted' | 'virtual_extension';
  from: Vector2D;
  to: Vector2D;
  /** 光束相對強度（0 至 1） */
  intensity: number;
}

export interface PlaneMirrorDarkroomInput {
  /** 相對法線之有號入射角（度）：負值自左側射入，0° 正射，正值自右側射入 */
  signedIncidentAngleDeg: number;
  /** 雷射筆距離鏡面入射點 (0, 0) 之距離 (cm，預設 11.5) */
  sourceDistanceCm?: number;
  /** 反射光延伸長度 (cm，預設 12.5) */
  rayLengthCm?: number;
}

export interface PlaneMirrorDarkroomResult {
  signedIncidentAngleDeg: number;
  incidentAngleDeg: number;
  reflectedAngleDeg: number;
  deviationAngleDeg: number;
  sourcePosition: Vector2D;
  hitPoint: Vector2D;
  reflectedEndpoint: Vector2D;
  segments: DarkroomRaySegment[];
  incidentState: PhysicalState<number>;
  reflectedState: PhysicalState<number>;
}

/**
 * 暗房平面鏡反射多段光跡計算（鏡面沿 y = 0，法線為 +y 軸，支援左右對稱與正射 0°）
 */
export function tracePlaneMirrorDarkroom(
  input: PlaneMirrorDarkroomInput,
): PlaneMirrorDarkroomResult {
  const { signedIncidentAngleDeg } = input;
  const sourceDistanceCm = input.sourceDistanceCm ?? 11.5;
  const rayLengthCm = input.rayLengthCm ?? 12.5;

  if (
    !Number.isFinite(signedIncidentAngleDeg) ||
    !Number.isFinite(sourceDistanceCm) ||
    !Number.isFinite(rayLengthCm) ||
    Math.abs(signedIncidentAngleDeg) > 89.9 ||
    sourceDistanceCm <= 0 ||
    rayLengthCm <= 0
  ) {
    return {
      signedIncidentAngleDeg,
      incidentAngleDeg: Number.NaN,
      reflectedAngleDeg: Number.NaN,
      deviationAngleDeg: Number.NaN,
      sourcePosition: { x: 0, y: 0 },
      hitPoint: { x: 0, y: 0 },
      reflectedEndpoint: { x: 0, y: 0 },
      segments: [],
      incidentState: physicalInvalid('平面鏡雷射入射角須介於 -89.9° 至 +89.9° 之間'),
      reflectedState: physicalInvalid('無法形成有效反射光跡'),
    };
  }

  const incidentAngleDeg = Math.abs(cleanZero(signedIncidentAngleDeg));
  const law = computeReflectionLaw(incidentAngleDeg);
  const rad = signedIncidentAngleDeg * DEG_TO_RAD;
  const hitPoint: Vector2D = { x: 0, y: 0 };
  const sourcePosition: Vector2D = {
    x: cleanZero(sourceDistanceCm * Math.sin(rad)),
    y: cleanZero(sourceDistanceCm * Math.cos(rad)),
  };

  const incidentDir = normalizeVector2D({
    x: -sourcePosition.x,
    y: -sourcePosition.y,
  })!;
  const reflectedDir = reflectVector2D(incidentDir, { x: 0, y: 1 })!;
  const reflectedEndpoint: Vector2D = {
    x: cleanZero(reflectedDir.x * rayLengthCm),
    y: cleanZero(reflectedDir.y * rayLengthCm),
  };

  return {
    signedIncidentAngleDeg: cleanZero(signedIncidentAngleDeg),
    incidentAngleDeg,
    reflectedAngleDeg: law.reflectedAngleDeg,
    deviationAngleDeg: law.deviationAngleDeg,
    sourcePosition,
    hitPoint,
    reflectedEndpoint,
    segments: [
      {
        id: 'mirror-incident',
        kind: 'incident',
        from: sourcePosition,
        to: hitPoint,
        intensity: 1,
      },
      {
        id: 'mirror-reflected',
        kind: 'reflected',
        from: hitPoint,
        to: reflectedEndpoint,
        intensity: 1,
      },
    ],
    incidentState: physicalValue(incidentAngleDeg, { unit: '°', precision: 1 }),
    reflectedState: law.reflectedState,
  };
}

export type SemicirclePropagationDirection = 'air_to_medium' | 'medium_to_air';

export interface SemicircleDarkroomInput {
  direction: SemicirclePropagationDirection;
  /** 半圓塊介質折射率（例如水 1.333、壓克力 1.49、玻璃 1.50） */
  mediumRefractiveIndex: number;
  /** 外部環境（空氣）折射率，預設 1.0 */
  ambientRefractiveIndex?: number;
  /** 相對法線之有號入射角（度，-89° 至 +89°） */
  signedIncidentAngleDeg: number;
  /** 半圓形光學塊半徑 (cm，預設 6) */
  blockRadiusCm?: number;
  /** 光源距離中心點 (0, 0) 之距離 (cm，預設 11，須大於半圓塊半徑) */
  sourceDistanceCm?: number;
  /** 出射光束繪製延伸距離 (cm，預設 12) */
  exitDistanceCm?: number;
}

export interface SemicircleDarkroomResult {
  direction: SemicirclePropagationDirection;
  n1: number;
  n2: number;
  signedIncidentAngleDeg: number;
  incidentAngleDeg: number;
  reflectedAngleDeg: number;
  refractedAngleDeg: number | null;
  criticalAngleDeg: number | null;
  isTotalInternalReflection: boolean;
  isAtCriticalAngle: boolean;
  fresnelReflectance: number;
  sourcePosition: Vector2D;
  entryPoint: Vector2D;
  centerHitPoint: Vector2D;
  reflectedExitPoint: Vector2D | null;
  refractedExitPoint: Vector2D | null;
  segments: DarkroomRaySegment[];
  incidentState: PhysicalState<number>;
  reflectedState: PhysicalState<number>;
  refractedState: PhysicalState<number>;
  criticalAngleState: PhysicalState<number>;
}

/**
 * 暗房半圓形玻璃／壓克力塊司乃耳折射與全反射光跡計算
 * 半圓塊位於下半平面 (y <= 0, x^2 + y^2 <= R^2)，平面介面為 y = 0。
 * 雷射始終瞄準圓心 (0, 0)，故於圓弧面為 0° 正交進出不偏折，僅於平面介面 y = 0 發生折射／全反射。
 */
export function traceSemicircleBlockDarkroom(
  input: SemicircleDarkroomInput,
): SemicircleDarkroomResult {
  const { direction, mediumRefractiveIndex, signedIncidentAngleDeg } = input;
  const ambientRefractiveIndex = input.ambientRefractiveIndex ?? 1.0;
  const blockRadiusCm = input.blockRadiusCm ?? 6;
  const sourceDistanceCm = input.sourceDistanceCm ?? 11;
  const exitDistanceCm = input.exitDistanceCm ?? 12;

  const n1 = direction === 'air_to_medium' ? ambientRefractiveIndex : mediumRefractiveIndex;
  const n2 = direction === 'air_to_medium' ? mediumRefractiveIndex : ambientRefractiveIndex;

  if (
    !Number.isFinite(mediumRefractiveIndex) ||
    !Number.isFinite(ambientRefractiveIndex) ||
    !Number.isFinite(signedIncidentAngleDeg) ||
    !Number.isFinite(blockRadiusCm) ||
    !Number.isFinite(sourceDistanceCm) ||
    !Number.isFinite(exitDistanceCm) ||
    mediumRefractiveIndex < 1 ||
    ambientRefractiveIndex < 1 ||
    blockRadiusCm <= 0 ||
    sourceDistanceCm <= blockRadiusCm ||
    exitDistanceCm <= blockRadiusCm ||
    Math.abs(signedIncidentAngleDeg) > 89.9
  ) {
    return {
      direction,
      n1,
      n2,
      signedIncidentAngleDeg,
      incidentAngleDeg: Number.NaN,
      reflectedAngleDeg: Number.NaN,
      refractedAngleDeg: null,
      criticalAngleDeg: null,
      isTotalInternalReflection: false,
      isAtCriticalAngle: false,
      fresnelReflectance: Number.NaN,
      sourcePosition: { x: 0, y: 0 },
      entryPoint: { x: 0, y: 0 },
      centerHitPoint: { x: 0, y: 0 },
      reflectedExitPoint: null,
      refractedExitPoint: null,
      segments: [],
      incidentState: physicalInvalid('半圓介質塊參數或入射角無效'),
      reflectedState: physicalInvalid('無法計算反射光路'),
      refractedState: physicalInvalid('無法計算折射光路'),
      criticalAngleState: physicalInvalid('無法計算臨界角'),
    };
  }

  const incidentAngleDeg = Math.abs(cleanZero(signedIncidentAngleDeg));
  const snell = computeSnellRefraction({ n1, n2, incidentAngleDeg });
  const fresnel = computeFresnelReflectance(n1, n2, incidentAngleDeg);
  const rad = signedIncidentAngleDeg * DEG_TO_RAD;
  const centerHitPoint: Vector2D = { x: 0, y: 0 };
  const segments: DarkroomRaySegment[] = [];

  if (direction === 'air_to_medium') {
    const sourcePosition: Vector2D = {
      x: cleanZero(sourceDistanceCm * Math.sin(rad)),
      y: cleanZero(sourceDistanceCm * Math.cos(rad)),
    };
    const incidentDir = normalizeVector2D({
      x: -sourcePosition.x,
      y: -sourcePosition.y,
    })!;
    const reflectedDir = reflectVector2D(incidentDir, { x: 0, y: 1 })!;
    const reflectedExitPoint: Vector2D = {
      x: cleanZero(reflectedDir.x * exitDistanceCm),
      y: cleanZero(reflectedDir.y * exitDistanceCm),
    };

    const reflectedIntensity = snell.isTotalInternalReflection ? 1 : fresnel.reflectance;
    segments.push({
      id: 'semi-air-incident',
      kind: 'incident',
      from: sourcePosition,
      to: centerHitPoint,
      intensity: 1,
    });
    segments.push({
      id: 'semi-air-reflected',
      kind: 'reflected',
      from: centerHitPoint,
      to: reflectedExitPoint,
      intensity: reflectedIntensity,
    });

    let refractedExitPoint: Vector2D | null = null;
    if (!snell.isTotalInternalReflection) {
      const refractedDir = refractVector2D(incidentDir, { x: 0, y: 1 }, n1, n2);
      if (refractedDir) {
        const rimExit: Vector2D = {
          x: cleanZero(refractedDir.x * blockRadiusCm),
          y: cleanZero(refractedDir.y * blockRadiusCm),
        };
        refractedExitPoint = {
          x: cleanZero(refractedDir.x * exitDistanceCm),
          y: cleanZero(refractedDir.y * exitDistanceCm),
        };
        segments.push({
          id: 'semi-refracted-inside',
          kind: 'refracted',
          from: centerHitPoint,
          to: rimExit,
          intensity: fresnel.transmittance,
        });
        segments.push({
          id: 'semi-refracted-outside',
          kind: 'refracted',
          from: rimExit,
          to: refractedExitPoint,
          intensity: fresnel.transmittance,
        });
      }
    }

    return {
      direction,
      n1,
      n2,
      signedIncidentAngleDeg: cleanZero(signedIncidentAngleDeg),
      incidentAngleDeg,
      reflectedAngleDeg: snell.reflectedAngleDeg,
      refractedAngleDeg: snell.refractedAngleDeg,
      criticalAngleDeg: snell.criticalAngleDeg,
      isTotalInternalReflection: snell.isTotalInternalReflection,
      isAtCriticalAngle: snell.isAtCriticalAngle,
      fresnelReflectance: reflectedIntensity,
      sourcePosition,
      entryPoint: centerHitPoint,
      centerHitPoint,
      reflectedExitPoint,
      refractedExitPoint,
      segments,
      incidentState: physicalValue(incidentAngleDeg, { unit: '°', precision: 1 }),
      reflectedState: physicalValue(snell.reflectedAngleDeg, { unit: '°', precision: 1 }),
      refractedState: snell.refractedState,
      criticalAngleState: snell.criticalAngleState,
    };
  }

  // medium_to_air：雷射位於半圓弧外緣下方 (y < 0)，沿半徑正交射入圓心 (0, 0)
  const sourcePosition: Vector2D = {
    x: cleanZero(sourceDistanceCm * Math.sin(rad)),
    y: cleanZero(-sourceDistanceCm * Math.cos(rad)),
  };
  const entryPoint: Vector2D = {
    x: cleanZero(blockRadiusCm * Math.sin(rad)),
    y: cleanZero(-blockRadiusCm * Math.cos(rad)),
  };
  const incidentDir = normalizeVector2D({
    x: -sourcePosition.x,
    y: -sourcePosition.y,
  })!;
  const reflectedDir = reflectVector2D(incidentDir, { x: 0, y: -1 })!;
  const reflectedRimPoint: Vector2D = {
    x: cleanZero(reflectedDir.x * blockRadiusCm),
    y: cleanZero(reflectedDir.y * blockRadiusCm),
  };
  const reflectedExitPoint: Vector2D = {
    x: cleanZero(reflectedDir.x * exitDistanceCm),
    y: cleanZero(reflectedDir.y * exitDistanceCm),
  };
  const reflectedIntensity = snell.isTotalInternalReflection ? 1 : fresnel.reflectance;

  segments.push({
    id: 'semi-med-incident-air',
    kind: 'incident',
    from: sourcePosition,
    to: entryPoint,
    intensity: 1,
  });
  segments.push({
    id: 'semi-med-incident-inside',
    kind: 'incident',
    from: entryPoint,
    to: centerHitPoint,
    intensity: 1,
  });
  segments.push({
    id: 'semi-med-reflected-inside',
    kind: 'reflected',
    from: centerHitPoint,
    to: reflectedRimPoint,
    intensity: reflectedIntensity,
  });
  segments.push({
    id: 'semi-med-reflected-outside',
    kind: 'reflected',
    from: reflectedRimPoint,
    to: reflectedExitPoint,
    intensity: reflectedIntensity,
  });

  let refractedExitPoint: Vector2D | null = null;
  if (!snell.isTotalInternalReflection) {
    const refractedDir = refractVector2D(incidentDir, { x: 0, y: -1 }, n1, n2);
    if (refractedDir) {
      refractedExitPoint = {
        x: cleanZero(refractedDir.x * exitDistanceCm),
        y: cleanZero(refractedDir.y * exitDistanceCm),
      };
      segments.push({
        id: 'semi-med-refracted-air',
        kind: 'refracted',
        from: centerHitPoint,
        to: refractedExitPoint,
        intensity: fresnel.transmittance,
      });
    }
  }

  return {
    direction,
    n1,
    n2,
    signedIncidentAngleDeg: cleanZero(signedIncidentAngleDeg),
    incidentAngleDeg,
    reflectedAngleDeg: snell.reflectedAngleDeg,
    refractedAngleDeg: snell.refractedAngleDeg,
    criticalAngleDeg: snell.criticalAngleDeg,
    isTotalInternalReflection: snell.isTotalInternalReflection,
    isAtCriticalAngle: snell.isAtCriticalAngle,
    fresnelReflectance: reflectedIntensity,
    sourcePosition,
    entryPoint,
    centerHitPoint,
    reflectedExitPoint,
    refractedExitPoint,
    segments,
    incidentState: physicalValue(incidentAngleDeg, { unit: '°', precision: 1 }),
    reflectedState: physicalValue(snell.reflectedAngleDeg, { unit: '°', precision: 1 }),
    refractedState: snell.refractedState,
    criticalAngleState: snell.criticalAngleState,
  };
}

export interface ApparentDepthRay {
  id: 'ray_a' | 'ray_b';
  liquidSegment: RaySegment2D;
  airSegment: RaySegment2D;
  virtualExtension: RaySegment2D;
  surfacePoint: Vector2D;
  angleInLiquidDeg: number;
  angleInAirDeg: number;
}

export interface ApparentDepthDarkroomInput {
  /** 硬幣實際深度 (cm，>= 0) */
  realDepthCm: number;
  /** 硬幣所在液體／介質折射率（預設水 1.333） */
  nLiquid: number;
  /** 觀察者所在空氣折射率（預設 1.0） */
  nObserver?: number;
  /** 觀察視線與法線夾角（度，-65° 至 +65°，0° 為正上方俯視） */
  viewingAngleDeg?: number;
  /** 雙光線進入瞳孔的半張角（度，預設 7°） */
  rayHalfSpreadDeg?: number;
  /** 觀察者眼睛位於水面以上之高度 (cm，預設 8) */
  observerHeightCm?: number;
}

export interface ApparentDepthDarkroomResult {
  realDepthCm: number;
  paraxialApparentDepthCm: number | null;
  virtualImageDepthCm: number | null;
  realCoinPosition: Vector2D;
  virtualCoinPosition: Vector2D | null;
  observerPosition: Vector2D | null;
  criticalAngleDeg: number | null;
  rays: ApparentDepthRay[];
  tirSampleRay: {
    incident: RaySegment2D;
    reflected: RaySegment2D;
    angleDeg: number;
  } | null;
  paraxialDepthState: PhysicalState<number>;
  virtualDepthState: PhysicalState<number>;
}

/**
 * 水池硬幣視深雙光線追跡：由水下真實硬幣射出兩道光線經水面折射後進入空氣，
 * 將兩道折射光線反向延伸交會，求得較淺虛像位置與幾何視深。
 */
export function traceApparentDepthDarkroom(
  input: ApparentDepthDarkroomInput,
): ApparentDepthDarkroomResult {
  const { realDepthCm, nLiquid } = input;
  const nObserver = input.nObserver ?? 1.0;
  const viewingAngleDeg = input.viewingAngleDeg ?? 0;
  const rayHalfSpreadDeg = input.rayHalfSpreadDeg ?? 7;
  const observerHeightCm = input.observerHeightCm ?? 8;

  if (
    !Number.isFinite(realDepthCm) ||
    !Number.isFinite(nLiquid) ||
    !Number.isFinite(nObserver) ||
    !Number.isFinite(viewingAngleDeg) ||
    !Number.isFinite(rayHalfSpreadDeg) ||
    !Number.isFinite(observerHeightCm) ||
    realDepthCm < 0 ||
    nLiquid < 1 ||
    nObserver < 1 ||
    observerHeightCm <= 0 ||
    Math.abs(viewingAngleDeg) > 70 ||
    rayHalfSpreadDeg <= 0 ||
    rayHalfSpreadDeg > 25
  ) {
    return {
      realDepthCm,
      paraxialApparentDepthCm: null,
      virtualImageDepthCm: null,
      realCoinPosition: { x: 0, y: 0 },
      virtualCoinPosition: null,
      observerPosition: null,
      criticalAngleDeg: null,
      rays: [],
      tirSampleRay: null,
      paraxialDepthState: physicalInvalid('視深幾何或介質折射率參數無效'),
      virtualDepthState: physicalInvalid('無法形成有效視深交會虛像'),
    };
  }

  const criticalAngleDeg =
    nLiquid > nObserver ? Math.asin(nObserver / nLiquid) * RAD_TO_DEG : null;
  const paraxial = computeApparentDepth({
    realDepth: realDepthCm,
    nObject: nLiquid,
    nObserver,
    viewingAngleDeg: 0,
    unit: 'cm',
  });

  if (realDepthCm === 0) {
    const zeroPos: Vector2D = { x: 0, y: 0 };
    return {
      realDepthCm: 0,
      paraxialApparentDepthCm: 0,
      virtualImageDepthCm: 0,
      realCoinPosition: zeroPos,
      virtualCoinPosition: zeroPos,
      observerPosition: {
        x: cleanZero(observerHeightCm * Math.tan(viewingAngleDeg * DEG_TO_RAD)),
        y: observerHeightCm,
      },
      criticalAngleDeg,
      rays: [],
      tirSampleRay: null,
      paraxialDepthState: paraxial.state,
      virtualDepthState: physicalValue(0, { unit: 'cm', precision: 2 }),
    };
  }

  const realCoinPosition: Vector2D = { x: 0, y: -realDepthCm };
  const beta1 = Math.max(-82, Math.min(82, viewingAngleDeg - rayHalfSpreadDeg));
  const beta2 = Math.max(-82, Math.min(82, viewingAngleDeg + rayHalfSpreadDeg));

  const traceSingleCoinRay = (
    id: 'ray_a' | 'ray_b',
    betaDeg: number,
  ): {
    ray: Omit<ApparentDepthRay, 'virtualExtension'>;
    airEnd: Vector2D;
    tanBeta: number;
  } | null => {
    const betaRad = betaDeg * DEG_TO_RAD;
    const sinAlpha = (nObserver / nLiquid) * Math.sin(betaRad);
    if (Math.abs(sinAlpha) >= 1) {
      return null;
    }
    const alphaRad = Math.asin(sinAlpha);
    const surfaceX = cleanZero(realDepthCm * Math.tan(alphaRad));
    const surfacePoint: Vector2D = { x: surfaceX, y: 0 };
    const tanBeta = Math.tan(betaRad);
    const airEnd: Vector2D = {
      x: cleanZero(surfaceX + observerHeightCm * tanBeta),
      y: observerHeightCm,
    };
    return {
      ray: {
        id,
        liquidSegment: { from: realCoinPosition, to: surfacePoint },
        airSegment: { from: surfacePoint, to: airEnd },
        surfacePoint,
        angleInLiquidDeg: cleanZero(alphaRad * RAD_TO_DEG),
        angleInAirDeg: cleanZero(betaDeg),
      },
      airEnd,
      tanBeta,
    };
  };

  const tracedA = traceSingleCoinRay('ray_a', beta1);
  const tracedB = traceSingleCoinRay('ray_b', beta2);
  if (!tracedA || !tracedB || Math.abs(tracedB.tanBeta - tracedA.tanBeta) <= EPSILON) {
    return {
      realDepthCm,
      paraxialApparentDepthCm: paraxial.apparentDepth,
      virtualImageDepthCm: null,
      realCoinPosition,
      virtualCoinPosition: null,
      observerPosition: null,
      criticalAngleDeg,
      rays: [],
      tirSampleRay: null,
      paraxialDepthState: paraxial.state,
      virtualDepthState: physicalInvalid('雙折射光線無法交會於空中虛像'),
    };
  }

  const yVirtual =
    (tracedA.ray.surfacePoint.x - tracedB.ray.surfacePoint.x) /
    (tracedB.tanBeta - tracedA.tanBeta);
  const xVirtual = tracedA.ray.surfacePoint.x + yVirtual * tracedA.tanBeta;
  const virtualCoinPosition: Vector2D = {
    x: cleanZero(xVirtual),
    y: cleanZero(yVirtual),
  };
  const virtualImageDepthCm = cleanZero(-yVirtual);

  const rays: ApparentDepthRay[] = [
    {
      ...tracedA.ray,
      virtualExtension: {
        from: tracedA.ray.surfacePoint,
        to: virtualCoinPosition,
      },
    },
    {
      ...tracedB.ray,
      virtualExtension: {
        from: tracedB.ray.surfacePoint,
        to: virtualCoinPosition,
      },
    },
  ];

  const observerPosition: Vector2D = {
    x: cleanZero((tracedA.airEnd.x + tracedB.airEnd.x) / 2),
    y: observerHeightCm,
  };

  let tirSampleRay: ApparentDepthDarkroomResult['tirSampleRay'] = null;
  if (criticalAngleDeg !== null) {
    const tirSign = viewingAngleDeg >= 0 ? -1 : 1;
    const tirAngleDeg = Math.min(72, criticalAngleDeg + 10);
    const tirRad = tirAngleDeg * DEG_TO_RAD;
    const hitX = cleanZero(tirSign * realDepthCm * Math.tan(tirRad));
    const hitPt: Vector2D = { x: hitX, y: 0 };
    const reflectedEnd: Vector2D = {
      x: cleanZero(hitX + tirSign * realDepthCm * 0.72 * Math.tan(tirRad)),
      y: cleanZero(-realDepthCm * 0.72),
    };
    tirSampleRay = {
      incident: { from: realCoinPosition, to: hitPt },
      reflected: { from: hitPt, to: reflectedEnd },
      angleDeg: tirAngleDeg,
    };
  }

  return {
    realDepthCm,
    paraxialApparentDepthCm: paraxial.apparentDepth,
    virtualImageDepthCm,
    realCoinPosition,
    virtualCoinPosition,
    observerPosition,
    criticalAngleDeg,
    rays,
    tirSampleRay,
    paraxialDepthState: paraxial.state,
    virtualDepthState: physicalValue(virtualImageDepthCm, { unit: 'cm', precision: 2 }),
  };
}

// ==================== 7. 針孔成像、三稜鏡色散偏折、濾光片與視力矯正焦點計算 ====================

export interface PinholeImagingInput {
  /** 物體至針孔距離 p (cm, > 0) */
  objectDistanceCm: number;
  /** 針孔至紙屏距離 q (cm, > 0) */
  screenDistanceCm: number;
  /** 物體高度 h_o (cm, > 0) */
  objectHeightCm: number;
  /** 針孔直徑 d (mm, > 0) */
  pinholeDiameterMm: number;
}

export interface PinholeImagingResult {
  objectDistanceCm: number;
  screenDistanceCm: number;
  objectHeightCm: number;
  pinholeDiameterMm: number;
  /** 倒立實像高度（負值代表倒立，單位 cm） */
  imageHeightCm: number | null;
  /** 像放大率量值 q / p */
  magnification: number | null;
  /** 紙屏上單點擴散模糊圈直徑 d * (1 + q/p) (mm) */
  blurCircleDiameterMm: number | null;
  /** 相對亮度指標 (0~100%，與孔面積正比、與 q² 反比) */
  relativeBrightnessPercent: number | null;
  /** 清晰度等級 */
  sharpnessZh: '清晰' | '微糊' | '模糊' | '無效';
  imageHeightState: PhysicalState<number>;
  magnificationState: PhysicalState<number>;
}

/**
 * 針孔成像純幾何計算（光沿直線傳播：h_i / h_o = -q / p；模糊圈 = d * (1 + q/p)）
 */
export function computePinholeImaging(input: PinholeImagingInput): PinholeImagingResult {
  const { objectDistanceCm, screenDistanceCm, objectHeightCm, pinholeDiameterMm } = input;
  if (
    !Number.isFinite(objectDistanceCm) ||
    !Number.isFinite(screenDistanceCm) ||
    !Number.isFinite(objectHeightCm) ||
    !Number.isFinite(pinholeDiameterMm) ||
    objectDistanceCm <= 0 ||
    screenDistanceCm <= 0 ||
    objectHeightCm <= 0 ||
    pinholeDiameterMm <= 0
  ) {
    return {
      objectDistanceCm,
      screenDistanceCm,
      objectHeightCm,
      pinholeDiameterMm,
      imageHeightCm: null,
      magnification: null,
      blurCircleDiameterMm: null,
      relativeBrightnessPercent: null,
      sharpnessZh: '無效',
      imageHeightState: physicalInvalid('物距、屏距、物高與針孔直徑皆須大於 0'),
      magnificationState: physicalInvalid('幾何參數無效，無法計算放大率'),
    };
  }

  const magnification = screenDistanceCm / objectDistanceCm;
  const imageHeightCm = -objectHeightCm * magnification;
  const blurCircleDiameterMm = pinholeDiameterMm * (1 + magnification);
  // 以 d=3mm, q=20cm 作為中等參考基準（約 25%），限制於 5~100% 呈現亮度變化趨勢
  const rawBrightness = ((pinholeDiameterMm / 3) ** 2) * ((20 / screenDistanceCm) ** 2) * 25;
  const relativeBrightnessPercent = Math.min(100, Math.max(4, rawBrightness));
  const sharpnessZh =
    blurCircleDiameterMm <= 4.5 ? '清晰' : blurCircleDiameterMm <= 10 ? '微糊' : '模糊';

  return {
    objectDistanceCm,
    screenDistanceCm,
    objectHeightCm,
    pinholeDiameterMm,
    imageHeightCm,
    magnification,
    blurCircleDiameterMm,
    relativeBrightnessPercent,
    sharpnessZh,
    imageHeightState: physicalValue(Math.abs(imageHeightCm), { unit: 'cm', precision: 2 }),
    magnificationState: physicalValue(magnification, { unit: '×', precision: 2 }),
  };
}

export interface PrismRayBand {
  colorZh: string;
  hex: string;
  wavelengthNm: number;
  refractiveIndex: number;
  /** 第一面折射角 (度) */
  firstRefractedDeg: number;
  /** 第二面入射角 (度) */
  secondIncidentDeg: number;
  /** 第二面出射折射角 (度，全反射時為 null) */
  exitAngleDeg: number | null;
  /** 總偏向角 δ = θ₁ + θ₄ - A (度，全反射時為 null) */
  deviationAngleDeg: number | null;
  isTotalInternalReflection: boolean;
}

export interface PrismDispersionResult {
  apexAngleDeg: number;
  incidentAngleDeg: number;
  bands: PrismRayBand[];
  angularSpreadDeg: number | null;
  spreadState: PhysicalState<number>;
}

const PRISM_COLOR_HEX: Readonly<Record<string, string>> = {
  紅: '#ef4444',
  橙: '#f97316',
  黃: '#eab308',
  綠: '#22c55e',
  藍: '#3b82f6',
  靛: '#6366f1',
  紫: '#a855f7',
};

/**
 * 計算白光射入等邊玻璃三稜鏡 (頂角預設 60°) 的七色光譜折射與偏向角
 */
export function computePrismDispersion(
  incidentAngleDeg: number,
  apexAngleDeg = 60,
): PrismDispersionResult {
  if (
    !Number.isFinite(incidentAngleDeg) ||
    !Number.isFinite(apexAngleDeg) ||
    incidentAngleDeg < 0 ||
    incidentAngleDeg > 89 ||
    apexAngleDeg <= 10 ||
    apexAngleDeg >= 120
  ) {
    return {
      apexAngleDeg,
      incidentAngleDeg,
      bands: [],
      angularSpreadDeg: null,
      spreadState: physicalInvalid('三稜鏡入射角須介於 0°–89°，頂角須介於 10°–120°'),
    };
  }

  const spectrum = getPrismDispersionOrder();
  const bands: PrismRayBand[] = spectrum.map((entry) => {
    const first = computeSnellRefraction({
      n1: 1.0,
      n2: entry.typicalGlassN,
      incidentAngleDeg,
    });
    const r1 = first.refractedAngleDeg ?? 0;
    const r2 = apexAngleDeg - r1;
    if (r2 < 0) {
      return {
        colorZh: entry.colorZh,
        hex: PRISM_COLOR_HEX[entry.colorZh] ?? '#ffffff',
        wavelengthNm: entry.wavelengthNm,
        refractiveIndex: entry.typicalGlassN,
        firstRefractedDeg: r1,
        secondIncidentDeg: r2,
        exitAngleDeg: null,
        deviationAngleDeg: null,
        isTotalInternalReflection: true,
      };
    }
    const second = computeSnellRefraction({
      n1: entry.typicalGlassN,
      n2: 1.0,
      incidentAngleDeg: r2,
    });
    const exitAngleDeg = second.refractedAngleDeg;
    const deviationAngleDeg =
      exitAngleDeg !== null ? incidentAngleDeg + exitAngleDeg - apexAngleDeg : null;

    return {
      colorZh: entry.colorZh,
      hex: PRISM_COLOR_HEX[entry.colorZh] ?? '#ffffff',
      wavelengthNm: entry.wavelengthNm,
      refractiveIndex: entry.typicalGlassN,
      firstRefractedDeg: r1,
      secondIncidentDeg: r2,
      exitAngleDeg,
      deviationAngleDeg,
      isTotalInternalReflection: second.isTotalInternalReflection || exitAngleDeg === null,
    };
  });

  const validDeviations = bands
    .map((b) => b.deviationAngleDeg)
    .filter((v): v is number => v !== null);
  const angularSpreadDeg =
    validDeviations.length >= 2
      ? Math.max(...validDeviations) - Math.min(...validDeviations)
      : null;

  return {
    apexAngleDeg,
    incidentAngleDeg,
    bands,
    angularSpreadDeg,
    spreadState:
      angularSpreadDeg !== null
        ? physicalValue(angularSpreadDeg, { unit: '°', precision: 2 })
        : physicalInvalid('目前入射角過小，光線在三稜鏡第二面發生全反射，未形成出射光譜'),
  };
}

export type ColorFilterId = 'none' | 'red' | 'green' | 'blue';

/**
 * 計算光束通過單色濾光片後的穿透 RGB 成分
 */
export function applyColorFilter(light: RGBLight, filter: ColorFilterId): RGBLight {
  if (filter === 'none') return { ...light };
  if (filter === 'red') return { r: light.r, g: false, b: false };
  if (filter === 'green') return { r: false, g: light.g, b: false };
  return { r: false, g: false, b: light.b };
}

export interface EyeOpticsDetailInput {
  visionType: EyeVisionType;
  selectedLens: 'none' | 'concave_lens' | 'convex_lens';
  /** 矯正鏡片度數等級（1~3 級，預設 2 為標準配對度數） */
  lensStrengthLevel?: number;
}

export interface EyeOpticsDetailResult extends EyeCorrectionResult {
  /** 視網膜軸向位置 (mm，正常眼基準 24.0 mm) */
  retinaPositionMm: number;
  /** 實際會聚焦點位置 (mm；等於 retinaPositionMm 代表清晰成像) */
  focusPositionMm: number;
  /** 焦點相對視網膜偏移量 (mm；負值在視網膜前，正值在視網膜後) */
  focusErrorMm: number;
  /** 視網膜上模糊光斑半徑估算 (mm) */
  retinaBlurRadiusMm: number;
}

/**
 * 模擬眼球水晶體與矯正鏡片之軸向焦點位置與視網膜模糊程度
 */
export function computeEyeOpticsDetail(input: EyeOpticsDetailInput): EyeOpticsDetailResult {
  const level = Math.min(3, Math.max(1, Math.round(input.lensStrengthLevel ?? 2)));
  const baseEval = evaluateEyeCorrection(input.visionType, input.selectedLens);
  const retinaPositionMm =
    input.visionType === 'myopia' ? 26.4 : input.visionType === 'hyperopia' ? 21.6 : 24.0;
  // 未配戴鏡片時，平行光經正常屈光水晶體會聚於 24.0 mm（近視因眼球過長落於視網膜前 -2.4 mm；遠視因眼球過短落於視網膜後 +2.4 mm）
  const lensShiftMm =
    input.selectedLens === 'concave_lens'
      ? level * 1.2
      : input.selectedLens === 'convex_lens'
        ? -level * 1.2
        : 0;
  const focusPositionMm = Number((24.0 + lensShiftMm).toFixed(2));
  const focusErrorMm = Number((focusPositionMm - retinaPositionMm).toFixed(2));
  const isExactFocus = Math.abs(focusErrorMm) <= 0.15;
  const retinaBlurRadiusMm = Number((Math.abs(focusErrorMm) * 0.65).toFixed(2));

  let feedbackZh = baseEval.feedbackZh;
  if (input.visionType !== 'normal' && baseEval.isCorrected && !isExactFocus) {
    feedbackZh =
      focusErrorMm < 0
        ? '鏡片種類正確，但焦點仍略在視網膜前方，請微調鏡片度數強度'
        : '鏡片種類正確，但焦點已偏至視網膜後方，請微調鏡片度數強度';
  }

  return {
    ...baseEval,
    isCorrected: baseEval.isCorrected && isExactFocus,
    feedbackZh,
    retinaPositionMm,
    focusPositionMm,
    focusErrorMm,
    retinaBlurRadiusMm,
  };
}
