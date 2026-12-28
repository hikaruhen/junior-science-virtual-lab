import { describe, expect, it } from 'vitest';
import {
  compareWaveSounds,
  computeAirColumnResonance,
  computeAirSoundSpeed,
  computeEchoRanging,
  computeOscilloscopeGridMetrics,
  computeResonantAirColumnLengths,
  computeStringWaveMetrics,
  computeStringWaveSpeed,
  computeWaveSuperposition,
  createInitialStringWaveState,
  evaluateWaveform,
  getStringWaveSpeedCmPerS,
  getWaveformTimbreProfile,
  sampleOscilloscopeAndSynth,
  sampleParticleDisplacement,
  sampleParticleTimeSeries,
  sampleWaveField,
  solveStringWaveFromTension,
  solveWaveKinematics,
  stepStringWave,
  STRING_WAVE_BEAD_COUNT,
  STRING_WAVE_LENGTH_CM,
  triggerStringWavePulse,
  type StringWaveConfig,
} from '../../src/engines/waveEngine';

describe('waveEngine: v = fλ 與繩波波速', () => {
  it('solves v = fλ consistently from any two parameters and checks period T = 1/f', () => {
    const fromFL = solveWaveKinematics({ frequencyHz: 440, wavelengthM: 0.7727272727 });
    expect(fromFL.speedState.kind).toBe('value');
    expect(fromFL.speedMps).toBeCloseTo(340, 4);
    expect(fromFL.periodS).toBeCloseTo(1 / 440, 8);

    const fromVF = solveWaveKinematics({ speedMps: 340, frequencyHz: 200 });
    expect(fromVF.wavelengthM).toBeCloseTo(1.7, 8);

    // 維持波速不變，頻率加倍 -> 波長減半
    const doubledF = solveWaveKinematics({ speedMps: 340, frequencyHz: 400 });
    expect(doubledF.wavelengthM).toBeCloseTo(fromVF.wavelengthM / 2, 8);

    const stringV = computeStringWaveSpeed(20, 0.05); // sqrt(20/0.05) = 20 m/s
    expect(stringV.kind).toBe('value');
    if (stringV.kind === 'value') {
      expect(stringV.value).toBeCloseTo(20, 8);
    }
  });

  it('distinguishes paused_condition (insufficient inputs) and invalid (non-positive or mismatched)', () => {
    const insufficient = solveWaveKinematics({ frequencyHz: 100 });
    expect(insufficient.speedState.kind).toBe('paused_condition');

    const badFreq = solveWaveKinematics({ frequencyHz: 0, wavelengthM: 2 });
    expect(badFreq.speedState.kind).toBe('invalid');

    const inconsistent = solveWaveKinematics({ frequencyHz: 10, wavelengthM: 2, speedMps: 50 });
    expect(inconsistent.speedState.kind).toBe('invalid');
  });
});

describe('waveEngine: 1D 橫波／縱波質點位移、疏密部與疊加駐波', () => {
  it('keeps particles oscillating about equilibrium without net translation and distinguishes transverse vs longitudinal axes', () => {
    const transverse = {
      waveType: 'transverse' as const,
      amplitudeM: 0.2,
      frequencyHz: 2,
      wavelengthM: 4,
      direction: 1 as const,
    };

    // 在 x = 1 m (四分之一波長處)，t = 0 時 phase = -π/2 -> sin = -1
    const s0 = sampleParticleDisplacement(transverse, 1, 0);
    expect(s0.equilibriumX).toBe(1);
    expect(s0.dxM).toBe(0);
    expect(s0.dyM).toBeCloseTo(-0.2, 8);

    // 經過半個週期 T/2 = 0.25 s，質點反相，仍在 x = 1 平衡位置上下振動
    const sHalf = sampleParticleDisplacement(transverse, 1, 0.25);
    expect(sHalf.equilibriumX).toBe(1);
    expect(sHalf.dxM).toBe(0);
    expect(sHalf.dyM).toBeCloseTo(0.2, 8);

    // 經過完整週期 T = 0.5 s，質點回到完全相同的位移與速度
    const sFull = sampleParticleDisplacement(transverse, 1, 0.5);
    expect(sFull.dyM).toBeCloseTo(s0.dyM, 8);
    expect(sFull.particleVelocityMps).toBeCloseTo(s0.particleVelocityMps, 8);

    // 振幅為 0 時屬有效可觀察零值，不得報錯或偽裝為 unmodeled
    const zeroAmp = sampleParticleDisplacement({ ...transverse, amplitudeM: 0 }, 1, 0.1);
    expect(zeroAmp.displacementState.kind).toBe('value');
    expect(zeroAmp.dyM).toBe(0);
  });

  it('computes longitudinal displacement along x and identifies compression vs rarefaction zones', () => {
    const longitudinal = {
      waveType: 'longitudinal' as const,
      amplitudeM: 0.1,
      frequencyHz: 1,
      wavelengthM: 4,
      direction: 1 as const,
    };

    // phase = 0 (x = 0, t = 0) -> displacement = 0, cos(0) = +1 -> 密部 (compression)
    const atOrigin = sampleParticleDisplacement(longitudinal, 0, 0);
    expect(atOrigin.dyM).toBe(0);
    expect(atOrigin.dxM).toBe(0);
    expect(atOrigin.longitudinalZone).toBe('compression');

    // x = 2 (半個波長), phase = -π -> cos(-π) = -1 -> 疏部 (rarefaction)
    const atHalfLambda = sampleParticleDisplacement(longitudinal, 2, 0);
    expect(atHalfLambda.longitudinalZone).toBe('rarefaction');
  });

  it('verifies left/right propagation symmetry and standing-wave nodes via superposition', () => {
    const rightWave = {
      waveType: 'transverse' as const,
      amplitudeM: 0.5,
      frequencyHz: 1,
      wavelengthM: 2,
      direction: 1 as const,
    };
    const leftWave = {
      ...rightWave,
      direction: -1 as const,
    };

    // 相向傳播對稱性：向右波在 +x, t 與向左波在 -x, t 具有完全相同位移
    const pR = sampleParticleDisplacement(rightWave, 0.35, 0.2);
    const pL = sampleParticleDisplacement(leftWave, -0.35, 0.2);
    expect(pR.dyM).toBeCloseTo(pL.dyM, 8);

    // 兩列同振幅反向波疊加形成駐波：
    // sin(ωt - kx) + sin(ωt + kx) = 2 sin(ωt) cos(kx)，節點在 kx = π/2 -> x = λ/4 = 0.5 m
    for (const t of [0, 0.13, 0.25, 0.67]) {
      const atNode = computeWaveSuperposition([rightWave, leftWave], 0.5, t);
      expect(atNode.displacementM).toBeCloseTo(0, 8);
    }
    // 腹點在 x = 0，t = 0.25 s (sin(π/2)=1) 應為 2 * 0.5 = 1.0 m
    const atAntinode = computeWaveSuperposition([rightWave, leftWave], 0, 0.25);
    expect(atAntinode.displacementM).toBeCloseTo(1.0, 8);
  });

  it('clamps Web Audio gain safely and samples oscilloscope cycles accurately', () => {
    const osc = sampleOscilloscopeAndSynth({
      frequencyHz: 440,
      amplitudeNormalized: 1,
      waveform: 'composite',
      timeSpanS: 0.01,
      sampleCount: 101,
    });
    expect(osc.state.kind).toBe('value');
    expect(osc.samples).toHaveLength(101);
    expect(osc.synth!.safeGain).toBeLessThanOrEqual(0.35);
  });
});

describe('waveEngine: 氣溫音速與回聲測距／原音重疊判定', () => {
  it('computes v = 331 + 0.6T and handles absolute zero boundary', () => {
    const t0 = computeAirSoundSpeed(0);
    const t15 = computeAirSoundSpeed(15);
    const t25 = computeAirSoundSpeed(25);

    expect(t0.kind === 'value' && t0.value).toBeCloseTo(331, 8);
    expect(t15.kind === 'value' && t15.value).toBeCloseTo(340, 8);
    expect(t25.kind === 'value' && t25.value).toBeCloseTo(346, 8);

    expect(computeAirSoundSpeed(-280).kind).toBe('invalid');
  });

  it('computes echo distance and detects original-echo overlap (< 17 m at 15°C)', () => {
    const distinct = computeEchoRanging({ tempC: 15, roundTripTimeS: 2.0 });
    expect(distinct.soundSpeedMps).toBeCloseTo(340, 8);
    expect(distinct.distanceM!).toBeCloseTo(340, 8);
    expect(distinct.minDistinctDistanceM!).toBeCloseTo(17, 8);
    expect(distinct.isOverlapping).toBe(false);

    const overlap = computeEchoRanging({ tempC: 15, distanceM: 12 });
    expect(overlap.roundTripTimeS!).toBeCloseTo(24 / 340, 8);
    expect(overlap.isOverlapping).toBe(true);

    // 距離為 0 屬於可觀察零值
    const zeroDist = computeEchoRanging({ tempC: 15, distanceM: 0 });
    expect(zeroDist.distanceState.kind).toBe('value');
    expect(zeroDist.roundTripTimeS).toBe(0);

    // 真空中無法傳播聲波
    const vacuum = computeEchoRanging({ medium: 'vacuum', distanceM: 50 });
    expect(vacuum.distanceState.kind).toBe('invalid');
  });
});

describe('waveEngine: 開管與閉管空氣柱共鳴頻率', () => {
  it('verifies open pipe (all harmonics nv/2L) vs closed pipe (odd harmonics mv/4L)', () => {
    const v = 340;
    const L = 0.5;

    const open1 = computeAirColumnResonance({ pipeType: 'open', lengthM: L, modeOrder: 1, soundSpeedMps: v });
    const open2 = computeAirColumnResonance({ pipeType: 'open', lengthM: L, modeOrder: 2, soundSpeedMps: v });
    const open3 = computeAirColumnResonance({ pipeType: 'open', lengthM: L, modeOrder: 3, soundSpeedMps: v });

    expect(open1.frequencyHz!).toBeCloseTo(340, 8);
    expect(open2.harmonicNumber).toBe(2);
    expect(open2.frequencyHz!).toBeCloseTo(680, 8);
    expect(open3.harmonicNumber).toBe(3);
    expect(open3.frequencyHz!).toBeCloseTo(1020, 8);
    // 開管兩端皆為腹點：n=1 有 1 節點、2 腹點
    expect(open1.nodePositionsM).toEqual([0.25]);
    expect(open1.antinodePositionsM).toEqual([0, 0.5]);

    const closed1 = computeAirColumnResonance({ pipeType: 'closed', lengthM: L, modeOrder: 1, soundSpeedMps: v });
    const closed2 = computeAirColumnResonance({ pipeType: 'closed', lengthM: L, modeOrder: 2, soundSpeedMps: v });
    const closed3 = computeAirColumnResonance({ pipeType: 'closed', lengthM: L, modeOrder: 3, soundSpeedMps: v });

    // 閉管基音頻率為同長開管的一半，且僅出現奇數倍諧波 (1, 3, 5)
    expect(closed1.harmonicNumber).toBe(1);
    expect(closed1.frequencyHz!).toBeCloseTo(170, 8);
    expect(closed2.harmonicNumber).toBe(3);
    expect(closed2.frequencyHz!).toBeCloseTo(510, 8);
    expect(closed3.harmonicNumber).toBe(5);
    expect(closed3.frequencyHz!).toBeCloseTo(850, 8);
    // 閉管 x=0 為節點、x=L 為腹點
    expect(closed1.nodePositionsM).toEqual([0]);
    expect(closed1.antinodePositionsM).toEqual([0.5]);

    // 水柱共鳴管反求波長長度 (340 Hz 音叉, v=340 -> λ=1 m, 閉管共鳴長度 0.25, 0.75, 1.25 m)
    const tubeLengths = computeResonantAirColumnLengths({
      pipeType: 'closed',
      frequencyHz: 340,
      soundSpeedMps: 340,
      maxModes: 3,
    });
    expect(tubeLengths.lengthsM).toEqual([0.25, 0.75, 1.25]);
  });

  it('rejects non-positive pipe length or non-integer modeOrder', () => {
    expect(computeAirColumnResonance({ pipeType: 'open', lengthM: 0 }).frequencyState.kind).toBe('invalid');
    expect(computeAirColumnResonance({ pipeType: 'closed', lengthM: 0.5, modeOrder: 1.5 }).frequencyState.kind).toBe('invalid');
  });
});

describe('waveEngine: 多質點追蹤、張力波速連動與波形音色／示波器格線', () => {
  it('tracks multiple medium particles in place across time without horizontal drift in transverse or longitudinal modes', () => {
    const baseParams = {
      waveType: 'transverse' as const,
      amplitudeM: 0.25,
      frequencyHz: 2,
      wavelengthM: 2,
      direction: 1 as const,
    };

    const fieldT0 = sampleWaveField(baseParams, {
      mediumLengthM: 6,
      particleCount: 13,
      tS: 0,
      trackedXM: 2.0,
    });
    const fieldT1 = sampleWaveField(baseParams, {
      mediumLengthM: 6,
      particleCount: 13,
      tS: 0.125,
      trackedXM: 2.0,
    });

    expect(fieldT0.state.kind).toBe('value');
    expect(fieldT0.particles).toHaveLength(13);
    expect(fieldT0.trackedParticle?.equilibriumX).toBeCloseTo(2.0, 8);
    expect(fieldT1.trackedParticle?.equilibriumX).toBeCloseTo(2.0, 8);
    // 橫波質點水平座標始終等於平衡位置 equilibriumX
    for (let i = 0; i < fieldT0.particles.length; i++) {
      expect(fieldT0.particles[i].xM).toBeCloseTo(fieldT0.particles[i].equilibriumX, 8);
      expect(fieldT1.particles[i].xM).toBeCloseTo(fieldT1.particles[i].equilibriumX, 8);
    }

    // 單一質點完整週期時間歷程之平均位移應為 0（僅原地往復，不隨波遷移）
    const series = sampleParticleTimeSeries(
      { ...baseParams, waveType: 'longitudinal' },
      2.0,
      { startTS: 0, durationS: 0.5, sampleCount: 201 },
    );
    expect(series.state.kind).toBe('value');
    expect(series.meanDisplacementM).toBeCloseTo(0, 2);
    expect(series.peakAmplitudeM).toBeCloseTo(0.25, 6);
  });

  it('links string tension, linear density, frequency, speed, period, and wavelength consistently', () => {
    // T = 3.2 N, μ = 0.2 kg/m -> v = sqrt(16) = 4 m/s; f = 2 Hz -> λ = 2 m, T_period = 0.5 s
    const base = solveStringWaveFromTension({
      tensionN: 3.2,
      linearDensityKgPerM: 0.2,
      frequencyHz: 2,
    });
    expect(base.speedState.kind).toBe('value');
    expect(base.speedMps).toBeCloseTo(4, 8);
    expect(base.wavelengthM).toBeCloseTo(2, 8);
    expect(base.periodS).toBeCloseTo(0.5, 8);

    // 保持張力不變、頻率加倍 -> 波長減半
    const doubledF = solveStringWaveFromTension({
      tensionN: 3.2,
      linearDensityKgPerM: 0.2,
      frequencyHz: 4,
    });
    expect(doubledF.speedMps).toBeCloseTo(base.speedMps, 8);
    expect(doubledF.wavelengthM).toBeCloseTo(base.wavelengthM / 2, 8);

    // 張力變為 4 倍 -> 波速變為 2 倍、波長變為 2 倍
    const quadrupledT = solveStringWaveFromTension({
      tensionN: 12.8,
      linearDensityKgPerM: 0.2,
      frequencyHz: 2,
    });
    expect(quadrupledT.speedMps).toBeCloseTo(8, 8);
    expect(quadrupledT.wavelengthM).toBeCloseTo(4, 8);

    // 張力為 0 時，波速為 0（有值），但無法建立行進波（條件不足暫停）
    const slack = solveStringWaveFromTension({
      tensionN: 0,
      linearDensityKgPerM: 0.2,
      frequencyHz: 2,
    });
    expect(slack.speedState.kind).toBe('value');
    expect(slack.speedMps).toBe(0);
    expect(slack.wavelengthState.kind).toBe('paused_condition');
  });

  it('models waveform harmonics, bounded waveforms, zero amplitude, and safe Web Audio gain', () => {
    const shapes = ['sine', 'triangle', 'square', 'sawtooth', 'composite'] as const;
    for (const waveform of shapes) {
      const profile = getWaveformTimbreProfile(waveform);
      expect(profile.harmonics[0].order).toBe(1);
      expect(profile.harmonics[0].relativeAmplitude).toBe(1);

      const osc = sampleOscilloscopeAndSynth({
        frequencyHz: 500,
        amplitudeNormalized: 0.8,
        waveform,
        timeSpanS: 0.01,
        sampleCount: 121,
      });
      expect(osc.state.kind).toBe('value');
      expect(osc.synth).not.toBeNull();
      expect(osc.synth!.safeGain).toBeGreaterThan(0);
      expect(osc.synth!.safeGain).toBeLessThanOrEqual(0.35);

      for (const pt of osc.samples) {
        expect(Math.abs(pt.value)).toBeLessThanOrEqual(0.8 + 1e-9);
      }

      // 任意相位之正規化波形皆須落在 [-1, 1]
      for (const phase of [0, 0.37, Math.PI / 2, Math.PI, 4.1, 2 * Math.PI - 1e-4]) {
        expect(Math.abs(evaluateWaveform(phase, waveform))).toBeLessThanOrEqual(1 + 1e-9);
      }
    }

    // 方波與複合音色具備高次泛音傅立葉係數
    const squareOsc = sampleOscilloscopeAndSynth({
      frequencyHz: 440,
      amplitudeNormalized: 1,
      waveform: 'square',
      timeSpanS: 0.005,
      sampleCount: 64,
    });
    expect(squareOsc.synth!.periodicWaveImag[3]).toBeCloseTo(4 / (3 * Math.PI), 6);
    expect(squareOsc.synth!.periodicWaveImag[2]).toBe(0);

    // 振幅為 0 屬合法可觀察零值，安全增益為 0
    const silent = sampleOscilloscopeAndSynth({
      frequencyHz: 440,
      amplitudeNormalized: 0,
      waveform: 'sine',
      timeSpanS: 0.01,
      sampleCount: 21,
    });
    expect(silent.state.kind).toBe('value');
    expect(silent.synth!.safeGain).toBe(0);
    expect(silent.samples.every((p) => p.value === 0)).toBe(true);
  });

  it('computes oscilloscope grid metrics and compares pitch, loudness, and timbre accurately', () => {
    const grid = computeOscilloscopeGridMetrics({
      frequencyHz: 500,
      amplitudeNormalized: 0.75,
      timePerDivMs: 1.0,
      amplitudePerDiv: 0.25,
      horizontalDivs: 10,
      verticalDivs: 8,
    });
    expect(grid.state.kind).toBe('value');
    expect(grid.periodMs).toBeCloseTo(2.0, 8);
    expect(grid.periodDivs).toBeCloseTo(2.0, 8);
    expect(grid.visibleCycles).toBeCloseTo(5.0, 8);
    expect(grid.peakDivs).toBeCloseTo(3.0, 8);
    expect(grid.peakToPeakDivs).toBeCloseTo(6.0, 8);

    // 響度變大但音調與音色不變
    const louderOnly = compareWaveSounds(
      { frequencyHz: 440, amplitudeNormalized: 0.4, waveform: 'sine' },
      { frequencyHz: 440, amplitudeNormalized: 0.85, waveform: 'sine' },
    );
    expect(louderOnly.pitchRelation).toBe('same');
    expect(louderOnly.loudnessRelation).toBe('louder');
    expect(louderOnly.timbreRelation).toBe('same');

    // 音調變高、響度相同、音色改變
    const pitchAndTimbre = compareWaveSounds(
      { frequencyHz: 440, amplitudeNormalized: 0.5, waveform: 'sine' },
      { frequencyHz: 880, amplitudeNormalized: 0.5, waveform: 'composite' },
    );
    expect(pitchAndTimbre.pitchRelation).toBe('higher');
    expect(pitchAndTimbre.loudnessRelation).toBe('same');
    expect(pitchAndTimbre.timbreRelation).toBe('different');
    expect(pitchAndTimbre.frequencyRatio).toBeCloseTo(2, 8);
  });

  it('simulates discrete string wave reflection (fixed inverted, loose upright, none absorbed), tension speed, and damping', () => {
    // 1. 張力等級對應波速嚴格遞增
    const vLow = getStringWaveSpeedCmPerS('low');
    const vMed = getStringWaveSpeedCmPerS('medium');
    const vHigh = getStringWaveSpeedCmPerS('high');
    expect(vLow).toBeLessThan(vMed);
    expect(vMed).toBeLessThan(vHigh);

    const runPulseScenario = (
      endBoundary: 'fixed' | 'loose' | 'none',
      dampingRatio = 0,
      durationS = 1.9,
    ) => {
      const cfg: StringWaveConfig = {
        driveMode: 'pulse',
        endBoundary,
        tensionLevel: 'high', // 6.25 cm/s -> 7.5 cm 單程約 1.2 s
        dampingRatio,
        amplitudeCm: 1.0,
        frequencyHz: 1.5,
        pulseWidthS: 0.4,
        manualYCm: 0,
      };
      let st = triggerStringWavePulse(
        createInitialStringWaveState(STRING_WAVE_BEAD_COUNT, STRING_WAVE_LENGTH_CM),
        1.0,
        0.4,
      );
      const dt = 0.02;
      const steps = Math.round(durationS / dt);
      for (let s = 0; s < steps; s++) {
        st = stepStringWave(st, cfg, dt);
      }
      return { state: st, metrics: computeStringWaveMetrics(st, cfg) };
    };

    // 2. 固定端：末端位移恆為 0，且反射後產生明顯負向（倒立）波谷
    const fixedAfter = runPulseScenario('fixed', 0, 1.9);
    expect(fixedAfter.state.yCm[STRING_WAVE_BEAD_COUNT - 1]).toBe(0);
    const minFixed = Math.min(...fixedAfter.state.yCm);
    const maxFixed = Math.max(...fixedAfter.state.yCm);
    expect(minFixed).toBeLessThan(-0.7);
    expect(maxFixed).toBeLessThan(0.15);

    // 3. 自由端：末端可自由上下移動，反射後保持正向（正立）波峰
    const looseAfter = runPulseScenario('loose', 0, 1.9);
    const minLoose = Math.min(...looseAfter.state.yCm);
    const maxLoose = Math.max(...looseAfter.state.yCm);
    expect(maxLoose).toBeGreaterThan(0.7);
    expect(minLoose).toBeGreaterThan(-0.15);

    // 4. 無端點（Mur 吸收邊界）：波穿出右端後幾乎無反射殘留
    const noneAfter = runPulseScenario('none', 0, 2.2);
    expect(noneAfter.metrics.maxDisplacementCm).toBeLessThan(0.12);

    // 5. 阻尼效應：阻尼越高，同等時間後最大位移顯著衰減
    const undamped = runPulseScenario('fixed', 0, 1.5);
    const damped = runPulseScenario('fixed', 0.6, 1.5);
    expect(damped.metrics.maxDisplacementCm).toBeLessThan(
      undamped.metrics.maxDisplacementCm * 0.4,
    );

    // 6. 五種物理狀態：脈衝與手動模式波長為 unmodeled，振盪模式 f>0 為 value，f=0 為 paused_condition
    const baseState = createInitialStringWaveState();
    const oscMetrics = computeStringWaveMetrics(baseState, {
      driveMode: 'oscillate',
      endBoundary: 'fixed',
      tensionLevel: 'high',
      dampingRatio: 0,
      amplitudeCm: 0.75,
      frequencyHz: 1.25,
      pulseWidthS: 0.5,
      manualYCm: 0,
    });
    expect(oscMetrics.wavelengthCmState.kind).toBe('value');
    if (oscMetrics.wavelengthCmState.kind === 'value') {
      expect(oscMetrics.wavelengthCmState.value).toBeCloseTo(6.25 / 1.25, 6);
    }

    const pulseMetrics = computeStringWaveMetrics(baseState, {
      driveMode: 'pulse',
      endBoundary: 'fixed',
      tensionLevel: 'high',
      dampingRatio: 0,
      amplitudeCm: 0.75,
      frequencyHz: 1.25,
      pulseWidthS: 0.5,
      manualYCm: 0,
    });
    expect(pulseMetrics.wavelengthCmState.kind).toBe('unmodeled');

    const zeroFreqMetrics = computeStringWaveMetrics(baseState, {
      driveMode: 'oscillate',
      endBoundary: 'fixed',
      tensionLevel: 'high',
      dampingRatio: 0,
      amplitudeCm: 0.75,
      frequencyHz: 0,
      pulseWidthS: 0.5,
      manualYCm: 0,
    });
    expect(zeroFreqMetrics.wavelengthCmState.kind).toBe('paused_condition');
  });

  it('remains numerically stable under variable frame dt jitter, slow-mo/normal switches, and live tension/boundary changes', () => {
    const baseCfg: StringWaveConfig = {
      driveMode: 'oscillate',
      endBoundary: 'fixed',
      tensionLevel: 'high',
      dampingRatio: 0.15,
      amplitudeCm: 0.75,
      frequencyHz: 1.5,
      pulseWidthS: 0.5,
      manualYCm: 0,
    };

    // 1. 60fps 幀率抖動（跨越 17ms 邊界）加上 0.25x 慢速與掉幀 33ms，連續模擬 600 幀不得發散或產生 NaN
    const jitterDts = [0.016, 0.018, 0.0165, 0.0175, 0.004, 0.033];
    let oscState = createInitialStringWaveState();
    for (let f = 0; f < 600; f++) {
      oscState = stepStringWave(oscState, baseCfg, jitterDts[f % jitterDts.length]);
    }
    expect(oscState.yCm.every((y) => Number.isFinite(y))).toBe(true);
    expect(Math.max(...oscState.yCm.map(Math.abs))).toBeLessThan(3.0);

    // 2. 無阻尼脈衝於可變幀率抖動下往返反射 600 幀，振幅須保持能量有界（不超過原始脈衝太多）
    let pulseState = triggerStringWavePulse(createInitialStringWaveState(), 1.0, 0.5);
    const pulseCfg: StringWaveConfig = { ...baseCfg, driveMode: 'pulse', dampingRatio: 0 };
    for (let f = 0; f < 600; f++) {
      pulseState = stepStringWave(pulseState, pulseCfg, jitterDts[f % jitterDts.length]);
    }
    expect(pulseState.yCm.every((y) => Number.isFinite(y))).toBe(true);
    expect(Math.max(...pulseState.yCm.map(Math.abs))).toBeLessThan(1.3);

    // 3. 模擬途中頻繁切換張力 (high/medium/low) 與右端邊界 (fixed/loose/none)，全程保持穩定有限
    const tensions = ['high', 'low', 'medium'] as const;
    const boundaries = ['fixed', 'loose', 'none'] as const;
    let switchState = createInitialStringWaveState();
    for (let f = 0; f < 360; f++) {
      const cfg: StringWaveConfig = {
        ...baseCfg,
        dampingRatio: 0.05,
        tensionLevel: tensions[Math.floor(f / 20) % tensions.length],
        endBoundary: boundaries[Math.floor(f / 30) % boundaries.length],
      };
      switchState = stepStringWave(switchState, cfg, jitterDts[f % jitterDts.length]);
    }
    expect(switchState.yCm.every((y) => Number.isFinite(y))).toBe(true);
    expect(Math.max(...switchState.yCm.map(Math.abs))).toBeLessThan(3.5);

    // 4. 幀率無關性：同樣模擬 1.0 秒，固定 dt=0.02 與可變 dt 序列結果一致
    let uniformState = triggerStringWavePulse(createInitialStringWaveState(), 1.0, 0.4);
    for (let i = 0; i < 50; i++) {
      uniformState = stepStringWave(uniformState, pulseCfg, 0.02);
    }
    let variableState = triggerStringWavePulse(createInitialStringWaveState(), 1.0, 0.4);
    const variableDts = [0.016, 0.018, 0.012, 0.024, 0.03]; // sum = 0.10 s
    for (let cycle = 0; cycle < 10; cycle++) {
      for (const dt of variableDts) {
        variableState = stepStringWave(variableState, pulseCfg, dt);
      }
    }
    for (let i = 0; i < uniformState.beadCount; i++) {
      expect(variableState.yCm[i]).toBeCloseTo(uniformState.yCm[i], 10);
    }
  });
});
