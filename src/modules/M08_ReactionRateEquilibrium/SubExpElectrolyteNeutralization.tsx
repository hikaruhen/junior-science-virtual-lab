import { useEffect, useMemo, useState } from 'react';
import {
  Beaker,
  Flame,
  Lightbulb,
  PlusCircle,
  Power,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  formatPhysicalState,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  CONDUCTIVITY_SPECIMENS,
  UNKNOWN_BEAKER_SPECS,
  evaluateConductivitySpecimen,
  evaluateNeutralizationExperiment,
  type ConductivitySpecimenId,
  type ElectrolyteCategory,
  type UnknownBeakerSpec,
} from './m08Engine';

export type ElectrolyteSubTab = 'conductivity' | 'neutralization';
export type NeutralizationIndicatorId = 'universal' | 'phenolphthalein' | 'litmus';

export interface SubExpElectrolyteObservation {
  subTab: ElectrolyteSubTab;
  selectedSpecimenId: ConductivitySpecimenId;
  isPowerOn: boolean;
  testedSpecimens: ConductivitySpecimenId[];
  testedUnknownIds: UnknownBeakerSpec['id'][];
  unknownLitmusTestedIds: UnknownBeakerSpec['id'][];
  unknownAssignments: Partial<Record<UnknownBeakerSpec['id'], ElectrolyteCategory>>;
  acidVolumeMl: number;
  baseVolumeMl: number;
  pH: number;
  solutionTempC: number;
  isAtEquivalence: boolean;
  hasEvaporatedSalt: boolean;
}

export interface SubExpElectrolyteNeutralizationProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpElectrolyteObservation) => void;
}

const CATEGORY_OPTIONS: ReadonlyArray<{
  id: ElectrolyteCategory;
  label: string;
}> = [
  { id: 'acidic_electrolyte', label: '酸性電解質' },
  { id: 'basic_electrolyte', label: '鹼性電解質' },
  { id: 'neutral_electrolyte', label: '中性電解質' },
  { id: 'non_electrolyte', label: '非電解質' },
];

export function SubExpElectrolyteNeutralization({
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpElectrolyteNeutralizationProps) {
  const [subTab, setSubTab] = useState<ElectrolyteSubTab>('conductivity');

  // ① 電解質導電與未知液檢驗狀態
  const [sourceMode, setSourceMode] = useState<'known' | 'unknown'>('known');
  const [selectedSpecimenId, setSelectedSpecimenId] =
    useState<ConductivitySpecimenId>('nacl_aq');
  const [selectedUnknownId, setSelectedUnknownId] =
    useState<UnknownBeakerSpec['id']>('unknown_a');
  const [isPowerOn, setIsPowerOn] = useState<boolean>(true);
  const [testedSpecimens, setTestedSpecimens] = useState<ConductivitySpecimenId[]>([
    'nacl_aq',
  ]);
  const [testedUnknownIds, setTestedUnknownIds] = useState<UnknownBeakerSpec['id'][]>([]);
  const [unknownLitmusTestedIds, setUnknownLitmusTestedIds] = useState<
    UnknownBeakerSpec['id'][]
  >([]);
  const [unknownAssignments, setUnknownAssignments] = useState<
    Partial<Record<UnknownBeakerSpec['id'], ElectrolyteCategory>>
  >({});
  const [showLitmusDip, setShowLitmusDip] = useState<boolean>(false);

  // ② 酸鹼中和狀態
  const acidVolumeMl = 20;
  const [baseVolumeMl, setBaseVolumeMl] = useState<number>(0);
  const [indicatorId, setIndicatorId] =
    useState<NeutralizationIndicatorId>('universal');
  const [isEvaporated, setIsEvaporated] = useState<boolean>(false);

  useEffect(() => {
    if (resetCounter > 0) {
      setSourceMode('known');
      setSelectedSpecimenId('nacl_aq');
      setSelectedUnknownId('unknown_a');
      setIsPowerOn(true);
      setTestedSpecimens(['nacl_aq']);
      setTestedUnknownIds([]);
      setUnknownLitmusTestedIds([]);
      setUnknownAssignments({});
      setShowLitmusDip(false);
      setBaseVolumeMl(0);
      setIndicatorId('universal');
      setIsEvaporated(false);
    }
  }, [resetCounter]);

  const activeUnknownSpec = useMemo(
    () =>
      UNKNOWN_BEAKER_SPECS.find((u) => u.id === selectedUnknownId) ??
      UNKNOWN_BEAKER_SPECS[0],
    [selectedUnknownId],
  );

  const effectiveSpecimenId: ConductivitySpecimenId =
    sourceMode === 'unknown'
      ? activeUnknownSpec.mappedSpecimenId
      : selectedSpecimenId;

  const condResult = useMemo(
    () => evaluateConductivitySpecimen(effectiveSpecimenId, isPowerOn),
    [effectiveSpecimenId, isPowerOn],
  );

  const neutResult = useMemo(
    () =>
      evaluateNeutralizationExperiment({
        acidVolumeMl,
        baseVolumeMl,
        ambientTempC: 25,
        isEvaporated,
      }),
    [acidVolumeMl, baseVolumeMl, isEvaporated],
  );

  useEffect(() => {
    onObservationChange?.({
      subTab,
      selectedSpecimenId: effectiveSpecimenId,
      isPowerOn,
      testedSpecimens,
      testedUnknownIds,
      unknownLitmusTestedIds,
      unknownAssignments,
      acidVolumeMl,
      baseVolumeMl,
      pH: neutResult.thermal.phAnalysis.pH,
      solutionTempC: neutResult.thermal.solutionTempC,
      isAtEquivalence: neutResult.thermal.isAtEquivalence,
      hasEvaporatedSalt: neutResult.hasSaltCrystal,
    });
  }, [
    subTab,
    effectiveSpecimenId,
    isPowerOn,
    testedSpecimens,
    testedUnknownIds,
    unknownLitmusTestedIds,
    unknownAssignments,
    acidVolumeMl,
    baseVolumeMl,
    neutResult.thermal.phAnalysis.pH,
    neutResult.thermal.solutionTempC,
    neutResult.thermal.isAtEquivalence,
    neutResult.hasSaltCrystal,
    onObservationChange,
  ]);

  const handleSelectKnown = (id: ConductivitySpecimenId) => {
    setSourceMode('known');
    setSelectedSpecimenId(id);
    setShowLitmusDip(false);
    setTestedSpecimens((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const handleSelectUnknown = (id: UnknownBeakerSpec['id']) => {
    setSourceMode('unknown');
    setSelectedUnknownId(id);
    setShowLitmusDip(false);
    if (isPowerOn) {
      setTestedUnknownIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    }
  };

  const handleTogglePower = () => {
    const next = !isPowerOn;
    setIsPowerOn(next);
    if (next && sourceMode === 'unknown') {
      setTestedUnknownIds((prev) =>
        prev.includes(selectedUnknownId) ? prev : [...prev, selectedUnknownId],
      );
    }
  };

  const handleTestLitmus = () => {
    setShowLitmusDip(true);
    if (sourceMode === 'unknown') {
      setUnknownLitmusTestedIds((prev) =>
        prev.includes(selectedUnknownId) ? prev : [...prev, selectedUnknownId],
      );
    }
  };

  const handleAssignUnknown = (category: ElectrolyteCategory) => {
    setUnknownAssignments((prev) => ({
      ...prev,
      [selectedUnknownId]: category,
    }));
  };

  const handleRecordNeutralizationSnapshot = () => {
    if (!onRecordDataPoint || !neutResult.isValid) return;
    onRecordDataPoint({
      id: `m08-neut-${Date.now()}`,
      t: Number(baseVolumeMl.toFixed(1)),
      series: {
        pH: neutResult.thermal.phAnalysis.pH,
        tempC: Number(neutResult.thermal.solutionTempC.toFixed(2)),
      },
      note: `加入 NaOH ${baseVolumeMl} mL｜pH ${neutResult.thermal.phAnalysis.pH.toFixed(2)}｜${neutResult.thermal.solutionTempC.toFixed(2)} °C`,
    });
  };

  const activeIndicatorMatch =
    indicatorId === 'universal'
      ? neutResult.thermal.phAnalysis.universal
      : indicatorId === 'phenolphthalein'
        ? neutResult.thermal.phAnalysis.phenolphthalein
        : neutResult.thermal.phAnalysis.litmus;

  const formattedTemp = formatPhysicalState(neutResult.thermal.temperatureState);
  const formattedPh = formatPhysicalState(condResult.phDisplayState);

  const ionTokens = useMemo(() => {
    const tokens: Array<{
      key: string;
      label: string;
      kind: 'cation' | 'anion' | 'neutral';
      cx: number;
      cy: number;
    }> = [];
    const totalCations = condResult.spec.cationCount;
    const totalAnions = condResult.spec.anionCount;
    const totalNeutrals = condResult.spec.neutralMoleculeCount;

    for (let i = 0; i < totalCations; i++) {
      tokens.push({
        key: `cat-${i}`,
        label: condResult.spec.cationLabel,
        kind: 'cation',
        cx: [77, 129, 160, 191, 243][tokens.length % 5],
        cy: 139 + Math.floor(tokens.length / 5) * 26,
      });
    }
    for (let i = 0; i < totalAnions; i++) {
      tokens.push({
        key: `an-${i}`,
        label: condResult.spec.anionLabel,
        kind: 'anion',
        cx: [77, 129, 160, 191, 243][tokens.length % 5],
        cy: 139 + Math.floor(tokens.length / 5) * 26,
      });
    }
    for (let i = 0; i < totalNeutrals; i++) {
      tokens.push({
        key: `neu-${i}`,
        label: condResult.spec.neutralMoleculeLabel ?? '分子',
        kind: 'neutral',
        cx: [77, 129, 160, 191, 243][tokens.length % 5],
        cy: 139 + Math.floor(tokens.length / 5) * 26,
      });
    }
    return tokens;
  }, [condResult]);

  return (
    <div data-testid="m08-sub1-electrolyte" className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
      {/* 切換 ① 電解質導電 vs ② 酸鹼中和 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="m08-sub1-tab-conductivity"
            onClick={() => setSubTab('conductivity')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              subTab === 'conductivity' ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Lightbulb className="h-4 w-4" aria-hidden="true" />
            <span>① 電解質導電與盲測</span>
          </button>
          <button
            type="button"
            data-testid="m08-sub1-tab-neutralization"
            onClick={() => setSubTab('neutralization')}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              subTab === 'neutralization' ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Beaker className="h-4 w-4" aria-hidden="true" />
            <span>② 酸鹼中和與結晶</span>
          </button>
        </div>

        {subTab === 'conductivity' ? (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              data-testid="m08-cond-source-known"
              onClick={() => setSourceMode('known')}
              className={`min-h-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                sourceMode === 'known' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
              }`}
            >
              標準 (8)
            </button>
            <button
              type="button"
              data-testid="m08-cond-source-unknown"
              onClick={() => {
                setSourceMode('unknown');
                if (isPowerOn) {
                  setTestedUnknownIds((prev) =>
                    prev.includes(selectedUnknownId) ? prev : [...prev, selectedUnknownId],
                  );
                }
              }}
              className={`min-h-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                sourceMode === 'unknown' ? 'border-amber-700 bg-amber-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800'
              }`}
            >
              盲測 (5)
            </button>
            <button
              type="button"
              data-testid="m08-cond-power-toggle"
              aria-pressed={isPowerOn}
              onClick={handleTogglePower}
              className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                isPowerOn ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-slate-100 text-slate-800'
              }`}
            >
              <Power className="h-4 w-4" aria-hidden="true" />
              <span>{isPowerOn ? '通電中' : '斷電'}</span>
            </button>
            <button
              type="button"
              data-testid="m08-cond-litmus-test"
              onClick={handleTestLitmus}
              className="inline-flex min-h-[44px] items-center rounded-xl border border-indigo-300 bg-indigo-50 px-2.5 text-xs font-bold text-indigo-950"
            >
              石蕊試紙
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            {([['universal', '廣用'], ['phenolphthalein', '酚酞'], ['litmus', '石蕊']] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`m08-neut-ind-${id}`}
                onClick={() => setIndicatorId(id)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                  indicatorId === id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              data-testid="m08-neut-record"
              onClick={handleRecordNeutralizationSnapshot}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-700 px-2.5 text-xs font-bold text-white"
            >
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>記錄</span>
            </button>
          </div>
        )}
      </div>

      {subTab === 'conductivity' ? (
        <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          {/* 全幅導電測試主舞台 */}
          <div className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1.5">
              <div className="flex flex-wrap items-center gap-3">
                <span data-testid="m08-cond-specimen-title" className="text-base sm:text-lg font-extrabold text-slate-900">
                  {sourceMode === 'unknown' ? `${activeUnknownSpec.label}（盲測）` : `${condResult.spec.nameZh} ${condResult.spec.formula}`}
                </span>
                <span data-testid="m08-cond-current-readout" className="font-mono text-base sm:text-lg font-extrabold text-teal-800">
                  {formatPhysicalState(condResult.conductivityState).text}
                </span>
                <span data-testid="m08-cond-ph-readout" className="font-mono text-base sm:text-lg font-extrabold text-indigo-800">
                  {sourceMode === 'unknown' && !showLitmusDip ? '石蕊待測' : sourceMode === 'unknown' ? condResult.phAnalysis?.classificationZh : `pH ${formattedPh.text}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span data-testid="m08-cond-electroneutrality" className="hidden md:inline-block font-mono text-xs font-bold text-sky-900">
                  {sourceMode === 'unknown' ? '電中性：淨電荷 = 0' : condResult.electroneutralityText}
                </span>
                <span
                  data-testid="m08-cond-bulb-badge"
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                    condResult.bulbBrightness === 'bright'
                      ? 'border-amber-400 bg-amber-50 text-amber-900'
                      : condResult.bulbBrightness === 'dim'
                        ? 'border-yellow-300 bg-yellow-50 text-yellow-900'
                        : 'border-slate-300 bg-slate-100 text-slate-700'
                  }`}
                >
                  {condResult.bulbBrightness === 'bright' ? '強電解質' : condResult.bulbBrightness === 'dim' ? '弱電解質' : '不導電'}
                </span>
              </div>
            </div>

            <div className="flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden bg-slate-50/60 p-1.5">
              <svg
                viewBox="0 0 420 245"
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full select-none"
                data-testid="m08-conductivity-svg"
                role="img"
                aria-label="電解質導電測試電路與燒杯離子示意圖"
              >
                <rect x="26" y="28" width="64" height="34" rx="6" fill="#0f172a" />
                <text x="34" y="49" textAnchor="middle" fill="#60a5fa" fontSize="13" fontWeight="800">−</text>
                <text x="58" y="49" textAnchor="middle" fill="#ffffff" fontSize="10.5" fontWeight="700">直流電源</text>
                <text x="82" y="49" textAnchor="middle" fill="#f87171" fontSize="13" fontWeight="800">+</text>
                <polyline points="90,40 185,40" fill="none" stroke={isPowerOn ? '#dc2626' : '#94a3b8'} strokeWidth="3" />
                <line x1="185" y1="40" x2={isPowerOn ? '225' : '216'} y2={isPowerOn ? '40' : '22'} stroke="#0284c7" strokeWidth="3.5" strokeLinecap="round" />
                <circle cx="185" cy="40" r="3.5" fill="#0f172a" />
                <circle cx="225" cy="40" r="3.5" fill="#0f172a" />
                <polyline points="225,40 278,40" fill="none" stroke="#0f172a" strokeWidth="3" />
                {condResult.bulbBrightness === 'bright' && <circle cx="305" cy="40" r="30" fill="#fde047" opacity="0.55" />}
                {condResult.bulbBrightness === 'dim' && <circle cx="305" cy="40" r="24" fill="#fef08a" opacity="0.45" />}
                <circle cx="305" cy="40" r="16" fill={condResult.bulbBrightness === 'bright' ? '#facc15' : condResult.bulbBrightness === 'dim' ? '#fef08a' : '#e2e8f0'} stroke="#334155" strokeWidth="2.5" />
                <text x="305" y="70" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="700">
                  {condResult.bulbBrightness === 'bright' ? '燈泡：強亮' : condResult.bulbBrightness === 'dim' ? '燈泡：微亮' : '燈泡：不亮'}
                </text>
                <polyline points="321,40 360,40 360,92 215,92 215,120" fill="none" stroke={isPowerOn ? '#dc2626' : '#64748b'} strokeWidth="3" />
                <polyline points="26,45 14,45 14,92 105,92 105,120" fill="none" stroke={isPowerOn ? '#0284c7' : '#64748b'} strokeWidth="3" />
                <text x="105" y="84" textAnchor="middle" fill="#0369a1" fontSize="10.5" fontWeight="800">− 負極</text>
                <text x="215" y="84" textAnchor="middle" fill="#b91c1c" fontSize="10.5" fontWeight="800">+ 正極</text>
                <path d="M 55 110 L 55 218 Q 55 228 65 228 L 255 228 Q 265 228 265 218 L 265 110" fill="none" stroke="#334155" strokeWidth="3" />
                <rect x="58" y="126" width="204" height="99" rx="6" fill={condResult.spec.isAqueous ? '#e0f2fe' : '#f1f5f9'} opacity="0.85" />
                <rect x="98" y="102" width="14" height="96" rx="3" fill="#1e293b" />
                <rect x="208" y="102" width="14" height="96" rx="3" fill="#334155" />
                {isPowerOn && condResult.bulbBrightness !== 'off' && condResult.spec.isAqueous ? (
                  <g data-testid="m08-ion-drift-cues">
                    <text x="160" y="220" textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="700">← 陽離子(+)游向負極 ｜ 陰離子(−)游向正極 →</text>
                  </g>
                ) : null}
                {condResult.spec.id === 'nacl_solid' ? (
                  <g>
                    {[0, 1, 2, 3, 4, 5].map((idx) => {
                      const bx = 126 + (idx % 3) * 28;
                      const by = 188 + Math.floor(idx / 3) * 22;
                      return (
                        <g key={idx}>
                          <circle cx={bx} cy={by} r="8" fill="#0284c7" />
                          <text x={bx} y={by + 3} textAnchor="middle" fill="#fff" fontSize="8" fontWeight="700">Na⁺</text>
                          <circle cx={bx + 14} cy={by} r="8" fill="#ea580c" />
                          <text x={bx + 14} y={by + 3} textAnchor="middle" fill="#fff" fontSize="8" fontWeight="700">Cl⁻</text>
                        </g>
                      );
                    })}
                    <text x="160" y="160" textAnchor="middle" fill="#475569" fontSize="11" fontWeight="700">離子固定於晶格</text>
                  </g>
                ) : (
                  <g>
                    {ionTokens.map((tk) => (
                      <g key={tk.key}>
                        <circle cx={tk.cx} cy={tk.cy} r={tk.kind === 'neutral' ? 9 : 10} fill={tk.kind === 'cation' ? '#0284c7' : tk.kind === 'anion' ? '#ea580c' : '#64748b'} />
                        <text x={tk.cx} y={tk.cy + 3} textAnchor="middle" fill="#ffffff" fontSize={tk.label.length > 4 ? 5 : 7.5} fontWeight="700">{sourceMode === 'unknown' ? (tk.kind === 'neutral' ? '分子' : tk.kind === 'cation' ? '+' : '−') : tk.label}</text>
                      </g>
                    ))}
                  </g>
                )}
                {showLitmusDip && (
                  <g data-testid="m08-litmus-strip-visual">
                    <rect x="292" y="112" width="112" height="96" rx="8" fill="#ffffff" stroke="#cbd5e1" />
                    <text x="348" y="132" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="700">石蕊試紙結果</text>
                    <rect x="312" y="144" width="72" height="24" rx="4" fill={condResult.phAnalysis?.litmus?.hex ?? '#cbd5e1'} />
                    <text x="348" y="188" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">
                      {condResult.phAnalysis?.litmus ? `${condResult.phAnalysis.litmus.colorZh}（${condResult.phAnalysis.classificationZh}）` : '乾燥固體無法測'}
                    </text>
                  </g>
                )}
              </svg>
            </div>
          </div>

          {/* 底部精簡樣本選擇與盲測分類列 */}
          {sourceMode === 'known' ? (
            <div className="shrink-0 flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
              {CONDUCTIVITY_SPECIMENS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`m08-specimen-${item.id}`}
                  onClick={() => handleSelectKnown(item.id)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                    selectedSpecimenId === item.id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {item.nameZh}
                </button>
              ))}
            </div>
          ) : (
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 shadow-sm">
              <div className="flex flex-wrap items-center gap-1">
                {UNKNOWN_BEAKER_SPECS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`m08-unknown-beaker-${item.id}`}
                    onClick={() => handleSelectUnknown(item.id)}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                      selectedUnknownId === item.id ? 'border-amber-800 bg-amber-800 text-white' : 'border-amber-300 bg-white text-amber-950'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-xs font-bold text-slate-800">判定：</span>
                {CATEGORY_OPTIONS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`m08-unknown-classify-${cat.id}`}
                    onClick={() => handleAssignUnknown(cat.id)}
                    className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                      unknownAssignments[selectedUnknownId] === cat.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-800'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ② 全幅酸鹼中和與蒸發結晶主舞台 */
        <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex items-baseline gap-1 text-xs font-bold text-slate-700">
                  {isEvaporated ? '蒸發前 pH' : 'pH'}
                  <span data-testid="m08-neut-ph" className="font-mono text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums">
                    {neutResult.thermal.phAnalysis.pH.toFixed(2)}
                  </span>
                </span>
                <span className="flex items-baseline gap-1 text-xs font-bold text-rose-800">
                  溫度
                  <span data-testid="m08-neut-temp" className="font-mono text-lg sm:text-xl font-extrabold text-rose-700 tabular-nums">
                    {formattedTemp.text}
                  </span>
                </span>
                <span data-testid="m08-neut-volume-text" className="font-mono text-sm font-extrabold text-teal-800">
                  NaOH {baseVolumeMl.toFixed(0)} mL
                </span>
                <span data-testid="m08-neut-status-badge" className="rounded-full border border-teal-300 bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-950">
                  {neutResult.statusLabelZh}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1 font-mono text-xs font-bold">
                <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-900">H⁺ + OH⁻ → H₂O　H⁺:{neutResult.ionCounts.hPlus}</span>
                <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-900">OH⁻:{neutResult.ionCounts.ohMinus}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-800">Na⁺:{neutResult.ionCounts.naPlus}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-800">Cl⁻:{neutResult.ionCounts.clMinus}</span>
                <span className="rounded bg-teal-50 px-1.5 py-0.5 text-teal-900">生成水:{neutResult.ionCounts.waterProduced}</span>
              </div>
            </div>

            <div className="flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden bg-slate-50/60 p-1.5">
              <svg
                viewBox="0 0 400 225"
                preserveAspectRatio="xMidYMid meet"
                className="h-full w-full max-h-full select-none"
                data-testid="m08-neutralization-svg"
                role="img"
                aria-label="酸鹼中和燒杯顏色、溫度計升溫與蒸發結晶示意圖"
              >
                <text x="165" y="34" textAnchor="middle" fontSize="12" fill="#334155" fontWeight="700">鹽酸 20 mL ＋ 等濃度 NaOH {baseVolumeMl} mL</text>
                <path d="M 85 52 L 85 186 Q 85 196 95 196 L 235 196 Q 245 196 245 186 L 245 52" fill="none" stroke="#334155" strokeWidth="3" />
                {!isEvaporated ? (
                  <rect x="88" y={140 - Math.min(55, baseVolumeMl * 1.1)} width="154" height={53 + Math.min(55, baseVolumeMl * 1.1)} rx="5" fill={activeIndicatorMatch?.hex ?? '#22c55e'} opacity="0.72" />
                ) : (
                  <g>
                    <path d="M 130 92 Q 138 78 130 64" fill="none" stroke="#94a3b8" strokeWidth="2.5" strokeDasharray="4 3" />
                    <path d="M 165 88 Q 173 74 165 60" fill="none" stroke="#94a3b8" strokeWidth="2.5" strokeDasharray="4 3" />
                    <path d="M 200 92 Q 208 78 200 64" fill="none" stroke="#94a3b8" strokeWidth="2.5" strokeDasharray="4 3" />
                    {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
                      <rect key={idx} x={108 + idx * 18} y={178 + (idx % 2) * 5} width="11" height="11" rx="2" fill="#ffffff" stroke="#64748b" strokeWidth="1.5" />
                    ))}
                  </g>
                )}
                <text x="165" y="216" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="700">
                  {isEvaporated ? '蒸發水分後析出白色食鹽晶體' : `${activeIndicatorMatch?.indicatorNameZh ?? '指示劑'}：${activeIndicatorMatch?.colorZh ?? '—'}`}
                </text>
                <rect x="296" y="28" width="22" height="145" rx="11" fill="#ffffff" stroke="#475569" strokeWidth="2" />
                <circle cx="307" cy="180" r="16" fill="#dc2626" />
                <rect x="301" y={168 - Math.min(120, Math.max(8, (neutResult.thermal.solutionTempC - 20) * 8))} width="12" height={Math.min(120, Math.max(8, (neutResult.thermal.solutionTempC - 20) * 8)) + 8} rx="4" fill="#dc2626" />
                <text x="348" y="88" textAnchor="start" fill="#0f172a" fontSize="12" fontWeight="700">{formattedTemp.text}</text>
                <text x="348" y="106" textAnchor="start" fill="#b91c1c" fontSize="10.5" fontWeight="700">+{neutResult.thermal.temperatureRiseC.toFixed(2)} °C</text>
                <text x="348" y="124" textAnchor="start" fill="#475569" fontSize="10">{isEvaporated ? '蒸發前讀值' : baseVolumeMl ? '中和放熱' : '起始溫度'}</text>
              </svg>
            </div>
          </div>

          {/* 底部精簡滴定與蒸發控制列 */}
          <div className="shrink-0 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1">
              {[2, 5, 10].map((stepMl) => (
                <button
                  key={stepMl}
                  type="button"
                  data-testid={`m08-neut-add-${stepMl}`}
                  onClick={() => { setIsEvaporated(false); setBaseVolumeMl((prev) => Math.min(40, prev + stepMl)); }}
                  className="min-h-[44px] min-w-[44px] rounded-xl border border-teal-700 bg-teal-50 px-2.5 text-xs font-bold text-teal-950 hover:bg-teal-100"
                >
                  +{stepMl} mL
                </button>
              ))}
            </div>

            <label className="flex min-w-[160px] flex-1 items-center gap-2 text-xs font-bold text-slate-800">
              <span className="shrink-0">NaOH</span>
              <input
                type="range"
                min={0}
                max={40}
                step={1}
                value={baseVolumeMl}
                data-testid="m08-neut-volume-slider"
                onChange={(e) => { setIsEvaporated(false); setBaseVolumeMl(Number(e.target.value)); }}
                className="min-h-[44px] flex-1 accent-teal-700"
              />
              <span className="w-12 shrink-0 text-right font-mono text-teal-800">{baseVolumeMl}mL</span>
            </label>

            <button
              type="button"
              data-testid="m08-neut-evaporate"
              disabled={!neutResult.thermal.isAtEquivalence}
              title="恰好中和後可蒸發得到食鹽"
              aria-pressed={isEvaporated}
              onClick={() => setIsEvaporated((prev) => !prev)}
              className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-3 text-xs font-bold ${
                isEvaporated ? 'border-amber-700 bg-amber-700 text-white' : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              <Flame className="h-4 w-4" aria-hidden="true" />
              <span>{isEvaporated ? '返回溶液' : neutResult.thermal.isAtEquivalence ? '加熱蒸發' : '中和後可蒸發'}</span>
            </button>
            <button
              type="button"
              data-testid="m08-neut-reset"
              onClick={() => {
                setBaseVolumeMl(0);
                setIsEvaporated(false);
              }}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-800"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>重設</span>
            </button>
            <span data-testid="m08-neut-crystal-text" className="sr-only">
              <Sparkles aria-hidden="true" /> {neutResult.crystalSummaryZh}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
