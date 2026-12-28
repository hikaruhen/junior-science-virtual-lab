import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DataPoint } from '../../types/simulation';
import {
  M07Module,
  type M07SubExperimentId,
} from '../M07_ChemicalReactions/M07Module';
import { MissionPanel as M07MissionPanel } from '../M07_ChemicalReactions/MissionPanel';
import {
  createInitialM07MissionState,
  type M07MissionRuntimeState,
} from '../M07_ChemicalReactions/m07Missions';
import type { SubExpRedoxObservation } from '../M07_ChemicalReactions/SubExpRedoxActivity';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M07SubExperimentId[] = [
  'sub1_mass',
  'sub2_balance',
  'sub3_redox',
];

export default function M07Entry({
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
  onMicroLensSync,
  missionDrawerHost,
}: LazyModuleEntryProps) {
  const [activeSubExp, setActiveSubExp] = useState<M07SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M07MissionRuntimeState>(() =>
    createInitialM07MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM07MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
    onMicroLensSync?.({ mode: 'reaction', temperatureC: 25 });
  }, [activeSubExp, onSubExperimentChange, onMicroLensSync]);

  const handleRecordDataPoint = useCallback(
    (point: DataPoint) => {
      onRecordDataPoint(point);
      if (
        point.note?.includes('小蘇打粉＋稀鹽酸') &&
        point.note.includes('密閉')
      ) {
        const progVal =
          typeof point.series.progress === 'number' ? point.series.progress : -1;
        const readingVal =
          typeof point.series.readingG === 'number' ? point.series.readingG : null;
        if (readingVal !== null) {
          if (progVal === 0) {
            setMissionState((prev) => ({
              ...prev,
              t1BeforeClosedGasMassG: readingVal,
            }));
          } else if (progVal === 1) {
            setMissionState((prev) => ({
              ...prev,
              t1AfterClosedGasMassG: readingVal,
            }));
          }
        }
      }
    },
    [onRecordDataPoint],
  );

  const handleBalancedEquationsChange = useCallback((balancedNames: string[]) => {
    setMissionState((prev) => ({
      ...prev,
      t2BalancedEquationNames: balancedNames,
    }));
  }, []);

  const handleRedoxObservationChange = useCallback((obs: SubExpRedoxObservation) => {
    setMissionState((prev) => ({
      ...prev,
      t3BurnedSamples: obs.burnedSamples,
      t3LitmusTestedSamples: obs.litmusTestedSamples,
      t3RedoxDemosObserved: obs.redoxDemosObserved,
      t3ActivityOrder: obs.activityOrder,
    }));
  }, []);

  return (
    <>
      <M07Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={handleRecordDataPoint}
        onBalancedEquationsChange={handleBalancedEquationsChange}
        onRedoxObservationChange={handleRedoxObservationChange}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M07MissionPanel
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
