import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M13Module,
  type M13SubExperimentId,
} from '../M13_CircularMotionGravity/M13Module';
import { MissionPanel as M13MissionPanel } from '../M13_CircularMotionGravity/MissionPanel';
import {
  createInitialM13MissionState,
  type M13MissionRuntimeState,
} from '../M13_CircularMotionGravity/m13Missions';
import type { SubExpCircularMotionObservation } from '../M13_CircularMotionGravity/SubExpCircularMotion';
import type { SubExpGravityKeplerObservation } from '../M13_CircularMotionGravity/SubExpGravityKepler';
import type { SubExpRubberStopperObservation } from '../M13_CircularMotionGravity/SubExpRubberStopper';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M13SubExperimentId[] = [
  'sub1_circular_cut',
  'sub2_rubber_stopper',
  'sub3_gravity_kepler',
];

export default function M13Entry({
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
  const [activeSubExp, setActiveSubExp] = useState<M13SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M13MissionRuntimeState>(() =>
    createInitialM13MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM13MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
  }, [activeSubExp, onSubExperimentChange]);

  const handleCircularObs = useCallback(
    (obs: SubExpCircularMotionObservation) => {
      setMissionState((prev) => ({
        ...prev,
        circularObs: obs,
        t1TargetHitLatched: prev.t1TargetHitLatched || (obs.isCut && obs.targetHit),
      }));
    },
    [],
  );

  const handleRubberObs = useCallback((obs: SubExpRubberStopperObservation) => {
    setMissionState((prev) => ({ ...prev, rubberObs: obs }));
  }, []);

  const handleGravityObs = useCallback((obs: SubExpGravityKeplerObservation) => {
    setMissionState((prev) => ({ ...prev, gravityObs: obs }));
  }, []);

  return (
    <>
      <M13Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onCircularMotionObservationChange={handleCircularObs}
        onRubberStopperObservationChange={handleRubberObs}
        onGravityKeplerObservationChange={handleGravityObs}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M13MissionPanel
                activeMissionId={activeMissionId}
                completedMissionIds={completedMissionIds}
                missionState={missionState}
                resetCounter={resetCounter}
                onSelectMission={onSelectMission}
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
