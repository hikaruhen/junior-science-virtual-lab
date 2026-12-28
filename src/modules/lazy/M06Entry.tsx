import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M06Module,
  type M06SubExperimentId,
} from '../M06_AtomicPeriodicTable/M06Module';
import { MissionPanel as M06MissionPanel } from '../M06_AtomicPeriodicTable/MissionPanel';
import {
  createInitialM06MissionState,
  type M06MissionRuntimeState,
} from '../M06_AtomicPeriodicTable/m06Missions';
import type { SubExpAtomBuilderObservation } from '../M06_AtomicPeriodicTable/SubExpAtomBuilder';
import type { SubExpElementClassificationObservation } from '../M06_AtomicPeriodicTable/SubExpElementClassification';
import type { SubExpPeriodicMoleculesObservation } from '../M06_AtomicPeriodicTable/SubExpPeriodicMolecules';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M06SubExperimentId[] = [
  'sub1_element_classification',
  'sub2_atom_builder',
  'sub3_periodic_molecules',
];

export default function M06Entry({
  mode,
  playIntent,
  resetCounter,
  initialSubIndex,
  activeMissionId,
  completedMissionIds,
  onSelectMission,
  onMissionPassed,
  onRecordDataPoint,
  onSetPlaying,
  onSubExperimentChange,
  missionDrawerHost,
}: LazyModuleEntryProps) {
  const [activeSubExp, setActiveSubExp] = useState<M06SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M06MissionRuntimeState>(() =>
    createInitialM06MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM06MissionState());
    }
  }, [resetCounter]);

  const decomposing = activeSubExp === 'sub1_element_classification' && missionState.elementObs?.activeWorkbench === 'decomposition';
  useEffect(() => {
    if (!decomposing) onSetPlaying?.(false);
  }, [decomposing, onSetPlaying]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, decomposing ? "m06-decomposition" : activeSubExp);
  }, [activeSubExp, decomposing, onSubExperimentChange]);

  const handleElementObs = useCallback(
    (obs: SubExpElementClassificationObservation) => {
      setMissionState((prev) => {
        const mergeUnique = <T extends string>(a: readonly T[], b: readonly T[]): T[] =>
          Array.from(new Set([...a, ...b]));
        return {
          ...prev,
          elementObs: obs,
          t1ConductivityTestedIds: mergeUnique(
            prev.t1ConductivityTestedIds,
            obs.testedConductivityIds,
          ),
          t1HammerTestedIds: mergeUnique(prev.t1HammerTestedIds, obs.testedHammerIds),
          t1CorrectClassificationIds: mergeUnique(
            prev.t1CorrectClassificationIds,
            obs.correctClassificationIds,
          ),
          t1GraphiteExceptionIdentified:
            prev.t1GraphiteExceptionIdentified || obs.graphiteExceptionIdentified,
        };
      });
    },
    [],
  );

  const handleAtomObs = useCallback((obs: SubExpAtomBuilderObservation) => {
    const exactMg2Plus =
      obs.composition.protons === 12 &&
      obs.composition.neutrons === 12 &&
      obs.composition.electrons === 10;
    const validClMinus =
      obs.composition.protons === 17 &&
      obs.composition.electrons === 18 &&
      obs.composition.neutrons >= 17;
    setMissionState((prev) => ({
      ...prev,
      atomObs: obs,
      t2Mg2PlusBuilt: prev.t2Mg2PlusBuilt || exactMg2Plus,
      t2ClMinusBuilt: prev.t2ClMinusBuilt || validClMinus,
      t2IsotopeSnapshotPaired: prev.t2IsotopeSnapshotPaired || obs.snapshotPairIsIsotope,
    }));
  }, []);

  const handlePeriodicObs = useCallback(
    (obs: SubExpPeriodicMoleculesObservation) => {
      setMissionState((prev) => ({
        ...prev,
        periodicObs: obs,
        t3TestedAlkaliMetals: Array.from(
          new Set([...prev.t3TestedAlkaliMetals, ...obs.testedAlkaliMetals]),
        ),
        t3UnknownElementAssignedGroup: obs.unknownElementAssignedGroup,
        t3H2OAssembled:
          prev.t3H2OAssembled || obs.completedMoleculeTargets.includes('H2O'),
      }));
    },
    [],
  );

  return (
    <>
      <M06Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onClassificationObservationChange={handleElementObs}
        onAtomBuilderObservationChange={handleAtomObs}
        onPeriodicMoleculesObservationChange={handlePeriodicObs}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M06MissionPanel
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
