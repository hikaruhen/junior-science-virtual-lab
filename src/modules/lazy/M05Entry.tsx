import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M05Module,
  type M05SubExperimentId,
} from '../M05_HeatSpecificHeat/M05Module';
import { MissionPanel as M05MissionPanel } from '../M05_HeatSpecificHeat/MissionPanel';
import {
  createInitialM05MissionState,
  type M05MissionRuntimeState,
} from '../M05_HeatSpecificHeat/m05Missions';
import type { SubExpHeatTransferObservation } from '../M05_HeatSpecificHeat/SubExpHeatTransfer';
import type { SubExpPhaseChangeObservation } from '../M05_HeatSpecificHeat/SubExpPhaseChange';
import type { SubExpSpecificHeatObservation } from '../M05_HeatSpecificHeat/SubExpSpecificHeat';
import type { SubExpThermalEquilibriumObservation } from '../M05_HeatSpecificHeat/SubExpThermalEquilibrium';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M05SubExperimentId[] = [
  'sub1_specific_heat',
  'sub2_thermal_equilibrium',
  'sub3_phase_change',
  'sub4_heat_transfer',
];

export default function M05Entry({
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
  onSetPlaying,
  missionDrawerHost,
}: LazyModuleEntryProps) {
  const [activeSubExp, setActiveSubExp] = useState<M05SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M05MissionRuntimeState>(() =>
    createInitialM05MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM05MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
    onMicroLensSync?.({ mode: 'thermal' });
  }, [activeSubExp, onSubExperimentChange, onMicroLensSync]);

  const handleSpecificHeatObs = useCallback(
    (obs: SubExpSpecificHeatObservation) => {
      onMicroLensSync?.({
        mode: 'thermal',
        temperatureC: Number((0.5 * (obs.cupATempC + obs.cupBTempC)).toFixed(1)),
      });
      setMissionState((prev) => ({ ...prev, specificHeatObs: obs }));
    },
    [onMicroLensSync],
  );

  const handleThermalEqObs = useCallback(
    (obs: SubExpThermalEquilibriumObservation) => {
      onMicroLensSync?.({
        mode: 'thermal',
        temperatureC: Number(
          (0.5 * (obs.body1CurrentTempC + obs.body2CurrentTempC)).toFixed(1),
        ),
      });
      setMissionState((prev) => ({ ...prev, thermalEqObs: obs }));
    },
    [onMicroLensSync],
  );

  const handlePhaseChangeObs = useCallback(
    (obs: SubExpPhaseChangeObservation) => {
      onMicroLensSync?.({
        mode: 'thermal',
        temperatureC: Number(obs.tempC.toFixed(1)),
      });
      setMissionState((prev) => ({ ...prev, phaseChangeObs: obs }));
    },
    [onMicroLensSync],
  );

  const handleHeatTransferObs = useCallback(
    (obs: SubExpHeatTransferObservation) => {
      setMissionState((prev) => ({ ...prev, heatTransferObs: obs }));
    },
    [],
  );

  const handleUpdateMissionState = useCallback(
    (patch: Partial<M05MissionRuntimeState>) => {
      setMissionState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  return (
    <>
      <M05Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onSetPlaying={onSetPlaying}
        onRecordDataPoint={onRecordDataPoint}
        onSpecificHeatObservationChange={handleSpecificHeatObs}
        onThermalEquilibriumObservationChange={handleThermalEqObs}
        onPhaseChangeObservationChange={handlePhaseChangeObs}
        onHeatTransferObservationChange={handleHeatTransferObs}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M05MissionPanel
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
