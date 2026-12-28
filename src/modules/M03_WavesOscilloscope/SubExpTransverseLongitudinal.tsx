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
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ClipboardPlus,
  Eye,
  EyeOff,
  Waves,
} from 'lucide-react';
import {
  sampleParticleTimeSeries,
  sampleWaveField,
  solveStringWaveFromTension,
  type WaveFieldParticle,
  type WaveType,
} from '../../engines/waveEngine';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';

export interface SubExpTransverseLongitudinalObservation {
  waveType: WaveType;
  frequencyHz: number;
  amplitudeM: number;
  tensionN: number;
  speedMps: number;
  wavelengthM: number;
  periodS: number;
  trackedXM: number;
  trackedDisplacementM: number;
  direction: 1 | -1;
}

export interface SubExpTransverseLongitudinalProps {
  playIntent?: PlayIntentState;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpTransverseLongitudinalObservation) => void;
}

const LINEAR_DENSITY_KG_PER_M = 0.2;
const MEDIUM_LENGTH_M = 8.0;
const PARTICLE_COUNT = 33;
const CURVE_SAMPLE_COUNT = 161;
const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);

const CANVAS_PADDING = {
  left: 44,
  right: 28,
  top: 40,
  bottom: 40,
} as const;

function drawPillLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  options: {
    bgColor: string;
    borderColor: string;
    textColor: string;
    canvasWidth: number;
  },
) {
  ctx.save();
  ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
  const metrics = ctx.measureText(text);
  const padX = 8;
  const boxW = metrics.width + padX * 2;
  const boxH = 22;
  const clampedX = Math.min(
    options.canvasWidth - boxW / 2 - 6,
    Math.max(boxW / 2 + 6, centerX),
  );
  const left = clampedX - boxW / 2;
  const top = centerY - boxH / 2;

  ctx.fillStyle = options.bgColor;
  ctx.strokeStyle = options.borderColor;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.roundRect(left, top, boxW, boxH, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = options.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, clampedX, centerY + 0.5);
  ctx.restore();
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  lineWidth = 2.2,
  doubleEnded = false,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;

  const angle = Math.atan2(dy, dx);
  const headLen = 8;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  const drawHead = (tipX: number, tipY: number, theta: number) => {
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(
      tipX - headLen * Math.cos(theta - Math.PI / 6),
      tipY - headLen * Math.sin(theta - Math.PI / 6),
    );
    ctx.lineTo(
      tipX - headLen * Math.cos(theta + Math.PI / 6),
      tipY - headLen * Math.sin(theta + Math.PI / 6),
    );
    ctx.closePath();
    ctx.fill();
  };

  drawHead(x2, y2, angle);
  if (doubleEnded) {
    drawHead(x1, y1, angle + Math.PI);
  }
  ctx.restore();
}

/**
 * 計算兩個相鄰波峰（橫波）或相鄰密部中心（縱波）在介質範圍內的座標以繪製波長 λ 標示
 */
function findAdjacentFeaturePair(
  waveType: WaveType,
  frequencyHz: number,
  wavelengthM: number,
  direction: 1 | -1,
  simTime: number,
): { firstX: number; pair: [number, number] | null } {
  const omega = Math.PI * 2 * frequencyHz;
  const k = (Math.PI * 2) / wavelengthM;
  // 橫波波峰滿足 phase = π/2；縱波密部中心滿足 direction * cos(phase) = +1
  const targetPhase =
    waveType === 'transverse' ? Math.PI / 2 : direction === 1 ? 0 : Math.PI;
  const rawX = (direction * (omega * simTime - targetPhase)) / k;
  const shift = Math.ceil((0.4 - rawX) / wavelengthM);
  const xFirst = rawX + shift * wavelengthM;
  const xSecond = xFirst + wavelengthM;
  if (xFirst >= 0.2 && xSecond <= MEDIUM_LENGTH_M - 0.2) {
    return { firstX: xFirst, pair: [xFirst, xSecond] };
  }
  if (xFirst - wavelengthM >= 0.2 && xFirst <= MEDIUM_LENGTH_M - 0.2) {
    return { firstX: xFirst - wavelengthM, pair: [xFirst - wavelengthM, xFirst] };
  }
  const clampedSingle =
    xFirst <= MEDIUM_LENGTH_M - 0.2 ? xFirst : xFirst - wavelengthM;
  return { firstX: clampedSingle, pair: null };
}

export function SubExpTransverseLongitudinal({
  playIntent = DEFAULT_PLAY_INTENT,
  onRecordDataPoint,
  onObservationChange,
}: SubExpTransverseLongitudinalProps) {
  const [waveType, setWaveType] = useState<WaveType>('transverse');
  const [frequencyHz, setFrequencyHz] = useState<number>(2.0);
  const [amplitudeM, setAmplitudeM] = useState<number>(0.12);
  const [tensionN, setTensionN] = useState<number>(3.2);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [trackedXM, setTrackedXM] = useState<number>(2.0);
  const [showGuides, setShowGuides] = useState<boolean>(true);
  const [simTime, setSimTime] = useState<number>(0);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);
  const [isDraggingTracker, setIsDraggingTracker] = useState<boolean>(false);

  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 720,
    height: 280,
  });

  const prevStepCounterRef = useRef<number>(playIntent.stepCounter);
  const prevResetCounterRef = useRef<number>(playIntent.resetCounter);

  // 監聽外部 playIntent 單步與重設訊號（絕不在切換分頁或模式時自動播放）
  useEffect(() => {
    if (playIntent.stepCounter > prevStepCounterRef.current) {
      const stepsDelta = playIntent.stepCounter - prevStepCounterRef.current;
      prevStepCounterRef.current = playIntent.stepCounter;
      setSimTime((prev) => Number((prev + 0.05 * playIntent.speed * stepsDelta).toFixed(5)));
    } else {
      prevStepCounterRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed]);

  useEffect(() => {
    if (playIntent.resetCounter > prevResetCounterRef.current) {
      prevResetCounterRef.current = playIntent.resetCounter;
      setSimTime(0);
      setRecordedNotice(null);
    } else {
      prevResetCounterRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter]);

  // 僅當 playIntent.isPlaying === true 時啟動 requestAnimationFrame
  useEffect(() => {
    if (!playIntent.isPlaying) {
      return;
    }
    let rafId = 0;
    let lastTimestamp: number | null = null;

    const tick = (timestamp: number) => {
      if (lastTimestamp !== null) {
        const dt = Math.min(0.05, Math.max(0, (timestamp - lastTimestamp) / 1000));
        setSimTime((prev) => prev + dt * playIntent.speed);
      }
      lastTimestamp = timestamp;
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [playIntent.isPlaying, playIntent.speed]);

  // 偵測畫布尺寸變化以維持 HiDPI 銳利渲染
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

  // 純物理計算：張力波速、運動學參數、多質點取樣與單點振動歷程
  const kinematics = useMemo(
    () =>
      solveStringWaveFromTension({
        tensionN,
        linearDensityKgPerM: LINEAR_DENSITY_KG_PER_M,
        frequencyHz,
      }),
    [tensionN, frequencyHz],
  );

  const effectiveWavelengthM =
    kinematics.wavelengthState.kind === 'value' ? kinematics.wavelengthM : 2.0;

  const waveField = useMemo(
    () =>
      sampleWaveField(
        {
          waveType,
          amplitudeM,
          frequencyHz,
          wavelengthM: effectiveWavelengthM,
          direction,
        },
        {
          mediumLengthM: MEDIUM_LENGTH_M,
          particleCount: PARTICLE_COUNT,
          tS: simTime,
          trackedXM,
        },
      ),
    [waveType, amplitudeM, frequencyHz, effectiveWavelengthM, direction, simTime, trackedXM],
  );

  const ropeCurveField = useMemo(
    () =>
      sampleWaveField(
        {
          waveType,
          amplitudeM,
          frequencyHz,
          wavelengthM: effectiveWavelengthM,
          direction,
        },
        {
          mediumLengthM: MEDIUM_LENGTH_M,
          particleCount: CURVE_SAMPLE_COUNT,
          tS: simTime,
          trackedXM,
        },
      ),
    [waveType, amplitudeM, frequencyHz, effectiveWavelengthM, direction, simTime, trackedXM],
  );

  const trackedParticle: WaveFieldParticle | null = waveField.trackedParticle;

  const particleTimeSeries = useMemo(() => {
    const windowDurationS = 2.0;
    const startTS = Math.max(0, simTime - windowDurationS);
    return sampleParticleTimeSeries(
      {
        waveType,
        amplitudeM,
        frequencyHz,
        wavelengthM: effectiveWavelengthM,
        direction,
      },
      trackedParticle?.equilibriumX ?? trackedXM,
      {
        startTS,
        durationS: windowDurationS,
        sampleCount: 81,
      },
    );
  }, [waveType, amplitudeM, frequencyHz, effectiveWavelengthM, direction, simTime, trackedParticle, trackedXM]);

  // 回報觀察值給外層任務檢核（供 T11 過關任務串接）
  useEffect(() => {
    if (!onObservationChange || kinematics.wavelengthState.kind !== 'value' || !trackedParticle) {
      return;
    }
    onObservationChange({
      waveType,
      frequencyHz,
      amplitudeM,
      tensionN,
      speedMps: kinematics.speedMps,
      wavelengthM: kinematics.wavelengthM,
      periodS: kinematics.periodS,
      trackedXM: trackedParticle.equilibriumX,
      trackedDisplacementM:
        waveType === 'transverse' ? trackedParticle.dyM : trackedParticle.dxM,
      direction,
    });
  }, [
    onObservationChange,
    waveType,
    frequencyHz,
    amplitudeM,
    tensionN,
    kinematics,
    trackedParticle,
    direction,
  ]);

  // Canvas 繪圖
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

    const plotW = Math.max(80, width - CANVAS_PADDING.left - CANVAS_PADDING.right);
    const plotH = Math.max(80, height - CANVAS_PADDING.top - CANVAS_PADDING.bottom);
    const centerY = CANVAS_PADDING.top + plotH / 2;
    const maxVisualAmplitudeM = 0.16;
    const xToPx = (xM: number) => CANVAS_PADDING.left + (xM / MEDIUM_LENGTH_M) * plotW;
    const yToPx = (yM: number) => centerY - (yM / maxVisualAmplitudeM) * (plotH * 0.42);
    const longitudinalPxScale = (plotW / MEDIUM_LENGTH_M) * 1.0;

    // 背景與實驗室格線
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    for (let xM = 0; xM <= MEDIUM_LENGTH_M; xM += 0.5) {
      const px = xToPx(xM);
      ctx.beginPath();
      ctx.moveTo(px, CANVAS_PADDING.top - 10);
      ctx.lineTo(px, height - CANVAS_PADDING.bottom + 8);
      ctx.stroke();
    }
    for (const dyRatio of [-0.42, -0.21, 0.21, 0.42]) {
      const py = centerY + dyRatio * plotH;
      ctx.beginPath();
      ctx.moveTo(CANVAS_PADDING.left, py);
      ctx.lineTo(width - CANVAS_PADDING.right, py);
      ctx.stroke();
    }

    // 水平平衡中心軸
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(CANVAS_PADDING.left, centerY);
    ctx.lineTo(width - CANVAS_PADDING.right, centerY);
    ctx.stroke();
    ctx.restore();

    // 距離刻度尺標籤
    ctx.fillStyle = '#475569';
    ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let xM = 0; xM <= MEDIUM_LENGTH_M; xM += 1) {
      const px = xToPx(xM);
      ctx.fillText(`${xM} m`, px, height - CANVAS_PADDING.bottom + 12);
    }

    // 振源端標示（左側或右側依波行進方向）
    const sourceX = direction === 1 ? CANVAS_PADDING.left : width - CANVAS_PADDING.right;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(sourceX - 3, centerY - 26, 6, 52);

    // 追蹤質點平衡位置垂直虛線
    if (trackedParticle) {
      const eqPx = xToPx(trackedParticle.equilibriumX);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(eqPx, CANVAS_PADDING.top - 6);
      ctx.lineTo(eqPx, height - CANVAS_PADDING.bottom + 4);
      ctx.stroke();
      ctx.restore();

      if (showGuides && amplitudeM > 0) {
        if (waveType === 'transverse') {
          const topPy = yToPx(amplitudeM);
          const botPy = yToPx(-amplitudeM);
          ctx.save();
          ctx.strokeStyle = 'rgba(220, 38, 38, 0.35)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(eqPx, topPy);
          ctx.lineTo(eqPx, botPy);
          ctx.stroke();
          ctx.restore();
        } else {
          const leftPx = eqPx - amplitudeM * longitudinalPxScale;
          const rightPx = eqPx + amplitudeM * longitudinalPxScale;
          ctx.save();
          ctx.strokeStyle = 'rgba(220, 38, 38, 0.45)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(leftPx, centerY + 34);
          ctx.lineTo(rightPx, centerY + 34);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    if (waveType === 'transverse') {
      // 連續繩波曲線
      if (ropeCurveField.particles.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#0f766e';
        ctx.lineWidth = 3.2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ropeCurveField.particles.forEach((pt, idx) => {
          const px = xToPx(pt.xM);
          const py = yToPx(pt.yM);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      }

      // 介質質點圓珠
      for (const pt of waveField.particles) {
        if (pt.index === waveField.trackedIndex) continue;
        const px = xToPx(pt.xM);
        const py = yToPx(pt.yM);
        ctx.fillStyle = '#0f766e';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      // 縱波：先以柔和色帶標示密部與疏部
      if (amplitudeM > 0.005) {
        for (let i = 0; i < waveField.particles.length - 1; i++) {
          const a = waveField.particles[i];
          const b = waveField.particles[i + 1];
          const avgComp = (a.compressionNormalized + b.compressionNormalized) / 2;
          if (Math.abs(avgComp) > 0.45) {
            const x1 = xToPx(a.xM);
            const x2 = xToPx(b.xM);
            ctx.fillStyle =
              avgComp > 0 ? 'rgba(245, 158, 11, 0.16)' : 'rgba(56, 189, 248, 0.14)';
            ctx.fillRect(Math.min(x1, x2), centerY - 26, Math.abs(x2 - x1), 52);
          }
        }
      }

      // 繪製彈簧線圈幾何路徑（依據各質點真實瞬時位移 xM）
      const particles = waveField.particles;
      if (particles.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#0369a1';
        ctx.lineWidth = 2.1;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        const coilRadiusPx = 18;
        const subStepsPerSegment = 14;
        const turnsPerSegment = 1.5;

        for (let i = 0; i < particles.length - 1; i++) {
          const xStart = xToPx(particles[i].xM);
          const xEnd = xToPx(particles[i + 1].xM);
          for (let s = 0; s <= subStepsPerSegment; s++) {
            const frac = s / subStepsPerSegment;
            const px = xStart + (xEnd - xStart) * frac;
            const py =
              centerY + Math.sin(frac * Math.PI * 2 * turnsPerSegment) * coilRadiusPx;
            if (i === 0 && s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      // 彈簧各節點質點圓珠
      for (const pt of particles) {
        if (pt.index === waveField.trackedIndex) continue;
        const px = xToPx(pt.xM);
        ctx.fillStyle =
          pt.longitudinalZone === 'compression'
            ? '#b45309'
            : pt.longitudinalZone === 'rarefaction'
              ? '#0284c7'
              : '#334155';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(px, centerY, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 繪製波長 λ 與波前進方向導引標示
    if (showGuides) {
      const dirStartX = direction === 1 ? CANVAS_PADDING.left + 12 : width - CANVAS_PADDING.right - 12;
      const dirArrowX1 = direction === 1 ? dirStartX + 94 : dirStartX - 94;
      const dirArrowX2 = direction === 1 ? dirArrowX1 + 44 : dirArrowX1 - 44;
      drawPillLabel(
        ctx,
        '波前進方向 v',
        direction === 1 ? dirStartX + 42 : dirStartX - 42,
        16,
        {
          bgColor: 'rgba(241, 245, 249, 0.96)',
          borderColor: '#94a3b8',
          textColor: '#0f172a',
          canvasWidth: width,
        },
      );
      drawArrow(ctx, dirArrowX1, 16, dirArrowX2, 16, '#0f172a', 2.4, false);

      if (amplitudeM > 0.005) {
        const feature = findAdjacentFeaturePair(
          waveType,
          frequencyHz,
          effectiveWavelengthM,
          direction,
          simTime,
        );
        if (feature.pair) {
          const p1 = xToPx(feature.pair[0]);
          const p2 = xToPx(feature.pair[1]);
          const dimY =
            waveType === 'transverse' ? yToPx(amplitudeM) - 10 : centerY - 38;
          const clampedDimY = Math.max(46, dimY);
          drawArrow(ctx, p1, clampedDimY, p2, clampedDimY, '#0284c7', 2, true);
          drawPillLabel(
            ctx,
            `λ = ${effectiveWavelengthM.toFixed(2)} m`,
            (p1 + p2) / 2,
            clampedDimY - 14,
            {
              bgColor: 'rgba(224, 242, 254, 0.96)',
              borderColor: '#0284c7',
              textColor: '#0c4a6e',
              canvasWidth: width,
            },
          );
        }

        if (waveType === 'transverse') {
          // 選擇距離追蹤紅點較遠的波峰繪製振幅 A，避免與髮圈質點標籤重疊
          const baseCrest = feature.pair ? feature.pair[0] : feature.firstX;
          const candidateCrests: number[] = [];
          for (let n = -4; n <= 4; n++) {
            const cx = baseCrest + n * effectiveWavelengthM;
            if (cx >= 0.45 && cx <= MEDIUM_LENGTH_M - 0.85) {
              candidateCrests.push(cx);
            }
          }
          const trackX = trackedParticle?.equilibriumX ?? trackedXM;
          const crestX =
            candidateCrests.length > 0
              ? candidateCrests.reduce((best, curr) =>
                  Math.abs(curr - trackX) > Math.abs(best - trackX) ? curr : best,
                )
              : baseCrest;
          if (crestX >= 0.2 && crestX <= MEDIUM_LENGTH_M - 0.2) {
            const crestPx = xToPx(crestX);
            const peakPy = yToPx(amplitudeM);
            drawArrow(ctx, crestPx, centerY, crestPx, peakPy, '#7c3aed', 2, true);
            const labelOffset = crestPx > width - 120 ? -46 : 46;
            drawPillLabel(
              ctx,
              `A = ${amplitudeM.toFixed(2)} m`,
              crestPx + labelOffset,
              (centerY + peakPy) / 2,
              {
                bgColor: 'rgba(245, 243, 255, 0.95)',
                borderColor: '#7c3aed',
                textColor: '#4c1d95',
                canvasWidth: width,
              },
            );
          }
        } else {
          // 縱波密部與疏部文字標註（尋找最靠近畫面中央的一個密部與一個疏部）
          const centerIndex = Math.floor(waveField.particles.length / 2);
          let bestComp: WaveFieldParticle | null = null;
          let bestRare: WaveFieldParticle | null = null;
          let bestCompDist = Infinity;
          let bestRareDist = Infinity;
          for (const pt of waveField.particles) {
            if (pt.equilibriumX < 0.7 || pt.equilibriumX > MEDIUM_LENGTH_M - 0.7) continue;
            if (pt.compressionNormalized > 0.8) {
              const d = Math.abs(pt.index - centerIndex);
              if (d < bestCompDist) {
                bestCompDist = d;
                bestComp = pt;
              }
            } else if (pt.compressionNormalized < -0.8) {
              const d = Math.abs(pt.index - centerIndex);
              if (d < bestRareDist) {
                bestRareDist = d;
                bestRare = pt;
              }
            }
          }
          if (bestComp) {
            drawPillLabel(ctx, '密部', xToPx(bestComp.xM), centerY + 34, {
              bgColor: 'rgba(254, 243, 199, 0.96)',
              borderColor: '#d97706',
              textColor: '#92400e',
              canvasWidth: width,
            });
          }
          if (bestRare) {
            drawPillLabel(ctx, '疏部', xToPx(bestRare.xM), centerY + 34, {
              bgColor: 'rgba(224, 242, 254, 0.96)',
              borderColor: '#0284c7',
              textColor: '#075985',
              canvasWidth: width,
            });
          }
        }
      }
    }

    // 壓軸繪製：紅點標記單一介質質點（髮圈模型）與瞬時振動速度箭頭
    if (trackedParticle) {
      const tx = xToPx(trackedParticle.xM);
      const ty = waveType === 'transverse' ? yToPx(trackedParticle.yM) : centerY;

      // 速度箭頭顯示質點往復振動方向（垂直或水平）
      if (showGuides && Math.abs(trackedParticle.particleVelocityMps) > 0.05) {
        const vNorm = Math.max(
          -1,
          Math.min(1, trackedParticle.particleVelocityMps / Math.max(0.3, amplitudeM * 10)),
        );
        const arrowLen = Math.max(16, Math.abs(vNorm) * 34) * Math.sign(vNorm);
        if (waveType === 'transverse') {
          drawArrow(ctx, tx, ty, tx, ty - arrowLen, '#dc2626', 2.4, false);
        } else {
          drawArrow(ctx, tx, ty, tx + arrowLen, ty, '#dc2626', 2.4, false);
        }
      }

      // 髮圈模型紅點外環與實心紅點
      ctx.save();
      ctx.fillStyle = 'rgba(220, 38, 38, 0.16)';
      ctx.beginPath();
      ctx.arc(tx, ty, 15, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(tx, ty, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 髮圈中心小孔（強化「綁在繩/彈簧上的髮圈」意象）
      ctx.fillStyle = '#fef2f2';
      ctx.beginPath();
      ctx.arc(tx, ty, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const placeBelow = ty <= centerY;
      const labelY = placeBelow
        ? Math.min(height - 26, ty + 28)
        : Math.max(24, ty - 28);
      drawPillLabel(
        ctx,
        `髮圈質點 x₀=${trackedParticle.equilibriumX.toFixed(2)} m`,
        tx,
        labelY,
        {
          bgColor: 'rgba(254, 242, 242, 0.96)',
          borderColor: '#dc2626',
          textColor: '#991b1b',
          canvasWidth: width,
        },
      );
    }
  }, [
    canvasSize,
    waveType,
    amplitudeM,
    frequencyHz,
    effectiveWavelengthM,
    direction,
    simTime,
    showGuides,
    waveField,
    ropeCurveField,
    trackedParticle,
  ]);

  // 畫布指標點擊／拖曳直接切換紅點髮圈質點平衡位置
  const updateTrackerFromPointer = useCallback(
    (clientX: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const plotW = Math.max(80, rect.width - CANVAS_PADDING.left - CANVAS_PADDING.right);
      const relX = (clientX - rect.left - CANVAS_PADDING.left) / plotW;
      const rawXM = relX * MEDIUM_LENGTH_M;
      const clamped = Math.min(7.5, Math.max(0.5, rawXM));
      const snapped = Math.round(clamped * 4) / 4;
      setTrackedXM(snapped);
    },
    [],
  );

  const handleCanvasPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDraggingTracker(true);
    updateTrackerFromPointer(event.clientX);
  };

  const handleCanvasPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDraggingTracker) return;
    updateTrackerFromPointer(event.clientX);
  };

  const handleCanvasPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsDraggingTracker(false);
  };

  const handleRecordObservation = () => {
    if (!onRecordDataPoint || kinematics.wavelengthState.kind !== 'value') return;
    const point: DataPoint = {
      id: `m03-wave-${Date.now()}`,
      t: Number(simTime.toFixed(2)),
      series: {
        frequency_Hz: physicalValue(frequencyHz, { unit: 'Hz', precision: 1 }),
        wavelength_m: physicalValue(kinematics.wavelengthM, { unit: 'm', precision: 3 }),
        speed_mps: physicalValue(kinematics.speedMps, { unit: 'm/s', precision: 2 }),
        period_s: physicalValue(kinematics.periodS, { unit: 's', precision: 3 }),
      },
      note: `${waveType === 'transverse' ? '橫波' : '縱波'} F=${tensionN.toFixed(1)}N`,
    };
    onRecordDataPoint(point);
    setRecordedNotice(
      `已記錄：f=${frequencyHz.toFixed(1)} Hz，λ=${kinematics.wavelengthM.toFixed(3)} m`,
    );
  };

  const speedText = formatPhysicalState(kinematics.speedState).text;
  const wavelengthText = formatPhysicalState(kinematics.wavelengthState).text;
  const periodText = formatPhysicalState(kinematics.periodState).text;
  const dampingUnmodeled = formatPhysicalState(
    physicalUnmodeled('採理想無阻尼介質，波幅不隨距離衰減'),
  );

  const trackedDisp =
    trackedParticle === null
      ? 0
      : waveType === 'transverse'
        ? trackedParticle.dyM
        : trackedParticle.dxM;

  // 單一質點位移-時間迷你 SVG 曲線（驗證簡諧往復與平均位移為 0）
  const sparklinePath = useMemo(() => {
    const pts = particleTimeSeries.samples;
    if (pts.length < 2) return '';
    const w = 220;
    const h = 54;
    const t0 = pts[0].tS;
    const span = Math.max(0.1, pts[pts.length - 1].tS - t0);
    const maxA = 0.16;
    return pts
      .map((pt, idx) => {
        const sx = ((pt.tS - t0) / span) * w;
        const sy = h / 2 - (pt.displacementM / maxA) * (h * 0.42);
        return `${idx === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`;
      })
      .join(' ');
  }, [particleTimeSeries]);

  return (
    <div
      data-testid="m03-sub1-root"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden text-slate-900"
    >
      {/* 精簡單行頂部操作列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-300 bg-white px-2 py-1 shadow-sm">
        <div
          role="group"
          aria-label="波動類型切換"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
        >
          <button
            type="button"
            data-testid="wave-type-transverse"
            aria-pressed={waveType === 'transverse'}
            onClick={() => setWaveType('transverse')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors ${
              waveType === 'transverse'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            <Waves className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>橫波</span>
          </button>
          <button
            type="button"
            data-testid="wave-type-longitudinal"
            aria-pressed={waveType === 'longitudinal'}
            onClick={() => setWaveType('longitudinal')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors ${
              waveType === 'longitudinal'
                ? 'bg-sky-700 text-white shadow-sm'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            <ArrowLeftRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>縱波</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="wave-direction-toggle"
            aria-pressed={direction === 1}
            onClick={() => setDirection((prev) => (prev === 1 ? -1 : 1))}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            {direction === 1 ? (
              <>
                <ArrowRight className="h-4 w-4 text-teal-700" aria-hidden="true" />
                <span>向右 (+x)</span>
              </>
            ) : (
              <>
                <ArrowLeft className="h-4 w-4 text-teal-700" aria-hidden="true" />
                <span>向左 (-x)</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="wave-guides-toggle"
            aria-pressed={showGuides}
            onClick={() => setShowGuides((prev) => !prev)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-3 text-xs font-bold ${
              showGuides
                ? 'border-sky-300 bg-sky-50 text-sky-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {showGuides ? <Eye className="h-4 w-4 shrink-0" aria-hidden="true" /> : <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />}
            <span>導引標示</span>
          </button>

          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="wave-record-point"
              onClick={handleRecordObservation}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white shadow-sm hover:bg-emerald-800"
            >
              <ClipboardPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>記錄</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 100% 滿寬巨幅波動畫布主舞台 */}
      <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
        {/* 教室投影級大字讀數條 */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 font-mono">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-base font-extrabold text-slate-900 sm:text-lg">
              v = <span data-testid="wave-speed-readout">{speedText}</span>
            </span>
            <span className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-1 text-base font-extrabold text-sky-900 sm:text-lg">
              λ = <span data-testid="wave-wavelength-readout">{wavelengthText}</span>
            </span>
            <span className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-1 text-base font-extrabold text-teal-900 sm:text-lg">
              T = <span data-testid="wave-period-readout">{periodText}</span>
            </span>
            <span className="rounded-xl border border-red-200 bg-red-50 px-3 py-1 text-base font-extrabold text-red-900 sm:text-lg">
              <span data-testid="tracked-particle-displacement">
                {waveType === 'transverse' ? 'Δy' : 'Δx'} = {trackedDisp >= 0 ? '+' : ''}
                {trackedDisp.toFixed(3)} m
              </span>
            </span>
          </div>

          <span
            data-testid="wave-play-state-badge"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${
              playIntent.isPlaying
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-slate-300 bg-slate-50 text-slate-700'
            }`}
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            {playIntent.isPlaying ? `${playIntent.speed}×` : '暫停'}
          </span>
        </div>

        <div
          ref={canvasContainerRef}
          className="relative flex-1 min-h-[220px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50/75"
        >
          <canvas
            ref={canvasRef}
            data-testid="wave-field-canvas"
            aria-label="橫波與縱波介質質點追蹤畫布，點擊或拖曳可移動紅點髮圈質點"
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            className="block h-full w-full cursor-crosshair touch-none"
          />
        </div>
      </div>

      {/* 底部單排精簡滑桿控制列 */}
      <div className="shrink-0 grid grid-cols-2 gap-2 rounded-2xl border border-slate-300 bg-white px-3 py-1.5 shadow-sm lg:grid-cols-4">
        <label className="flex min-h-[44px] items-center gap-2 text-xs font-bold text-slate-800">
          <span className="shrink-0 font-mono text-teal-800">f {frequencyHz.toFixed(1)}Hz</span>
          <input
            type="range"
            data-testid="wave-frequency-slider"
            min={0.5}
            max={3.0}
            step={0.1}
            value={frequencyHz}
            onChange={(e) => setFrequencyHz(Number(e.target.value))}
            className="h-11 min-w-0 flex-1 cursor-pointer accent-teal-700 touch-none"
          />
        </label>

        <label className="flex min-h-[44px] items-center gap-2 text-xs font-bold text-slate-800">
          <span className="shrink-0 font-mono text-purple-800">A {amplitudeM.toFixed(2)}m</span>
          <input
            type="range"
            data-testid="wave-amplitude-slider"
            min={0}
            max={0.15}
            step={0.01}
            value={amplitudeM}
            onChange={(e) => setAmplitudeM(Number(e.target.value))}
            className="h-11 min-w-0 flex-1 cursor-pointer accent-purple-700 touch-none"
          />
        </label>

        <label className="flex min-h-[44px] items-center gap-2 text-xs font-bold text-slate-800">
          <span className="shrink-0 font-mono text-sky-800">F {tensionN.toFixed(1)}N</span>
          <input
            type="range"
            data-testid="wave-tension-slider"
            min={1.8}
            max={12.8}
            step={0.2}
            value={tensionN}
            onChange={(e) => setTensionN(Number(e.target.value))}
            className="h-11 min-w-0 flex-1 cursor-pointer accent-sky-700 touch-none"
          />
        </label>

        <label className="flex min-h-[44px] items-center gap-2 text-xs font-bold text-slate-800">
          <span className="shrink-0 font-mono text-red-700">x₀ {trackedXM.toFixed(1)}m</span>
          <input
            type="range"
            data-testid="wave-tracker-slider"
            min={0.5}
            max={7.5}
            step={0.25}
            value={trackedXM}
            onChange={(e) => setTrackedXM(Number(e.target.value))}
            className="h-11 min-w-0 flex-1 cursor-pointer accent-red-600 touch-none"
          />
        </label>
      </div>
      {recordedNotice ? <span className="sr-only">{recordedNotice}</span> : null}
      {sparklinePath ? <span className="sr-only">{dampingUnmodeled.text}</span> : null}
    </div>
  );
}
