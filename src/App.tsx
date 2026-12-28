import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Loader2 } from 'lucide-react';
import {
  AppShell,
  DataSlotView,
  MicroSlotView,
  ShareUnitModal,
  UnitCatalogModal,
  type RightDrawerTab,
} from './components/layout';
import { getDefaultMicroModeForModule } from './components/layout/ModuleWorkspaceShell';
import {
  DEFAULT_ACTIVATION_ENERGY,
  type ElectrolyteId,
  type ParticleSimMode,
} from './engines/particleEngine';
import { LAZY_MODULE_ENTRIES } from './modules/lazy/registry';
import type { MicroLensSyncPatch } from './modules/lazy/types';
import {
  createDefaultPlayIntentState,
  createDefaultProgressState,
  getModuleById,
  type DataPoint,
  type ModuleId,
  type PlayIntentState,
  type PlaybackSpeed,
  type SimulationConfigBase,
  type SimulationMode,
  type SimulationProgressState,
} from './types/simulation';
import { parseLabUrlParams } from './utils/urlParams';

const BASE_STEP_SECONDS = 0.1;

const MICRO_SYNC_MODULES = new Set<ModuleId>(['M02', 'M05', 'M07', 'M08', 'M09']);
/** 無需連續時間軸播放之靜態操作單元或子實驗（頂欄自動隱藏播放／速率／單步，僅保留重設以擴大視野並減少雜訊） */
const STATIC_STAGE_MODULES = new Set<ModuleId>(['M01', 'M04']);
const STATIC_SUB_EXPERIMENTS = new Set<string>([
  'sub1_scale_reading',
  'sub2_balance',
  'sub3_density',
  'sub2_separation',
  'sub3_solubility',
  'sub2_lens_bench',
  'sub1_element_classification',
  'sub2_atom_builder',
  'sub3_periodic_molecules',
  'sub3_redox',
  'sub1_electrolyte',
  'sub3_equilibrium',
  'sub1_dry_distillation',
  'sub2_ester_polymers',
  'sub1_hooke_equilibrium',
  'sub3_pressure',
  'sub4_buoyancy',
]);

interface XAxisMeta {
  xLabel: string;
  xUnit: string;
}

function getXAxisMetaForModule(moduleId: ModuleId): XAxisMeta {
  switch (moduleId) {
    case 'M01':
      return { xLabel: '體積 V', xUnit: 'cm³' };
    case 'M04':
      return { xLabel: '角度／深度', xUnit: '°' };
    case 'M08':
      return { xLabel: '溫度 T', xUnit: '°C' };
    case 'M10':
      return { xLabel: '施力／深度', xUnit: 'gw' };
    case 'M12':
      return { xLabel: '拉力 F', xUnit: 'N' };
    default:
      return { xLabel: '時間 t', xUnit: 's' };
  }
}

function createInitialConfig(moduleId: ModuleId): SimulationConfigBase {
  return {
    subExperimentId: `${moduleId}-default`,
    showMicroLens: true,
    showDataChart: true,
  };
}

function advanceShellClock(
  prev: SimulationProgressState<DataPoint>,
  speed: PlaybackSpeed,
): SimulationProgressState<DataPoint> {
  const dt = Number((BASE_STEP_SECONDS * speed).toFixed(4));
  return {
    ...prev,
    elapsedTime: Number((prev.elapsedTime + dt).toFixed(4)),
    stepCount: prev.stepCount + 1,
  };
}

function StageLoadingFallback({ label }: { label: string }) {
  return (
    <div
      data-testid="module-loading-fallback"
      className="flex flex-1 min-h-[260px] flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-slate-700 shadow-sm"
    >
      <Loader2 className="h-8 w-8 animate-spin text-teal-700" aria-hidden="true" />
      <p className="text-sm font-semibold">{label}</p>
    </div>
  );
}

export function App() {
  const initialUrlState = useMemo(
    () =>
      parseLabUrlParams(
        typeof window !== 'undefined' ? window.location.search : '',
      ),
    [],
  );

  const isSoloMode = initialUrlState.isSoloMode;
  const [activeModuleId, setActiveModuleId] = useState<ModuleId>(
    initialUrlState.initialModuleId,
  );
  const [initialSubIndex, setInitialSubIndex] = useState<number | null>(
    initialUrlState.initialSubIndex,
  );
  const [activeSubIndex, setActiveSubIndex] = useState<number>(
    initialUrlState.initialSubIndex ?? 1,
  );
  const [mode, setMode] = useState<SimulationMode>(initialUrlState.initialMode);

  // 右側抽屜預設完全收合（微觀鏡預設不啟動 60fps Canvas，確保平板零耗電與 100% 滿寬操作舞台）
  const [activeDrawer, setActiveDrawer] = useState<RightDrawerTab>(
    initialUrlState.initialMode === 'mission' ? 'mission' : null,
  );
  const [missionDrawerHost, setMissionDrawerHost] = useState<HTMLDivElement | null>(
    null,
  );
  const [showUnitCatalog, setShowUnitCatalog] = useState<boolean>(() => new URLSearchParams(location.search).has('catalog'));
  const [showShareModal, setShowShareModal] = useState<boolean>(false);

  const activeModule = useMemo(
    () => getModuleById(activeModuleId),
    [activeModuleId],
  );

  const [config, setConfig] = useState<SimulationConfigBase>(() =>
    createInitialConfig(initialUrlState.initialModuleId),
  );
  const [progress, setProgress] = useState<SimulationProgressState<DataPoint>>(() =>
    createDefaultProgressState<DataPoint>(
      getModuleById(initialUrlState.initialModuleId).missionPreviews[0]?.id ?? null,
    ),
  );
  const [playIntent, setPlayIntent] = useState<PlayIntentState>(() =>
    createDefaultPlayIntentState(1),
  );

  // 全站微觀鏡動態同步狀態（M02、M05、M07、M08、M09 共用）
  const [microMode, setMicroMode] = useState<ParticleSimMode>(() =>
    getDefaultMicroModeForModule(initialUrlState.initialModuleId),
  );
  const [microTempC, setMicroTempC] = useState<number>(25);
  const [microElectrolyteId, setMicroElectrolyteId] = useState<ElectrolyteId>('HCl');
  const [microActivationEnergy, setMicroActivationEnergy] = useState<number>(
    DEFAULT_ACTIVATION_ENERGY,
  );

  const handleSelectModule = useCallback((nextModuleId: ModuleId) => {
    const nextEntry = getModuleById(nextModuleId);
    setShowUnitCatalog(false);
    setActiveModuleId(nextModuleId);
    setInitialSubIndex(null);
    setActiveSubIndex(1);
    setMode('explore');
    setActiveDrawer(null);
    setConfig(createInitialConfig(nextModuleId));
    setProgress(
      createDefaultProgressState<DataPoint>(
        nextEntry.missionPreviews[0]?.id ?? null,
      ),
    );
    setPlayIntent((prev) => ({
      ...createDefaultPlayIntentState(prev.speed),
      isPlaying: false,
    }));
    setMicroMode(getDefaultMicroModeForModule(nextModuleId));
    setMicroTempC(25);
    setMicroElectrolyteId('HCl');
    setMicroActivationEnergy(DEFAULT_ACTIVATION_ENERGY);
  }, []);

  const handleTogglePlay = useCallback(() => {
    setPlayIntent((prev) => ({
      ...prev,
      isPlaying: !prev.isPlaying,
    }));
  }, []);

  const handleSetPlaying = useCallback((playing: boolean) => {
    setPlayIntent((prev) =>
      prev.isPlaying === playing ? prev : { ...prev, isPlaying: playing },
    );
  }, []);

  const handleSpeedChange = useCallback((speed: PlaybackSpeed) => {
    setPlayIntent((prev) => ({
      ...prev,
      speed,
    }));
  }, []);

  const handleStep = useCallback(() => {
    setPlayIntent((prev) => ({
      ...prev,
      isPlaying: false,
      stepCounter: prev.stepCounter + 1,
    }));
    setProgress((prev) => advanceShellClock(prev, playIntent.speed));
  }, [playIntent.speed]);

  const handleReset = useCallback(() => {
    setPlayIntent((prev) => ({
      ...prev,
      isPlaying: false,
      resetCounter: prev.resetCounter + 1,
    }));
    // 重設實驗狀態時保留學生已通關之任務紀錄（completedMissionIds）與當前選定任務，避免重試單題時清零他題成果
    setProgress((prev) => ({
      ...createDefaultProgressState<DataPoint>(
        prev.activeMissionId ?? activeModule.missionPreviews[0]?.id ?? null,
      ),
      completedMissionIds: prev.completedMissionIds,
    }));
    setMicroTempC(25);
    setMicroActivationEnergy(DEFAULT_ACTIVATION_ENERGY);
  }, [activeModule]);

  const handleToggleDrawer = useCallback(
    (tab: Exclude<RightDrawerTab, null>) => {
      setActiveDrawer((prev) => {
        const next = prev === tab ? null : tab;
        if (next === 'mission') {
          setMode('mission');
        }
        return next;
      });
    },
    [],
  );

  const handleCloseDrawer = useCallback(() => {
    setActiveDrawer(null);
  }, []);

  const handleExitMissionMode = useCallback(() => {
    setMode('explore');
    setActiveDrawer((prev) => (prev === 'mission' ? null : prev));
  }, []);

  const handleSelectMission = useCallback((missionId: string) => {
    setProgress((prev) => ({
      ...prev,
      activeMissionId: missionId,
    }));
  }, []);

  const handleMissionPassed = useCallback((missionId: string) => {
    setProgress((prev) =>
      prev.completedMissionIds.includes(missionId)
        ? prev
        : {
            ...prev,
            completedMissionIds: [...prev.completedMissionIds, missionId],
          },
    );
  }, []);

  const handleRecordDataPoint = useCallback((point: DataPoint) => {
    setProgress((prev) => ({
      ...prev,
      stepCount: prev.stepCount + 1,
      dataPoints: [...prev.dataPoints.slice(-49), point],
    }));
  }, []);

  const handleSubExperimentChange = useCallback((subIdx: number, subId: string) => {
    setActiveSubIndex(subIdx);
    setConfig((prev) =>
      prev.subExperimentId === subId ? prev : { ...prev, subExperimentId: subId },
    );
  }, []);

  const handleMicroLensSync = useCallback((patch: MicroLensSyncPatch) => {
    if (patch.mode !== undefined) setMicroMode(patch.mode);
    if (patch.temperatureC !== undefined) setMicroTempC(patch.temperatureC);
    if (patch.electrolyteId !== undefined) setMicroElectrolyteId(patch.electrolyteId);
    if (patch.activationEnergy !== undefined) {
      setMicroActivationEnergy(patch.activationEnergy);
    }
  }, []);

  const xAxisMeta = useMemo(
    () => getXAxisMetaForModule(activeModuleId),
    [activeModuleId],
  );

  const handleToggleMicroLens = useCallback(() => {
    setConfig((prev) => ({
      ...prev,
      showMicroLens: !prev.showMicroLens,
    }));
  }, []);

  useEffect(() => {
    if (!playIntent.isPlaying) {
      return;
    }
    const timer = window.setInterval(() => {
      setProgress((prev) => advanceShellClock(prev, playIntent.speed));
    }, 150);
    return () => {
      window.clearInterval(timer);
    };
  }, [playIntent.isPlaying, playIntent.speed]);

  const ActiveLazyModule = LAZY_MODULE_ENTRIES[activeModuleId];
  const missionSummary = `${progress.completedMissionIds.length}/${activeModule.missionPreviews.length}`;
  const activeMissionPreview =
    activeModule.missionPreviews.find((m) => m.id === progress.activeMissionId) ??
    activeModule.missionPreviews[0];
  const activeMissionPrompt = activeMissionPreview
    ? `${activeMissionPreview.title} — ${activeMissionPreview.prompt}`
    : null;

  const showMicroTab = MICRO_SYNC_MODULES.has(activeModuleId);
  const showPlaybackControls =
    !STATIC_STAGE_MODULES.has(activeModuleId) &&
    !STATIC_SUB_EXPERIMENTS.has(config.subExperimentId);

  return (
    <AppShell
      activeModule={activeModule}
      isSoloMode={isSoloMode}
      showPlaybackControls={showPlaybackControls}
      showMicroTab={showMicroTab}
      mode={mode}
      missionSummary={missionSummary}
      activeMissionPrompt={activeMissionPrompt}
      dataPointCount={progress.dataPoints.length}
      playIntent={playIntent}
      onTogglePlay={handleTogglePlay}
      onSpeedChange={handleSpeedChange}
      onStep={handleStep}
      onReset={handleReset}
      activeDrawer={activeDrawer}
      onToggleDrawer={handleToggleDrawer}
      onCloseDrawer={handleCloseDrawer}
      onExitMissionMode={handleExitMissionMode}
      onMissionDrawerHostChange={setMissionDrawerHost}
      onOpenUnitCatalog={() => setShowUnitCatalog(true)}
      onOpenShareModal={() => setShowShareModal(true)}
      macroSlot={
        <Suspense
          fallback={
            <StageLoadingFallback label="正在準備實驗室…" />
          }
        >
          <ActiveLazyModule
            key={activeModuleId}
            mode={mode}
            playIntent={playIntent}
            resetCounter={playIntent.resetCounter}
            initialSubIndex={initialSubIndex}
            activeMissionId={progress.activeMissionId}
            completedMissionIds={progress.completedMissionIds}
            onSelectMission={handleSelectMission}
            onMissionPassed={handleMissionPassed}
            onRecordDataPoint={handleRecordDataPoint}
            onSubExperimentChange={handleSubExperimentChange}
            onMicroLensSync={
              MICRO_SYNC_MODULES.has(activeModuleId) ? handleMicroLensSync : undefined
            }
            onSetPlaying={handleSetPlaying}
            missionDrawerHost={activeDrawer === 'mission' ? missionDrawerHost : null}
          />
        </Suspense>
      }
      microSlot={
        <MicroSlotView
          moduleEntry={activeModule}
          config={config}
          progress={progress}
          playIntent={playIntent}
          onToggleMicroLens={handleToggleMicroLens}
          syncedMode={microMode}
          syncedTemperatureC={microTempC}
          electrolyteId={microElectrolyteId}
          activationEnergy={microActivationEnergy}
          subExperimentKey={config.subExperimentId}
          onSyncedModeChange={setMicroMode}
          onSyncedTemperatureChange={setMicroTempC}
        />
      }
      dataSlot={
        <DataSlotView
          moduleEntry={activeModule}
          progress={progress}
          xLabel={xAxisMeta.xLabel}
          xUnit={xAxisMeta.xUnit}
        />
      }
      modalsSlot={
        <>
          <UnitCatalogModal
            isOpen={showUnitCatalog}
            activeModuleId={activeModuleId}
            onSelectModule={handleSelectModule}
            onClose={() => setShowUnitCatalog(false)}
          />
          <ShareUnitModal
            isOpen={showShareModal}
            activeModule={activeModule}
            activeSubIndex={activeSubIndex}
            mode={mode}
            onClose={() => setShowShareModal(false)}
          />
        </>
      }
    />
  );
}

export default App;
