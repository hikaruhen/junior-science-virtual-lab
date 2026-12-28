import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Atom, ClipboardPlus, Droplets, Grid2x2, Minus, Plus, RotateCcw } from 'lucide-react';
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

type AtomBallSymbol = 'H' | 'O' | 'C' | 'Na' | 'Cl';

interface AtomBallSpec {
  symbol: AtomBallSymbol;
  nameZh: string;
  fillHex: string;
  strokeHex: string;
  textHex: string;
  radius: number;
  maxCount: number;
}

const ATOM_BALL_SPECS: readonly AtomBallSpec[] = [
  {
    symbol: 'H',
    nameZh: '氫原子 H',
    fillHex: '#f8fafc',
    strokeHex: '#475569',
    textHex: '#0f172a',
    radius: 15,
    maxCount: 6,
  },
  {
    symbol: 'O',
    nameZh: '氧原子 O',
    fillHex: '#dc2626',
    strokeHex: '#991b1b',
    textHex: '#ffffff',
    radius: 21,
    maxCount: 4,
  },
  {
    symbol: 'C',
    nameZh: '碳原子 C',
    fillHex: '#334155',
    strokeHex: '#0f172a',
    textHex: '#ffffff',
    radius: 22,
    maxCount: 4,
  },
  {
    symbol: 'Na',
    nameZh: '鈉離子 Na⁺',
    fillHex: '#7c3aed',
    strokeHex: '#5b21b6',
    textHex: '#ffffff',
    radius: 21,
    maxCount: 4,
  },
  {
    symbol: 'Cl',
    nameZh: '氯離子 Cl⁻',
    fillHex: '#16a34a',
    strokeHex: '#166534',
    textHex: '#ffffff',
    radius: 23,
    maxCount: 4,
  },
] as const;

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

function createEmptyAtomCounts(): Record<AtomBallSymbol, number> {
  return { H: 0, O: 0, C: 0, Na: 0, Cl: 0 };
}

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

interface DragAtomSession {
  symbol: AtomBallSymbol;
  clientX: number;
  clientY: number;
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

  const [atomCounts, setAtomCounts] = useState<Record<AtomBallSymbol, number>>(() => createEmptyAtomCounts());
  const [completedMoleculeTargets, setCompletedMoleculeTargets] = useState<M06TargetSpeciesId[]>([]);
  const [containerSpecies, setContainerSpecies] = useState<M06TargetSpeciesId[]>(['O2']);
  const [containerGuess, setContainerGuess] = useState<MatterMacroCategory | null>(null);

  // 3. ephemeral
  const [dragAtom, setDragAtom] = useState<DragAtomSession | null>(null);
  const [dragHoverCanvas, setDragHoverCanvas] = useState<boolean>(false);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);

  const scroller = useRef<HTMLDivElement>(null);
  const [trial, setTrial] = useState(0);
  const [measured, setMeasured] = useState<string[]>([]);
  const molCanvasRef = useRef<SVGSVGElement | null>(null);
  const prevResetRef = useRef<number>(Math.max(resetCounter, playIntent?.resetCounter ?? 0));

  const combinedResetCounter = Math.max(resetCounter, playIntent?.resetCounter ?? 0);
  useEffect(() => {
    if (combinedResetCounter !== prevResetRef.current) {
      prevResetRef.current = combinedResetCounter;
      setSelectedAtomicNumber(11);
      setMeasured([]);
      setDragAtom(null);
      setDragHoverCanvas(false);
      setSelectedAlkaliSymbol('Li');
      setWaterTempC(25);
      setUsePhenolphthalein(true);
      setInspectedGroupIds([1]);
      setDroppedMetal(null);
      setTestedAlkaliMetals([]);
      setUnknownAssignedGroup(null);
      setActiveMoleculeTargetId('H2O');
      setAtomCounts(createEmptyAtomCounts());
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

  const adjustAtomCount = useCallback((symbol: AtomBallSymbol, delta: number) => {
    const spec = ATOM_BALL_SPECS.find((s) => s.symbol === symbol);
    const maxCount = spec?.maxCount ?? 6;
    setAtomCounts((prev) => ({
      ...prev,
      [symbol]: Math.max(0, Math.min(maxCount, prev[symbol] + delta)),
    }));
    setRecordedNotice(null);
  }, []);

  const isInsideMolCanvas = useCallback((clientX: number, clientY: number): boolean => {
    const svg = molCanvasRef.current;
    if (!svg) return false;
    const rect = svg.getBoundingClientRect();
    return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
  }, []);

  useEffect(() => {
    if (!dragAtom) return;
    const handleMove = (e: PointerEvent) => {
      setDragAtom((prev) => (prev ? { ...prev, clientX: e.clientX, clientY: e.clientY } : null));
      setDragHoverCanvas(isInsideMolCanvas(e.clientX, e.clientY));
    };
    const handleUp = (e: PointerEvent) => {
      if (e.isPrimary && isInsideMolCanvas(e.clientX, e.clientY)) {
        adjustAtomCount(dragAtom.symbol, 1);
      }
      setDragAtom(null);
      setDragHoverCanvas(false);
    };
    function cancel() {
      setDragAtom(null);
      setDragHoverCanvas(false);
    }
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', cancel);
    };
  }, [dragAtom, adjustAtomCount, isInsideMolCanvas]);

  const handleSelectMoleculeTarget = (id: M06TargetSpeciesId) => {
    setActiveMoleculeTargetId(id);
    setAtomCounts(createEmptyAtomCounts());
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

  const draggedSpec = dragAtom ? (ATOM_BALL_SPECS.find((s) => s.symbol === dragAtom.symbol) ?? null) : null;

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
  const isSalt = activeMoleculeTargetId === 'NaCl';
  const shownBalls = ATOM_BALL_SPECS.filter((spec) => isSalt === ['Na', 'Cl'].includes(spec.symbol));
  const rateMax = Math.max(...orderedAlkaliCompare.map((item) => item.hydrogenRateMlPerSec ?? 0), 1);
  return (
    <div data-testid="m06-sub3-root" className="flex flex-1 min-h-0 flex-col gap-2 text-sm text-slate-700">
      {dragAtom && draggedSpec && (
        <div
          aria-hidden="true"
          className="fixed z-50 pointer-events-none grid place-items-center w-12 h-12 rounded-full border-2 font-bold -translate-x-1/2 -translate-y-1/2 shadow-lg"
          style={{
            left: dragAtom.clientX,
            top: dragAtom.clientY,
            color: draggedSpec.textHex,
            background: draggedSpec.fillHex,
            borderColor: draggedSpec.strokeHex,
          }}
        >
          {draggedSpec.symbol}
        </div>
      )}
      <div className="flex items-center flex-wrap gap-2">
        {(
          [
            ['periodic', '找元素', Grid2x2],
            ['alkali', '金屬碰水', Droplets],
            ['molecules', '拼分子與晶格', Atom],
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
        {showAlkali && (
          <section data-testid="m06-sub3-block-alkali" className={split}>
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
              <svg
                viewBox="0 0 360 198"
                className="w-full h-[min(37vh,292px)] min-h-[185px] bg-gradient-to-b from-slate-50 to-sky-50 rounded-xl"
                data-testid="m06-alkali-trough-svg"
                role="img"
                aria-label="鹼金屬與水反應示意"
              >
                <defs>
                  <radialGradient id="m06-silver" cx=".35" cy=".2" r=".85">
                    <stop stopColor="#fff" />
                    <stop offset=".5" stopColor="#cbd5e1" />
                    <stop offset="1" stopColor="#64748b" />
                  </radialGradient>
                </defs>
                <ellipse cx="180" cy="179" rx="147" ry="8" fill="#cbd5e1" opacity=".55" />
                <path
                  d="M32 53 V164 Q32 178 46 178 H314 Q328 178 328 164 V53"
                  fill="#fff"
                  stroke="#64748b"
                  strokeWidth="2"
                />
                <path
                  d="M35 90 Q90 86 180 90 T325 90 V164 Q325 175 314 175 H46 Q35 175 35 164 Z"
                  fill={droppedReaction && usePhenolphthalein ? '#f9a8d4' : '#bae6fd'}
                />
                {droppedReaction ? (
                  <g key={trial}>
                    <g>
                      <animateTransform
                        attributeName="transform"
                        type="translate"
                        values="0 -58;0 3;0 0"
                        dur=".3s"
                        fill="freeze"
                      />
                      {droppedReaction.meltsIntoSphere ? (
                        <circle cx="180" cy="89" r="13" fill="url(#m06-silver)" stroke="#64748b" />
                      ) : (
                        <rect
                          x="163"
                          y="79"
                          width="34"
                          height="19"
                          rx="3"
                          fill="url(#m06-silver)"
                          stroke="#64748b"
                        />
                      )}
                      <text x="180" y="93" fontSize="11" textAnchor="middle" fontWeight="bold">
                        {droppedMetal}
                      </text>
                    </g>
                    {droppedReaction.ignitesSpontaneously && (
                      <path
                        d="M170 78 Q159 69 181 31 Q181 52 191 59 Q200 75 185 78 Q181 68 180 58 Q178 70 170 78"
                        fill="#a855f7"
                      />
                    )}
                    {Array.from({ length: (droppedReaction.reactivityIndex ?? 1) * 5 }, (_, i) => (
                      <circle
                        key={i}
                        cx={180 + (i % 2 ? 1 : -1) * (21 + i * 2)}
                        cy={85 - ((i * 11) % 34)}
                        r={2 + (i % 3)}
                        fill="white"
                        stroke="#0891b2"
                      >
                        <animate
                          attributeName="cy"
                          values="87;47"
                          dur=".85s"
                          begin={0.25 + (i % 6) * 0.1 + 's'}
                          repeatCount="3"
                        />
                      </circle>
                    ))}
                    <text x="180" y="137" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#334155">
                      {usePhenolphthalein ? '酚酞變粉紅，溶液呈鹼性' : '溶液呈鹼性，未加酚酞'}
                    </text>
                  </g>
                ) : (
                  <g>
                    <rect
                      x="160"
                      y="22"
                      height="26"
                      width="40"
                      rx="4"
                      fill="url(#m06-silver)"
                      stroke="#64748b"
                    />
                    <text x="180" y="39" textAnchor="middle" fontSize="13" fontWeight="bold">
                      {selectedAlkaliSymbol}
                    </text>
                    <path d="M180 54v24m-6-6 6 6 6-6" stroke="#0f766e" strokeWidth="2" fill="none" />
                    <text x="180" y="137" textAnchor="middle" fontSize="13" fill="#075985">
                      {waterTempC} °C 水 {usePhenolphthalein ? '＋ 酚酞' : ''}
                    </text>
                  </g>
                )}
              </svg>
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
              <p className="text-xs text-slate-600">模擬實驗，請勿自行操作。每次投入都使用新水。</p>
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
                      Na: '鈉熔成小球，快速冒泡。',
                      K: '鉀劇烈冒泡，可能出現淡紫色火焰。',
                    }[selectedAlkaliSymbol] +
                    '生成氫氣和' +
                    droppedReaction.hydroxideProductFormula +
                    '。'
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
          <section className={split} data-testid="m06-sub3-block-b">
            <div className="min-w-0 space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className={heading + ' mr-auto'}>選一種來拼</h3>
                {M06_MOLECULE_TARGETS.map((target) => (
                  <button
                    key={target.id}
                    data-testid={'m06-mol-target-' + target.id}
                    className={option(target.id === activeMoleculeTargetId)}
                    aria-pressed={target.id === activeMoleculeTargetId}
                    onClick={() => handleSelectMoleculeTarget(target.id)}
                  >
                    {completedMoleculeTargets.includes(target.id) ? '✓ ' : ''}
                    {target.formulaDisplay}
                  </button>
                ))}
              </div>
              <div className="flex gap-3 flex-wrap items-center">
                <div className="space-y-3">
                  <b>點選或拖入{isSalt ? '離子' : '原子'}</b>
                  {shownBalls.map((spec) => (
                    <div key={spec.symbol} className="flex items-center gap-1.5">
                      <button
                        style={{ background: spec.fillHex, borderColor: spec.strokeHex, color: spec.textHex }}
                        className="h-12 w-12 rounded-full shadow-sm border-2 font-bold touch-none cursor-grab"
                        aria-label={'加入' + spec.nameZh}
                        data-testid={'m06-atom-drag-' + spec.symbol}
                        onPointerDown={(e) => {
                          if (e.isPrimary && e.button === 0) {
                            if (e.currentTarget.hasPointerCapture(e.pointerId))
                              e.currentTarget.releasePointerCapture(e.pointerId);
                            setDragAtom({ symbol: spec.symbol, clientX: e.clientX, clientY: e.clientY });
                          }
                        }}
                        onClick={() => adjustAtomCount(spec.symbol, 1)}
                      >
                        {spec.nameZh.split(' ')[1]}
                      </button>
                      <button
                        className={option()}
                        disabled={atomCounts[spec.symbol] === 0}
                        data-testid={'m06-atom-minus-' + spec.symbol}
                        aria-label={'移除' + spec.nameZh}
                        onClick={() => adjustAtomCount(spec.symbol, -1)}
                      >
                        <Minus size={16} />
                      </button>
                      <strong
                        className="w-6 text-lg text-center"
                        data-testid={'m06-atom-count-' + spec.symbol}
                      >
                        {atomCounts[spec.symbol]}
                      </strong>
                      <button
                        className={option()}
                        disabled={atomCounts[spec.symbol] >= spec.maxCount}
                        data-testid={'m06-atom-plus-' + spec.symbol}
                        aria-label={'增加' + spec.nameZh}
                        onClick={() => adjustAtomCount(spec.symbol, 1)}
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="min-w-[220px] flex-1 rounded-2xl bg-teal-50/60 text-center py-2">
                  <strong className="text-lg text-teal-900">
                    {activeTargetSpec.nameZh} · {activeTargetSpec.formulaDisplay}
                  </strong>
                  <svg
                    ref={molCanvasRef}
                    viewBox="0 0 280 196"
                    data-testid="m06-molecule-canvas"
                    role="img"
                    aria-label={activeTargetSpec.nameZh + '組裝盤'}
                    className={'h-[185px] w-full rounded-xl ' + (dragHoverCanvas ? 'bg-teal-100' : '')}
                  >
                    {/* 有效分子／晶格鍵結視覺化 */}
                    {moleculeValidation.isValid ? (
                      activeMoleculeTargetId === 'H2O' ? (
                        <g>
                          <line
                            x1="140"
                            y1="92"
                            x2="88"
                            y2="132"
                            stroke="#475569"
                            strokeWidth="5"
                            strokeLinecap="round"
                          />
                          <line
                            x1="140"
                            y1="92"
                            x2="192"
                            y2="132"
                            stroke="#475569"
                            strokeWidth="5"
                            strokeLinecap="round"
                          />
                          <circle cx="140" cy="92" r="28" fill="#dc2626" stroke="#991b1b" strokeWidth="2" />
                          <text
                            x="140"
                            y="97"
                            textAnchor="middle"
                            fontSize="14"
                            fontWeight="800"
                            fill="#ffffff"
                          >
                            O
                          </text>
                          <circle cx="88" cy="132" r="18" fill="#f8fafc" stroke="#475569" strokeWidth="2" />
                          <text
                            x="88"
                            y="137"
                            textAnchor="middle"
                            fontSize="12"
                            fontWeight="800"
                            fill="#0f172a"
                          >
                            H
                          </text>
                          <circle cx="192" cy="132" r="18" fill="#f8fafc" stroke="#475569" strokeWidth="2" />
                          <text
                            x="192"
                            y="137"
                            textAnchor="middle"
                            fontSize="12"
                            fontWeight="800"
                            fill="#0f172a"
                          >
                            H
                          </text>
                        </g>
                      ) : activeMoleculeTargetId === 'CO2' ? (
                        <g>
                          <line x1="72" y1="100" x2="140" y2="100" stroke="#475569" strokeWidth="6" />
                          <line x1="140" y1="100" x2="208" y2="100" stroke="#475569" strokeWidth="6" />
                          <circle cx="72" cy="100" r="24" fill="#dc2626" stroke="#991b1b" strokeWidth="2" />
                          <text
                            x="72"
                            y="105"
                            textAnchor="middle"
                            fontSize="13"
                            fontWeight="800"
                            fill="#ffffff"
                          >
                            O
                          </text>
                          <circle cx="140" cy="100" r="26" fill="#334155" stroke="#0f172a" strokeWidth="2" />
                          <text
                            x="140"
                            y="105"
                            textAnchor="middle"
                            fontSize="14"
                            fontWeight="800"
                            fill="#ffffff"
                          >
                            C
                          </text>
                          <circle cx="208" cy="100" r="24" fill="#dc2626" stroke="#991b1b" strokeWidth="2" />
                          <text
                            x="208"
                            y="105"
                            textAnchor="middle"
                            fontSize="13"
                            fontWeight="800"
                            fill="#ffffff"
                          >
                            O
                          </text>
                        </g>
                      ) : activeMoleculeTargetId === 'O2' ? (
                        <g>
                          <line x1="104" y1="105" x2="176" y2="105" stroke="#475569" strokeWidth="6" />
                          <circle cx="104" cy="105" r="26" fill="#dc2626" stroke="#991b1b" strokeWidth="2" />
                          <text
                            x="104"
                            y="110"
                            textAnchor="middle"
                            fontSize="14"
                            fontWeight="800"
                            fill="#ffffff"
                          >
                            O
                          </text>
                          <circle cx="176" cy="105" r="26" fill="#dc2626" stroke="#991b1b" strokeWidth="2" />
                          <text
                            x="176"
                            y="110"
                            textAnchor="middle"
                            fontSize="14"
                            fontWeight="800"
                            fill="#ffffff"
                          >
                            O
                          </text>
                        </g>
                      ) : activeMoleculeTargetId === 'CH4' ? (
                        <g>
                          {[
                            [140, 48],
                            [140, 162],
                            [82, 105],
                            [198, 105],
                          ].map(([hx, hy], idx) => (
                            <g key={`ch4-h-${idx}`}>
                              <line x1="140" y1="105" x2={hx} y2={hy} stroke="#475569" strokeWidth="4.5" />
                              <circle
                                cx={hx}
                                cy={hy}
                                r="17"
                                fill="#f8fafc"
                                stroke="#475569"
                                strokeWidth="2"
                              />
                              <text
                                x={hx}
                                y={hy + 4}
                                textAnchor="middle"
                                fontSize="12"
                                fontWeight="800"
                                fill="#0f172a"
                              >
                                H
                              </text>
                            </g>
                          ))}
                          <circle cx="140" cy="105" r="25" fill="#334155" stroke="#0f172a" strokeWidth="2" />
                          <text
                            x="140"
                            y="110"
                            textAnchor="middle"
                            fontSize="14"
                            fontWeight="800"
                            fill="#ffffff"
                          >
                            C
                          </text>
                        </g>
                      ) : (
                        // 用交替填色的晶格切面表示延伸排列，避免將一對離子誤看成分子。
                        <g>
                          {Array.from({ length: 16 }, (_, idx) => {
                            const row = Math.floor(idx / 4);
                            const col = idx % 4;
                            const sodium = (row + col) % 2 === 0;
                            const x = 74 + col * 44;
                            const y = 32 + row * 44;
                            const populated = idx < 2 * atomCounts.Na;
                            return (
                              <g key={idx} opacity={populated ? 1 : 0.25}>
                                <circle
                                  cx={x}
                                  cy={y}
                                  r={sodium ? 17 : 21}
                                  fill={sodium ? '#7c3aed' : '#15803d'}
                                />
                                <text
                                  x={x}
                                  y={y + 4}
                                  fontSize="12"
                                  fontWeight="bold"
                                  textAnchor="middle"
                                  fill="white"
                                >
                                  {sodium ? 'Na⁺' : 'Cl⁻'}
                                </text>
                              </g>
                            );
                          })}
                        </g>
                      )
                    ) : (
                      // 尚未完成或比例不符時，呈現已放入的自由原子球
                      <g>
                        {(() => {
                          const balls: AtomBallSpec[] = [];
                          for (const spec of ATOM_BALL_SPECS) {
                            for (let i = 0; i < atomCounts[spec.symbol]; i++) {
                              balls.push(spec);
                            }
                          }
                          if (balls.length === 0) {
                            return (
                              <text
                                x="140"
                                y="108"
                                textAnchor="middle"
                                fontSize="12"
                                fontWeight="700"
                                fill="#64748b"
                              >
                                拖到這裡或點選 ＋
                              </text>
                            );
                          }
                          return balls.map((spec, idx) => {
                            const col = idx % 5;
                            const row = Math.floor(idx / 5);
                            const x = 44 + col * 48;
                            const y = 42 + row * 50;
                            return (
                              <g key={`placed-${spec.symbol}-${idx}`}>
                                <circle
                                  cx={x}
                                  cy={y}
                                  r={spec.radius * 0.82}
                                  fill={spec.fillHex}
                                  stroke={spec.strokeHex}
                                  strokeWidth="1.8"
                                />
                                <text
                                  x={x}
                                  y={y + 4}
                                  textAnchor="middle"
                                  fontSize="11"
                                  fontWeight="800"
                                  fill={spec.textHex}
                                >
                                  {spec.nameZh.split(' ')[1]}
                                </text>
                              </g>
                            );
                          });
                        })()}
                      </g>
                    )}
                  </svg>
                  <p className="text-xs">
                    {isSalt
                      ? '淡色表示延伸的晶格，Na⁺ 與 Cl⁻ 比例為 1 : 1'
                      : activeTargetSpec.geometryLabelZh.split('（')[0] + ' · 平面示意'}
                  </p>
                </div>
              </div>
              <p
                data-testid="m06-mol-validation-feedback"
                role="status"
                className="text-teal-900 font-semibold"
              >
                {isSalt && !moleculeValidation.isValid
                  ? '加入相同數量的鈉離子與氯離子。'
                  : moleculeValidation.feedbackZh}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  data-testid="m06-mol-clear"
                  className={option()}
                  onClick={() => handleSelectMoleculeTarget(activeMoleculeTargetId)}
                >
                  <RotateCcw size={16} />
                  重拼
                </button>
                <button
                  data-testid="m06-mol-record-btn"
                  className={option()}
                  onClick={handleRecordMoleculeToTable}
                >
                  <ClipboardPlus size={16} />
                  記錄
                </button>
                <button
                  data-testid="m06-add-to-container"
                  className={primary}
                  disabled={!moleculeValidation.isValid}
                  onClick={handleAddAssembledToContainer}
                >
                  放入樣本盒 →
                </button>
              </div>
            </div>
            <div className={side} data-testid="m06-container-panel">
              <div className="flex justify-between items-center">
                <h4 className={heading}>樣本盒</h4>
                <button
                  data-testid="m06-container-clear"
                  className={option()}
                  onClick={() => {
                    setContainerSpecies([]);
                    setContainerGuess(null);
                  }}
                >
                  清空
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-white min-h-[88px] max-h-32 overflow-auto">
                {containerSpecies.length === 0
                  ? '放入拼好的樣本，或選下方範例'
                  : containerSpecies.map((id, i) => (
                      <span
                        key={i}
                        className="rounded-xl py-2 px-3 bg-teal-50 text-lg font-bold text-teal-900"
                      >
                        {getMoleculeTargetSpec(id).formulaDisplay}
                      </span>
                    ))}
              </div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['o2', '只放 O₂', ['O2', 'O2']],
                    ['h2o', '只放 H₂O', ['H2O', 'H2O']],
                    ['mix', '兩種都放', ['O2', 'H2O']],
                  ] as const
                ).map(([id, label, sample]) => (
                  <button
                    key={id}
                    className={option() + ' !px-2'}
                    data-testid={'m06-container-preset-' + id}
                    onClick={() => {
                      setContainerSpecies([...sample]);
                      setContainerGuess(null);
                    }}
                  >
                    {label}
                  </button>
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
          </section>
        )}
      </div>
    </div>
  );
}
