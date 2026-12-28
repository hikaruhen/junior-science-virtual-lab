import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M12Module,
  type M12SubExperimentId,
} from '../M12_NewtonsLaws/M12Module';
import { MissionPanel as M12MissionPanel } from '../M12_NewtonsLaws/MissionPanel';
import {
  createInitialM12MissionState,
  type M12MissionRuntimeState,
} from '../M12_NewtonsLaws/m12Missions';
import type { SubExpElevatorWeightObservation } from '../M12_NewtonsLaws/SubExpElevatorWeight';
import type { SubExpNewtonsFirstLawObservation } from '../M12_NewtonsLaws/SubExpNewtonsFirstLaw';
import type { SubExpNewtonsSecondLawObservation } from '../M12_NewtonsLaws/SubExpNewtonsSecondLaw';
import type { SubExpNewtonsThirdLawObservation } from '../M12_NewtonsLaws/SubExpNewtonsThirdLaw';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M12SubExperimentId[] = [
  'sub1_first_law',
  'sub2_second_law',
  'sub3_elevator_apparent_weight',
  'sub4_third_law',
];

export default function M12Entry({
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
  const [activeSubExp, setActiveSubExp] = useState<M12SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M12MissionRuntimeState>(() =>
    createInitialM12MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM12MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
  }, [activeSubExp, onSubExperimentChange]);

  const handleFirstLawObs = useCallback(
    (obs: SubExpNewtonsFirstLawObservation) => {
      setMissionState((prev) => ({ ...prev, firstLawObs: obs }));
    },
    [],
  );

  const handleSecondLawObs = useCallback(
    (obs: SubExpNewtonsSecondLawObservation) => {
      setMissionState((prev) => ({ ...prev, secondLawObs: obs }));
    },
    [],
  );

  const handleElevatorObs = useCallback(
    (obs: SubExpElevatorWeightObservation) => {
      setMissionState((prev) => ({ ...prev, elevatorObs: obs }));
    },
    [],
  );

  const handleThirdLawObs = useCallback(
    (obs: SubExpNewtonsThirdLawObservation) => {
      setMissionState((prev) => ({ ...prev, thirdLawObs: obs }));
    },
    [],
  );

  return (
    <>
      <M12Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onFirstLawObservationChange={handleFirstLawObs}
        onSecondLawObservationChange={handleSecondLawObs}
        onElevatorObservationChange={handleElevatorObs}
        onThirdLawObservationChange={handleThirdLawObs}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M12MissionPanel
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
