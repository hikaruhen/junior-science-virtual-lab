import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M09Module,
  type M09SubExperimentId,
} from '../M09_OrganicChemistry/M09Module';
import { MissionPanel as M09MissionPanel } from '../M09_OrganicChemistry/MissionPanel';
import {
  createInitialM09MissionState,
  type M09MissionRuntimeState,
  type M09UnknownPowderId,
} from '../M09_OrganicChemistry/m09Missions';
import type { DryDistillationObservation } from '../M09_OrganicChemistry/SubExpDryDistillation';
import type { EsterPolymerObservation } from '../M09_OrganicChemistry/SubExpEsterPolymers';
import type { SoapMicelleObservation } from '../M09_OrganicChemistry/SubExpSoapMicelle';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M09SubExperimentId[] = [
  'sub1_dry_distillation',
  'sub2_ester_polymers',
  'sub3_soap_detergent',
];

export default function M09Entry({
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
  const [activeSubExp, setActiveSubExp] = useState<M09SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M09MissionRuntimeState>(() =>
    createInitialM09MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM09MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
    onMicroLensSync?.({
      mode: activeSubExp === 'sub3_soap_detergent' ? 'brownian' : 'reaction',
      temperatureC: 25,
    });
  }, [activeSubExp, onSubExperimentChange, onMicroLensSync]);

  const handleDryObserved = useCallback(
    (obs: DryDistillationObservation) => {
      onMicroLensSync?.({
        mode: 'reaction',
        temperatureC: Math.round(obs.temperatureC),
      });
      const isHeatedFoil = obs.isFoilWrapped && obs.temperatureC >= 240;
    const isUnknownId =
      obs.sampleId === 'unknown_a' ||
      obs.sampleId === 'unknown_b' ||
      obs.sampleId === 'unknown_c';
    const litmusOnOrganic =
      isHeatedFoil && obs.litmusTested && obs.carbonized;

    setMissionState((prev) => {
      const nextLitmus = prev.t1LitmusVerifiedOnOrganic || litmusOnOrganic;
      const nextUnknowns =
        isHeatedFoil && isUnknownId && obs.classificationPassed
          ? Array.from(
              new Set<M09UnknownPowderId>([
                ...prev.t1CorrectUnknownIds,
                obs.sampleId as M09UnknownPowderId,
              ]),
            )
          : prev.t1CorrectUnknownIds;

      if (
        nextLitmus === prev.t1LitmusVerifiedOnOrganic &&
        nextUnknowns.length === prev.t1CorrectUnknownIds.length
      ) {
        return prev;
      }
      return {
        ...prev,
        t1LitmusVerifiedOnOrganic: nextLitmus,
        t1CorrectUnknownIds: nextUnknowns,
      };
    });
  }, [onMicroLensSync]);

  const handleEsterPolymerObserved = useCallback(
    (obs: EsterPolymerObservation) => {
      const nextMode =
        obs.activePanel === 'compounds'
          ? 'brownian'
          : obs.activePanel === 'polymers'
            ? 'thermal'
            : 'reaction';
      onMicroLensSync?.({
        mode: nextMode,
        ...(obs.synthesizedEsterId ? { temperatureC: 70 } : {}),
      });
      setMissionState((prev) => {
        const nextBanana =
          prev.t2BananaEsterSynthesized ||
          obs.synthesizedEsterId === 'pentyl_acetate';
        const nextChain =
          prev.t2ChainPolymerHeated || Boolean(obs.testedChainPolymer);
        const nextNetwork =
          prev.t2NetworkPolymerHeated || Boolean(obs.testedNetworkPolymer);
        if (
          nextBanana === prev.t2BananaEsterSynthesized &&
          nextChain === prev.t2ChainPolymerHeated &&
          nextNetwork === prev.t2NetworkPolymerHeated
        ) {
          return prev;
        }
        return {
          ...prev,
          t2BananaEsterSynthesized: nextBanana,
          t2ChainPolymerHeated: nextChain,
          t2NetworkPolymerHeated: nextNetwork,
        };
      });
    },
    [onMicroLensSync],
  );

  const handleSoapMicelleObserved = useCallback(
    (obs: SoapMicelleObservation) => {
      onMicroLensSync?.({
        mode:
          obs.surfactantConcentrationPct > 0 || obs.emulsified
            ? 'brownian'
            : 'reaction',
        temperatureC: Math.round(obs.temperatureC),
      });
      const cleanPct = Math.round(obs.oilRemovedRatio01 * 100);
      setMissionState((prev) => ({
        ...prev,
        t3SaponificationDone:
          prev.t3SaponificationDone || obs.saponificationComplete,
        t3SaltingOutDone: prev.t3SaltingOutDone || obs.soapPrecipitated,
        t3MicelleCleanDone:
          prev.t3MicelleCleanDone || obs.oilRemovedRatio01 >= 0.9,
        t3BestCleanPct: Math.max(prev.t3BestCleanPct, cleanPct),
      }));
    },
    [onMicroLensSync],
  );

  const handleUpdateMissionState = useCallback(
    (patch: Partial<M09MissionRuntimeState>) => {
      setMissionState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  return (
    <>
      <M09Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onDryDistillationObserved={handleDryObserved}
        onEsterPolymerObserved={handleEsterPolymerObserved}
        onSoapMicelleObserved={handleSoapMicelleObserved}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M09MissionPanel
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
