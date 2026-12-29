import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { History, Minus, Plus, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { AtomHistory } from './AtomHistory';
import { physicalValue, type DataPoint, type SimulationMode } from '../../types/simulation';
import {
  analyzeAtom,
  compareIsotopes,
  computeShellElectronPositions,
  evaluateAtomIonChallenge,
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
const SHELL_RADII: readonly [number, number, number, number] = [92, 116, 140, 164];
const NUCLEUS_DROP_RADIUS = 78;
const SHELL_DROP_MIN_RADIUS = 76;
const SHELL_DROP_MAX_RADIUS = 180;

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
  radius: number;
}

// The distance between each pair of guide rings is one decade of magnification.
function NuclearZoom({
  running,
  advance,
  particles,
}: {
  running: boolean;
  advance: () => void;
  particles: NucleonPos[];
}) {
  const [step, setStep] = useState(0);
  const next = useRef(advance);
  next.current = advance;
  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    let frame = 0;
    function move(now: number) {
      const t = Math.max(0, Math.min(1, (now - start) / 3400));
      setStep(Math.log10(50000) * (t * t * (3 - 2 * t)));
      if (t < 1 || now - start < 3650) frame = requestAnimationFrame(move);
      else next.current();
    }
    frame = requestAnimationFrame(move);
    return () => cancelAnimationFrame(frame);
  }, [running]);
  const factor = 10 ** step;
  const size = (150 * factor) / 50000;
  return (
    <button
      className="absolute inset-0 h-full w-full overflow-hidden"
      aria-label={running ? '略過放大動畫' : '放大原子核'}
      onClick={advance}
    >
      <svg viewBox="0 0 520 350" className="h-full w-full" role="img" aria-label="從原子全貌逐步放大至原子核">
        <defs>
          <radialGradient id="m6a-cloud">
            <stop stopColor="#1674bd" stopOpacity=".45" />
            <stop offset=".56" stopColor="#2d96da" stopOpacity=".24" />
            <stop offset="1" stopColor="#bbecff" stopOpacity=".04" />
          </radialGradient>
        </defs>
        <g transform="translate(260 166)">
          {running && <circle r="310" fill="url(#m6a-cloud)" opacity={Math.min(0.35, step * 0.3)} />}
          {step < 1.6 && (
            <circle r={150 * factor} fill="url(#m6a-cloud)" opacity={Math.max(0, 1 - step / 1.6)} />
          )}
          {[0, 1, 2, 3, 4].map((k) => {
            const r = 150 * 10 ** (step - k);
            if (r < 3 || r > 330) return null;
            return (
              <g key={k} opacity={Math.min(1, r / 30, (330 - r) / 130)}>
                {running && r > 67 && r < 155 && (
                  <text x="0" y={-r + 20} fontSize="16" fontWeight="bold" fill="#286379" textAnchor="middle">
                    {k === 0 ? '原子全貌' : '原子直徑的 1 / ' + (10 ** k).toLocaleString('en-US')}
                  </text>
                )}
                <circle r={r} stroke="#5894aa" strokeDasharray="4 5" fill="none" />
                {Array.from({ length: 12 }, (_, i) => (
                  <path
                    key={i}
                    transform={'rotate(' + i * 30 + ')'}
                    d={'M0 ' + r + 'v-6'}
                    stroke="#5894aa"
                    strokeWidth="2"
                  />
                ))}
              </g>
            );
          })}
          {size < 12 && <circle r="12" stroke="#be471c" strokeDasharray="4 3" strokeWidth="2" fill="none" />}
          {size > 0.2 && (
            <g transform={'scale(' + size / 76 + ') translate(-190 -190)'}>
              {particles.map(({ x, y, kind, radius }, i) => (
                <g key={i}>
                  <circle cx={x} cy={y} r={radius} fill={kind === 'proton' ? '#bf472a' : '#52677e'} />
                  <text
                    x={x}
                    y={y}
                    dy=".35em"
                    textAnchor="middle"
                    fontSize={radius * 1.32}
                    fill="white"
                    fontWeight="bold"
                  >
                    {kind === 'proton' ? '+' : '0'}
                  </text>
                </g>
              ))}
            </g>
          )}
          {!running && (
            <g>
              <path d="M10 -10 87 -86 H220" fill="none" stroke="#9f321c" strokeWidth="2" />
              <text x="90" y="-96" fontSize="20" fontWeight="bold" fill="#9f321c">
                原子核的位置
              </text>
              <text y="101" textAnchor="middle" fontSize="20" fontWeight="bold" fill="#15527d">
                點一下，放大到原子核
              </text>
            </g>
          )}
        </g>
        {running && (
          <g>
            <rect x="168" y="304" width="184" height="42" rx="21" fill="#12495d" />
            <text x="260" y="332" fontSize="21" textAnchor="middle" fontWeight="bold" fill="white">
              約 {Math.min(50000, Math.round(factor)).toLocaleString('en-US')} 倍
            </text>
          </g>
        )}
      </svg>
    </button>
  );
}

/**
 * 將質子與中子交錯排列於原子核中心（格狀示意，避免粒子互相遮蔽）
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

  const cols = Math.ceil(Math.sqrt(total));
  const rows = Math.ceil(total / cols);
  const spacing = Math.min(42, 104 / Math.max(1, cols - 0.45));
  return items.map((kind, i) => {
    const row = Math.floor(i / cols);
    const colsThisRow = Math.min(cols, total - row * cols);
    return {
      kind,
      x: CENTER + ((i % cols) - (colsThisRow - 1) / 2) * spacing,
      y: CENTER + (row - (rows - 1) / 2) * spacing,
      radius: spacing * 0.48,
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
  const [showHistoryCard, setShowHistoryCard] = useState(false);
  const [whole, setWhole] = useState(false);
  const [zooming, setZooming] = useState(false);
  function advanceZoom() {
    if (!whole) {
      setWhole(true);
      setZooming(false);
    } else if (zooming || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setWhole(false);
      setZooming(false);
    } else setZooming(true);
  }
  useEffect(() => {
    if (!whole || showHistoryCard) setZooming(false);
  }, [whole, showHistoryCard]);
  useEffect(() => {
    if (!protons || !electrons) setWhole(false);
  }, [protons, electrons]);
  const dragOrigin = useRef<{ x: number; y: number } | null>(null);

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

  const isotopeComparison = useMemo(() => {
    if (!snapshotA || !snapshotB) return null;
    return compareIsotopes(snapshotA, snapshotB);
  }, [snapshotA, snapshotB]);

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
        return !insideSvg ||
          distanceFromCenter > Math.min(SHELL_DROP_MAX_RADIUS, svgRef.current!.viewBox.baseVal.width / 2)
          ? 'remove'
          : null;
      }
      if (!insideSvg) return null;
      if (dragSession.kind === 'electron') {
        return distanceFromCenter >= SHELL_DROP_MIN_RADIUS &&
          distanceFromCenter <= Math.min(SHELL_DROP_MAX_RADIUS, svgRef.current!.viewBox.baseVal.width / 2)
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
      const tap =
        dragOrigin.current &&
        Math.hypot(e.clientX - dragOrigin.current.x, e.clientY - dragOrigin.current.y) < 6;
      if (dragSession.source === 'tray') {
        if (
          tap ||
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
    setWhole(false);
    dragOrigin.current = { x: e.clientX, y: e.clientY };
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
      `已記錄 ${analysis.ionNotation} (Z=${analysis.atomicNumber}, A=${analysis.massNumber}) 至數據表`,
    );
  };

  const visiblePresets = useMemo(
    () => (mode === 'mission' ? PRESET_ATOMS.filter((p) => p.id !== 'Mg2+' && p.id !== 'Cl-') : PRESET_ATOMS),
    [mode],
  );

  const [openDrawer, setOpenDrawer] = useState<'challenge' | 'isotope' | null>(null);

  const particles: [ParticleKind, string, number, number, string, string][] = [
    ['proton', '質子', protons, MAX_PROTONS, '#bd432c', '+'],
    ['neutron', '中子', neutrons, MAX_NEUTRONS, '#53677d', '0'],
    ['electron', '電子', electrons, MAX_ELECTRONS, '#0875bd', '−'],
  ];
  const shellCounts = analysis.electronDistribution?.shells ?? [];
  const field = shellCounts.length <= 2 ? 146 : shellCounts.length === 3 ? 166 : 190;
  const atomValid = analysis.atomicNumber !== null;
  const charge = analysis.netCharge;
  const draggingNucleus = dragSession?.source === 'tray' && dragSession.kind !== 'electron';
  const draggingShells = dragSession?.source === 'tray' && dragSession.kind === 'electron';
  const hint = draggingNucleus
    ? '放進中央的原子核'
    : draggingShells
      ? '放進核外的電子層'
      : dragSession
        ? '拖到模型外就能移除'
        : '點 ＋／− 或拖入粒子，觀察原子的變化。';
  function pinLabel(comp: AtomComposition | null) {
    if (!comp) return '還沒釘選';
    const a = analyzeAtom(comp);
    return a.element?.nameZh + '-' + a.massNumber + ' · ' + comp.neutrons + ' 中子';
  }
  return (
    <div
      data-testid="m06-sub2-root"
      className="m6a flex min-h-0 flex-1 flex-col gap-2 overflow-auto text-slate-900"
    >
      <style>{atomStyles}</style>
      {showHistoryCard ? (
        <AtomHistory
          onBack={() => {
            setShowHistoryCard(false);
            setWhole(false);
          }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {visiblePresets.map(({ id, label, comp }) => (
              <button
                key={id}
                data-testid={'m06-preset-' + id}
                className="m6a-action"
                title={label}
                aria-pressed={
                  protons === comp.protons && neutrons === comp.neutrons && electrons === comp.electrons
                }
                onClick={() => applyPreset(comp)}
              >
                {label.split(' ')[0]}
              </button>
            ))}
            <button
              className="m6a-action ml-auto"
              data-testid="m06-toggle-history"
              onClick={() => setShowHistoryCard(true)}
            >
              <History size={17} />
              原子模型史
            </button>
            <button
              className="m6a-action"
              data-testid="m06-atom-reset-c12"
              aria-label="還原碳-12"
              title="還原碳-12"
              onClick={() => applyPreset(PRESET_ATOMS[1].comp)}
            >
              <RotateCcw size={17} />
            </button>
            <button
              className="m6a-action"
              data-testid="m06-atom-record-btn"
              disabled={!atomValid}
              onClick={handleRecordToTable}
            >
              {recordedNotice ? '已記錄' : '記錄'}
            </button>
          </div>

          <div className="m6a-body">
            <section className="m6-stage relative">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 p-2">
                <button
                  className="m6a-action"
                  data-testid="m06-toggle-scale"
                  disabled={!atomValid || !electrons}
                  aria-pressed={whole}
                  onClick={advanceZoom}
                >
                  {whole ? (
                    <>
                      <ZoomIn size={17} />
                      {zooming ? '略過動畫' : '放大組裝'}
                    </>
                  ) : (
                    <>
                      <ZoomOut size={17} />
                      看原子全貌
                    </>
                  )}
                </button>
                <span className="text-sm font-bold text-slate-600">
                  {whole ? '原子與核的大小' : '粒子放大示意 · 非實際比例'}
                </span>
              </div>

              <div className="relative min-h-[210px] flex-1">
                {whole ? (
                  <NuclearZoom running={zooming} advance={advanceZoom} particles={nucleonPositions} />
                ) : (
                  <svg
                    ref={svgRef}
                    viewBox={[CENTER - field, CENTER - field, field * 2, field * 2].join(' ')}
                    className="absolute inset-0 h-full w-full select-none"
                    aria-label="原子組裝模型"
                    style={{ touchAction: 'none' }}
                  >
                    <defs>
                      {particles.map(([kind, , , , color]) => (
                        <radialGradient key={kind} id={'m6a-' + kind} cx=".35" cy=".27" r=".77">
                          <stop stopColor={color} />
                          <stop offset=".72" stopColor={color} />
                          <stop offset="1" stopColor={color} stopOpacity=".78" />
                        </radialGradient>
                      ))}
                    </defs>
                    <circle
                      cx="190"
                      cy="190"
                      r={field - 5}
                      fill={draggingShells ? '#dff2ff' : 'transparent'}
                      stroke={dragHoverZone === 'shells' ? '#0875bd' : 'none'}
                      strokeWidth="3"
                      data-testid="m06-shell-hit-zone"
                      style={{ cursor: electrons ? 'grab' : 'default' }}
                      onPointerDown={electrons ? startAtomDrag('electron') : undefined}
                    />
                    {SHELL_RADII.map((r, i) =>
                      shellCounts[i] || (draggingShells && r < field - 10) ? (
                        <circle
                          key={r}
                          cx="190"
                          cy="190"
                          r={r}
                          fill="none"
                          stroke={shellCounts[i] ? '#7aa9c8' : '#a6c9df'}
                          strokeWidth="1.6"
                          pointerEvents="none"
                        />
                      ) : null,
                    )}
                    <circle
                      cx="190"
                      cy="190"
                      r="76"
                      fill={draggingNucleus ? '#ffedd5' : '#eff4f7'}
                      stroke={dragHoverZone === 'nucleus' ? '#ca4a24' : '#c6d7df'}
                      strokeWidth="2"
                    />
                    {nucleonPositions.map(({ x, y, kind, radius }, i) => (
                      <g key={i} pointerEvents="none">
                        <circle cx={x} cy={y} r={radius} fill={'url(#m6a-' + kind + ')'} />
                        <text
                          x={x}
                          y={y}
                          dy=".35em"
                          textAnchor="middle"
                          fontSize={radius * 1.32}
                          fill="white"
                          fontWeight="bold"
                        >
                          {kind === 'proton' ? '+' : '0'}
                        </text>
                      </g>
                    ))}
                    <circle
                      data-testid="m06-nucleus-hit-zone"
                      cx="190"
                      cy="190"
                      r="76"
                      fill="transparent"
                      style={{ cursor: 'grab' }}
                      onPointerDown={(e) => {
                        const matrix = svgRef.current?.getScreenCTM();
                        if (!matrix || !nucleonPositions.length) return;
                        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
                        const dist = (n: NucleonPos) => Math.hypot(n.x - p.x, n.y - p.y);
                        const nearest = nucleonPositions.reduce((a, b) => (dist(a) < dist(b) ? a : b));
                        startAtomDrag(nearest.kind)(e);
                      }}
                    />
                    {shellElectrons.map(({ x, y }, i) => (
                      <g key={i} pointerEvents="none">
                        <circle cx={x} cy={y} r="11" fill="url(#m6a-electron)" />
                        <path
                          d={'M' + (x - 5) + ' ' + y + 'h10'}
                          stroke="white"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />
                      </g>
                    ))}
                  </svg>
                )}
                {!whole && atomValid && electrons > 0 && (
                  <button className="m6a-mini" aria-label="查看原子核的大小" onClick={() => setWhole(true)}>
                    <svg viewBox="0 0 90 90" className="h-16 w-16">
                      <circle cx="45" cy="45" r="41" fill="#dbeffb" stroke="#71a9c5" strokeDasharray="3 3" />
                      <circle cx="45" cy="45" r="4" fill="none" stroke="#bb482c" strokeWidth="2" />
                      <path d="M49 41 72 18" fill="none" stroke="#bb482c" strokeWidth="2" />
                    </svg>
                    原子全貌
                  </button>
                )}
              </div>
              <div className="shrink-0 px-3 py-2 text-center text-sm font-medium text-slate-700">
                {whole ? (
                  <>
                    <strong className="text-teal-800">原子直徑約為核的 1 萬至 10 萬倍。</strong>
                    {zooming ? '這次以 5 萬倍為例，虛線圈是縮放參考線。' : '紅色虛線圈只標出核的位置。'}
                  </>
                ) : (
                  <>
                    <div data-testid="m06-stability-hint" className="font-bold text-teal-800">
                      {atomValid
                        ? '各層電子數　' +
                          (shellCounts.length ? shellCounts.join(' · ') : '0') +
                          (analysis.isStableOctet ? '　與稀有氣體的電子排列相同' : '')
                        : '請先加入質子'}
                    </div>
                    {hint}
                  </>
                )}
              </div>
            </section>
            <aside className="m6a-panel flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3">
              <div
                className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3"
                data-testid="m06-nuclide-card"
              >
                <div className="flex items-center text-lg font-bold leading-tight">
                  <div className="mr-1 grid text-right tabular-nums">
                    <span data-testid="m06-display-mass-number">{analysis.massNumber ?? '—'}</span>
                    <span data-testid="m06-display-atomic-number">{analysis.atomicNumber ?? '—'}</span>
                  </div>
                  <span className="text-4xl" data-testid="m06-display-symbol">
                    {analysis.element?.symbol ?? '?'}
                  </span>
                  <span className="self-start" data-testid="m06-display-charge-sup">
                    {formatChargeSuperscript(charge ?? 0)}
                  </span>
                </div>
                {atomValid ? (
                  <div className="text-right">
                    <strong className="text-xl">
                      {analysis.element?.nameZh}-{analysis.massNumber}
                    </strong>
                    <div className="text-sm">
                      {!electrons
                        ? '裸露原子核'
                        : charge === 0
                          ? '中性原子'
                          : charge! > 0
                            ? '陽離子'
                            : '陰離子'}
                    </div>
                  </div>
                ) : (
                  <span data-testid="m06-atom-invalid-banner">至少需要一個質子</span>
                )}
              </div>
              <div className="space-y-1">
                {particles.map(([kind, label, n, max, color, sign]) => (
                  <div key={kind} className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      data-testid={'m06-drag-' + kind}
                      aria-label={'拖入' + label}
                      className="flex min-h-[44px] min-w-[44px] flex-1 cursor-grab touch-none select-none items-center gap-2 font-bold"
                      onPointerDown={startTrayDrag(kind)}
                      onClick={(e) => {
                        if (e.detail === 0) adjustParticle(kind, 1);
                      }}
                    >
                      <span
                        className="grid h-9 w-9 place-items-center rounded-full text-xl text-white"
                        style={{ background: color }}
                      >
                        {sign}
                      </span>
                      {label}
                    </button>
                    <button
                      aria-label={'減少' + label}
                      data-testid={'m06-' + kind + '-minus'}
                      disabled={n === 0}
                      className="m6a-action"
                      onClick={() => adjustParticle(kind, -1)}
                    >
                      <Minus size={18} />
                    </button>
                    <span
                      className="w-11 text-center text-2xl font-bold tabular-nums"
                      style={{ color }}
                      data-testid={'m06-' + kind + '-count'}
                    >
                      {n}
                    </span>
                    <button
                      aria-label={'增加' + label}
                      data-testid={'m06-' + kind + '-plus'}
                      disabled={n === max}
                      className="m6a-action"
                      onClick={() => adjustParticle(kind, 1)}
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                ))}
              </div>
              <div
                className="m6a-equations grid gap-2 rounded-xl bg-slate-50 p-3 font-semibold tabular-nums"
                aria-live="polite"
              >
                <div className="flex justify-between">
                  <span>
                    原子序＝<b className="text-[#bd432c]">質子數</b>
                  </span>
                  <strong className="text-[#bd432c]">{analysis.atomicNumber ?? '—'}</strong>
                </div>
                <div className="flex justify-between">
                  <span>
                    質量數＝<b className="text-[#bd432c]">質子</b>＋<b className="text-[#53677d]">中子</b>
                  </span>
                  <strong>
                    <b className="text-[#bd432c]">{protons}</b> ＋{' '}
                    <b className="text-[#53677d]">{neutrons}</b> ＝ {analysis.massNumber ?? '—'}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>
                    淨電荷＝<b className="text-[#bd432c]">質子</b>－<b className="text-[#0875bd]">電子</b>
                  </span>
                  <strong>
                    <b className="text-[#bd432c]">{protons}</b> −{' '}
                    <b className="text-[#0875bd]">{electrons}</b> ＝{' '}
                    <span data-testid="m06-net-charge-value">
                      {charge === null ? '—' : formatSignedCharge(charge)}
                    </span>
                  </strong>
                </div>
              </div>
              <div className="mt-auto grid grid-cols-2 gap-2">
                <button
                  data-testid="m06-atom-compare-tab"
                  className="m6a-action"
                  aria-pressed={openDrawer === 'isotope'}
                  onClick={() => setOpenDrawer(openDrawer === 'isotope' ? null : 'isotope')}
                >
                  比較同位素
                </button>
                <button
                  data-testid="m06-atom-challenge-tab"
                  className="m6a-action"
                  aria-pressed={openDrawer === 'challenge'}
                  onClick={() => setOpenDrawer(openDrawer === 'challenge' ? null : 'challenge')}
                >
                  組裝挑戰
                </button>
              </div>
            </aside>
          </div>
          {openDrawer === 'isotope' && (
            <div className="m6a-supplement">
              <button
                className="m6a-action"
                disabled={!atomValid}
                data-testid="m06-pin-snapshot-a"
                onClick={() => setSnapshotA(composition)}
              >
                釘選 A　{pinLabel(snapshotA)}
              </button>
              <button
                className="m6a-action"
                disabled={!atomValid}
                data-testid="m06-pin-snapshot-b"
                onClick={() => setSnapshotB(composition)}
              >
                釘選 B　{pinLabel(snapshotB)}
              </button>
              {isotopeComparison ? (
                <strong className="text-teal-800" data-testid="m06-isotope-result">
                  {isotopeComparison.reasonZh}
                </strong>
              ) : (
                <span>先釘選 A，改變中子數後再釘選 B。</span>
              )}
            </div>
          )}
          {openDrawer === 'challenge' && (
            <div className="m6a-supplement">
              {BUILD_CHALLENGES.map((c) => (
                <button
                  key={c.id}
                  className="m6a-action"
                  data-testid={'m06-challenge-' + c.id}
                  aria-pressed={activeChallengeId === c.id}
                  onClick={() => setActiveChallengeId(c.id)}
                >
                  {c.titleZh.match(/\((.*?)\)/)?.[1] ?? c.titleZh}
                  {completedChallengeIds.includes(c.id) ? ' ✓' : ''}
                </button>
              ))}
              <span data-testid="m06-challenge-feedback">{challengeCheck.feedbackZh}</span>
            </div>
          )}
          {dragSession && (
            <div
              className="pointer-events-none fixed z-50 grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-xl font-bold text-white shadow-lg"
              style={{
                left: dragSession.clientX,
                top: dragSession.clientY,
                background: particles.find((p) => p[0] === dragSession.kind)?.[4],
              }}
            >
              {particles.find((p) => p[0] === dragSession.kind)?.[5]}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const atomStyles = `
.m6a {container-type:inline-size;}
.m6a-equations {font-size:clamp(14px,1.3cqw,17px)}
.m6a-equations strong {white-space:nowrap}
.m6a-action {display:inline-flex;justify-content:center;align-items:center;min-width:44px;min-height:44px;gap:6px;padding:4px 11px;border-radius:12px;border:1px solid #cbd5e1;background:white;font-size:15px;font-weight:700;color:#244057;}
.m6a-action:hover {background:#f0fdfa;border-color:#0d9488}
.m6a-action[aria-pressed=true] {color:white;background:#0f766e;border-color:#0f766e}
.m6a-action:disabled {opacity:.42}
.m6a-body,.m6a-history-grid {display:grid;grid-template-columns:minmax(0,1fr) clamp(320px,34%,440px);gap:8px;flex:1 0 auto;min-height:365px;}
.m6a-mini {position:absolute;left:10px;bottom:6px;color:#245274;display:flex;flex-direction:column;align-items:center;font-weight:700;font-size:13px}
.m6a-supplement {display:flex;align-items:center;flex-wrap:wrap;gap:8px;flex-shrink:0;padding:6px;background:white;border:1px solid #d5e1e6;border-radius:12px;font-size:14px;}
.m6a-supplement>span,.m6a-supplement>strong {flex:1;min-width:180px;}
@container (max-width:820px) {
  .m6a-action {font-size:14px;padding:3px 7px}
  .m6a-body,.m6a-history-grid {grid-template-columns:minmax(0,1fr) 315px;}
  .m6a-history-grid {grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(305px,1fr) auto;}
  .m6a-history-grid aside {gap:8px;padding:12px;}
  .m6a-mini {bottom:0;left:2px;}
  .m6a-mini svg {width:44px;height:44px}
}
@container (max-width:675px) {
  .m6a-body,.m6a-history-grid {grid-template-columns:minmax(0,1fr);}
  .m6a-body .m6-stage {height:375px}
  .m6a-equations>div {flex-wrap:wrap}
}
`;
