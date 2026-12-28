import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M04Module,
  type M04SubExperimentId,
} from '../M04_GeometricOptics/M04Module';
import { MissionPanel as M04MissionPanel } from '../M04_GeometricOptics/MissionPanel';
import {
  createInitialM04MissionState,
  type M04MissionRuntimeState,
} from '../M04_GeometricOptics/m04Missions';
import type {
  GeoLensObservation,
  GeoRefractionObservation,
} from '../M04_GeometricOptics/geoOptics/mountGeoOptics.js';
import type { SubExpVisionCorrectionObservation } from '../M04_GeometricOptics/SubExpVisionCorrection';
import type { LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M04SubExperimentId[] = [
  'sub1_pinhole',
  'sub2_mirror',
  'sub3_refraction',
  'sub4_lens',
  'sub5_prism',
  'sub6_color',
  'sub7_vision',
];

function resolveInitialM04SubExp(initialSubIndex: number | null): M04SubExperimentId {
  if (initialSubIndex === null) return 'sub4_lens';
  const idx = initialSubIndex - 1;
  return SUB_IDS[idx] ?? 'sub4_lens';
}

export default function M04Entry({
  mode,
  playIntent,
  resetCounter,
  initialSubIndex,
  activeMissionId,
  completedMissionIds,
  onSelectMission,
  onMissionPassed,
  onRecordDataPoint,
  onSubExperimentChange,
  missionDrawerHost,
}: LazyModuleEntryProps) {
  const [activeSubExp, setActiveSubExp] = useState<M04SubExperimentId>(() =>
    resolveInitialM04SubExp(initialSubIndex),
  );
  const [showQuizInMissionMode, setShowQuizInMissionMode] = useState<boolean>(
    mode === 'mission',
  );
  const [missionState, setMissionState] = useState<M04MissionRuntimeState>(() =>
    createInitialM04MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    setShowQuizInMissionMode(mode === 'mission');
  }, [mode]);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM04MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 4, activeSubExp);
  }, [activeSubExp, onSubExperimentChange]);

  const handleRefractionObservation = useCallback(
    (obs: GeoRefractionObservation) => {
      const triggeredGlassTir =
        obs.subMode === 'interface' &&
        obs.n1 >= 1.48 &&
        obs.n2 <= 1.02 &&
        obs.isTotalInternalReflection;
      setMissionState((prev) => ({
        ...prev,
        refractionObservation: obs,
        glassTirTriggered: prev.glassTirTriggered || triggeredGlassTir,
      }));
    },
    [],
  );

  const handleLensObservation = useCallback((obs: GeoLensObservation) => {
    setMissionState((prev) => ({ ...prev, lensObservation: obs }));
  }, []);

  const handleEyeObservation = useCallback(
    (obs: SubExpVisionCorrectionObservation) => {
      setMissionState((prev) => ({ ...prev, eyeObservation: obs }));
    },
    [],
  );

  const handleUpdateMissionState = useCallback(
    (patch: Partial<M04MissionRuntimeState>) => {
      setMissionState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  const handleJumpToSubExperiment = useCallback((subExp: M04SubExperimentId) => {
    setActiveSubExp(subExp);
    setShowQuizInMissionMode(false);
  }, []);

  return (
    <>
      <M04Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        showQuizInMissionMode={showQuizInMissionMode}
        onShowQuizInMissionModeChange={setShowQuizInMissionMode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onRefractionObservationChange={handleRefractionObservation}
        onLensObservationChange={handleLensObservation}
        onEyeObservationChange={handleEyeObservation}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M04MissionPanel
                activeMissionId={activeMissionId}
                completedMissionIds={completedMissionIds}
                missionState={missionState}
                resetCounter={resetCounter}
                onSelectMission={onSelectMission}
                onUpdateMissionState={handleUpdateMissionState}
                onMissionPassed={onMissionPassed}
                onJumpToSubExperiment={handleJumpToSubExperiment}
              />
            </div>,
            missionDrawerHost,
          )
        : null}
    </>
  );
}
