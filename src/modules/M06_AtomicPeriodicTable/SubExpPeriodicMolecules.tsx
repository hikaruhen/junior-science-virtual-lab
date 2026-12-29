import { DraggableSample, SampleModel } from './SampleModel';
import { AlkaliWaterScene } from './AlkaliWaterScene';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Atom, ClipboardPlus, Droplets, Grid2x2, RotateCcw } from 'lucide-react';
import { physicalValue, type DataPoint, type PlayIntentState } from '../../types/simulation';
import {
  ELEMENTS_FIRST_20,
  M06_MOLECULE_TARGETS,
  classifyParticleContainer,
  evaluateAlkaliMetalWaterReaction,
  getElementByAtomicNumber,
  getMoleculeTargetSpec,
  sortAlkaliMetalsByWaterReactivity,
  validateMoleculeAssembly,
  type AlkaliMetalSymbol,
  type ElementRecord,
  type M06TargetSpeciesId,
  type MatterMacroCategory,
} from './m06Engine';

export interface SubExpPeriodicMoleculesObservation {
  selectedElementAtomicNumber: number;
  selectedGroup: number;
  inspectedGroupIds: number[];
  testedAlkaliMetals: AlkaliMetalSymbol[];
  unknownElementAssignedGroup: number | null;
  activeMoleculeTargetId: M06TargetSpeciesId;
  activeAtomCounts: Record<string, number>;
  activeMoleculeValid: boolean;
  completedMoleculeTargets: M06TargetSpeciesId[];
  containerSpecies: M06TargetSpeciesId[];
  containerCategory: MatterMacroCategory | null;
}

export interface SubExpPeriodicMoleculesProps {
  playIntent?: PlayIntentState;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpPeriodicMoleculesObservation) => void;
}

const MAIN_GROUPS: ReadonlyArray<{
  group: number;
  shortLabel: string;
  fullLabel: string;
}> = [
  { group: 1, shortLabel: '1 IA', fullLabel: '第 1 族 (IA)' },
  { group: 2, shortLabel: '2 IIA', fullLabel: '第 2 族 (IIA)' },
  { group: 13, shortLabel: '13 IIIA', fullLabel: '第 13 族 (IIIA)' },
  { group: 14, shortLabel: '14 IVA', fullLabel: '第 14 族 (IVA)' },
  { group: 15, shortLabel: '15 VA', fullLabel: '第 15 族 (VA)' },
  { group: 16, shortLabel: '16 VIA', fullLabel: '第 16 族 (VIA)' },
  { group: 17, shortLabel: '17 VIIA', fullLabel: '第 17 族 (VIIA)' },
  { group: 18, shortLabel: '18 VIIIA', fullLabel: '第 18 族 (VIIIA)' },
] as const;

const UNKNOWN_GROUP_OPTIONS: ReadonlyArray<{
  group: number;
  label: string;
}> = [
  { group: 1, label: '第 1 族（鹼金屬）' },
  { group: 2, label: '第 2 族（鹼土金屬）' },
  { group: 17, label: '第 17 族（鹵素）' },
  { group: 18, label: '第 18 族（鈍氣）' },
] as const;

const ALKALI_METALS: readonly AlkaliMetalSymbol[] = ['Li', 'Na', 'K'];

const GROUP_RULE_NOTES: Readonly<Record<number, string>> = {
  1: '最外層都有 1 個電子。鋰、鈉、鉀是鹼金屬，氫卻是非金屬。',
  2: '第 2 族鹼土金屬最外層皆有 2 個價電子，易失去 2 個電子形成 +2 價陽離子（如 Be²⁺、Mg²⁺、Ca²⁺）。',
  13: '第 13 族最外層有 3 個價電子，包含類金屬硼 (B) 與典型輕金屬鋁 (Al)。',
  14: '第 14 族最外層有 4 個價電子（C、Si），常以共用電子的方式形成共價分子或網狀晶體。',
  15: '第 15 族最外層有 5 個價電子（N、P），傾向再獲得或共用 3 個電子達八隅體。',
  16: '第 16 族最外層有 6 個價電子（O、S），傾向獲得或共用 2 個電子達穩定組態。',
  17: '第 17 族鹵素最外層皆有 7 個價電子（F、Cl），極易取得 1 個電子形成 -1 價陰離子，為高活性非金屬。',
  18: '第 18 族鈍氣（He 最外層 2 個全滿，Ne、Ar 最外層 8 個八隅體）最外層電子已達穩定組態，化學性質極安定。',
};

function getMetallicityCardStyle(
  metallicity: ElementRecord['metallicity'],
  isSelected: boolean,
  isSameGroup: boolean,
): string {
  if (isSelected) {
    return 'border-teal-800 bg-teal-700 text-white shadow-sm ring-2 ring-teal-500';
  }
  const ring = isSameGroup ? 'ring-2 ring-teal-600' : '';
  if (metallicity === 'metal') {
    return `border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100 ${ring}`;
  }
  if (metallicity === 'metalloid') {
    return `border-violet-300 bg-violet-50 text-violet-950 hover:bg-violet-100 ${ring}`;
  }
  return `border-sky-300 bg-sky-50 text-sky-950 hover:bg-sky-100 ${ring}`;
}

function getMetallicityLabelZh(metallicity: ElementRecord['metallicity']): string {
  switch (metallicity) {
    case 'metal':
      return '金屬';
    case 'metalloid':
      return '類金屬';
    case 'nonmetal':
      return '非金屬';
  }
}

export function SubExpPeriodicMolecules({
  playIntent,
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpPeriodicMoleculesProps) {
  // 1. config（預設單頁分頁為 ① 週期表與未知元素歸位，保留全覽與跨頁狀態保存）
  const [sectionView, setSectionView] = useState<'periodic' | 'alkali' | 'molecules' | 'all'>('periodic');
  const [selectedAtomicNumber, setSelectedAtomicNumber] = useState<number>(11); // 預設鈉 Na
  const [selectedAlkaliSymbol, setSelectedAlkaliSymbol] = useState<AlkaliMetalSymbol>('Li');
  const [waterTempC, setWaterTempC] = useState<number>(25);
  const [usePhenolphthalein, setUsePhenolphthalein] = useState<boolean>(true);
  const [activeMoleculeTargetId, setActiveMoleculeTargetId] = useState<M06TargetSpeciesId>('H2O');

  // 2. progress
  const [inspectedGroupIds, setInspectedGroupIds] = useState<number[]>([1]);
  const [droppedMetal, setDroppedMetal] = useState<AlkaliMetalSymbol | null>(null);
  const [testedAlkaliMetals, setTestedAlkaliMetals] = useState<AlkaliMetalSymbol[]>([]);
  const [unknownAssignedGroup, setUnknownAssignedGroup] = useState<number | null>(null);

  const [modelSelected, setModelSelected] = useState(false);
  const [completedMoleculeTargets, setCompletedMoleculeTargets] = useState<M06TargetSpeciesId[]>([]);
  const [containerSpecies, setContainerSpecies] = useState<M06TargetSpeciesId[]>(['O2']);
  const [containerGuess, setContainerGuess] = useState<MatterMacroCategory | null>(null);

  // 3. ephemeral
  const [overBox, setOverBox] = useState(false);
  const sampleBox = useRef<HTMLDivElement>(null);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);

  const scroller = useRef<HTMLDivElement>(null);
  const [trial, setTrial] = useState(0);
  const [measured, setMeasured] = useState<string[]>([]);
  const prevResetRef = useRef<number>(Math.max(resetCounter, playIntent?.resetCounter ?? 0));

  const combinedResetCounter = Math.max(resetCounter, playIntent?.resetCounter ?? 0);
  useEffect(() => {
    if (combinedResetCounter !== prevResetRef.current) {
      prevResetRef.current = combinedResetCounter;
      setSelectedAtomicNumber(11);
      setMeasured([]);
      setOverBox(false);
      setSelectedAlkaliSymbol('Li');
      setWaterTempC(25);
      setUsePhenolphthalein(true);
      setInspectedGroupIds([1]);
      setDroppedMetal(null);
      setTestedAlkaliMetals([]);
      setUnknownAssignedGroup(null);
      setActiveMoleculeTargetId('H2O');
      setModelSelected(false);
      setCompletedMoleculeTargets([]);
      setContainerSpecies(['O2']);
      setContainerGuess(null);
      setRecordedNotice(null);
    }
  }, [combinedResetCounter]);

  const selectedElement = useMemo(
    () => getElementByAtomicNumber(selectedAtomicNumber) ?? ELEMENTS_FIRST_20[0],
    [selectedAtomicNumber],
  );

  const sameGroupElements = useMemo(
    () => ELEMENTS_FIRST_20.filter((el) => el.group === selectedElement.group),
    [selectedElement.group],
  );

  const alkaliReaction = useMemo(
    () =>
      evaluateAlkaliMetalWaterReaction(selectedAlkaliSymbol, {
        waterTempC,
        metalMassG: 0.5,
      }),
    [selectedAlkaliSymbol, waterTempC],
  );

  const droppedReaction = useMemo(
    () =>
      droppedMetal
        ? evaluateAlkaliMetalWaterReaction(droppedMetal, {
            waterTempC,
            metalMassG: 0.5,
          })
        : null,
    [droppedMetal, waterTempC],
  );

  const orderedAlkaliCompare = useMemo(() => {
    const sorted = sortAlkaliMetalsByWaterReactivity(['K', 'Li', 'Na']);
    return sorted.map((sym) => evaluateAlkaliMetalWaterReaction(sym, { waterTempC, metalMassG: 0.5 }));
  }, [waterTempC]);

  const activeTargetSpec = useMemo(
    () => getMoleculeTargetSpec(activeMoleculeTargetId),
    [activeMoleculeTargetId],
  );

  const atomCounts = useMemo(
    () => (modelSelected ? activeTargetSpec.expectedUnitAtoms : {}),
    [modelSelected, activeTargetSpec],
  );
  const moleculeValidation = useMemo(
    () => validateMoleculeAssembly(activeMoleculeTargetId, atomCounts),
    [activeMoleculeTargetId, atomCounts],
  );
  const containerClassification = useMemo(
    () => classifyParticleContainer(containerSpecies),
    [containerSpecies],
  );

  useEffect(() => {
    if (!moleculeValidation.isValid) return;
    setCompletedMoleculeTargets((prev) =>
      prev.includes(activeMoleculeTargetId) ? prev : [...prev, activeMoleculeTargetId],
    );
  }, [moleculeValidation.isValid, activeMoleculeTargetId]);

  useEffect(() => {
    onObservationChange?.({
      selectedElementAtomicNumber: selectedElement.atomicNumber,
      selectedGroup: selectedElement.group,
      inspectedGroupIds,
      testedAlkaliMetals,
      unknownElementAssignedGroup: unknownAssignedGroup,
      activeMoleculeTargetId,
      activeAtomCounts: atomCounts,
      activeMoleculeValid: moleculeValidation.isValid,
      completedMoleculeTargets,
      containerSpecies,
      containerCategory: containerClassification.category,
    });
  }, [
    selectedElement,
    inspectedGroupIds,
    testedAlkaliMetals,
    unknownAssignedGroup,
    activeMoleculeTargetId,
    atomCounts,
    moleculeValidation.isValid,
    completedMoleculeTargets,
    containerSpecies,
    containerClassification.category,
    onObservationChange,
  ]);

  const handleSelectElement = (el: ElementRecord) => {
    setSelectedAtomicNumber(el.atomicNumber);
    setInspectedGroupIds((prev) => (prev.includes(el.group) ? prev : [...prev, el.group]));
    if (el.symbol === 'Li' || el.symbol === 'Na' || el.symbol === 'K') {
      setDroppedMetal(null);
      setSelectedAlkaliSymbol(el.symbol);
    }
    setRecordedNotice(null);
  };

  const handleDropMetalInWater = () => {
    setTrial((t) => t + 1);
    setMeasured((prev) => [...new Set([...prev, waterTempC + ':' + selectedAlkaliSymbol])]);
    setDroppedMetal(selectedAlkaliSymbol);
    setTestedAlkaliMetals((prev) =>
      prev.includes(selectedAlkaliSymbol) ? prev : [...prev, selectedAlkaliSymbol],
    );
    setRecordedNotice(null);
  };

  const handleRecordAlkaliTest = () => {
    if (alkaliReaction.hydrogenRateMlPerSec === null || alkaliReaction.reactivityIndex === null) {
      return;
    }
    onRecordDataPoint?.({
      id: `m06-alkali-${alkaliReaction.symbol}-${Date.now()}`,
      t: alkaliReaction.atomicNumber ?? 0,
      series: {
        '產氫速率(mL/s)': physicalValue(alkaliReaction.hydrogenRateMlPerSec, {
          unit: 'mL/s',
          precision: 2,
        }),
        活性等級: physicalValue(alkaliReaction.reactivityIndex, { precision: 0 }),
      },
      note: `${alkaliReaction.nameZh}(${alkaliReaction.symbol}) 投入 ${waterTempC}°C 水中：產氫 ${alkaliReaction.hydrogenRateMlPerSec} mL/s，生成 ${alkaliReaction.hydroxideProductFormula} 與 H₂`,
    });
    setRecordedNotice(`已記錄${alkaliReaction.nameZh}的反應`);
  };

  const handleSelectMoleculeTarget = (id: M06TargetSpeciesId) => {
    setActiveMoleculeTargetId(id);
    setModelSelected(true);
    setOverBox(false);
    setRecordedNotice(null);
  };
  const handleAddAssembledToContainer = () => {
    if (!moleculeValidation.isValid) return;
    setContainerSpecies((prev) => [...prev, activeMoleculeTargetId]);
    setContainerGuess(null);
    setRecordedNotice(`已放入樣本盒`);
  };

  const handleRecordMoleculeToTable = () => {
    const totalAtoms = Object.values(atomCounts).reduce((sum, n) => sum + n, 0);
    onRecordDataPoint?.({
      id: `m06-mol-${activeMoleculeTargetId}-${Date.now()}`,
      t: completedMoleculeTargets.length + 1,
      series: {
        粒子總數: physicalValue(totalAtoms, { precision: 0 }),
        組裝驗證: physicalValue(moleculeValidation.isValid ? 1 : 0, { precision: 0 }),
      },
      note: `${activeTargetSpec.nameZh} (${activeTargetSpec.formulaDisplay})：${moleculeValidation.feedbackZh}`,
    });
    setRecordedNotice(`已記錄 ${activeTargetSpec.formulaDisplay}`);
  };

  const showPeriodic = sectionView === 'all' || sectionView === 'periodic';
  const showAlkali = sectionView === 'all' || sectionView === 'alkali';
  const showMolecules = sectionView === 'all' || sectionView === 'molecules';

  const switchView = (view: typeof sectionView) => {
    setSectionView(view);
    setRecordedNotice(null);
    scroller.current?.scrollTo(0, 0);
  };
  const button =
    'inline-flex justify-center items-center gap-1.5 min-h-[44px] min-w-[44px] px-3 rounded-xl text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed';
  const option = (selected = false) =>
    button +
    (selected
      ? ' bg-teal-700 text-white'
      : ' bg-white text-slate-700 border border-slate-300 hover:bg-teal-50');
  const primary = option(true) + ' hover:bg-teal-800';
  const split =
    'grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(300px,32%)] rounded-2xl border border-slate-200 bg-white p-4';
  const side = 'flex flex-col gap-3 rounded-2xl bg-slate-50 p-4';
  const heading = 'text-lg font-bold text-slate-900';
  const rateMax = Math.max(...orderedAlkaliCompare.map((item) => item.hydrogenRateMlPerSec ?? 0), 1);
  const isSalt = activeMoleculeTargetId === 'NaCl';
  return (
    <div data-testid="m06-sub3-root" className="flex flex-1 min-h-0 flex-col gap-2 text-sm text-slate-700">
      <div className="flex items-center flex-wrap gap-2">
        {(
          [
            ['periodic', '找元素', Grid2x2],
            ['alkali', '金屬碰水', Droplets],
            ['molecules', '分子與晶格', Atom],
            ['all', '全覽', null],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            data-testid={'m06-sub3-view-' + id}
            aria-pressed={sectionView === id}
            className={option(sectionView === id)}
            onClick={() => switchView(id)}
          >
            {Icon && <Icon size={18} />} {label}
          </button>
        ))}
        {recordedNotice && (
          <span role="status" className="text-teal-800 font-semibold">
            {recordedNotice}
          </span>
        )}
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto space-y-4 pb-1">
        {showPeriodic && (
          <section data-testid="m06-sub3-block-a" className={split}>
            <div className="min-w-0">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <h3 className={heading}>點選元素，找出同族夥伴</h3>
                <div className="flex gap-3 text-xs font-semibold">
                  <span>前 20 號</span>
                  {(['metal', 'metalloid', 'nonmetal'] as const).map((type, i) => (
                    <span key={type} className="flex gap-1 items-center">
                      <i
                        className={'rounded w-3 h-3 ' + ['bg-amber-300', 'bg-violet-300', 'bg-sky-300'][i]}
                      />
                      {getMetallicityLabelZh(type)}
                    </span>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto mt-3 p-1">
                <div className="grid grid-cols-8 gap-1.5 min-w-[400px] text-center">
                  {MAIN_GROUPS.map((g) => (
                    <span
                      key={g.group}
                      className={
                        'font-bold text-xs py-1 rounded-md ' +
                        (selectedElement.group === g.group ? 'bg-teal-700 text-white' : 'bg-slate-100')
                      }
                    >
                      {g.group} 族
                    </span>
                  ))}
                  {ELEMENTS_FIRST_20.map((el) => (
                    <button
                      key={el.symbol}
                      data-testid={'m06-ptable-el-' + el.symbol}
                      style={{
                        gridColumn: MAIN_GROUPS.findIndex((g) => g.group === el.group) + 1,
                        gridRow: el.period + 1,
                      }}
                      className={
                        'rounded-xl border h-[58px] lg:h-[66px] relative ' +
                        getMetallicityCardStyle(
                          el.metallicity,
                          selectedElement === el,
                          selectedElement.group === el.group,
                        )
                      }
                      aria-pressed={el === selectedElement}
                      onClick={() => handleSelectElement(el)}
                    >
                      <span className="absolute left-1.5 top-0.5 text-xs font-medium">{el.atomicNumber}</span>
                      <strong className="block text-xl mt-1 lg:mt-2">{el.symbol}</strong>
                      {el.nameZh}
                    </button>
                  ))}
                  <div className="col-start-3 col-span-6 row-start-5 flex items-center gap-3 pl-4 bg-teal-50 rounded-xl text-teal-900">
                    <b>同族元素</b>
                    {sameGroupElements.map((el) => (
                      <span key={el.symbol} className="font-bold">
                        {el.symbol}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 mt-2">
                <div className="shrink-0 text-teal-800 font-bold" data-testid="m06-ptable-selected-symbol">
                  {selectedElement.nameZh} {selectedElement.symbol}
                </div>
                <div className="leading-relaxed">{GROUP_RULE_NOTES[selectedElement.group]}</div>
              </div>
            </div>
            <div className={side}>
              <div className="flex items-center gap-3">
                <svg
                  viewBox="0 0 76 76"
                  role="img"
                  aria-label={`${selectedElement.nameZh}電子層排布示意`}
                  className="h-28 w-28 shrink-0"
                >
                  <circle cx="38" cy="38" r="35" fill="#ffffff" stroke="#cbd5e1" />
                  <circle cx="38" cy="38" r="6" fill="#ea580c" />
                  {selectedElement.electronShells.map((count, sIdx) => {
                    const r = 13 + sIdx * 6.5;
                    const isOuter = sIdx === selectedElement.electronShells.length - 1;
                    return (
                      <g key={`mini-shell-${sIdx}`}>
                        <circle
                          cx="38"
                          cy="38"
                          r={r}
                          fill="none"
                          stroke={isOuter ? '#0f766e' : '#94a3b8'}
                          strokeWidth={isOuter ? 1.6 : 1}
                        />
                        {Array.from({ length: count }).map((_, eIdx) => {
                          const angle = -Math.PI / 2 + (eIdx / count) * Math.PI * 2;
                          return (
                            <circle
                              key={`mini-e-${sIdx}-${eIdx}`}
                              cx={38 + r * Math.cos(angle)}
                              cy={38 + r * Math.sin(angle)}
                              r={isOuter ? 2.2 : 1.7}
                              fill={isOuter ? '#0f766e' : '#0284c7'}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
                </svg>
                <div className="space-y-1">
                  <h4 className={heading}>
                    {selectedElement.nameZh} · {getMetallicityLabelZh(selectedElement.metallicity)}
                  </h4>
                  <div>電子排列 {selectedElement.electronShells.join(' · ')}</div>
                  <div className="text-teal-800">
                    價電子{' '}
                    <strong data-testid="m06-ptable-valence-value">
                      {selectedElement.valenceElectrons} 個
                    </strong>
                  </div>
                </div>
              </div>
              <div data-testid="m06-unknown-element-panel" className="border-t pt-3 space-y-2">
                <h4 className={heading}>神祕金屬 M 在哪一族？</h4>
                <p className="leading-relaxed">它有 1 個價電子。碰水會冒氫氣，反應比鋰劇烈、比鉀溫和。</p>
                <div className="grid grid-cols-2 gap-2">
                  {UNKNOWN_GROUP_OPTIONS.map(({ group, label }) => (
                    <button
                      key={group}
                      className={option(group === unknownAssignedGroup) + ' !px-1'}
                      data-testid={'m06-assign-group-' + group}
                      onClick={() => setUnknownAssignedGroup(group)}
                    >
                      {label.split('（')[0]}
                    </button>
                  ))}
                </div>
                {unknownAssignedGroup !== null && (
                  <p
                    role="status"
                    data-testid="m06-unknown-assign-feedback"
                    className={unknownAssignedGroup === 1 ? 'font-bold text-teal-800' : 'text-amber-900'}
                  >
                    {unknownAssignedGroup === 1
                      ? '歸位正確！M 是鈉，和鋰、鉀同屬鹼金屬。'
                      : '再試試看，找找鉀和鋰在哪一欄。'}
                  </p>
                )}
                <button
                  className={button + ' text-teal-800 bg-teal-100 w-full'}
                  onClick={() => switchView('alkali')}
                >
                  比較鋰、鈉、鉀的反應 →
                </button>
              </div>
            </div>
          </section>
        )}
        {(showAlkali || droppedReaction) && (
          <section data-testid="m06-sub3-block-alkali" className={showAlkali ? split : 'hidden'}>
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap gap-2 items-center">
                <h3 className={heading + ' mr-auto'}>哪種金屬反應最劇烈？</h3>
                {orderedAlkaliCompare.map((item, i) => {
                  const symbol = ALKALI_METALS[i];
                  return (
                    <button
                      key={symbol}
                      className={option(selectedAlkaliSymbol === symbol)}
                      data-testid={'m06-alkali-select-' + symbol}
                      aria-pressed={selectedAlkaliSymbol === symbol}
                      onClick={() => {
                        setDroppedMetal(null);
                        setSelectedAlkaliSymbol(symbol);
                        setRecordedNotice(null);
                      }}
                    >
                      {item.nameZh} {symbol}
                    </button>
                  );
                })}
              </div>
              <AlkaliWaterScene
                key={droppedMetal ? 'reaction-' + trial : 'ready'}
                active={showAlkali}
                metal={selectedAlkaliSymbol}
                reaction={droppedReaction}
                temperature={waterTempC}
                indicator={usePhenolphthalein}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  className={primary}
                  data-testid="m06-sub3-drop-metal"
                  onClick={handleDropMetalInWater}
                >
                  <Droplets size={18} />
                  投入水中
                </button>
                <button
                  className={option()}
                  data-testid="m06-sub3-reset-trough"
                  onClick={() => {
                    setDroppedMetal(null);
                    setRecordedNotice(null);
                  }}
                >
                  <RotateCcw size={16} />
                  換水
                </button>
                <button
                  className={option()}
                  data-testid="m06-sub3-temp-toggle"
                  onClick={() => {
                    setWaterTempC(waterTempC === 25 ? 40 : 25);
                    setDroppedMetal(null);
                    setRecordedNotice(null);
                  }}
                >
                  水溫 {waterTempC} °C
                </button>
                <button
                  className={option(usePhenolphthalein)}
                  data-testid="m06-sub3-phenol-toggle"
                  aria-pressed={usePhenolphthalein}
                  onClick={() => setUsePhenolphthalein(!usePhenolphthalein)}
                >
                  {usePhenolphthalein ? '✓ 已加酚酞' : '加入酚酞'}
                </button>
              </div>
              <p className="text-xs text-slate-600">僅供虛擬觀察，請勿自行操作。動畫時間與大小為示意。</p>
            </div>
            <div className={side} data-testid="m06-alkali-phenomenon-box">
              <h4 className={heading}>產氫速率比較</h4>
              <p className="text-xs">同質量金屬 · {waterTempC} °C · 模型示意值</p>
              {orderedAlkaliCompare.map((item, i) => {
                const rate = item.hydrogenRateMlPerSec;
                const known = measured.includes(waterTempC + ':' + item.symbol) && rate !== null;
                return (
                  <div key={item.symbol}>
                    <div className="flex justify-between font-semibold mb-1">
                      <span>
                        {item.nameZh} {ALKALI_METALS[i]}
                      </span>
                      <span className="tabular-nums">{known ? rate.toFixed(2) + ' mL/s' : '未測試'}</span>
                    </div>
                    <div className="rounded-full bg-slate-200 h-3">
                      <div
                        className="bg-teal-600 rounded-full h-full"
                        style={{ width: known ? (100 * rate) / rateMax + '%' : 0 }}
                      />
                    </div>
                  </div>
                );
              })}
              <p className="leading-relaxed" role="status">
                {droppedReaction
                  ? {
                      Li: '鋰浮在水面，緩慢冒泡。',
                      Na: '鈉熔成銀色小球，快速移動並冒泡。',
                      K: '鉀劇烈冒泡，可能出現淡紫色火焰。',
                    }[selectedAlkaliSymbol] +
                    '生成氫氣和' +
                    droppedReaction.hydroxideProductFormula +
                    (usePhenolphthalein ? '，溶液呈鹼性，酚酞變粉紅。' : '，溶液呈鹼性。')
                  : '選一種金屬投入水中，觀察氣泡和顏色。'}
              </p>
              <button
                className={option() + ' mt-auto'}
                data-testid="m06-sub3-record-alkali"
                disabled={!droppedReaction}
                onClick={handleRecordAlkaliTest}
              >
                <ClipboardPlus size={16} />
                記錄本次結果
              </button>
            </div>
          </section>
        )}
        {showMolecules && (
          <section
            className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3"
            data-testid="m06-sub3-block-b"
          >
            <div className="grid grid-cols-5 gap-1 sm:gap-2">
              {M06_MOLECULE_TARGETS.map((target) => (
                <button
                  key={target.id}
                  data-testid={'m06-mol-target-' + target.id}
                  className={
                    option(modelSelected && target.id === activeMoleculeTargetId) + ' !px-1 flex-wrap !gap-1'
                  }
                  aria-pressed={modelSelected && target.id === activeMoleculeTargetId}
                  onClick={() => handleSelectMoleculeTarget(target.id)}
                >
                  <b className="text-lg">{target.id === 'NaCl' ? 'NaCl' : target.formulaDisplay}</b>
                  <span className="hidden sm:inline">{target.nameZh.replace(/分子|晶格/, '')}</span>
                </button>
              ))}
            </div>
            <div className="grid gap-3 min-[600px]:grid-cols-[minmax(0,1fr)_minmax(245px,40%)]">
              <div className="flex flex-col justify-center items-center gap-2 rounded-2xl bg-gradient-to-b from-sky-50 to-slate-100 p-3">
                {modelSelected ? (
                  <>
                    <h3 className={heading} data-testid="m06-mol-validation-feedback" aria-live="polite">
                      {activeTargetSpec.nameZh} · {isSalt ? 'NaCl' : activeTargetSpec.formulaDisplay}
                    </h3>
                    <DraggableSample
                      key={activeMoleculeTargetId}
                      id={activeMoleculeTargetId}
                      name={activeTargetSpec.nameZh}
                      box={sampleBox}
                      onHover={setOverBox}
                      onAdd={handleAddAssembledToContainer}
                    />
                    <p className="font-semibold text-center">
                      {isSalt ? '晶格局部 · Na⁺ 與 Cl⁻ 以 1 : 1 交替排列' : activeTargetSpec.geometryLabelZh}
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        data-testid="m06-add-to-container"
                        className={primary}
                        onClick={handleAddAssembledToContainer}
                      >
                        拖曳模型或點此放入樣本盒
                      </button>
                      <button
                        data-testid="m06-mol-record-btn"
                        className={option()}
                        onClick={handleRecordMoleculeToTable}
                      >
                        <ClipboardPlus size={16} /> 記錄
                      </button>
                    </div>
                  </>
                ) : (
                  <h3 className={heading + ' py-10 text-center'}>點選上方化學式，看看粒子如何排列</h3>
                )}
              </div>
              <div
                ref={sampleBox}
                className={side + (overBox ? ' ring-4 ring-inset ring-teal-600 !bg-teal-50' : '')}
                data-testid="m06-container-panel"
              >
                <div className="flex justify-between items-center">
                  <h4 className={heading}>樣本盒 · {containerSpecies.length} 份</h4>
                  <button
                    data-testid="m06-container-clear"
                    className={option()}
                    onClick={() => {
                      setContainerSpecies([]);
                      setContainerGuess(null);
                      setRecordedNotice(null);
                    }}
                  >
                    清空
                  </button>
                </div>
                <div
                  data-testid="m06-container-drop"
                  className="grid grid-cols-3 gap-1 rounded-xl bg-white min-h-[92px] max-h-36 overflow-auto border-2 border-dashed border-teal-300"
                >
                  {!containerSpecies.length && <span className="col-span-3 place-self-center">拖入模型</span>}
                  {containerSpecies.map((id, i) => (
                    <span key={i} className="flex flex-col items-center font-bold text-teal-950">
                      <span className="h-14 w-full">
                        <SampleModel id={id} />
                      </span>
                      {id === 'NaCl' ? id : getMoleculeTargetSpec(id).formulaDisplay}
                    </span>
                  ))}
                </div>
                <b>盒中物質屬於哪一類？</b>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['pure_element', '元素'],
                      ['pure_compound', '化合物'],
                      ['mixture', '混合物'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      className={option(containerGuess === id) + ' !px-1'}
                      disabled={!containerSpecies.length}
                      data-testid={'m06-container-guess-' + id}
                      onClick={() => setContainerGuess(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p data-testid="m06-container-classification-result" role="status">
                  {!containerGuess
                    ? '想想看，這裡是純物質還是混合物？'
                    : containerGuess === containerClassification.category
                      ? '判斷正確！' +
                        containerClassification.categoryZh +
                        '。' +
                        containerClassification.explanationZh
                      : '再想一想，先數數有幾種物質。'}
                </p>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
