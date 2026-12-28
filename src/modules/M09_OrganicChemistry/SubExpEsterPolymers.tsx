import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Beaker,
  ClipboardPlus,
  Droplets,
  Flame,
  Layers,
  Network,
  Sparkles,
  TestTube2,
} from 'lucide-react';
import { Thermometer } from '../../components/instruments';
import {
  formatPhysicalState,
  physicalValue,
  type DataPoint,
} from '../../types/simulation';
import {
  ALCOHOLS,
  ORGANIC_ACIDS,
  ORGANIC_COMPOUNDS,
  POLYMER_SPECS,
  computeEsterificationState,
  computeOrganicWaterMixing,
  computePolymerHeatingState,
  type AlcoholId,
  type EsterId,
  type OrganicAcidId,
  type OrganicCompoundId,
  type PolymerId,
} from './m09Engine';

export type SubExp2PanelId = 'compounds' | 'esterification' | 'polymers';

export interface EsterPolymerObservation {
  activePanel: SubExp2PanelId;
  compoundTestedId?: OrganicCompoundId;
  synthesizedEsterId?: EsterId | null;
  pouredIntoWater?: boolean;
  testedChainPolymer?: boolean;
  testedNetworkPolymer?: boolean;
}

export interface SubExpEsterPolymersProps {
  onRecordDataPoint?: (point: DataPoint) => void;
  onObserved?: (obs: EsterPolymerObservation) => void;
}

const PANEL_TABS: readonly {
  id: SubExp2PanelId;
  label: string;
  shortDesc: string;
}[] = [
  { id: 'compounds', label: '常見有機物對照', shortDesc: '汽油／甘油／香蕉油水中溶解與分層' },
  { id: 'esterification', label: '酯化反應合成', shortDesc: '醇＋有機酸水浴合成香味酯類' },
  { id: 'polymers', label: '聚合物結構與受熱', shortDesc: '鏈狀熱塑性 vs 網狀熱固性微觀視窗' },
] as const;

export function SubExpEsterPolymers({
  onRecordDataPoint,
  onObserved,
}: SubExpEsterPolymersProps) {
  const [activePanel, setActivePanel] = useState<SubExp2PanelId>('esterification');

  // 1. 常見有機物性質對照狀態
  const [compoundId, setCompoundId] = useState<OrganicCompoundId>('gasoline');
  const [isStirred, setIsStirred] = useState<boolean>(false);

  // 2. 酯化反應狀態
  const [alcoholId, setAlcoholId] = useState<AlcoholId>('pentanol');
  const [acidId, setAcidId] = useState<OrganicAcidId>('acetic_acid');
  const [hasCatalyst, setHasCatalyst] = useState<boolean>(false);
  const [waterBathTempC, setWaterBathTempC] = useState<number>(25);
  const [pouredIntoWater, setPouredIntoWater] = useState<boolean>(false);

  // 3. 聚合物受熱狀態
  const [polymerId, setPolymerId] = useState<PolymerId>('pe');
  const [polymerTempC, setPolymerTempC] = useState<number>(25);
  const [testedChain, setTestedChain] = useState<boolean>(false);
  const [testedNetwork, setTestedNetwork] = useState<boolean>(false);
  const [recordCount, setRecordCount] = useState<number>(0);

  // 分子鏈微觀 Canvas 動畫參考
  const polymerCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const mixingResult = useMemo(
    () => computeOrganicWaterMixing(compoundId, isStirred),
    [compoundId, isStirred],
  );

  const esterResult = useMemo(
    () =>
      computeEsterificationState({
        alcoholId,
        acidId,
        hasSulfuricAcidCatalyst: hasCatalyst,
        waterBathTempC,
        pouredIntoWater,
      }),
    [alcoholId, acidId, hasCatalyst, waterBathTempC, pouredIntoWater],
  );

  const polymerResult = useMemo(
    () => computePolymerHeatingState(polymerId, polymerTempC),
    [polymerId, polymerTempC],
  );

  // 微觀聚合物分子鏈 Canvas 繪製與輕量動畫
  useEffect(() => {
    if (activePanel !== 'polymers') return;
    const canvas = polymerCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;

    const renderFrame = () => {
      phase += 0.04 + polymerResult.chainMobility01 * 0.06;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // 高對比淺色微觀底
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);

      const isChain = polymerResult.polymer.structureType === 'chain_thermoplastic';
      const mobility = polymerResult.chainMobility01;
      const isCharred = polymerResult.isCharred;

      const rows = 4;
      const cols = 7;
      const startX = 42;
      const stepX = (w - 84) / (cols - 1);
      const startY = 38;
      const stepY = (h - 76) / (rows - 1);

      const nodes: { x: number; y: number }[][] = [];
      for (let r = 0; r < rows; r++) {
        const rowNodes: { x: number; y: number }[] = [];
        const slideOffset = isChain
          ? Math.sin(phase + r * 1.4) * mobility * 22
          : Math.sin(phase * 1.8 + r) * mobility * 3;
        for (let c = 0; c < cols; c++) {
          const jitterY = isChain
            ? Math.cos(phase + c * 0.9 + r) * (2 + mobility * 9)
            : Math.cos(phase * 2.1 + c + r) * mobility * 3;
          rowNodes.push({
            x: startX + c * stepX + slideOffset,
            y: startY + r * stepY + jitterY,
          });
        }
        nodes.push(rowNodes);
      }

      // 網狀聚合物的垂直共價交聯鍵（熱固性關鍵結構）
      if (!isChain) {
        ctx.strokeStyle = isCharred ? '#475569' : '#0f766e';
        ctx.lineWidth = 3;
        for (let r = 0; r < rows - 1; r++) {
          for (let c = 1; c < cols - 1; c += 2) {
            const p1 = nodes[r][c];
            const p2 = nodes[r + 1][c];
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();
          }
        }
      } else {
        // 鏈狀聚合物之間僅有微弱分子間作用力虛線
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.4)';
        ctx.lineWidth = 1.5;
        for (let r = 0; r < rows - 1; r++) {
          for (let c = 1; c < cols - 1; c += 2) {
            const p1 = nodes[r][c];
            const p2 = nodes[r + 1][c];
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // 主碳鏈骨架與單體節點
      for (let r = 0; r < rows; r++) {
        ctx.strokeStyle = isCharred ? '#1e293b' : isChain ? '#0369a1' : '#115e59';
        ctx.lineWidth = 4;
        ctx.beginPath();
        nodes[r].forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();

        nodes[r].forEach((pt) => {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = isCharred ? '#334155' : isChain ? '#38bdf8' : '#14b8a6';
          ctx.fill();
          ctx.lineWidth = 1.8;
          ctx.strokeStyle = '#0f172a';
          ctx.stroke();
        });
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [activePanel, polymerResult]);

  const handleSelectPanel = (panel: SubExp2PanelId) => {
    setActivePanel(panel);
    onObserved?.({
      activePanel: panel,
      compoundTestedId: compoundId,
      synthesizedEsterId: esterResult.esterSynthesized && esterResult.ester ? esterResult.ester.id : null,
      pouredIntoWater,
      testedChainPolymer: testedChain,
      testedNetworkPolymer: testedNetwork,
    });
  };

  const handleEsterStateUpdate = (
    nextAlcohol: AlcoholId,
    nextAcid: OrganicAcidId,
    nextCatalyst: boolean,
    nextTemp: number,
    nextPoured: boolean,
  ) => {
    const preview = computeEsterificationState({
      alcoholId: nextAlcohol,
      acidId: nextAcid,
      hasSulfuricAcidCatalyst: nextCatalyst,
      waterBathTempC: nextTemp,
      pouredIntoWater: nextPoured,
    });
    onObserved?.({
      activePanel: 'esterification',
      synthesizedEsterId: preview.esterSynthesized && preview.ester ? preview.ester.id : null,
      pouredIntoWater: nextPoured && preview.esterSynthesized,
      testedChainPolymer: testedChain,
      testedNetworkPolymer: testedNetwork,
    });
  };

  const handlePolymerUpdate = (nextId: PolymerId, nextTemp: number) => {
    setPolymerId(nextId);
    setPolymerTempC(nextTemp);
    const preview = computePolymerHeatingState(nextId, nextTemp);
    const nextChain =
      testedChain ||
      (preview.polymer.structureType === 'chain_thermoplastic' && preview.isMeltedOrSoftened);
    const nextNetwork =
      testedNetwork ||
      (preview.polymer.structureType === 'network_thermosetting' && nextTemp >= 120);
    setTestedChain(nextChain);
    setTestedNetwork(nextNetwork);
    onObserved?.({
      activePanel: 'polymers',
      testedChainPolymer: nextChain,
      testedNetworkPolymer: nextNetwork,
    });
  };

  const handleRecordSub2 = () => {
    const nextCount = recordCount + 1;
    setRecordCount(nextCount);

    if (activePanel === 'compounds') {
      onRecordDataPoint?.({
        id: `m09-comp-${nextCount}`,
        t: nextCount,
        series: {
          密度: physicalValue(mixingResult.compound.densityGCm3, {
            unit: 'g/cm³',
            precision: 2,
          }),
          互溶: physicalValue(mixingResult.isMiscibleInWater ? 1 : 0, { precision: 0 }),
        },
        note: `${mixingResult.compound.nameZh}（${mixingResult.compound.chemicalGroupZh}）`,
      });
      return;
    }

    if (activePanel === 'esterification') {
      onRecordDataPoint?.({
        id: `m09-ester-${nextCount}`,
        t: nextCount,
        series: {
          水浴溫度: physicalValue(waterBathTempC, { unit: '°C', precision: 0 }),
          酯化產率: esterResult.reactionState,
        },
        note: esterResult.ester
          ? `${esterResult.ester.nameZh}（${esterResult.ester.aromaKeywordZh}）`
          : '酯化實驗',
      });
      return;
    }

    onRecordDataPoint?.({
      id: `m09-poly-${nextCount}`,
      t: nextCount,
      series: {
        加熱溫度: physicalValue(polymerTempC, { unit: '°C', precision: 0 }),
        鏈段移動度: physicalValue(Math.round(polymerResult.chainMobility01 * 100), {
          unit: '%',
          precision: 0,
        }),
      },
      note: `${polymerResult.polymer.nameZh}（${polymerResult.polymer.structureLabelZh}）`,
    });
  };

  const formattedEsterState = formatPhysicalState(esterResult.reactionState);
  const [showNoteDrawer, setShowNoteDrawer] = useState(false);

  return (
    <div data-testid="m09-subexp-ester-polymers" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {PANEL_TABS.map((tab) => {
            const active = activePanel === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`m09-sub2-tab-${tab.id}`}
                aria-pressed={active}
                onClick={() => handleSelectPanel(tab.id)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold transition-colors ${
                  active
                    ? 'border-indigo-700 bg-indigo-700 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-expanded={showNoteDrawer}
            onClick={() => setShowNoteDrawer((v) => !v)}
            className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold transition-colors ${
              showNoteDrawer
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            性質與解析
          </button>
          <button
            type="button"
            onClick={handleRecordSub2}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-teal-700 bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
          >
            <ClipboardPlus className="h-4 w-4" aria-hidden="true" />
            記錄 ({recordCount})
          </button>
        </div>
      </div>

      {/* ===== 面板 A：常見有機物（汽油／甘油／香蕉油）水中性質對照 ===== */}
      {activePanel === 'compounds' && (
        <div
          data-testid="m09-panel-compounds"
          className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
        >
          <div className="relative flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="flex items-center gap-1.5 text-lg font-extrabold text-slate-900 sm:text-xl">
                  <Droplets className="h-5 w-5 text-sky-700" aria-hidden="true" />
                  {mixingResult.compound.nameZh} ＋ 純水
                </span>
                <span className="font-mono text-lg font-extrabold text-teal-800 sm:text-xl">
                  {mixingResult.compound.densityGCm3.toFixed(2)} g/cm³
                </span>
                <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-800">
                  {mixingResult.isMiscibleInWater ? '易溶於水（互溶）' : '難溶於水（分層）'}
                </span>
              </div>
              <span className="text-xs font-bold text-slate-600">
                {mixingResult.compound.chemicalGroupZh} · {mixingResult.compound.odorZh}
              </span>
            </div>

            <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-2">
              <svg
                viewBox="0 0 220 210"
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full"
                role="img"
                aria-label={`${mixingResult.compound.nameZh} 與水混合燒杯`}
              >
                <path
                  d="M45 30 L45 182 Q45 192 55 192 L165 192 Q175 192 175 182 L175 30"
                  fill="#ffffff"
                  stroke="#334155"
                  strokeWidth={3}
                />
                {mixingResult.layering === 'floats_upper' ? (
                  <g>
                    <rect x={48} y={102} width={124} height={87} fill="#bae6fd" />
                    <rect
                      x={48}
                      y={62}
                      width={124}
                      height={40}
                      fill={mixingResult.compound.colorHex}
                    />
                    <line x1={48} y1={102} x2={172} y2={102} stroke="#0284c7" strokeWidth={2} />
                    <text x={110} y={86} textAnchor="middle" fontSize={11} fontWeight={700} fill="#1e293b">
                      {mixingResult.compound.nameZh}（浮上層）
                    </text>
                    <text x={110} y={148} textAnchor="middle" fontSize={11} fontWeight={700} fill="#0369a1">
                      純水（下層）
                    </text>
                  </g>
                ) : mixingResult.layering === 'sinks_before_mixing' ? (
                  <g>
                    <rect x={48} y={62} width={124} height={86} fill="#bae6fd" />
                    <rect x={48} y={148} width={124} height={41} fill="#cbd5e1" opacity={0.85} />
                    <text x={110} y={106} textAnchor="middle" fontSize={11} fontWeight={700} fill="#0369a1">
                      純水（上層）
                    </text>
                    <text x={110} y={172} textAnchor="middle" fontSize={10} fontWeight={700} fill="#1e293b">
                      甘油（未攪拌暫沉底）
                    </text>
                  </g>
                ) : (
                  <g>
                    <rect x={48} y={62} width={124} height={127} fill="#7dd3fc" opacity={0.85} />
                    <text x={110} y={122} textAnchor="middle" fontSize={11} fontWeight={700} fill="#0c4a6e">
                      {mixingResult.compound.nameZh}與水完全互溶
                    </text>
                    <text x={110} y={140} textAnchor="middle" fontSize={10} fill="#0c4a6e">
                      均勻單一液相（無分層）
                    </text>
                  </g>
                )}
              </svg>
            </div>

            {showNoteDrawer && (
              <div className="absolute right-3 top-14 z-20 w-[min(360px,calc(100%-24px))] rounded-2xl border border-slate-300 bg-white/95 p-3 text-xs shadow-xl backdrop-blur">
                <ul className="space-y-1 text-slate-700">
                  <li><span className="font-bold">類別：</span>{mixingResult.compound.chemicalGroupZh}</li>
                  <li><span className="font-bold">密度：</span>{mixingResult.compound.densityGCm3.toFixed(2)} g/cm³</li>
                  <li><span className="font-bold">氣味：</span>{mixingResult.compound.odorZh}</li>
                  <li><span className="font-bold">用途：</span>{mixingResult.compound.usesZh}</li>
                </ul>
                <p
                  data-testid="m09-compound-observation"
                  className="mt-2 rounded-xl border border-teal-200 bg-teal-50 p-2 font-medium leading-relaxed text-teal-950"
                >
                  {mixingResult.observationZh}
                </p>
              </div>
            )}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              {ORGANIC_COMPOUNDS.map((item) => {
                const selected = item.id === compoundId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`m09-compound-${item.id}`}
                    aria-pressed={selected}
                    onClick={() => {
                      setCompoundId(item.id);
                      setIsStirred(false);
                    }}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold transition-colors ${
                      selected
                        ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                        : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {item.nameZh} ({item.densityGCm3.toFixed(2)})
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="m09-compound-stir-btn"
              aria-pressed={isStirred}
              onClick={() => setIsStirred((prev) => !prev)}
              className={`min-h-[44px] min-w-[44px] rounded-xl border px-4 text-xs font-bold transition-colors ${
                isStirred
                  ? 'border-sky-700 bg-sky-700 text-white'
                  : 'border-slate-300 bg-white text-slate-900 hover:bg-sky-50'
              }`}
            >
              {isStirred ? '已攪拌（點擊重置）' : '玻璃棒攪拌混合'}
            </button>
          </div>
        </div>
      )}

      {/* ===== 面板 B：醇酸水浴酯化合成與分層試管 ===== */}
      {activePanel === 'esterification' && (
        <div
          data-testid="m09-panel-esterification"
          className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
        >
          <div className="relative flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="flex items-center gap-1.5 text-base font-extrabold text-slate-900 sm:text-lg">
                  <TestTube2 className="h-5 w-5 text-amber-700" aria-hidden="true" />
                  {esterResult.equationZh}
                </span>
                <span
                  data-testid="m09-ester-temp-value"
                  className="font-mono text-lg font-extrabold text-rose-700 tabular-nums"
                >
                  {waterBathTempC} °C
                </span>
                <span
                  data-testid="m09-ester-status-badge"
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                    esterResult.reactionState.kind === 'value'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-amber-300 bg-amber-50 text-amber-900'
                  }`}
                >
                  {esterResult.reactionState.kind === 'value'
                    ? `轉化率 ${formattedEsterState.text}`
                    : formattedEsterState.text}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span data-testid="m09-ester-product-name" className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-900">
                  {esterResult.esterSynthesized && esterResult.ester
                    ? `${esterResult.ester.nameZh} (${esterResult.ester.formula})`
                    : '尚未生成'}
                </span>
                <span data-testid="m09-ester-aroma" className="flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-amber-900">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  {esterResult.esterSynthesized && esterResult.ester
                    ? esterResult.ester.aromaKeywordZh
                    : '酸刺鼻味'}
                </span>
                <span data-testid="m09-ester-density" className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-slate-800">
                  {esterResult.esterSynthesized && esterResult.ester
                    ? `${esterResult.ester.densityGCm3.toFixed(2)} g/cm³`
                    : '—'}
                </span>
              </div>
            </div>

            <div className="flex flex-1 min-h-0 gap-2 overflow-hidden">
              <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                <svg
                  viewBox="0 0 340 220"
                  preserveAspectRatio="xMidYMid meet"
                  className="h-full w-full max-h-full"
                  role="img"
                  aria-label="醇酸隔水加熱酯化反應與分層實驗裝置"
                >
                  <path
                    d="M25 60 L25 186 Q25 196 35 196 L145 196 Q155 196 155 186 L155 60"
                    fill="#ffffff"
                    stroke="#334155"
                    strokeWidth={2.5}
                  />
                  <rect
                    x={28}
                    y={96}
                    width={124}
                    height={97}
                    fill={waterBathTempC >= 60 ? '#fed7aa' : '#e0f2fe'}
                    opacity={0.75}
                  />
                  <rect
                    x={68}
                    y={32}
                    width={44}
                    height={145}
                    rx={22}
                    fill="#ffffff"
                    stroke="#475569"
                    strokeWidth={2.5}
                  />
                  <rect
                    x={71}
                    y={104}
                    width={38}
                    height={70}
                    rx={18}
                    fill={
                      esterResult.esterSynthesized && esterResult.ester
                        ? esterResult.ester.tintHex
                        : '#e2e8f0'
                    }
                  />
                  <text x={90} y={212} textAnchor="middle" fontSize={10} fontWeight={700} fill="#334155">
                    隔水加熱槽（{waterBathTempC}°C）
                  </text>
                  {waterBathTempC >= 60 && (
                    <g fill="#f97316" opacity={0.6}>
                      <circle cx={45} cy={170} r={3} />
                      <circle cx={130} cy={160} r={4} />
                      <circle cx={136} cy={135} r={3} />
                    </g>
                  )}
                  <path
                    d="M195 70 L195 186 Q195 196 205 196 L310 196 Q320 196 320 186 L320 70"
                    fill="#ffffff"
                    stroke="#334155"
                    strokeWidth={2.5}
                  />
                  <rect x={198} y={115} width={119} height={78} fill="#bae6fd" />
                  {pouredIntoWater && esterResult.esterSynthesized && esterResult.ester ? (
                    <g>
                      <rect
                        x={198}
                        y={88}
                        width={119}
                        height={27}
                        fill={esterResult.ester.tintHex}
                      />
                      <line x1={198} y1={115} x2={317} y2={115} stroke="#0284c7" strokeWidth={2} />
                      <text x={257} y={105} textAnchor="middle" fontSize={10} fontWeight={800} fill="#78350f">
                        {esterResult.ester.nameZh}（浮上層）
                      </text>
                      <text x={257} y={156} textAnchor="middle" fontSize={10} fontWeight={700} fill="#0369a1">
                        水層 (1.00 g/cm³)
                      </text>
                      <path
                        d="M235 66 Q242 54 235 44 M257 62 Q264 50 257 40 M279 66 Q286 54 279 44"
                        fill="none"
                        stroke="#d97706"
                        strokeWidth={2}
                        strokeLinecap="round"
                      />
                    </g>
                  ) : (
                    <text x={257} y={156} textAnchor="middle" fontSize={10} fontWeight={700} fill="#0369a1">
                      {esterResult.esterSynthesized ? '待倒入酯類產物' : '純水燒杯（尚未合成）'}
                    </text>
                  )}
                  <text x={257} y={212} textAnchor="middle" fontSize={10} fontWeight={700} fill="#334155">
                    盛水檢驗燒杯
                  </text>
                </svg>
              </div>

              <div className="hidden w-52 shrink-0 items-center justify-center sm:flex">
                <Thermometer
                  tempC={waterBathTempC}
                  onTempCChange={(nextTemp) => {
                    const clamped = Math.min(100, Math.max(20, Math.round(nextTemp)));
                    setWaterBathTempC(clamped);
                    handleEsterStateUpdate(alcoholId, acidId, hasCatalyst, clamped, pouredIntoWater);
                  }}
                  minC={0}
                  maxC={100}
                  interactive={true}
                  readOnly
                />
              </div>
            </div>

            {showNoteDrawer && (
              <div className="absolute right-3 top-14 z-20 w-[min(380px,calc(100%-24px))] rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur">
                <p
                  data-testid="m09-ester-observation"
                  className={`text-xs font-medium leading-relaxed ${
                    esterResult.esterSynthesized ? 'text-emerald-950' : 'text-amber-900'
                  }`}
                >
                  {esterResult.observationZh}
                </p>
              </div>
            )}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1">
              {ALCOHOLS.map((alc) => {
                const selected = alc.id === alcoholId;
                return (
                  <button
                    key={alc.id}
                    type="button"
                    data-testid={`m09-alcohol-${alc.id}`}
                    aria-pressed={selected}
                    onClick={() => {
                      setAlcoholId(alc.id);
                      setPouredIntoWater(false);
                      handleEsterStateUpdate(alc.id, acidId, hasCatalyst, waterBathTempC, false);
                    }}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                      selected
                        ? 'border-sky-700 bg-sky-700 text-white'
                        : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {alc.nameZh}
                  </button>
                );
              })}
              <span className="mx-0.5 text-xs font-bold text-slate-400">+</span>
              {ORGANIC_ACIDS.map((ac) => {
                const selected = ac.id === acidId;
                return (
                  <button
                    key={ac.id}
                    type="button"
                    data-testid={`m09-acid-${ac.id}`}
                    aria-pressed={selected}
                    onClick={() => {
                      setAcidId(ac.id);
                      setPouredIntoWater(false);
                      handleEsterStateUpdate(alcoholId, ac.id, hasCatalyst, waterBathTempC, false);
                    }}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                      selected
                        ? 'border-amber-700 bg-amber-700 text-white'
                        : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {ac.nameZh}
                  </button>
                );
              })}
              <button
                type="button"
                data-testid="m09-catalyst-btn"
                aria-pressed={hasCatalyst}
                onClick={() => {
                  const nextCat = !hasCatalyst;
                  setHasCatalyst(nextCat);
                  if (!nextCat) setPouredIntoWater(false);
                  handleEsterStateUpdate(alcoholId, acidId, nextCat, waterBathTempC, nextCat ? pouredIntoWater : false);
                }}
                className={`flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                  hasCatalyst
                    ? 'border-purple-700 bg-purple-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-900 hover:bg-purple-50'
                }`}
              >
                <Beaker className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                濃硫酸
              </button>
            </div>

            <div className="flex flex-1 min-w-[220px] items-center gap-1.5">
              <label htmlFor="m09-ester-temp-slider" className="shrink-0 text-xs font-bold text-slate-700">
                水浴
              </label>
              <input
                id="m09-ester-temp-slider"
                data-testid="m09-ester-temp-slider"
                type="range"
                min={20}
                max={100}
                step={1}
                value={waterBathTempC}
                onChange={(e) => {
                  const nextTemp = Number(e.target.value);
                  setWaterBathTempC(nextTemp);
                  handleEsterStateUpdate(alcoholId, acidId, hasCatalyst, nextTemp, pouredIntoWater);
                }}
                className="h-11 flex-1 min-w-[80px] cursor-pointer touch-none accent-rose-600"
              />
              <button
                type="button"
                data-testid="m09-pour-water-btn"
                disabled={!esterResult.esterSynthesized}
                aria-pressed={pouredIntoWater}
                onClick={() => {
                  const nextPoured = !pouredIntoWater;
                  setPouredIntoWater(nextPoured);
                  handleEsterStateUpdate(alcoholId, acidId, hasCatalyst, waterBathTempC, nextPoured);
                }}
                className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-1 rounded-xl border px-3 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                  pouredIntoWater
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-teal-700 bg-teal-50 text-teal-950 hover:bg-teal-100'
                }`}
              >
                <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />
                {pouredIntoWater ? '收回試管' : '倒入水中'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== 面板 C：鏈狀熱塑性 vs 網狀熱固性聚合物受熱分子鏈視窗 ===== */}
      {activePanel === 'polymers' && (
        <div
          data-testid="m09-panel-polymers"
          className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
        >
          <div className="relative flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
            <div className="shrink-0 mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="flex items-center gap-1.5 text-lg font-extrabold text-slate-900 sm:text-xl">
                  <Network className="h-5 w-5 text-teal-700" aria-hidden="true" />
                  {polymerResult.polymer.nameZh}
                </span>
                <span
                  data-testid="m09-polymer-temp-value"
                  className="font-mono text-lg font-extrabold text-rose-700 tabular-nums sm:text-xl"
                >
                  {polymerTempC} °C
                </span>
                <span
                  data-testid="m09-polymer-phase-badge"
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                    polymerResult.isMeltedOrSoftened
                      ? 'border-sky-300 bg-sky-50 text-sky-900'
                      : polymerResult.isCharred
                        ? 'border-slate-400 bg-slate-800 text-white'
                        : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  }`}
                >
                  {polymerResult.behaviorPhase === 'softened_flowing'
                    ? '軟化流動可重塑'
                    : polymerResult.behaviorPhase === 'charred'
                      ? '高溫焦黑碳化'
                      : polymerResult.behaviorPhase === 'rigid_crosslinked'
                        ? '堅硬不熔融'
                        : '常溫固態'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-800">
                  {polymerResult.polymer.structureLabelZh}
                </span>
                <span data-testid="m09-polymer-remoldable" className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-900">
                  {polymerResult.polymer.recyclable
                    ? polymerResult.canSoftenAndRemold
                      ? '可軟化流動重塑'
                      : '可回收再熔融'
                    : '不可熔融重塑'}
                </span>
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-slate-800">
                  滑動度 {Math.round(polymerResult.chainMobility01 * 100)}%
                </span>
              </div>
            </div>

            <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 md:grid-cols-2">
              <div className="flex min-h-0 flex-col rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                <span className="shrink-0 text-xs font-bold text-slate-700">巨觀塑膠試片外觀</span>
                <div className="flex flex-1 min-h-0 items-center justify-center">
                  <svg
                    viewBox="0 0 240 165"
                    preserveAspectRatio="xMidYMid meet"
                    className="h-full w-full max-h-full"
                    role="img"
                    aria-label={`${polymerResult.polymer.nameZh} 在 ${polymerTempC}°C 巨觀狀態`}
                  >
                    <rect x={30} y={132} width={180} height={14} rx={4} fill="#64748b" />
                    <rect
                      x={45}
                      y={128}
                      width={150}
                      height={5}
                      rx={2}
                      fill={polymerTempC >= 100 ? '#f97316' : '#94a3b8'}
                    />
                    {polymerResult.isMeltedOrSoftened ? (
                      <path
                        d={`M55 128 Q85 ${112 - polymerResult.softnessRatio01 * 10} 120 ${
                          116 - polymerResult.softnessRatio01 * 6
                        } Q155 ${112 - polymerResult.softnessRatio01 * 10} 185 128 Z`}
                        fill={polymerResult.polymer.tintHex}
                        stroke="#0369a1"
                        strokeWidth={2}
                      />
                    ) : (
                      <rect
                        x={68}
                        y={78}
                        width={104}
                        height={50}
                        rx={8}
                        fill={polymerResult.isCharred ? '#1e293b' : polymerResult.polymer.tintHex}
                        stroke="#0f172a"
                        strokeWidth={2}
                      />
                    )}
                    <text
                      x={120}
                      y={106}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={800}
                      fill={polymerResult.isCharred ? '#f8fafc' : '#0f172a'}
                    >
                      {polymerResult.isMeltedOrSoftened
                        ? '軟化變形（可重塑）'
                        : polymerResult.isCharred
                          ? '焦黑碳化（未曾熔融）'
                          : '保持固定形狀'}
                    </text>
                  </svg>
                </div>
              </div>

              <div className="flex min-h-0 flex-col rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                <div className="shrink-0 flex items-center justify-between text-xs font-bold text-slate-700">
                  <span>微觀分子鏈構造動態</span>
                  <span className="font-mono text-[11px]">
                    {polymerResult.polymer.structureType === 'chain_thermoplastic'
                      ? '獨立長鏈（可滑動）'
                      : '立體網狀（共價交聯）'}
                  </span>
                </div>
                <div className="flex flex-1 min-h-0 items-center justify-center">
                  <canvas
                    ref={polymerCanvasRef}
                    data-testid="m09-polymer-micro-canvas"
                    width={280}
                    height={165}
                    className="h-full w-full max-h-full object-contain"
                  />
                </div>
              </div>
            </div>

            {showNoteDrawer && (
              <div className="absolute right-3 top-14 z-20 w-[min(380px,calc(100%-24px))] rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur">
                <p className="mb-1 text-xs font-bold text-slate-700">
                  常見製品：{polymerResult.polymer.examplesZh}
                </p>
                <p data-testid="m09-polymer-explanation" className="text-xs leading-relaxed text-slate-800">
                  <span className="font-bold text-teal-800">微觀機制：</span>
                  {polymerResult.explanationZh}
                </p>
              </div>
            )}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1">
              {POLYMER_SPECS.map((poly) => {
                const selected = poly.id === polymerId;
                const isChain = poly.structureType === 'chain_thermoplastic';
                return (
                  <button
                    key={poly.id}
                    type="button"
                    data-testid={`m09-polymer-${poly.id}`}
                    aria-pressed={selected}
                    onClick={() => handlePolymerUpdate(poly.id, polymerTempC)}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                      selected
                        ? isChain
                          ? 'border-sky-700 bg-sky-700 text-white'
                          : 'border-teal-800 bg-teal-800 text-white'
                        : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {poly.nameZh}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-1 min-w-[240px] items-center gap-1.5">
              <label htmlFor="m09-polymer-temp-slider" className="flex shrink-0 items-center gap-1 text-xs font-bold text-slate-700">
                <Flame className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
                加熱
              </label>
              <input
                id="m09-polymer-temp-slider"
                data-testid="m09-polymer-temp-slider"
                type="range"
                min={25}
                max={340}
                step={5}
                value={polymerTempC}
                onChange={(e) => handlePolymerUpdate(polymerId, Number(e.target.value))}
                className="h-11 flex-1 min-w-[100px] cursor-pointer touch-none accent-rose-600"
              />
              {[25, 150, 310].map((temp) => (
                <button
                  key={temp}
                  type="button"
                  onClick={() => handlePolymerUpdate(polymerId, temp)}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                    polymerTempC === temp
                      ? 'border-rose-700 bg-rose-600 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {temp}°C
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
