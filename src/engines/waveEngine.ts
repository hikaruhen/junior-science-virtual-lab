/**
 * 波動與聲學運算引擎（零 React / DOM 依賴）
 * 涵蓋：1D 橫波／縱波質點位移與疏密部、波速頻率波長 (v = fλ)、波的疊加、
 * 氣溫音速 (v = 331 + 0.6T)、回聲測距與原音重疊判定、開管／閉管空氣柱共鳴及示波器參數。
 */
import {
  physicalInvalid,
  physicalPausedCondition,
  physicalUnmodeled,
  physicalValue,
  type PhysicalState,
} from '../types/simulation';

export type WaveType = 'transverse' | 'longitudinal';
export type WaveformShape = 'sine' | 'triangle' | 'square' | 'sawtooth' | 'composite';
export type PipeType = 'open' | 'closed';
export type AcousticMedium = 'air' | 'water' | 'vacuum' | 'custom';

const TWO_PI = Math.PI * 2;
const EPSILON = 1e-9;

// ==================== 1. 波速、頻率與波長 (v = fλ) ====================

export interface WaveKinematicsResult {
  frequencyHz: number;
  wavelengthM: number;
  speedMps: number;
  periodS: number;
  angularFrequencyRadS: number;
  waveNumberRadM: number;
  speedState: PhysicalState<number>;
  wavelengthState: PhysicalState<number>;
  frequencyState: PhysicalState<number>;
}

/**
 * 依據波速公式 v = fλ 與 T = 1/f 計算完整波動運動學參數
 * 須至少提供 { frequencyHz, wavelengthM }、{ speedMps, frequencyHz } 或 { speedMps, wavelengthM }
 */
export function solveWaveKinematics(input: {
  frequencyHz?: number;
  wavelengthM?: number;
  speedMps?: number;
}): WaveKinematicsResult {
  const { frequencyHz, wavelengthM, speedMps } = input;
  const hasF = frequencyHz !== undefined;
  const hasL = wavelengthM !== undefined;
  const hasV = speedMps !== undefined;

  const invalidResult = (reason: string): WaveKinematicsResult => ({
    frequencyHz: NaN,
    wavelengthM: NaN,
    speedMps: NaN,
    periodS: NaN,
    angularFrequencyRadS: NaN,
    waveNumberRadM: NaN,
    speedState: physicalInvalid(reason),
    wavelengthState: physicalInvalid(reason),
    frequencyState: physicalInvalid(reason),
  });

  if (
    (hasF && (!Number.isFinite(frequencyHz) || frequencyHz <= 0)) ||
    (hasL && (!Number.isFinite(wavelengthM) || wavelengthM <= 0)) ||
    (hasV && (!Number.isFinite(speedMps) || speedMps <= 0))
  ) {
    return invalidResult('頻率、波長與波速皆須為大於 0 的有限數值');
  }

  let f: number;
  let lambda: number;
  let v: number;

  if (hasF && hasL) {
    f = frequencyHz;
    lambda = wavelengthM;
    v = f * lambda;
    if (hasV && Math.abs(v - speedMps) > Math.max(1e-6, v * 1e-4)) {
      return invalidResult('輸入的波速、頻率與波長不符合 v = fλ');
    }
  } else if (hasV && hasF) {
    v = speedMps;
    f = frequencyHz;
    lambda = v / f;
  } else if (hasV && hasL) {
    v = speedMps;
    lambda = wavelengthM;
    f = v / lambda;
  } else {
    return {
      frequencyHz: NaN,
      wavelengthM: NaN,
      speedMps: NaN,
      periodS: NaN,
      angularFrequencyRadS: NaN,
      waveNumberRadM: NaN,
      speedState: physicalPausedCondition('請提供頻率、波長或波速中任兩項'),
      wavelengthState: physicalPausedCondition('請提供頻率、波長或波速中任兩項'),
      frequencyState: physicalPausedCondition('請提供頻率、波長或波速中任兩項'),
    };
  }

  return {
    frequencyHz: f,
    wavelengthM: lambda,
    speedMps: v,
    periodS: 1 / f,
    angularFrequencyRadS: TWO_PI * f,
    waveNumberRadM: TWO_PI / lambda,
    speedState: physicalValue(v, { unit: 'm/s', precision: 2 }),
    wavelengthState: physicalValue(lambda, { unit: 'm', precision: 3 }),
    frequencyState: physicalValue(f, { unit: 'Hz', precision: 2 }),
  };
}

/**
 * 計算理想張緊繩波波速 v = sqrt(T / μ)
 */
export function computeStringWaveSpeed(
  tensionN: number,
  linearDensityKgPerM: number,
): PhysicalState<number> {
  if (
    !Number.isFinite(tensionN) ||
    !Number.isFinite(linearDensityKgPerM) ||
    tensionN < 0 ||
    linearDensityKgPerM <= 0
  ) {
    return physicalInvalid('繩張力不可為負且線密度須大於 0');
  }
  const speed = Math.sqrt(tensionN / linearDensityKgPerM);
  return physicalValue(speed, { unit: 'm/s', precision: 2 });
}

export interface StringTensionWaveResult {
  tensionN: number;
  linearDensityKgPerM: number;
  frequencyHz: number;
  speedMps: number;
  wavelengthM: number;
  periodS: number;
  speedState: PhysicalState<number>;
  wavelengthState: PhysicalState<number>;
  periodState: PhysicalState<number>;
}

/**
 * 聯立張緊繩波波速 v = sqrt(T / μ) 與 v = fλ、T = 1/f
 */
export function solveStringWaveFromTension(input: {
  tensionN: number;
  linearDensityKgPerM: number;
  frequencyHz: number;
}): StringTensionWaveResult {
  const { tensionN, linearDensityKgPerM, frequencyHz } = input;
  const speedState = computeStringWaveSpeed(tensionN, linearDensityKgPerM);

  const invalidOrPaused = (
    reasonState: PhysicalState<number>,
    resolvedSpeed = NaN,
  ): StringTensionWaveResult => ({
    tensionN,
    linearDensityKgPerM,
    frequencyHz,
    speedMps: resolvedSpeed,
    wavelengthM: NaN,
    periodS:
      Number.isFinite(frequencyHz) && frequencyHz > 0 ? 1 / frequencyHz : NaN,
    speedState,
    wavelengthState: reasonState,
    periodState:
      Number.isFinite(frequencyHz) && frequencyHz > 0
        ? physicalValue(1 / frequencyHz, { unit: 's', precision: 3 })
        : reasonState,
  });

  if (speedState.kind !== 'value') {
    return invalidOrPaused(speedState);
  }

  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) {
    return invalidOrPaused(physicalInvalid('振動頻率須大於 0 Hz'), speedState.value);
  }

  if (speedState.value === 0) {
    return invalidOrPaused(
      physicalPausedCondition('繩張力為 0 N，介質未張緊無法傳遞波動'),
      0,
    );
  }

  const kinematics = solveWaveKinematics({
    speedMps: speedState.value,
    frequencyHz,
  });

  return {
    tensionN,
    linearDensityKgPerM,
    frequencyHz,
    speedMps: kinematics.speedMps,
    wavelengthM: kinematics.wavelengthM,
    periodS: kinematics.periodS,
    speedState: kinematics.speedState,
    wavelengthState: kinematics.wavelengthState,
    periodState: physicalValue(kinematics.periodS, { unit: 's', precision: 3 }),
  };
}

// ==================== 2. 1D 橫波 / 縱波質點位移與疊加 ====================

export interface WaveSourceParams {
  waveType: WaveType;
  amplitudeM: number;
  frequencyHz: number;
  wavelengthM: number;
  /** 波傳播方向：1 向右 (+x)，-1 向左 (-x) */
  direction?: 1 | -1;
  initialPhaseRad?: number;
  waveform?: WaveformShape;
}

export interface ParticleDisplacementResult {
  equilibriumX: number;
  displacementM: number;
  /** 質點瞬間位置偏移：橫波為 (0, d)，縱波為 (d, 0) */
  dxM: number;
  dyM: number;
  /** 質點振動瞬時速度（對時間微分） */
  particleVelocityMps: number;
  /** 縱波局部疏密程度指標 (-1 最疏至 +1 最密)；橫波為 0 */
  compressionNormalized: number;
  longitudinalZone: 'compression' | 'rarefaction' | 'neutral' | 'n/a';
  displacementState: PhysicalState<number>;
}

/**
 * 依指定波形計算歸一化振幅值 [-1, 1]（phase 為弧度）
 */
export function evaluateWaveform(phaseRad: number, waveform: WaveformShape = 'sine'): number {
  const normalized = ((phaseRad % TWO_PI) + TWO_PI) % TWO_PI;
  const fraction = normalized / TWO_PI; // [0, 1)

  switch (waveform) {
    case 'sine':
      return Math.sin(phaseRad);
    case 'triangle':
      if (fraction < 0.25) return fraction * 4;
      if (fraction < 0.75) return 2 - fraction * 4;
      return fraction * 4 - 4;
    case 'square':
      return fraction < 0.5 ? 1 : -1;
    case 'sawtooth':
      return 2 * fraction - 1;
    case 'composite':
      // 基頻 + 二倍頻 + 三倍頻複合音色（歸一化保持在 [-1, 1] 範圍內）
      return (
        (Math.sin(phaseRad) + 0.5 * Math.sin(2 * phaseRad) + 0.25 * Math.sin(3 * phaseRad)) /
        1.55
      );
  }
}

/**
 * 計算 1D 橫波或縱波在位置 x、時間 t 之單一介質質點位移（質點僅在平衡位置原地往復振動）
 */
export function sampleParticleDisplacement(
  params: WaveSourceParams,
  xM: number,
  tS: number,
): ParticleDisplacementResult {
  const {
    waveType,
    amplitudeM,
    frequencyHz,
    wavelengthM,
    direction = 1,
    initialPhaseRad = 0,
    waveform = 'sine',
  } = params;

  if (
    !Number.isFinite(amplitudeM) ||
    !Number.isFinite(frequencyHz) ||
    !Number.isFinite(wavelengthM) ||
    !Number.isFinite(xM) ||
    !Number.isFinite(tS) ||
    !Number.isFinite(initialPhaseRad) ||
    amplitudeM < 0 ||
    frequencyHz <= 0 ||
    wavelengthM <= 0
  ) {
    return {
      equilibriumX: xM,
      displacementM: NaN,
      dxM: NaN,
      dyM: NaN,
      particleVelocityMps: NaN,
      compressionNormalized: 0,
      longitudinalZone: 'n/a',
      displacementState: physicalInvalid('振幅不可為負且頻率、波長須大於 0'),
    };
  }

  const omega = TWO_PI * frequencyHz;
  const k = TWO_PI / wavelengthM;
  const phase = omega * tS - direction * k * xM + initialPhaseRad;
  const displacementM = amplitudeM * evaluateWaveform(phase, waveform);

  // 質點振動瞬時速度：對正弦波為 Aω cos(phase)；其餘波形以數值中心差分確保一致
  let particleVelocityMps = 0;
  if (amplitudeM > 0) {
    if (waveform === 'sine') {
      particleVelocityMps = amplitudeM * omega * Math.cos(phase);
    } else if (waveform === 'composite') {
      particleVelocityMps =
        (amplitudeM *
          omega *
          (Math.cos(phase) + Math.cos(2 * phase) + 0.75 * Math.cos(3 * phase))) /
        1.55;
    } else {
      const dt = Math.min(1e-5, 1 / (frequencyHz * 1000));
      const dPlus = amplitudeM * evaluateWaveform(omega * (tS + dt) - direction * k * xM + initialPhaseRad, waveform);
      const dMinus = amplitudeM * evaluateWaveform(omega * (tS - dt) - direction * k * xM + initialPhaseRad, waveform);
      particleVelocityMps = (dPlus - dMinus) / (2 * dt);
    }
  }

  let compressionNormalized = 0;
  let longitudinalZone: 'compression' | 'rarefaction' | 'neutral' | 'n/a' = 'n/a';
  if (waveType === 'longitudinal') {
    if (amplitudeM === 0) {
      compressionNormalized = 0;
      longitudinalZone = 'neutral';
    } else {
      compressionNormalized = direction * Math.cos(phase);
      if (compressionNormalized > 0.25) {
        longitudinalZone = 'compression';
      } else if (compressionNormalized < -0.25) {
        longitudinalZone = 'rarefaction';
      } else {
        longitudinalZone = 'neutral';
      }
    }
  }

  const normalizedDisp = Math.abs(displacementM) <= 1e-14 ? 0 : displacementM;

  return {
    equilibriumX: xM,
    displacementM: normalizedDisp,
    dxM: waveType === 'longitudinal' ? normalizedDisp : 0,
    dyM: waveType === 'transverse' ? normalizedDisp : 0,
    particleVelocityMps,
    compressionNormalized,
    longitudinalZone,
    displacementState: physicalValue(normalizedDisp, { unit: 'm', precision: 4 }),
  };
}

/**
 * 計算多列同類型波於 (x, t) 的線性疊加總位移（可用於兩列相向波合成駐波）
 */
export function computeWaveSuperposition(
  waves: readonly WaveSourceParams[],
  xM: number,
  tS: number,
): { displacementM: number; state: PhysicalState<number> } {
  if (waves.length === 0) {
    return { displacementM: 0, state: physicalValue(0, { unit: 'm', precision: 4 }) };
  }
  let sum = 0;
  for (const wave of waves) {
    const sample = sampleParticleDisplacement(wave, xM, tS);
    if (sample.displacementState.kind !== 'value') {
      return { displacementM: NaN, state: sample.displacementState };
    }
    sum += sample.displacementM;
  }
  const cleanSum = Math.abs(sum) <= 1e-14 ? 0 : sum;
  return {
    displacementM: cleanSum,
    state: physicalValue(cleanSum, { unit: 'm', precision: 4 }),
  };
}

export interface WaveFieldParticle {
  index: number;
  equilibriumX: number;
  dxM: number;
  dyM: number;
  xM: number;
  yM: number;
  particleVelocityMps: number;
  compressionNormalized: number;
  longitudinalZone: 'compression' | 'rarefaction' | 'neutral' | 'n/a';
}

export interface WaveFieldResult {
  particles: WaveFieldParticle[];
  trackedIndex: number;
  trackedParticle: WaveFieldParticle | null;
  kinematics: WaveKinematicsResult;
  state: PhysicalState<number>;
}

/**
 * 依序取樣介質上 N 個等距質點之瞬時位置與振動方向（用於橫波繩波與縱波彈簧疏密波動畫）
 * 每個質點均以平衡位置 equilibriumX 原地往復振動，絕不隨波前進
 */
export function sampleWaveField(
  params: WaveSourceParams,
  options: {
    mediumLengthM: number;
    particleCount: number;
    tS: number;
    trackedIndex?: number;
    trackedXM?: number;
  },
): WaveFieldResult {
  const { mediumLengthM, particleCount, tS, trackedIndex, trackedXM } = options;
  const kinematics = solveWaveKinematics({
    frequencyHz: params.frequencyHz,
    wavelengthM: params.wavelengthM,
  });

  if (
    !Number.isFinite(mediumLengthM) ||
    !Number.isInteger(particleCount) ||
    !Number.isFinite(tS) ||
    mediumLengthM <= 0 ||
    particleCount < 2 ||
    kinematics.speedState.kind !== 'value'
  ) {
    return {
      particles: [],
      trackedIndex: -1,
      trackedParticle: null,
      kinematics,
      state: physicalInvalid('介質長度須大於 0、質點數須為至少 2 的整數且波動參數須有效'),
    };
  }

  const particles: WaveFieldParticle[] = [];
  for (let i = 0; i < particleCount; i++) {
    const equilibriumX = (i / (particleCount - 1)) * mediumLengthM;
    const sample = sampleParticleDisplacement(params, equilibriumX, tS);
    if (sample.displacementState.kind !== 'value') {
      return {
        particles: [],
        trackedIndex: -1,
        trackedParticle: null,
        kinematics,
        state: sample.displacementState,
      };
    }
    particles.push({
      index: i,
      equilibriumX,
      dxM: sample.dxM,
      dyM: sample.dyM,
      xM: equilibriumX + sample.dxM,
      yM: sample.dyM,
      particleVelocityMps: sample.particleVelocityMps,
      compressionNormalized: sample.compressionNormalized,
      longitudinalZone: sample.longitudinalZone,
    });
  }

  let resolvedIndex = 0;
  if (trackedIndex !== undefined && Number.isInteger(trackedIndex)) {
    resolvedIndex = Math.max(0, Math.min(particleCount - 1, trackedIndex));
  } else if (trackedXM !== undefined && Number.isFinite(trackedXM)) {
    let bestDist = Infinity;
    for (let i = 0; i < particles.length; i++) {
      const dist = Math.abs(particles[i].equilibriumX - trackedXM);
      if (dist < bestDist) {
        bestDist = dist;
        resolvedIndex = i;
      }
    }
  } else {
    resolvedIndex = Math.floor((particleCount - 1) / 3);
  }

  return {
    particles,
    trackedIndex: resolvedIndex,
    trackedParticle: particles[resolvedIndex] ?? null,
    kinematics,
    state: physicalValue(kinematics.speedMps, { unit: 'm/s', precision: 2 }),
  };
}

export interface ParticleTimeSample {
  tS: number;
  displacementM: number;
  dxM: number;
  dyM: number;
  particleVelocityMps: number;
}

/**
 * 追蹤單一平衡位置質點在一段時間內之往復位移歷程（驗證原地振動、平均位移趨近於 0）
 */
export function sampleParticleTimeSeries(
  params: WaveSourceParams,
  xM: number,
  options: {
    startTS: number;
    durationS: number;
    sampleCount: number;
  },
): {
  samples: ParticleTimeSample[];
  meanDisplacementM: number;
  peakAmplitudeM: number;
  state: PhysicalState<number>;
} {
  const { startTS, durationS, sampleCount } = options;
  if (
    !Number.isFinite(startTS) ||
    !Number.isFinite(durationS) ||
    !Number.isInteger(sampleCount) ||
    durationS <= 0 ||
    sampleCount < 2
  ) {
    return {
      samples: [],
      meanDisplacementM: NaN,
      peakAmplitudeM: NaN,
      state: physicalInvalid('時間追蹤參數須有效且取樣數至少為 2'),
    };
  }

  const samples: ParticleTimeSample[] = [];
  let sum = 0;
  let peak = 0;

  for (let i = 0; i < sampleCount; i++) {
    const tS = startTS + (i / (sampleCount - 1)) * durationS;
    const sample = sampleParticleDisplacement(params, xM, tS);
    if (sample.displacementState.kind !== 'value') {
      return {
        samples: [],
        meanDisplacementM: NaN,
        peakAmplitudeM: NaN,
        state: sample.displacementState,
      };
    }
    samples.push({
      tS,
      displacementM: sample.displacementM,
      dxM: sample.dxM,
      dyM: sample.dyM,
      particleVelocityMps: sample.particleVelocityMps,
    });
    sum += sample.displacementM;
    peak = Math.max(peak, Math.abs(sample.displacementM));
  }

  const mean = sum / sampleCount;
  return {
    samples,
    meanDisplacementM: Math.abs(mean) <= 1e-12 ? 0 : mean,
    peakAmplitudeM: peak,
    state: physicalValue(peak, { unit: 'm', precision: 4 }),
  };
}

// ==================== 3. 示波器取樣與 Web Audio 合成參數 ====================

export interface OscilloscopeSamplePoint {
  tS: number;
  value: number;
}

export interface WebAudioSynthParams {
  frequencyHz: number;
  safeGain: number;
  waveform: WaveformShape;
  periodicWaveReal: number[];
  periodicWaveImag: number[];
}

export interface WaveformHarmonicComponent {
  order: number;
  relativeAmplitude: number;
}

export interface WaveformTimbreProfile {
  waveform: WaveformShape;
  labelZh: string;
  timbreDescriptionZh: string;
  crestFactor: number;
  harmonics: WaveformHarmonicComponent[];
}

const WAVEFORM_TIMBRE_META: Record<
  WaveformShape,
  Omit<WaveformTimbreProfile, 'waveform'>
> = {
  sine: {
    labelZh: '正弦波（音叉純音）',
    timbreDescriptionZh: '僅含基頻單一頻率，音色純淨圓潤',
    crestFactor: Math.SQRT2,
    harmonics: [{ order: 1, relativeAmplitude: 1 }],
  },
  triangle: {
    labelZh: '三角波',
    timbreDescriptionZh: '僅含奇數倍泛音且高次泛音快速衰減，音色柔和',
    crestFactor: Math.sqrt(3),
    harmonics: [
      { order: 1, relativeAmplitude: 1 },
      { order: 2, relativeAmplitude: 0 },
      { order: 3, relativeAmplitude: 1 / 9 },
      { order: 4, relativeAmplitude: 0 },
      { order: 5, relativeAmplitude: 1 / 25 },
      { order: 6, relativeAmplitude: 0 },
      { order: 7, relativeAmplitude: 1 / 49 },
    ],
  },
  square: {
    labelZh: '方波',
    timbreDescriptionZh: '包含豐富奇數倍泛音，波形具直角轉折，音色飽滿銳利',
    crestFactor: 1,
    harmonics: [
      { order: 1, relativeAmplitude: 1 },
      { order: 2, relativeAmplitude: 0 },
      { order: 3, relativeAmplitude: 1 / 3 },
      { order: 4, relativeAmplitude: 0 },
      { order: 5, relativeAmplitude: 1 / 5 },
      { order: 6, relativeAmplitude: 0 },
      { order: 7, relativeAmplitude: 1 / 7 },
    ],
  },
  sawtooth: {
    labelZh: '鋸齒波',
    timbreDescriptionZh: '同時包含整數倍奇數與偶數泛音，音色明亮尖銳',
    crestFactor: Math.sqrt(3),
    harmonics: [
      { order: 1, relativeAmplitude: 1 },
      { order: 2, relativeAmplitude: 1 / 2 },
      { order: 3, relativeAmplitude: 1 / 3 },
      { order: 4, relativeAmplitude: 1 / 4 },
      { order: 5, relativeAmplitude: 1 / 5 },
      { order: 6, relativeAmplitude: 1 / 6 },
      { order: 7, relativeAmplitude: 1 / 7 },
    ],
  },
  composite: {
    labelZh: '複合音色（基頻＋泛音）',
    timbreDescriptionZh: '由基頻與二、三倍泛音疊加，展示不同樂器獨特波形輪廓',
    crestFactor: 1.72,
    harmonics: [
      { order: 1, relativeAmplitude: 1 },
      { order: 2, relativeAmplitude: 0.5 },
      { order: 3, relativeAmplitude: 0.25 },
      { order: 4, relativeAmplitude: 0 },
      { order: 5, relativeAmplitude: 0 },
    ],
  },
};

/**
 * 取得指定波形之音色與泛音頻譜組成（供示波器音色辨識與頻譜條圖顯示）
 */
export function getWaveformTimbreProfile(waveform: WaveformShape): WaveformTimbreProfile {
  const meta = WAVEFORM_TIMBRE_META[waveform];
  return {
    waveform,
    labelZh: meta.labelZh,
    timbreDescriptionZh: meta.timbreDescriptionZh,
    crestFactor: meta.crestFactor,
    harmonics: meta.harmonics.map((item) => ({ ...item })),
  };
}

function buildWaveformFourierSeries(
  waveform: WaveformShape,
  maxHarmonic = 11,
): { real: number[]; imag: number[] } {
  if (waveform === 'sine') {
    return { real: [0, 0, 0, 0], imag: [0, 1, 0, 0] };
  }
  if (waveform === 'composite') {
    return {
      real: [0, 0, 0, 0],
      imag: [0, 1 / 1.55, 0.5 / 1.55, 0.25 / 1.55],
    };
  }

  const real = new Array<number>(maxHarmonic + 1).fill(0);
  const imag = new Array<number>(maxHarmonic + 1).fill(0);
  for (let n = 1; n <= maxHarmonic; n++) {
    if (waveform === 'square') {
      imag[n] = n % 2 === 1 ? 4 / (Math.PI * n) : 0;
    } else if (waveform === 'triangle') {
      if (n % 2 === 1) {
        const k = (n - 1) / 2;
        const sign = k % 2 === 0 ? 1 : -1;
        imag[n] = (8 / (Math.PI * Math.PI)) * (sign / (n * n));
      }
    } else if (waveform === 'sawtooth') {
      imag[n] = -2 / (Math.PI * n);
    }
  }
  return { real, imag };
}

export interface OscilloscopeGridMetrics {
  frequencyHz: number;
  periodMs: number;
  timePerDivMs: number;
  amplitudePerDiv: number;
  horizontalDivs: number;
  verticalDivs: number;
  totalSpanS: number;
  periodDivs: number;
  visibleCycles: number;
  peakDivs: number;
  peakToPeakDivs: number;
  state: PhysicalState<number>;
}

/**
 * 計算示波器格線物理尺度（週期格數、畫面可見週期數、峰對峰值格數）
 */
export function computeOscilloscopeGridMetrics(input: {
  frequencyHz: number;
  amplitudeNormalized: number;
  timePerDivMs: number;
  amplitudePerDiv?: number;
  horizontalDivs?: number;
  verticalDivs?: number;
}): OscilloscopeGridMetrics {
  const {
    frequencyHz,
    amplitudeNormalized,
    timePerDivMs,
    amplitudePerDiv = 0.25,
    horizontalDivs = 10,
    verticalDivs = 8,
  } = input;

  if (
    !Number.isFinite(frequencyHz) ||
    !Number.isFinite(amplitudeNormalized) ||
    !Number.isFinite(timePerDivMs) ||
    !Number.isFinite(amplitudePerDiv) ||
    !Number.isFinite(horizontalDivs) ||
    !Number.isFinite(verticalDivs) ||
    frequencyHz <= 0 ||
    amplitudeNormalized < 0 ||
    amplitudeNormalized > 1 ||
    timePerDivMs <= 0 ||
    amplitudePerDiv <= 0 ||
    horizontalDivs <= 0 ||
    verticalDivs <= 0
  ) {
    return {
      frequencyHz: NaN,
      periodMs: NaN,
      timePerDivMs,
      amplitudePerDiv,
      horizontalDivs,
      verticalDivs,
      totalSpanS: NaN,
      periodDivs: NaN,
      visibleCycles: NaN,
      peakDivs: NaN,
      peakToPeakDivs: NaN,
      state: physicalInvalid('示波器頻率、振幅與每格尺度須為有效正值'),
    };
  }

  const periodMs = 1000 / frequencyHz;
  const totalSpanMs = horizontalDivs * timePerDivMs;
  const periodDivs = periodMs / timePerDivMs;
  const visibleCycles = totalSpanMs / periodMs;
  const peakDivs = amplitudeNormalized / amplitudePerDiv;

  return {
    frequencyHz,
    periodMs,
    timePerDivMs,
    amplitudePerDiv,
    horizontalDivs,
    verticalDivs,
    totalSpanS: totalSpanMs / 1000,
    periodDivs,
    visibleCycles,
    peakDivs,
    peakToPeakDivs: peakDivs * 2,
    state: physicalValue(periodMs, { unit: 'ms', precision: 2 }),
  };
}

export interface WaveSoundComparison {
  pitchRelation: 'higher' | 'lower' | 'same';
  loudnessRelation: 'louder' | 'softer' | 'same';
  timbreRelation: 'different' | 'same';
  frequencyRatio: number;
  amplitudeDelta: number;
  summaryZh: string;
}

/**
 * 比較兩組聲波參數的聲音三要素差異（音調、響度、音色）
 */
export function compareWaveSounds(
  baseline: { frequencyHz: number; amplitudeNormalized: number; waveform: WaveformShape },
  current: { frequencyHz: number; amplitudeNormalized: number; waveform: WaveformShape },
): WaveSoundComparison {
  const freqDiff = current.frequencyHz - baseline.frequencyHz;
  const ampDiff = current.amplitudeNormalized - baseline.amplitudeNormalized;

  const pitchRelation: WaveSoundComparison['pitchRelation'] =
    Math.abs(freqDiff) <= 0.5 ? 'same' : freqDiff > 0 ? 'higher' : 'lower';
  const loudnessRelation: WaveSoundComparison['loudnessRelation'] =
    Math.abs(ampDiff) <= 0.015 ? 'same' : ampDiff > 0 ? 'louder' : 'softer';
  const timbreRelation: WaveSoundComparison['timbreRelation'] =
    baseline.waveform === current.waveform ? 'same' : 'different';

  const parts: string[] = [];
  parts.push(
    pitchRelation === 'same'
      ? '音調相同'
      : pitchRelation === 'higher'
        ? '音調變高'
        : '音調變低',
  );
  parts.push(
    loudnessRelation === 'same'
      ? '響度相同'
      : loudnessRelation === 'louder'
        ? '響度變大'
        : '響度變小',
  );
  parts.push(timbreRelation === 'same' ? '音色相同' : '音色改變');

  return {
    pitchRelation,
    loudnessRelation,
    timbreRelation,
    frequencyRatio: baseline.frequencyHz > 0 ? current.frequencyHz / baseline.frequencyHz : NaN,
    amplitudeDelta: ampDiff,
    summaryZh: parts.join('、'),
  };
}

/**
 * 產生示波器時間軸取樣點，並輸出帶安全音量上限 (maxGain <= 0.35) 之 Web Audio 參數
 */
export function sampleOscilloscopeAndSynth(input: {
  frequencyHz: number;
  /** 正規化振幅 [0, 1] */
  amplitudeNormalized: number;
  waveform: WaveformShape;
  timeSpanS: number;
  sampleCount: number;
  phaseOffsetRad?: number;
}): {
  samples: OscilloscopeSamplePoint[];
  synth: WebAudioSynthParams | null;
  state: PhysicalState<number>;
} {
  const {
    frequencyHz,
    amplitudeNormalized,
    waveform,
    timeSpanS,
    sampleCount,
    phaseOffsetRad = 0,
  } = input;
  if (
    !Number.isFinite(frequencyHz) ||
    !Number.isFinite(amplitudeNormalized) ||
    !Number.isFinite(timeSpanS) ||
    !Number.isFinite(phaseOffsetRad) ||
    !Number.isInteger(sampleCount) ||
    frequencyHz <= 0 ||
    amplitudeNormalized < 0 ||
    amplitudeNormalized > 1 ||
    timeSpanS <= 0 ||
    sampleCount < 2
  ) {
    return {
      samples: [],
      synth: null,
      state: physicalInvalid('示波器頻率、時距與取樣參數無效'),
    };
  }

  const samples: OscilloscopeSamplePoint[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const tS = (i / (sampleCount - 1)) * timeSpanS;
    const value =
      amplitudeNormalized *
      evaluateWaveform(TWO_PI * frequencyHz * tS + phaseOffsetRad, waveform);
    samples.push({ tS, value });
  }

  // 安全音量上限保護聽力
  const safeGain = Math.min(0.35, Math.max(0, amplitudeNormalized * 0.35));
  const { real: periodicWaveReal, imag: periodicWaveImag } =
    buildWaveformFourierSeries(waveform);

  return {
    samples,
    synth: {
      frequencyHz,
      safeGain,
      waveform,
      periodicWaveReal,
      periodicWaveImag,
    },
    state: physicalValue(frequencyHz, { unit: 'Hz', precision: 1 }),
  };
}

// ==================== 4. 氣溫音速與回聲測距 / 原音重疊判定 ====================

/**
 * 計算空氣中音速隨攝氏氣溫變化公式：v = 331 + 0.6 * T (m/s)
 */
export function computeAirSoundSpeed(tempC: number): PhysicalState<number> {
  if (!Number.isFinite(tempC) || tempC < -273.15) {
    return physicalInvalid('氣溫不可低於絕對零度 (-273.15 °C)');
  }
  const speed = 331 + 0.6 * tempC;
  if (speed <= 0) {
    return physicalInvalid('計算所得音速不具物理意義');
  }
  return physicalValue(speed, { unit: 'm/s', precision: 2 });
}

export interface EchoRangingInput {
  medium?: AcousticMedium;
  tempC?: number;
  /** 若指定自訂音速 (m/s) 則優先採用 */
  soundSpeedMps?: number;
  /** 障礙物單程距離 (m)，與 roundTripTimeS 擇一提供 */
  distanceM?: number;
  /** 聲波來回時間 (s)，與 distanceM 擇一提供 */
  roundTripTimeS?: number;
  /** 人耳辨識原音與回聲最小時間差（預設 0.1 s，於 15°C 對應 17 m） */
  persistenceTimeS?: number;
}

export interface EchoRangingResult {
  soundSpeedMps: number | null;
  distanceM: number | null;
  roundTripTimeS: number | null;
  minDistinctDistanceM: number | null;
  isOverlapping: boolean | null;
  statusLabelZh: string;
  distanceState: PhysicalState<number>;
  timeState: PhysicalState<number>;
}

/**
 * 計算回聲測距 (d = v * t / 2) 並判定原音與回聲是否重疊
 */
export function computeEchoRanging(input: EchoRangingInput): EchoRangingResult {
  const medium: AcousticMedium = input.medium ?? 'air';
  const persistenceTimeS = input.persistenceTimeS ?? 0.1;

  if (!Number.isFinite(persistenceTimeS) || persistenceTimeS <= 0) {
    return {
      soundSpeedMps: null,
      distanceM: null,
      roundTripTimeS: null,
      minDistinctDistanceM: null,
      isOverlapping: null,
      statusLabelZh: '無效的分辨時間門檻',
      distanceState: physicalInvalid('分辨時間門檻須大於 0'),
      timeState: physicalInvalid('分辨時間門檻須大於 0'),
    };
  }

  if (medium === 'vacuum') {
    return {
      soundSpeedMps: null,
      distanceM: null,
      roundTripTimeS: null,
      minDistinctDistanceM: null,
      isOverlapping: null,
      statusLabelZh: '真空無法傳聲',
      distanceState: physicalInvalid('真空中缺乏介質，無法傳播聲波'),
      timeState: physicalInvalid('真空中缺乏介質，無法傳播聲波'),
    };
  }

  let v: number;
  if (input.soundSpeedMps !== undefined) {
    if (!Number.isFinite(input.soundSpeedMps) || input.soundSpeedMps <= 0) {
      return {
        soundSpeedMps: null,
        distanceM: null,
        roundTripTimeS: null,
        minDistinctDistanceM: null,
        isOverlapping: null,
        statusLabelZh: '無效音速',
        distanceState: physicalInvalid('音速須為大於 0 的有限數值'),
        timeState: physicalInvalid('音速須為大於 0 的有限數值'),
      };
    }
    v = input.soundSpeedMps;
  } else if (medium === 'water') {
    v = 1500;
  } else {
    const tempC = input.tempC ?? 15;
    const speedState = computeAirSoundSpeed(tempC);
    if (speedState.kind !== 'value') {
      return {
        soundSpeedMps: null,
        distanceM: null,
        roundTripTimeS: null,
        minDistinctDistanceM: null,
        isOverlapping: null,
        statusLabelZh: '溫度低於物理下限',
        distanceState: speedState,
        timeState: speedState,
      };
    }
    v = speedState.value;
  }

  const hasDist = input.distanceM !== undefined;
  const hasTime = input.roundTripTimeS !== undefined;

  if (!hasDist && !hasTime) {
    return {
      soundSpeedMps: v,
      distanceM: null,
      roundTripTimeS: null,
      minDistinctDistanceM: (v * persistenceTimeS) / 2,
      isOverlapping: null,
      statusLabelZh: '等待輸入距離或時間',
      distanceState: physicalPausedCondition('請輸入障礙物距離或來回時間'),
      timeState: physicalPausedCondition('請輸入障礙物距離或來回時間'),
    };
  }

  if (
    (hasDist && (!Number.isFinite(input.distanceM) || input.distanceM! < 0)) ||
    (hasTime && (!Number.isFinite(input.roundTripTimeS) || input.roundTripTimeS! < 0))
  ) {
    return {
      soundSpeedMps: v,
      distanceM: null,
      roundTripTimeS: null,
      minDistinctDistanceM: (v * persistenceTimeS) / 2,
      isOverlapping: null,
      statusLabelZh: '距離與時間不可為負值',
      distanceState: physicalInvalid('距離與時間不可為負值'),
      timeState: physicalInvalid('距離與時間不可為負值'),
    };
  }

  const distanceM = hasDist ? input.distanceM! : (v * input.roundTripTimeS!) / 2;
  const roundTripTimeS = hasTime ? input.roundTripTimeS! : (2 * distanceM) / v;

  if (hasDist && hasTime && Math.abs(roundTripTimeS - (2 * distanceM) / v) > 1e-4) {
    return {
      soundSpeedMps: v,
      distanceM: null,
      roundTripTimeS: null,
      minDistinctDistanceM: (v * persistenceTimeS) / 2,
      isOverlapping: null,
      statusLabelZh: '輸入距離與往返時間與音速不一致',
      distanceState: physicalInvalid('距離與時間不符合 d = vt/2'),
      timeState: physicalInvalid('距離與時間不符合 d = vt/2'),
    };
  }

  const minDistinctDistanceM = (v * persistenceTimeS) / 2;
  const isOverlapping = roundTripTimeS < persistenceTimeS - EPSILON;

  return {
    soundSpeedMps: v,
    distanceM,
    roundTripTimeS,
    minDistinctDistanceM,
    isOverlapping,
    statusLabelZh: isOverlapping
      ? '往返時間短於人耳分辨極限，原音與回聲重疊'
      : '可清晰分辨出回聲',
    distanceState: physicalValue(distanceM, { unit: 'm', precision: 2 }),
    timeState: physicalValue(roundTripTimeS, { unit: 's', precision: 4 }),
  };
}

// ==================== 5. 開管 / 閉管空氣柱共鳴頻率 ====================

export interface AirColumnResonanceInput {
  pipeType: PipeType;
  /** 空氣柱有效長度 (m, > 0) */
  lengthM: number;
  /** 振動模態階數 (1 = 基音, 2 = 第一泛音, ...) */
  modeOrder?: number;
  tempC?: number;
  soundSpeedMps?: number;
}

export interface AirColumnResonanceResult {
  pipeType: PipeType;
  lengthM: number;
  modeOrder: number;
  /** 諧波次數（開管為 1, 2, 3...；閉管僅有奇數諧波 1, 3, 5...） */
  harmonicNumber: number | null;
  frequencyHz: number | null;
  wavelengthM: number | null;
  /** 駐波節點位置 (m)，閉管以 x=0 為閉口端 */
  nodePositionsM: number[];
  /** 駐波腹點位置 (m) */
  antinodePositionsM: number[];
  frequencyState: PhysicalState<number>;
}

/**
 * 計算開管（f_n = nv / 2L）或閉管（f_m = mv / 4L，m 為奇數）空氣柱共鳴頻率與駐波節點／腹點位置
 */
export function computeAirColumnResonance(
  input: AirColumnResonanceInput,
): AirColumnResonanceResult {
  const { pipeType, lengthM } = input;
  const modeOrder = input.modeOrder ?? 1;

  const invalid = (reason: string): AirColumnResonanceResult => ({
    pipeType,
    lengthM,
    modeOrder,
    harmonicNumber: null,
    frequencyHz: null,
    wavelengthM: null,
    nodePositionsM: [],
    antinodePositionsM: [],
    frequencyState: physicalInvalid(reason),
  });

  if (!Number.isFinite(lengthM) || lengthM <= 0) {
    return invalid('空氣柱長度須大於 0');
  }
  if (!Number.isInteger(modeOrder) || modeOrder < 1) {
    return invalid('模態階數須為大於或等於 1 的正整數');
  }

  let soundSpeedMps: number;
  if (input.soundSpeedMps !== undefined) {
    if (!Number.isFinite(input.soundSpeedMps) || input.soundSpeedMps <= 0) {
      return invalid('音速須為大於 0 的有限數值');
    }
    soundSpeedMps = input.soundSpeedMps;
  } else {
    const speedState = computeAirSoundSpeed(input.tempC ?? 15);
    if (speedState.kind !== 'value') {
      return invalid('氣溫低於絕對零度 (-273.15 °C)');
    }
    soundSpeedMps = speedState.value;
  }

  const harmonicNumber = pipeType === 'open' ? modeOrder : 2 * modeOrder - 1;
  const wavelengthM =
    pipeType === 'open' ? (2 * lengthM) / harmonicNumber : (4 * lengthM) / harmonicNumber;
  const frequencyHz = soundSpeedMps / wavelengthM;

  const nodePositionsM: number[] = [];
  const antinodePositionsM: number[] = [];

  if (pipeType === 'open') {
    // 兩端皆為腹點，中間夾 harmonicNumber 個節點
    for (let k = 0; k <= harmonicNumber; k++) {
      antinodePositionsM.push((k * lengthM) / harmonicNumber);
    }
    for (let k = 0; k < harmonicNumber; k++) {
      nodePositionsM.push(((k + 0.5) * lengthM) / harmonicNumber);
    }
  } else {
    // x = 0 為閉口端（節點），x = lengthM 為開口端（腹點）
    for (let k = 0; k < modeOrder; k++) {
      nodePositionsM.push((k * wavelengthM) / 2);
      antinodePositionsM.push(((2 * k + 1) * wavelengthM) / 4);
    }
  }

  return {
    pipeType,
    lengthM,
    modeOrder,
    harmonicNumber,
    frequencyHz,
    wavelengthM,
    nodePositionsM,
    antinodePositionsM,
    frequencyState: physicalValue(frequencyHz, { unit: 'Hz', precision: 2 }),
  };
}

/**
 * 固定音叉頻率下，反求產生共鳴的空氣柱長度序列（水柱共鳴管實驗）
 */
export function computeResonantAirColumnLengths(input: {
  pipeType: PipeType;
  frequencyHz: number;
  tempC?: number;
  soundSpeedMps?: number;
  maxModes?: number;
}): { lengthsM: number[]; state: PhysicalState<number> } {
  const maxModes = input.maxModes ?? 4;
  if (!Number.isFinite(input.frequencyHz) || input.frequencyHz <= 0 || maxModes < 1) {
    return {
      lengthsM: [],
      state: physicalInvalid('音叉頻率須大於 0'),
    };
  }

  let v: number;
  if (input.soundSpeedMps !== undefined) {
    if (!Number.isFinite(input.soundSpeedMps) || input.soundSpeedMps <= 0) {
      return { lengthsM: [], state: physicalInvalid('音速須大於 0') };
    }
    v = input.soundSpeedMps;
  } else {
    const speedState = computeAirSoundSpeed(input.tempC ?? 15);
    if (speedState.kind !== 'value') {
      return { lengthsM: [], state: speedState };
    }
    v = speedState.value;
  }

  const lambda = v / input.frequencyHz;
  const lengthsM: number[] = [];
  for (let m = 1; m <= maxModes; m++) {
    const lengthM =
      input.pipeType === 'open' ? (m * lambda) / 2 : ((2 * m - 1) * lambda) / 4;
    lengthsM.push(lengthM);
  }

  return {
    lengthsM,
    state: physicalValue(lengthsM[0], { unit: 'm', precision: 4 }),
  };
}

// ==================== 6. 離散串珠繩波模擬引擎（PhET Wave on a String 模型） ====================

export type StringDriveMode = 'manual' | 'oscillate' | 'pulse';
export type StringEndBoundary = 'fixed' | 'loose' | 'none';
export type StringTensionLevel = 'low' | 'medium' | 'high';

export const STRING_WAVE_LENGTH_CM = 7.5;
export const STRING_WAVE_BEAD_COUNT = 61;
export const STRING_WAVE_MAX_AMPLITUDE_CM = 1.25;
export const STRING_WAVE_MANUAL_LIMIT_CM = 1.4;

export const STRING_TENSION_SPEED_CM_S: Record<StringTensionLevel, number> = {
  low: 1.25,
  medium: 3.75,
  high: 6.25,
};

export const STRING_WAVE_MAX_SPEED_CM_S = Math.max(
  STRING_TENSION_SPEED_CM_S.low,
  STRING_TENSION_SPEED_CM_S.medium,
  STRING_TENSION_SPEED_CM_S.high,
);
export const STRING_WAVE_DEFAULT_FIXED_DT_S = 0.004;

export interface StringWaveConfig {
  driveMode: StringDriveMode;
  endBoundary: StringEndBoundary;
  tensionLevel: StringTensionLevel;
  /** 阻尼比例 [0, 1]（0 為無阻尼，1 為強阻尼） */
  dampingRatio: number;
  /** 振盪或脈衝振幅 (cm)，範圍 [0, 1.25] */
  amplitudeCm: number;
  /** 振盪模式頻率 (Hz)，範圍 [0, 3.0] */
  frequencyHz: number;
  /** 脈衝模式脈衝寬度 (s)，範圍 [0.2, 1.0] */
  pulseWidthS: number;
  /** 手動模式左端扳手目標位移 (cm) */
  manualYCm: number;
}

export interface StringWaveSimState {
  /** 繩長 (cm) */
  lengthCm: number;
  /** 珠子總數 N */
  beadCount: number;
  /** 相鄰珠子水平間距 Δx (cm) */
  dxCm: number;
  /** 固定物理積分步長 Δt (s)，維持 Störmer-Verlet 速度尺度恆定以避免可變幀率導致數值發散 */
  fixedDtS: number;
  /** 尚未滿一個固定步長之累積時間 (s) */
  timeAccumulatorS: number;
  /** 前一次積分使用之波速 (cm/s)，切換張力時依 c_new / c_old 縮放質點速度避免參數幫浦發散 */
  lastWaveSpeedCmPerS: number;
  /** 目前各珠子垂直位移 y_i (cm) */
  yCm: number[];
  /** 前一固定步各珠子垂直位移 yPrev_i (cm) */
  yPrevCm: number[];
  /** 累積模擬時間 (s) */
  simTimeS: number;
  /** 振盪模式累積相位 (rad)，確保調整頻率時波形連續不跳動 */
  oscPhaseRad: number;
  /** 脈衝是否進行中 */
  pulseActive: boolean;
  /** 目前脈衝已進行時間 (s) */
  pulseElapsedS: number;
  /** 目前脈衝鎖定振幅 (cm) */
  pulseAmplitudeCm: number;
  /** 目前脈衝鎖定寬度 (s) */
  pulseWidthS: number;
}

export interface StringWaveMetrics {
  waveSpeedCmPerS: number;
  wavelengthCmState: PhysicalState<number>;
  periodSState: PhysicalState<number>;
  maxDisplacementCm: number;
  rightEndYCm: number;
  energyProxy: number;
}

export function getStringWaveSpeedCmPerS(tensionLevel: StringTensionLevel): number {
  return STRING_TENSION_SPEED_CM_S[tensionLevel];
}

export function createInitialStringWaveState(
  beadCount = STRING_WAVE_BEAD_COUNT,
  lengthCm = STRING_WAVE_LENGTH_CM,
): StringWaveSimState {
  const safeCount = Math.max(11, Math.round(beadCount));
  const safeLength = lengthCm > 0 && Number.isFinite(lengthCm) ? lengthCm : STRING_WAVE_LENGTH_CM;
  const dxCm = safeLength / (safeCount - 1);
  // 確保在最高張力波速下仍嚴格滿足 CFL 條件 r = c * fixedDtS / dx <= 0.5
  const fixedDtS = Math.min(
    STRING_WAVE_DEFAULT_FIXED_DT_S,
    (0.5 * dxCm) / Math.max(EPSILON, STRING_WAVE_MAX_SPEED_CM_S),
  );
  return {
    lengthCm: safeLength,
    beadCount: safeCount,
    dxCm,
    fixedDtS,
    timeAccumulatorS: 0,
    lastWaveSpeedCmPerS: 0,
    yCm: new Array<number>(safeCount).fill(0),
    yPrevCm: new Array<number>(safeCount).fill(0),
    simTimeS: 0,
    oscPhaseRad: 0,
    pulseActive: false,
    pulseElapsedS: 0,
    pulseAmplitudeCm: 0.75,
    pulseWidthS: 0.5,
  };
}

/**
 * 觸發一次平滑單一脈衝（使用 sin²(π t / W) 鐘形脈衝，起迄斜率為 0 避免高頻振鈴）
 */
export function triggerStringWavePulse(
  state: StringWaveSimState,
  amplitudeCm: number,
  pulseWidthS: number,
): StringWaveSimState {
  const clampedAmp = Math.max(
    0,
    Math.min(STRING_WAVE_MAX_AMPLITUDE_CM, Number.isFinite(amplitudeCm) ? amplitudeCm : 0.75),
  );
  const clampedWidth = Math.max(
    0.15,
    Math.min(1.5, Number.isFinite(pulseWidthS) ? pulseWidthS : 0.5),
  );
  return {
    ...state,
    pulseActive: true,
    pulseElapsedS: 0,
    pulseAmplitudeCm: clampedAmp,
    pulseWidthS: clampedWidth,
  };
}

/**
 * 推進離散串珠繩波一幀（採固定物理步長 + 時間累加器，保證於任意幀率抖動、速度切換與張力切換下皆數值穩定）
 */
export function stepStringWave(
  state: StringWaveSimState,
  config: StringWaveConfig,
  dtS: number,
): StringWaveSimState {
  if (!Number.isFinite(dtS) || dtS <= 0) {
    return state;
  }

  const clampedDt = Math.min(0.1, dtS);
  const c = getStringWaveSpeedCmPerS(config.tensionLevel);
  const dx = state.dxCm;
  const n = state.beadCount;

  // 一律使用固定物理步長 fixedDtS 搭配時間累加器推進，
  // 確保 yCurr - yPrev 所對應之速度尺度永不因幀率抖動、慢速切換或張力切換而失真發散
  const subDt =
    Number.isFinite(state.fixedDtS) && state.fixedDtS > 0
      ? state.fixedDtS
      : Math.min(
          STRING_WAVE_DEFAULT_FIXED_DT_S,
          (0.5 * dx) / Math.max(EPSILON, STRING_WAVE_MAX_SPEED_CM_S),
        );
  const prevAcc =
    Number.isFinite(state.timeAccumulatorS) && state.timeAccumulatorS >= 0
      ? state.timeAccumulatorS
      : 0;
  const totalTime = prevAcc + clampedDt;
  const subSteps = Math.floor(totalTime / subDt);
  const remainingTime = totalTime - subSteps * subDt;

  if (subSteps === 0) {
    return {
      ...state,
      timeAccumulatorS: remainingTime,
    };
  }

  const r = (c * subDt) / dx;
  const r2 = r * r;

  const dampingRatio = Math.max(
    0,
    Math.min(1, Number.isFinite(config.dampingRatio) ? config.dampingRatio : 0),
  );
  // 阻尼係數 γ (1/s)：0% 無阻尼、20% 溫和衰減、100% 快速阻尼
  const gamma = dampingRatio * 6.0;
  const alpha = (gamma * subDt) / 2;
  const invDenom = 1 / (1 + alpha);
  const prevFactor = 1 - alpha;
  const manualFollowAlpha = 1 - Math.exp(-subDt / 0.008);

  const amp = Math.max(
    0,
    Math.min(STRING_WAVE_MAX_AMPLITUDE_CM, Number.isFinite(config.amplitudeCm) ? config.amplitudeCm : 0),
  );
  const freq = Math.max(
    0,
    Math.min(5.0, Number.isFinite(config.frequencyHz) ? config.frequencyHz : 0),
  );
  const manualTarget = Math.max(
    -STRING_WAVE_MANUAL_LIMIT_CM,
    Math.min(
      STRING_WAVE_MANUAL_LIMIT_CM,
      Number.isFinite(config.manualYCm) ? config.manualYCm : 0,
    ),
  );

  let yCurr = state.yCm.slice();
  let yPrev = state.yPrevCm.slice();
  let yNext = new Array<number>(n).fill(0);

  // 若使用者中途切換張力導致波速改變，按 c_new / c_old 比例縮放既有質點速度，
  // 維持正規化波能 (v/c)^2 + (∂y/∂x)^2 守恆，防止連續切換張力產生參數幫浦發散
  const prevSpeed = state.lastWaveSpeedCmPerS;
  if (Number.isFinite(prevSpeed) && prevSpeed > EPSILON && Math.abs(prevSpeed - c) > EPSILON) {
    const speedRatio = c / prevSpeed;
    for (let i = 0; i < n; i++) {
      yPrev[i] = yCurr[i] - (yCurr[i] - yPrev[i]) * speedRatio;
    }
  }

  let simTimeS = state.simTimeS;
  let oscPhaseRad = state.oscPhaseRad;
  let pulseActive = state.pulseActive;
  let pulseElapsedS = state.pulseElapsedS;

  for (let step = 0; step < subSteps; step++) {
    simTimeS += subDt;

    // 1. 計算左端激發位移 yNext[0]
    let leftY = 0;
    if (config.driveMode === 'manual') {
      // 指數平滑跟隨手動拖曳目標，時間常數獨立於步長，避免高頻雜訊
      leftY = yCurr[0] + (manualTarget - yCurr[0]) * manualFollowAlpha;
    } else if (config.driveMode === 'oscillate') {
      oscPhaseRad = (oscPhaseRad + TWO_PI * freq * subDt) % TWO_PI;
      leftY = amp * Math.sin(oscPhaseRad);
    } else {
      if (pulseActive) {
        pulseElapsedS += subDt;
        if (pulseElapsedS >= state.pulseWidthS) {
          pulseActive = false;
          pulseElapsedS = 0;
          leftY = 0;
        } else {
          const s = Math.sin((Math.PI * pulseElapsedS) / state.pulseWidthS);
          leftY = state.pulseAmplitudeCm * s * s;
        }
      } else {
        leftY = 0;
      }
    }
    yNext[0] = leftY;

    // 2. 更新所有內部珠子 (1 .. n-2)
    for (let i = 1; i < n - 1; i++) {
      const laplacian = yCurr[i + 1] - 2 * yCurr[i] + yCurr[i - 1];
      const nextVal = (2 * yCurr[i] - prevFactor * yPrev[i] + r2 * laplacian) * invDenom;
      yNext[i] = Number.isFinite(nextVal) ? nextVal : 0;
    }

    // 3. 更新右端邊界珠子 (n-1)
    if (config.endBoundary === 'fixed') {
      yNext[n - 1] = 0;
    } else if (config.endBoundary === 'loose') {
      // Neumann 自由端條件：∂y/∂x = 0 => 虛擬點 y[n] = y[n-2]
      const laplacianEnd = 2 * (yCurr[n - 2] - yCurr[n - 1]);
      const nextEnd =
        (2 * yCurr[n - 1] - prevFactor * yPrev[n - 1] + r2 * laplacianEnd) * invDenom;
      yNext[n - 1] = Number.isFinite(nextEnd) ? nextEnd : 0;
    } else {
      // Mur 一階吸收邊界條件（無端點，波向右穿出不反射）
      const murCoeff = (r - 1) / (r + 1);
      const nextEnd = yCurr[n - 2] + murCoeff * (yNext[n - 2] - yCurr[n - 1]);
      yNext[n - 1] = Number.isFinite(nextEnd) ? nextEnd : 0;
    }

    // 交換陣列緩衝
    const recycled = yPrev;
    yPrev = yCurr;
    yCurr = yNext;
    yNext = recycled;
  }

  return {
    ...state,
    fixedDtS: subDt,
    timeAccumulatorS: remainingTime,
    lastWaveSpeedCmPerS: c,
    yCm: yCurr,
    yPrevCm: yPrev,
    simTimeS,
    oscPhaseRad,
    pulseActive,
    pulseElapsedS,
  };
}

/**
 * 計算離散繩波即時物理量與能量指標（遵守五種物理狀態規範：非週期模式以 unmodeled 誠實呈現）
 */
export function computeStringWaveMetrics(
  state: StringWaveSimState,
  config: StringWaveConfig,
): StringWaveMetrics {
  const waveSpeedCmPerS = getStringWaveSpeedCmPerS(config.tensionLevel);

  let maxDisplacementCm = 0;
  let energyProxy = 0;
  const dx = state.dxCm;
  for (let i = 0; i < state.beadCount; i++) {
    const absY = Math.abs(state.yCm[i]);
    if (absY > maxDisplacementCm) {
      maxDisplacementCm = absY;
    }
    const dyTime = state.yCm[i] - state.yPrevCm[i];
    const dySpace = i < state.beadCount - 1 ? state.yCm[i + 1] - state.yCm[i] : 0;
    energyProxy += dyTime * dyTime + (dySpace * dySpace) / (dx * dx) * 0.001;
  }

  let wavelengthCmState: PhysicalState<number>;
  let periodSState: PhysicalState<number>;

  if (config.driveMode !== 'oscillate') {
    const reason =
      config.driveMode === 'manual'
        ? '手動模式無固定週期'
        : '單一脈衝模式無固定週期';
    wavelengthCmState = physicalUnmodeled(reason);
    periodSState = physicalUnmodeled(reason);
  } else if (config.frequencyHz <= EPSILON) {
    wavelengthCmState = physicalPausedCondition('振盪頻率為 0 Hz');
    periodSState = physicalPausedCondition('振盪頻率為 0 Hz');
  } else {
    const wavelengthCm = waveSpeedCmPerS / config.frequencyHz;
    const periodS = 1 / config.frequencyHz;
    wavelengthCmState = physicalValue(wavelengthCm, { unit: 'cm', precision: 2 });
    periodSState = physicalValue(periodS, { unit: 's', precision: 2 });
  }

  return {
    waveSpeedCmPerS,
    wavelengthCmState,
    periodSState,
    maxDisplacementCm,
    rightEndYCm: state.yCm[state.beadCount - 1] ?? 0,
    energyProxy,
  };
}
