import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Atom,
  BookmarkCheck,
  CheckCircle2,
  ClipboardPlus,
  History,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type SimulationMode,
} from '../../types/simulation';
import {
  analyzeAtom,
  compareIsotopes,
  computeShellElectronPositions,
  evaluateAtomIonChallenge,
  getAtomStabilityHintZh,
  type AtomComposition,
  type AtomIonChallengeTarget,
} from './m06Engine';

export interface SubExpAtomBuilderObservation {
  composition: AtomComposition;
  atomicNumber: number | null;
  massNumber: number | null;
  netCharge: number | null;
  ionNotation: string | null;
  isStableOctet: boolean;
  snapshotPairIsIsotope: boolean;
  completedChallengeIds: string[];
}

export interface SubExpAtomBuilderProps {
  mode?: SimulationMode;
  resetCounter?: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpAtomBuilderObservation) => void;
}

type ParticleKind = 'proton' | 'neutron' | 'electron';

interface DragSession {
  kind: ParticleKind;
  source: 'tray' | 'atom';
  clientX: number;
  clientY: number;
}

interface PresetAtomSpec {
  id: string;
  label: string;
  comp: AtomComposition;
}

const MAX_PROTONS = 20;
const MAX_NEUTRONS = 24;
const MAX_ELECTRONS = 20;

const SVG_SIZE = 380;
const CENTER = SVG_SIZE / 2;
const SHELL_RADII: readonly [number, number, number, number] = [62, 92, 122, 152];
const NUCLEUS_DROP_RADIUS = 76;
const SHELL_DROP_MIN_RADIUS = 30;
const SHELL_DROP_MAX_RADIUS = 176;

const PRESET_ATOMS: readonly PresetAtomSpec[] = [
  { id: 'H', label: 'H (氫)', comp: { protons: 1, neutrons: 0, electrons: 1 } },
  { id: 'C12', label: '¹²C (碳-12)', comp: { protons: 6, neutrons: 6, electrons: 6 } },
  { id: 'C14', label: '¹⁴C (碳-14)', comp: { protons: 6, neutrons: 8, electrons: 6 } },
  { id: 'Ne', label: 'Ne (氖)', comp: { protons: 10, neutrons: 10, electrons: 10 } },
  { id: 'Na', label: 'Na (鈉)', comp: { protons: 11, neutrons: 12, electrons: 11 } },
  { id: 'Mg2+', label: 'Mg²⁺ (鎂離子)', comp: { protons: 12, neutrons: 12, electrons: 10 } },
  { id: 'Cl-', label: 'Cl⁻ (氯離子)', comp: { protons: 17, neutrons: 18, electrons: 18 } },
] as const;

const BUILD_CHALLENGES: readonly AtomIonChallengeTarget[] = [
  { id: 'c12', titleZh: '電中性碳-12 原子 (¹²C)', protons: 6, expectedCharge: 0, expectedMassNumber: 12 },
  { id: 'c14', titleZh: '碳同位素 碳-14 (¹⁴C)', protons: 6, expectedCharge: 0, expectedMassNumber: 14 },
  { id: 'mg2plus', titleZh: '鎂離子 (Mg²⁺)', protons: 12, expectedCharge: 2 },
  { id: 'clminus', titleZh: '氯離子 (Cl⁻)', protons: 17, expectedCharge: -1 },
] as const;

interface NucleonPos {
  kind: 'proton' | 'neutron';
  x: number;
  y: number;
}

/**
 * 將質子與中子交錯排列於原子核中心（黃金角度螺旋緊密堆積）
 */
function buildNucleusLayout(protons: number, neutrons: number): NucleonPos[] {
  const total = protons + neutrons;
  if (total <= 0) return [];
  const items: Array<'proton' | 'neutron'> = [];
  let pRem = protons;
  let nRem = neutrons;
  while (pRem > 0 || nRem > 0) {
    if (pRem > 0) {
      items.push('proton');
      pRem--;
    }
    if (nRem > 0) {
      items.push('neutron');
      nRem--;
    }
  }

  const goldenAngle = 2.399963229728653;
  return items.map((kind, i) => {
    if (i === 0) {
      return { kind, x: CENTER, y: CENTER };
    }
    const r = Math.min(28, 5.2 * Math.sqrt(i));
    const theta = i * goldenAngle;
    return {
      kind,
      x: CENTER + r * Math.cos(theta),
      y: CENTER + r * Math.sin(theta),
    };
  });
}

function formatSignedCharge(charge: number): string {
  if (charge === 0) return '0';
  return charge > 0 ? `+${charge}` : `${charge}`;
}

function formatChargeSuperscript(charge: number): string {
  if (charge === 0) return '';
  const abs = Math.abs(charge);
  const sign = charge > 0 ? '+' : '−';
  return abs === 1 ? sign : `${abs}${sign}`;
}

export function SubExpAtomBuilder({
  mode = 'explore',
  resetCounter = 0,
  onRecordDataPoint,
  onObservationChange,
}: SubExpAtomBuilderProps) {
  // 1. config / builder counts（預設為碳-12 中性原子）
  const [protons, setProtons] = useState<number>(6);
  const [neutrons, setNeutrons] = useState<number>(6);
  const [electrons, setElectrons] = useState<number>(6);

  // 同位素比對快照
  const [snapshotA, setSnapshotA] = useState<AtomComposition | null>(null);
  const [snapshotB, setSnapshotB] = useState<AtomComposition | null>(null);

  // 挑戰與科學史說明切換
  const [activeChallengeId, setActiveChallengeId] = useState<string>('mg2plus');
  const [completedChallengeIds, setCompletedChallengeIds] = useState<string[]>([]);
  const [showHistoryCard, setShowHistoryCard] = useState<boolean>(false);

  // 3. ephemeral 拖曳狀態與提示
  const [dragSession, setDragSession] = useState<DragSession | null>(null);
  const [dragHoverZone, setDragHoverZone] = useState<'nucleus' | 'shells' | 'remove' | null>(null);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const prevResetRef = useRef<number>(resetCounter);

  useEffect(() => {
    if (resetCounter !== prevResetRef.current) {
      prevResetRef.current = resetCounter;
      setProtons(6);
      setNeutrons(6);
      setElectrons(6);
      setSnapshotA(null);
      setSnapshotB(null);
      setCompletedChallengeIds([]);
      setRecordedNotice(null);
    }
  }, [resetCounter]);

  const composition = useMemo<AtomComposition>(
    () => ({ protons, neutrons, electrons }),
    [protons, neutrons, electrons],
  );

  const analysis = useMemo(() => analyzeAtom(composition), [composition]);
  const stabilityHint = useMemo(() => getAtomStabilityHintZh(analysis), [analysis]);

  const isotopeComparison = useMemo(() => {
    if (!snapshotA || !snapshotB) return null;
    return compareIsotopes(snapshotA, snapshotB);
  }, [snapshotA, snapshotB]);

  const snapshotAAnalysis = useMemo(() => (snapshotA ? analyzeAtom(snapshotA) : null), [snapshotA]);
  const snapshotBAnalysis = useMemo(() => (snapshotB ? analyzeAtom(snapshotB) : null), [snapshotB]);

  const currentChallenge = useMemo(
    () => BUILD_CHALLENGES.find((c) => c.id === activeChallengeId) ?? BUILD_CHALLENGES[0],
    [activeChallengeId],
  );

  const challengeCheck = useMemo(
    () => evaluateAtomIonChallenge(composition, currentChallenge),
    [composition, currentChallenge],
  );

  useEffect(() => {
    if (!challengeCheck.isCompleted) return;
    setCompletedChallengeIds((prev) =>
      prev.includes(currentChallenge.id) ? prev : [...prev, currentChallenge.id],
    );
  }, [challengeCheck.isCompleted, currentChallenge.id]);

  useEffect(() => {
    onObservationChange?.({
      composition,
      atomicNumber: analysis.atomicNumber,
      massNumber: analysis.massNumber,
      netCharge: analysis.netCharge,
      ionNotation: analysis.ionNotation,
      isStableOctet: analysis.isStableOctet,
      snapshotPairIsIsotope: isotopeComparison?.areIsotopes ?? false,
      completedChallengeIds,
    });
  }, [composition, analysis, isotopeComparison, completedChallengeIds, onObservationChange]);

  const adjustParticle = useCallback((kind: ParticleKind, delta: number) => {
    setRecordedNotice(null);
    if (kind === 'proton') {
      setProtons((prev) => Math.max(0, Math.min(MAX_PROTONS, prev + delta)));
    } else if (kind === 'neutron') {
      setNeutrons((prev) => Math.max(0, Math.min(MAX_NEUTRONS, prev + delta)));
    } else {
      setElectrons((prev) => Math.max(0, Math.min(MAX_ELECTRONS, prev + delta)));
    }
  }, []);

  const getPointerSvgDistance = useCallback(
    (clientX: number, clientY: number): { insideSvg: boolean; distanceFromCenter: number } => {
      const svg = svgRef.current;
      if (!svg) return { insideSvg: false, distanceFromCenter: Infinity };
      const rect = svg.getBoundingClientRect();
      const insideSvg =
        clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
      if (!insideSvg || rect.width <= 0 || rect.height <= 0) {
        return { insideSvg: false, distanceFromCenter: Infinity };
      }
      const matrix = svg.getScreenCTM();
      if (!matrix) return { insideSvg: false, distanceFromCenter: Infinity };
      const { x: svgX, y: svgY } = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
      const distanceFromCenter = Math.hypot(svgX - CENTER, svgY - CENTER);
      return { insideSvg: true, distanceFromCenter };
    },
    [],
  );

  // 全域指標拖曳監聽（支援桌面滑鼠與平板觸控）
  useEffect(() => {
    if (!dragSession) return;

    const resolveZone = (clientX: number, clientY: number): 'nucleus' | 'shells' | 'remove' | null => {
      const { insideSvg, distanceFromCenter } = getPointerSvgDistance(clientX, clientY);
      if (dragSession.source === 'atom') {
        return !insideSvg || distanceFromCenter > SHELL_DROP_MAX_RADIUS ? 'remove' : null;
      }
      if (!insideSvg) return null;
      if (dragSession.kind === 'electron') {
        return distanceFromCenter >= SHELL_DROP_MIN_RADIUS && distanceFromCenter <= SHELL_DROP_MAX_RADIUS
          ? 'shells'
          : null;
      }
      return distanceFromCenter <= NUCLEUS_DROP_RADIUS ? 'nucleus' : null;
    };

    const handlePointerMove = (e: PointerEvent) => {
      setDragSession((prev) => (prev ? { ...prev, clientX: e.clientX, clientY: e.clientY } : null));
      setDragHoverZone(resolveZone(e.clientX, e.clientY));
    };

    const handlePointerUp = (e: PointerEvent) => {
      const zone = resolveZone(e.clientX, e.clientY);
      if (dragSession.source === 'tray') {
        if (
          (dragSession.kind === 'electron' && zone === 'shells') ||
          ((dragSession.kind === 'proton' || dragSession.kind === 'neutron') && zone === 'nucleus')
        ) {
          adjustParticle(dragSession.kind, 1);
        }
      } else if (dragSession.source === 'atom' && zone === 'remove') {
        adjustParticle(dragSession.kind, -1);
      }
      setDragSession(null);
      setDragHoverZone(null);
    };

    const cancelDrag = () => {
      setDragSession(null);
      setDragHoverZone(null);
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', cancelDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', cancelDrag);
    };
  }, [dragSession, adjustParticle, getPointerSvgDistance]);

  const startTrayDrag = (kind: ParticleKind) => (e: React.PointerEvent) => {
    e.preventDefault();
    setDragSession({
      kind,
      source: 'tray',
      clientX: e.clientX,
      clientY: e.clientY,
    });
  };

  const startAtomDrag = (kind: ParticleKind) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragSession({
      kind,
      source: 'atom',
      clientX: e.clientX,
      clientY: e.clientY,
    });
  };

  const nucleonPositions = useMemo(() => buildNucleusLayout(protons, neutrons), [protons, neutrons]);

  const shellElectrons = useMemo(() => {
    const padded = analysis.electronDistribution?.paddedShells ?? [0, 0, 0, 0];
    return computeShellElectronPositions(padded, CENTER, CENTER, SHELL_RADII);
  }, [analysis.electronDistribution]);

  const unmodeledScaleNote = useMemo(() => physicalUnmodeled('原子核與電子殼層半徑採示意放大比例繪製'), []);

  const applyPreset = (comp: AtomComposition) => {
    setProtons(comp.protons);
    setNeutrons(comp.neutrons);
    setElectrons(comp.electrons);
    setRecordedNotice(null);
  };

  const handleRecordToTable = () => {
    if (
      analysis.state.kind !== 'value' ||
      analysis.atomicNumber === null ||
      analysis.massNumber === null ||
      analysis.netCharge === null
    ) {
      return;
    }
    onRecordDataPoint?.({
      id: `m06-atom-${Date.now()}`,
      t: analysis.atomicNumber,
      series: {
        原子序Z: physicalValue(analysis.atomicNumber, { precision: 0 }),
        質量數A: physicalValue(analysis.massNumber, { precision: 0 }),
        淨電荷: physicalValue(analysis.netCharge, { precision: 0 }),
      },
      note: `${analysis.element?.nameZh ?? ''} (${analysis.ionNotation ?? ''}) · 電子層 [${analysis.electronDistribution?.shells.join('-') ?? '0'}]`,
    });
    setRecordedNotice(
      `已記錄 ${analysis.ionNotation} (Z=${analysis.atomicNumber}, A=${analysis.massNumber}) 至右側數據表`,
    );
  };

  const visiblePresets = useMemo(
    () => (mode === 'mission' ? PRESET_ATOMS.filter((p) => p.id !== 'Mg2+' && p.id !== 'Cl-') : PRESET_ATOMS),
    [mode],
  );

  const [openDrawer, setOpenDrawer] = useState<'challenge' | 'isotope' | null>(null);

  return (
    <div
      data-testid="m06-sub2-root"
      className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      {/* 拖曳中的浮動粒子幽靈指標 */}
      {dragSession ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-xs font-extrabold text-white shadow-lg"
          style={{
            left: dragSession.clientX,
            top: dragSession.clientY,
            backgroundColor:
              dragSession.kind === 'proton'
                ? '#ea580c'
                : dragSession.kind === 'neutron'
                  ? '#64748b'
                  : '#0284c7',
          }}
        >
          {dragSession.kind === 'proton' ? 'p⁺' : dragSession.kind === 'neutron' ? 'n⁰' : 'e⁻'}
        </div>
      ) : null}
      <div className="m6-work">
        <div className="m6-presets">
          <div className="flex flex-wrap items-center gap-1">
            {visiblePresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`m06-preset-${preset.id}`}
                aria-pressed={
                  protons === preset.comp.protons &&
                  neutrons === preset.comp.neutrons &&
                  electrons === preset.comp.electrons
                }
                onClick={() => applyPreset(preset.comp)}
                className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2 text-xs font-bold text-slate-800 hover:border-teal-600 hover:bg-teal-50"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              data-testid="m06-toggle-history"
              aria-expanded={showHistoryCard}
              onClick={() => setShowHistoryCard((prev) => !prev)}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                showHistoryCard
                  ? 'border-sky-700 bg-sky-700 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>探索史</span>
            </button>
            <button
              type="button"
              data-testid="m06-atom-reset-c12"
              onClick={() => applyPreset({ protons: 6, neutrons: 6, electrons: 6 })}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>¹²C</span>
            </button>
            <button
              type="button"
              data-testid="m06-atom-record-btn"
              disabled={analysis.state.kind !== 'value'}
              onClick={handleRecordToTable}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-700 px-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
            >
              <ClipboardPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>記錄</span>
            </button>
          </div>
        </div>
        <div className="m6-split">
          <section className="m6-stage relative">
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <div
                data-testid="m06-nuclide-card"
                className="flex items-center gap-1 rounded-xl border-2 border-slate-900 bg-white px-2.5 py-0.5 font-mono"
              >
                <div className="flex flex-col items-end text-sm font-extrabold leading-none text-slate-700">
                  <span data-testid="m06-display-mass-number">{analysis.massNumber ?? '—'}</span>
                  <span className="mt-1" data-testid="m06-display-atomic-number">
                    {analysis.atomicNumber ?? '—'}
                  </span>
                </div>
                <span data-testid="m06-display-symbol" className="text-3xl font-extrabold text-slate-900">
                  {analysis.element?.symbol ?? '?'}
                </span>
                {analysis.netCharge !== null && analysis.netCharge !== 0 ? (
                  <span
                    data-testid="m06-display-charge-sup"
                    className={`self-start text-sm font-extrabold ${analysis.netCharge > 0 ? 'text-orange-700' : 'text-sky-700'}`}
                  >
                    {formatChargeSuperscript(analysis.netCharge)}
                  </span>
                ) : null}
              </div>

              <span className="text-base sm:text-lg font-extrabold text-slate-900">
                {analysis.element ? `${analysis.element.nameZh} (${analysis.element.nameEn})` : '無效原子'}
              </span>
              <span className="font-mono text-sm sm:text-base font-extrabold text-teal-800">
                殼層{' '}
                {analysis.electronDistribution
                  ? analysis.electronDistribution.shells.length > 0
                    ? analysis.electronDistribution.shells.join('-')
                    : '0'
                  : '—'}
              </span>
              <span
                data-testid="m06-net-charge-value"
                className={`font-mono text-sm sm:text-base font-extrabold ${
                  analysis.netCharge === null
                    ? 'text-slate-500'
                    : analysis.netCharge === 0
                      ? 'text-emerald-700'
                      : analysis.netCharge > 0
                        ? 'text-orange-700'
                        : 'text-sky-700'
                }`}
              >
                {analysis.netCharge === 0 ? '電中性' : '電荷'}{' '}
                {analysis.netCharge === 0
                  ? ''
                  : analysis.netCharge !== null
                    ? formatSignedCharge(analysis.netCharge)
                    : '—'}
              </span>
            </div>
            {analysis.state.kind === 'invalid' ? (
              <div
                data-testid="m06-atom-invalid-banner"
                className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-950"
              >
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-rose-700" aria-hidden="true" />
                  {analysis.state.reason}
                </span>
                <button
                  type="button"
                  onClick={() => setProtons(1)}
                  className="min-h-[44px] min-w-[44px] rounded-lg border border-rose-400 bg-white px-3 font-bold text-rose-900"
                >
                  放回 1 顆質子 (H)
                </button>
              </div>
            ) : null}

            {/* 超大同心圓 2-8-8-2 原子建構盤 SVG */}
            <div className="flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden p-2">
              <svg
                ref={svgRef}
                viewBox={electrons > 18 ? '0 0 380 380' : electrons > 10 ? '48 48 284 284' : '74 74 232 232'}
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label="2-8-8-2 同心圓原子核與電子殼層建構盤"
                className="h-full w-full max-h-full select-none touch-none"
              >
                {/* 電子殼層寬帶互動區（>= 44×44 px，避免細小透明圓互搶事件） */}
                {electrons > 0 ? (
                  <circle
                    data-testid="m06-shell-hit-zone"
                    cx={CENTER}
                    cy={CENTER}
                    r="107"
                    fill="none"
                    stroke="transparent"
                    strokeWidth="100"
                    onPointerDown={startAtomDrag('electron')}
                    className="cursor-grab active:cursor-grabbing"
                  />
                ) : null}

                {/* 電子殼層拖曳目標高亮 */}
                {dragSession?.source === 'tray' && dragSession.kind === 'electron' ? (
                  <circle
                    cx={CENTER}
                    cy={CENTER}
                    r={electrons > 18 ? 164 : electrons > 10 ? 132 : 104}
                    fill={dragHoverZone === 'shells' ? 'rgba(2, 132, 199, 0.10)' : 'rgba(2, 132, 199, 0.04)'}
                    stroke="#0284c7"
                    strokeWidth={dragHoverZone === 'shells' ? 3 : 1.5}
                    strokeDasharray="6 4"
                    className="pointer-events-none"
                  />
                ) : null}

                {/* 2-8-8-2 同心圓軌道 */}
                {SHELL_RADII.map((radius, idx) => {
                  const countInShell = analysis.electronDistribution?.paddedShells[idx] ?? 0;
                  const isActiveShell = countInShell > 0;
                  if (!isActiveShell && idx !== 0) return null;
                  const isOuterActive =
                    analysis.electronDistribution !== null &&
                    idx === analysis.electronDistribution.shells.length - 1;
                  return (
                    <g key={`shell-${idx}`} className="pointer-events-none">
                      <circle
                        cx={CENTER}
                        cy={CENTER}
                        r={radius}
                        fill="none"
                        stroke={
                          isOuterActive && analysis.isStableOctet
                            ? '#059669'
                            : isActiveShell
                              ? '#0284c7'
                              : '#cbd5e1'
                        }
                        strokeWidth={isOuterActive ? 2.2 : 1.4}
                        strokeDasharray={isActiveShell ? undefined : '5 5'}
                      />
                    </g>
                  );
                })}

                {/* 共同原子核點擊／拖曳區（>= 44×44 CSS px，取代 12×12px 個別粒子熱區） */}
                <circle
                  data-testid="m06-nucleus-hit-zone"
                  cx={CENTER}
                  cy={CENTER}
                  r={dragSession?.source === 'tray' && dragSession.kind !== 'electron' ? 54 : 44}
                  fill={
                    dragSession?.source === 'tray' && dragSession.kind !== 'electron'
                      ? dragHoverZone === 'nucleus'
                        ? 'rgba(234, 88, 12, 0.18)'
                        : 'rgba(234, 88, 12, 0.08)'
                      : 'rgba(241, 245, 249, 0.85)'
                  }
                  stroke={
                    dragSession?.source === 'tray' && dragSession.kind !== 'electron' ? '#ea580c' : '#94a3b8'
                  }
                  strokeWidth={dragHoverZone === 'nucleus' ? 2.5 : 1.2}
                  strokeDasharray="4 3"
                  onPointerDown={
                    protons > 0
                      ? startAtomDrag('proton')
                      : neutrons > 0
                        ? startAtomDrag('neutron')
                        : undefined
                  }
                  className={protons > 0 || neutrons > 0 ? 'cursor-grab active:cursor-grabbing' : ''}
                />

                {/* 原子核質子與中子（純視覺渲染，事件由共同原子核點擊區與右側按鈕處理） */}
                {nucleonPositions.map((nuc, idx) => (
                  <g key={`nuc-${idx}`} className="pointer-events-none">
                    <circle
                      cx={nuc.x}
                      cy={nuc.y}
                      r="6.2"
                      fill={nuc.kind === 'proton' ? '#ea580c' : '#64748b'}
                      stroke="#ffffff"
                      strokeWidth="1.2"
                    />
                    {nuc.kind === 'proton' ? (
                      <text
                        x={nuc.x}
                        y={nuc.y + 2.8}
                        textAnchor="middle"
                        fontSize="8"
                        fontWeight="800"
                        fill="#ffffff"
                      >
                        +
                      </text>
                    ) : null}
                  </g>
                ))}

                {/* 殼層電子（純視覺渲染，事件由殼層寬帶區與右側按鈕處理） */}
                {shellElectrons.map((el) => (
                  <g key={`el-${el.shellIndex}-${el.electronIndexInShell}`} className="pointer-events-none">
                    <circle cx={el.x} cy={el.y} r="7.5" fill="#0284c7" stroke="#ffffff" strokeWidth="1.5" />
                    <text
                      x={el.x}
                      y={el.y + 3}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="800"
                      fill="#ffffff"
                    >
                      −
                    </text>
                  </g>
                ))}

                {/* 中央空白提示 */}
                {protons === 0 && neutrons === 0 ? (
                  <text
                    x={CENTER}
                    y={CENTER + 4}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="700"
                    fill="#b91c1c"
                    className="pointer-events-none"
                  >
                    拖曳質子到此
                  </text>
                ) : null}
              </svg>
            </div>
            <div className="flex justify-center pb-2">
              <span
                data-testid="m06-stability-hint"
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                  stabilityHint.isOctetOrFullOuterShell
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <Atom className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{stabilityHint.stabilityTitleZh}</span>
              </span>
            </div>
            {/* 浮動抽屜：科學史 / 建構挑戰 / 同位素比對 */}
            {showHistoryCard ? (
              <div className="absolute right-3 top-14 z-20 w-[min(94%,460px)] rounded-2xl border border-sky-300 bg-white/95 p-3 text-xs text-slate-800 shadow-xl backdrop-blur">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-bold text-sky-950">原子探索史</span>
                  <button
                    type="button"
                    onClick={() => setShowHistoryCard(false)}
                    className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-slate-50 px-3 font-bold"
                  >
                    收合
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-2">
                    <div className="font-bold text-sky-900">湯姆森發現電子</div>
                    <p className="mt-0.5 leading-relaxed">陰極射線實驗證實原子內含帶負電電子。</p>
                  </div>
                  <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-2">
                    <div className="font-bold text-sky-900">拉塞福發現原子核</div>
                    <p className="mt-0.5 leading-relaxed">α 粒子撞金箔證實正電與質量集中於極小原子核。</p>
                  </div>
                </div>
              </div>
            ) : null}
          </section>
          <aside className="m6-controls m6-builder">
            <h3 className="font-bold">拖曳粒子，或按 ＋／－</h3>
            <div className="grid gap-2">
              {/* 質子 */}
              <div className="flex items-center justify-between gap-1.5 rounded-xl border border-orange-200 bg-orange-50/80 px-2 py-1 shadow-sm">
                <button
                  type="button"
                  data-testid="m06-drag-proton"
                  onPointerDown={startTrayDrag('proton')}
                  className="flex min-h-[44px] min-w-[44px] cursor-grab items-center gap-1.5 rounded-xl border border-orange-300 bg-white px-2.5 text-sm font-bold text-slate-900 shadow-sm touch-none active:cursor-grabbing"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-orange-600 text-[11px] font-extrabold text-white">
                    p⁺
                  </span>
                  <span>質子</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="m06-proton-minus"
                    aria-label="移除質子"
                    disabled={protons <= 0}
                    onClick={() => adjustParticle('proton', -1)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-900 disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span
                    data-testid="m06-proton-count"
                    className="w-7 text-center font-mono text-base font-extrabold text-slate-900 tabular-nums"
                  >
                    {protons}
                  </span>
                  <button
                    type="button"
                    data-testid="m06-proton-plus"
                    aria-label="增加質子"
                    disabled={protons >= MAX_PROTONS}
                    onClick={() => adjustParticle('proton', 1)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-900 disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* 中子 */}
              <div className="flex items-center justify-between gap-1.5 rounded-xl border border-slate-300 bg-slate-100/80 px-2 py-1 shadow-sm">
                <button
                  type="button"
                  data-testid="m06-drag-neutron"
                  onPointerDown={startTrayDrag('neutron')}
                  className="flex min-h-[44px] min-w-[44px] cursor-grab items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-900 shadow-sm touch-none active:cursor-grabbing"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-600 text-[11px] font-extrabold text-white">
                    n⁰
                  </span>
                  <span>中子</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="m06-neutron-minus"
                    aria-label="移除中子"
                    disabled={neutrons <= 0}
                    onClick={() => adjustParticle('neutron', -1)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-900 disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span
                    data-testid="m06-neutron-count"
                    className="w-7 text-center font-mono text-base font-extrabold text-slate-900 tabular-nums"
                  >
                    {neutrons}
                  </span>
                  <button
                    type="button"
                    data-testid="m06-neutron-plus"
                    aria-label="增加中子"
                    disabled={neutrons >= MAX_NEUTRONS}
                    onClick={() => adjustParticle('neutron', 1)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-900 disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* 電子 */}
              <div className="flex items-center justify-between gap-1.5 rounded-xl border border-sky-200 bg-sky-50/80 px-2 py-1 shadow-sm">
                <button
                  type="button"
                  data-testid="m06-drag-electron"
                  onPointerDown={startTrayDrag('electron')}
                  className="flex min-h-[44px] min-w-[44px] cursor-grab items-center gap-1.5 rounded-xl border border-sky-300 bg-white px-2.5 text-sm font-bold text-slate-900 shadow-sm touch-none active:cursor-grabbing"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-600 text-[11px] font-extrabold text-white">
                    e⁻
                  </span>
                  <span>電子</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="m06-electron-minus"
                    aria-label="移除電子"
                    disabled={electrons <= 0}
                    onClick={() => adjustParticle('electron', -1)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-900 disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span
                    data-testid="m06-electron-count"
                    className="w-7 text-center font-mono text-base font-extrabold text-slate-900 tabular-nums"
                  >
                    {electrons}
                  </span>
                  <button
                    type="button"
                    data-testid="m06-electron-plus"
                    aria-label="增加電子"
                    disabled={electrons >= MAX_ELECTRONS}
                    onClick={() => adjustParticle('electron', 1)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-900 disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <span className="sr-only">
                {unmodeledScaleNote.display}
                {recordedNotice}
              </span>
            </div>
            <div className="flex gap-1 justify-center">
              <button
                type="button"
                data-testid="m06-atom-challenge-tab"
                aria-expanded={openDrawer === 'challenge'}
                onClick={() => setOpenDrawer((v) => (v === 'challenge' ? null : 'challenge'))}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                  openDrawer === 'challenge'
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  挑戰 {completedChallengeIds.length}/{BUILD_CHALLENGES.length}
                </span>
              </button>
              <button
                type="button"
                data-testid="m06-atom-compare-tab"
                aria-expanded={openDrawer === 'isotope'}
                onClick={() => setOpenDrawer((v) => (v === 'isotope' ? null : 'isotope'))}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                  openDrawer === 'isotope'
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>同位素比對</span>
              </button>
            </div>
            {!openDrawer && (
              <div className="m6-values" aria-live="polite">
                <div>
                  原子序 <b>{analysis.atomicNumber ?? '—'}</b>
                  <small>質子數</small>
                </div>
                <div>
                  質量數 <b>{analysis.massNumber ?? '—'}</b>
                  <small>質子＋中子</small>
                </div>
                <div>
                  淨電荷 <b>{analysis.netCharge === null ? '—' : formatSignedCharge(analysis.netCharge)}</b>
                  <small>質子－電子</small>
                </div>
              </div>
            )}
            {openDrawer === 'challenge' ? (
              <div className="m6-extra">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">
                    建構挑戰 ({completedChallengeIds.length}/{BUILD_CHALLENGES.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpenDrawer(null)}
                    className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-bold"
                  >
                    收合
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BUILD_CHALLENGES.map((ch) => {
                    const done = completedChallengeIds.includes(ch.id);
                    const selected = ch.id === activeChallengeId;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        data-testid={`m06-challenge-${ch.id}`}
                        aria-pressed={selected}
                        onClick={() => setActiveChallengeId(ch.id)}
                        className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                          selected
                            ? 'border-teal-700 bg-teal-700 text-white'
                            : done
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              : 'border-slate-300 bg-white text-slate-800'
                        }`}
                      >
                        {done ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                        <span>{ch.titleZh}</span>
                      </button>
                    );
                  })}
                </div>
                <div
                  data-testid="m06-challenge-feedback"
                  className={`mt-2 rounded-xl border px-2.5 py-1.5 text-xs font-semibold ${
                    challengeCheck.isCompleted
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  {challengeCheck.feedbackZh}
                </div>
              </div>
            ) : null}

            {openDrawer === 'isotope' ? (
              <div className="m6-extra">
                <p className="mb-2 text-sm font-bold">釘選 A，改變粒子數，再釘選 B。</p>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="m06-pin-snapshot-a"
                    disabled={analysis.state.kind !== 'value'}
                    onClick={() => setSnapshotA({ ...composition })}
                    className="min-h-[44px] flex-1 rounded-xl border border-teal-700 bg-white text-xs font-bold text-teal-800 disabled:opacity-40"
                  >
                    釘選快照 A
                  </button>
                  <button
                    type="button"
                    data-testid="m06-pin-snapshot-b"
                    disabled={analysis.state.kind !== 'value'}
                    onClick={() => setSnapshotB({ ...composition })}
                    className="min-h-[44px] flex-1 rounded-xl border border-sky-700 bg-white text-xs font-bold text-sky-800 disabled:opacity-40"
                  >
                    釘選快照 B
                  </button>
                </div>
                {isotopeComparison ? (
                  <div
                    data-testid="m06-isotope-result"
                    className={`mt-2 rounded-xl border p-2 text-xs ${isotopeComparison.areIsotopes ? 'border-emerald-300 bg-emerald-50 text-emerald-950' : 'border-slate-200 bg-slate-50 text-slate-800'}`}
                  >
                    <div className="font-bold">
                      {isotopeComparison.areIsotopes
                        ? '互為同位素！'
                        : isotopeComparison.isSameNuclide
                          ? '同一核種'
                          : isotopeComparison.isIsobar
                            ? '同量素'
                            : '不同元素'}
                    </div>
                    <p className="mt-0.5">{isotopeComparison.reasonZh}</p>
                  </div>
                ) : null}
                <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                    <div className="font-bold text-slate-700">快照 A</div>
                    {snapshotA && snapshotAAnalysis?.element ? (
                      <div className="font-mono text-slate-900">
                        {snapshotAAnalysis.massNumber}
                        {snapshotAAnalysis.ionNotation} (p={snapshotA.protons}, n={snapshotA.neutrons})
                      </div>
                    ) : (
                      <div className="text-slate-400">尚未釘選</div>
                    )}
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                    <div className="font-bold text-slate-700">快照 B</div>
                    {snapshotB && snapshotBAnalysis?.element ? (
                      <div className="font-mono text-slate-900">
                        {snapshotBAnalysis.massNumber}
                        {snapshotBAnalysis.ionNotation} (p={snapshotB.protons}, n={snapshotB.neutrons})
                      </div>
                    ) : (
                      <div className="text-slate-400">尚未釘選</div>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
            {recordedNotice && <p role="status">{recordedNotice}</p>}
          </aside>
        </div>
      </div>
    </div>
  );
}
