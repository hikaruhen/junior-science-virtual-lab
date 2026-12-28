import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Activity,
  ClipboardPlus,
  Eye,
  EyeOff,
  Hand,
  Minus,
  Pause,
  Play,
  RotateCcw,
  Ruler as RulerIcon,
  Timer,
  Zap,
} from 'lucide-react';
import {
  computeStringWaveMetrics,
  createInitialStringWaveState,
  getStringWaveSpeedCmPerS,
  stepStringWave,
  STRING_WAVE_BEAD_COUNT,
  STRING_WAVE_LENGTH_CM,
  STRING_WAVE_MANUAL_LIMIT_CM,
  STRING_WAVE_MAX_AMPLITUDE_CM,
  triggerStringWavePulse,
  type StringDriveMode,
  type StringEndBoundary,
  type StringTensionLevel,
  type StringWaveConfig,
  type StringWaveSimState,
} from '../../engines/waveEngine';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';

export interface SubExpStringWaveObservation {
  driveMode: StringDriveMode;
  endBoundary: StringEndBoundary;
  tensionLevel: StringTensionLevel;
  dampingRatio: number;
  amplitudeCm: number;
  frequencyHz: number;
  pulseWidthS: number;
  waveSpeedCmPerS: number;
  simTimeS: number;
}

export interface SubExpStringWaveProps {
  playIntent?: PlayIntentState;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpStringWaveObservation) => void;
}

const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);

const DRIVE_MODE_OPTIONS: ReadonlyArray<{ id: StringDriveMode; label: string }> = [
  { id: 'manual', label: '手動' },
  { id: 'oscillate', label: '振盪' },
  { id: 'pulse', label: '脈衝' },
];

const BOUNDARY_OPTIONS: ReadonlyArray<{ id: StringEndBoundary; label: string }> = [
  { id: 'fixed', label: '固定端' },
  { id: 'loose', label: '自由端' },
  { id: 'none', label: '無端點' },
];

const TENSION_OPTIONS: ReadonlyArray<{ id: StringTensionLevel; label: string }> = [
  { id: 'low', label: '低' },
  { id: 'medium', label: '中' },
  { id: 'high', label: '高' },
];

const HORIZONTAL_RULER_CM = 8;
const VERTICAL_RULER_CM = 3;
const RULER_END_PAD_PX = 10;

interface StageGeometry {
  width: number;
  height: number;
  leftX: number;
  rightX: number;
  centerY: number;
  pxPerCm: number;
}

function computeStageGeometry(width: number, height: number): StageGeometry {
  const safeW = Math.max(320, width);
  const safeH = Math.max(220, height);
  const padLeft = Math.min(86, Math.max(64, safeW * 0.1));
  const padRight = Math.min(72, Math.max(52, safeW * 0.08));
  const padY = 26;
  const usableW = Math.max(160, safeW - padLeft - padRight);
  const usableH = Math.max(120, safeH - padY * 2);

  // 等比例縮放：確保水平 cm 與垂直 cm 的像素比例 1:1，尺規量測真實準確
  const pxPerCm = Math.min(usableW / STRING_WAVE_LENGTH_CM, usableH / 3.4);
  const stringPixelWidth = pxPerCm * STRING_WAVE_LENGTH_CM;
  const extraX = Math.max(0, (usableW - stringPixelWidth) / 2);
  const leftX = padLeft + extraX;
  const rightX = leftX + stringPixelWidth;
  const centerY = safeH / 2;

  return { width: safeW, height: safeH, leftX, rightX, centerY, pxPerCm };
}

function formatTimerClock(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const hundredths = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function SubExpStringWave({
  playIntent = DEFAULT_PLAY_INTENT,
  onRecordDataPoint,
  onObservationChange,
}: SubExpStringWaveProps) {
  // 1. config 狀態
  const [driveMode, setDriveMode] = useState<StringDriveMode>('oscillate');
  const [endBoundary, setEndBoundary] = useState<StringEndBoundary>('fixed');
  const [tensionLevel, setTensionLevel] = useState<StringTensionLevel>('high');
  const [dampingPercent, setDampingPercent] = useState<number>(0);
  const [amplitudeCm, setAmplitudeCm] = useState<number>(0.75);
  const [frequencyHz, setFrequencyHz] = useState<number>(1.5);
  const [pulseWidthS, setPulseWidthS] = useState<number>(0.5);
  const [manualYCm, setManualYCm] = useState<number>(0);

  // 2. progress 狀態（離散繩波物理狀態）
  const [simState, setSimState] = useState<StringWaveSimState>(() =>
    createInitialStringWaveState(STRING_WAVE_BEAD_COUNT, STRING_WAVE_LENGTH_CM),
  );
  // 連動模擬時間的碼錶
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [timerElapsedS, setTimerElapsedS] = useState<number>(0);

  // 3. playIntent 協作狀態（預設暫停待命；僅於使用者手動拖曳扳手或發射脈衝時啟動本地推進）
  const [localActive, setLocalActive] = useState<boolean>(false);

  // 4. ephemeral 工具與覆蓋層狀態
  const [showRulers, setShowRulers] = useState<boolean>(false);
  const [showTimer, setShowTimer] = useState<boolean>(false);
  const [showRefLine, setShowRefLine] = useState<boolean>(true);
  const [showMetricsBar, setShowMetricsBar] = useState<boolean>(true);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);

  // 可拖曳量測工具位置（相對於舞台容器；垂直尺避開左側參考線標籤）
  const [hRulerPos, setHRulerPos] = useState<{ x: number; y: number }>({ x: 112, y: 12 });
  const [vRulerPos, setVRulerPos] = useState<{ x: number; y: number }>({ x: 116, y: 66 });
  const [refLineYCm, setRefLineYCm] = useState<number>(0.75);
  const [isDraggingWrench, setIsDraggingWrench] = useState<boolean>(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 760,
    height: 300,
  });

  const dragToolRef = useRef<{
    kind: 'hRuler' | 'vRuler' | 'refLine' | null;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origRefYCm: number;
  }>({
    kind: null,
    startClientX: 0,
    startClientY: 0,
    origX: 0,
    origY: 0,
    origRefYCm: 0,
  });

  const config = useMemo<StringWaveConfig>(
    () => ({
      driveMode,
      endBoundary,
      tensionLevel,
      dampingRatio: dampingPercent / 100,
      amplitudeCm,
      frequencyHz,
      pulseWidthS,
      manualYCm,
    }),
    [
      driveMode,
      endBoundary,
      tensionLevel,
      dampingPercent,
      amplitudeCm,
      frequencyHz,
      pulseWidthS,
      manualYCm,
    ],
  );

  const configRef = useRef(config);
  configRef.current = config;

  const timerRunningRef = useRef(timerRunning);
  timerRunningRef.current = timerRunning;

  const geometry = useMemo(
    () => computeStageGeometry(stageSize.width, stageSize.height),
    [stageSize.width, stageSize.height],
  );

  const prevIsPlayingRef = useRef<boolean>(playIntent.isPlaying);
  const prevStepCounterRef = useRef<number>(playIntent.stepCounter);
  const prevResetCounterRef = useRef<number>(playIntent.resetCounter);

  // 若全域按下暫停，強制同步停止本地啟動旗標
  useEffect(() => {
    if (prevIsPlayingRef.current && !playIntent.isPlaying) {
      setLocalActive(false);
    }
    prevIsPlayingRef.current = playIntent.isPlaying;
  }, [playIntent.isPlaying]);

  // 全域單步前進
  useEffect(() => {
    if (playIntent.stepCounter > prevStepCounterRef.current) {
      const stepsDelta = playIntent.stepCounter - prevStepCounterRef.current;
      prevStepCounterRef.current = playIntent.stepCounter;
      setLocalActive(false);
      const stepDt = 0.03 * playIntent.speed * stepsDelta;
      setSimState((prev) => stepStringWave(prev, configRef.current, stepDt));
      if (timerRunningRef.current) {
        setTimerElapsedS((prev) => prev + stepDt);
      }
    } else {
      prevStepCounterRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed]);

  // 全域重設
  useEffect(() => {
    if (playIntent.resetCounter > prevResetCounterRef.current) {
      prevResetCounterRef.current = playIntent.resetCounter;
      setLocalActive(false);
      setManualYCm(0);
      setTimerRunning(false);
      setTimerElapsedS(0);
      setRecordedNotice(null);
      setSimState(createInitialStringWaveState(STRING_WAVE_BEAD_COUNT, STRING_WAVE_LENGTH_CM));
    } else {
      prevResetCounterRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter]);

  const isSimRunning = playIntent.isPlaying || localActive;

  // 獨立 requestAnimationFrame 迴圈推進繩波物理與連動碼錶
  useEffect(() => {
    if (!isSimRunning) return;
    let rafId = 0;
    let lastTs: number | null = null;

    const tick = (ts: number) => {
      if (lastTs !== null) {
        const rawDt = Math.min(0.04, Math.max(0, (ts - lastTs) / 1000));
        const scaledDt = rawDt * playIntent.speed;
        if (scaledDt > 0) {
          setSimState((prev) => stepStringWave(prev, configRef.current, scaledDt));
          if (timerRunningRef.current) {
            setTimerElapsedS((prev) => prev + scaledDt);
          }
        }
      }
      lastTs = ts;
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isSimRunning, playIntent.speed]);

  // 監測舞台容器尺寸
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 計算即時物理指標
  const metrics = useMemo(
    () => computeStringWaveMetrics(simState, config),
    [simState, config],
  );

  const onObservationChangeRef = useRef(onObservationChange);
  onObservationChangeRef.current = onObservationChange;

  // 回報觀察值
  useEffect(() => {
    onObservationChangeRef.current?.({
      driveMode,
      endBoundary,
      tensionLevel,
      dampingRatio: dampingPercent / 100,
      amplitudeCm,
      frequencyHz,
      pulseWidthS,
      waveSpeedCmPerS: metrics.waveSpeedCmPerS,
      simTimeS: simState.simTimeS,
    });
  }, [
    driveMode,
    endBoundary,
    tensionLevel,
    dampingPercent,
    amplitudeCm,
    frequencyHz,
    pulseWidthS,
    metrics.waveSpeedCmPerS,
    simState.simTimeS,
  ]);

  // 拉直繩子（快速歸零位移與速度）
  const handleFlattenString = useCallback(() => {
    setManualYCm(0);
    setSimState(createInitialStringWaveState(STRING_WAVE_BEAD_COUNT, STRING_WAVE_LENGTH_CM));
  }, []);

  // 切換激發模式
  const handleSelectDriveMode = useCallback((nextMode: StringDriveMode) => {
    setDriveMode(nextMode);
    if (nextMode !== 'manual') {
      setManualYCm(0);
    }
  }, []);

  // 發射單一脈衝
  const handleFirePulse = useCallback(() => {
    setDriveMode('pulse');
    setSimState((prev) => triggerStringWavePulse(prev, amplitudeCm, pulseWidthS));
    setLocalActive(true);
  }, [amplitudeCm, pulseWidthS]);

  // 記錄數據至共用 DataTable / LivePlotter
  const handleRecordPoint = useCallback(() => {
    if (!onRecordDataPoint) return;
    const speed = getStringWaveSpeedCmPerS(tensionLevel);
    const labelMode =
      driveMode === 'oscillate' ? '振盪' : driveMode === 'pulse' ? '脈衝' : '手動';
    const labelEnd =
      endBoundary === 'fixed' ? '固定端' : endBoundary === 'loose' ? '自由端' : '無端點';
    onRecordDataPoint({
      id: `m03-string-${Date.now()}`,
      t: Number(simState.simTimeS.toFixed(2)),
      series: {
        speed_cmps: physicalValue(speed, { unit: 'cm/s', precision: 2 }),
        frequency_Hz: physicalValue(frequencyHz, { unit: 'Hz', precision: 2 }),
        amplitude_cm: physicalValue(amplitudeCm, { unit: 'cm', precision: 2 }),
        wavelength_cm: metrics.wavelengthCmState,
      },
      note: `繩波(${labelMode}/${labelEnd} v=${speed.toFixed(2)}cm/s)`,
    });
    setRecordedNotice(
      `已記錄：${labelMode}・${labelEnd}・v = ${speed.toFixed(2)} cm/s` +
        (metrics.wavelengthCmState.kind === 'value'
          ? `・λ = ${metrics.wavelengthCmState.value.toFixed(2)} cm`
          : ''),
    );
  }, [
    onRecordDataPoint,
    tensionLevel,
    driveMode,
    endBoundary,
    frequencyHz,
    simState.simTimeS,
    metrics.wavelengthCmState,
    amplitudeCm,
  ]);

  // Canvas 繪製繩波、左右端機械裝置與串珠
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const { width, height, leftX, rightX, centerY, pxPerCm } = geometry;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const xCmToPx = (xCm: number) => leftX + xCm * pxPerCm;
    const yCmToPx = (yCm: number) => centerY - (Number.isFinite(yCm) ? yCm : 0) * pxPerCm;

    // 1. 淺色實驗室背景與細格線
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    for (let xCm = 0; xCm <= STRING_WAVE_LENGTH_CM + 0.01; xCm += 0.5) {
      const px = xCmToPx(xCm);
      ctx.beginPath();
      ctx.moveTo(px, 8);
      ctx.lineTo(px, height - 8);
      ctx.stroke();
    }
    for (let yCm = -1.5; yCm <= 1.51; yCm += 0.5) {
      const py = yCmToPx(yCm);
      ctx.beginPath();
      ctx.moveTo(leftX - 18, py);
      ctx.lineTo(rightX + 24, py);
      ctx.stroke();
    }

    // 2. 水平平衡中心虛線 (y = 0)
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(leftX - 14, centerY);
    ctx.lineTo(rightX + 22, centerY);
    ctx.stroke();
    ctx.restore();

    // 3. 右端邊界機構（無端點視窗 / 固定端虎鉗 / 自由端垂直滑桿）
    const rightBeadY = yCmToPx(simState.yCm[simState.beadCount - 1] ?? 0);
    if (endBoundary === 'none') {
      // 開放視窗（波由此無反射穿出）
      ctx.save();
      const winX = rightX + 6;
      const winW = Math.max(26, width - winX - 6);
      const winH = Math.min(height - 36, pxPerCm * 2.8);
      const winTop = centerY - winH / 2;
      ctx.fillStyle = '#e0f2fe';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(winX, winTop, winW, winH, 8);
      ctx.fill();
      ctx.stroke();

      // 延伸線提示繩子無限延伸向外
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.55)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rightX, rightBeadY);
      ctx.lineTo(width - 8, rightBeadY);
      ctx.stroke();
      ctx.restore();
    } else if (endBoundary === 'fixed') {
      // C 型虎鉗固定夾
      ctx.save();
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.5;
      // 主夾體
      ctx.beginPath();
      ctx.roundRect(rightX - 4, centerY - 24, 34, 48, 6);
      ctx.fill();
      ctx.stroke();
      // 內槽與螺絲旋鈕
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(rightX + 4, centerY - 12, 16, 24);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(rightX + 10, centerY - 34, 5, 12);
      ctx.beginPath();
      ctx.roundRect(rightX + 3, centerY - 38, 19, 6, 3);
      ctx.fill();
      ctx.restore();
    } else {
      // 自由端：垂直金屬滑桿 + 套環
      ctx.save();
      const rodTop = Math.max(14, centerY - pxPerCm * 1.55);
      const rodBot = Math.min(height - 14, centerY + pxPerCm * 1.55);
      const rodGrad = ctx.createLinearGradient(rightX - 4, 0, rightX + 4, 0);
      rodGrad.addColorStop(0, '#94a3b8');
      rodGrad.addColorStop(0.5, '#f1f5f9');
      rodGrad.addColorStop(1, '#64748b');
      ctx.fillStyle = rodGrad;
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(rightX - 4, rodTop, 8, rodBot - rodTop, 4);
      ctx.fill();
      ctx.stroke();

      // 底部與頂部底座
      ctx.fillStyle = '#334155';
      ctx.fillRect(rightX - 11, rodTop - 4, 22, 6);
      ctx.fillRect(rightX - 11, rodBot - 2, 22, 6);

      // 隨末端珠子自由上下滑動的金屬套環
      ctx.strokeStyle = '#0f766e';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(rightX, rightBeadY, 10, 6.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4. 左端激發機構（手動扳手 / 振盪馬達輪 / 脈衝活塞）
    const leftBeadY = yCmToPx(simState.yCm[0] ?? 0);
    if (driveMode === 'manual') {
      // 垂直導軌虛線
      ctx.save();
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.35)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(leftX, yCmToPx(STRING_WAVE_MANUAL_LIMIT_CM));
      ctx.lineTo(leftX, yCmToPx(-STRING_WAVE_MANUAL_LIMIT_CM));
      ctx.stroke();
      ctx.restore();

      // 黃色機械扳手
      ctx.save();
      const wrenchGrad = ctx.createLinearGradient(leftX - 52, leftBeadY - 12, leftX, leftBeadY + 12);
      wrenchGrad.addColorStop(0, '#f59e0b');
      wrenchGrad.addColorStop(1, '#fbbf24');
      ctx.fillStyle = wrenchGrad;
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1.8;
      // 手柄
      ctx.beginPath();
      ctx.roundRect(leftX - 52, leftBeadY - 8, 42, 16, 6);
      ctx.fill();
      ctx.stroke();
      // 鉗口
      ctx.beginPath();
      ctx.arc(leftX - 4, leftBeadY, 13, 0.45, Math.PI * 2 - 0.45);
      ctx.lineTo(leftX - 4, leftBeadY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 上下拖曳雙向提示箭頭
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.moveTo(leftX - 31, leftBeadY - 18);
      ctx.lineTo(leftX - 36, leftBeadY - 11);
      ctx.lineTo(leftX - 26, leftBeadY - 11);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(leftX - 31, leftBeadY + 18);
      ctx.lineTo(leftX - 36, leftBeadY + 11);
      ctx.lineTo(leftX - 26, leftBeadY + 11);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (driveMode === 'oscillate') {
      // 振盪馬達轉輪與連桿
      ctx.save();
      const wheelX = leftX - 30;
      const wheelY = centerY + 34;
      const wheelR = 20;
      // 垂直連桿
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(leftX, leftBeadY);
      ctx.lineTo(leftX, wheelY);
      ctx.stroke();
      // 機座
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(wheelX - 24, wheelY - 24, 48, 48, 8);
      ctx.fill();
      // 旋轉圓盤
      ctx.fillStyle = '#e2e8f0';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(wheelX, wheelY, wheelR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // 轉動曲柄紅點
      const crankX = wheelX + Math.cos(simState.oscPhaseRad) * (wheelR - 6);
      const crankY = wheelY - Math.sin(simState.oscPhaseRad) * (wheelR - 6);
      ctx.strokeStyle = '#0f766e';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(wheelX, wheelY);
      ctx.lineTo(crankX, crankY);
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(crankX, crankY, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      // 脈衝發射活塞
      ctx.save();
      // 垂直推桿
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(leftX, leftBeadY);
      ctx.lineTo(leftX, centerY + 42);
      ctx.stroke();
      // 活塞缸體
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(leftX - 22, centerY + 26, 44, 34, 8);
      ctx.fill();
      ctx.fillStyle = simState.pulseActive ? '#10b981' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(leftX, centerY + 43, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 5. 連接細繩曲線
    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < simState.beadCount; i++) {
      const px = xCmToPx(i * simState.dxCm);
      const py = yCmToPx(simState.yCm[i]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();

    // 6. 串珠節點（每隔 10 顆為亮綠色參考珠，其餘為橘紅色珠，還原 PhET 辨識度）
    const beadRadius = Math.max(3.4, Math.min(5.2, pxPerCm * 0.052));
    for (let i = 0; i < simState.beadCount; i++) {
      const px = xCmToPx(i * simState.dxCm);
      const py = yCmToPx(simState.yCm[i]);
      const isGreenRef = i % 10 === 0;

      ctx.fillStyle = isGreenRef ? '#10b981' : '#ef4444';
      ctx.strokeStyle = isGreenRef ? '#064e3b' : '#991b1b';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(px, py, isGreenRef ? beadRadius + 0.8 : beadRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 珠子高光
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.arc(px - beadRadius * 0.3, py - beadRadius * 0.3, beadRadius * 0.32, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [geometry, simState, driveMode, endBoundary]);

  // 手動扳手拖曳（相容滑鼠與平板觸控）
  const updateWrenchFromClientY = useCallback(
    (clientY: number) => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const relY = clientY - rect.top;
      const yCm = (geometry.centerY - relY) / geometry.pxPerCm;
      const clamped = Math.max(
        -STRING_WAVE_MANUAL_LIMIT_CM,
        Math.min(STRING_WAVE_MANUAL_LIMIT_CM, yCm),
      );
      setManualYCm(Number(clamped.toFixed(3)));
    },
    [geometry.centerY, geometry.pxPerCm],
  );

  const handleWrenchPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingWrench(true);
    setLocalActive(true);
    updateWrenchFromClientY(e.clientY);
  };

  const handleWrenchPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingWrench) return;
    e.preventDefault();
    updateWrenchFromClientY(e.clientY);
  };

  const handleWrenchPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingWrench) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDraggingWrench(false);
  };

  // 可拖曳量測工具（水平尺、垂直尺、水平參考線）
  const startToolDrag = (
    kind: 'hRuler' | 'vRuler' | 'refLine',
    e: ReactPointerEvent<HTMLDivElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragToolRef.current = {
      kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: kind === 'hRuler' ? hRulerPos.x : vRulerPos.x,
      origY: kind === 'hRuler' ? hRulerPos.y : vRulerPos.y,
      origRefYCm: refLineYCm,
    };
  };

  const moveToolDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const active = dragToolRef.current;
    if (!active.kind) return;
    e.preventDefault();
    const dx = e.clientX - active.startClientX;
    const dy = e.clientY - active.startClientY;

    if (active.kind === 'hRuler') {
      const rulerW = Math.round(HORIZONTAL_RULER_CM * geometry.pxPerCm);
      setHRulerPos({
        x: Math.max(4, Math.min(geometry.width - Math.min(rulerW, 120), active.origX + dx)),
        y: Math.max(4, Math.min(geometry.height - 46, active.origY + dy)),
      });
    } else if (active.kind === 'vRuler') {
      const rulerH = Math.round(VERTICAL_RULER_CM * geometry.pxPerCm);
      setVRulerPos({
        x: Math.max(4, Math.min(geometry.width - 48, active.origX + dx)),
        y: Math.max(4, Math.min(geometry.height - Math.min(rulerH, 100), active.origY + dy)),
      });
    } else if (active.kind === 'refLine') {
      const nextYCm = active.origRefYCm - dy / geometry.pxPerCm;
      const clamped = Math.max(-1.45, Math.min(1.45, nextYCm));
      setRefLineYCm(Number(clamped.toFixed(2)));
    }
  };

  const endToolDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragToolRef.current.kind) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragToolRef.current.kind = null;
  };

  const leftBeadPxY = geometry.centerY - (simState.yCm[0] ?? 0) * geometry.pxPerCm;
  const refLinePxY = geometry.centerY - refLineYCm * geometry.pxPerCm;
  const hRulerPxW = Math.round(HORIZONTAL_RULER_CM * geometry.pxPerCm) + RULER_END_PAD_PX * 2;
  const vRulerPxH = Math.round(VERTICAL_RULER_CM * geometry.pxPerCm) + RULER_END_PAD_PX * 2;

  return (
    <div
      data-testid="m03-sub5-string-wave"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden text-slate-900"
    >
      {/* 頂部精簡工具列：激發模式 / 右端邊界 / 工具開關 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-2 py-1.5 shadow-sm">
        {/* 左端激發方式 */}
        <div
          role="group"
          aria-label="左端激發方式"
          className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5"
        >
          {DRIVE_MODE_OPTIONS.map((opt) => {
            const active = driveMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`m03-string-drive-${opt.id}`}
                aria-pressed={active}
                onClick={() => handleSelectDriveMode(opt.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  active
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                {opt.id === 'manual' ? (
                  <Hand className="h-3.5 w-3.5" aria-hidden="true" />
                ) : opt.id === 'oscillate' ? (
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* 右端邊界條件 */}
        <div
          role="group"
          aria-label="右端邊界條件"
          className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5"
        >
          {BOUNDARY_OPTIONS.map((opt) => {
            const active = endBoundary === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`m03-string-end-${opt.id}`}
                aria-pressed={active}
                onClick={() => setEndBoundary(opt.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  active
                    ? 'bg-sky-700 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* 工具開關與快速動作 */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="m03-string-toggle-rulers"
            aria-pressed={showRulers}
            onClick={() => setShowRulers((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border px-2.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              showRulers
                ? 'border-amber-600 bg-amber-50 text-amber-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <RulerIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>尺</span>
          </button>

          <button
            type="button"
            data-testid="m03-string-toggle-timer"
            aria-pressed={showTimer}
            onClick={() => setShowTimer((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border px-2.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              showTimer
                ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Timer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>計時器</span>
          </button>

          <button
            type="button"
            data-testid="m03-string-toggle-refline"
            aria-pressed={showRefLine}
            onClick={() => setShowRefLine((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border px-2.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              showRefLine
                ? 'border-orange-500 bg-orange-50 text-orange-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>參考線</span>
          </button>

          <button
            type="button"
            data-testid="m03-string-toggle-metrics"
            aria-pressed={showMetricsBar}
            onClick={() => setShowMetricsBar((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border px-2.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
              showMetricsBar
                ? 'border-teal-600 bg-teal-50 text-teal-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {showMetricsBar ? (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>數值</span>
          </button>

          <button
            type="button"
            data-testid="m03-string-flatten"
            onClick={handleFlattenString}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>拉直繩子</span>
          </button>

          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="m03-string-record-point"
              onClick={handleRecordPoint}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-teal-600 bg-teal-50 px-2.5 text-xs font-bold text-teal-900 hover:bg-teal-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <ClipboardPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>記錄</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 可收合即時數值提示列 */}
      {showMetricsBar ? (
        <div
          data-testid="m03-string-metrics-bar"
          className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/95 px-3 py-1 text-xs"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
            <span className="font-bold text-slate-800">
              波速 v = <span className="text-teal-700">{metrics.waveSpeedCmPerS.toFixed(2)} cm/s</span>
            </span>
            <span className="text-slate-700">
              理論波長 λ ={' '}
              <strong
                className="text-sky-800"
                title={formatPhysicalState(metrics.wavelengthCmState).reason}
              >
                {formatPhysicalState(metrics.wavelengthCmState).text}
              </strong>
            </span>
            <span className="text-slate-700">
              週期 T ={' '}
              <strong
                className="text-indigo-800"
                title={formatPhysicalState(metrics.periodSState).reason}
              >
                {formatPhysicalState(metrics.periodSState).text}
              </strong>
            </span>
            <span className="text-slate-700">
              末端位移 y<sub>end</sub> ={' '}
              <strong>{metrics.rightEndYCm.toFixed(2)} cm</strong>
            </span>
            <span className="text-slate-600">
              t = {simState.simTimeS.toFixed(2)} s
            </span>
          </div>

          <div className="flex items-center gap-2">
            {recordedNotice ? (
              <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                {recordedNotice}
              </span>
            ) : null}
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                isSimRunning
                  ? 'bg-emerald-100 text-emerald-900'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {isSimRunning
                ? `進行中 ${playIntent.speed}×`
                : '待命中（按播放、發射脈衝或拖曳扳手）'}
            </span>
          </div>
        </div>
      ) : null}

      {/* 主要互動繩波舞台（高佔比 Canvas + 可拖曳量測工具層） */}
      <div
        ref={stageRef}
        data-testid="m03-string-stage"
        className="relative flex-1 min-h-[210px] overflow-hidden rounded-xl border border-slate-300 bg-slate-50 shadow-inner select-none"
      >
        <canvas
          ref={canvasRef}
          data-testid="m03-string-canvas"
          className="block h-full w-full"
        />

        {/* 可拖曳水平參考線（橘色虛線 + 左側大命中區拖曳手把） */}
        {showRefLine ? (
          <div
            data-testid="m03-string-refline"
            style={{ top: `${Math.round(refLinePxY - 22)}px` }}
            onPointerDown={(e) => startToolDrag('refLine', e)}
            onPointerMove={moveToolDrag}
            onPointerUp={endToolDrag}
            onPointerCancel={endToolDrag}
            role="slider"
            aria-label="水平參考線高度"
            aria-valuemin={-1.45}
            aria-valuemax={1.45}
            aria-valuenow={refLineYCm}
            tabIndex={0}
            className="absolute inset-x-0 z-10 flex h-[44px] cursor-ns-resize items-center touch-none"
          >
            <div className="ml-1.5 flex min-h-[30px] items-center rounded-md border border-orange-500 bg-orange-50/95 px-2 font-mono text-[11px] font-bold text-orange-900 shadow-sm">
              參考線 {refLineYCm >= 0 ? '+' : ''}
              {refLineYCm.toFixed(2)} cm
            </div>
            <div className="h-0 flex-1 border-t-2 border-dashed border-orange-500" />
          </div>
        ) : null}

        {/* 手動模式：左側扳手透明高命中區（>= 56×56px，防觸控誤捲動） */}
        {driveMode === 'manual' ? (
          <div
            data-testid="m03-string-wrench-handle"
            role="slider"
            aria-label="手動拖曳扳手上下振動"
            aria-valuemin={-STRING_WAVE_MANUAL_LIMIT_CM}
            aria-valuemax={STRING_WAVE_MANUAL_LIMIT_CM}
            aria-valuenow={manualYCm}
            tabIndex={0}
            style={{
              left: `${Math.max(4, Math.round(geometry.leftX - 58))}px`,
              top: `${Math.round(leftBeadPxY - 30)}px`,
            }}
            onPointerDown={handleWrenchPointerDown}
            onPointerMove={handleWrenchPointerMove}
            onPointerUp={handleWrenchPointerUp}
            onPointerCancel={handleWrenchPointerUp}
            className={`absolute z-20 flex h-[60px] w-[66px] cursor-ns-resize items-center justify-center rounded-xl border-2 transition-colors touch-none ${
              isDraggingWrench
                ? 'border-amber-600 bg-amber-400/20'
                : 'border-transparent hover:border-amber-500/60 hover:bg-amber-300/10'
            }`}
            title="上下拖曳扳手產生繩波"
          />
        ) : null}

        {/* 可拖曳水平尺（1:1 對應繩長 cm 比例） */}
        {showRulers ? (
          <div
            data-testid="m03-string-ruler-h"
            style={{
              left: `${Math.round(hRulerPos.x)}px`,
              top: `${Math.round(hRulerPos.y)}px`,
              width: `${hRulerPxW}px`,
            }}
            onPointerDown={(e) => startToolDrag('hRuler', e)}
            onPointerMove={moveToolDrag}
            onPointerUp={endToolDrag}
            onPointerCancel={endToolDrag}
            className="absolute z-20 h-[44px] cursor-grab rounded-md border border-amber-700/80 bg-amber-100/90 shadow-md active:cursor-grabbing touch-none"
          >
            <svg
              width={hRulerPxW}
              height={44}
              viewBox={`0 0 ${hRulerPxW} 44`}
              className="block overflow-hidden"
              aria-label="水平直尺 0 至 8 公分"
            >
              {Array.from({ length: HORIZONTAL_RULER_CM * 5 + 1 }, (_, idx) => {
                const cm = idx * 0.2;
                const x = RULER_END_PAD_PX + cm * geometry.pxPerCm;
                const isMajor = idx % 5 === 0;
                const tickH = isMajor ? 16 : 9;
                return (
                  <g key={idx}>
                    <line
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={tickH}
                      stroke="#78350f"
                      strokeWidth={isMajor ? 1.5 : 1}
                    />
                    {isMajor ? (
                      <text
                        x={x}
                        y={33}
                        textAnchor="middle"
                        fill="#78350f"
                        fontSize="11"
                        fontWeight="700"
                        fontFamily="ui-monospace, monospace"
                      >
                        {cm}
                      </text>
                    ) : null}
                  </g>
                );
              })}
              <text
                x={hRulerPxW - 22}
                y={22}
                fill="#92400e"
                fontSize="10"
                fontWeight="700"
                fontFamily="ui-sans-serif, sans-serif"
              >
                cm
              </text>
            </svg>
          </div>
        ) : null}

        {/* 可拖曳垂直尺（1:1 對應繩波垂直位移 cm 比例） */}
        {showRulers ? (
          <div
            data-testid="m03-string-ruler-v"
            style={{
              left: `${Math.round(vRulerPos.x)}px`,
              top: `${Math.round(vRulerPos.y)}px`,
              height: `${vRulerPxH}px`,
            }}
            onPointerDown={(e) => startToolDrag('vRuler', e)}
            onPointerMove={moveToolDrag}
            onPointerUp={endToolDrag}
            onPointerCancel={endToolDrag}
            className="absolute z-20 w-[44px] cursor-grab rounded-md border border-amber-700/80 bg-amber-100/90 shadow-md active:cursor-grabbing touch-none"
          >
            <svg
              width={44}
              height={vRulerPxH}
              viewBox={`0 0 44 ${vRulerPxH}`}
              className="block overflow-hidden"
              aria-label="垂直直尺 0 至 3 公分"
            >
              {Array.from({ length: VERTICAL_RULER_CM * 5 + 1 }, (_, idx) => {
                const cm = idx * 0.2;
                const y = RULER_END_PAD_PX + cm * geometry.pxPerCm;
                const isMajor = idx % 5 === 0;
                const tickW = isMajor ? 15 : 8;
                return (
                  <g key={idx}>
                    <line
                      x1={44 - tickW}
                      y1={y}
                      x2={44}
                      y2={y}
                      stroke="#78350f"
                      strokeWidth={isMajor ? 1.5 : 1}
                    />
                    {isMajor ? (
                      <text
                        x={7}
                        y={y + 4}
                        fill="#78350f"
                        fontSize="11"
                        fontWeight="700"
                        fontFamily="ui-monospace, monospace"
                      >
                        {cm}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>
          </div>
        ) : null}

        {/* 連動模擬時間的計時器（停駐於舞台右上角，不遮擋繩子中央） */}
        {showTimer ? (
          <div
            data-testid="m03-string-timer"
            className="absolute right-2.5 top-2.5 z-30 flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white/95 px-2.5 py-1.5 shadow-md"
          >
            <span
              data-testid="m03-string-timer-readout"
              className="font-mono text-sm font-extrabold text-indigo-950 tabular-nums"
            >
              {formatTimerClock(timerElapsedS)}
            </span>
            <button
              type="button"
              data-testid="m03-string-timer-toggle"
              aria-label={timerRunning ? '暫停計時器' : '開始計時器'}
              onClick={() => setTimerRunning((prev) => !prev)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                timerRunning
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              {timerRunning ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              data-testid="m03-string-timer-reset"
              aria-label="歸零計時器"
              onClick={() => {
                setTimerRunning(false);
                setTimerElapsedS(0);
              }}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {/* 底部精簡參數控制塢（PhET 風格分欄：激發參數 ＋ 阻尼 ＋ 張力） */}
      <div className="shrink-0 grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white/95 p-2 shadow-sm md:grid-cols-12">
        {/* 左區：依激發模式顯示專屬控制（佔 6 欄） */}
        <div className="flex flex-wrap items-center gap-3 md:col-span-6">
          {driveMode === 'manual' ? (
            <div className="flex flex-1 items-center justify-between gap-2 rounded-lg bg-amber-50/90 px-3 py-2 text-xs text-amber-950">
              <span>
                <strong>手動模式：</strong>直接上下拖曳左側黃色扳手，觀察波的前進與末端反射（目前 y₀ ={' '}
                <span className="font-mono font-bold">{manualYCm.toFixed(2)} cm</span>）。
              </span>
              <button
                type="button"
                data-testid="m03-string-manual-center"
                onClick={() => setManualYCm(0)}
                className="shrink-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-amber-400 bg-white px-3 text-xs font-bold text-amber-900 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              >
                扳手歸中
              </button>
            </div>
          ) : driveMode === 'oscillate' ? (
            <>
              <label className="flex min-w-[140px] flex-1 flex-col gap-0.5 text-xs">
                <div className="flex items-center justify-between font-bold text-slate-700">
                  <span>振幅 A</span>
                  <span className="font-mono text-teal-800 tabular-nums">
                    {amplitudeCm.toFixed(2)} cm
                  </span>
                </div>
                <input
                  type="range"
                  data-testid="m03-string-amplitude-slider"
                  min={0}
                  max={STRING_WAVE_MAX_AMPLITUDE_CM}
                  step={0.05}
                  value={amplitudeCm}
                  onChange={(e) => setAmplitudeCm(Number(e.target.value))}
                  className="min-h-[44px] w-full cursor-pointer accent-teal-700"
                />
              </label>

              <label className="flex min-w-[140px] flex-1 flex-col gap-0.5 text-xs">
                <div className="flex items-center justify-between font-bold text-slate-700">
                  <span>頻率 f</span>
                  <span className="font-mono text-sky-800 tabular-nums">
                    {frequencyHz.toFixed(2)} Hz
                  </span>
                </div>
                <input
                  type="range"
                  data-testid="m03-string-frequency-slider"
                  min={0}
                  max={3}
                  step={0.1}
                  value={frequencyHz}
                  onChange={(e) => setFrequencyHz(Number(e.target.value))}
                  className="min-h-[44px] w-full cursor-pointer accent-sky-700"
                />
              </label>
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="m03-string-fire-pulse"
                onClick={handleFirePulse}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              >
                <Zap className="h-4 w-4" aria-hidden="true" />
                <span>發射脈衝</span>
              </button>

              <label className="flex min-w-[115px] flex-1 flex-col gap-0.5 text-xs">
                <div className="flex items-center justify-between font-bold text-slate-700">
                  <span>振幅 A</span>
                  <span className="font-mono text-teal-800 tabular-nums">
                    {amplitudeCm.toFixed(2)} cm
                  </span>
                </div>
                <input
                  type="range"
                  data-testid="m03-string-amplitude-slider"
                  min={0}
                  max={STRING_WAVE_MAX_AMPLITUDE_CM}
                  step={0.05}
                  value={amplitudeCm}
                  onChange={(e) => setAmplitudeCm(Number(e.target.value))}
                  className="min-h-[44px] w-full cursor-pointer accent-teal-700"
                />
              </label>

              <label className="flex min-w-[115px] flex-1 flex-col gap-0.5 text-xs">
                <div className="flex items-center justify-between font-bold text-slate-700">
                  <span>脈衝寬度</span>
                  <span className="font-mono text-emerald-800 tabular-nums">
                    {pulseWidthS.toFixed(2)} s
                  </span>
                </div>
                <input
                  type="range"
                  data-testid="m03-string-pulsewidth-slider"
                  min={0.2}
                  max={1.0}
                  step={0.05}
                  value={pulseWidthS}
                  onChange={(e) => setPulseWidthS(Number(e.target.value))}
                  className="min-h-[44px] w-full cursor-pointer accent-emerald-700"
                />
              </label>
            </>
          )}
        </div>

        {/* 中區：阻尼（佔 3 欄） */}
        <div className="flex items-center md:col-span-3 md:border-l md:border-slate-200 md:pl-3">
          <label className="flex w-full flex-col gap-0.5 text-xs">
            <div className="flex items-center justify-between font-bold text-slate-700">
              <span>阻尼</span>
              <span className="font-mono text-slate-800 tabular-nums">
                {dampingPercent === 0 ? '無 (0%)' : `${dampingPercent}%`}
              </span>
            </div>
            <input
              type="range"
              data-testid="m03-string-damping-slider"
              min={0}
              max={100}
              step={5}
              value={dampingPercent}
              onChange={(e) => setDampingPercent(Number(e.target.value))}
              className="min-h-[44px] w-full cursor-pointer accent-slate-700"
            />
          </label>
        </div>

        {/* 右區：張力低／中／高（佔 3 欄） */}
        <div className="flex flex-col justify-center gap-1 md:col-span-3 md:border-l md:border-slate-200 md:pl-3">
          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
            <span>張力</span>
            <span className="font-mono text-teal-800 tabular-nums">
              v = {metrics.waveSpeedCmPerS.toFixed(2)} cm/s
            </span>
          </div>
          <div
            role="group"
            aria-label="繩張力大小"
            className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-0.5"
          >
            {TENSION_OPTIONS.map((opt) => {
              const active = tensionLevel === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`m03-string-tension-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setTensionLevel(opt.id)}
                  className={`min-h-[44px] min-w-[44px] rounded-md text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                    active
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
