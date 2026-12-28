import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M11Module,
  type M11SubExperimentId,
} from '../M11_LinearMotionKinematics/M11Module';
import { MissionPanel as M11MissionPanel } from '../M11_LinearMotionKinematics/MissionPanel';
import {
  createInitialM11MissionState,
  type M11MissionRuntimeState,
} from '../M11_LinearMotionKinematics/m11Missions';
import type { SubExpFreeFallObservation } from '../M11_LinearMotionKinematics/SubExpFreeFall';
import type { SubExpKinematicsPlotsObservation } from '../M11_LinearMotionKinematics/SubExpKinematicsPlots';
import type { SubExpPositionObservation } from '../M11_LinearMotionKinematics/SubExpPositionDisplacement';
import type { SubExpTickerTapeObservation } from '../M11_LinearMotionKinematics/SubExpTickerTape';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M11SubExperimentId[] = [
  'sub1_position_displacement',
  'sub2_ticker_tape',
  'sub3_kinematics_plots',
  'sub4_free_fall_drag',
];

export default function M11Entry({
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
  const [activeSubExp, setActiveSubExp] = useState<M11SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M11MissionRuntimeState>(() =>
    createInitialM11MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM11MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
  }, [activeSubExp, onSubExperimentChange]);

  const handlePositionObs = useCallback((obs: SubExpPositionObservation) => {
    setMissionState((prev) => ({ ...prev, positionObs: obs }));
  }, []);

  const handleTickerObs = useCallback((obs: SubExpTickerTapeObservation) => {
    setMissionState((prev) => ({ ...prev, tickerObs: obs }));
  }, []);

  const handlePlotsObs = useCallback((obs: SubExpKinematicsPlotsObservation) => {
    setMissionState((prev) => ({ ...prev, plotsObs: obs }));
  }, []);

  const handleFreeFallObs = useCallback((obs: SubExpFreeFallObservation) => {
    setMissionState((prev) => ({ ...prev, freeFallObs: obs }));
  }, []);

  const handleUpdateMissionState = useCallback(
    (patch: Partial<M11MissionRuntimeState>) => {
      setMissionState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  return (
    <>
      <M11Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onPositionObservationChange={handlePositionObs}
        onTickerTapeObservationChange={handleTickerObs}
        onKinematicsPlotsObservationChange={handlePlotsObs}
        onFreeFallObservationChange={handleFreeFallObs}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M11MissionPanel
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
