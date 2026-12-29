import { Pipette } from './Pipette'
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
  const [isPowerOn, setIsPowerOn] = useState<boolean>(false);
  const [testedSpecimens, setTestedSpecimens] = useState<ConductivitySpecimenId[]>([]);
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
  const [prepared,setPrepared]=useState(false)
  const [ready,setReady]=useState(false)
  const [pending,setPending]=useState(0)
  const [flow,setFlow]=useState(false)
  const [shakes,setShakes]=useState(0)
  const delivered=Number((baseVolumeMl+pending).toFixed(2))
  const canDose=ready&&!isEvaporated&&delivered<40
  function prepare(){setPrepared(true)}
  function dose(amount:number){
    if(canDose)setPending(v=>Number(Math.min(40-baseVolumeMl,v+amount).toFixed(2)))
  }
  function toggleFlow(){if(canDose)setFlow(v=>!v)}
  useEffect(()=>{
    if(!pending||flow)return
    const timer=window.setTimeout(()=>{
      setBaseVolumeMl(delivered)
      setPending(0)
    },2800)
    return ()=>window.clearTimeout(timer)
  },[pending,flow,delivered])

  function mix(){
    if(!pending)return
    setFlow(false);setBaseVolumeMl(delivered);setPending(0);setShakes(v=>v+1)
  }
  function clearTrial(){
    setFlow(false);setReady(false);setPrepared(false);setPending(0);setBaseVolumeMl(0);setIsEvaporated(false)
  }
  useEffect(()=>{
    if(!flow)return
    if(!canDose||subTab!=='neutralization'){setFlow(false);return}
    const timer=window.setInterval(()=>dose(.25),100)
    return ()=>window.clearInterval(timer)
  },[flow,canDose,subTab,baseVolumeMl])


  useEffect(() => {
    if (resetCounter > 0) {
      setSourceMode('known');
      setSelectedSpecimenId('nacl_aq');
      setSelectedUnknownId('unknown_a');
      setIsPowerOn(false);
      setTestedSpecimens([]);
      setTestedUnknownIds([]);
      setUnknownLitmusTestedIds([]);
      setUnknownAssignments({});
      setShowLitmusDip(false);
      clearTrial()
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
    if(next&&sourceMode==='known')setTestedSpecimens(prev=>prev.includes(selectedSpecimenId)?prev:[...prev,selectedSpecimenId]);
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
      t: Number(baseVolumeMl.toFixed(2)),
      series: {
        pH: neutResult.thermal.phAnalysis.pH,
        tempC: Number(neutResult.thermal.solutionTempC.toFixed(2)),
      },
      note: `加入 NaOH ${baseVolumeMl} mL｜pH ${neutResult.thermal.phAnalysis.pH.toFixed(2)}｜${neutResult.thermal.solutionTempC.toFixed(2)} °C`,
    });
  };

  const light=condResult.bulbBrightness==='bright'?1:condResult.bulbBrightness==='dim'?.3:0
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
    }> = [];
    const totalCations = condResult.spec.cationCount;
    const totalAnions = condResult.spec.anionCount;
    const totalNeutrals = condResult.spec.neutralMoleculeCount;

    for (let i = 0; i < totalCations; i++) {
      tokens.push({
        key: `cat-${i}`,
        label: condResult.spec.cationLabel,
        kind: 'cation',
      });
    }
    for (let i = 0; i < totalAnions; i++) {
      tokens.push({
        key: `an-${i}`,
        label: condResult.spec.anionLabel,
        kind: 'anion',
      });
    }
    for (let i = 0; i < totalNeutrals; i++) {
      tokens.push({
        key: `neu-${i}`,
        label: condResult.spec.neutralMoleculeLabel ?? '分子',
        kind: 'neutral',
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
                disabled={!prepared||delivered>0} onClick={()=>{setIndicatorId(id);setReady(true)}}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold ${
                  ready && indicatorId === id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              data-testid="m08-neut-record"
              disabled={!ready||!!pending||flow||isEvaporated} onClick={handleRecordNeutralizationSnapshot}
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
                {/* 電路副本的電池、閘刀與燈座，端點依接線位置縮放 */}
                <path d="M24 112V92H13V40H30 M110 40H150 M230 40H259V43H269 M341 57H362V92H296V112" stroke="#334155" strokeWidth="4" fill="none"/>
                <g transform="translate(30 10) scale(.5)"><path d="M0 60 H15 M149 60 H160" stroke="#697f83" strokeWidth="6"/><rect x="24" y="18" width="108" height="80" rx="8" fill="#285364"/><ellipse cx="24" cy="58" rx="12" ry="40" fill="#183b4b"/><ellipse cx="132" cy="58" rx="12" ry="40" fill="#d5aa51"/><rect x="140" y="45" width="12" height="27" rx="3" fill="#cbd0ca" stroke="#7d8985" strokeWidth="2"/><path d="M12 33 V83" stroke="#d2dad1" strokeWidth="3"/><text x="33" y="41" fill="#dce9e5" fontSize="22">−</text><text x="115" y="40" fill="#fff8e0" fontSize="20">+</text></g>
                <g transform="translate(150 10) scale(.5)" onClick={handleTogglePower} style={{cursor:'pointer'}}><rect width="160" height="120" fill="transparent"/><rect x="18" y="25" width="124" height="75" rx="12" fill="#526c65"/><circle cx="38" cy="60" r="7" fill="#d5c591"/><circle cx="122" cy="60" r="7" fill="#d5c591"/><path d="M0 60 H38 M122 60 H160" stroke="#65858b" strokeWidth="5"/><path d={isPowerOn?"M38 60 L122 60":"M38 60 L112 18"} stroke="#ebc56a" strokeWidth="9" strokeLinecap="round"/></g>
                <g transform="translate(269 8) scale(.45)"><circle cx="80" cy="33" r="54" fill="#ffd95a" opacity={light}/><circle cx="80" cy="33" r="30" fill={light ? "#fff2a1":"#e3e2ce"} stroke="#9b925f" strokeWidth="3"/><path d="M59 56 L59 69 H101 V56" fill="#dddcc8" stroke="#9b925f" strokeWidth="2"/><rect x="55" y="67" width="50" height="23" rx="4" fill="#859594" stroke="#546d70" strokeWidth="2"/><path d="M56 72 L104 68 M56 80 L104 76 M56 88 L104 84" stroke="#dce1d7" strokeWidth="3"/><path d="M80 66 V98" stroke="#fff6df" strokeWidth="11"/><rect x="58" y="91" width="44" height="7" rx="3" fill="#483c39" stroke="#f5e7c7" strokeWidth="1.5"/><path d="M72 98 H88 L85 104 H75 Z" fill="#c5aa63" stroke="#785d35" strokeWidth="2"/><path d="M0 78 H65 V42" fill="none" stroke="#657f85" strokeWidth="4"/><path d="M95 42 V62 H80 V110 H160" fill="none" stroke="#657f85" strokeWidth="4"/><path d="M65 42 L72 30 80 44 88 30 95 42" stroke="#a17d3e" strokeWidth="3" fill="none"/></g>
                <text x="30" y="84" textAnchor="middle" fill="#0369a1" fontSize="10.5" fontWeight="800">− 負極</text>
                <text x="296" y="84" textAnchor="middle" fill="#b91c1c" fontSize="10.5" fontWeight="800">+ 正極</text>
                {/* chemistry 副本的玻璃槽液面與金屬電極 */}
                <defs><linearGradient id="m8liquid" x2="0" y2="1"><stop stopColor="#bce9ef"/><stop offset="1" stopColor="#61b7d1"/></linearGradient></defs>
                <path d="M 6 110 V218 Q6 228 16 228 H304 Q314 228 314 218 V110" fill="none" stroke="#334155" strokeWidth="3" />
                <rect x="9" y="126" width="302" height="99" rx="6" fill={condResult.spec.isAqueous ? 'url(#m8liquid)' : '#f1f5f9'} opacity="0.85" />
                {condResult.spec.isAqueous&&<path d="M9 126H311" stroke="#70abc4" strokeWidth="2"/>}
                {[24,296].map(x=><g key={x} transform={`translate(${x} 102) scale(.47)`}>
                  <rect x="-15" width="30" height="204" rx="4" fill="#243749" stroke="#506761"/>
                  <path d="M-10 5V200" stroke="#657989" strokeWidth="4"/>
                </g>)}
                {isPowerOn && condResult.bulbBrightness !== 'off' && condResult.spec.isAqueous ? (
                  <g data-testid="m08-ion-drift-cues">
                    <text x="160" y="239" textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="700">← 陽離子(+)游向負極 ｜ 陰離子(−)游向正極 →</text>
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
                    {ionTokens.map((tk,i)=>{
                      const positive=tk.kind==='cation'
                      const neutral=tk.kind==='neutral'
                      const count=positive?condResult.spec.cationCount:condResult.spec.anionCount
                      const index=positive?i:i-condResult.spec.cationCount
                      const moving=light>0&&!neutral
                      const cy=neutral?(condResult.spec.cationCount?204:150+Math.floor(i/5)*36):positive?143:175
                      const cx=58+(i%5)*51
                      const label=sourceMode==='unknown'?(neutral?'分子':positive?'+':'−'):tk.label
                      return <g data-carrier={tk.kind} key={effectiveSpecimenId+tk.key+moving} transform={neutral?`translate(${condResult.spec.cationCount?40+(i%8)*34:cx} 0)`:`translate(${46+(index+.5)*228/count} 0)`}>
                        {moving&&<><animateTransform attributeName="transform" type="translate" from={positive?'274 0':'46 0'} to={positive?'46 0':'274 0'} begin={-6*(index+.5)/count+'s'} dur="6s" repeatCount="indefinite"/>
                          <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.05;.95;1" begin={-6*(index+.5)/count+'s'} dur="6s" repeatCount="indefinite"/></>}
                        <circle cy={cy} r={neutral?11:count===8?13.5:15} fill={positive?'#0369a1':neutral?'#475569':'#c2410c'} stroke="white"/>
                        <text y={cy+4} textAnchor="middle" fill="white" fontSize={neutral&&label.length>3?7:label.length>4?8:label.length>2?11:14} fontWeight="bold">{label}</text>
                      </g>
                    })}
                  </g>
                )}
                {showLitmusDip && (
                  <g data-testid="m08-litmus-strip-visual">
                    <rect x="317" y="112" width="100" height="96" rx="8" fill="#ffffff" stroke="#cbd5e1" />
                    <text x="367" y="132" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="700">石蕊試紙結果</text>
                    <rect x="331" y="144" width="72" height="24" rx="4" fill={condResult.phAnalysis?.litmus?.hex ?? '#cbd5e1'} />
                    <text x="367" y="188" textLength="90" lengthAdjust="spacingAndGlyphs" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">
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
                <span className={!prepared||pending?"hidden":"flex items-baseline gap-1 text-xs font-bold text-slate-700"}>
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
                  已混合 {baseVolumeMl.toFixed(2)} mL
                </span>
                <span data-testid="m08-neut-status-badge" className="rounded-full border border-teal-300 bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-950">
                  {!prepared?'移取鹽酸':pending?'混合中':neutResult.statusLabelZh}
                </span>
            </div>
            </div>
            <div className="flex-1 min-h-0 bg-slate-50">
              <svg viewBox="0 0 520 290" className="w-full h-full font-bold text-sm" fill="#19384c" style={{touchAction:"none"}} data-testid="m08-neutralization-svg">
                <defs>
                  <linearGradient id="tube"><stop stopColor="#96bccc"/><stop offset=".4" stopColor="white"/><stop offset="1" stopColor="#bddbea"/></linearGradient>
                  <clipPath id="cone"><path d="M245 185V205L200 267Q197 275 210 275H310Q323 275 320 267L275 205V185Z"/></clipPath>
                </defs>
                <rect x="110" y="270" width="272" height="16" rx="5" fill="white" stroke="#9aaebc"/>
                <path d="M70 275H155M134 275V12M134 66H244" stroke="#52667a" strokeWidth="9"/>
                <rect x="238" y="55" width="44" height="20" rx="5" fill="#506476"/>
                <path d="M246 5V142L257 160V179H263V160L274 142V5Z" fill="url(#tube)" stroke="#446276" strokeWidth="2"/>
                <path d={`M247 ${13+3*delivered}q13 8 26 0V141H247Z`} fill="#67c5ee" stroke="#146580" strokeWidth=".8" opacity=".73"/>
                {Array.from({length:43},(_,i)=><g key={i}><path d={`M274 ${14+i*3}h${i%5?4:10}`} stroke="#264759"/>{i%5===0&&<text x="288" y={18+i*3} fontSize="12">{i}</text>}</g>)}
                <text x="329" y="24">NaOH · 1 M</text>
                <text x="329" y="48">初讀 1.00 mL</text>
                <text x="329" y="72">現讀 {(1+delivered).toFixed(2)} mL</text>
                <text x="329" y="96">差值 {delivered.toFixed(2)} mL</text>
                <g onClick={toggleFlow} style={{cursor:'pointer'}}>
                  <rect x="217" y="128" width="86" height="48" fill="transparent"/>
                  <rect x="230" y="146" width="60" height="12" rx="5" fill={flow?'#de6229':'#08776e'} transform={flow?'rotate(90 260 152)':undefined}/>
                  <circle cx="260" cy="152" r="7" fill="white" stroke="#365767"/>
                </g>
                <text x="316" y="155">{flow?'關閉旋塞':'旋塞 · 連滴'}</text>
                <text x="7" y="149">HCl · 1 M</text><text x="7" y="169">20.00 mL</text>
                {!prepared&&<text x="7" y="195">拖到瓶口</text>}
                <g onClick={mix} style={{cursor:'pointer'}}>
                  <animateTransform key={shakes} attributeName="transform" type="rotate" values="0 260 250;-7 260 250;7 260 250;0 260 250" dur={shakes?'0.45s':'0s'}/>
                  <path d="M240 185H245V205L200 267Q197 275 210 275H310Q323 275 320 267L275 205V185H280" stroke="#487084" strokeWidth="3" fill="#ebf6fc"/>
                  <g clipPath="url(#cone)">
                    {prepared&&!isEvaporated&&<rect x="197" y={256-delivered*.8} width="130" height="60" fill={ready&&activeIndicatorMatch?.colorKey!=='colorless'?activeIndicatorMatch?.hex:'#cdeafb'} opacity=".75" style={{transition:"fill .5s"}}/>}
                    {pending>0&&<svg x="196" y={256-delivered*.8} width="128" height="56" overflow="hidden">
                      <defs><radialGradient id="plume"><stop stopColor={indicatorId==='litmus'?'#3742bc':indicatorId==='universal'?'#872ec9':'#ec348f'}/><stop offset="1" stopColor={indicatorId==='litmus'?'#3742bc':indicatorId==='universal'?'#872ec9':'#ec348f'} stopOpacity="0"/></radialGradient></defs>
                      <style>{`
                        @keyframes m8Diffuse {
                          0% { transform:translate(64px,1px) scale(.12,.1);opacity:1 }
                          32% { transform:translate(56px,9px) scale(.35,.3);opacity:.85 }
                          66% { transform:translate(70px,16px) scale(.6,.55) }
                          100% { transform:translate(64px,19px) scale(1);opacity:var(--final) }
                        }
                      `}</style>
                      <ellipse key={flow?'pour':pending} rx="105" ry="56" fill="url(#plume)"
                        style={{'--final':flow?.65:delivered<=20?0:.8,animation:flow?'m8Diffuse 1.6s alternate infinite':'m8Diffuse 2.8s ease-out forwards'} as React.CSSProperties}/>
                    </svg>}
                    {isEvaporated&&Array.from({length:13},(_,i)=><rect key={i} x={210+i*7} y={264+i%3*2} width="7" height="7" fill="white" stroke="#789"/>)}
                  </g>
                </g>
                <Pipette id="hcl-tip" long x={60} y={125} targetX={247} targetY={181} label="HCl" color="#ad3d49" dispense={prepare} disabled={prepared}/>
                {pending>0&&<circle key={pending} cx="260" cy="180" r="3" fill="#209ccb" ref={node=>{if(node)node.animate([{transform:'translateY(0)'},{transform:`translateY(${76-delivered*.8}px)`,opacity:0}],{duration:200,fill:'forwards'})}}/>}
                <text x="333" y="207">{!prepared?'先移取鹽酸':!ready?'選上方指示劑':pending?'擴散中 · 可搖勻':isEvaporated?'白色食鹽晶體':activeIndicatorMatch?.colorZh}</text>
                <text x="333" y="230" fontSize="13">{ready&&!pending&&!isEvaporated&&indicatorId==='phenolphthalein'&&baseVolumeMl>20?'紅色保留 · 已達或超過終點':''}</text>
                <text x="333" y="254">當量點 · 酸鹼等莫耳</text>
              </svg>
            </div>
          </div>
          <div className="flex flex-wrap gap-1 text-xs font-bold [&_button]:min-h-[44px] [&_button]:rounded-xl [&_button]:border [&_button]:px-3 [&_button:disabled]:opacity-50">
            <button data-testid="pipette" disabled={prepared} onClick={prepare}>移液 20 mL</button>
            <button data-testid="flow" disabled={!canDose} onClick={toggleFlow} className="bg-teal-700 text-white">{flow?'停止':'開旋塞'}</button>
            <button data-testid="drop" disabled={!canDose||flow} onClick={()=>dose(.05)}>一滴 0.05 mL</button>
            <button data-testid="shake" disabled={!pending} onClick={mix}>搖勻</button>
            <button
              type="button"
              data-testid="m08-neut-evaporate"
              disabled={!!pending||flow||!neutResult.thermal.isAtEquivalence}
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
                clearTrial()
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
