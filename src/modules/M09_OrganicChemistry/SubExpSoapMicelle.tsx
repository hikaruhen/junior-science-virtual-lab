import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Beaker,
  CheckCircle2,
  ClipboardPlus,
  Droplets,
  Flame,
  Layers,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  formatPhysicalState,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  MICELLE_MIN_AGITATION,
  MICELLE_THRESHOLD_PCT,
  SALTING_OUT_THRESHOLD_ML,
  computeMicelleCleaningState,
  computeSaltingOutState,
  computeSaponificationState,
} from './m09Engine';

export interface SoapMicelleObservation {
  naohAdded: boolean;
  ethanolAdded: boolean;
  temperatureC: number;
  stirringMinutes: number;
  saponificationComplete: boolean;
  saturatedBrineAddedMl: number;
  soapPrecipitated: boolean;
  surfactantConcentrationPct: number;
  agitationLevel01: number;
  oilRemovedRatio01: number;
  emulsified: boolean;
  hardWaterCompared: boolean;
}

export interface SubExpSoapMicelleProps {
  playIntent?: PlayIntentState;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObserved?: (obs: SoapMicelleObservation) => void;
}

type WaterHardnessMode = 'soft' | 'hard';

function drawSurfactantMolecule(
  ctx: CanvasRenderingContext2D,
  tailX: number,
  tailY: number,
  angleOutward: number,
  tailLength: number,
) {
  const ux = Math.cos(angleOutward);
  const uy = Math.sin(angleOutward);
  const px = -uy;
  const py = ux;

  // 親油端（疏水碳氫長鏈：橘黃色鋸齒尾，朝向油滴內部）
  ctx.beginPath();
  ctx.moveTo(tailX, tailY);
  const segments = 4;
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const wave = i === segments ? 0 : (i % 2 === 0 ? 1 : -1) * 2.5;
    ctx.lineTo(
      tailX + ux * tailLength * t + px * wave,
      tailY + uy * tailLength * t + py * wave,
    );
  }
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 親水端（離子頭：藍綠色圓頭，朝向外側水分子）
  const headX = tailX + ux * (tailLength + 4);
  const headY = tailY + uy * (tailLength + 4);
  ctx.beginPath();
  ctx.arc(headX, headY, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = '#0284c7';
  ctx.fill();
  ctx.strokeStyle = '#0c4a6e';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 7px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('−', headX, headY + 0.5);
}

export function SubExpSoapMicelle({
  playIntent,
  onRecordDataPoint,
  onObserved,
}: SubExpSoapMicelleProps) {
  // 區塊 A：肥皂皂化與鹽析狀態
  const [oilVolumeMl] = useState<number>(20);
  const [naohAdded, setNaohAdded] = useState<boolean>(false);
  const [ethanolAdded, setEthanolAdded] = useState<boolean>(false);
  const [temperatureC, setTemperatureC] = useState<number>(25);
  const [stirringMinutes, setStirringMinutes] = useState<number>(0);
  const [saturatedBrineAddedMl, setSaturatedBrineAddedMl] = useState<number>(0);

  // 區塊 B：微胞乳化去污與硬水比較狀態
  const [surfactantConcentrationPct, setSurfactantConcentrationPct] =
    useState<number>(0);
  const [agitationLevel01, setAgitationLevel01] = useState<number>(0.8);
  const [waterHardness, setWaterHardness] = useState<WaterHardnessMode>('soft');
  const [hardWaterCompared, setHardWaterCompared] = useState<boolean>(false);
  const [recordCount, setRecordCount] = useState<number>(0);
  const [activeSection, setActiveSection] = useState<'saponification' | 'micelle'>(
    'saponification',
  );

  const micelleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevStepRef = useRef<number>(playIntent?.stepCounter ?? 0);

  // 頂部播放／單步控制聯動皂化攪拌加熱進度
  useEffect(() => {
    if (!playIntent?.isPlaying || !naohAdded) return;
    const timer = window.setInterval(() => {
      setTemperatureC((t) => Math.min(80, t + 4 * playIntent.speed));
      setStirringMinutes((m) => Math.min(30, m + 2 * playIntent.speed));
    }, 350);
    return () => window.clearInterval(timer);
  }, [playIntent?.isPlaying, playIntent?.speed, naohAdded]);

  useEffect(() => {
    if (!playIntent) return;
    if (playIntent.stepCounter !== prevStepRef.current) {
      prevStepRef.current = playIntent.stepCounter;
      if (naohAdded) {
        setTemperatureC((t) => Math.min(80, t + 10));
        setStirringMinutes((m) => Math.min(30, m + 5));
      }
    }
  }, [playIntent, naohAdded]);

  const sapResult = useMemo(
    () =>
      computeSaponificationState({
        oilVolumeMl,
        naohAdded,
        ethanolAdded,
        temperatureC,
        stirringMinutes,
      }),
    [oilVolumeMl, naohAdded, ethanolAdded, temperatureC, stirringMinutes],
  );

  const saltResult = useMemo(
    () =>
      computeSaltingOutState({
        saponifiedMixtureReady: sapResult.saponificationComplete,
        saturatedBrineAddedMl,
      }),
    [sapResult.saponificationComplete, saturatedBrineAddedMl],
  );

  const micelleResult = useMemo(
    () =>
      computeMicelleCleaningState({
        surfactantConcentrationPct,
        agitationLevel01,
      }),
    [surfactantConcentrationPct, agitationLevel01],
  );

  const emitObservation = (overrides?: {
    naohAdded?: boolean;
    ethanolAdded?: boolean;
    temperatureC?: number;
    stirringMinutes?: number;
    saturatedBrineAddedMl?: number;
    surfactantConcentrationPct?: number;
    agitationLevel01?: number;
    hardWaterCompared?: boolean;
  }) => {
    const nextNaoh = overrides?.naohAdded ?? naohAdded;
    const nextEthanol = overrides?.ethanolAdded ?? ethanolAdded;
    const nextTemp = overrides?.temperatureC ?? temperatureC;
    const nextStir = overrides?.stirringMinutes ?? stirringMinutes;
    const nextBrine = overrides?.saturatedBrineAddedMl ?? saturatedBrineAddedMl;
    const nextConc =
      overrides?.surfactantConcentrationPct ?? surfactantConcentrationPct;
    const nextAgit = overrides?.agitationLevel01 ?? agitationLevel01;
    const nextHard = overrides?.hardWaterCompared ?? hardWaterCompared;

    const nextSap = computeSaponificationState({
      oilVolumeMl,
      naohAdded: nextNaoh,
      ethanolAdded: nextEthanol,
      temperatureC: nextTemp,
      stirringMinutes: nextStir,
    });
    const nextSalt = computeSaltingOutState({
      saponifiedMixtureReady: nextSap.saponificationComplete,
      saturatedBrineAddedMl: nextBrine,
    });
    const nextMic = computeMicelleCleaningState({
      surfactantConcentrationPct: nextConc,
      agitationLevel01: nextAgit,
    });

    onObserved?.({
      naohAdded: nextNaoh,
      ethanolAdded: nextEthanol,
      temperatureC: nextTemp,
      stirringMinutes: nextStir,
      saponificationComplete: nextSap.saponificationComplete,
      saturatedBrineAddedMl: nextBrine,
      soapPrecipitated: nextSalt.soapPrecipitated,
      surfactantConcentrationPct: nextConc,
      agitationLevel01: nextAgit,
      oilRemovedRatio01: nextMic.oilRemovedRatio01,
      emulsified: nextMic.emulsificationPhase === 'emulsified_micelles',
      hardWaterCompared: nextHard,
    });
  };

  // 繪製微胞乳化去污動態 Canvas
  useEffect(() => {
    const canvas = micelleCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;

    const renderFrame = () => {
      const w = canvas.width;
      const h = canvas.height;
      phase += 0.025 + agitationLevel01 * 0.045;

      ctx.clearRect(0, 0, w, h);

      // 水相高對比淺藍底
      ctx.fillStyle = '#eff6ff';
      ctx.fillRect(0, 0, w, h);

      // 輕微水分子背景點與 H2O 標記
      ctx.fillStyle = 'rgba(14, 165, 233, 0.25)';
      for (let i = 0; i < 14; i++) {
        const wx = ((i * 53 + 22) % (w - 30)) + 15 + Math.sin(phase + i) * 3;
        const wy = ((i * 37 + 18) % (h - 68)) + 16 + Math.cos(phase + i * 0.7) * 3;
        ctx.beginPath();
        ctx.arc(wx, wy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // 底部布料纖維編織層
      const fabricTop = h - 36;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, fabricTop, w, 36);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, fabricTop);
      ctx.lineTo(w, fabricTop);
      ctx.stroke();

      for (let x = 14; x < w; x += 28) {
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.roundRect(x - 10, fabricTop + 8, 20, 12, 5);
        ctx.fill();
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      const removed = micelleResult.oilRemovedRatio01;
      const conc = surfactantConcentrationPct;

      // 1) 殘留於布料表面的油污（隨乳化去除率縮小）
      const remainingFraction = Math.max(0, 1 - removed);
      if (remainingFraction > 0.04) {
        const oilRx = 30 + remainingFraction * 44;
        const oilRy = 10 + remainingFraction * 16;
        const oilCx = w * 0.5;
        const oilCy = fabricTop - oilRy * 0.45;

        ctx.save();
        ctx.beginPath();
        ctx.ellipse(oilCx, oilCy, oilRx, oilRy, 0, Math.PI, Math.PI * 2);
        ctx.lineTo(oilCx + oilRx, fabricTop + 2);
        ctx.lineTo(oilCx - oilRx, fabricTop + 2);
        ctx.closePath();
        ctx.fillStyle = '#f59e0b';
        ctx.fill();
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        // 若已加入清潔劑但尚未完全乳化，於殘留油滴表面繪製插入中的親油端／親水端
        if (conc > 0) {
          const surfaceCount = Math.min(9, Math.max(3, Math.round(conc / 12)));
          for (let i = 0; i < surfaceCount; i++) {
            const theta = Math.PI + ((i + 0.5) / surfaceCount) * Math.PI;
            const sx = oilCx + Math.cos(theta) * (oilRx * 0.85);
            const sy = oilCy + Math.sin(theta) * (oilRy * 0.85);
            drawSurfactantMolecule(ctx, sx, sy, theta, 12);
          }
        }
      }

      // 2) 已乳化帶離布面、懸浮於水中的微胞（Micelles）
      if (micelleResult.emulsificationPhase !== 'oil_water_separated') {
        const micelleCount =
          micelleResult.emulsificationPhase === 'emulsified_micelles'
            ? Math.max(2, Math.min(5, Math.round(removed * 5)))
            : 1;

        const centers = [
          { x: w * 0.24, y: h * 0.42, r: 16 },
          { x: w * 0.52, y: h * 0.34, r: 19 },
          { x: w * 0.77, y: h * 0.44, r: 15 },
          { x: w * 0.36, y: h * 0.58, r: 13 },
          { x: w * 0.66, y: h * 0.57, r: 14 },
        ];

        for (let m = 0; m < micelleCount; m++) {
          const base = centers[m];
          const liftBias = micelleResult.emulsificationPhase === 'emulsified_micelles' ? 0 : 28;
          const dx = Math.sin(phase * 0.8 + m * 1.9) * (4 + agitationLevel01 * 8);
          const dy = Math.cos(phase + m * 1.3) * (3 + agitationLevel01 * 6) + liftBias;
          const cx = base.x + dx;
          const cy = base.y + dy;
          const r = base.r;

          // 油滴核心
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fillStyle = '#fbbf24';
          ctx.fill();
          ctx.strokeStyle = '#b45309';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // 環狀包覆的介面活性劑分子（親油尾插內、親水頭朝外）
          const molCount = 10;
          for (let k = 0; k < molCount; k++) {
            const ang = (k / molCount) * Math.PI * 2 + phase * 0.25 * (m % 2 === 0 ? 1 : -1);
            const innerX = cx + Math.cos(ang) * (r * 0.72);
            const innerY = cy + Math.sin(ang) * (r * 0.72);
            drawSurfactantMolecule(ctx, innerX, innerY, ang, 11);
          }
        }
      }

      // 3) 若尚未達清潔門檻且有濃度 > 0，顯示水相游離介面活性劑單體
      if (conc > 0 && micelleResult.emulsificationPhase !== 'emulsified_micelles') {
        const freeCount = Math.min(6, Math.max(2, Math.round(conc / 15)));
        for (let i = 0; i < freeCount; i++) {
          const fx = 34 + ((i * 71) % (w - 68)) + Math.sin(phase + i) * 4;
          const fy = 40 + ((i * 29) % 70) + Math.cos(phase + i) * 3;
          drawSurfactantMolecule(ctx, fx, fy, -Math.PI / 2 + i * 0.4, 11);
        }
      }

      // 4) 布面與構造標註（白色半透明膠囊底確保高對比可讀）
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.roundRect(8, 8, 224, 24, 6);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillText(
        micelleResult.emulsificationPhase === 'emulsified_micelles'
          ? '親油端抓油在內 · 親水端朝水在外（微胞）'
          : conc === 0
            ? '純水無法溶解油污，油滴緊附布面'
            : '介面活性劑吸附中（須足量＋搓洗形成微胞）',
        14,
        20,
      );

      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('布料纖維表面', w - 10, fabricTop + 26);

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [micelleResult, surfactantConcentrationPct, agitationLevel01, activeSection]);

  const handleRecordSub3 = () => {
    const nextCount = recordCount + 1;
    setRecordCount(nextCount);
    onRecordDataPoint?.({
      id: `m09-soap-${nextCount}`,
      t: nextCount,
      series: {
        皂化轉化率: sapResult.reactionState,
        鹽析比例: saltResult.saltingOutState,
        去污率: micelleResult.cleaningState,
      },
      note: `皂化(${sapResult.saponificationComplete ? '完成' : '未完'})・鹽析(${
        saltResult.soapPrecipitated ? '上浮' : '未析出'
      })・清潔劑 ${surfactantConcentrationPct}%`,
    });
  };

  const formattedSap = formatPhysicalState(sapResult.reactionState);
  const formattedSalt = formatPhysicalState(saltResult.saltingOutState);
  const formattedClean = formatPhysicalState(micelleResult.cleaningState);
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);

  return (
    <div
      data-testid="m09-subexp-soap-micelle"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="肥皂與清潔劑子步驟">
          <button
            type="button"
            role="tab"
            data-testid="m09-soap-tab-saponification"
            aria-selected={activeSection === 'saponification'}
            onClick={() => setActiveSection('saponification')}
            className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold transition-colors ${
              activeSection === 'saponification'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
            }`}
          >
            ① 皂化反應與鹽析
          </button>
          <button
            type="button"
            role="tab"
            data-testid="m09-soap-tab-micelle"
            aria-selected={activeSection === 'micelle'}
            onClick={() => setActiveSection('micelle')}
            className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold transition-colors ${
              activeSection === 'micelle'
                ? 'border-sky-700 bg-sky-700 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
            }`}
          >
            ② 微胞去污與硬水比較
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="m09-sap-status-badge"
            className={`rounded-full border px-2 py-0.5 text-xs font-bold ${
              sapResult.saponificationComplete
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-amber-300 bg-amber-50 text-amber-950'
            }`}
          >
            皂化：{formattedSap.text}
          </span>
          <span
            data-testid="m09-salt-status-badge"
            className={`rounded-full border px-2 py-0.5 text-xs font-bold ${
              saltResult.soapPrecipitated
                ? 'border-teal-300 bg-teal-50 text-teal-950'
                : 'border-slate-300 bg-slate-100 text-slate-800'
            }`}
          >
            鹽析：{formattedSalt.text}
          </span>
          <span
            data-testid="m09-micelle-clean-badge"
            className={`rounded-full border px-2 py-0.5 font-mono text-xs font-bold ${
              micelleResult.oilRemovedRatio01 >= 0.9
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : micelleResult.emulsificationPhase === 'emulsified_micelles'
                  ? 'border-sky-300 bg-sky-50 text-sky-950'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
            }`}
          >
            去污：{formattedClean.text}
          </span>

          <button
            type="button"
            aria-expanded={showInfoDrawer}
            onClick={() => setShowInfoDrawer((v) => !v)}
            className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold transition-colors ${
              showInfoDrawer
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            原理解析
          </button>
          <button
            type="button"
            data-testid="m09-soap-record-btn"
            onClick={handleRecordSub3}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-teal-700 bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
          >
            <ClipboardPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            記錄 ({recordCount})
          </button>
        </div>
      </div>

      {/* ===== 區塊 A：肥皂皂化與飽和食鹽水鹽析 ===== */}
      {activeSection === 'saponification' && (
        <div
          data-testid="m09-soap-panel-saponification"
          className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
        >
          <div className="relative flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="flex items-center gap-1.5 text-lg font-extrabold text-slate-900 sm:text-xl">
                  <Beaker className="h-5 w-5 text-teal-700" aria-hidden="true" />
                  皂化與鹽析
                </span>
                <span data-testid="m09-soap-temp-value" className="font-mono text-lg font-extrabold text-rose-700 tabular-nums">
                  {temperatureC} °C
                </span>
                <span data-testid="m09-soap-stir-value" className="font-mono text-base font-extrabold text-teal-800 tabular-nums">
                  攪拌 {stirringMinutes} 分
                </span>
                <span data-testid="m09-brine-value" className="font-mono text-base font-extrabold text-indigo-800 tabular-nums">
                  食鹽水 {saturatedBrineAddedMl} mL
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span data-testid="m09-sap-products" className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-900">
                  {sapResult.productsZh.length > 0 ? sapResult.productsZh.join('、') : '未生成產物'}
                </span>
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-slate-800">
                  pH {sapResult.alkalinityPh !== null ? sapResult.alkalinityPh.toFixed(1) : '—'}
                </span>
                <span data-testid="m09-salt-layer-result" className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-teal-900">
                  {saltResult.soapPrecipitated ? '肥皂浮上層・甘油下層' : '尚未鹽析分離'}
                </span>
              </div>
            </div>

            <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-2">
              <svg
                viewBox="0 0 280 210"
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full"
                role="img"
                aria-label="肥皂皂化與飽和食鹽水鹽析分離燒杯示意圖"
              >
                <path
                  d="M52 24 L52 178 Q52 190 64 190 L216 190 Q228 190 228 178 L228 24"
                  fill="#ffffff"
                  stroke="#334155"
                  strokeWidth={2.5}
                />
                {saltResult.soapPrecipitated ? (
                  <g>
                    <rect x={55} y={108} width={170} height={79} fill="#bae6fd" />
                    <path
                      d="M55 76 Q95 70 140 77 Q185 83 225 75 L225 108 L55 108 Z"
                      fill="#fef3c7"
                      stroke="#d97706"
                      strokeWidth={1.8}
                    />
                    <text x={140} y={95} textAnchor="middle" fontSize={11} fontWeight={800} fill="#78350f">
                      上層：固態肥皂（鹽析上浮）
                    </text>
                    <text x={140} y={148} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="#0c4a6e">
                      下層：甘油 ＋ 飽和食鹽水
                    </text>
                  </g>
                ) : sapResult.saponificationComplete ? (
                  <g>
                    <rect x={55} y={82} width={170} height={105} fill="#fde68a" opacity={0.78} />
                    <text x={140} y={128} textAnchor="middle" fontSize={11} fontWeight={800} fill="#78350f">
                      皂化黏稠混合液
                    </text>
                    <text x={140} y={146} textAnchor="middle" fontSize={10} fontWeight={600} fill="#92400e">
                      含脂肪酸鈉＋甘油（弱鹼性）
                    </text>
                  </g>
                ) : (
                  <g>
                    {naohAdded && (
                      <rect
                        x={55}
                        y={114}
                        width={170}
                        height={73}
                        fill={ethanolAdded ? '#e0f2fe' : '#bae6fd'}
                      />
                    )}
                    <rect
                      x={55}
                      y={naohAdded ? 80 : 144}
                      width={170}
                      height={naohAdded ? 34 : 43}
                      fill="#fcd34d"
                      opacity={0.85}
                    />
                    <text x={140} y={naohAdded ? 100 : 168} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="#78350f">
                      {ethanolAdded && naohAdded ? '油脂＋酒精＋NaOH（待加熱攪拌）' : '油脂層（20 mL）'}
                    </text>
                    {naohAdded && (
                      <text x={140} y={152} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="#0369a1">
                        {ethanolAdded ? '助溶混合水相' : 'NaOH 水溶液（分層）'}
                      </text>
                    )}
                  </g>
                )}
                {temperatureC >= 55 && (
                  <path
                    d="M110 202 Q140 192 170 202"
                    fill="none"
                    stroke="#ea580c"
                    strokeWidth={3}
                    strokeLinecap="round"
                  />
                )}
                <text x={140} y={204} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#334155">
                  水浴 {temperatureC}°C · 攪拌 {stirringMinutes} 分
                </text>
              </svg>
            </div>

            {showInfoDrawer && (
              <div className="absolute right-3 top-14 z-20 w-[min(420px,calc(100%-24px))] rounded-2xl border border-slate-300 bg-white/95 p-3 text-xs leading-relaxed text-slate-800 shadow-xl backdrop-blur">
                <p data-testid="m09-sap-explanation">
                  <span className="font-bold text-teal-800">皂化機制：</span>
                  {sapResult.explanationZh}
                </p>
                <p data-testid="m09-salt-explanation" className="mt-1.5">
                  <span className="font-bold text-indigo-800">鹽析原理：</span>
                  {saltResult.explanationZh}
                </p>
              </div>
            )}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="m09-soap-naoh-btn"
                aria-pressed={naohAdded}
                onClick={() => {
                  const next = !naohAdded;
                  setNaohAdded(next);
                  emitObservation({ naohAdded: next });
                }}
                className={`flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-3 text-xs font-bold transition-colors ${
                  naohAdded
                    ? 'border-indigo-700 bg-indigo-700 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-indigo-50'
                }`}
              >
                <Droplets className="h-4 w-4 shrink-0" aria-hidden="true" />
                NaOH 強鹼
              </button>
              <button
                type="button"
                data-testid="m09-soap-ethanol-btn"
                aria-pressed={ethanolAdded}
                onClick={() => {
                  const next = !ethanolAdded;
                  setEthanolAdded(next);
                  emitObservation({ ethanolAdded: next });
                }}
                className={`flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-3 text-xs font-bold transition-colors ${
                  ethanolAdded
                    ? 'border-sky-700 bg-sky-700 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-sky-50'
                }`}
              >
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                酒精助溶
              </button>
            </div>

            <div className="flex flex-1 flex-wrap items-center gap-3">
              <div className="flex flex-1 min-w-[140px] items-center gap-1.5">
                <label htmlFor="m09-soap-temp-slider" className="shrink-0 text-xs font-bold text-slate-700">
                  <Flame className="inline h-3.5 w-3.5 text-rose-600" aria-hidden="true" /> 溫
                </label>
                <input
                  id="m09-soap-temp-slider"
                  data-testid="m09-soap-temp-slider"
                  type="range"
                  min={20}
                  max={95}
                  step={5}
                  value={temperatureC}
                  onChange={(e) => {
                    const nextTemp = Number(e.target.value);
                    setTemperatureC(nextTemp);
                    emitObservation({ temperatureC: nextTemp });
                  }}
                  className="h-11 flex-1 min-w-[70px] cursor-pointer touch-none accent-rose-600"
                />
                <button
                  type="button"
                  data-testid="m09-soap-temp-75"
                  onClick={() => {
                    setTemperatureC(75);
                    emitObservation({ temperatureC: 75 });
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                    temperatureC === 75 ? 'border-rose-700 bg-rose-600 text-white' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  75°C
                </button>
              </div>

              <div className="flex flex-1 min-w-[140px] items-center gap-1.5">
                <label htmlFor="m09-soap-stir-slider" className="shrink-0 text-xs font-bold text-slate-700">
                  攪拌
                </label>
                <input
                  id="m09-soap-stir-slider"
                  data-testid="m09-soap-stir-slider"
                  type="range"
                  min={0}
                  max={15}
                  step={1}
                  value={stirringMinutes}
                  onChange={(e) => {
                    const nextStir = Number(e.target.value);
                    setStirringMinutes(nextStir);
                    emitObservation({ stirringMinutes: nextStir });
                  }}
                  className="h-11 flex-1 min-w-[70px] cursor-pointer touch-none accent-teal-700"
                />
                <button
                  type="button"
                  data-testid="m09-soap-stir-8"
                  onClick={() => {
                    setStirringMinutes(8);
                    emitObservation({ stirringMinutes: 8 });
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                    stirringMinutes === 8 ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  8分
                </button>
              </div>

              <div className="flex flex-1 min-w-[160px] items-center gap-1.5">
                <label htmlFor="m09-brine-slider" className="shrink-0 text-xs font-bold text-slate-700">
                  <Layers className="inline h-3.5 w-3.5 text-indigo-700" aria-hidden="true" /> 鹽水
                </label>
                <input
                  id="m09-brine-slider"
                  data-testid="m09-brine-slider"
                  type="range"
                  min={0}
                  max={50}
                  step={5}
                  value={saturatedBrineAddedMl}
                  onChange={(e) => {
                    const nextBrine = Number(e.target.value);
                    setSaturatedBrineAddedMl(nextBrine);
                    emitObservation({ saturatedBrineAddedMl: nextBrine });
                  }}
                  className="h-11 flex-1 min-w-[70px] cursor-pointer touch-none accent-indigo-700"
                />
                <button
                  type="button"
                  data-testid="m09-brine-40"
                  onClick={() => {
                    setSaturatedBrineAddedMl(40);
                    emitObservation({ saturatedBrineAddedMl: 40 });
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                    saturatedBrineAddedMl >= SALTING_OUT_THRESHOLD_ML ? 'border-indigo-700 bg-indigo-700 text-white' : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  40mL
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== 區塊 B：親油／親水介面活性劑微胞去污視窗與硬水比較 ===== */}
      {activeSection === 'micelle' && (
        <div
          data-testid="m09-soap-panel-micelle"
          className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
        >
          <div className="relative flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="flex items-center gap-1.5 text-lg font-extrabold text-slate-900 sm:text-xl">
                  <Sparkles className="h-5 w-5 text-sky-700" aria-hidden="true" />
                  微胞乳化去污
                </span>
                <span data-testid="m09-surfactant-value" className="font-mono text-lg font-extrabold text-sky-800 tabular-nums">
                  清潔劑 {surfactantConcentrationPct}%
                </span>
                <span data-testid="m09-agitation-value" className="font-mono text-base font-extrabold text-teal-800 tabular-nums">
                  搓洗 {agitationLevel01.toFixed(1)}
                </span>
                <span className="hidden items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900 md:inline-flex">
                  <span className="h-2.5 w-4 rounded-full bg-amber-600" /> 親油端抓油
                </span>
                <span className="hidden items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-900 md:inline-flex">
                  <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-sky-600 text-[9px] text-white">−</span> 親水端朝水
                </span>
              </div>

              <div data-testid="m09-hard-water-compare" className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="m09-water-soft-btn"
                  aria-pressed={waterHardness === 'soft'}
                  onClick={() => setWaterHardness('soft')}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    waterHardness === 'soft'
                      ? 'border-sky-700 bg-sky-700 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  軟水
                </button>
                <button
                  type="button"
                  data-testid="m09-water-hard-btn"
                  aria-pressed={waterHardness === 'hard'}
                  onClick={() => {
                    setWaterHardness('hard');
                    setHardWaterCompared(true);
                    emitObservation({ hardWaterCompared: true });
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    waterHardness === 'hard'
                      ? 'border-amber-700 bg-amber-600 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  硬水 (Ca²⁺/Mg²⁺)
                </button>
              </div>
            </div>

            <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1.5">
              <canvas
                ref={micelleCanvasRef}
                data-testid="m09-micelle-canvas"
                width={460}
                height={230}
                aria-label="介面活性劑親油端與親水端包覆油污形成微胞去污動態視窗"
                className="h-full w-full max-h-full object-contain"
              />
            </div>

            {showInfoDrawer && (
              <div className="absolute right-3 top-14 z-20 w-[min(420px,calc(100%-24px))] space-y-2 rounded-2xl border border-slate-300 bg-white/95 p-3 text-xs shadow-xl backdrop-blur">
                <p data-testid="m09-micelle-explanation" className="rounded-xl border border-teal-200 bg-teal-50 p-2 font-medium leading-relaxed text-teal-950">
                  {micelleResult.explanationZh}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div className={`rounded-lg border p-2 ${waterHardness === 'hard' ? 'border-rose-300 bg-rose-50 text-rose-950' : 'border-emerald-300 bg-emerald-50 text-emerald-950'}`}>
                    <div className="flex items-center gap-1 font-bold">
                      {waterHardness === 'hard' ? <ShieldAlert className="h-3.5 w-3.5 text-rose-700" /> : <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />}
                      天然肥皂
                    </div>
                    <p className="mt-1 text-[11px] leading-snug">
                      {waterHardness === 'hard' ? '與 Ca²⁺/Mg²⁺ 生成皂垢沉澱，去污力大降。' : '無鈣鎂離子干擾，正常起泡去污。'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-2 text-emerald-950">
                    <div className="flex items-center gap-1 font-bold">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                      合成清潔劑
                    </div>
                    <p className="mt-1 text-[11px] leading-snug">
                      {waterHardness === 'hard' ? '硬水中不產生沉澱，維持良好去污力。' : '軟水中同樣具備強效微胞去污表現。'}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex flex-1 min-w-[260px] items-center gap-1.5">
              <label htmlFor="m09-surfactant-slider" className="shrink-0 text-xs font-bold text-slate-700">
                濃度 (≥{MICELLE_THRESHOLD_PCT}%)
              </label>
              <input
                id="m09-surfactant-slider"
                data-testid="m09-surfactant-slider"
                type="range"
                min={0}
                max={100}
                step={5}
                value={surfactantConcentrationPct}
                onChange={(e) => {
                  const nextConc = Number(e.target.value);
                  setSurfactantConcentrationPct(nextConc);
                  emitObservation({ surfactantConcentrationPct: nextConc });
                }}
                className="h-11 flex-1 min-w-[90px] cursor-pointer touch-none accent-sky-700"
              />
              {[0, 15, 70].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  data-testid={`m09-surfactant-${pct}`}
                  onClick={() => {
                    setSurfactantConcentrationPct(pct);
                    emitObservation({ surfactantConcentrationPct: pct });
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                    surfactantConcentrationPct === pct
                      ? 'border-sky-700 bg-sky-700 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>

            <div className="flex flex-1 min-w-[200px] items-center gap-1.5">
              <label htmlFor="m09-agitation-slider" className="shrink-0 text-xs font-bold text-slate-700">
                搓洗 (≥{MICELLE_MIN_AGITATION})
              </label>
              <input
                id="m09-agitation-slider"
                data-testid="m09-agitation-slider"
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={agitationLevel01}
                onChange={(e) => {
                  const nextAgit = Number(e.target.value);
                  setAgitationLevel01(nextAgit);
                  emitObservation({ agitationLevel01: nextAgit });
                }}
                className="h-11 flex-1 min-w-[90px] cursor-pointer touch-none accent-teal-700"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
