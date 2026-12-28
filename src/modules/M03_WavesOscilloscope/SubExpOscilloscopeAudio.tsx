import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  ClipboardPlus,
  Eye,
  EyeOff,
  Radio,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  compareWaveSounds,
  computeOscilloscopeGridMetrics,
  getWaveformTimbreProfile,
  sampleOscilloscopeAndSynth,
  type WaveformShape,
} from '../../engines/waveEngine';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';

export type OscilloscopeWaveformOption = Extract<
  WaveformShape,
  'sine' | 'triangle' | 'square' | 'composite'
>;

export interface SubExpOscilloscopeObservation {
  frequencyHz: number;
  amplitudeNormalized: number;
  waveform: OscilloscopeWaveformOption;
  periodMs: number;
  periodDivs: number;
  timePerDivMs: number;
  safeGain: number;
  isSoundActive: boolean;
  isMuted: boolean;
}

export interface SubExpOscilloscopeAudioProps {
  playIntent?: PlayIntentState;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpOscilloscopeObservation) => void;
}

const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);
const TIMEBASE_OPTIONS_MS = [0.5, 1.0, 2.0] as const;
const PRESET_FREQUENCIES_HZ = [256, 440, 512, 880] as const;

const WAVEFORM_BUTTONS: readonly {
  id: OscilloscopeWaveformOption;
  label: string;
  hint: string;
}[] = [
  { id: 'sine', label: '正弦波', hint: '音叉純音' },
  { id: 'triangle', label: '三角波', hint: '柔和泛音' },
  { id: 'square', label: '方波', hint: '奇次泛音' },
  { id: 'composite', label: '複合音色', hint: '1f＋2f＋3f' },
] as const;

interface ReferenceSnapshot {
  frequencyHz: number;
  amplitudeNormalized: number;
  waveform: OscilloscopeWaveformOption;
}

interface AudioNodesHandle {
  ctx: AudioContext;
  oscillator: OscillatorNode;
  gainNode: GainNode;
  analyser: AnalyserNode;
}

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function applyWaveformToOscillator(
  ctx: AudioContext,
  osc: OscillatorNode,
  waveform: OscilloscopeWaveformOption,
  real: number[],
  imag: number[],
) {
  if (waveform === 'composite') {
    const periodic = ctx.createPeriodicWave(
      new Float32Array(real),
      new Float32Array(imag),
      { disableNormalization: true },
    );
    osc.setPeriodicWave(periodic);
  } else {
    osc.type = waveform;
  }
}

export function SubExpOscilloscopeAudio({
  playIntent = DEFAULT_PLAY_INTENT,
  onRecordDataPoint,
  onObservationChange,
}: SubExpOscilloscopeAudioProps) {
  const [waveform, setWaveform] = useState<OscilloscopeWaveformOption>('sine');
  const [frequencyHz, setFrequencyHz] = useState<number>(440);
  const [amplitudeNormalized, setAmplitudeNormalized] = useState<number>(0.5);
  const [timePerDivMs, setTimePerDivMs] = useState<number>(1.0);
  const [showGridCursors, setShowGridCursors] = useState<boolean>(true);
  const [referenceWave, setReferenceWave] = useState<ReferenceSnapshot | null>(null);
  const [phaseOffsetRad, setPhaseOffsetRad] = useState<number>(0);

  // Web Audio 狀態：必須由使用者明確點擊按鈕啟動，預設靜音安全待機
  const [isSoundActive, setIsSoundActive] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [audioStatusNote, setAudioStatusNote] = useState<string>(
    '音量保護已開啟 · 點擊「開啟音叉發聲」試聽',
  );
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);

  const audioNodesRef = useRef<AudioNodesHandle | null>(null);
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 720,
    height: 250,
  });

  const prevStepCounterRef = useRef<number>(playIntent.stepCounter);
  const prevResetCounterRef = useRef<number>(playIntent.resetCounter);

  const stopAudioEngine = useCallback(() => {
    const handle = audioNodesRef.current;
    audioNodesRef.current = null;
    if (!handle) {
      setIsSoundActive(false);
      return;
    }
    try {
      const now = handle.ctx.currentTime;
      handle.gainNode.gain.cancelScheduledValues(now);
      handle.gainNode.gain.setTargetAtTime(0, now, 0.01);
      handle.oscillator.stop(now + 0.04);
      handle.oscillator.disconnect();
    } catch {
      // 忽略已停止節點之清理例外
    }
    handle.ctx.close().catch(() => {});
    setIsSoundActive(false);
  }, []);

  // 卸載時確保完整釋放 Web Audio 資源
  useEffect(() => {
    return () => {
      stopAudioEngine();
    };
  }, [stopAudioEngine]);

  // 監聽外部 playIntent 單步與重設訊號
  useEffect(() => {
    if (playIntent.stepCounter > prevStepCounterRef.current) {
      const delta = playIntent.stepCounter - prevStepCounterRef.current;
      prevStepCounterRef.current = playIntent.stepCounter;
      setPhaseOffsetRad((prev) => (prev + 0.45 * playIntent.speed * delta) % (Math.PI * 2));
    } else {
      prevStepCounterRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed]);

  useEffect(() => {
    if (playIntent.resetCounter > prevResetCounterRef.current) {
      prevResetCounterRef.current = playIntent.resetCounter;
      setPhaseOffsetRad(0);
      setReferenceWave(null);
      setRecordedNotice(null);
      stopAudioEngine();
      setAudioStatusNote('已重設 · 音量保護已開啟 · 點擊「開啟音叉發聲」試聽');
    } else {
      prevResetCounterRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter, stopAudioEngine]);

  // 當播放狀態開啟時，示波器波形與音叉視覺進行平順相位掃描（預設暫停則固定觸發穩定波形）
  useEffect(() => {
    if (!playIntent.isPlaying) {
      return;
    }
    let rafId = 0;
    let lastTs: number | null = null;

    const tick = (ts: number) => {
      if (lastTs !== null) {
        const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
        setPhaseOffsetRad((prev) => (prev + dt * playIntent.speed * 5.2) % (Math.PI * 2));
      }
      lastTs = ts;
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [playIntent.isPlaying, playIntent.speed]);

  // 監測示波器螢幕大小
  useEffect(() => {
    const container = canvasContainerRef.current;
    if (!container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // 純物理示波器格線與波形取樣
  const gridMetrics = useMemo(
    () =>
      computeOscilloscopeGridMetrics({
        frequencyHz,
        amplitudeNormalized,
        timePerDivMs,
        amplitudePerDiv: 0.25,
        horizontalDivs: 10,
        verticalDivs: 8,
      }),
    [frequencyHz, amplitudeNormalized, timePerDivMs],
  );

  const oscData = useMemo(
    () =>
      sampleOscilloscopeAndSynth({
        frequencyHz,
        amplitudeNormalized,
        waveform,
        timeSpanS: gridMetrics.totalSpanS,
        sampleCount: 361,
        phaseOffsetRad,
      }),
    [frequencyHz, amplitudeNormalized, waveform, gridMetrics.totalSpanS, phaseOffsetRad],
  );

  const referenceOscData = useMemo(() => {
    if (!referenceWave) return null;
    return sampleOscilloscopeAndSynth({
      frequencyHz: referenceWave.frequencyHz,
      amplitudeNormalized: referenceWave.amplitudeNormalized,
      waveform: referenceWave.waveform,
      timeSpanS: gridMetrics.totalSpanS,
      sampleCount: 361,
      phaseOffsetRad: 0,
    });
  }, [referenceWave, gridMetrics.totalSpanS]);

  const soundComparison = useMemo(() => {
    if (!referenceWave) return null;
    return compareWaveSounds(referenceWave, {
      frequencyHz,
      amplitudeNormalized,
      waveform,
    });
  }, [referenceWave, frequencyHz, amplitudeNormalized, waveform]);

  const timbreProfile = useMemo(() => getWaveformTimbreProfile(waveform), [waveform]);
  const safeGain = oscData.synth?.safeGain ?? 0;

  // 即時同步參數至已啟動的 Web Audio 音叉合成器
  useEffect(() => {
    const handle = audioNodesRef.current;
    if (!handle || !oscData.synth) return;

    try {
      const now = handle.ctx.currentTime;
      handle.oscillator.frequency.setTargetAtTime(frequencyHz, now, 0.015);
      applyWaveformToOscillator(
        handle.ctx,
        handle.oscillator,
        waveform,
        oscData.synth.periodicWaveReal,
        oscData.synth.periodicWaveImag,
      );
      const targetGain = isMuted ? 0 : Math.min(0.35, oscData.synth.safeGain);
      handle.gainNode.gain.setTargetAtTime(targetGain, now, 0.02);
    } catch {
      // 忽略瀏覽器音訊節點更新例外
    }
  }, [frequencyHz, waveform, isMuted, oscData.synth]);

  // 回報觀察值（供 T11 任務判定串接）
  useEffect(() => {
    if (!onObservationChange || gridMetrics.state.kind !== 'value') return;
    onObservationChange({
      frequencyHz,
      amplitudeNormalized,
      waveform,
      periodMs: gridMetrics.periodMs,
      periodDivs: gridMetrics.periodDivs,
      timePerDivMs,
      safeGain,
      isSoundActive,
      isMuted,
    });
  }, [
    onObservationChange,
    frequencyHz,
    amplitudeNormalized,
    waveform,
    gridMetrics,
    timePerDivMs,
    safeGain,
    isSoundActive,
    isMuted,
  ]);

  // 使用者點擊按鈕才建立並啟動 AudioContext（遵守瀏覽器自動播放政策與安全音量上限）
  const handleToggleSound = async () => {
    if (isSoundActive) {
      stopAudioEngine();
      setAudioStatusNote('音叉已停止發聲');
      return;
    }

    const AudioCtxCtor = getAudioContextConstructor();
    if (!AudioCtxCtor) {
      setAudioStatusNote('目前瀏覽器環境不支援 Web Audio API（僅顯示示波器波形）');
      return;
    }

    try {
      const ctx = new AudioCtxCtor();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();
      const compressor = ctx.createDynamicsCompressor();
      const analyser = ctx.createAnalyser();

      compressor.threshold.value = -10;
      compressor.knee.value = 12;
      compressor.ratio.value = 8;
      analyser.fftSize = 256;

      oscillator.frequency.value = frequencyHz;
      if (oscData.synth) {
        applyWaveformToOscillator(
          ctx,
          oscillator,
          waveform,
          oscData.synth.periodicWaveReal,
          oscData.synth.periodicWaveImag,
        );
      }

      const initialSafeGain = isMuted ? 0 : Math.min(0.35, safeGain);
      gainNode.gain.setValueAtTime(0, ctx.currentTime);
      gainNode.gain.setTargetAtTime(initialSafeGain, ctx.currentTime, 0.02);

      oscillator.connect(gainNode);
      gainNode.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(ctx.destination);

      oscillator.start();
      audioNodesRef.current = { ctx, oscillator, gainNode, analyser };
      setIsSoundActive(true);
      setAudioStatusNote(
        isMuted
          ? '音訊已啟動但目前為靜音狀態'
          : `音叉發聲中（安全音量上限 ≤ 35%，目前 ${(initialSafeGain * 100).toFixed(0)}%）`,
      );
    } catch {
      stopAudioEngine();
      setAudioStatusNote('無法啟動音訊裝置，仍可透過深色示波器螢幕完整觀察波形');
    }
  };

  // 深色高對比示波器 Canvas 繪製（物理暗底畫布例外）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const { width, height } = canvasSize;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pad = { left: 46, right: 20, top: 24, bottom: 28 };
    const plotW = Math.max(80, width - pad.left - pad.right);
    const plotH = Math.max(80, height - pad.top - pad.bottom);
    const midY = pad.top + plotH / 2;

    // 深色示波器底色
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, width, height);

    // 10×8 示波器格線（高對比青綠色螢光刻度）
    const hDivs = gridMetrics.horizontalDivs;
    const vDivs = gridMetrics.verticalDivs;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= hDivs; i++) {
      const gx = pad.left + (i / hDivs) * plotW;
      ctx.beginPath();
      ctx.moveTo(gx, pad.top);
      ctx.lineTo(gx, pad.top + plotH);
      ctx.stroke();
    }
    for (let j = 0; j <= vDivs; j++) {
      const gy = pad.top + (j / vDivs) * plotH;
      ctx.beginPath();
      ctx.moveTo(pad.left, gy);
      ctx.lineTo(pad.left + plotW, gy);
      ctx.stroke();
    }

    // 中心十字軸與次刻度
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(pad.left, midY);
    ctx.lineTo(pad.left + plotW, midY);
    ctx.moveTo(pad.left + plotW / 2, pad.top);
    ctx.lineTo(pad.left + plotW / 2, pad.top + plotH);
    ctx.stroke();

    // X 軸時間刻度文字 (ms)
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
    ctx.textBaseline = 'top';
    for (let i = 0; i <= hDivs; i += 2) {
      const gx = pad.left + (i / hDivs) * plotW;
      const msVal = i * timePerDivMs;
      ctx.textAlign = i === hDivs ? 'right' : i === 0 ? 'left' : 'center';
      const labelX = i === hDivs ? gx - 4 : gx;
      ctx.fillText(`${msVal.toFixed(1)} ms`, labelX, pad.top + plotH + 7);
    }

    // Y 軸相對振幅刻度
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('+1.0', pad.left - 6, pad.top + 4);
    ctx.fillText('0', pad.left - 6, midY);
    ctx.fillText('-1.0', pad.left - 6, pad.top + plotH - 4);

    const valToY = (v: number) => midY - v * (plotH * 0.44);
    const tToX = (tS: number) => pad.left + (tS / gridMetrics.totalSpanS) * plotW;

    // 若已鎖定參考對照波，先以琥珀色虛線繪製
    if (referenceOscData && referenceOscData.samples.length > 1) {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      referenceOscData.samples.forEach((pt, idx) => {
        const px = tToX(pt.tS);
        const py = valToY(pt.value);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 即時示波器螢光綠主波形
    if (oscData.samples.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#34d399';
      ctx.shadowColor = 'rgba(52, 211, 153, 0.55)';
      ctx.shadowBlur = 8;
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      oscData.samples.forEach((pt, idx) => {
        const px = tToX(pt.tS);
        const py = valToY(pt.value);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 週期 T 與振幅量測導引線（協助讀出格數計算週期）
    if (showGridCursors && gridMetrics.state.kind === 'value') {
      const onePeriodS = gridMetrics.periodMs / 1000;
      if (onePeriodS <= gridMetrics.totalSpanS) {
        const x0 = pad.left;
        const x1 = tToX(onePeriodS);
        const markerY = pad.top + 14;
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x0, markerY);
        ctx.lineTo(x1, markerY);
        ctx.moveTo(x0, markerY - 5);
        ctx.lineTo(x0, markerY + 5);
        ctx.moveTo(x1, markerY - 5);
        ctx.lineTo(x1, markerY + 5);
        ctx.stroke();

        const label = `T = ${gridMetrics.periodMs.toFixed(2)} ms (${gridMetrics.periodDivs.toFixed(2)} 格)`;
        ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
        const tw = ctx.measureText(label).width;
        const boxX = Math.min(pad.left + plotW - tw - 16, Math.max(pad.left + 4, (x0 + x1) / 2 - (tw + 12) / 2));
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(boxX, markerY + 6, tw + 12, 19, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#e0f2fe';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, boxX + 6, markerY + 15.5);
        ctx.restore();
      }

      if (amplitudeNormalized > 0) {
        const ampY = valToY(amplitudeNormalized);
        const refX = pad.left + plotW - 14;
        ctx.save();
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(refX, midY);
        ctx.lineTo(refX, ampY);
        ctx.moveTo(refX - 4, midY);
        ctx.lineTo(refX + 4, midY);
        ctx.moveTo(refX - 4, ampY);
        ctx.lineTo(refX + 4, ampY);
        ctx.stroke();
        ctx.restore();
      }
    }
  }, [
    canvasSize,
    oscData,
    referenceOscData,
    gridMetrics,
    timePerDivMs,
    showGridCursors,
    amplitudeNormalized,
  ]);

  const handleToggleReference = () => {
    if (referenceWave) {
      setReferenceWave(null);
    } else {
      setReferenceWave({
        frequencyHz,
        amplitudeNormalized,
        waveform,
      });
    }
  };

  const handleRecordOscilloscope = () => {
    if (!onRecordDataPoint || gridMetrics.state.kind !== 'value') return;
    const point: DataPoint = {
      id: `m03-osc-${Date.now()}`,
      t: Number(frequencyHz.toFixed(0)),
      series: {
        frequency_Hz: physicalValue(frequencyHz, { unit: 'Hz', precision: 0 }),
        period_ms: physicalValue(gridMetrics.periodMs, { unit: 'ms', precision: 2 }),
        amplitude_pct: physicalValue(amplitudeNormalized * 100, { unit: '%', precision: 0 }),
      },
      note: `${timbreProfile.labelZh}`,
    };
    onRecordDataPoint(point);
    setRecordedNotice(
      `已記錄波形：${frequencyHz} Hz / ${Math.round(amplitudeNormalized * 100)}% (${timbreProfile.labelZh})`,
    );
  };

  const periodText = formatPhysicalState(gridMetrics.state).text;
  const reflectionUnmodeled = formatPhysicalState(
    physicalUnmodeled('示波器直接量測音源波形，不計空間吸音與反射'),
  );

  // 音叉視覺振動振幅（僅供畫面提示音叉發聲或模擬運行）
  const forkVisualActive = (isSoundActive && !isMuted) || playIntent.isPlaying;
  const forkOffsetPx = forkVisualActive
    ? Math.sin(phaseOffsetRad * 3) * (amplitudeNormalized * 3.5)
    : 0;

  return (
    <div
      data-testid="m03-sub2-root"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden text-slate-900"
    >
      {/* 音叉發聲控制與 Web Audio 安全音量列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-300 bg-white px-2 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {/* 動態音叉示意 SVG */}
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50"
            aria-hidden="true"
          >
            <svg viewBox="0 0 40 40" className="h-9 w-9">
              <line x1="20" y1="24" x2="20" y2="36" stroke="#334155" strokeWidth="3" strokeLinecap="round" />
              <path
                d={`M ${13 - forkOffsetPx} 7 L ${13 - forkOffsetPx} 18 Q 13 24 20 24 Q 27 24 ${27 + forkOffsetPx} 18 L ${27 + forkOffsetPx} 7`}
                fill="none"
                stroke={isSoundActive && !isMuted ? '#0f766e' : '#334155'}
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              {isSoundActive && !isMuted && amplitudeNormalized > 0 ? (
                <>
                  <path d="M 7 11 Q 4 15 7 19" fill="none" stroke="#14b8a6" strokeWidth="1.6" />
                  <path d="M 33 11 Q 36 15 33 19" fill="none" stroke="#14b8a6" strokeWidth="1.6" />
                </>
              ) : null}
            </svg>
          </div>

          <button
            type="button"
            data-testid="audio-unlock-toggle"
            aria-pressed={isSoundActive}
            onClick={handleToggleSound}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              isSoundActive
                ? 'bg-teal-700 text-white hover:bg-teal-800'
                : 'border border-teal-700 bg-teal-50 text-teal-950 hover:bg-teal-100'
            }`}
          >
            <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isSoundActive ? '停止音叉發聲' : '點擊開啟音叉發聲'}</span>
          </button>

          <button
            type="button"
            data-testid="audio-mute-toggle"
            aria-pressed={isMuted}
            onClick={() => setIsMuted((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
              isMuted
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            {isMuted ? (
              <>
                <VolumeX className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
                <span>靜音中</span>
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                <span>聲音開啟</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            data-testid="audio-status-note"
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700"
          >
            {audioStatusNote}
          </span>
          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="osc-record-point"
              onClick={handleRecordOscilloscope}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <ClipboardPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>記錄波形</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 100% 滿寬巨幅深色示波器主螢幕 + 精簡底部音調響度音色列 */}
      <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
        <div
          data-testid="oscilloscope-screen"
          data-canvas-theme="dark-exception"
          className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border-2 border-slate-800 bg-slate-950 text-slate-100 shadow-md"
        >
          {/* 示波器頂部精簡儀表列 */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 bg-slate-900/90 px-2.5 py-1">
            <div className="flex flex-wrap items-center gap-3 font-mono">
              <span
                data-testid="osc-frequency-readout"
                className="text-base font-extrabold text-emerald-300 tabular-nums sm:text-xl"
              >
                {frequencyHz} Hz
              </span>
              <span className="text-base font-extrabold text-sky-300 tabular-nums sm:text-lg">
                T = {periodText}
              </span>
              <span
                data-testid="osc-amplitude-readout"
                className="text-base font-extrabold text-purple-300 tabular-nums sm:text-lg"
              >
                A = {Math.round(amplitudeNormalized * 100)}%
              </span>
              {soundComparison ? (
                <span
                  data-testid="osc-sound-comparison"
                  className="rounded-lg border border-amber-400/60 bg-amber-950/70 px-2.5 py-0.5 font-sans text-xs font-bold text-amber-200 sm:text-sm"
                >
                  {soundComparison.summaryZh}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <div
                role="group"
                aria-label="示波器時間基準切換"
                className="inline-flex items-center gap-0.5 rounded-xl border border-slate-700 bg-slate-950 p-0.5"
              >
                {TIMEBASE_OPTIONS_MS.map((msPerDiv) => {
                  const active = timePerDivMs === msPerDiv;
                  return (
                    <button
                      key={msPerDiv}
                      type="button"
                      data-testid={`osc-timebase-${msPerDiv}`}
                      aria-pressed={active}
                      onClick={() => setTimePerDivMs(msPerDiv)}
                      className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 font-mono text-xs font-bold transition-colors ${
                        active ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {msPerDiv.toFixed(1)}ms
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                data-testid="osc-cursor-toggle"
                aria-pressed={showGridCursors}
                onClick={() => setShowGridCursors((prev) => !prev)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                  showGridCursors
                    ? 'border-sky-500 bg-sky-950/70 text-sky-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {showGridCursors ? <Eye className="h-3.5 w-3.5" aria-hidden="true" /> : <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>游標</span>
              </button>

              <button
                type="button"
                data-testid="osc-reference-toggle"
                aria-pressed={referenceWave !== null}
                onClick={handleToggleReference}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                  referenceWave
                    ? 'border-amber-400 bg-amber-950/70 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                }`}
              >
                {referenceWave ? (
                  <>
                    <BookmarkCheck className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                    <span>清除參考</span>
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                    <span>鎖定參考</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 巨幅深色示波器 Canvas */}
          <div ref={canvasContainerRef} className="relative flex-1 min-h-[240px] w-full">
            <canvas
              ref={canvasRef}
              data-testid="oscilloscope-canvas"
              aria-label="深色高對比聲波示波器螢幕"
              className="block h-full w-full"
            />
          </div>
        </div>

        {/* 底部精簡控制列：音調＋響度＋波形音色 */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_FREQUENCIES_HZ.map((presetHz) => (
              <button
                key={presetHz}
                type="button"
                data-testid={`osc-preset-${presetHz}`}
                aria-pressed={frequencyHz === presetHz}
                onClick={() => setFrequencyHz(presetHz)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 font-mono text-xs font-bold ${
                  frequencyHz === presetHz
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                {presetHz}Hz
              </button>
            ))}

            <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5">
              {WAVEFORM_BUTTONS.map((btn) => {
                const active = waveform === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    data-testid={`osc-waveform-${btn.id}`}
                    aria-pressed={active}
                    onClick={() => setWaveform(btn.id)}
                    className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold ${
                      active ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
            <label className="flex min-h-[44px] min-w-[140px] flex-1 max-w-[220px] items-center gap-2 text-xs font-bold text-slate-800">
              <span className="shrink-0 text-teal-800">頻率</span>
              <input
                type="range"
                data-testid="osc-frequency-slider"
                min={200}
                max={1200}
                step={1}
                value={frequencyHz}
                onChange={(e) => setFrequencyHz(Number(e.target.value))}
                className="h-11 min-w-0 flex-1 cursor-pointer accent-teal-700 touch-none"
              />
            </label>

            <label className="flex min-h-[44px] min-w-[130px] flex-1 max-w-[200px] items-center gap-2 text-xs font-bold text-slate-800">
              <span className="shrink-0 text-purple-800">振幅</span>
              <input
                type="range"
                data-testid="osc-amplitude-slider"
                min={0}
                max={1}
                step={0.05}
                value={amplitudeNormalized}
                onChange={(e) => setAmplitudeNormalized(Number(e.target.value))}
                className="h-11 min-w-0 flex-1 cursor-pointer accent-purple-700 touch-none"
              />
            </label>
          </div>
        </div>
        <span className="sr-only">
          {gridMetrics.peakToPeakDivs} {timbreProfile.labelZh} {reflectionUnmodeled.text} {recordedNotice}
        </span>
      </div>
    </div>
  );
}
