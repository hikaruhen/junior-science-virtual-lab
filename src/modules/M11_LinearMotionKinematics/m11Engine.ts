/**
 * M11 直線運動與運動學圖表實驗室純函式物理引擎（零 React / DOM 依賴）
 * 只讀復用 mechanicsEngine.ts 之 computeKinematics1D、analyzeSegmentedMotion1D、analyzeTickerTape。
 *
 * 涵蓋三大模型：
 * 1. 分段折返運動軌跡與即時數線取樣（路徑長 vs 淨位移、平均速率 vs 平均速度）
 * 2. 打點計時器紙帶生成與剪段直方圖（60 Hz / 50 Hz、每 1 點 / 每 5 點、Δx = aT²）
 * 3. 自由落體真空（g = 9.8 m/s²）與大氣二次空氣阻力（終端速度收斂）純模擬步進（供後續子實驗復用）
 */
import {
  analyzeSegmentedMotion1D,
  analyzeTickerTape,
  computeKinematics1D,
} from '../../engines/mechanicsEngine';
import type { KinematicsSample } from '../../engines/kinematicsPlotterMath';
import {
  physicalInvalid,
  physicalPausedCondition,
  physicalUnmodeled,
  physicalValue,
  type PhysicalState,
} from '../../types/simulation';

const EPS = 1e-9;
export const STANDARD_GRAVITY_MPS2 = 9.8;

function cleanZero(value: number): number {
  return Math.abs(value) <= 1e-12 || Object.is(value, -0) ? 0 : value;
}

// ==================== 1. 分段折返直線運動與即時取樣 ====================

export type MotionDirection1D = 'east' | 'west' | 'rest';

export interface MotionSegmentInput {
  id: string;
  /** 位移（正值向東、負值向西，單位 m） */
  displacementM: number;
  /** 該段耗時（秒，須 > 0） */
  durationS: number;
  label?: string;
}

export interface ComputedMotionSegment {
  index: number;
  id: string;
  label: string;
  direction: MotionDirection1D;
  displacementM: number;
  durationS: number;
  velocityMps: number;
  startTimeS: number;
  endTimeS: number;
  startPositionM: number;
  endPositionM: number;
  cumulativePathStartM: number;
  cumulativePathEndM: number;
}

export interface SegmentedMotionPlan {
  isValid: boolean;
  initialPositionM: number;
  finalPositionM: number;
  segments: ComputedMotionSegment[];
  pathLengthM: number;
  netDisplacementM: number;
  totalTimeS: number;
  averageSpeedMps: number | null;
  averageVelocityMps: number | null;
  hasTurnBack: boolean;
  pathLengthState: PhysicalState<number>;
  netDisplacementState: PhysicalState<number>;
  averageSpeedState: PhysicalState<number>;
  averageVelocityState: PhysicalState<number>;
}

export interface SegmentedMotionSample {
  timeS: number;
  positionM: number;
  displacementFromStartM: number;
  cumulativePathLengthM: number;
  instantaneousVelocityMps: number;
  activeSegmentIndex: number;
  isFinished: boolean;
  hasTurnedBack: boolean;
  pathLengthState: PhysicalState<number>;
  netDisplacementState: PhysicalState<number>;
  averageSpeedMps: number | null;
  averageVelocityMps: number | null;
  averageSpeedState: PhysicalState<number>;
  averageVelocityState: PhysicalState<number>;
  trailPositionsM: number[];
}

export interface MotionPresetDefinition {
  id: string;
  title: string;
  description: string;
  initialPositionM: number;
  segments: MotionSegmentInput[];
}

export const M11_MOTION_PRESETS: readonly MotionPresetDefinition[] = [
  {
    id: 'east10_west4',
    title: '向東 10 m 再向西 4 m',
    description: '觀察折返後路徑長持續累加（14 m），位移僅剩向東 +6 m。',
    initialPositionM: 0,
    segments: [
      { id: 'seg-1', displacementM: 10, durationS: 4, label: '第 1 段' },
      { id: 'seg-2', displacementM: -4, durationS: 2, label: '第 2 段' },
    ],
  },
  {
    id: 'east6_west10',
    title: '向東 6 m 再向西 10 m',
    description: '折返越過原點至 -4 m，總路徑長 16 m、淨位移 -4 m。',
    initialPositionM: 0,
    segments: [
      { id: 'seg-1', displacementM: 6, durationS: 4, label: '第 1 段' },
      { id: 'seg-2', displacementM: -10, durationS: 4, label: '第 2 段' },
    ],
  },
  {
    id: 'round_trip_zero',
    title: '往返折返歸零（位移為 0）',
    description: '向東 8 m 再向西 8 m 回到起點，平均速度為 0 但平均速率不為 0。',
    initialPositionM: 0,
    segments: [
      { id: 'seg-1', displacementM: 8, durationS: 4, label: '第 1 段' },
      { id: 'seg-2', displacementM: -8, durationS: 4, label: '第 2 段' },
    ],
  },
  {
    id: 'one_way_east',
    title: '單向等速向東（無折返）',
    description: '未折返時，路徑長等於位移大小，平均速率等於平均速度量值。',
    initialPositionM: -4,
    segments: [
      { id: 'seg-1', displacementM: 12, durationS: 6, label: '第 1 段' },
    ],
  },
] as const;

function classifyDirection(dx: number): MotionDirection1D {
  if (Math.abs(dx) <= EPS) return 'rest';
  return dx > 0 ? 'east' : 'west';
}

/**
 * 建構分段直線折返運動計畫（底層復用 analyzeSegmentedMotion1D）
 */
export function buildSegmentedMotionPlan(input: {
  initialPositionM: number;
  segments: readonly MotionSegmentInput[];
}): SegmentedMotionPlan {
  const { initialPositionM, segments } = input;

  const makeFailure = (
    state: PhysicalState<number>,
  ): SegmentedMotionPlan => ({
    isValid: false,
    initialPositionM: Number.isFinite(initialPositionM) ? initialPositionM : 0,
    finalPositionM: Number.isFinite(initialPositionM) ? initialPositionM : 0,
    segments: [],
    pathLengthM: 0,
    netDisplacementM: 0,
    totalTimeS: 0,
    averageSpeedMps: null,
    averageVelocityMps: null,
    hasTurnBack: false,
    pathLengthState: state,
    netDisplacementState: state,
    averageSpeedState: state,
    averageVelocityState: state,
  });

  if (!Number.isFinite(initialPositionM)) {
    return makeFailure(physicalInvalid('起點座標須為有限數值'));
  }
  if (segments.length === 0) {
    return makeFailure(physicalPausedCondition('尚未設定移動分段指令'));
  }

  const displacements = segments.map((s) => s.displacementM);
  const durations = segments.map((s) => s.durationS);
  const summary = analyzeSegmentedMotion1D(displacements, durations);

  if (!summary) {
    return makeFailure(physicalInvalid('各分段位移須為有限數值且時間須大於 0 s'));
  }

  const computedSegments: ComputedMotionSegment[] = [];
  let currentT = 0;
  let currentX = initialPositionM;
  let currentPath = 0;
  let prevSign = 0;
  let hasTurnBack = false;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const nextT = currentT + seg.durationS;
    const nextX = currentX + seg.displacementM;
    const nextPath = currentPath + Math.abs(seg.displacementM);
    const velocityMps = cleanZero(seg.displacementM / seg.durationS);
    const sign = Math.abs(seg.displacementM) <= EPS ? 0 : Math.sign(seg.displacementM);

    if (sign !== 0) {
      if (prevSign !== 0 && sign !== prevSign) {
        hasTurnBack = true;
      }
      prevSign = sign;
    }

    computedSegments.push({
      index: i,
      id: seg.id,
      label: seg.label ?? `第 ${i + 1} 段`,
      direction: classifyDirection(seg.displacementM),
      displacementM: cleanZero(seg.displacementM),
      durationS: seg.durationS,
      velocityMps,
      startTimeS: currentT,
      endTimeS: nextT,
      startPositionM: cleanZero(currentX),
      endPositionM: cleanZero(nextX),
      cumulativePathStartM: cleanZero(currentPath),
      cumulativePathEndM: cleanZero(nextPath),
    });

    currentT = nextT;
    currentX = nextX;
    currentPath = nextPath;
  }

  const pathLengthM = cleanZero(summary.pathLengthM);
  const netDisplacementM = cleanZero(summary.netDisplacementM);
  const averageSpeedMps =
    summary.averageSpeedMps !== null ? cleanZero(summary.averageSpeedMps) : null;
  const averageVelocityMps =
    summary.averageVelocityMps !== null
      ? cleanZero(summary.averageVelocityMps)
      : null;

  return {
    isValid: true,
    initialPositionM: cleanZero(initialPositionM),
    finalPositionM: cleanZero(currentX),
    segments: computedSegments,
    pathLengthM,
    netDisplacementM,
    totalTimeS: summary.totalTimeS,
    averageSpeedMps,
    averageVelocityMps,
    hasTurnBack,
    pathLengthState: physicalValue(pathLengthM, { unit: 'm', precision: 2 }),
    netDisplacementState: physicalValue(netDisplacementM, {
      unit: 'm',
      precision: 2,
    }),
    averageSpeedState:
      averageSpeedMps !== null
        ? physicalValue(averageSpeedMps, { unit: 'm/s', precision: 2 })
        : physicalPausedCondition('時間尚未推進'),
    averageVelocityState:
      averageVelocityMps !== null
        ? physicalValue(averageVelocityMps, { unit: 'm/s', precision: 2 })
        : physicalPausedCondition('時間尚未推進'),
  };
}

/**
 * 依時間 t 對分段折返運動進行精確取樣（復用 computeKinematics1D）
 */
export function sampleSegmentedMotionAtTime(
  plan: SegmentedMotionPlan,
  timeS: number,
): SegmentedMotionSample | null {
  if (!plan.isValid || plan.segments.length === 0 || !Number.isFinite(timeS) || timeS < 0) {
    return null;
  }

  const clampedTime = Math.min(timeS, plan.totalTimeS);
  const isFinished = timeS >= plan.totalTimeS - EPS;

  let activeIdx = plan.segments.length - 1;
  for (let i = 0; i < plan.segments.length; i += 1) {
    if (clampedTime <= plan.segments[i].endTimeS + EPS) {
      activeIdx = i;
      break;
    }
  }

  const activeSeg = plan.segments[activeIdx];
  const localT = Math.max(
    0,
    Math.min(activeSeg.durationS, clampedTime - activeSeg.startTimeS),
  );
  const kin = computeKinematics1D({
    initialPositionM: activeSeg.startPositionM,
    initialVelocityMps: activeSeg.velocityMps,
    accelerationMps2: 0,
    timeS: localT,
  });

  if (!kin) {
    return null;
  }

  const positionM = cleanZero(kin.positionM);
  const displacementFromStartM = cleanZero(positionM - plan.initialPositionM);
  const cumulativePathLengthM = cleanZero(
    activeSeg.cumulativePathStartM + Math.abs(kin.displacementM),
  );

  // 檢查截至目前時刻是否已發生方向折返
  let prevSign = 0;
  let hasTurnedBack = false;
  for (let i = 0; i <= activeIdx; i += 1) {
    const seg = plan.segments[i];
    const segMoved =
      i < activeIdx ? seg.displacementM : kin.displacementM;
    const sign = Math.abs(segMoved) <= EPS ? 0 : Math.sign(segMoved);
    if (sign !== 0) {
      if (prevSign !== 0 && sign !== prevSign) {
        hasTurnedBack = true;
      }
      prevSign = sign;
    }
  }

  const trailPositionsM: number[] = [plan.initialPositionM];
  for (let i = 0; i < activeIdx; i += 1) {
    trailPositionsM.push(plan.segments[i].endPositionM);
  }
  if (Math.abs(positionM - trailPositionsM[trailPositionsM.length - 1]) > EPS) {
    trailPositionsM.push(positionM);
  }

  const hasElapsed = clampedTime > EPS;
  const averageSpeedMps = hasElapsed
    ? cleanZero(cumulativePathLengthM / clampedTime)
    : null;
  const averageVelocityMps = hasElapsed
    ? cleanZero(displacementFromStartM / clampedTime)
    : null;

  return {
    timeS: cleanZero(clampedTime),
    positionM,
    displacementFromStartM,
    cumulativePathLengthM,
    instantaneousVelocityMps: isFinished ? 0 : activeSeg.velocityMps,
    activeSegmentIndex: activeIdx,
    isFinished,
    hasTurnedBack,
    pathLengthState: physicalValue(cumulativePathLengthM, {
      unit: 'm',
      precision: 2,
    }),
    netDisplacementState: physicalValue(displacementFromStartM, {
      unit: 'm',
      precision: 2,
    }),
    averageSpeedMps,
    averageVelocityMps,
    averageSpeedState:
      averageSpeedMps !== null
        ? physicalValue(averageSpeedMps, { unit: 'm/s', precision: 2 })
        : physicalPausedCondition('t = 0 s 尚未展開移動'),
    averageVelocityState:
      averageVelocityMps !== null
        ? physicalValue(averageVelocityMps, { unit: 'm/s', precision: 2 })
        : physicalPausedCondition('t = 0 s 尚未展開移動'),
    trailPositionsM,
  };
}

/**
 * 依分段折返計畫生成 KinematicsSample[] 供 KinematicsMultiPlotter 繪圖與檢核
 */
export function buildSegmentedMotionSamples(
  plan: SegmentedMotionPlan,
  samplesPerSegment = 8,
): KinematicsSample[] {
  if (!plan.isValid || plan.segments.length === 0) {
    return [];
  }
  const steps = Math.max(1, Math.floor(samplesPerSegment));
  const out: KinematicsSample[] = [];

  for (const seg of plan.segments) {
    for (let k = 0; k <= steps; k += 1) {
      // 避開完全重疊時刻（分段交界保留單側邊界避免繪圖重複）
      if (seg.index > 0 && k === 0) {
        continue;
      }
      const localT = (seg.durationS * k) / steps;
      const t = cleanZero(seg.startTimeS + localT);
      const kin = computeKinematics1D({
        initialPositionM: seg.startPositionM,
        initialVelocityMps: seg.velocityMps,
        accelerationMps2: 0,
        timeS: localT,
      });
      if (!kin) continue;
      out.push({
        t,
        x: cleanZero(kin.positionM),
        v: seg.velocityMps,
        a: 0,
        id: `seg-${seg.index}-pt-${k}`,
      });
    }
  }
  return out;
}

export interface ManualTrailAnalysis {
  isValid: boolean;
  initialPositionM: number;
  currentPositionM: number;
  pathLengthM: number;
  netDisplacementM: number;
  totalTimeS: number;
  hasTurnedBack: boolean;
  turningPositionsM: number[];
  averageSpeedMps: number | null;
  averageVelocityMps: number | null;
  pathLengthState: PhysicalState<number>;
  netDisplacementState: PhysicalState<number>;
  averageSpeedState: PhysicalState<number>;
  averageVelocityState: PhysicalState<number>;
}

/**
 * 分析手動拖曳軌跡（追蹤折返點、累計路徑長、淨位移，並依經過時間計算平均速率／速度）
 */
export function analyzeManualTrail(input: {
  positionsM: readonly number[];
  totalTimeS?: number;
}): ManualTrailAnalysis {
  const { positionsM } = input;
  const totalTimeS = input.totalTimeS ?? 0;

  if (
    positionsM.length === 0 ||
    positionsM.some((p) => !Number.isFinite(p)) ||
    !Number.isFinite(totalTimeS) ||
    totalTimeS < 0
  ) {
    const err = physicalInvalid('手動軌跡座標須為有限數值且計時不可為負');
    return {
      isValid: false,
      initialPositionM: 0,
      currentPositionM: 0,
      pathLengthM: 0,
      netDisplacementM: 0,
      totalTimeS: 0,
      hasTurnedBack: false,
      turningPositionsM: [],
      averageSpeedMps: null,
      averageVelocityMps: null,
      pathLengthState: err,
      netDisplacementState: err,
      averageSpeedState: err,
      averageVelocityState: err,
    };
  }

  const initialPositionM = cleanZero(positionsM[0]);
  const currentPositionM = cleanZero(positionsM[positionsM.length - 1]);

  if (positionsM.length === 1) {
    const avgWait =
      totalTimeS > EPS
        ? physicalValue(0, { unit: 'm/s', precision: 2 })
        : physicalPausedCondition('拖曳小車以開始累積時間與距離');
    return {
      isValid: true,
      initialPositionM,
      currentPositionM,
      pathLengthM: 0,
      netDisplacementM: 0,
      totalTimeS: cleanZero(totalTimeS),
      hasTurnedBack: false,
      turningPositionsM: [initialPositionM],
      averageSpeedMps: totalTimeS > EPS ? 0 : null,
      averageVelocityMps: totalTimeS > EPS ? 0 : null,
      pathLengthState: physicalValue(0, { unit: 'm', precision: 2 }),
      netDisplacementState: physicalValue(0, { unit: 'm', precision: 2 }),
      averageSpeedState: avgWait,
      averageVelocityState: avgWait,
    };
  }

  const deltas: number[] = [];
  const durations: number[] = [];
  const turningPositionsM: number[] = [initialPositionM];
  let prevSign = 0;
  let hasTurnedBack = false;

  for (let i = 1; i < positionsM.length; i += 1) {
    const dx = positionsM[i] - positionsM[i - 1];
    deltas.push(dx);
    durations.push(1);
    const sign = Math.abs(dx) <= EPS ? 0 : Math.sign(dx);
    if (sign !== 0) {
      if (prevSign !== 0 && sign !== prevSign) {
        hasTurnedBack = true;
        turningPositionsM.push(cleanZero(positionsM[i - 1]));
      }
      prevSign = sign;
    }
  }
  turningPositionsM.push(currentPositionM);

  const segSummary = analyzeSegmentedMotion1D(deltas, durations);
  const pathLengthM = cleanZero(segSummary?.pathLengthM ?? 0);
  const netDisplacementM = cleanZero(segSummary?.netDisplacementM ?? 0);

  const hasElapsed = totalTimeS > EPS;
  const averageSpeedMps = hasElapsed ? cleanZero(pathLengthM / totalTimeS) : null;
  const averageVelocityMps = hasElapsed
    ? cleanZero(netDisplacementM / totalTimeS)
    : null;

  return {
    isValid: true,
    initialPositionM,
    currentPositionM,
    pathLengthM,
    netDisplacementM,
    totalTimeS: cleanZero(totalTimeS),
    hasTurnedBack,
    turningPositionsM,
    averageSpeedMps,
    averageVelocityMps,
    pathLengthState: physicalValue(pathLengthM, { unit: 'm', precision: 2 }),
    netDisplacementState: physicalValue(netDisplacementM, {
      unit: 'm',
      precision: 2,
    }),
    averageSpeedState:
      averageSpeedMps !== null
        ? physicalValue(averageSpeedMps, { unit: 'm/s', precision: 2 })
        : physicalPausedCondition('計時 Δt = 0 s，請拖曳或啟動計時'),
    averageVelocityState:
      averageVelocityMps !== null
        ? physicalValue(averageVelocityMps, { unit: 'm/s', precision: 2 })
        : physicalPausedCondition('計時 Δt = 0 s，請拖曳或啟動計時'),
  };
}

// ==================== 2. 打點計時器紙帶生成與剪段直方圖 ====================

export type TickerFrequencyHz = 60 | 50;
export type TickerDotsPerInterval = 1 | 5;

export interface TickerTapeDot {
  dotIndex: number;
  timeS: number;
  positionM: number;
  positionCm: number;
  velocityMps: number;
  isSelectedMark: boolean;
  markIndex: number | null;
}

export interface TickerTapeStrip {
  index: number;
  startDotIndex: number;
  endDotIndex: number;
  startTimeS: number;
  endTimeS: number;
  midpointTimeS: number;
  durationS: number;
  startPositionCm: number;
  endPositionCm: number;
  lengthM: number;
  lengthCm: number;
  averageVelocityMps: number;
  deltaFromPrevM: number | null;
  deltaFromPrevCm: number | null;
  derivedAccelerationMps2: number | null;
}

export interface TickerTapeModelResult {
  isValid: boolean;
  isStationary: boolean;
  frequencyHz: number;
  dotsPerInterval: number;
  totalIntervals: number;
  intervalDurationS: number;
  totalDurationS: number;
  totalLengthCm: number;
  dots: TickerTapeDot[];
  selectedPositionsM: number[];
  strips: TickerTapeStrip[];
  meanDeltaDxM: number | null;
  meanDeltaDxCm: number | null;
  meanAccelerationMps2: number | null;
  isConstantStepDifference: boolean;
  accelerationState: PhysicalState<number>;
  statusNote: string;
}

export interface TickerTapePreset {
  id: string;
  title: string;
  description: string;
  initialVelocityMps: number;
  accelerationMps2: number;
  totalIntervals: number;
}

export const M11_TICKER_PRESETS: readonly TickerTapePreset[] = [
  {
    id: 'uniform_accel',
    title: '等加速度運動（標準）',
    description: '相鄰紙帶段差 Δ(Δx) 固定為正定值，直方圖呈現等高階梯上升。',
    initialVelocityMps: 0.24,
    accelerationMps2: 1.44,
    totalIntervals: 5,
  },
  {
    id: 'fast_accel',
    title: '等加速度運動（大加速度）',
    description: '加速度加倍，每段階梯差 Δ(Δx) 同步加倍，驗證 Δx = aT²。',
    initialVelocityMps: 0.12,
    accelerationMps2: 2.88,
    totalIntervals: 5,
  },
  {
    id: 'uniform_motion',
    title: '等速度運動（a = 0）',
    description: '點距完全均勻，剪段後每根直方圖等高，階梯差 Δ(Δx) = 0。',
    initialVelocityMps: 0.48,
    accelerationMps2: 0,
    totalIntervals: 5,
  },
  {
    id: 'deceleration',
    title: '等減速度運動（a < 0）',
    description: '車速漸慢使點距越來越密，直方圖呈等階梯下降（負加速度）。',
    initialVelocityMps: 0.90,
    accelerationMps2: -1.44,
    totalIntervals: 5,
  },
] as const;

/**
 * 生成真實比例打點計時器紙帶點位與剪段直方圖數據（復用 computeKinematics1D 與 analyzeTickerTape）
 */
export function generateTickerTapeModel(input: {
  frequencyHz: number;
  dotsPerInterval: number;
  initialVelocityMps: number;
  accelerationMps2: number;
  totalIntervals?: number;
}): TickerTapeModelResult {
  const { frequencyHz, dotsPerInterval, initialVelocityMps, accelerationMps2 } = input;
  const totalIntervals = input.totalIntervals ?? 5;

  const fail = (
    state: PhysicalState<number>,
    note: string,
  ): TickerTapeModelResult => ({
    isValid: false,
    isStationary: false,
    frequencyHz,
    dotsPerInterval,
    totalIntervals,
    intervalDurationS: 0,
    totalDurationS: 0,
    totalLengthCm: 0,
    dots: [],
    selectedPositionsM: [],
    strips: [],
    meanDeltaDxM: null,
    meanDeltaDxCm: null,
    meanAccelerationMps2: null,
    isConstantStepDifference: false,
    accelerationState: state,
    statusNote: note,
  });

  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) {
    return fail(
      physicalInvalid('電源頻率須大於 0 Hz'),
      '電源頻率須大於 0 Hz。',
    );
  }
  if (!Number.isInteger(dotsPerInterval) || dotsPerInterval < 1) {
    return fail(
      physicalInvalid('每段取點間隔須為正整數'),
      '每段取點間隔須為正整數。',
    );
  }
  if (!Number.isInteger(totalIntervals) || totalIntervals < 2) {
    return fail(
      physicalInvalid('至少須包含 2 個計時區段才能求出 Δ(Δx)'),
      '至少須包含 2 個計時區段。',
    );
  }
  if (!Number.isFinite(initialVelocityMps) || !Number.isFinite(accelerationMps2)) {
    return fail(
      physicalInvalid('初速度與加速度須為有限數值'),
      '初速度與加速度須為有限數值。',
    );
  }
  if (initialVelocityMps < -EPS) {
    return fail(
      physicalInvalid('紙帶初速度不可為負值'),
      '紙帶僅能單向拉出，初速度不可為負值。',
    );
  }

  const intervalDurationS = dotsPerInterval / frequencyHz;
  const totalDurationS = totalIntervals * intervalDurationS;
  const finalVelocityMps = initialVelocityMps + accelerationMps2 * totalDurationS;
  if (finalVelocityMps < -1e-6) {
    return fail(
      physicalInvalid('減速過劇導致紙帶速度降為負值而折返重疊'),
      '減速過劇導致末速小於 0，紙帶不可反向推進重疊。',
    );
  }

  const isStationary =
    Math.abs(initialVelocityMps) <= EPS && Math.abs(accelerationMps2) <= EPS;

  const totalDots = totalIntervals * dotsPerInterval;
  const dots: TickerTapeDot[] = [];
  const selectedPositionsM: number[] = [];

  for (let i = 0; i <= totalDots; i += 1) {
    const timeS = i / frequencyHz;
    const kin = computeKinematics1D({
      initialPositionM: 0,
      initialVelocityMps,
      accelerationMps2,
      timeS,
    });
    if (!kin) {
      return fail(physicalInvalid('運動學參數無效'), '運動學參數無效。');
    }
    const isSelectedMark = i % dotsPerInterval === 0;
    const markIndex = isSelectedMark ? i / dotsPerInterval : null;
    const posM = cleanZero(kin.positionM);

    dots.push({
      dotIndex: i,
      timeS,
      positionM: posM,
      positionCm: cleanZero(posM * 100),
      velocityMps: cleanZero(kin.velocityMps),
      isSelectedMark,
      markIndex,
    });

    if (isSelectedMark) {
      selectedPositionsM.push(posM);
    }
  }

  const analyzed = analyzeTickerTape({
    positionsM: selectedPositionsM,
    frequencyHz,
    dotsPerInterval,
  });

  if (!analyzed) {
    return fail(
      physicalInvalid('無法解析打點紙帶位置序列'),
      '無法解析打點紙帶位置序列。',
    );
  }

  const strips: TickerTapeStrip[] = [];
  let sumDeltaDxM = 0;
  let deltaCount = 0;

  for (let k = 0; k < analyzed.intervalDisplacementsM.length; k += 1) {
    const lengthM = cleanZero(analyzed.intervalDisplacementsM[k]);
    const lengthCm = cleanZero(lengthM * 100);
    const startDotIndex = k * dotsPerInterval;
    const endDotIndex = (k + 1) * dotsPerInterval;
    const startTimeS = k * intervalDurationS;
    const endTimeS = (k + 1) * intervalDurationS;
    const deltaFromPrevM =
      k > 0
        ? cleanZero(lengthM - analyzed.intervalDisplacementsM[k - 1])
        : null;
    const deltaFromPrevCm =
      deltaFromPrevM !== null ? cleanZero(deltaFromPrevM * 100) : null;
    const derivedAccelerationMps2 =
      k > 0 ? cleanZero(analyzed.intervalAccelerationsMps2[k - 1]) : null;

    if (deltaFromPrevM !== null) {
      sumDeltaDxM += deltaFromPrevM;
      deltaCount += 1;
    }

    strips.push({
      index: k + 1,
      startDotIndex,
      endDotIndex,
      startTimeS,
      endTimeS,
      midpointTimeS: 0.5 * (startTimeS + endTimeS),
      durationS: intervalDurationS,
      startPositionCm: cleanZero(selectedPositionsM[k] * 100),
      endPositionCm: cleanZero(selectedPositionsM[k + 1] * 100),
      lengthM,
      lengthCm,
      averageVelocityMps: cleanZero(analyzed.intervalVelocitiesMps[k]),
      deltaFromPrevM,
      deltaFromPrevCm,
      derivedAccelerationMps2,
    });
  }

  const meanDeltaDxM =
    deltaCount > 0 ? cleanZero(sumDeltaDxM / deltaCount) : null;
  const meanDeltaDxCm =
    meanDeltaDxM !== null ? cleanZero(meanDeltaDxM * 100) : null;
  const meanAccelerationMps2 =
    analyzed.meanAccelerationMps2 !== null
      ? cleanZero(analyzed.meanAccelerationMps2)
      : null;

  const isConstantStepDifference =
    meanDeltaDxM !== null &&
    strips.every(
      (s) =>
        s.deltaFromPrevM === null ||
        Math.abs(s.deltaFromPrevM - meanDeltaDxM) <= 1e-7,
    );

  const totalLengthCm =
    selectedPositionsM.length > 0
      ? cleanZero(selectedPositionsM[selectedPositionsM.length - 1] * 100)
      : 0;

  return {
    isValid: true,
    isStationary,
    frequencyHz,
    dotsPerInterval,
    totalIntervals,
    intervalDurationS,
    totalDurationS,
    totalLengthCm,
    dots,
    selectedPositionsM,
    strips,
    meanDeltaDxM,
    meanDeltaDxCm,
    meanAccelerationMps2,
    isConstantStepDifference,
    accelerationState: isStationary
      ? physicalPausedCondition('初速度與加速度皆為 0，紙帶靜止未移動')
      : meanAccelerationMps2 !== null
        ? physicalValue(meanAccelerationMps2, { unit: 'm/s²', precision: 2 })
        : physicalPausedCondition('區段數不足'),
    statusNote: isStationary
      ? '小車靜止未拉動紙帶，所有打點重疊於起點。'
      : `取樣時距 T = ${dotsPerInterval}/${frequencyHz} s；${
          Math.abs(accelerationMps2) <= EPS
            ? '各段等長（等速度運動，a = 0）'
            : '相鄰段差 Δ(Δx) = aT² 為定值'
        }。`,
  };
}

/**
 * 由學生量測之各段紙帶長度 (cm) 反推平均速率與加速度（復用 analyzeTickerTape）
 */
export function analyzeMeasuredTickerStrips(input: {
  stripLengthsCm: readonly number[];
  frequencyHz: number;
  dotsPerInterval: number;
}): {
  isValid: boolean;
  intervalDurationS: number;
  positionsM: number[];
  deltaDiffsCm: number[];
  meanDeltaDiffCm: number | null;
  derivedAccelerationMps2: number | null;
  accelerationState: PhysicalState<number>;
} {
  const { stripLengthsCm, frequencyHz, dotsPerInterval } = input;
  const invalid = (reason: string) => ({
    isValid: false,
    intervalDurationS: 0,
    positionsM: [],
    deltaDiffsCm: [],
    meanDeltaDiffCm: null,
    derivedAccelerationMps2: null,
    accelerationState: physicalInvalid(reason),
  });

  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) {
    return invalid('電源頻率須大於 0 Hz');
  }
  if (!Number.isInteger(dotsPerInterval) || dotsPerInterval < 1) {
    return invalid('間隔點數須為正整數');
  }
  if (stripLengthsCm.length < 2) {
    return {
      isValid: false,
      intervalDurationS: dotsPerInterval / frequencyHz,
      positionsM: [],
      deltaDiffsCm: [],
      meanDeltaDiffCm: null,
      derivedAccelerationMps2: null,
      accelerationState: physicalPausedCondition('請至少量測 2 段紙帶長度以推算加速度'),
    };
  }
  if (stripLengthsCm.some((len) => !Number.isFinite(len) || len < 0)) {
    return invalid('紙帶段長須為非負有限數值');
  }

  const positionsM: number[] = [0];
  for (let i = 0; i < stripLengthsCm.length; i += 1) {
    positionsM.push(positionsM[i] + stripLengthsCm[i] / 100);
  }

  const analyzed = analyzeTickerTape({
    positionsM,
    frequencyHz,
    dotsPerInterval,
  });
  if (!analyzed || analyzed.meanAccelerationMps2 === null) {
    return invalid('無法計算量測加速度');
  }

  const deltaDiffsCm: number[] = [];
  for (let i = 1; i < stripLengthsCm.length; i += 1) {
    deltaDiffsCm.push(cleanZero(stripLengthsCm[i] - stripLengthsCm[i - 1]));
  }
  const meanDeltaDiffCm =
    deltaDiffsCm.length > 0
      ? cleanZero(deltaDiffsCm.reduce((a, b) => a + b, 0) / deltaDiffsCm.length)
      : null;

  const derivedAccelerationMps2 = cleanZero(analyzed.meanAccelerationMps2);

  return {
    isValid: true,
    intervalDurationS: analyzed.intervalDurationS,
    positionsM,
    deltaDiffsCm,
    meanDeltaDiffCm,
    derivedAccelerationMps2,
    accelerationState: physicalValue(derivedAccelerationMps2, {
      unit: 'm/s²',
      precision: 2,
    }),
  };
}

// ==================== 3. 自由落體（真空 vs 二次空氣阻力）純模擬步進（供 T28 復用） ====================

export type FreeFallEnvironment = 'vacuum' | 'air';

export interface FreeFallConfig {
  environment: FreeFallEnvironment;
  /** 物體質量 (kg, > 0) */
  massKg: number;
  /** 重力加速度 (m/s², > 0，預設 9.8) */
  gravityMps2?: number;
  /** 二次空氣阻力係數 k = 0.5 * ρ * Cd * A (kg/m, >= 0)；在真空模式忽略為 0 */
  dragFactorKgPerM?: number;
  /** 釋放總高度 (m, > 0；預設 Infinity 供長時間收斂分析) */
  dropHeightM?: number;
}

export interface FreeFallBodyState {
  isValid: boolean;
  timeS: number;
  /** 向下墜落距離 (m, >= 0) */
  fallDistanceM: number;
  /** 離地高度 (m；若未設有限釋放高度則為 null) */
  heightM: number | null;
  /** 向下瞬時速率 (m/s, >= 0) */
  velocityMps: number;
  /** 向下瞬時加速度 (m/s²) */
  accelerationMps2: number;
  /** 理論終端速度 (m/s；真空環境未定義為 null) */
  terminalVelocityMps: number | null;
  hasLanded: boolean;
  impactTimeS: number | null;
  impactVelocityMps: number | null;
  velocityState: PhysicalState<number>;
  accelerationState: PhysicalState<number>;
  terminalVelocityState: PhysicalState<number>;
}

export function validateFreeFallConfig(config: FreeFallConfig): {
  valid: boolean;
  reason?: string;
  gravityMps2: number;
  effectiveDragK: number;
  dropHeightM: number;
} {
  const gravityMps2 = config.gravityMps2 ?? STANDARD_GRAVITY_MPS2;
  const rawDrag = config.dragFactorKgPerM ?? 0;
  const dropHeightM = config.dropHeightM ?? Infinity;

  if (!Number.isFinite(config.massKg) || config.massKg <= 0) {
    return {
      valid: false,
      reason: '物體質量須大於 0 kg',
      gravityMps2: STANDARD_GRAVITY_MPS2,
      effectiveDragK: 0,
      dropHeightM: Infinity,
    };
  }
  if (!Number.isFinite(gravityMps2) || gravityMps2 <= 0) {
    return {
      valid: false,
      reason: '重力加速度須大於 0 m/s²',
      gravityMps2: STANDARD_GRAVITY_MPS2,
      effectiveDragK: 0,
      dropHeightM: Infinity,
    };
  }
  if (!Number.isFinite(rawDrag) || rawDrag < 0) {
    return {
      valid: false,
      reason: '空氣阻力係數不可為負值',
      gravityMps2,
      effectiveDragK: 0,
      dropHeightM: Infinity,
    };
  }
  if (
    dropHeightM !== Infinity &&
    (!Number.isFinite(dropHeightM) || dropHeightM <= 0)
  ) {
    return {
      valid: false,
      reason: '釋放高度須大於 0 m',
      gravityMps2,
      effectiveDragK: 0,
      dropHeightM: Infinity,
    };
  }

  const effectiveDragK = config.environment === 'vacuum' ? 0 : rawDrag;
  return {
    valid: true,
    gravityMps2,
    effectiveDragK,
    dropHeightM,
  };
}

function buildTerminalVelocityState(
  environment: FreeFallEnvironment,
  massKg: number,
  gravityMps2: number,
  effectiveDragK: number,
): {
  terminalVelocityMps: number | null;
  terminalVelocityState: PhysicalState<number>;
} {
  if (environment === 'vacuum') {
    return {
      terminalVelocityMps: null,
      terminalVelocityState: physicalUnmodeled('真空環境無空氣阻力，無終端速度'),
    };
  }
  if (effectiveDragK <= EPS) {
    return {
      terminalVelocityMps: null,
      terminalVelocityState: physicalUnmodeled('阻力係數為 0，無終端速度上限'),
    };
  }
  const vt = Math.sqrt((massKg * gravityMps2) / effectiveDragK);
  return {
    terminalVelocityMps: cleanZero(vt),
    terminalVelocityState: physicalValue(cleanZero(vt), {
      unit: 'm/s',
      precision: 2,
    }),
  };
}

/**
 * 建立自由落體初始狀態（t = 0, v = 0, fallDistance = 0）
 */
export function createInitialFreeFallState(
  config: FreeFallConfig,
): FreeFallBodyState {
  const checked = validateFreeFallConfig(config);
  if (!checked.valid) {
    const err = physicalInvalid(checked.reason ?? '自由落體參數無效');
    return {
      isValid: false,
      timeS: 0,
      fallDistanceM: 0,
      heightM: null,
      velocityMps: 0,
      accelerationMps2: 0,
      terminalVelocityMps: null,
      hasLanded: false,
      impactTimeS: null,
      impactVelocityMps: null,
      velocityState: err,
      accelerationState: err,
      terminalVelocityState: err,
    };
  }

  const { gravityMps2, effectiveDragK, dropHeightM } = checked;
  const term = buildTerminalVelocityState(
    config.environment,
    config.massKg,
    gravityMps2,
    effectiveDragK,
  );

  return {
    isValid: true,
    timeS: 0,
    fallDistanceM: 0,
    heightM: Number.isFinite(dropHeightM) ? dropHeightM : null,
    velocityMps: 0,
    accelerationMps2: gravityMps2,
    terminalVelocityMps: term.terminalVelocityMps,
    hasLanded: false,
    impactTimeS: null,
    impactVelocityMps: null,
    velocityState: physicalValue(0, { unit: 'm/s', precision: 2 }),
    accelerationState: physicalValue(gravityMps2, {
      unit: 'm/s²',
      precision: 2,
    }),
    terminalVelocityState: term.terminalVelocityState,
  };
}

/**
 * 單步推演自由落體狀態（真空採解析等加速，大氣阻力採自適應子步 RK4 積分確保穩定收斂終端速度）
 */
export function stepFreeFallState(
  current: FreeFallBodyState,
  config: FreeFallConfig,
  dtS: number,
): FreeFallBodyState {
  const checked = validateFreeFallConfig(config);
  if (!checked.valid || !Number.isFinite(dtS) || dtS <= 0 || !current.isValid) {
    const err = physicalInvalid(
      checked.reason ?? '時間步長須大於 0 s 且初始狀態須有效',
    );
    return {
      ...current,
      isValid: false,
      velocityState: err,
      accelerationState: err,
      terminalVelocityState: err,
    };
  }

  const { gravityMps2, effectiveDragK, dropHeightM } = checked;
  const term = buildTerminalVelocityState(
    config.environment,
    config.massKg,
    gravityMps2,
    effectiveDragK,
  );

  if (current.hasLanded) {
    return current;
  }

  const nextTimeRaw = current.timeS + dtS;

  // 真空或零阻力時：直接復用 computeKinematics1D 維持完全解析精準度
  if (effectiveDragK <= EPS) {
    const kin = computeKinematics1D({
      initialPositionM: current.fallDistanceM,
      initialVelocityMps: current.velocityMps,
      accelerationMps2: gravityMps2,
      timeS: dtS,
    })!;

    if (Number.isFinite(dropHeightM) && kin.positionM >= dropHeightM - EPS) {
      const remainingDist = Math.max(0, dropHeightM - current.fallDistanceM);
      const disc =
        current.velocityMps * current.velocityMps +
        2 * gravityMps2 * remainingDist;
      const impactV = Math.sqrt(Math.max(0, disc));
      const dtToImpact = (impactV - current.velocityMps) / gravityMps2;
      const impactTimeS = cleanZero(current.timeS + dtToImpact);
      return {
        isValid: true,
        timeS: nextTimeRaw,
        fallDistanceM: dropHeightM,
        heightM: 0,
        velocityMps: 0,
        accelerationMps2: 0,
        terminalVelocityMps: null,
        hasLanded: true,
        impactTimeS,
        impactVelocityMps: cleanZero(impactV),
        velocityState: physicalValue(0, { unit: 'm/s', precision: 2 }),
        accelerationState: physicalValue(0, { unit: 'm/s²', precision: 2 }),
        terminalVelocityState: term.terminalVelocityState,
      };
    }

    return {
      isValid: true,
      timeS: cleanZero(nextTimeRaw),
      fallDistanceM: cleanZero(kin.positionM),
      heightM: Number.isFinite(dropHeightM)
        ? cleanZero(Math.max(0, dropHeightM - kin.positionM))
        : null,
      velocityMps: cleanZero(kin.velocityMps),
      accelerationMps2: gravityMps2,
      terminalVelocityMps: null,
      hasLanded: false,
      impactTimeS: null,
      impactVelocityMps: null,
      velocityState: physicalValue(cleanZero(kin.velocityMps), {
        unit: 'm/s',
        precision: 2,
      }),
      accelerationState: physicalValue(gravityMps2, {
        unit: 'm/s²',
        precision: 2,
      }),
      terminalVelocityState: term.terminalVelocityState,
    };
  }

  // 二次空氣阻力：a(v) = g - (k/m) * v * |v|，以自適應子步 RK4 穩定積分
  const kOverM = effectiveDragK / config.massKg;
  const tau = Math.sqrt(1 / (kOverM * gravityMps2));
  const maxSubDt = Math.max(1e-4, Math.min(0.005, tau / 25));
  const subSteps = Math.max(1, Math.ceil(dtS / maxSubDt));
  const h = dtS / subSteps;

  const accelFn = (v: number): number => gravityMps2 - kOverM * v * Math.abs(v);

  let y = current.fallDistanceM;
  let v = current.velocityMps;
  let t = current.timeS;

  for (let s = 0; s < subSteps; s += 1) {
    const prevY = y;
    const prevV = v;
    const prevT = t;

    const k1y = v;
    const k1v = accelFn(v);

    const k2y = v + 0.5 * h * k1v;
    const k2v = accelFn(v + 0.5 * h * k1v);

    const k3y = v + 0.5 * h * k2v;
    const k3v = accelFn(v + 0.5 * h * k2v);

    const k4y = v + h * k3v;
    const k4v = accelFn(v + h * k3v);

    y += (h / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
    v += (h / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
    t += h;

    if (Number.isFinite(dropHeightM) && y >= dropHeightM - EPS) {
      const spanY = Math.max(EPS, y - prevY);
      const frac = Math.max(0, Math.min(1, (dropHeightM - prevY) / spanY));
      const impactTimeS = cleanZero(prevT + frac * h);
      const impactVelocityMps = cleanZero(prevV + frac * (v - prevV));
      return {
        isValid: true,
        timeS: cleanZero(nextTimeRaw),
        fallDistanceM: dropHeightM,
        heightM: 0,
        velocityMps: 0,
        accelerationMps2: 0,
        terminalVelocityMps: term.terminalVelocityMps,
        hasLanded: true,
        impactTimeS,
        impactVelocityMps,
        velocityState: physicalValue(0, { unit: 'm/s', precision: 2 }),
        accelerationState: physicalValue(0, { unit: 'm/s²', precision: 2 }),
        terminalVelocityState: term.terminalVelocityState,
      };
    }
  }

  const nextA = cleanZero(accelFn(v));
  const cleanV = cleanZero(v);
  const cleanY = cleanZero(y);

  return {
    isValid: true,
    timeS: cleanZero(nextTimeRaw),
    fallDistanceM: cleanY,
    heightM: Number.isFinite(dropHeightM)
      ? cleanZero(Math.max(0, dropHeightM - cleanY))
      : null,
    velocityMps: cleanV,
    accelerationMps2: nextA,
    terminalVelocityMps: term.terminalVelocityMps,
    hasLanded: false,
    impactTimeS: null,
    impactVelocityMps: null,
    velocityState: physicalValue(cleanV, { unit: 'm/s', precision: 2 }),
    accelerationState: physicalValue(nextA, { unit: 'm/s²', precision: 2 }),
    terminalVelocityState: term.terminalVelocityState,
  };
}

/**
 * 連續模擬多步自由落體歷程並同時輸出運動學三圖樣本（供 T28 子實驗 3/4 復用）
 */
export function simulateFreeFallTrajectory(input: {
  config: FreeFallConfig;
  dtS: number;
  steps: number;
}): {
  states: FreeFallBodyState[];
  samples: KinematicsSample[];
} {
  const initial = createInitialFreeFallState(input.config);
  if (
    !initial.isValid ||
    !Number.isFinite(input.dtS) ||
    input.dtS <= 0 ||
    !Number.isInteger(input.steps) ||
    input.steps < 1
  ) {
    return { states: [initial], samples: [] };
  }

  const states: FreeFallBodyState[] = [initial];
  const samples: KinematicsSample[] = [
    {
      t: initial.timeS,
      x: initial.fallDistanceM,
      v: initial.velocityMps,
      a: initial.accelerationMps2,
      id: 'ff-0',
    },
  ];

  let cur = initial;
  for (let i = 1; i <= input.steps; i += 1) {
    cur = stepFreeFallState(cur, input.config, input.dtS);
    states.push(cur);
    samples.push({
      t: cur.timeS,
      x: cur.fallDistanceM,
      v: cur.velocityMps,
      a: cur.accelerationMps2,
      id: `ff-${i}`,
    });
    if (cur.hasLanded) {
      break;
    }
  }

  return { states, samples };
}
