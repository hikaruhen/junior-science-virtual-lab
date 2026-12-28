import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  M03Module,
  type M03SubExperimentId,
} from '../M03_WavesOscilloscope/M03Module';
import { MissionPanel as M03MissionPanel } from '../M03_WavesOscilloscope/MissionPanel';
import {
  createInitialM03MissionState,
  type M03MissionRuntimeState,
} from '../M03_WavesOscilloscope/m03Missions';
import type { SubExpEchoRangingObservation } from '../M03_WavesOscilloscope/SubExpEchoRanging';
import type { SubExpOscilloscopeObservation } from '../M03_WavesOscilloscope/SubExpOscilloscopeAudio';
import type { SubExpTransverseLongitudinalObservation } from '../M03_WavesOscilloscope/SubExpTransverseLongitudinal';
import { pickInitialSubExperiment, type LazyModuleEntryProps } from './types';

const SUB_IDS: readonly M03SubExperimentId[] = [
  'sub1_transverse_longitudinal',
  'sub2_oscilloscope_audio',
  'sub3_echo_ranging',
  'sub4_air_column',
  'sub5_string_wave',
];

export default function M03Entry({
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
  const [activeSubExp, setActiveSubExp] = useState<M03SubExperimentId>(() =>
    pickInitialSubExperiment(SUB_IDS, initialSubIndex),
  );
  const [missionState, setMissionState] = useState<M03MissionRuntimeState>(() =>
    createInitialM03MissionState(),
  );
  const lastResetRef = useRef(resetCounter);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      setMissionState(createInitialM03MissionState());
    }
  }, [resetCounter]);

  useEffect(() => {
    const idx = SUB_IDS.indexOf(activeSubExp) + 1;
    onSubExperimentChange?.(idx > 0 ? idx : 1, activeSubExp);
  }, [activeSubExp, onSubExperimentChange]);

  const handleWaveObservation = useCallback(
    (obs: SubExpTransverseLongitudinalObservation) => {
      setMissionState((prev) => ({ ...prev, waveObservation: obs }));
    },
    [],
  );

  const handleOscObservation = useCallback(
    (obs: SubExpOscilloscopeObservation) => {
      setMissionState((prev) => ({
        ...prev,
        oscObservation: obs,
        t1Baseline: prev.t1Baseline ?? {
          frequencyHz: obs.frequencyHz,
          amplitudeNormalized: obs.amplitudeNormalized,
          waveform: obs.waveform,
        },
      }));
    },
    [],
  );

  const handleEchoObservation = useCallback(
    (obs: SubExpEchoRangingObservation) => {
      setMissionState((prev) => ({ ...prev, echoObservation: obs }));
    },
    [],
  );

  const handleUpdateMissionState = useCallback(
    (patch: Partial<M03MissionRuntimeState>) => {
      setMissionState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  return (
    <>
      <M03Module
        activeSubExperiment={activeSubExp}
        onSubExperimentChange={setActiveSubExp}
        mode={mode}
        playIntent={playIntent}
        resetCounter={resetCounter}
        onRecordDataPoint={onRecordDataPoint}
        onWaveObservationChange={handleWaveObservation}
        onOscilloscopeObservationChange={handleOscObservation}
        onEchoObservationChange={handleEchoObservation}
      />
      {missionDrawerHost
        ? createPortal(
            <div className="vlab-drawer-mission">
              <M03MissionPanel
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
