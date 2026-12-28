import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M01Module,
  type M01SubExperimentId,
} from '../M01_MeasurementDensity/M01Module';
import { MissionPanel as M01MissionPanel } from '../M01_MeasurementDensity/MissionPanel';
import {
  createInitialM01MissionState,
  type M01DensityObservation,
  type M01MissionRuntimeState,
} from '../M01_MeasurementDensity/m01Missions';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M01SubExperimentId[] = [
  'sub1_scale_reading',
  'sub2_balance',
  'sub3_density',
];

export default function M01Entry({
  mode,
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
  const [activeSubExp, setActiveSubExp] = useState<M01SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M01MissionRuntimeState>(() =>
    createInitialM01MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM01MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
  }, [activeSubExp, onSubExperimentChange]);

  const handlePracticeVerified = useCallback(
    (kind: 'ruler' | 'cylinder' | 'zeroed' | 'weighed') => {
      setMissionState((prev) => {
        if (kind === 'ruler') return { ...prev, rulerVerified: true };
        if (kind === 'cylinder') return { ...prev, cylinderVerified: true };
        if (kind === 'zeroed') return { ...prev, zeroed: true };
        return { ...prev, weighed: true };
      });
    },
    [],
  );

  const handleDensityObserved = useCallback((obs: M01DensityObservation) => {
    setMissionState((prev) => ({
      ...prev,
      densityObservations: [...prev.densityObservations, obs],
    }));
  }, []);

  const handleUpdateMissionState = useCallback(
    (patch: Partial<M01MissionRuntimeState>) => {
      setMissionState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  return (
    <>
      <M01Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onPracticeVerified={handlePracticeVerified}
        onDensityObserved={handleDensityObserved}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M01MissionPanel
                activeMissionId={activeMissionId}
                completedMissionIds={completedMissionIds}
                missionState={missionState}
                resetCounter={resetCounter}
                onSelectMission={onSelectMission}
                onUpdateMissionState={handleUpdateMissionState}
                onMissionPassed={onMissionPassed}
                onJumpToSubExperiment={setActiveSubExp}
              />
            </div>,
            missionDrawerHost,
          )
        : null}
    </>
  );
}
