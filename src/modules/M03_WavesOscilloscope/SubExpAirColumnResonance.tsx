import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ClipboardPlus,
  Cylinder,
  Droplets,
  Thermometer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  computeAirColumnResonance,
  computeAirSoundSpeed,
  computeResonantAirColumnLengths,
  type PipeType,
} from '../../engines/waveEngine';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';

export interface SubExpAirColumnResonanceObservation {
  pipeType: PipeType;
  airColumnCm: number;
  waterLevelCm: number;
  modeOrder: number;
  harmonicNumber: number | null;
  frequencyHz: number | null;
  wavelengthM: number | null;
  tempC: number;
  soundSpeedMps: number | null;
}

export interface SubExpAirColumnResonanceProps {
  playIntent?: PlayIntentState;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpAirColumnResonanceObservation) => void;
}

const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);
const TOTAL_TUBE_HEIGHT_CM = 90;
const MIN_AIR_COLUMN_CM = 15;
const MAX_AIR_COLUMN_CM = 85;
const SAFE_MAX_GAIN = 0.28;

const WATER_CUP_PRESETS = [
  { id: 'low', label: '低水位（75 cm 空氣柱）', airCm: 75 },
  { id: 'mid', label: '中水位（50 cm 空氣柱）', airCm: 50 },
  { id: 'high', label: '高水位（30 cm 空氣柱）', airCm: 30 },
  { id: 'top', label: '極高水位（17 cm 空氣柱）', airCm: 17 },
] as const;

interface AudioHandle {
  ctx: AudioContext;
  osc: OscillatorNode;
  gain: GainNode;
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function SubExpAirColumnResonance({
  playIntent = DEFAULT_PLAY_INTENT,
  onRecordDataPoint,
  onObservationChange,
}: SubExpAirColumnResonanceProps) {
  const [pipeType, setPipeType] = useState<PipeType>('closed');
  const [airColumnCm, setAirColumnCm] = useState<number>(50);
  const [modeOrder, setModeOrder] = useState<1 | 2 | 3>(1);
  const [tempC, setTempC] = useState<number>(15);
  const [phaseRad, setPhaseRad] = useState<number>(0);

  // Web Audio 音高試聽狀態（嚴格遵守使用者點擊才觸發）
  const [isAudioPlaying, setIsAudioPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [audioNote, setAudioNote] = useState<string>(
    '點擊「試聽共鳴音高」可聽見目前空氣柱頻率',
  );
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);

  const audioRef = useRef<AudioHandle | null>(null);
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 720,
    height: 250,
  });

  const prevResetCounterRef = useRef<number>(playIntent.resetCounter);
  const prevStepCounterRef = useRef<number>(playIntent.stepCounter);

  const lengthM = airColumnCm / 100;
  const waterLevelCm =
    pipeType === 'closed' ? Math.max(0, TOTAL_TUBE_HEIGHT_CM - airColumnCm) : 0;

  const airSpeedState = useMemo(() => computeAirSoundSpeed(tempC), [tempC]);
  const soundSpeedMps =
    airSpeedState.kind === 'value' ? airSpeedState.value : null;

  const resonance = useMemo(
    () =>
      computeAirColumnResonance({
        pipeType,
        lengthM,
        modeOrder,
        tempC,
      }),
    [pipeType, lengthM, modeOrder, tempC],
  );

  // 輔助對照：固定 440 Hz 音叉在此溫度與管型下之共鳴空氣柱長度序列
  const refTuningLengths = useMemo(
    () =>
      computeResonantAirColumnLengths({
        pipeType,
        frequencyHz: 440,
        tempC,
        maxModes: 3,
      }),
    [pipeType, tempC],
  );

  const stopAudio = useCallback(() => {
    const handle = audioRef.current;
    audioRef.current = null;
    if (!handle) {
      setIsAudioPlaying(false);
      return;
    }
    try {
      const now = handle.ctx.currentTime;
      handle.gain.gain.cancelScheduledValues(now);
      handle.gain.gain.setTargetAtTime(0, now, 0.01);
      handle.osc.stop(now + 0.04);
      handle.osc.disconnect();
    } catch {
      // 忽略清理例外
    }
    handle.ctx.close().catch(() => {});
    setIsAudioPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, [stopAudio]);

  useEffect(() => {
    if (playIntent.resetCounter > prevResetCounterRef.current) {
      prevResetCounterRef.current = playIntent.resetCounter;
      setPhaseRad(0);
      setRecordedNotice(null);
      stopAudio();
      setAudioNote('已重設；點擊「試聽共鳴音高」可重新發聲');
    } else {
      prevResetCounterRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter, stopAudio]);

  useEffect(() => {
    if (playIntent.stepCounter > prevStepCounterRef.current) {
      const delta = playIntent.stepCounter - prevStepCounterRef.current;
      prevStepCounterRef.current = playIntent.stepCounter;
      setPhaseRad((prev) => (prev + 0.55 * playIntent.speed * delta) % (Math.PI * 2));
    } else {
      prevStepCounterRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed]);

  useEffect(() => {
    if (!playIntent.isPlaying) return;
    let rafId = 0;
    let lastTs: number | null = null;
    const tick = (ts: number) => {
      if (lastTs !== null) {
        const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
        setPhaseRad((prev) => (prev + dt * playIntent.speed * 7.5) % (Math.PI * 2));
      }
      lastTs = ts;
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [playIntent.isPlaying, playIntent.speed]);

  // 同步更新已啟動的 Web Audio 頻率與靜音狀態
  useEffect(() => {
    const handle = audioRef.current;
    if (!handle || resonance.frequencyHz === null) return;
    try {
      const now = handle.ctx.currentTime;
      const safeFreq = Math.min(3600, Math.max(60, resonance.frequencyHz));
      handle.osc.frequency.setTargetAtTime(safeFreq, now, 0.015);
      handle.gain.gain.setTargetAtTime(
        isMuted ? 0 : SAFE_MAX_GAIN,
        now,
        0.02,
      );
    } catch {
      // 忽略音訊更新例外
    }
  }, [resonance.frequencyHz, isMuted]);

  // 回報觀察狀態
  useEffect(() => {
    if (!onObservationChange) return;
    onObservationChange({
      pipeType,
      airColumnCm,
      waterLevelCm,
      modeOrder,
      harmonicNumber: resonance.harmonicNumber,
      frequencyHz: resonance.frequencyHz,
      wavelengthM: resonance.wavelengthM,
      tempC,
      soundSpeedMps,
    });
  }, [
    onObservationChange,
    pipeType,
    airColumnCm,
    waterLevelCm,
    modeOrder,
    resonance.harmonicNumber,
    resonance.frequencyHz,
    resonance.wavelengthM,
    tempC,
    soundSpeedMps,
  ]);

  // 監測畫布大小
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

  // 繪製水平玻璃共鳴管、水柱及空氣柱駐波節點 (N) 與腹點 (A)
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

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    const padLeft = 56;
    const padRight = 56;
    const tubeTop = 58;
    const tubeH = Math.min(92, Math.max(68, height - 128));
    const tubeBottom = tubeTop + tubeH;
    const tubeMidY = tubeTop + tubeH / 2;
    const maxTubeW = Math.max(160, width - padLeft - padRight);
    const cmToPx = (cm: number) => (cm / TOTAL_TUBE_HEIGHT_CM) * maxTubeW;

    // 管體座標設計：右側固定為管口（x = lengthM，開放端腹點 A）；
    // 閉管模式下左側 0 ~ waterLevelCm 為水柱，水柱右端面即為閉口端 (x=0, 節點 N)
    const pipeRightX = padLeft + maxTubeW;
    const airW = cmToPx(airColumnCm);
    const airLeftX = pipeRightX - airW;
    const tubeStartX = pipeType === 'closed' ? padLeft : airLeftX;
    const tubeSpanW = pipeRightX - tubeStartX;

    // 玻璃管底色
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(tubeStartX, tubeTop, tubeSpanW, tubeH);

    // 閉管模式下的水柱區（藍色液柱填滿管底至空氣柱起點）
    if (pipeType === 'closed' && waterLevelCm > 0) {
      const waterW = airLeftX - tubeStartX;
      const waterGrad = ctx.createLinearGradient(tubeStartX, tubeTop, airLeftX, tubeBottom);
      waterGrad.addColorStop(0, 'rgba(14, 165, 233, 0.35)');
      waterGrad.addColorStop(1, 'rgba(2, 132, 199, 0.52)');
      ctx.fillStyle = waterGrad;
      ctx.fillRect(tubeStartX, tubeTop, waterW, tubeH);

      // 水面彎液面分隔線（同時代表閉管閉口端 x=0）
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(airLeftX, tubeTop);
      ctx.lineTo(airLeftX, tubeBottom);
      ctx.stroke();

      ctx.fillStyle = '#075985';
      ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (waterW > 68) {
        ctx.fillText(`水柱 ${waterLevelCm} cm`, tubeStartX + waterW / 2, tubeMidY);
      }
    }

    // 玻璃管壁（上壁與下壁；閉管左端封底、開管兩端開口）
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(tubeStartX, tubeTop);
    ctx.lineTo(pipeRightX, tubeTop);
    ctx.moveTo(tubeStartX, tubeBottom);
    ctx.lineTo(pipeRightX, tubeBottom);
    if (pipeType === 'closed') {
      ctx.moveTo(tubeStartX, tubeTop);
      ctx.lineTo(tubeStartX, tubeBottom);
    }
    ctx.stroke();

    // 空氣柱中心平衡線
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(airLeftX, tubeMidY);
    ctx.lineTo(pipeRightX, tubeMidY);
    ctx.stroke();
    ctx.restore();

    // 駐波包絡線與瞬時振盪曲線（完全依 waveEngine 之 harmonicNumber 與駐波邊界條件繪製）
    if (resonance.harmonicNumber !== null) {
      const m = resonance.harmonicNumber;
      const maxAmpPx = tubeH * 0.36;
      const spatialFactor = (frac: number) =>
        pipeType === 'closed'
          ? Math.sin((m * Math.PI * frac) / 2)
          : Math.cos(m * Math.PI * frac);

      const sampleSteps = 140;

      // 上下駐波包絡虛線
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(13, 148, 136, 0.45)';
      ctx.lineWidth = 1.5;
      for (const sign of [1, -1]) {
        ctx.beginPath();
        for (let i = 0; i <= sampleSteps; i++) {
          const frac = i / sampleSteps;
          const px = airLeftX + frac * airW;
          const py = tubeMidY - sign * spatialFactor(frac) * maxAmpPx;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.restore();

      // 半透明駐波駐留帶
      ctx.save();
      ctx.fillStyle = 'rgba(20, 184, 166, 0.14)';
      ctx.beginPath();
      for (let i = 0; i <= sampleSteps; i++) {
        const frac = i / sampleSteps;
        const px = airLeftX + frac * airW;
        const py = tubeMidY - Math.abs(spatialFactor(frac)) * maxAmpPx;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      for (let i = sampleSteps; i >= 0; i--) {
        const frac = i / sampleSteps;
        const px = airLeftX + frac * airW;
        const py = tubeMidY + Math.abs(spatialFactor(frac)) * maxAmpPx;
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 實時駐波振動波形（隨 playIntent 播放／單步變化）
      const timeOsc = playIntent.isPlaying || phaseRad !== 0 ? Math.cos(phaseRad) : 0.92;
      ctx.save();
      ctx.strokeStyle = '#0f766e';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      for (let i = 0; i <= sampleSteps; i++) {
        const frac = i / sampleSteps;
        const px = airLeftX + frac * airW;
        const py = tubeMidY - spatialFactor(frac) * timeOsc * maxAmpPx;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 標記節點 (N) 與腹點 (A)：直接使用 computeAirColumnResonance 回傳之精確物理座標
    const posMToPx = (posM: number) => airLeftX + (posM / lengthM) * airW;

    for (const nodeM of resonance.nodePositionsM) {
      const nx = posMToPx(nodeM);
      ctx.save();
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(nx, tubeMidY, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 上方 N 標籤
      ctx.fillStyle = '#991b1b';
      ctx.font = '800 12px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('N', nx, tubeTop - 6);
      ctx.restore();
    }

    for (const antiM of resonance.antinodePositionsM) {
      const ax = posMToPx(antiM);
      ctx.save();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ax, tubeTop + 10);
      ctx.lineTo(ax, tubeBottom - 10);
      ctx.stroke();

      ctx.fillStyle = '#0369a1';
      ctx.font = '800 12px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('A', ax, tubeBottom + 6);
      ctx.restore();
    }

    // 空氣柱長度 L 標尺
    const dimY = tubeBottom + 32;
    ctx.save();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(airLeftX, dimY);
    ctx.lineTo(pipeRightX, dimY);
    ctx.moveTo(airLeftX, dimY - 5);
    ctx.lineTo(airLeftX, dimY + 5);
    ctx.moveTo(pipeRightX, dimY - 5);
    ctx.lineTo(pipeRightX, dimY + 5);
    ctx.stroke();

    const lenText = `空氣柱 L = ${airColumnCm} cm (${lengthM.toFixed(2)} m)`;
    ctx.font = '700 12px ui-monospace, SFMono-Regular, monospace';
    const boxW = ctx.measureText(lenText).width + 16;
    const midAirX = (airLeftX + pipeRightX) / 2;
    const clampedX = Math.min(width - boxW / 2 - 8, Math.max(boxW / 2 + 8, midAirX));
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(clampedX - boxW / 2, dimY - 11, boxW, 22, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lenText, clampedX, dimY);
    ctx.restore();

    // 管口音叉激振標示
    ctx.save();
    ctx.fillStyle = '#0f766e';
    ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('管口', pipeRightX + 8, tubeMidY - 10);
    ctx.fillStyle = '#475569';
    ctx.fillText('激振端', pipeRightX + 8, tubeMidY + 8);
    ctx.restore();
  }, [
    canvasSize,
    pipeType,
    airColumnCm,
    waterLevelCm,
    lengthM,
    resonance,
    playIntent.isPlaying,
    phaseRad,
  ]);

  // 使用者點擊才啟動 Web Audio 試聽共鳴音高
  const handleToggleAudio = async () => {
    if (isAudioPlaying) {
      stopAudio();
      setAudioNote('已停止試聽共鳴音高');
      return;
    }

    const Ctor = getAudioContextCtor();
    if (!Ctor || resonance.frequencyHz === null) {
      setAudioNote('目前環境不支援 Web Audio API（仍可透過駐波圖與頻率讀數觀察）');
      return;
    }

    try {
      const ctx = new Ctor();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 6;

      const safeFreq = Math.min(3600, Math.max(60, resonance.frequencyHz));
      osc.type = 'sine';
      osc.frequency.value = safeFreq;

      const targetGain = isMuted ? 0 : SAFE_MAX_GAIN;
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.02);

      osc.connect(gain);
      gain.connect(comp);
      comp.connect(ctx.destination);
      osc.start();

      audioRef.current = { ctx, osc, gain };
      setIsAudioPlaying(true);
      setAudioNote(
        isMuted
          ? '音訊已啟動但目前靜音中'
          : `正在試聽 ${safeFreq.toFixed(1)} Hz（安全音量上限 ≤ 35%）`,
      );
    } catch {
      stopAudio();
      setAudioNote('無法啟動音訊裝置，請參考駐波與頻率讀數變化');
    }
  };

  const handleRecordPoint = () => {
    if (
      !onRecordDataPoint ||
      resonance.frequencyHz === null ||
      resonance.wavelengthM === null
    ) {
      return;
    }
    onRecordDataPoint({
      id: `m03-aircol-${Date.now()}`,
      t: Number(lengthM.toFixed(2)),
      series: {
        airColumn_m: physicalValue(lengthM, { unit: 'm', precision: 2 }),
        frequency_Hz: physicalValue(resonance.frequencyHz, { unit: 'Hz', precision: 1 }),
        wavelength_m: physicalValue(resonance.wavelengthM, { unit: 'm', precision: 3 }),
      },
      note: `${pipeType === 'closed' ? '閉管' : '開管'} 第${modeOrder}模態`,
    });
    setRecordedNotice(
      `已記錄：L=${airColumnCm} cm，f=${resonance.frequencyHz.toFixed(1)} Hz`,
    );
  };

  const freqText = formatPhysicalState(resonance.frequencyState).text;
  const endCorrectionUnmodeled = formatPhysicalState(
    physicalUnmodeled('採理想一維管口邊界，未計入管口修正量 (0.6r)'),
  );

  return (
    <div
      data-testid="m03-sub4-root"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden text-slate-900"
    >
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-300 bg-white px-2 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="空氣柱管型切換"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
          >
            <button
              type="button"
              data-testid="aircol-pipe-closed"
              aria-pressed={pipeType === 'closed'}
              onClick={() => setPipeType('closed')}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold ${
                pipeType === 'closed' ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Droplets className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>閉管</span>
            </button>
            <button
              type="button"
              data-testid="aircol-pipe-open"
              aria-pressed={pipeType === 'open'}
              onClick={() => setPipeType('open')}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold ${
                pipeType === 'open' ? 'bg-sky-700 text-white shadow-sm' : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Cylinder className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>開管</span>
            </button>
          </div>

          <div
            role="group"
            aria-label="駐波共鳴模態切換"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
          >
            {([1, 2, 3] as const).map((ord) => (
              <button
                key={ord}
                type="button"
                data-testid={`aircol-mode-${ord}`}
                aria-pressed={modeOrder === ord}
                onClick={() => setModeOrder(ord)}
                className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold ${
                  modeOrder === ord ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-700 hover:bg-white'
                }`}
              >
                {ord === 1 ? '基音' : ord === 2 ? '第1泛音' : '第2泛音'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="aircol-audio-toggle"
            aria-pressed={isAudioPlaying}
            onClick={handleToggleAudio}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold shadow-sm ${
              isAudioPlaying
                ? 'bg-teal-700 text-white hover:bg-teal-800'
                : 'border border-teal-700 bg-teal-50 text-teal-950 hover:bg-teal-100'
            }`}
          >
            <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isAudioPlaying ? '停止試聽' : '試聽'}</span>
          </button>

          <button
            type="button"
            data-testid="aircol-mute-toggle"
            aria-pressed={isMuted}
            onClick={() => setIsMuted((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
              isMuted
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            {isMuted ? <VolumeX className="h-4 w-4 text-rose-700" aria-hidden="true" /> : <Volume2 className="h-4 w-4 text-teal-700" aria-hidden="true" />}
            <span>{isMuted ? '靜音' : '音效'}</span>
          </button>

          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="aircol-record-point"
              onClick={handleRecordPoint}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-emerald-700 px-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-800"
            >
              <ClipboardPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>記錄</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 100% 滿寬巨幅駐波畫布 */}
      <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
        {/* 教室投影級大字讀數條 */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 font-mono">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-1 text-base font-extrabold text-teal-900 sm:text-lg">
              f = <span data-testid="aircol-frequency-readout">{freqText}</span>
            </span>
            <span className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-1 text-base font-extrabold text-sky-900 sm:text-lg">
              <span data-testid="aircol-wavelength-readout">
                {resonance.wavelengthM !== null ? `λ = ${resonance.wavelengthM.toFixed(3)} m` : '—'}
              </span>
            </span>
            <span
              data-testid="aircol-nodes-readout"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-base font-extrabold text-slate-900 sm:text-lg"
            >
              N {resonance.nodePositionsM.length} · A {resonance.antinodePositionsM.length}
            </span>
            <span
              data-testid="aircol-length-readout"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-base font-extrabold text-teal-900 sm:text-lg"
            >
              L = {airColumnCm} cm
            </span>
          </div>
        </div>

        <div
          ref={canvasContainerRef}
          className="relative flex-1 min-h-[220px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50/75"
        >
          <canvas
            ref={canvasRef}
            data-testid="aircol-canvas"
            aria-label="空氣柱共鳴駐波節點與腹點視覺畫布"
            className="block h-full w-full"
          />
        </div>
      </div>

      {/* 底部精簡控制列：裝水玻璃杯快選＋空氣柱長與氣溫滑桿 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {WATER_CUP_PRESETS.map((preset) => {
            const active = airColumnCm === preset.airCm;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`aircol-preset-${preset.id}`}
                aria-pressed={active}
                onClick={() => {
                  setPipeType('closed');
                  setAirColumnCm(preset.airCm);
                }}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                  active && pipeType === 'closed'
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
          <label className="flex min-h-[44px] min-w-[150px] flex-1 max-w-[240px] items-center gap-2 text-xs font-bold text-slate-800">
            <span className="shrink-0 font-mono text-teal-800">L {airColumnCm}cm</span>
            <input
              type="range"
              data-testid="aircol-length-slider"
              min={MIN_AIR_COLUMN_CM}
              max={MAX_AIR_COLUMN_CM}
              step={1}
              value={airColumnCm}
              onChange={(e) => setAirColumnCm(Number(e.target.value))}
              className="h-11 min-w-0 flex-1 cursor-pointer accent-teal-700 touch-none"
            />
          </label>

          <label className="flex min-h-[44px] min-w-[130px] flex-1 max-w-[200px] items-center gap-2 text-xs font-bold text-slate-800">
            <Thermometer className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span data-testid="aircol-temp-readout" className="shrink-0 font-mono text-amber-800">
              {tempC}°C
            </span>
            <input
              type="range"
              data-testid="aircol-temp-slider"
              min={-10}
              max={45}
              step={1}
              value={tempC}
              onChange={(e) => setTempC(Number(e.target.value))}
              className="h-11 min-w-0 flex-1 cursor-pointer accent-amber-600 touch-none"
            />
          </label>
        </div>
      </div>
      <span className="sr-only">
        {audioNote} {waterLevelCm} {soundSpeedMps} {refTuningLengths.lengthsM.length} {endCorrectionUnmodeled.text} {recordedNotice}
      </span>
    </div>
  );
}
