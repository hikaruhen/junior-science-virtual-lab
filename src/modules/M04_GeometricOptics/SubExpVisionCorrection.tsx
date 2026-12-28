import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPlus,
  Eye,
  Glasses,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  evaluateEyeCorrection,
  type EyeVisionType,
} from '../../engines/opticsEngine';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';

export type CorrectiveLensOption = 'none' | 'concave_lens' | 'convex_lens';

export interface SubExpVisionCorrectionObservation {
  visionType: EyeVisionType;
  selectedLens: CorrectiveLensOption;
  lensFocalLengthCm: number;
  isCorrected: boolean;
  isFocusOnRetina: boolean;
  focusRelativeOffsetCm: number;
  feedbackZh: string;
}

export interface SubExpVisionCorrectionProps {
  playIntent?: PlayIntentState;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpVisionCorrectionObservation) => void;
}

const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);

const SVG_WIDTH = 760;
const SVG_HEIGHT = 340;
const AXIS_Y = 170;
const GLASSES_X = 215;
const CORNEA_X = 335;
const CRYSTALLINE_X = 375;
const NORMAL_RETINA_X = 605;
const MATCHED_FOCAL_CM = 20;
const BASE_DEFOCUS_PX = 58;

const VISION_OPTIONS: readonly {
  id: EyeVisionType;
  label: string;
  desc: string;
}[] = [
  { id: 'normal', label: '正常眼', desc: '平行光剛好匯聚於視網膜' },
  { id: 'myopia', label: '近視眼', desc: '焦點落於視網膜前方' },
  { id: 'hyperopia', label: '遠視眼', desc: '焦點落於視網膜後方' },
] as const;

const LENS_OPTIONS: readonly {
  id: CorrectiveLensOption;
  label: string;
  desc: string;
}[] = [
  { id: 'none', label: '無鏡片', desc: '裸眼直接觀察' },
  { id: 'concave_lens', label: '凹透鏡', desc: '發散光線（焦點後移）' },
  { id: 'convex_lens', label: '凸透鏡', desc: '會聚光線（焦點前移）' },
] as const;

const RAY_OFFSETS_Y = [-52, -26, 0, 26, 52] as const;

export function SubExpVisionCorrection({
  playIntent = DEFAULT_PLAY_INTENT,
  onRecordDataPoint,
  onObservationChange,
}: SubExpVisionCorrectionProps) {
  const [visionType, setVisionType] = useState<EyeVisionType>('myopia');
  const [selectedLens, setSelectedLens] = useState<CorrectiveLensOption>('none');
  const [lensFocalLengthCm, setLensFocalLengthCm] = useState<number>(20);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);
  const [pulsePhase, setPulsePhase] = useState<number>(0);

  const prevResetRef = useRef<number>(playIntent.resetCounter);
  const prevStepRef = useRef<number>(playIntent.stepCounter);

  useEffect(() => {
    if (playIntent.resetCounter > prevResetRef.current) {
      prevResetRef.current = playIntent.resetCounter;
      setVisionType('myopia');
      setSelectedLens('none');
      setLensFocalLengthCm(20);
      setRecordedNotice(null);
      setPulsePhase(0);
    } else {
      prevResetRef.current = playIntent.resetCounter;
    }
  }, [playIntent.resetCounter]);

  useEffect(() => {
    if (playIntent.stepCounter > prevStepRef.current) {
      const delta = playIntent.stepCounter - prevStepRef.current;
      prevStepRef.current = playIntent.stepCounter;
      setPulsePhase((prev) => (prev + 6 * playIntent.speed * delta) % 24);
    } else {
      prevStepRef.current = playIntent.stepCounter;
    }
  }, [playIntent.stepCounter, playIntent.speed]);

  useEffect(() => {
    if (!playIntent.isPlaying) return;
    let frameId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      setPulsePhase((prev) => (prev + dt * 36 * playIntent.speed) % 24);
      frameId = window.requestAnimationFrame(tick);
    };
    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [playIntent.isPlaying, playIntent.speed]);

  const correctionEval = useMemo(
    () => evaluateEyeCorrection(visionType, selectedLens),
    [visionType, selectedLens],
  );

  // 計算眼球解剖幾何與光線匯聚點
  const opticsGeo = useMemo(() => {
    const retinaX =
      visionType === 'myopia'
        ? NORMAL_RETINA_X + 18
        : visionType === 'hyperopia'
          ? NORMAL_RETINA_X - 18
          : NORMAL_RETINA_X;

    // 裸眼焦點位置（相對於正常眼視網膜）
    const bareFocusX =
      visionType === 'myopia'
        ? retinaX - BASE_DEFOCUS_PX
        : visionType === 'hyperopia'
          ? retinaX + BASE_DEFOCUS_PX
          : retinaX;

    // 鏡片光焦度（焦距越短，偏折能力越強）
    const lensPowerScale = MATCHED_FOCAL_CM / lensFocalLengthCm;
    const deltaX =
      selectedLens === 'none'
        ? 0
        : selectedLens === 'concave_lens'
          ? BASE_DEFOCUS_PX * lensPowerScale
          : -BASE_DEFOCUS_PX * lensPowerScale;

    const focusX = bareFocusX + deltaX;
    const offsetPx = focusX - retinaX;
    const focusRelativeOffsetCm = Number((offsetPx / 120).toFixed(2));
    const isFocusOnRetina = Math.abs(offsetPx) <= 8;

    // 每一條入射平行光經過眼鏡與水晶體後的軌跡計算
    const rayPaths = RAY_OFFSETS_Y.map((yOff) => {
      const startY = AXIS_Y + yOff;
      // 經矯正鏡片後，在水晶體處的高度變化（凹透鏡發散向上外擴，凸透鏡會聚向內縮）
      const bendFactor =
        selectedLens === 'none'
          ? 0
          : selectedLens === 'concave_lens'
            ? 0.24 * lensPowerScale
            : -0.24 * lensPowerScale;
      const lensHitY = startY;
      const crystallineHitY = AXIS_Y + yOff * (1 + bendFactor);

      // 過水晶體後直指 (focusX, AXIS_Y)，並延伸至視網膜或眼球後方
      const slope = (AXIS_Y - crystallineHitY) / Math.max(40, focusX - CRYSTALLINE_X);
      const retinaHitY = crystallineHitY + slope * (retinaX - CRYSTALLINE_X);
      const endX = Math.max(retinaX, Math.min(725, focusX + 26));
      const endY = crystallineHitY + slope * (endX - CRYSTALLINE_X);

      return {
        yOff,
        startY,
        lensHitY,
        crystallineHitY,
        retinaHitY,
        endX,
        endY,
      };
    });

    const blurRadiusPx = isFocusOnRetina
      ? 0
      : Math.min(6, Math.abs(offsetPx) / 14);
    const retinalSpreadPx = Math.abs(rayPaths[0].retinaHitY - AXIS_Y);

    return {
      retinaX,
      bareFocusX,
      focusX,
      offsetPx,
      focusRelativeOffsetCm,
      isFocusOnRetina,
      rayPaths,
      blurRadiusPx,
      retinalSpreadPx,
    };
  }, [visionType, selectedLens, lensFocalLengthCm]);

  const effectiveCorrected = correctionEval.isCorrected && opticsGeo.isFocusOnRetina;

  useEffect(() => {
    onObservationChange?.({
      visionType,
      selectedLens,
      lensFocalLengthCm,
      isCorrected: correctionEval.isCorrected,
      isFocusOnRetina: opticsGeo.isFocusOnRetina,
      focusRelativeOffsetCm: opticsGeo.focusRelativeOffsetCm,
      feedbackZh: correctionEval.feedbackZh,
    });
  }, [
    onObservationChange,
    visionType,
    selectedLens,
    lensFocalLengthCm,
    correctionEval,
    opticsGeo.isFocusOnRetina,
    opticsGeo.focusRelativeOffsetCm,
  ]);

  const handleRecordPoint = () => {
    if (!onRecordDataPoint) return;
    const visionLabel = VISION_OPTIONS.find((v) => v.id === visionType)?.label ?? '';
    const lensLabel = LENS_OPTIONS.find((l) => l.id === selectedLens)?.label ?? '';
    const point: DataPoint = {
      id: `m04-eye-${Date.now()}`,
      t: selectedLens === 'none' ? 0 : lensFocalLengthCm,
      series: {
        lens_focal_cm:
          selectedLens === 'none'
            ? physicalValue(0, { unit: 'cm', precision: 0 })
            : physicalValue(
                selectedLens === 'concave_lens' ? -lensFocalLengthCm : lensFocalLengthCm,
                { unit: 'cm', precision: 0 },
              ),
        focus_offset_cm: physicalValue(opticsGeo.focusRelativeOffsetCm, {
          unit: 'cm',
          precision: 2,
        }),
      },
      note: `${visionLabel} + ${lensLabel}（${effectiveCorrected ? '對焦視網膜' : '未對準'}）`,
    };
    onRecordDataPoint(point);
    setRecordedNotice(`已記錄：${visionLabel} 配戴 ${lensLabel}（偏移 ${opticsGeo.focusRelativeOffsetCm.toFixed(2)} cm）`);
  };

  const unmodeledNotice = formatPhysicalState(
    physicalUnmodeled('像散角膜散光與老花眼調節肌力未納入本簡化薄透鏡模型'),
  );
  const pulseOffset = -pulsePhase;
  const eyeballCenterX = (CORNEA_X + opticsGeo.retinaX) / 2 + 12;
  const eyeballRx = (opticsGeo.retinaX - CORNEA_X) / 2 + 18;

  return (
    <div data-testid="m04-sub3-root" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden text-slate-900">
      {/* 眼球視力狀態選擇列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
        <div role="tablist" aria-label="眼球視力狀態" className="flex flex-wrap items-center gap-1">
          {VISION_OPTIONS.map((v) => {
            const active = visionType === v.id;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                data-testid={`eye-vision-${v.id}`}
                aria-selected={active}
                onClick={() => {
                  setVisionType(v.id);
                  setRecordedNotice(null);
                }}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-1 text-left ${
                  active
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span className="text-xs font-bold whitespace-nowrap">{v.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {recordedNotice ? (
            <span
              data-testid="eye-recorded-notice"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-900"
            >
              {recordedNotice}
            </span>
          ) : null}

          {onRecordDataPoint ? (
            <button
              type="button"
              data-testid="eye-record-btn"
              onClick={handleRecordPoint}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border border-emerald-700 bg-emerald-700 px-3 text-xs font-bold text-white shadow-sm hover:bg-emerald-800"
            >
              <ClipboardPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>記錄矯正</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 全幅深色光學暗房眼球切面畫布 */}
      <div
        data-testid="eye-correction-canvas"
        data-canvas-theme="dark-exception"
        className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border-2 border-slate-800 bg-slate-950 text-slate-100 shadow-md"
      >
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <Eye className="h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" />
            <span className="flex items-baseline gap-1.5 text-xs font-bold text-cyan-300">
              焦點偏移
              <span
                data-testid="eye-readout-offset"
                className="font-mono text-lg sm:text-xl font-extrabold text-white tabular-nums"
              >
                {opticsGeo.isFocusOnRetina
                  ? '0.00 cm'
                  : `${opticsGeo.focusRelativeOffsetCm > 0 ? '+' : ''}${opticsGeo.focusRelativeOffsetCm.toFixed(2)} cm`}
              </span>
            </span>
            <span data-testid="eye-readout-feedback" className="text-sm font-bold text-emerald-200">
              {correctionEval.feedbackZh}
            </span>
          </div>

          <span
            data-testid="eye-correction-status-badge"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
              effectiveCorrected
                ? 'border-emerald-400 bg-emerald-950/90 text-emerald-200'
                : 'border-amber-400 bg-amber-950/90 text-amber-200'
            }`}
          >
            {effectiveCorrected ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <XCircle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            )}
            <span>
              {effectiveCorrected
                ? '精準對焦視網膜'
                : opticsGeo.offsetPx < -8
                  ? '焦點落於視網膜前'
                  : '焦點落於視網膜後'}
            </span>
          </span>
        </div>

        <div className="lab-grid-dark relative flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden p-1">
          <svg
            data-testid="eye-correction-svg"
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full max-h-full select-none"
            role="img"
            aria-label="眼球水晶體與凹／凸透鏡視力矯正光路圖"
          >
            <defs>
              <filter id="eye-ray-glow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="2.4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* 光軸 */}
            <line
              x1={20}
              y1={AXIS_Y}
              x2={SVG_WIDTH - 20}
              y2={AXIS_Y}
              stroke="#64748b"
              strokeWidth={1.3}
              strokeDasharray="6 4"
            />
            <text x={32} y={32} fill="#94a3b8" fontSize={11.5} fontWeight={700}>
              來自遠處物體的平行光束
            </text>

            {/* 矯正鏡片（置於眼前） */}
            {selectedLens === 'concave_lens' ? (
              <g data-testid="eye-placed-concave_lens">
                <path
                  d={`M ${GLASSES_X - 13} ${AXIS_Y - 76} L ${GLASSES_X + 13} ${AXIS_Y - 76} Q ${GLASSES_X + 2} ${AXIS_Y} ${GLASSES_X + 13} ${AXIS_Y + 76} L ${GLASSES_X - 13} ${AXIS_Y + 76} Q ${GLASSES_X - 2} ${AXIS_Y} ${GLASSES_X - 13} ${AXIS_Y - 76} Z`}
                  fill="#38bdf8"
                  fillOpacity={0.32}
                  stroke="#7dd3fc"
                  strokeWidth={2}
                />
                <text x={GLASSES_X} y={AXIS_Y - 88} textAnchor="middle" fill="#bae6fd" fontSize={11} fontWeight={700}>
                  凹透鏡 (f = -{lensFocalLengthCm} cm)
                </text>
              </g>
            ) : selectedLens === 'convex_lens' ? (
              <g data-testid="eye-placed-convex_lens">
                <path
                  d={`M ${GLASSES_X} ${AXIS_Y - 76} Q ${GLASSES_X + 18} ${AXIS_Y} ${GLASSES_X} ${AXIS_Y + 76} Q ${GLASSES_X - 18} ${AXIS_Y} ${GLASSES_X} ${AXIS_Y - 76} Z`}
                  fill="#38bdf8"
                  fillOpacity={0.32}
                  stroke="#7dd3fc"
                  strokeWidth={2}
                />
                <text x={GLASSES_X} y={AXIS_Y - 88} textAnchor="middle" fill="#bae6fd" fontSize={11} fontWeight={700}>
                  凸透鏡 (f = +{lensFocalLengthCm} cm)
                </text>
              </g>
            ) : (
              <g data-testid="eye-placed-none">
                <line
                  x1={GLASSES_X}
                  y1={AXIS_Y - 72}
                  x2={GLASSES_X}
                  y2={AXIS_Y + 72}
                  stroke="#475569"
                  strokeWidth={1.2}
                  strokeDasharray="4 4"
                />
                <text x={GLASSES_X} y={AXIS_Y - 84} textAnchor="middle" fill="#94a3b8" fontSize={11} fontWeight={600}>
                  未配戴鏡片
                </text>
              </g>
            )}

            {/* 眼球外廓與玻璃體 */}
            <ellipse
              cx={eyeballCenterX}
              cy={AXIS_Y}
              rx={eyeballRx}
              ry={108}
              fill="#0f172a"
              fillOpacity={0.72}
              stroke="#475569"
              strokeWidth={2.5}
            />

            {/* 角膜前凸弧 */}
            <path
              d={`M ${CORNEA_X + 16} ${AXIS_Y - 68} Q ${CORNEA_X - 18} ${AXIS_Y} ${CORNEA_X + 16} ${AXIS_Y + 68}`}
              fill="#1e293b"
              fillOpacity={0.5}
              stroke="#94a3b8"
              strokeWidth={2.4}
            />

            {/* 水晶體（隨近／遠視折射力差異調整厚度） */}
            {(() => {
              const lensBulge =
                visionType === 'myopia' ? 20 : visionType === 'hyperopia' ? 10 : 15;
              return (
                <g>
                  <path
                    d={`M ${CRYSTALLINE_X} ${AXIS_Y - 58} Q ${CRYSTALLINE_X + lensBulge} ${AXIS_Y} ${CRYSTALLINE_X} ${AXIS_Y + 58} Q ${CRYSTALLINE_X - lensBulge} ${AXIS_Y} ${CRYSTALLINE_X} ${AXIS_Y - 58} Z`}
                    fill="#38bdf8"
                    fillOpacity={0.28}
                    stroke="#bae6fd"
                    strokeWidth={1.8}
                  />
                  <text
                    x={CRYSTALLINE_X}
                    y={AXIS_Y + 84}
                    textAnchor="middle"
                    fill="#cbd5e1"
                    fontSize={11}
                    fontWeight={700}
                  >
                    水晶體
                  </text>
                </g>
              );
            })()}

            {/* 視網膜高亮曲線 */}
            <path
              d={`M ${opticsGeo.retinaX - 16} ${AXIS_Y - 84} Q ${opticsGeo.retinaX + 14} ${AXIS_Y} ${opticsGeo.retinaX - 16} ${AXIS_Y + 84}`}
              fill="none"
              stroke={effectiveCorrected ? '#34d399' : '#fbbf24'}
              strokeWidth={4.5}
              strokeLinecap="round"
            />
            <text
              x={opticsGeo.retinaX - 10}
              y={AXIS_Y + 102}
              textAnchor="middle"
              fill={effectiveCorrected ? '#6ee7b7' : '#fde68a'}
              fontSize={11.5}
              fontWeight={700}
            >
              視網膜
            </text>

            {/* 平行光經過矯正鏡片與水晶體之追跡光線 */}
            {opticsGeo.rayPaths.map((r) => (
              <g key={r.yOff}>
                {/* 空氣平行段 -> 鏡片 */}
                <line
                  x1={34}
                  y1={r.startY}
                  x2={GLASSES_X}
                  y2={r.lensHitY}
                  stroke="#fbbf24"
                  strokeWidth={2.5}
                  filter="url(#eye-ray-glow)"
                  strokeDasharray={
                    playIntent.isPlaying || playIntent.stepCounter > 0 ? '12 8' : undefined
                  }
                  strokeDashoffset={
                    playIntent.isPlaying || playIntent.stepCounter > 0 ? pulseOffset : undefined
                  }
                />
                {/* 鏡片 -> 水晶體 */}
                <line
                  x1={GLASSES_X}
                  y1={r.lensHitY}
                  x2={CRYSTALLINE_X}
                  y2={r.crystallineHitY}
                  stroke="#fbbf24"
                  strokeWidth={2.5}
                  filter="url(#eye-ray-glow)"
                />
                {/* 水晶體 -> 焦點與延伸至視網膜 */}
                <line
                  x1={CRYSTALLINE_X}
                  y1={r.crystallineHitY}
                  x2={r.endX}
                  y2={r.endY}
                  stroke="#22d3ee"
                  strokeWidth={2.5}
                  filter="url(#eye-ray-glow)"
                />
              </g>
            ))}

            {/* 視網膜上模糊光斑範圍提示 */}
            {!opticsGeo.isFocusOnRetina ? (
              <line
                x1={opticsGeo.retinaX}
                y1={AXIS_Y - Math.min(55, Math.max(8, opticsGeo.retinalSpreadPx))}
                x2={opticsGeo.retinaX}
                y2={AXIS_Y + Math.min(55, Math.max(8, opticsGeo.retinalSpreadPx))}
                stroke="#fb7185"
                strokeWidth={5}
                strokeOpacity={0.75}
                strokeLinecap="round"
              />
            ) : null}

            {/* 焦點位置亮點 */}
            <circle
              cx={Math.min(730, opticsGeo.focusX)}
              cy={AXIS_Y}
              r={6.5}
              fill={effectiveCorrected ? '#34d399' : '#fb7185'}
              stroke="#ffffff"
              strokeWidth={1.8}
            />
            <text
              x={Math.min(705, opticsGeo.focusX)}
              y={AXIS_Y + 26}
              textAnchor="middle"
              fill={effectiveCorrected ? '#6ee7b7' : '#fda4af'}
              fontSize={11.5}
              fontWeight={700}
            >
              焦點 F
            </text>

            {/* 視網膜成像清晰度對照小視窗 */}
            <g transform="translate(652, 24)">
              <rect
                x={0}
                y={0}
                width={90}
                height={96}
                rx={10}
                fill="#020617"
                stroke={effectiveCorrected ? '#34d399' : '#475569'}
                strokeWidth={1.6}
              />
              <text x={45} y={18} textAnchor="middle" fill="#cbd5e1" fontSize={10} fontWeight={700}>
                視網膜視標
              </text>
              <text
                x={45}
                y={64}
                textAnchor="middle"
                fill="#ffffff"
                fontSize={36}
                fontWeight={900}
                fontFamily="ui-monospace, monospace"
                style={{
                  filter:
                    opticsGeo.blurRadiusPx > 0
                      ? `blur(${opticsGeo.blurRadiusPx.toFixed(1)}px)`
                      : undefined,
                }}
              >
                E
              </text>
              <text
                x={45}
                y={86}
                textAnchor="middle"
                fill={effectiveCorrected ? '#6ee7b7' : '#fda4af'}
                fontSize={10}
                fontWeight={700}
              >
                {opticsGeo.isFocusOnRetina ? '清晰成像' : '失焦模糊'}
              </text>
            </g>
          </svg>
        </div>
      </div>

      {/* 底部精簡矯正鏡片與焦距控制列 */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <Glasses className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
          <div className="flex flex-wrap items-center gap-1">
            {LENS_OPTIONS.map((lens) => {
              const active = selectedLens === lens.id;
              return (
                <button
                  key={lens.id}
                  type="button"
                  data-testid={`eye-lens-${lens.id}`}
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedLens(lens.id);
                    setRecordedNotice(null);
                  }}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center rounded-xl border px-3 py-1 text-xs font-bold transition-colors ${
                    active
                      ? 'border-sky-700 bg-sky-700 text-white shadow-sm'
                      : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <span>{lens.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex min-w-[200px] flex-1 items-center gap-2 text-xs font-bold text-slate-800">
          <span className="shrink-0">鏡片焦距 |f|</span>
          <input
            type="range"
            data-testid="eye-focal-slider"
            min={10}
            max={40}
            step={2}
            disabled={selectedLens === 'none'}
            value={lensFocalLengthCm}
            onChange={(e) => setLensFocalLengthCm(Number(e.target.value))}
            className="h-11 flex-1 cursor-pointer accent-sky-600 disabled:opacity-45"
            aria-label="調整矯正鏡片焦距"
          />
          <span className="w-16 shrink-0 text-right font-mono text-sm font-extrabold text-sky-700 tabular-nums">
            {selectedLens === 'none'
              ? '—'
              : `${selectedLens === 'concave_lens' ? '-' : '+'}${lensFocalLengthCm} cm`}
          </span>
        </label>
        <span className="sr-only">
          <Sparkles aria-hidden="true" />
          {unmodeledNotice.text}
        </span>
      </div>
    </div>
  );
}
