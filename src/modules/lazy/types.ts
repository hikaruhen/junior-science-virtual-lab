import type { ElectrolyteId, ParticleSimMode } from '../../engines/particleEngine';
import type {
  DataPoint,
  PlayIntentState,
  SimulationMode,
} from '../../types/simulation';

export interface MicroLensSyncPatch {
  mode?: ParticleSimMode;
  temperatureC?: number;
  electrolyteId?: ElectrolyteId;
  activationEnergy?: number;
}

export interface LazyModuleEntryProps {
  mode: SimulationMode;
  playIntent: PlayIntentState;
  resetCounter: number;
  /** 1-based 子實驗編號（來自網址 ?sub=N，未指定為 null） */
  initialSubIndex: number | null;
  activeMissionId: string | null;
  completedMissionIds: string[];
  onSelectMission: (missionId: string) => void;
  onMissionPassed: (missionId: string) => void;
  onRecordDataPoint: (point: DataPoint) => void;
  /** 當子實驗切換時回報 1-based 索引與 ID，供分享網址與微觀同步使用 */
  onSubExperimentChange?: (subIndex: number, subId: string) => void;
  /** 選用：同步微觀放大鏡參數（如 M08 離子/反應切換） */
  onMicroLensSync?: (patch: MicroLensSyncPatch) => void;
  /** 選用：由子模組主動操作（點火、投料、開燈）請求啟動或暫停全域播放 */
  onSetPlaying?: (playing: boolean) => void;
  /** 過關任務抽屜掛載容器；開啟任務抽屜時透過 createPortal 渲染 MissionPanel */
  missionDrawerHost: HTMLElement | null;
}

/**
 * 將 1-based 子實驗編號安全對應至合法子實驗 ID（越界時回退至第一個）
 */
export function pickInitialSubExperiment<T extends string>(
  orderedIds: readonly T[],
  initialSubIndex: number | null,
): T {
  if (
    initialSubIndex !== null &&
    Number.isInteger(initialSubIndex) &&
    initialSubIndex >= 1 &&
    initialSubIndex <= orderedIds.length
  ) {
    return orderedIds[initialSubIndex - 1];
  }
  return orderedIds[0];
}
