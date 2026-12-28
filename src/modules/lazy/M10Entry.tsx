import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M10Module,
  type M10SubExperimentId,
} from '../M10_ForcePressureBuoyancy/M10Module';
import { MissionPanel as M10MissionPanel } from '../M10_ForcePressureBuoyancy/MissionPanel';
import {
  createInitialM10MissionState,
  type M10MissionRuntimeState,
} from '../M10_ForcePressureBuoyancy/m10Missions';
import type { SubExpBuoyancyObservation } from '../M10_ForcePressureBuoyancy/SubExpBuoyancy';
import type { SubExpFrictionObservation } from '../M10_ForcePressureBuoyancy/SubExpFriction';
import type { SubExpHookeEquilibriumObservation } from '../M10_ForcePressureBuoyancy/SubExpHookeEquilibrium';
import type { SubExpPressureObservation } from '../M10_ForcePressureBuoyancy/SubExpPressure';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M10SubExperimentId[] = [
  'sub1_hooke_equilibrium',
  'sub2_friction',
  'sub3_pressure',
  'sub4_buoyancy',
];

export default function M10Entry({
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
  const [activeSubExp, setActiveSubExp] = useState<M10SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M10MissionRuntimeState>(() =>
    createInitialM10MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM10MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
  }, [activeSubExp, onSubExperimentChange]);

  const handleHookeObs = useCallback(
    (obs: SubExpHookeEquilibriumObservation) => {
      setMissionState((prev) => ({
        ...prev,
        hookeObs: obs,
        t1UnknownSpringKMeasured:
          obs.isUnknownSpring && obs.fittedSpringConstantGfPerCm !== null
            ? obs.fittedSpringConstantGfPerCm
            : prev.t1UnknownSpringKMeasured,
        t1TrueSpringK: obs.isUnknownSpring
          ? obs.trueSpringConstantGfPerCm
          : prev.t1TrueSpringK,
        t1TrueUnknownWeightGf:
          obs.loadSource === 'unknown_object'
            ? obs.trueUnknownWeightGf
            : prev.t1TrueUnknownWeightGf,
        t1UnknownObjectLoaded:
          prev.t1UnknownObjectLoaded ||
          (obs.isUnknownSpring && obs.loadSource === 'unknown_object'),
      }));
    },
    [],
  );

  const handleFrictionObs = useCallback((obs: SubExpFrictionObservation) => {
    setMissionState((prev) => ({
      ...prev,
      frictionObs: obs,
      t2WoodAreaInvarianceLatched:
        prev.t2WoodAreaInvarianceLatched || obs.hasVerifiedWoodAreaInvariance,
    }));
  }, []);

  const handlePressureObs = useCallback((obs: SubExpPressureObservation) => {
    setMissionState((prev) => ({ ...prev, pressureObs: obs }));
  }, []);

  const handleBuoyancyObs = useCallback((obs: SubExpBuoyancyObservation) => {
    setMissionState((prev) => ({
      ...prev,
      buoyancyObs: obs,
      t3SubmarineSuspendedLatched:
        prev.t3SubmarineSuspendedLatched || obs.submarineIsNeutrallySuspended,
    }));
  }, []);

  const handleUpdateMissionState = useCallback(
    (patch: Partial<M10MissionRuntimeState>) => {
      setMissionState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  return (
    <>
      <M10Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onHookeEquilibriumObservationChange={handleHookeObs}
        onFrictionObservationChange={handleFrictionObs}
        onPressureObservationChange={handlePressureObs}
        onBuoyancyObservationChange={handleBuoyancyObs}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M10MissionPanel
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
