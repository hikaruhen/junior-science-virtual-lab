import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DEFAULT_ACTIVATION_ENERGY } from '../../engines/particleEngine';
import {
  M08Module,
  type M08SubExperimentId,
} from '../M08_ReactionRateEquilibrium/M08Module';
import { MissionPanel as M08MissionPanel } from '../M08_ReactionRateEquilibrium/MissionPanel';
import { getConductivitySpecimen } from '../M08_ReactionRateEquilibrium/m08Engine';
import {
  createInitialM08MissionState,
  type M08MissionRuntimeState,
} from '../M08_ReactionRateEquilibrium/m08Missions';
import type { SubExpChemicalEquilibriumObservation } from '../M08_ReactionRateEquilibrium/SubExpChemicalEquilibrium';
import type { SubExpElectrolyteObservation } from '../M08_ReactionRateEquilibrium/SubExpElectrolyteNeutralization';
import type { SubExpReactionRateObservation } from '../M08_ReactionRateEquilibrium/SubExpReactionRate';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M08SubExperimentId[] = [
  'sub1_electrolyte',
  'sub2_reaction_rate',
  'sub3_equilibrium',
];

export default function M08Entry({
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
  const [activeSubExp, setActiveSubExp] = useState<M08SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M08MissionRuntimeState>(() =>
    createInitialM08MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM08MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
    onMicroLensSync?.({
      mode: activeSubExp === 'sub1_electrolyte' ? 'dissociation' : 'reaction',
    });
  }, [activeSubExp, onSubExperimentChange, onMicroLensSync]);

  const handleElectrolyteObs = useCallback(
    (obs: SubExpElectrolyteObservation) => {
      const spec = getConductivitySpecimen(obs.selectedSpecimenId);
      if (spec.particleElectrolyteId) {
        onMicroLensSync?.({ electrolyteId: spec.particleElectrolyteId });
      }
      setMissionState((prev) => ({
        ...prev,
        t1TestedUnknownIds: Array.from(
          new Set([...prev.t1TestedUnknownIds, ...obs.testedUnknownIds]),
        ),
        t1LitmusTestedIds: Array.from(
          new Set([...prev.t1LitmusTestedIds, ...obs.unknownLitmusTestedIds]),
        ),
        t1UnknownAssignments: {
          ...prev.t1UnknownAssignments,
          ...obs.unknownAssignments,
        },
      }));
    },
    [onMicroLensSync],
  );

  const handleReactionRateObs = useCallback(
    (obs: SubExpReactionRateObservation) => {
      if (activeSubExp === 'sub2_reaction_rate') {
        onMicroLensSync?.({
          activationEnergy: DEFAULT_ACTIVATION_ENERGY * obs.activationEnergyRelative,
          ...(obs.scenario === 'thiosulfate' ? { temperatureC: obs.temperatureC } : {}),
        });
      }
      setMissionState((prev) => ({
        ...prev,
        t2Trials: obs.thiosulfateTrials,
      }));
    },
    [activeSubExp, onMicroLensSync],
  );

  const handleEquilibriumObs = useCallback(
    (obs: SubExpChemicalEquilibriumObservation) => {
      if (activeSubExp === 'sub3_equilibrium' && obs.systemId === 'no2_n2o4') {
        onMicroLensSync?.({ temperatureC: obs.temperatureC });
      }
      setMissionState((prev) => ({
        ...prev,
        t3SystemId: obs.systemId,
        t3AcidBaseShift: obs.acidBaseShift,
        t3ColorNameZh: obs.colorNameZh,
        t3ShiftDirection: obs.shiftDirection,
      }));
    },
    [activeSubExp, onMicroLensSync],
  );

  const handleUpdateMissionState = useCallback(
    (patch: Partial<M08MissionRuntimeState>) => {
      setMissionState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  return (
    <>
      <M08Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onElectrolyteObservationChange={handleElectrolyteObs}
        onReactionRateObservationChange={handleReactionRateObs}
        onEquilibriumObservationChange={handleEquilibriumObs}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M08MissionPanel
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
