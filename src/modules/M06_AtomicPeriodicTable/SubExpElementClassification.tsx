import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPlus,
  Flame,
  Hammer,
  Info,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  createDefaultPlayIntentState,
  formatPhysicalState,
  physicalUnmodeled,
  physicalValue,
  type DataPoint,
  type PlayIntentState,
} from '../../types/simulation';
import {
  M06_ELEMENT_SAMPLES,
  advanceElectrolysis,
  computeHgODecomposition,
  computeWaterElectrolysis,
  evaluateElementSampleClassification,
  evaluateSampleCircuitTest,
  getElementSampleById,
  type ElementClassificationCategory,
  type M06ElementSampleId,
} from './m06Engine';

export type DecompositionExperimentKind = 'hgo_heating' | 'water_electrolysis';

export interface SubExpElementClassificationObservation {
  activeWorkbench: 'classification' | 'decomposition';
  testedConductivityIds: M06ElementSampleId[];
  testedHammerIds: M06ElementSampleId[];
  correctClassificationIds: M06ElementSampleId[];
  graphiteExceptionIdentified: boolean;
  hgoDecomposedFraction: number;
  hgoSplintTested: boolean;
  waterElectrolysisVolumeRatioChecked: boolean;
  waterGasTestsCompleted: boolean;
}

export interface SubExpElementClassificationProps {
  playIntent?: PlayIntentState;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpElementClassificationObservation) => void;
}

interface SampleInspectionProgress {
  lusterChecked: boolean;
  polished: boolean;
  conductivityTested: boolean;
  hammered: boolean;
  guessedCategory: ElementClassificationCategory | null;
  isClassificationCorrect: boolean | null;
}

const DEFAULT_PLAY_INTENT = createDefaultPlayIntentState(1);

const CLASSIFICATION_OPTIONS: ReadonlyArray<{
  id: ElementClassificationCategory;
  label: string;
}> = [
  { id: 'metal', label: '金屬' },
  { id: 'nonmetal', label: '一般非金屬' },
  { id: 'nonmetal_conductive_exception', label: '非金屬（導電特例）' },
  { id: 'metalloid', label: '類金屬（半導體）' },
] as const;

const HGO_MASS_PRESETS_G = [10.83, 21.66, 43.32] as const;
const WATER_VOLTAGE_PRESETS_V = [0, 6, 9, 12] as const;

function createInitialSampleProgress(): Record<M06ElementSampleId, SampleInspectionProgress> {
  return {
    copper: {
      lusterChecked: false,
      polished: false,
      conductivityTested: false,
      hammered: false,
      guessedCategory: null,
      isClassificationCorrect: null,
    },
    iron: {
      lusterChecked: false,
      polished: false,
      conductivityTested: false,
      hammered: false,
      guessedCategory: null,
      isClassificationCorrect: null,
    },
    aluminum: {
      lusterChecked: false,
      polished: false,
      conductivityTested: false,
      hammered: false,
      guessedCategory: null,
      isClassificationCorrect: null,
    },
    graphite: {
      lusterChecked: false,
      polished: false,
      conductivityTested: false,
      hammered: false,
      guessedCategory: null,
      isClassificationCorrect: null,
    },
    sulfur: {
      lusterChecked: false,
      polished: false,
      conductivityTested: false,
      hammered: false,
      guessedCategory: null,
      isClassificationCorrect: null,
    },
    silicon: {
      lusterChecked: false,
      polished: false,
      conductivityTested: false,
      hammered: false,
      guessedCategory: null,
      isClassificationCorrect: null,
    },
  };
}

export function SubExpElementClassification({
  playIntent = DEFAULT_PLAY_INTENT,
  onRecordDataPoint,
  onObservationChange,
}: SubExpElementClassificationProps) {
  // 1. config
  const [activeWorkbench, setActiveWorkbench] = useState<'classification' | 'decomposition'>(
    'classification',
  );
  const [selectedSampleId, setSelectedSampleId] = useState<M06ElementSampleId>('copper');
  const [circuitClosed, setCircuitClosed] = useState<boolean>(false);

  // 化合物分解演示設定
  const [decompKind, setDecompKind] = useState<DecompositionExperimentKind>('water_electrolysis');
  const [hgoInitialMassG, setHgoInitialMassG] = useState<number>(21.66);
  const [hgoHeaterOn, setHgoHeaterOn] = useState<boolean>(false);
  const [waterVoltageV, setWaterVoltageV] = useState<number>(9);
  const [electrolyteAdded, setElectrolyteAdded] = useState<boolean>(true);

  // 2. progress
  const [sampleProgress, setSampleProgress] = useState<Record<M06ElementSampleId, SampleInspectionProgress>>(
    () => createInitialSampleProgress(),
  );

  const [hgoElapsedSec, setHgoElapsedSec] = useState<number>(0);
  const [hgoSplintTested, setHgoSplintTested] = useState<boolean>(false);
  const [waterProgress, setWaterProgress] = useState({ elapsedSec: 0, voltSeconds: 0 });
  const waterElapsedSec = waterProgress.elapsedSec;
  const [cathodeFlameTested, setCathodeFlameTested] = useState<boolean>(false);
  const [anodeSplintTested, setAnodeSplintTested] = useState<boolean>(false);

  // 3. ephemeral
  const [hammerFlashTick, setHammerFlashTick] = useState<number>(0);
  const [recordedNotice, setRecordedNotice] = useState<string | null>(null);

  const prevStepRef = useRef<number>(playIntent.stepCounter);
  const prevResetRef = useRef<number>(playIntent.resetCounter);

  // 監聽外部 resetCounter
  useEffect(() => {
    if (playIntent.resetCounter !== prevResetRef.current) {
      prevResetRef.current = playIntent.resetCounter;
      setCircuitClosed(false);
      setHgoHeaterOn(false);
      setHgoElapsedSec(0);
      setHgoSplintTested(false);
      setWaterProgress({ elapsedSec: 0, voltSeconds: 0 });
      setCathodeFlameTested(false);
      setAnodeSplintTested(false);
      setSampleProgress(createInitialSampleProgress());
      setRecordedNotice(null);
    }
  }, [playIntent.resetCounter]);

  // 驅動化合物分解進度（僅於分解演示且 playIntent.isPlaying = true 且實驗條件齊全時推進）
  useEffect(() => {
    if (activeWorkbench !== 'decomposition' || !playIntent.isPlaying) {
      return;
    }

    const intervalMs = 100;
    const timer = window.setInterval(() => {
      const dt = 0.25 * playIntent.speed;
      if (decompKind === 'hgo_heating') {
        if (!hgoHeaterOn) return;
        setHgoElapsedSec((prev) => Math.min(30, Number((prev + dt).toFixed(2))));
      } else {
        if (waterVoltageV <= 0 || !electrolyteAdded) return;
        setWaterProgress((prev) => advanceElectrolysis(prev, dt, waterVoltageV, electrolyteAdded));
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    activeWorkbench,
    playIntent.isPlaying,
    playIntent.speed,
    decompKind,
    hgoHeaterOn,
    waterVoltageV,
    electrolyteAdded,
  ]);

  // 支援單步推進
  useEffect(() => {
    if (playIntent.stepCounter === prevStepRef.current) return;
    prevStepRef.current = playIntent.stepCounter;
    if (activeWorkbench !== 'decomposition') return;

    if (decompKind === 'hgo_heating') {
      if (!hgoHeaterOn) return;
      setHgoElapsedSec((prev) => Math.min(30, Number((prev + 2.5).toFixed(2))));
    } else {
      if (waterVoltageV === 0 || !electrolyteAdded) return;
      setWaterProgress((prev) => advanceElectrolysis(prev, 4, waterVoltageV, electrolyteAdded));
    }
  }, [playIntent.stepCounter, activeWorkbench, decompKind, waterVoltageV, electrolyteAdded, hgoHeaterOn]);

  const currentSample = useMemo(() => getElementSampleById(selectedSampleId), [selectedSampleId]);
  const currentProgress = sampleProgress[selectedSampleId];

  const circuitResult = useMemo(
    () => evaluateSampleCircuitTest(selectedSampleId, circuitClosed),
    [selectedSampleId, circuitClosed],
  );

  const classificationJudgment = useMemo(() => {
    if (!currentProgress.guessedCategory) return null;
    return evaluateElementSampleClassification(selectedSampleId, currentProgress.guessedCategory);
  }, [selectedSampleId, currentProgress.guessedCategory]);

  const hgoResult = useMemo(
    () =>
      computeHgODecomposition({
        initialHgOMassG: hgoInitialMassG,
        heaterOn: hgoHeaterOn,
        elapsedSec: hgoElapsedSec,
      }),
    [hgoInitialMassG, hgoHeaterOn, hgoElapsedSec],
  );

  const waterResult = useMemo(
    () =>
      computeWaterElectrolysis({
        initialWaterMassG: 18.015,
        voltageV: waterVoltageV,
        electrolyteAdded,
        ...waterProgress,
      }),
    [waterVoltageV, electrolyteAdded, waterProgress],
  );

  const unmodeledOhmicLoss = useMemo(() => physicalUnmodeled('理想電解模型未計入導線與溶液歐姆發熱損耗'), []);

  // 回報觀察狀態給 M06Module
  useEffect(() => {
    const ids = M06_ELEMENT_SAMPLES.map((s) => s.id);
    const testedConductivityIds = ids.filter((id) => sampleProgress[id].conductivityTested);
    const testedHammerIds = ids.filter((id) => sampleProgress[id].hammered);
    const correctClassificationIds = ids.filter((id) => sampleProgress[id].isClassificationCorrect === true);

    onObservationChange?.({
      activeWorkbench,
      testedConductivityIds,
      testedHammerIds,
      correctClassificationIds,
      graphiteExceptionIdentified: sampleProgress.graphite.isClassificationCorrect === true,
      hgoDecomposedFraction: hgoResult.reactionFraction,
      hgoSplintTested: hgoSplintTested && hgoResult.canTestOxygenSplint,
      waterElectrolysisVolumeRatioChecked:
        waterResult.volumeRatioH2ToO2State.kind === 'value' &&
        Math.abs(waterResult.volumeRatioH2ToO2State.value - 2) < 1e-6,
      waterGasTestsCompleted: cathodeFlameTested && anodeSplintTested && waterResult.canTestGases,
    });
  }, [
    activeWorkbench,
    sampleProgress,
    hgoResult.reactionFraction,
    hgoResult.canTestOxygenSplint,
    hgoSplintTested,
    waterResult.volumeRatioH2ToO2State,
    waterResult.canTestGases,
    cathodeFlameTested,
    anodeSplintTested,
    onObservationChange,
  ]);

  const handleSelectSample = (id: M06ElementSampleId) => {
    setSelectedSampleId(id);
    setCircuitClosed(false);
    setRecordedNotice(null);
  };

  const handleToggleLuster = () => {
    setSampleProgress((prev) => ({
      ...prev,
      [selectedSampleId]: {
        ...prev[selectedSampleId],
        lusterChecked: true,
        polished: !prev[selectedSampleId].polished,
      },
    }));
  };

  const handleToggleCircuit = () => {
    setRecordedNotice(null);
    if (currentProgress.hammered && currentSample.hammerBehavior !== 'malleable') {
      setRecordedNotice('樣本已碎裂，先按復原再通電');
      return;
    }
    const nextClosed = !circuitClosed;
    setCircuitClosed(nextClosed);
    if (nextClosed) {
      setSampleProgress((prev) => ({
        ...prev,
        [selectedSampleId]: {
          ...prev[selectedSampleId],
          conductivityTested: true,
        },
      }));
    }
  };

  const handleHammerSample = () => {
    setRecordedNotice(null);
    if (currentSample.hammerBehavior !== 'malleable') setCircuitClosed(false);
    setHammerFlashTick((t) => t + 1);
    setSampleProgress((prev) => ({
      ...prev,
      [selectedSampleId]: {
        ...prev[selectedSampleId],
        hammered: true,
      },
    }));
  };

  const handleRestoreSampleShape = () => {
    setRecordedNotice(null);
    setSampleProgress((prev) => ({
      ...prev,
      [selectedSampleId]: {
        ...prev[selectedSampleId],
        hammered: false,
      },
    }));
  };

  const handleGuessCategory = (guess: ElementClassificationCategory) => {
    const judgment = evaluateElementSampleClassification(selectedSampleId, guess);
    setSampleProgress((prev) => ({
      ...prev,
      [selectedSampleId]: {
        ...prev[selectedSampleId],
        guessedCategory: guess,
        isClassificationCorrect: judgment.isCorrect,
      },
    }));
  };

  const handleRecordSampleToTable = () => {
    if (!currentProgress.conductivityTested || !currentProgress.hammered) {
      setRecordedNotice('先通電並敲擊，再記錄結果');
      return;
    }
    const brightnessPct = currentSample.bulbBrightnessRatio * 100;
    onRecordDataPoint?.({
      id: `m06-sample-${currentSample.id}-${Date.now()}`,
      t: M06_ELEMENT_SAMPLES.findIndex((s) => s.id === currentSample.id) + 1,
      series: {
        [`${currentSample.symbol}燈泡相對亮度示意(%)`]: physicalValue(brightnessPct, {
          unit: '%',
          precision: 0,
        }),
        延展性判定: physicalValue(currentSample.hammerBehavior === 'malleable' ? 1 : 0, {
          precision: 0,
        }),
      },
      note: `${currentSample.nameZh}(${currentSample.symbol})：${currentSample.conductivityLabelZh}／${currentSample.hammerLabelZh}`,
    });
    setRecordedNotice(`已記錄「${currentSample.nameZh}」測試數據至右側數據表`);
  };

  const handleRecordDecompositionToTable = () => {
    if (decompKind === 'hgo_heating') {
      onRecordDataPoint?.({
        id: `m06-hgo-${Date.now()}`,
        t: Number(hgoElapsedSec.toFixed(1)),
        series: {
          '剩餘HgO(g)': physicalValue(Number(hgoResult.remainingHgOMassG.toFixed(3)), {
            unit: 'g',
            precision: 3,
          }),
          '生成Hg(g)': physicalValue(Number(hgoResult.producedHgMassG.toFixed(3)), {
            unit: 'g',
            precision: 3,
          }),
          '生成O₂(mL)': physicalValue(Number(hgoResult.producedO2VolumeMl.toFixed(1)), {
            unit: 'mL',
            precision: 1,
          }),
        },
        note: `氧化汞分解進度 ${Math.round(hgoResult.reactionFraction * 100)}%，總質量維持 ${hgoResult.totalMassAfterG.toFixed(3)} g`,
      });
      setRecordedNotice('已記錄氧化汞分解數據至右側數據表');
      return;
    }

    onRecordDataPoint?.({
      id: `m06-water-${Date.now()}`,
      t: Number(waterElapsedSec.toFixed(1)),
      series: {
        '負極H₂(mL)': physicalValue(Number(waterResult.cathodeVolumeMl.toFixed(1)), {
          unit: 'mL',
          precision: 1,
        }),
        '正極O₂(mL)': physicalValue(Number(waterResult.anodeVolumeMl.toFixed(1)), {
          unit: 'mL',
          precision: 1,
        }),
      },
      note: `水電解電壓 ${waterVoltageV} V，H₂:O₂ 體積比 2:1`,
    });
    setRecordedNotice('已記錄水電解產氣數據至右側數據表');
  };

  const lamp =
    currentProgress.hammered && currentSample.hammerBehavior !== 'malleable'
      ? '樣本碎裂'
      : !circuitClosed
        ? '尚未通電'
        : !circuitResult.isConducting
          ? '不亮'
          : currentSample.bulbBrightnessRatio > 0.4
            ? '明亮'
            : '微亮';
  const solved = M06_ELEMENT_SAMPLES.filter(
    (sample) => sampleProgress[sample.id].isClassificationCorrect,
  ).length;
  const isMicroUnlocked = currentProgress.conductivityTested || currentProgress.hammered;
  const [showReportDrawer, setShowReportDrawer] = useState(false);

  return (
    <div
      data-testid="m06-sub1-root"
      className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      {/* 頂部精簡工具列：雙實驗檯切換 + 檢視報告抽屜 + 記錄 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            data-testid="m06-sub1-tab-classification"
            aria-pressed={activeWorkbench === 'classification'}
            onClick={() => {
              setShowReportDrawer(false);
              setActiveWorkbench('classification');
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-sm font-bold transition-colors ${
              activeWorkbench === 'classification'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Zap className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>元素分類</span>
          </button>

          <button
            type="button"
            data-testid="m06-sub1-tab-decomposition"
            aria-pressed={activeWorkbench === 'decomposition'}
            onClick={() => {
              setShowReportDrawer(false);
              setActiveWorkbench('decomposition');
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              activeWorkbench === 'decomposition'
                ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Flame className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>化合物分解</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {recordedNotice ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-900">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {recordedNotice}
            </span>
          ) : null}

          <button
            type="button"
            aria-expanded={showReportDrawer}
            onClick={() => setShowReportDrawer((v) => !v)}
            className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold transition-colors ${
              showReportDrawer
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            {activeWorkbench === 'classification' ? '觀察筆記' : '反應數據'}
          </button>

          <button
            type="button"
            data-testid={
              activeWorkbench === 'classification' ? 'm06-btn-record-sample' : 'm06-btn-record-decomp'
            }
            onClick={
              activeWorkbench === 'classification'
                ? handleRecordSampleToTable
                : handleRecordDecompositionToTable
            }
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-emerald-700 bg-emerald-700 px-2.5 text-xs font-bold text-white hover:bg-emerald-800"
          >
            <ClipboardPlus className="h-4 w-4" aria-hidden="true" />
            <span>記錄</span>
          </button>
        </div>
      </div>

      {activeWorkbench === 'classification' ? (
        <div className="m6-work">
          <div className="m6-samples" aria-label="選擇樣本">
            {M06_ELEMENT_SAMPLES.map((sample) => {
              const isSelected = sample.id === selectedSampleId;
              const prog = sampleProgress[sample.id];
              const compactName = sample.id === 'sulfur' ? '硫粉' : sample.sampleFormZh;
              return (
                <button
                  key={sample.id}
                  type="button"
                  data-testid={`m06-sample-${sample.id}`}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectSample(sample.id)}
                  className="m6-sample"
                >
                  <span className="m6-swatch" style={{ backgroundColor: sample.appearanceColorHex }} />
                  <strong>{sample.symbol}</strong> {compactName}
                  {prog.isClassificationCorrect === true ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className="m6-split">
            <section className="m6-stage">
              <h3>
                {currentSample.sampleFormZh}{' '}
                <span>{circuitClosed ? '觀察燈泡和樣本的變化。' : '這個樣本能讓燈泡發亮嗎？'}</span>
              </h3>
              <div className="flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden p-1.5">
                <svg
                  viewBox="0 0 420 270"
                  preserveAspectRatio="xMidYMid meet"
                  role="img"
                  aria-label={`${currentSample.sampleFormZh}導電、光澤與敲擊測試實驗檯`}
                  className="h-full w-full max-h-full select-none"
                >
                  {/* 電池電源 */}
                  <g transform="translate(36, 72)">
                    <rect
                      x="0"
                      y="0"
                      width="54"
                      height="76"
                      rx="8"
                      fill="#1e293b"
                      stroke="#0f172a"
                      strokeWidth="1.5"
                    />
                    <rect x="16" y="-8" width="22" height="8" rx="2" fill="#dc2626" />
                    <text x="27" y="25" textAnchor="middle" fontSize="12" fontWeight="700" fill="#f8fafc">
                      ＋ 3 V
                    </text>
                    <text x="27" y="48" textAnchor="middle" fontSize="10" fill="#cbd5e1">
                      直流電源
                    </text>
                    <text x="27" y="66" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fca5a5">
                      －
                    </text>
                  </g>

                  {/* 開關 */}
                  <g transform="translate(120, 52)" onClick={handleToggleCircuit} className="cursor-pointer">
                    <rect x="-10" y="-15" width="70" height="65" fill="transparent" />
                    <circle cx="0" cy="20" r="5" fill="#334155" />
                    <circle cx="48" cy="20" r="5" fill="#334155" />
                    <line
                      x1="0"
                      y1="20"
                      x2={circuitClosed ? 48 : 40}
                      y2={circuitClosed ? 20 : -2}
                      stroke={circuitClosed ? '#0f766e' : '#64748b'}
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                    <text x="24" y="40" textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
                      {circuitClosed ? '開關閉合' : '開關斷開'}
                    </text>
                  </g>

                  {/* 串聯燈泡 */}
                  <g transform="translate(245, 42)">
                    {circuitClosed && currentSample.bulbBrightnessRatio > 0 ? (
                      <circle
                        cx="32"
                        cy="30"
                        r={24 + currentSample.bulbBrightnessRatio * 20}
                        fill="#fde047"
                        opacity={0.18 + currentSample.bulbBrightnessRatio * 0.45}
                      />
                    ) : null}
                    <circle
                      cx="32"
                      cy="30"
                      r="22"
                      fill={
                        circuitClosed && currentSample.bulbBrightnessRatio > 0
                          ? currentSample.bulbBrightnessRatio > 0.4
                            ? '#fef08a'
                            : '#fef9c3'
                          : '#f1f5f9'
                      }
                      stroke="#475569"
                      strokeWidth="2"
                    />
                    {/* 燈絲 */}
                    <path
                      d="M 22 36 L 26 24 L 32 32 L 38 24 L 42 36"
                      fill="none"
                      stroke={circuitClosed && currentSample.bulbBrightnessRatio > 0 ? '#d97706' : '#94a3b8'}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <rect x="20" y="50" width="24" height="12" rx="3" fill="#64748b" />
                  </g>

                  {/* 電路導線 */}
                  <path
                    d="M 63 64 L 63 58 L 95 58 L 95 72 L 120 72 M 168 72 L 255 72 M 299 72 L 388 72 L 388 186 L 296 186"
                    fill="none"
                    stroke={circuitClosed && circuitResult.isConducting ? '#dc2626' : '#64748b'}
                    strokeWidth="3"
                  />
                  <path
                    d="M 63 148 L 63 186 L 154 186"
                    fill="none"
                    stroke={circuitClosed && circuitResult.isConducting ? '#0284c7' : '#64748b'}
                    strokeWidth="3"
                  />

                  {/* 燈泡示意與狀態標籤（置於導線下方空白處，避開灰色導線） */}
                  <g transform="translate(296, 86)">
                    <rect
                      x="0"
                      y="0"
                      width="84"
                      height="42"
                      rx="8"
                      fill="#ffffff"
                      stroke="#cbd5e1"
                      strokeWidth="1.2"
                    />
                    <text x="42" y="16" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0f172a">
                      燈泡示意
                    </text>
                    <text
                      x="42"
                      y="33"
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="800"
                      fill={circuitClosed && currentSample.bulbBrightnessRatio > 0 ? '#b45309' : '#475569'}
                    >
                      {lamp}
                    </text>
                  </g>

                  {/* 樣本放置木台與夾具 */}
                  <rect x="136" y="206" width="178" height="22" rx="6" fill="#e2e8f0" stroke="#94a3b8" />
                  <polygon points="154,178 175,186 154,194" fill="#0284c7" />
                  <polygon points="296,178 275,186 296,194" fill="#dc2626" />

                  {/* 樣本幾何形狀（依打磨／敲擊變化） */}
                  <g
                    className={currentProgress.hammered ? 'm6-strike' : undefined}
                    key={`${selectedSampleId}-${hammerFlashTick}`}
                  >
                    {currentProgress.hammered ? (
                      currentSample.hammerBehavior === 'malleable' ? (
                        // 金屬敲擊後延展變寬變薄
                        <g>
                          <rect
                            x="156"
                            y="181"
                            width="138"
                            height="16"
                            rx="6"
                            fill={currentSample.appearanceColorHex}
                            stroke="#1e293b"
                            strokeWidth="1.5"
                          />
                          {currentProgress.polished || currentSample.hasMetallicLuster ? (
                            <line
                              x1="170"
                              y1="186"
                              x2="278"
                              y2="186"
                              stroke="#ffffff"
                              strokeWidth="3"
                              strokeLinecap="round"
                              opacity="0.7"
                            />
                          ) : null}
                          <text
                            x="225"
                            y="166"
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight="700"
                            fill="#0f766e"
                          >
                            受敲擊延展變薄成片！
                          </text>
                        </g>
                      ) : (
                        // 非金屬／類金屬受敲擊碎裂成多塊
                        <g>
                          <polygon
                            points="172,195 190,174 208,195"
                            fill={currentSample.appearanceColorHex}
                            stroke="#1e293b"
                            strokeWidth="1.2"
                          />
                          <polygon
                            points="210,196 226,170 245,196"
                            fill={currentSample.appearanceColorHex}
                            stroke="#1e293b"
                            strokeWidth="1.2"
                          />
                          <polygon
                            points="246,195 264,178 278,195"
                            fill={currentSample.appearanceColorHex}
                            stroke="#1e293b"
                            strokeWidth="1.2"
                          />
                          <circle cx="195" cy="200" r="3" fill={currentSample.appearanceColorHex} />
                          <circle cx="235" cy="201" r="2.5" fill={currentSample.appearanceColorHex} />
                          <circle cx="258" cy="199" r="3" fill={currentSample.appearanceColorHex} />
                          <text
                            x="225"
                            y="160"
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight="700"
                            fill="#be123c"
                          >
                            受敲擊碎裂成塊與粉末！
                          </text>
                        </g>
                      )
                    ) : (
                      // 未敲擊原始樣本形狀
                      <g>
                        <rect
                          x="174"
                          y="168"
                          width="102"
                          height="34"
                          rx={currentSample.id === 'graphite' ? 14 : 6}
                          fill={currentSample.appearanceColorHex}
                          stroke="#1e293b"
                          strokeWidth="1.8"
                        />
                        {currentProgress.polished && currentSample.hasMetallicLuster ? (
                          <path
                            d="M 186 176 L 264 176"
                            stroke="#ffffff"
                            strokeWidth="4.5"
                            strokeLinecap="round"
                            opacity="0.82"
                          />
                        ) : currentSample.hasMetallicLuster ? (
                          <path
                            d="M 188 176 L 236 176"
                            stroke="#ffffff"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            opacity="0.45"
                          />
                        ) : null}
                        <text
                          x="225"
                          y="190"
                          textAnchor="middle"
                          fontSize="12"
                          fontWeight="800"
                          fill={currentSample.id === 'sulfur' ? '#422006' : '#fff'}
                        >
                          {currentSample.symbol}
                        </text>
                      </g>
                    )}
                  </g>

                  <text x="225" y="246" textAnchor="middle" fontSize="11" fill="#475569">
                    {currentProgress.polished
                      ? `砂紙打磨表面：${currentSample.lusterLabelZh}`
                      : `選擇「打磨」觀察表面光澤`}
                  </text>
                </svg>
              </div>
            </section>
            <aside className="m6-controls">
              <div className="m6-heading">
                測試性質
                {classificationJudgment?.isCorrect && solved < 6 && (
                  <button
                    className="min-h-11 px-3 text-sm rounded-xl bg-teal-700 text-white font-bold"
                    onClick={() => {
                      const next = M06_ELEMENT_SAMPLES.find(
                        (s) => !sampleProgress[s.id].isClassificationCorrect,
                      );
                      if (next) handleSelectSample(next.id);
                    }}
                  >
                    換下一個樣本 →
                  </button>
                )}
                {solved === 6 && <strong className="text-center text-teal-800">全部答對！</strong>}
                {currentProgress.hammered && (
                  <button
                    className="m6-undo"
                    data-testid="m06-btn-restore-sample"
                    onClick={handleRestoreSampleShape}
                  >
                    <RotateCcw size={16} />
                    復原
                  </button>
                )}
              </div>
              <div className="m6-tools">
                <button
                  type="button"
                  data-testid="m06-btn-luster"
                  aria-pressed={currentProgress.polished}
                  onClick={handleToggleLuster}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                    currentProgress.polished
                      ? 'border-amber-500 bg-amber-50 text-amber-950'
                      : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>打磨</span>
                  <small>
                    {currentProgress.lusterChecked ? currentSample.lusterLabelZh.split('（')[0] : '觀察光澤'}
                  </small>
                </button>
                <button
                  type="button"
                  data-testid="m06-btn-circuit"
                  aria-pressed={circuitClosed}
                  onClick={handleToggleCircuit}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                    circuitClosed
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{circuitClosed ? '斷電' : '通電'}</span>
                  <small>
                    {currentProgress.conductivityTested
                      ? circuitResult.isConducting || currentSample.bulbBrightnessRatio > 0
                        ? '能導電'
                        : '未見導電'
                      : '觀察燈泡'}
                  </small>
                </button>
                <button
                  type="button"
                  data-testid="m06-btn-hammer"
                  onClick={handleHammerSample}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-rose-50"
                >
                  <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>敲擊</span>
                  <small>
                    {currentProgress.hammered
                      ? currentSample.hammerBehavior === 'malleable'
                        ? '變扁'
                        : '碎裂'
                      : '觀察形變'}
                  </small>
                </button>
              </div>
              <div className="m6-heading">
                你覺得它是哪一類？<span>答對 {solved} / 6</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {CLASSIFICATION_OPTIONS.map((opt) => {
                  const isPicked = currentProgress.guessedCategory === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`m06-classify-${opt.id}`}
                      aria-pressed={isPicked}
                      onClick={() => handleGuessCategory(opt.id)}
                      className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-sm font-bold ${
                        isPicked
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label.replace('（半導體）', '').replace('非金屬（導電特例）', '導電非金屬')}
                    </button>
                  );
                })}
              </div>
              {classificationJudgment ? (
                <span
                  data-testid="m06-classification-feedback"
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-0.5 text-xs font-bold ${
                    classificationJudgment.isCorrect
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-amber-300 bg-amber-50 text-amber-950'
                  }`}
                >
                  {classificationJudgment.isCorrect ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                  )}
                  <span className="leading-relaxed">{classificationJudgment.feedbackZh}</span>
                </span>
              ) : null}
              {!classificationJudgment && (
                <p className="text-sm text-slate-600">
                  {isMicroUnlocked
                    ? '打開「觀察筆記」，看看粒子如何排列。'
                    : '試試上面的工具，再根據結果分類。'}
                </p>
              )}
            </aside>
          </div>
          {/* 浮動摺疊抽屜：實測總表與微觀解釋 */}
          {showReportDrawer ? (
            <div className="absolute right-3 top-0 z-20 max-h-[82%] w-[min(94%,460px)] overflow-y-auto rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">實測報告與六元素總覽</span>
                <button
                  type="button"
                  onClick={() => setShowReportDrawer(false)}
                  className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-700"
                >
                  收合
                </button>
              </div>
              {isMicroUnlocked && (
                <svg viewBox="0 0 206 255" className="mx-auto h-52" aria-label="粒子結構示意">
                  <g transform="translate(0, 0)">
                    <rect
                      x="0"
                      y="0"
                      width="206"
                      height="250"
                      rx="14"
                      fill="#f8fafc"
                      stroke="#cbd5e1"
                      strokeWidth="1.5"
                    />
                    <text x="103" y="22" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0f172a">
                      微觀結構放大視窗
                    </text>
                    <circle
                      cx="103"
                      cy="122"
                      r="78"
                      fill="#ffffff"
                      stroke={isMicroUnlocked ? '#0f766e' : '#94a3b8'}
                      strokeWidth="3"
                    />

                    {!isMicroUnlocked ? (
                      <g data-testid="m06-micro-lens-locked">
                        <text
                          x="103"
                          y="114"
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="700"
                          fill="#475569"
                        >
                          實測後自動解鎖
                        </text>
                        <text x="103" y="134" textAnchor="middle" fontSize="10" fill="#64748b">
                          請先測試導電或敲擊延展
                        </text>
                      </g>
                    ) : currentSample.microStructureKind === 'metallic_lattice' ? (
                      <g>
                        {[75, 103, 131].map((cx) =>
                          [94, 122, 150].map((cy) => (
                            <g key={`m-${cx}-${cy}`}>
                              <circle
                                cx={cx}
                                cy={cy}
                                r="10"
                                fill={currentSample.appearanceColorHex}
                                opacity="0.88"
                              />
                              <text
                                x={cx}
                                y={cy + 3}
                                textAnchor="middle"
                                fontSize="9"
                                fontWeight="700"
                                fill="#ffffff"
                              >
                                +
                              </text>
                            </g>
                          )),
                        )}
                        {[
                          [89, 106],
                          [116, 108],
                          [88, 137],
                          [120, 136],
                          [144, 118],
                          [62, 120],
                        ].map(([ex, ey], idx) => (
                          <g key={`fe-${idx}`}>
                            <circle cx={ex} cy={ey} r="4" fill="#0284c7" />
                            <line
                              x1={ex + 4}
                              y1={ey}
                              x2={ex + 12}
                              y2={ey}
                              stroke="#0284c7"
                              strokeWidth="1.5"
                            />
                          </g>
                        ))}
                      </g>
                    ) : currentSample.microStructureKind === 'graphite_layers' ? (
                      <g>
                        {/* 上下兩層石墨碳網片層＋層內電子可移動 */}
                        {[92, 152].map((yBase, layerIdx) => (
                          <g key={`gl-${layerIdx}`}>
                            <line x1="48" y1={yBase} x2="158" y2={yBase} stroke="#334155" strokeWidth="3" />
                            {[56, 80, 104, 128, 152].map((cx) => (
                              <circle
                                key={`gc-${layerIdx}-${cx}`}
                                cx={cx}
                                cy={yBase}
                                r="7.5"
                                fill="#1e293b"
                              />
                            ))}
                          </g>
                        ))}
                        {/* 層間弱作用力虛線與移動電子 */}
                        <line
                          x1="80"
                          y1="102"
                          x2="80"
                          y2="142"
                          stroke="#94a3b8"
                          strokeDasharray="3 3"
                          strokeWidth="1.5"
                        />
                        <line
                          x1="128"
                          y1="102"
                          x2="128"
                          y2="142"
                          stroke="#94a3b8"
                          strokeDasharray="3 3"
                          strokeWidth="1.5"
                        />
                        {[68, 96, 118, 142].map((ex, idx) => (
                          <circle key={`ge-${idx}`} cx={ex} cy={122} r="4.5" fill="#0284c7" />
                        ))}
                      </g>
                    ) : currentSample.microStructureKind === 'molecular_solid' ? (
                      <g>
                        {/* S8 環狀分子（無自由電子） */}
                        {[
                          [74, 102],
                          [130, 140],
                        ].map(([ox, oy], mIdx) => (
                          <g key={`s8-${mIdx}`}>
                            {Array.from({ length: 6 }).map((_, k) => {
                              const angle = (k / 6) * Math.PI * 2;
                              return (
                                <circle
                                  key={`sa-${k}`}
                                  cx={ox + 16 * Math.cos(angle)}
                                  cy={oy + 16 * Math.sin(angle)}
                                  r="6.5"
                                  fill="#eab308"
                                  stroke="#854d0e"
                                  strokeWidth="1"
                                />
                              );
                            })}
                          </g>
                        ))}
                      </g>
                    ) : (
                      <g>
                        {/* 矽共價網狀結構 */}
                        <line x1="65" y1="100" x2="103" y2="122" stroke="#64748b" strokeWidth="2.5" />
                        <line x1="141" y1="100" x2="103" y2="122" stroke="#64748b" strokeWidth="2.5" />
                        <line x1="103" y1="122" x2="72" y2="154" stroke="#64748b" strokeWidth="2.5" />
                        <line x1="103" y1="122" x2="134" y2="154" stroke="#64748b" strokeWidth="2.5" />
                        {[
                          [103, 122],
                          [65, 100],
                          [141, 100],
                          [72, 154],
                          [134, 154],
                        ].map(([sx, sy], idx) => (
                          <circle
                            key={`si-${idx}`}
                            cx={sx}
                            cy={sy}
                            r="9"
                            fill="#475569"
                            stroke="#1e293b"
                            strokeWidth="1.5"
                          />
                        ))}
                      </g>
                    )}

                    <text x="103" y="220" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0f766e">
                      {!isMicroUnlocked
                        ? '微觀結構鎖定中'
                        : currentSample.microStructureKind === 'metallic_lattice'
                          ? '自由電子海＋可滑動原子層'
                          : currentSample.microStructureKind === 'graphite_layers'
                            ? '層狀碳原子＋層間自由電子'
                            : currentSample.microStructureKind === 'molecular_solid'
                              ? '分子固體（無自由電子）'
                              : '共價網狀（具方向性、脆裂）'}
                    </text>
                    <text x="103" y="236" textAnchor="middle" fontSize="10" fill="#475569">
                      {!isMicroUnlocked
                        ? '完成導電或敲擊實測後顯示'
                        : currentSample.isConductiveNonmetalException
                          ? '特例：非金屬卻可導電'
                          : currentSample.metallicity === 'metal'
                            ? '可導電且延展不碎'
                            : '敲擊時鍵結易斷裂'}
                    </text>
                  </g>
                </svg>
              )}
              {isMicroUnlocked ? (
                <p
                  data-testid="m06-micro-explanation"
                  className="mb-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-700"
                >
                  <strong className="text-slate-900">微觀解釋：</strong>
                  {currentSample.microExplanationZh}
                </p>
              ) : (
                <div
                  data-testid="m06-micro-locked"
                  className="mb-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 py-1.5 text-xs text-slate-600"
                >
                  完成導電或敲擊實測後解鎖微觀解釋。
                </div>
              )}
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="py-1 pr-2">樣本</th>
                    <th className="py-1 px-1">導電</th>
                    <th className="py-1 px-1">敲擊</th>
                    <th className="py-1 pl-1">歸類</th>
                  </tr>
                </thead>
                <tbody>
                  {M06_ELEMENT_SAMPLES.map((s) => {
                    const p = sampleProgress[s.id];
                    return (
                      <tr key={s.id} className="border-b border-slate-100 last:border-0">
                        <td className="py-1 pr-2 font-semibold text-slate-900">
                          {s.nameZh} ({s.symbol})
                        </td>
                        <td className="py-1 px-1 text-slate-700">
                          {p.conductivityTested
                            ? s.conductsElectricity
                              ? '可導電'
                              : s.conductivityLevel === 'semiconductor'
                                ? '微弱'
                                : '不導電'
                            : '—'}
                        </td>
                        <td className="py-1 px-1 text-slate-700">
                          {p.hammered ? (s.hammerBehavior === 'malleable' ? '延展' : '碎裂') : '—'}
                        </td>
                        <td className="py-1 pl-1 font-semibold">
                          {p.isClassificationCorrect ? (
                            <span className="text-emerald-700">
                              {s.isConductiveNonmetalException
                                ? '非金屬特例'
                                : s.expectedCategory === 'metal'
                                  ? '金屬'
                                  : s.expectedCategory === 'metalloid'
                                    ? '類金屬'
                                    : '非金屬'}
                            </span>
                          ) : (
                            <span className="text-slate-400">待判定</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : (
        /* ==================== 化合物分解演示（氧化汞加熱 / 水電解） ==================== */
        <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden">
          <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="m06-decomp-hgo"
                  aria-pressed={decompKind === 'hgo_heating'}
                  onClick={() => setDecompKind('hgo_heating')}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    decompKind === 'hgo_heating'
                      ? 'border-rose-700 bg-rose-700 text-white'
                      : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  加熱氧化汞
                </button>
                <button
                  type="button"
                  data-testid="m06-decomp-water"
                  aria-pressed={decompKind === 'water_electrolysis'}
                  onClick={() => setDecompKind('water_electrolysis')}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    decompKind === 'water_electrolysis'
                      ? 'border-sky-700 bg-sky-700 text-white'
                      : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  電解水
                </button>
              </div>

              <p role="status" className="text-sm font-bold text-teal-800">
                {decompKind === 'water_electrolysis'
                  ? waterElapsedSec >= 48
                    ? '集氣完成，試試檢驗兩管氣體。'
                    : !electrolyteAdded
                      ? '先加入助導電劑'
                      : !waterVoltageV
                        ? '先選擇電壓'
                        : !playIntent.isPlaying
                          ? '按播放，比較兩管的集氣量。'
                          : '觀察兩管的氣體體積比。'
                  : hgoElapsedSec >= 30
                    ? '分解完成，試試檢驗氧氣。'
                    : !hgoHeaterOn
                      ? '先點燃酒精燈，再按播放。'
                      : !playIntent.isPlaying
                        ? '按播放，觀察紅色粉末的變化。'
                        : '觀察銀色液珠和氧氣。'}
              </p>
              <div className="sr-only">
                {decompKind === 'hgo_heating' ? (
                  <>
                    <span className="text-rose-700">HgO {hgoResult.remainingHgOMassG.toFixed(2)}g</span>
                    <span className="text-slate-800">Hg {hgoResult.producedHgMassG.toFixed(2)}g</span>
                    <span className="text-sky-700">O₂ {hgoResult.producedO2VolumeMl.toFixed(0)} mL</span>
                  </>
                ) : (
                  <>
                    <span className="text-sky-700">負極 H₂ {waterResult.cathodeVolumeMl.toFixed(1)} mL</span>
                    <span className="text-rose-700">正極 O₂ {waterResult.anodeVolumeMl.toFixed(1)} mL</span>
                    <span className="text-teal-800">比 {waterResult.anodeVolumeMl > 0 ? '2:1' : '—'}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden p-2">
              {decompKind === 'hgo_heating' ? (
                <svg
                  viewBox="0 0 640 270"
                  preserveAspectRatio="xMidYMid meet"
                  role="img"
                  aria-label="氧化汞加熱分解成水銀與氧氣實驗裝置"
                  className="h-full w-full max-h-full select-none"
                >
                  <rect
                    x="8"
                    y="8"
                    width="624"
                    height="254"
                    rx="14"
                    fill="#f8fafc"
                    stroke="#cbd5e1"
                    strokeWidth="1.5"
                  />
                  <text x="22" y="30" fontSize="13" fontWeight="700" fill="#0f172a">
                    2 HgO → 2 Hg ＋ O₂　｜　虛擬演示，請勿自行操作
                  </text>
                  <rect x="46" y="236" width="120" height="12" rx="3" fill="#475569" />
                  <rect x="76" y="66" width="10" height="170" fill="#64748b" />
                  <line x1="86" y1="108" x2="178" y2="118" stroke="#334155" strokeWidth="5" />
                  <g transform="translate(106, 174)">
                    <path
                      d="M 14 26 L 62 26 L 68 62 L 8 62 Z"
                      fill="#e2e8f0"
                      stroke="#475569"
                      strokeWidth="1.5"
                    />
                    <rect x="31" y="14" width="14" height="12" rx="2" fill="#94a3b8" />
                    {hgoHeaterOn ? (
                      <g>
                        <path d="M 38 -16 Q 52 2 38 14 Q 24 2 38 -16 Z" fill="#f97316" opacity="0.88" />
                        <path d="M 38 -6 Q 45 4 38 14 Q 31 4 38 -6 Z" fill="#fef08a" />
                      </g>
                    ) : null}
                    <text x="38" y="50" textAnchor="middle" fontSize="10" fontWeight="700" fill="#334155">
                      酒精燈
                    </text>
                  </g>
                  <g transform="translate(120, 148) rotate(-22)">
                    <rect
                      x="0"
                      y="0"
                      width="176"
                      height="36"
                      rx="16"
                      fill="#ffffff"
                      stroke="#334155"
                      strokeWidth="2.5"
                      opacity="0.92"
                    />
                    <path
                      d={`M 12 24 Q 44 ${30 - (1 - hgoResult.reactionFraction) * 14} 78 26 L 72 34 L 14 34 Z`}
                      fill="#dc2626"
                      opacity={1 - hgoResult.reactionFraction}
                    />
                    {hgoResult.reactionFraction > 0.05 ? (
                      <g opacity={Math.min(1, 0.55 + hgoResult.reactionFraction)}>
                        <circle cx="105" cy="9" r="3.5" fill="#94a3b8" stroke="#475569" strokeWidth="0.8" />
                        <circle cx="118" cy="11" r="4.5" fill="#cbd5e1" stroke="#475569" strokeWidth="0.8" />
                        <circle cx="132" cy="8" r="3.8" fill="#94a3b8" stroke="#475569" strokeWidth="0.8" />
                        <circle cx="144" cy="12" r="4.2" fill="#cbd5e1" stroke="#475569" strokeWidth="0.8" />
                      </g>
                    ) : null}
                  </g>
                  <text x="100" y="76" fontSize="11" fontWeight="700" fill="#b91c1c">
                    紅色 HgO ({hgoResult.remainingHgOMassG.toFixed(2)} g)
                  </text>
                  {hgoResult.reactionFraction > 0.05 ? (
                    <text x="216" y="52" fontSize="11" fontWeight="700" fill="#334155">
                      銀白色水銀珠 Hg ({hgoResult.producedHgMassG.toFixed(2)} g)
                    </text>
                  ) : null}
                  <path
                    d="M 288 86 L 342 64 L 342 198 L 414 198"
                    fill="none"
                    stroke="#475569"
                    strokeWidth="4"
                    strokeLinejoin="round"
                  />
                  <rect
                    x="362"
                    y="156"
                    width="144"
                    height="86"
                    rx="6"
                    fill="#e0f2fe"
                    stroke="#0284c7"
                    strokeWidth="2"
                  />
                  <rect
                    x="394"
                    y="64"
                    width="76"
                    height="156"
                    rx="10"
                    fill="#ffffff"
                    stroke="#334155"
                    strokeWidth="2"
                  />
                  <rect
                    x="396"
                    y={68 + hgoResult.reactionFraction * 98}
                    width="72"
                    height={150 - hgoResult.reactionFraction * 98}
                    rx="4"
                    fill="#bae6fd"
                    opacity="0.7"
                  />
                  <text x="432" y="92" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0369a1">
                    O₂ ({hgoResult.producedO2VolumeMl.toFixed(0)} mL)
                  </text>
                  {hgoSplintTested && hgoResult.canTestOxygenSplint ? (
                    <g transform="translate(520, 74)">
                      <rect
                        x="0"
                        y="0"
                        width="100"
                        height="118"
                        rx="10"
                        fill="#fffbeb"
                        stroke="#f59e0b"
                        strokeWidth="1.5"
                      />
                      <line x1="50" y1="22" x2="50" y2="86" stroke="#78350f" strokeWidth="4" />
                      <path d="M 50 6 Q 64 20 50 32 Q 36 20 50 6 Z" fill="#f97316" />
                      <path d="M 50 14 Q 58 22 50 30 Q 42 22 50 14 Z" fill="#fef08a" />
                      <text x="50" y="106" textAnchor="middle" fontSize="11" fontWeight="700" fill="#92400e">
                        線香復燃！
                      </text>
                    </g>
                  ) : null}
                </svg>
              ) : (
                <svg
                  viewBox="0 0 640 270"
                  preserveAspectRatio="xMidYMid meet"
                  role="img"
                  aria-label="水電解產生氫氣與氧氣體積比二比一實驗裝置"
                  className="h-full w-full max-h-full select-none"
                >
                  <rect
                    x="8"
                    y="8"
                    width="624"
                    height="254"
                    rx="14"
                    fill="#f8fafc"
                    stroke="#cbd5e1"
                    strokeWidth="1.5"
                  />
                  <text x="22" y="30" fontSize="13" fontWeight="700" fill="#0f172a">
                    2 H₂O → 2 H₂ ＋ O₂
                  </text>
                  <rect
                    x="28"
                    y="176"
                    width="136"
                    height="66"
                    rx="10"
                    fill="#1e293b"
                    stroke="#0f172a"
                    strokeWidth="1.5"
                  />
                  <text x="96" y="200" textAnchor="middle" fontSize="12" fontWeight="700" fill="#f8fafc">
                    直流電源 {waterVoltageV} V
                  </text>
                  <text x="96" y="224" textAnchor="middle" fontSize="11" fill="#94a3b8">
                    {electrolyteAdded ? '已加 NaOH 助導電' : '純水極難導電'}
                  </text>
                  <rect
                    x="210"
                    y="140"
                    width="230"
                    height="96"
                    rx="10"
                    fill="#e0f2fe"
                    stroke="#0284c7"
                    strokeWidth="2"
                  />
                  {(() => {
                    const maxGasPx = 96;
                    const ratio = Math.min(1, waterResult.cathodeVolumeMl / 2000);
                    const h2GasH = ratio * maxGasPx;
                    const o2GasH = h2GasH / 2;
                    return (
                      <>
                        <path
                          d="M 164 196 L 265 196 L 265 170"
                          fill="none"
                          stroke="#0284c7"
                          strokeWidth="3.5"
                        />
                        <path
                          d="M 164 220 L 385 220 L 385 170"
                          fill="none"
                          stroke="#dc2626"
                          strokeWidth="3.5"
                        />
                        <rect
                          x="242"
                          y="54"
                          width="46"
                          height="148"
                          rx="8"
                          fill="#ffffff"
                          stroke="#334155"
                          strokeWidth="2"
                        />
                        <rect
                          x="244"
                          y={56 + h2GasH}
                          width="42"
                          height={144 - h2GasH}
                          fill="#bae6fd"
                          opacity="0.72"
                        />
                        <rect x="261" y="158" width="8" height="36" rx="2" fill="#334155" />
                        <line
                          x1="288"
                          y1={56 + h2GasH}
                          x2="296"
                          y2={56 + h2GasH}
                          stroke="#0284c7"
                          strokeWidth="2"
                        />
                        <text
                          x="265"
                          y="47"
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="700"
                          fill="#0369a1"
                        >
                          負極 H₂ ({waterResult.cathodeVolumeMl.toFixed(1)} mL)
                        </text>
                        <text
                          x="265"
                          y="252"
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="700"
                          fill="#0284c7"
                        >
                          {waterResult.canTestGases ? '陰極（2 份）' : '陰極'}
                        </text>
                        <rect
                          x="362"
                          y="54"
                          width="46"
                          height="148"
                          rx="8"
                          fill="#ffffff"
                          stroke="#334155"
                          strokeWidth="2"
                        />
                        <rect
                          x="364"
                          y={56 + o2GasH}
                          width="42"
                          height={144 - o2GasH}
                          fill="#bae6fd"
                          opacity="0.72"
                        />
                        <rect x="381" y="158" width="8" height="36" rx="2" fill="#334155" />
                        <line
                          x1="408"
                          y1={56 + o2GasH}
                          x2="416"
                          y2={56 + o2GasH}
                          stroke="#dc2626"
                          strokeWidth="2"
                        />
                        <text
                          x="385"
                          y="47"
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="700"
                          fill="#b91c1c"
                        >
                          正極 O₂ ({waterResult.anodeVolumeMl.toFixed(1)} mL)
                        </text>
                        <text
                          x="385"
                          y="252"
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="700"
                          fill="#dc2626"
                        >
                          {waterResult.canTestGases ? '陽極（1 份）' : '陽極'}
                        </text>
                        {playIntent.isPlaying &&
                          electrolyteAdded &&
                          waterVoltageV > 0 &&
                          waterElapsedSec < 48 &&
                          [265, 385].map((x, i) => (
                            <g key={x} stroke={i ? '#db7181' : '#0284c7'} fill="white">
                              {Array.from({ length: i ? 3 : 6 }, (_, j) => {
                                const rise = (waterElapsedSec * 0.65 + j / (i ? 3 : 6)) % 1;
                                return (
                                  <circle
                                    key={j}
                                    cx={x + 9 * Math.sin(j * 8 + rise * 5)}
                                    cy={157 - rise * (99 - (i ? o2GasH : h2GasH))}
                                    r={2 + rise}
                                  />
                                );
                              })}
                            </g>
                          ))}
                        <g transform="translate(462, 54)">
                          <rect
                            x="0"
                            y="0"
                            width="154"
                            height="184"
                            rx="12"
                            fill="#ffffff"
                            stroke="#cbd5e1"
                            strokeWidth="1.5"
                          />
                          <text
                            x="77"
                            y="24"
                            textAnchor="middle"
                            fontSize="12"
                            fontWeight="700"
                            fill="#0f172a"
                          >
                            氣體檢驗與比例
                          </text>
                          <text x="14" y="48" fontSize="11" fontWeight="700" fill="#0369a1">
                            H₂ : O₂ 體積比
                          </text>
                          <text x="14" y="66" fontSize="14" fontWeight="800" fill="#0f172a">
                            {waterResult.anodeVolumeMl > 0 ? '2.00 : 1.00' : '待產氣'}
                          </text>
                          <text x="14" y="92" fontSize="11" fontWeight="700" fill="#334155">
                            負極點燃測試：
                          </text>
                          <text
                            x="14"
                            y="108"
                            fontSize="10.5"
                            fill={cathodeFlameTested && waterResult.canTestGases ? '#0284c7' : '#64748b'}
                          >
                            {cathodeFlameTested && waterResult.canTestGases
                              ? '爆鳴聲＋淡藍焰！'
                              : '尚未點燃測試'}
                          </text>
                          <text x="14" y="136" fontSize="11" fontWeight="700" fill="#334155">
                            正極線香測試：
                          </text>
                          <text
                            x="14"
                            y="152"
                            fontSize="10.5"
                            fill={anodeSplintTested && waterResult.canTestGases ? '#d97706' : '#64748b'}
                          >
                            {anodeSplintTested && waterResult.canTestGases
                              ? '餘燼劇烈復燃！'
                              : '尚未線香測試'}
                          </text>
                        </g>
                      </>
                    );
                  })()}
                </svg>
              )}
            </div>

            {/* 浮動摺疊抽屜：定量守恆帳本 */}
            {showReportDrawer ? (
              <div className="absolute right-3 top-14 z-20 max-h-[80%] w-[min(94%,400px)] overflow-y-auto rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur text-xs">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-bold text-slate-900">化合物分解定量與質量守恆</span>
                  <button
                    type="button"
                    onClick={() => setShowReportDrawer(false)}
                    className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 bg-slate-50 px-3 font-bold"
                  >
                    收合
                  </button>
                </div>
                {decompKind === 'hgo_heating' ? (
                  <div className="space-y-1">
                    <div>
                      進度：{Math.round(hgoResult.reactionFraction * 100)}% · 總質量{' '}
                      {hgoResult.totalMassAfterG.toFixed(3)} g
                    </div>
                    {hgoSplintTested ? (
                      <div
                        data-testid="m06-hgo-splint-result"
                        className="rounded bg-emerald-50 p-1.5 text-emerald-950"
                      >
                        {hgoResult.splintTestResultZh}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div>狀態：{formatPhysicalState(waterResult.state).text}</div>
                    <div>
                      總質量：{waterResult.totalMassAfterG.toFixed(3)} /{' '}
                      {waterResult.initialWaterMassG.toFixed(3)} g
                    </div>
                    <div>歐姆損耗：{unmodeledOhmicLoss.display}</div>
                  </div>
                )}
                <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-slate-50 p-2 text-slate-700">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
                  <span>元素無法再以一般化學方法分解；化合物可經分解還原為組成元素。</span>
                </div>
              </div>
            ) : null}
          </div>

          {/* 底部精簡分解參數列 */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
            {decompKind === 'hgo_heating' ? (
              <>
                <button
                  type="button"
                  data-testid="m06-hgo-heater-toggle"
                  aria-pressed={hgoHeaterOn}
                  onClick={() => setHgoHeaterOn((prev) => !prev)}
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
                    hgoHeaterOn
                      ? 'border-orange-600 bg-orange-600 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  <Flame className="h-4 w-4" aria-hidden="true" />
                  <span>{hgoHeaterOn ? '酒精燈點燃中' : '點燃酒精燈'}</span>
                </button>
                <div className="flex items-center gap-1">
                  <span className="text-xs font-bold text-slate-700">HgO 質量：</span>
                  {HGO_MASS_PRESETS_G.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setHgoInitialMassG(m);
                        setHgoElapsedSec(0);
                        setHgoSplintTested(false);
                      }}
                      className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 font-mono text-xs font-bold ${
                        hgoInitialMassG === m
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-800'
                      }`}
                    >
                      {m} g
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid="m06-hgo-splint-test"
                  disabled={!hgoResult.canTestOxygenSplint}
                  onClick={() => setHgoSplintTested(true)}
                  className="min-h-[44px] min-w-[44px] rounded-xl border border-amber-500 bg-amber-50 px-3 text-xs font-bold text-amber-950 hover:bg-amber-100"
                >
                  伸入餘燼線香檢驗 O₂
                </button>
              </>
            ) : (
              <>
                <div className="flex items-center gap-1">
                  <span className="text-xs font-bold text-slate-700">電壓：</span>
                  {WATER_VOLTAGE_PRESETS_V.map((v) => (
                    <button
                      key={v}
                      type="button"
                      data-testid={`m06-water-voltage-${v}`}
                      aria-pressed={waterVoltageV === v}
                      onClick={() => setWaterVoltageV(v)}
                      className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 font-mono text-xs font-bold ${
                        waterVoltageV === v
                          ? 'border-sky-700 bg-sky-700 text-white'
                          : 'border-slate-300 bg-white text-slate-800'
                      }`}
                    >
                      {v}V
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid="m06-water-electrolyte-toggle"
                  aria-pressed={electrolyteAdded}
                  onClick={() => setElectrolyteAdded((prev) => !prev)}
                  className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 text-xs font-bold ${
                    electrolyteAdded
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800'
                  }`}
                >
                  {electrolyteAdded ? '已加 NaOH 助導電' : '加入 NaOH 助導電'}
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="m06-water-test-cathode"
                    disabled={!waterResult.canTestGases}
                    onClick={() => setCathodeFlameTested(true)}
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-sky-400 bg-sky-50 px-2.5 text-xs font-bold text-sky-950"
                  >
                    檢驗 H₂
                  </button>
                  <button
                    type="button"
                    data-testid="m06-water-test-anode"
                    disabled={!waterResult.canTestGases}
                    onClick={() => setAnodeSplintTested(true)}
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-amber-400 bg-amber-50 px-2.5 text-xs font-bold text-amber-950"
                  >
                    檢驗 O₂
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
