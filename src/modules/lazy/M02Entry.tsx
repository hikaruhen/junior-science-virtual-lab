import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M02Module,
  type M02SubExperimentId,
} from '../M02_AqueousMicroParticles/M02Module';
import { MissionPanel as M02MissionPanel } from '../M02_AqueousMicroParticles/MissionPanel';
import {
  createInitialM02MissionState,
  isValidKno3CoolingSnapshot,
  type M02MissionRuntimeState,
} from '../M02_AqueousMicroParticles/m02Missions';
import type { SubExpGasCollectionObservation } from '../M02_AqueousMicroParticles/SubExpGasCollection';
import type { SubExpSeparationObservation } from '../M02_AqueousMicroParticles/SubExpSeparation';
import type { SubExpSolubilityObservation } from '../M02_AqueousMicroParticles/SubExpSolubilityLab';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M02SubExperimentId[] = [
  'sub1_gas_collection',
  'sub2_separation',
  'sub3_solubility',
];

export default function M02Entry({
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
  const [activeSubExp, setActiveSubExp] = useState<M02SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M02MissionRuntimeState>(() =>
    createInitialM02MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM02MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
    onMicroLensSync?.({
      mode: activeSubExp === 'sub1_gas_collection' ? 'reaction' : 'dissolution',
      ...(activeSubExp !== 'sub3_solubility' ? { temperatureC: 25 } : {}),
    });
  }, [activeSubExp, onSubExperimentChange, onMicroLensSync]);

  const handleGasObservation = useCallback((obs: SubExpGasCollectionObservation) => {
    const o2Sealed = obs.gasType === 'O2' && obs.isApparatusSealed;
    const purgedAndCollected =
      obs.gasType === 'O2' &&
      obs.hasPurgedInitialAir &&
      obs.collectedTotalMl >= 20 &&
      obs.gasPurityRatio >= 0.75;
    const o2Reignited =
      obs.gasType === 'O2' && obs.lastTest?.outcome === 'reignited';
    const co2Cloudy =
      obs.gasType === 'CO2' && obs.lastTest?.outcome === 'turned_cloudy';

    if (!o2Sealed && !purgedAndCollected && !o2Reignited && !co2Cloudy) {
      return;
    }

    setMissionState((prev) => {
      const nextSealed = prev.o2Sealed || o2Sealed;
      const nextPurged = prev.o2PurgedAndCollected || purgedAndCollected;
      const nextO2 = prev.o2Reignited || o2Reignited;
      const nextCO2 = prev.co2Cloudy || co2Cloudy;
      if (
        nextSealed === prev.o2Sealed &&
        nextPurged === prev.o2PurgedAndCollected &&
        nextO2 === prev.o2Reignited &&
        nextCO2 === prev.co2Cloudy
      ) {
        return prev;
      }
      return {
        ...prev,
        o2Sealed: nextSealed,
        o2PurgedAndCollected: nextPurged,
        o2Reignited: nextO2,
        co2Cloudy: nextCO2,
      };
    });
  }, []);

  const handleSeparationObservation = useCallback(
    (obs: SubExpSeparationObservation) => {
      setMissionState((prev) => ({
        ...prev,
        separationObservation: obs,
      }));
    },
    [],
  );

  const handleSolubilityObservation = useCallback(
    (obs: SubExpSolubilityObservation) => {
      onMicroLensSync?.({
        mode: 'dissolution',
        temperatureC: Number(obs.temperatureC.toFixed(1)),
      });
      setMissionState((prev) => ({
        ...prev,
        solubilityObservation: obs,
        t4CoolingVerifiedSnapshot: isValidKno3CoolingSnapshot(obs.coolingVerified)
          ? obs.coolingVerified
          : prev.t4CoolingVerifiedSnapshot,
      }));
    },
    [onMicroLensSync],
  );

  const handleUpdateMissionState = useCallback(
    (patch: Partial<M02MissionRuntimeState>) => {
      setMissionState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  return (
    <>
      <M02Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onGasObservationChange={handleGasObservation}
        onSeparationObservationChange={handleSeparationObservation}
        onSolubilityObservationChange={handleSolubilityObservation}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M02MissionPanel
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
