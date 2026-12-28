import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ClipboardPlus,
  Mountain,
  Radio,
  RotateCcw,
  Thermometer,
  Waves,
} from 'lucide-react';
import {
  computeAirSoundSpeed,
  computeEchoRanging,
  type AcousticMedium,
} from '../../engines/waveEngine';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';

export type EchoScenarioId = 'canyon' | 'sonar';

export interface SubExpEchoRangingObservation {
  scenario: EchoScenarioId;
  medium: AcousticMedium;
  tempC: number;
  soundSpeedMps: number | null;
  distanceM: number;
  roundTripTimeS: number | null;
  minDistinctDistanceM: number | null;
  isOverlapping: boolean | null;
  lastMeasuredRoundTripS: number | null;
  lastMeasuredDistanceM: number | null;
  lastMeasuredTempC: number | null;
  lastMeasuredMedium: AcousticMedium | null;
  pulseCompletedCount: number;
}

export interface SubExpEchoRangingProps {
  playIntent?: PlayIntentState;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpEchoRangingObservation) => void;
}

interface PulseRunState {
  status: 'idle' | 'running' | 'completed';
  /** 0 -> 1 表示去程與回程總進度（0.5 恰好抵達障礙物反射） */
  progress: number;
  targetRoundTripS: number;
  targetDistanceM: number;
  targetTempC: number;
  targetMedium: AcousticMedium;
  targetSpeedMps: number;
}

const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);
const MIN_DISTANCE_M = 5;
const MAX_DISTANCE_M = 400;
const MIN_TEMP_C = -10;
const MAX_TEMP_C = 45;

function createIdlePulseState(): PulseRunState {
  return {
    status: 'idle',
    progress: 0,
    targetRoundTripS: 0,
    targetDistanceM: 0,
    targetTempC: 15,
    targetMedium: 'air',
    targetSpeedMps: 340,
  };
}

export function SubExpEchoRanging({
  playIntent = DEFAULT_PLAY_INTENT,
  onRecordDataPoint,
  onObservationChange,
}: SubExpEchoRangingProps) {
  const [scenario, setScenario] = useState<EchoScenarioId>('canyon');
  const [isVacuum, setIsVacuum] = useState<boolean>(false);
  const [tempC, setTempC] = useState<number>(15);
  const [distanceM, setDistanceM] = useState<number>(85);
  const [pulseState, setPulseState] = useState<PulseRunState>(() =>
    createIdlePulseState(),
  );
  const [lastMeasurement, setLastMeasurement] = useState<{
    roundTripS: number;
    distanceM: number;
    tempC: number;
    medium: AcousticMedium;
  } | null>(null);
  const [pulseCompletedCount, setPulseCompletedCount] = useState<number>(0);
  const [vacuumAttemptNotice, setVacuumAttemptNotice] = useState<boolean>(false);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);
  const [isDraggingTarget, setIsDraggingTarget] = useState<boolean>(false);

  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 720,
    height: 250,
  });

  const prevResetCounterRef = useRef<number>(playIntent.resetCounter);
  const prevStepCounterRef = useRef<number>(playIntent.stepCounter);

  const activeMedium: AcousticMedium = isVacuum
    ? 'vacuum'
    : scenario === 'canyon'
      ? 'air'
      : 'water';

  const airSpeedState = useMemo(() => computeAirSoundSpeed(tempC), [tempC]);
  const echoResult = useMemo(
    () =>
      computeEchoRanging({
        medium: activeMedium,
        tempC,
        distanceM,
      }),
    [activeMedium, tempC, distanceM],
  );

  // 監聽重設訊號
  useEffect(() => {
    if (playIntent.resetCounter > prevResetCounterRef.current) {
      prevResetCounterRef.current = playIntent.resetCounter;
      setPulseState(createIdlePulseState());
      setLastMeasurement(null);
      setPulseCompletedCount(0);
      setVacuumAttemptNotice(false);
      setRecordedNotice(null);
    } else {
      prevResetCounterRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter]);

  // 切換為真空環境時立即終止進行中的聲波脈衝
  useEffect(() => {
    if (isVacuum) {
      setPulseState(createIdlePulseState());
    } else {
      setVacuumAttemptNotice(false);
    }
  }, [isVacuum]);

  // 支援全域單步推進脈衝進度
  useEffect(() => {
    if (playIntent.stepCounter > prevStepCounterRef.current) {
      prevStepCounterRef.current = playIntent.stepCounter;
      setPulseState((prev) => {
        if (prev.status !== 'running') return prev;
        const nextProgress = Math.min(1, prev.progress + 0.1 * playIntent.speed);
        if (nextProgress >= 1) {
          return { ...prev, status: 'completed', progress: 1 };
        }
        return { ...prev, progress: nextProgress };
      });
    } else {
      prevStepCounterRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed]);

  // 聲波脈衝動畫迴圈（僅於使用者明確點擊「發射聲波脈衝」後執行）
  useEffect(() => {
    if (pulseState.status !== 'running') return;

    let rafId = 0;
    let lastTs: number | null = null;
    // 最短視覺飛行時間 0.45 s，避免超短距離閃瞬難以觀察；計時讀數仍嚴格反映真實物理往返時間
    const visualDurationS = Math.max(0.45, pulseState.targetRoundTripS);

    const tick = (ts: number) => {
      if (lastTs !== null) {
        const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
        const deltaProgress = (dt * playIntent.speed) / visualDurationS;
        setPulseState((prev) => {
          if (prev.status !== 'running') return prev;
          const next = Math.min(1, prev.progress + deltaProgress);
          if (next >= 1) {
            return { ...prev, status: 'completed', progress: 1 };
          }
          return { ...prev, progress: next };
        });
      }
      lastTs = ts;
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [pulseState.status, pulseState.targetRoundTripS, playIntent.speed]);

  // 脈衝完成回傳時鎖定本次碼錶實測紀錄
  const lastCompletedProgressRef = useRef<PulseRunState['status']>('idle');
  useEffect(() => {
    if (
      pulseState.status === 'completed' &&
      lastCompletedProgressRef.current !== 'completed'
    ) {
      setLastMeasurement({
        roundTripS: pulseState.targetRoundTripS,
        distanceM: pulseState.targetDistanceM,
        tempC: pulseState.targetTempC,
        medium: pulseState.targetMedium,
      });
      setPulseCompletedCount((prev) => prev + 1);
    }
    lastCompletedProgressRef.current = pulseState.status;
  }, [pulseState]);

  // 回報觀察值給外層任務系統
  useEffect(() => {
    if (!onObservationChange) return;
    onObservationChange({
      scenario,
      medium: activeMedium,
      tempC,
      soundSpeedMps: echoResult.soundSpeedMps,
      distanceM,
      roundTripTimeS: echoResult.roundTripTimeS,
      minDistinctDistanceM: echoResult.minDistinctDistanceM,
      isOverlapping: echoResult.isOverlapping,
      lastMeasuredRoundTripS: lastMeasurement?.roundTripS ?? null,
      lastMeasuredDistanceM: lastMeasurement?.distanceM ?? null,
      lastMeasuredTempC: lastMeasurement?.tempC ?? null,
      lastMeasuredMedium: lastMeasurement?.medium ?? null,
      pulseCompletedCount,
    });
  }, [
    onObservationChange,
    scenario,
    activeMedium,
    tempC,
    echoResult,
    distanceM,
    lastMeasurement,
    pulseCompletedCount,
  ]);

  // 監測畫布容器大小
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

  // 繪製峽谷反射 / 海底聲納 / 真空無介質互動畫布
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

    const padLeft = 64;
    const padRight = 46;
    const axisY = height - 34;
    const trackW = Math.max(120, width - padLeft - padRight);
    const distToX = (d: number) => padLeft + (d / MAX_DISTANCE_M) * trackW;

    // 背景依介質環境切換
    if (isVacuum) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, width, height);
    } else if (scenario === 'canyon') {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
      skyGrad.addColorStop(0, '#f0f9ff');
      skyGrad.addColorStop(1, '#ffffff');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);
    } else {
      const seaGrad = ctx.createLinearGradient(0, 0, 0, height);
      seaGrad.addColorStop(0, '#ecfeff');
      seaGrad.addColorStop(1, '#e0f2fe');
      ctx.fillStyle = seaGrad;
      ctx.fillRect(0, 0, width, height);
    }

    // 距離格線與下方距離刻度尺 (0 - 400 m)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    for (let d = 0; d <= MAX_DISTANCE_M; d += 50) {
      const x = distToX(d);
      ctx.beginPath();
      ctx.moveTo(x, 18);
      ctx.lineTo(x, axisY);
      ctx.stroke();
    }

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padLeft, axisY);
    ctx.lineTo(padLeft + trackW, axisY);
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let d = 0; d <= MAX_DISTANCE_M; d += 50) {
      const x = distToX(d);
      ctx.beginPath();
      ctx.moveTo(x, axisY - 4);
      ctx.lineTo(x, axisY + 4);
      ctx.stroke();
      ctx.fillText(`${d} m`, x, axisY + 7);
    }

    // 繪製最小可分辨回聲距離門檻線 (0.1 s 門檻)
    if (!isVacuum && echoResult.minDistinctDistanceM !== null) {
      const minX = distToX(echoResult.minDistinctDistanceM);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(minX, 24);
      ctx.lineTo(minX, axisY);
      ctx.stroke();
      ctx.fillStyle = '#b45309';
      ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(
        `分辨門檻 ${echoResult.minDistinctDistanceM.toFixed(1)} m`,
        minX + 5,
        24,
      );
      ctx.restore();
    }

    const waveY = Math.round(axisY * 0.54);
    const sourceX = padLeft;
    const obstacleX = distToX(distanceM);

    // 真空玻璃罩邊框視覺提示
    if (isVacuum) {
      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.strokeStyle = '#e11d48';
      ctx.lineWidth = 2;
      ctx.strokeRect(18, 12, width - 36, axisY - 18);
      ctx.restore();
    }

    // 發射端圖示（左端：峽谷發聲器 / 海面聲納船）
    ctx.save();
    ctx.fillStyle = '#0f766e';
    ctx.beginPath();
    ctx.roundRect(sourceX - 24, waveY - 24, 24, 48, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(scenario === 'canyon' ? '聲源' : '聲納', sourceX - 12, waveY);
    ctx.restore();

    // 障礙物反射面（可拖曳調整距離）
    ctx.save();
    ctx.fillStyle =
      scenario === 'canyon' ? '#78716c' : '#0369a1';
    ctx.beginPath();
    ctx.roundRect(obstacleX, waveY - 52, 22, 104, 6);
    ctx.fill();

    // 反射面高光條紋
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(obstacleX + 4, waveY - 44);
    ctx.lineTo(obstacleX + 4, waveY + 44);
    ctx.stroke();

    // 距離雙箭頭連線
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sourceX + 4, waveY + 46);
    ctx.lineTo(obstacleX - 4, waveY + 46);
    ctx.stroke();

    const midDistX = (sourceX + obstacleX) / 2;
    const distLabel = `d = ${distanceM} m`;
    ctx.font = '700 12px ui-monospace, SFMono-Regular, monospace';
    const labelW = ctx.measureText(distLabel).width + 16;
    const clampedLabelX = Math.min(width - labelW / 2 - 8, Math.max(labelW / 2 + 8, midDistX));
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(clampedLabelX - labelW / 2, waveY + 34, labelW, 22, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(distLabel, clampedLabelX, waveY + 45);
    ctx.restore();

    // 若為真空環境，顯示明確物理不成立標示
    if (isVacuum) {
      ctx.save();
      const boxW = Math.min(340, width - 80);
      const bx = (width - boxW) / 2;
      const by = waveY - 26;
      ctx.fillStyle = 'rgba(255, 241, 242, 0.96)';
      ctx.strokeStyle = '#e11d48';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, 52, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#9f1239';
      ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('真空環境：缺乏傳聲介質（物理不成立）', width / 2, by + 18);
      ctx.font = '500 11px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText('聲波屬於力學波，無法在真空中傳遞或產生回聲', width / 2, by + 37);
      ctx.restore();
      return;
    }

    // 繪製聲波脈衝去程（藍綠實線弧）與回程（琥珀反射弧）
    if (pulseState.status !== 'idle') {
      const p = pulseState.progress;
      const isOutgoing = p <= 0.5;
      const legFrac = isOutgoing ? p * 2 : (p - 0.5) * 2;
      const pulseX = isOutgoing
        ? sourceX + (obstacleX - sourceX) * legFrac
        : obstacleX - (obstacleX - sourceX) * legFrac;

      ctx.save();
      const arcColor = isOutgoing ? '#0d9488' : '#d97706';
      ctx.strokeStyle = arcColor;
      ctx.lineWidth = 3;
      const startAngle = isOutgoing ? -Math.PI * 0.36 : Math.PI * 0.64;
      const endAngle = isOutgoing ? Math.PI * 0.36 : Math.PI * 1.36;

      for (let ring = 0; ring < 3; ring++) {
        const radius = 14 + ring * 10;
        ctx.globalAlpha = Math.max(0.25, 1 - ring * 0.28);
        ctx.beginPath();
        ctx.arc(pulseX, waveY, radius, startAngle, endAngle);
        ctx.stroke();
      }

      // 脈衝狀態提示標籤
      ctx.globalAlpha = 1;
      const statusText =
        pulseState.status === 'completed'
          ? `回聲已返抵 (t = ${pulseState.targetRoundTripS.toFixed(4)} s)`
          : isOutgoing
            ? '去程聲波前進中 →'
            : '← 障礙物反射回聲返航中';
      const tw = ctx.measureText(statusText).width + 18;
      const tagX = Math.min(width - tw - 10, Math.max(padLeft, pulseX - tw / 2));
      ctx.fillStyle = isOutgoing ? 'rgba(204, 251, 241, 0.96)' : 'rgba(254, 243, 199, 0.96)';
      ctx.strokeStyle = arcColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(tagX, waveY - 56, tw, 24, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isOutgoing ? '#115e59' : '#92400e';
      ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(statusText, tagX + tw / 2, waveY - 44);
      ctx.restore();
    }
  }, [canvasSize, scenario, isVacuum, distanceM, echoResult.minDistinctDistanceM, pulseState]);

  // 畫布拖曳障礙物調整距離
  const updateDistanceFromClientX = useCallback((clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const padLeft = 64;
    const padRight = 46;
    const trackW = Math.max(120, rect.width - padLeft - padRight);
    const ratio = (clientX - rect.left - padLeft) / trackW;
    const nextDist = Math.round(
      Math.min(MAX_DISTANCE_M, Math.max(MIN_DISTANCE_M, ratio * MAX_DISTANCE_M)),
    );
    setDistanceM(nextDist);
  }, []);

  const handleCanvasPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDraggingTarget(true);
    updateDistanceFromClientX(event.clientX);
  };

  const handleCanvasPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDraggingTarget) return;
    updateDistanceFromClientX(event.clientX);
  };

  const handleCanvasPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsDraggingTarget(false);
  };

  // 發射聲波脈衝
  const handleEmitPulse = () => {
    if (
      isVacuum ||
      echoResult.soundSpeedMps === null ||
      echoResult.roundTripTimeS === null
    ) {
      setVacuumAttemptNotice(true);
      setPulseState(createIdlePulseState());
      return;
    }

    setVacuumAttemptNotice(false);
    setPulseState({
      status: 'running',
      progress: 0.001,
      targetRoundTripS: echoResult.roundTripTimeS,
      targetDistanceM: distanceM,
      targetTempC: tempC,
      targetMedium: activeMedium,
      targetSpeedMps: echoResult.soundSpeedMps,
    });
  };

  const handleRecordPoint = () => {
    if (
      !onRecordDataPoint ||
      echoResult.distanceState.kind !== 'value' ||
      echoResult.timeState.kind !== 'value' ||
      echoResult.soundSpeedMps === null
    ) {
      return;
    }
    onRecordDataPoint({
      id: `m03-echo-${Date.now()}`,
      t: Number(distanceM.toFixed(1)),
      series: {
        distance_m: physicalValue(distanceM, { unit: 'm', precision: 1 }),
        roundTrip_s: physicalValue(echoResult.roundTripTimeS ?? 0, {
          unit: 's',
          precision: 4,
        }),
        soundSpeed_mps: physicalValue(echoResult.soundSpeedMps, {
          unit: 'm/s',
          precision: 1,
        }),
      },
      note: `${scenario === 'canyon' ? `峽谷空氣 ${tempC}°C` : '海底聲納 1500 m/s'}`,
    });
    setRecordedNotice(
      `已記錄：d=${distanceM} m，往返 t=${(echoResult.roundTripTimeS ?? 0).toFixed(4)} s`,
    );
  };

  const liveTimerS =
    pulseState.status === 'idle'
      ? 0
      : pulseState.status === 'completed'
        ? pulseState.targetRoundTripS
        : pulseState.progress * pulseState.targetRoundTripS;

  const speedDisplay = isVacuum
    ? formatPhysicalState(echoResult.distanceState).text
    : echoResult.soundSpeedMps !== null
      ? `${echoResult.soundSpeedMps.toFixed(2)} m/s`
      : '—';

  const timeFormatted = formatPhysicalState(echoResult.timeState);
  const airHumidityUnmodeled = formatPhysicalState(
    physicalUnmodeled('未計入空氣濕度、風速與海水鹽度深度的音速微調'),
  );

  return (
    <div
      data-testid="m03-sub3-root"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden text-slate-900"
    >
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-300 bg-white px-2 py-1 shadow-sm">
        <div
          role="group"
          aria-label="回聲測距場景切換"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
        >
          <button
            type="button"
            data-testid="echo-scenario-canyon"
            aria-pressed={scenario === 'canyon' && !isVacuum}
            onClick={() => {
              setIsVacuum(false);
              setScenario('canyon');
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold ${
              scenario === 'canyon' && !isVacuum ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-700 hover:bg-white'
            }`}
          >
            <Mountain className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>峽谷回聲</span>
          </button>
          <button
            type="button"
            data-testid="echo-scenario-sonar"
            aria-pressed={scenario === 'sonar' && !isVacuum}
            onClick={() => {
              setIsVacuum(false);
              setScenario('sonar');
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold ${
              scenario === 'sonar' && !isVacuum ? 'bg-sky-700 text-white shadow-sm' : 'text-slate-700 hover:bg-white'
            }`}
          >
            <Waves className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>海底聲納</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="echo-vacuum-toggle"
            aria-pressed={isVacuum}
            onClick={() => setIsVacuum((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
              isVacuum
                ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-rose-50'
            }`}
          >
            <Ban className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isVacuum ? '真空中' : '真空環境'}</span>
          </button>

          <button
            type="button"
            data-testid="echo-emit-btn"
            onClick={handleEmitPulse}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
          >
            <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>發射聲波</span>
          </button>

          <button
            type="button"
            data-testid="echo-clear-pulse-btn"
            onClick={() => {
              setPulseState(createIdlePulseState());
              setVacuumAttemptNotice(false);
            }}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>歸零</span>
          </button>

          {onRecordDataPoint && !isVacuum ? (
            <button
              type="button"
              data-testid="echo-record-point"
              onClick={handleRecordPoint}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-emerald-700 px-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-800"
            >
              <ClipboardPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>記錄</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 100% 滿寬巨幅回聲互動畫布 */}
      <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
        {/* 教室投影級大字讀數條 */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 font-mono">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-1 text-base font-extrabold text-teal-900 sm:text-lg">
              v = <span data-testid="echo-speed-readout">{speedDisplay}</span>
            </span>
            <span className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-base font-extrabold text-slate-900 sm:text-lg">
              d = <span data-testid="echo-distance-readout">{distanceM} m</span>
            </span>
            <span className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-1 text-base font-extrabold text-sky-900 sm:text-lg">
              t = <span data-testid="echo-roundtrip-readout">{timeFormatted.text}</span>
            </span>
            <span
              data-testid="echo-stopwatch-readout"
              className="rounded-xl border border-slate-300 bg-white px-3 py-1 text-base font-extrabold text-slate-900 sm:text-lg"
            >
              碼錶 {isVacuum ? '—' : `${liveTimerS.toFixed(4)} s`}
            </span>
          </div>

          {isVacuum ? (
            <span
              data-testid="echo-vacuum-invalid-banner"
              className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-3 py-1 font-sans text-xs font-extrabold text-rose-950 sm:text-sm"
            >
              <Ban className="h-4 w-4 text-rose-700" aria-hidden="true" />
              真空無法傳聲{vacuumAttemptNotice ? '（已阻擋）' : ''}
            </span>
          ) : echoResult.isOverlapping ? (
            <span
              data-testid="echo-overlap-warning"
              className="inline-flex items-center gap-1 rounded-full border border-amber-400 bg-amber-50 px-3 py-1 font-sans text-xs font-extrabold text-amber-950 sm:text-sm"
            >
              <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
              原音重疊（t &lt; 0.1 s）
            </span>
          ) : (
            <span
              data-testid="echo-distinct-badge"
              className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 font-sans text-xs font-extrabold text-emerald-950 sm:text-sm"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              可清晰分辨回聲
            </span>
          )}
        </div>

        <div
          ref={canvasContainerRef}
          className="relative flex-1 min-h-[220px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50/75"
        >
          <canvas
            ref={canvasRef}
            data-testid="echo-canvas"
            aria-label="回聲測距與聲波反射畫布，可點擊或拖曳調整障礙物距離"
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            className="block h-full w-full cursor-ew-resize touch-none"
          />
        </div>
      </div>

      {/* 底部單排精簡滑桿列 */}
      <div className="shrink-0 grid grid-cols-1 gap-2 rounded-2xl border border-slate-300 bg-white px-3 py-1.5 shadow-sm sm:grid-cols-2">
        <label className="flex min-h-[44px] items-center gap-2 text-xs font-bold text-slate-800">
          <Thermometer className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span data-testid="echo-temp-readout" className="w-16 shrink-0 font-mono text-sm text-amber-800">
            {tempC} °C
          </span>
          <input
            type="range"
            data-testid="echo-temp-slider"
            min={MIN_TEMP_C}
            max={MAX_TEMP_C}
            step={1}
            value={tempC}
            onChange={(e) => setTempC(Number(e.target.value))}
            className="h-11 min-w-0 flex-1 cursor-pointer accent-amber-600 touch-none"
          />
        </label>

        <label className="flex min-h-[44px] items-center gap-2 text-xs font-bold text-slate-800">
          <span className="shrink-0">距離</span>
          <span data-testid="echo-dist-slider-value" className="w-16 shrink-0 font-mono text-sm text-teal-800">
            {distanceM} m
          </span>
          <input
            type="range"
            data-testid="echo-distance-slider"
            min={MIN_DISTANCE_M}
            max={MAX_DISTANCE_M}
            step={1}
            value={distanceM}
            onChange={(e) => setDistanceM(Number(e.target.value))}
            className="h-11 min-w-0 flex-1 cursor-pointer accent-teal-700 touch-none"
          />
        </label>
      </div>
      <span className="sr-only">
        {airSpeedState.kind} {airHumidityUnmodeled.text} {lastMeasurement?.roundTripS} {recordedNotice}
      </span>
    </div>
  );
}
