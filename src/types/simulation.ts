/**
 * 國中理化虛擬實驗室共用型別與註冊表
 * 嚴格遵守：零 React / DOM 依賴，可直接由 Vitest 引擎測試載入。
 */

export type ModuleId =
  | 'M01'
  | 'M02'
  | 'M03'
  | 'M04'
  | 'M05'
  | 'M06'
  | 'M07'
  | 'M08'
  | 'M09'
  | 'M10'
  | 'M11'
  | 'M12'
  | 'M13';

export type GradeBandId = '8A' | '8B' | '9A';
export type GradeBandLabel = '八上' | '八下' | '九上';

export type SimulationMode = 'explore' | 'mission';
export type PlaybackSpeed = 0.25 | 0.5 | 1 | 2;

export const PLAYBACK_SPEED_OPTIONS: readonly PlaybackSpeed[] = [0.25, 0.5, 1, 2];

/**
 * 四層狀態分離架構：
 * 1. config: 實驗配置與初始參數
 * 2. progress: 模擬時間、步數、累積數據點與過關紀錄
 * 3. playIntent: 預設暫停或待命之播放意圖
 * 4. ephemeral: 拖曳、懸浮十字線與局部面板開關
 */
export interface SimulationConfigBase {
  subExperimentId: string;
  showMicroLens: boolean;
  showDataChart: boolean;
}

export interface PlayIntentState {
  /** 全站預設必須為 false（暫停待命），切換分頁或模式不可偷偷自動播放 */
  isPlaying: boolean;
  speed: PlaybackSpeed;
  stepCounter: number;
  resetCounter: number;
}

export interface SimulationProgressState<TPoint extends DataPoint = DataPoint> {
  elapsedTime: number;
  stepCount: number;
  dataPoints: TPoint[];
  completedMissionIds: string[];
  activeMissionId: string | null;
}

export interface EphemeralInteractionState {
  draggingTargetId: string | null;
  hoverCoordinate: { x: number; y: number; label?: string } | null;
  openPanelId: string | null;
  microLensAnchor: { x: number; y: number };
}

export interface FourLayerSimulationState<
  TConfig = SimulationConfigBase,
  TPoint extends DataPoint = DataPoint,
  TProgress extends SimulationProgressState<TPoint> = SimulationProgressState<TPoint>,
  TEphemeral extends EphemeralInteractionState = EphemeralInteractionState,
> {
  config: TConfig;
  progress: TProgress;
  playIntent: PlayIntentState;
  ephemeral: TEphemeral;
}

export function createDefaultPlayIntentState(speed: PlaybackSpeed = 1): PlayIntentState {
  return {
    isPlaying: false,
    speed,
    stepCounter: 0,
    resetCounter: 0,
  };
}

export function createDefaultProgressState<TPoint extends DataPoint = DataPoint>(
  activeMissionId: string | null = null,
): SimulationProgressState<TPoint> {
  return {
    elapsedTime: 0,
    stepCount: 0,
    dataPoints: [],
    completedMissionIds: [],
    activeMissionId,
  };
}

export function createDefaultEphemeralState(): EphemeralInteractionState {
  return {
    draggingTargetId: null,
    hoverCoordinate: null,
    openPanelId: null,
    microLensAnchor: { x: 0.5, y: 0.5 },
  };
}

/**
 * 五種物理狀態型別：
 * - value: 可觀察數值（含有效零值 0，絕不以 '—' 冒充）
 * - paused_condition: 條件不足而暫停
 * - invalid: 物理不成立
 * - unmodeled: 未建模（必顯示 '—' 與簡短原因，絕不用 0 冒充）
 * - running: 進行中／自動示範
 */
export type PhysicalStateKind =
  | 'value'
  | 'paused_condition'
  | 'invalid'
  | 'unmodeled'
  | 'running';

export type PhysicalState<T = number> =
  | {
      kind: 'value';
      value: T;
      unit?: string;
      precision?: number;
      label?: string;
    }
  | {
      kind: 'paused_condition';
      reason: string;
      unit?: string;
      label?: string;
    }
  | {
      kind: 'invalid';
      reason: string;
      unit?: string;
      label?: string;
    }
  | {
      kind: 'unmodeled';
      display: '—';
      reason: string;
      unit?: string;
      label?: string;
    }
  | {
      kind: 'running';
      statusLabel: string;
      previewValue?: T;
      unit?: string;
      precision?: number;
      label?: string;
    };

export interface FormattedPhysicalState {
  kind: PhysicalStateKind;
  text: string;
  reason?: string;
  unit?: string;
}

export function physicalValue<T = number>(
  value: T,
  options?: { unit?: string; precision?: number; label?: string },
): Extract<PhysicalState<T>, { kind: 'value' }> {
  return {
    kind: 'value',
    value,
    unit: options?.unit,
    precision: options?.precision,
    label: options?.label,
  };
}

export function physicalPausedCondition(
  reason: string,
  options?: { unit?: string; label?: string },
): Extract<PhysicalState<never>, { kind: 'paused_condition' }> {
  return {
    kind: 'paused_condition',
    reason: reason.trim() || '實驗條件尚未齊全',
    unit: options?.unit,
    label: options?.label,
  };
}

export function physicalInvalid(
  reason: string,
  options?: { unit?: string; label?: string },
): Extract<PhysicalState<never>, { kind: 'invalid' }> {
  return {
    kind: 'invalid',
    reason: reason.trim() || '物理條件不成立',
    unit: options?.unit,
    label: options?.label,
  };
}

export function physicalUnmodeled(
  reason: string,
  options?: { unit?: string; label?: string },
): Extract<PhysicalState<never>, { kind: 'unmodeled' }> {
  return {
    kind: 'unmodeled',
    display: '—',
    reason: reason.trim() || '此效應未納入本模型',
    unit: options?.unit,
    label: options?.label,
  };
}

export function physicalRunning<T = number>(
  statusLabel: string,
  options?: { previewValue?: T; unit?: string; precision?: number; label?: string },
): Extract<PhysicalState<T>, { kind: 'running' }> {
  return {
    kind: 'running',
    statusLabel: statusLabel.trim() || '模擬進行中',
    previewValue: options?.previewValue,
    unit: options?.unit,
    precision: options?.precision,
    label: options?.label,
  };
}

function formatNumericValue(value: number, precision?: number): string {
  const normalized = Object.is(value, -0) || Math.abs(value) === 0 ? 0 : value;
  if (precision !== undefined) {
    const fixed = normalized.toFixed(precision);
    return fixed === '-0' || fixed === `-0.${'0'.repeat(precision)}`
      ? (0).toFixed(precision)
      : fixed;
  }
  return String(normalized);
}

export function formatPhysicalState(state: PhysicalState<number>): FormattedPhysicalState {
  switch (state.kind) {
    case 'value': {
      const numericText = formatNumericValue(state.value, state.precision);
      return {
        kind: 'value',
        text: state.unit ? `${numericText} ${state.unit}` : numericText,
        unit: state.unit,
      };
    }
    case 'paused_condition':
      return {
        kind: 'paused_condition',
        text: '暫停待命',
        reason: state.reason,
        unit: state.unit,
      };
    case 'invalid':
      return {
        kind: 'invalid',
        text: '物理不成立',
        reason: state.reason,
        unit: state.unit,
      };
    case 'unmodeled':
      return {
        kind: 'unmodeled',
        text: '—',
        reason: state.reason,
        unit: state.unit,
      };
    case 'running': {
      if (state.previewValue !== undefined) {
        const numericText = formatNumericValue(state.previewValue, state.precision);
        return {
          kind: 'running',
          text: state.unit ? `${numericText} ${state.unit}` : numericText,
          reason: state.statusLabel,
          unit: state.unit,
        };
      }
      return {
        kind: 'running',
        text: state.statusLabel,
        unit: state.unit,
      };
    }
  }
}

/**
 * 數據點與過關任務介面
 */
export type DataPointValue = number | PhysicalState<number>;

export interface DataPoint {
  id: string;
  t: number;
  series: Record<string, DataPointValue>;
  note?: string;
}

export interface MissionCheckResult {
  passed: boolean;
  feedback: string;
  hint?: string;
  scoreRatio?: number;
}

export interface MissionDefinition<TState = unknown> {
  id: string;
  moduleId: ModuleId;
  order: number;
  title: string;
  prompt: string;
  targetSummary: string;
  hints: string[];
  evaluate?: (state: TState) => MissionCheckResult;
}

/**
 * M01–M13 模組註冊表與年級分群
 */
export type ModuleImplementationStatus = 'planned' | 'in_progress' | 'ready';

export interface GradeBandDefinition {
  id: GradeBandId;
  label: GradeBandLabel;
  fullLabel: string;
  rangeLabel: string;
  moduleIds: readonly ModuleId[];
}

export interface ModuleMissionPreview {
  id: string;
  title: string;
  prompt: string;
}

export interface ModuleRegistryEntry {
  id: ModuleId;
  code: string;
  gradeBand: GradeBandId;
  gradeLabel: GradeBandLabel;
  title: string;
  shortTitle: string;
  summary: string;
  macroSlotTitle: string;
  macroSlotSummary: string;
  microSlotTitle: string;
  microSlotSummary: string;
  dataSlotTitle: string;
  dataSlotSummary: string;
  sharedInstruments: readonly string[];
  canvasTheme: 'light' | 'dark-exception';
  canvasThemeNote?: string;
  status: ModuleImplementationStatus;
  missionPreviews: readonly ModuleMissionPreview[];
}

export const GRADE_BANDS: readonly GradeBandDefinition[] = [
  {
    id: '8A',
    label: '八上',
    fullLabel: '八年級上學期',
    rangeLabel: 'M01–M06',
    moduleIds: ['M01', 'M02', 'M03', 'M04', 'M05', 'M06'],
  },
  {
    id: '8B',
    label: '八下',
    fullLabel: '八年級下學期',
    rangeLabel: 'M07–M10',
    moduleIds: ['M07', 'M08', 'M09', 'M10'],
  },
  {
    id: '9A',
    label: '九上',
    fullLabel: '九年級上學期',
    rangeLabel: 'M11–M13',
    moduleIds: ['M11', 'M12', 'M13'],
  },
] as const;

export const MODULE_REGISTRY: readonly ModuleRegistryEntry[] = [
  {
    id: 'M01',
    code: 'M01_MeasurementDensity',
    gradeBand: '8A',
    gradeLabel: '八上',
    title: '基礎測量與密度實驗室',
    shortTitle: '測量與密度',
    summary: '刻度估計值、上皿天平歸零與排水法測定物質密度。',
    macroSlotTitle: '直尺、量筒與上皿天平操作台',
    macroSlotSummary: '拖曳物體量測長度、調校歸零螺絲與騎碼，並執行排水法測體積。',
    microSlotTitle: '單位體積質量微觀對照',
    microSlotSummary: '對照不同材質在相同體積下的粒子堆積密度差異。',
    dataSlotTitle: '質量—體積關係圖 (M-V) 與數據表',
    dataSlotSummary: '即時記錄多組 (V, M) 數據點並觀察斜率與水密度線對照。',
    sharedInstruments: ['直尺', '上皿天平', '數據表', '即時折線圖'],
    canvasTheme: 'light',
    status: 'ready',
    missionPreviews: [
      { id: 'M01-T1', title: '刻度與估計值判讀', prompt: '切換最小刻度並正確讀取含估計位數之長度與液面體積。' },
      { id: 'M01-T2', title: '未知金屬塊鑑別', prompt: '透過質量與排水體積計算密度並推論未知金屬材質。' },
      { id: 'M01-T3', title: '浮體排水體積測定', prompt: '利用壓入細針或重錘法測得漂浮木塊之體積與密度。' },
    ],
  },
  {
    id: 'M02',
    code: 'M02_AqueousMicroParticles',
    gradeBand: '8A',
    gradeLabel: '八上',
    title: '物質的世界、水溶液與微觀粒子',
    shortTitle: '物質與水溶液',
    summary: '混合物分離、重量百分濃度、飽和溶解度曲線與氣體排水集氣。',
    macroSlotTitle: '分離裝置、配製燒杯與集氣實驗台',
    macroSlotSummary: '執行溶解、過濾與蒸發結晶，觀察氧氣與二氧化碳排水集氣與檢驗。',
    microSlotTitle: '溶質擴散與飽和動態平衡放大鏡',
    microSlotSummary: '觀察三態粒子熱運動、溶質分散與飽和析出平衡。',
    dataSlotTitle: '溶解度曲線與濃度變化表',
    dataSlotSummary: '記錄溫度與最大溶解度關係，判讀未飽和與過飽和區間。',
    sharedInstruments: ['溫度計', '上皿天平', '微觀放大鏡', '即時折線圖'],
    canvasTheme: 'light',
    status: 'ready',
    missionPreviews: [
      { id: 'M02-T1', title: '製氧液封組裝與氣體鑑別', prompt: '完成雙氧水製氧液封組裝與排水集氣操作，並以線香與澄清石灰水鑑別未知氣體 O₂ 與 CO₂。' },
      { id: 'M02-T2', title: '規範過濾與蒸發結晶分離', prompt: '完成濾紙對摺撕角潤濕、漏斗靠杯壁、玻棒靠三層濾紙引流，並鋪陶瓷纖維網加熱結晶與燈帽熄火。' },
      { id: 'M02-T3', title: '20% 定濃度食鹽水配製', prompt: '配製一杯重量百分濃度精準為 20%、總重 150 g 的食鹽水溶液。' },
      { id: 'M02-T4', title: '硝酸鉀降溫結晶預測與驗證', prompt: '將 80°C 飽和硝酸鉀溶液降溫至 20°C，預測並驗證析出結晶克數。' },
    ],
  },
  {
    id: 'M03',
    code: 'M03_WavesOscilloscope',
    gradeBand: '8A',
    gradeLabel: '八上',
    title: '波動與示波器工作站',
    shortTitle: '波動與聲音',
    summary: '橫波與縱波傳遞、波速頻率波長關係、回聲測距與示波器波形分析。',
    macroSlotTitle: '波動傳播平台與雙軌示波器螢幕',
    macroSlotSummary: '調整頻率、振幅與張力，進行音叉響度／音調測試與回聲延遲量測。',
    microSlotTitle: '介質質點原地振動放大視窗',
    microSlotSummary: '追蹤個別介質點隨時間僅作原地往復振動、不隨波前進。',
    dataSlotTitle: '波形週期量測與頻率分析圖',
    dataSlotSummary: '即時對比高低音與大小聲波形，量測波峰週期與波長。',
    sharedInstruments: ['直尺', '碼錶', '示波器', '即時折線圖'],
    canvasTheme: 'dark-exception',
    canvasThemeNote: '示波器螢幕依實物特性採深色高對比底色',
    status: 'ready',
    missionPreviews: [
      { id: 'M03-T1', title: '示波器響度與音調調整', prompt: '依示波器調整出響度變大但音調（頻率）不變的新波形對照。' },
      { id: 'M03-T2', title: '固定波速與波長減半', prompt: '維持繩張力（波速）不變，調整振動頻率使波長恰好縮短為原本的一半。' },
      { id: 'M03-T3', title: '氣溫音速與回聲測距', prompt: '在指定氣溫下依回聲往返時間推算出目標障礙物距離。' },
    ],
  },
  {
    id: 'M04',
    code: 'M04_GeometricOptics',
    gradeBand: '8A',
    gradeLabel: '八上',
    title: '幾何光學、色散與光學桌',
    shortTitle: '幾何光學',
    summary: '光的反射與折射、三稜鏡色散、凸透鏡與凹透鏡成像與視力矯正。',
    macroSlotTitle: '暗房光學雷射桌與透鏡軌道',
    macroSlotSummary: '拖曳雷射光束與透鏡位置，觀察三條特殊光線交會與實／虛像成像。',
    microSlotTitle: '波前與介面折射偏折視角',
    microSlotSummary: '觀察光進入不同介質時波速改變造成的偏折方向。',
    dataSlotTitle: '物距—像距關係與放大率記錄',
    dataSlotSummary: '記錄多組物距與像距數值，驗證成像性質轉換區間。',
    sharedInstruments: ['量角器', '直尺', '數據表', '即時折線圖'],
    canvasTheme: 'dark-exception',
    canvasThemeNote: '光學暗房桌面依實驗需求採深色底色以突顯光跡',
    status: 'ready',
    missionPreviews: [
      { id: 'M04-T1', title: '全反射與臨界角驗證', prompt: '於玻璃射向空氣觸發全反射並驗證臨界角範圍（約 41.8°）。' },
      { id: 'M04-T2', title: '凸透鏡倒立放大 2 倍實像', prompt: '調整凸透鏡物距，形成倒立、放大約 2 倍的清晰實像。' },
      { id: 'M04-T3', title: '近視眼視力矯正鏡片配對', prompt: '為近視眼挑選正確矯正鏡片與焦距使焦點精準落回視網膜。' },
    ],
  },
  {
    id: 'M05',
    code: 'M05_HeatSpecificHeat',
    gradeBand: '8A',
    gradeLabel: '八上',
    title: '熱學、比熱與熱傳播實驗室',
    shortTitle: '熱與比熱',
    summary: '穩態加熱與比熱實驗、熱平衡計算、三態相變潛熱與傳導／對流／輻射。',
    macroSlotTitle: '雙杯加熱比較台與熱平衡量熱器',
    macroSlotSummary: '同步加熱等質量水與甘油或不同金屬，觀察溫度上升快慢與混合熱平衡。',
    microSlotTitle: '熱動能分布與相變斷鍵微觀視窗',
    microSlotSummary: '觀察升溫時分子動能增加與熔化／沸騰時溫度停滯的分子結構變化。',
    dataSlotTitle: '加熱時間—溫度曲線 (T-t)',
    dataSlotSummary: '繪製升溫斜率與相變平台，比較不同物質比熱大小。',
    sharedInstruments: ['溫度計', '碼錶', '上皿天平', '微觀放大鏡', '即時折線圖'],
    canvasTheme: 'light',
    status: 'ready',
    missionPreviews: [
      { id: 'M05-T1', title: '推算未知液體 X 比熱', prompt: '在等熱源下比較純水與未知液體 X 之升溫斜率比，推算其比熱。' },
      { id: 'M05-T2', title: '調配 45.0°C 絕熱平衡', prompt: '於絕熱理想杯調配冷水與熱水比例，使平衡末溫精準達到 45.0°C。' },
      { id: 'M05-T3', title: '潛熱微觀與熱傳播分類', prompt: '辨識 0°C 與 100°C 吸熱不升溫微觀原因，並分類傳導／對流／輻射情境。' },
    ],
  },
  {
    id: 'M06',
    code: 'M06_AtomicPeriodicTable',
    gradeBand: '8A',
    gradeLabel: '八上',
    title: '物質基本結構、原子與週期表',
    shortTitle: '原子與週期表',
    summary: '元素與化合物分類、原子次原子粒子組成、互動週期表族週期規律與分子模型。',
    macroSlotTitle: '原子建構盤、互動週期表與分子組裝台',
    macroSlotSummary: '增減質子、中子與電子建立原子核與電子層，並組合常見分子模型。',
    microSlotTitle: '電子層排列與同族價電子對比',
    microSlotSummary: '顯示各層電子分布及同族元素最外層電子數之規律性。',
    dataSlotTitle: '原子序、質量數與電性統計表',
    dataSlotSummary: '即時核對原子序、質量數、淨電荷與金屬／非金屬屬性。',
    sharedInstruments: ['數據表', '微觀放大鏡'],
    canvasTheme: 'light',
    status: 'ready',
    missionPreviews: [
      { id: 'M06-T1', title: '元素實測與石墨特例分類', prompt: '實測銅、硫粉與石墨的導電性及敲擊延展性並正確分類（辨識石墨非金屬導電特例）。' },
      { id: 'M06-T2', title: '離子建構與同位素比對', prompt: '建構出正確的 Mg²⁺（12 質子、12 中子、10 電子）或 Cl⁻ 離子，並建立同位素比對快照。' },
      { id: 'M06-T3', title: '鹼金屬歸位與 H₂O 組裝', prompt: '依價電子數與水中反應劇烈度將未知元素歸位到第 1 族，並組裝出正確的水分子 H₂O 模型。' },
    ],
  },
  {
    id: 'M07',
    code: 'M07_ChemicalReactions',
    gradeBand: '8B',
    gradeLabel: '八下',
    title: '化學反應、質量守恆與氧化還原',
    shortTitle: '化學反應與計量',
    summary: '密閉與開放系統質量守恆、化學反應式係數平衡、限量試劑與金屬活性氧化還原。',
    macroSlotTitle: '天平反應容器組與高溫氧化還原爐',
    macroSlotSummary: '切換密閉瓶與開放瓶比較反應前後質量，測試金屬燃燒與碳還原反應。',
    microSlotTitle: '原子重組與未消耗剩餘粒子視窗',
    microSlotSummary: '驗證反應前後原子種類與總數完全不變，辨識限量與過量試劑。',
    dataSlotTitle: '反應前後質量記錄與莫耳數條圖',
    dataSlotSummary: '對比各反應物與產物之莫耳數比例變化。',
    sharedInstruments: ['上皿天平', '微觀放大鏡', '數據表'],
    canvasTheme: 'light',
    status: 'ready',
    missionPreviews: [
      { id: 'M07-T1', title: '密閉產氣與質量守恆驗證', prompt: '於子實驗 1 選用小蘇打粉＋稀鹽酸與密閉容器，分別記錄反應前與反應完成後的總質量。' },
      { id: 'M07-T2', title: '化學反應式最簡係數平衡', prompt: '於子實驗 2 獨立平衡至少 2 道典型化學反應式（如生成水、甲烷燃燒等）達最簡整數比。' },
      { id: 'M07-T3', title: '燃燒活性與氧化還原排序', prompt: '於子實驗 3 比較金屬燃燒並觀察 Mg＋CO₂ 與 C＋CuO 還原反應，排出 Mg、C、Zn、Cu 對氧活性順序。' },
    ],
  },
  {
    id: 'M08',
    code: 'M08_ReactionRateEquilibrium',
    gradeBand: '8B',
    gradeLabel: '八下',
    title: '電解質、酸鹼鹽、反應速率與化學平衡',
    shortTitle: '酸鹼與反應平衡',
    summary: '電解質導電、酸鹼滴定與 pH 變化、碰撞學說控制變因與可逆反應動態平衡。',
    macroSlotTitle: '滴定架、導電測試槽與雙向平衡系統',
    macroSlotSummary: '操控濃度、溫度與催化劑觀察氣體生成速率，並調整滴定體積與溫度擾動。',
    microSlotTitle: '離子解離與有效碰撞活化能放大鏡',
    microSlotSummary: '觀察離子自由移動導電及分子超越低限能形成有效碰撞之頻率。',
    dataSlotTitle: 'pH 滴定曲線與反應速率曲線',
    dataSlotSummary: '即時繪製酸鹼中和當量點曲線與正逆反應速率變化。',
    sharedInstruments: ['溫度計', '碼錶', '微觀放大鏡', '即時折線圖'],
    canvasTheme: 'light',
    status: 'ready',
    missionPreviews: [
      {
        id: 'M08-T1',
        title: '5 杯未知液導電與酸鹼鑑別',
        prompt: '透過導電測試與石蕊試紙將 5 杯未知水溶液正確分類為酸性／鹼性／中性電解質或非電解質。',
      },
      {
        id: 'M08-T2',
        title: '硫代硫酸鈉 1/t 溫度速率曲線',
        prompt: '完成至少 3 組不同溫度採點，並由 1/t 圖歸納溫度越高反應速率越快。',
      },
      {
        id: 'M08-T3',
        title: '鉻酸鹽可逆平衡與移動方向',
        prompt: '透過加酸或加鹼使鉻酸鹽平衡體系轉為橘紅色（Cr₂O₇²⁻ 佔優），並選出平衡移動方向。',
      },
    ],
  },
  {
    id: 'M09',
    code: 'M09_OrganicChemistry',
    gradeBand: '8B',
    gradeLabel: '八下',
    title: '有機化學、聚合物與生活清潔劑',
    shortTitle: '有機與清潔劑',
    summary: '竹筷乾餾、常見有機物官能基比較、酯化反應合成與肥皂親油／親水去污機制。',
    macroSlotTitle: '乾餾加熱管、酯化反應槽與油水乳化實驗台',
    macroSlotSummary: '觀察乾餾氣液固產物、調配有機酸與醇類進行酯化，測試肥皂清洗油污效果。',
    microSlotTitle: '肥皂分子親油端與親水端包覆微觀動畫',
    microSlotSummary: '觀察清潔劑分子如何嵌入油滴並分散懸浮於水中。',
    dataSlotTitle: '反應產物性質檢核與官能基分類表',
    dataSlotSummary: '記錄燃燒產物、氣味辨識與酸鹼性檢驗結果。',
    sharedInstruments: ['溫度計', '微觀放大鏡', '數據表'],
    canvasTheme: 'light',
    status: 'ready',
    missionPreviews: [
      {
        id: 'M09-T1',
        title: '乾餾產物檢測與未知粉末鑑別',
        prompt: '透過鋁箔包覆乾餾產物檢測（焦黑炭渣與石蕊變紅），判斷 3 種未知白色粉末何者為有機化合物。',
      },
      {
        id: 'M09-T2',
        title: '香蕉油酯化合成與聚合物比較',
        prompt: '挑選戊醇與乙酸加入濃硫酸水浴合成香蕉香味酯類，並區分鏈狀熱塑性與網狀熱固性聚合物受熱表現。',
      },
      {
        id: 'M09-T3',
        title: '肥皂皂化鹽析與微胞去污',
        prompt: '完成油脂皂化與飽和食鹽水鹽析分離，並調高清潔劑濃度使布面油滴乳化去污率達 90% 以上。',
      },
    ],
  },
  {
    id: 'M10',
    code: 'M10_ForcePressureBuoyancy',
    gradeBand: '8B',
    gradeLabel: '八下',
    title: '力學、平衡、摩擦力與流體壓力',
    shortTitle: '力、摩擦與浮力',
    summary: '虎克定律彈簧伸長、兩力平衡、最大靜摩擦與動摩擦、液體壓力與阿基米德浮力。',
    macroSlotTitle: '彈簧拉伸架、摩擦水平木板與液體浮力槽',
    macroSlotSummary: '施力拉動木塊測量摩擦力轉折，並將物體浸入不同密度液體量測浮力與視重。',
    microSlotTitle: '接觸面凹凸咬合與流體壓力微觀示意',
    microSlotSummary: '比較靜止咬合與滑動摩擦差異，及液柱深度造成的四面壓力。',
    dataSlotTitle: '力—伸長量與深度—壓力線性圖',
    dataSlotSummary: '驗證外力與彈簧伸長量正比關係及浮力與排開液重之等量性。',
    sharedInstruments: ['彈簧秤', '直尺', '數據表', '即時折線圖'],
    canvasTheme: 'light',
    status: 'ready',
    missionPreviews: [
      { id: 'M10-T1', title: '測定未知彈簧 k 並反推掛物重', prompt: '利用未知彈簧伸長量回歸求出彈性常數 k，並反推未知掛物重量。' },
      { id: 'M10-T2', title: '驗證木板摩擦力與接觸面積無關', prompt: '於相同正向力下記錄寬面與窄面木板數據，驗證面積不影響最大靜摩擦力。' },
      { id: 'M10-T3', title: '潛水艇排水配重達成水中懸浮', prompt: '調整潛水艇壓載水量或液體密度，使 B = W 剛好懸浮在水中央。' },
    ],
  },
  {
    id: 'M11',
    code: 'M11_LinearMotionKinematics',
    gradeBand: '9A',
    gradeLabel: '九上',
    title: '直線運動與運動學圖表實驗室',
    shortTitle: '直線運動學',
    summary: '路徑長與折返位移、打點計時器紙帶分析、等加速度運動及 x-t / v-t / a-t 三圖連動。',
    macroSlotTitle: '直線運動軌道、折返座標軸與打點計時器',
    macroSlotSummary: '控制小車初速與加速度，即時打出紙帶點距並支援自由落體與雙車追趕。',
    microSlotTitle: '紙帶時距放大與閃光攝影頻閃軌跡',
    microSlotSummary: '量測相鄰紙帶點距換算瞬時速度與相鄰點距差加速度。',
    dataSlotTitle: 'x-t / v-t / a-t 時間軸三圖垂直連動',
    dataSlotSummary: '同步檢視位置切線斜率與 v-t 圖下面積對應位移。',
    sharedInstruments: ['直尺', '碼錶', '運動學三圖連動', '數據表'],
    canvasTheme: 'light',
    status: 'ready',
    missionPreviews: [
      { id: 'M11-T1', title: '折返位移與路徑長挑戰', prompt: '於子實驗 1 規劃折返移動，使總路徑長為 16 m 但淨位移為 -4 m。' },
      { id: 'M11-T2', title: '打點紙帶反推加速度', prompt: '於子實驗 2 量測或分析等加速度打點紙帶，利用 Δx = aT² 推算加速度 a。' },
      { id: 'M11-T3', title: '三圖連動折返時刻校準', prompt: '於子實驗 3 調整 v₀ > 0 與 a < 0 使小車於 t = 4.0 s 折返，並開啟切線斜率或圖下面積檢視。' },
    ],
  },
  {
    id: 'M12',
    code: 'M12_NewtonsLaws',
    gradeBand: '9A',
    gradeLabel: '九上',
    title: '牛頓三大運動定律工作站',
    shortTitle: '牛頓運動定律',
    summary: '慣性現象、滑車—砝碼耦合系統驗證 F=ma、電梯視重變化與雙體作用力反作用力。',
    macroSlotTitle: '氣墊滑車耦合軌道、慣性實驗台與電梯視重艙',
    macroSlotSummary: '自由切換桌車質量與懸掛砝碼質量，動態繪製隔離體受力箭頭 (FBD)。',
    microSlotTitle: '隔離體受力向量分解放大圖',
    microSlotSummary: '逐一拆解重力、正向力、繩張力與作用力／反作用力配對。',
    dataSlotTitle: '合力—加速度與質量倒數關係圖',
    dataSlotSummary: '同時檢驗 a 正比於 F 與 a 反比於總質量 (M+m) 的雙重驗證。',
    sharedInstruments: ['彈簧秤', '碼錶', '運動學三圖連動', '即時折線圖'],
    canvasTheme: 'light',
    status: 'ready',
    missionPreviews: [
      {
        id: 'M12-T1',
        title: '固定總質量驗證 a-F 正比',
        prompt: '於子實驗 2「固定系統總質量」模式下採集至少 3 組不同拉力數據點，驗證 a-F 通過原點直線關係（R² ≥ 0.99）。',
      },
      {
        id: 'M12-T2',
        title: '電梯減重視重調校',
        prompt: '於子實驗 3 設定 60 kg 乘客之電梯加速度，使體重計讀數精準為 48.0 kgw（±0.5 kgw）。',
      },
      {
        id: 'M12-T3',
        title: '冰面互推驗證作用力與加速度比',
        prompt: '於子實驗 4 冰面互推設定甲、乙質量比為 1:3 並執行互推，驗證受力比 1:1 且加速度比為 3:1。',
      },
    ],
  },
  {
    id: 'M13',
    code: 'M13_CircularMotionGravity',
    gradeBand: '9A',
    gradeLabel: '九上',
    title: '圓周運動與萬有引力模擬器',
    shortTitle: '圓周與萬有引力',
    summary: '等速率圓周運動切線速度與向心加速度、手搖橡皮塞實驗及萬有引力軌道模擬。',
    macroSlotTitle: '等速圓周旋轉台與太空行星軌道畫布',
    macroSlotSummary: '即時剪斷繩索觀察切線飛出，調整軌道速度觀察圓形、橢圓或脫離軌道。',
    microSlotTitle: '瞬間速度與向心合力正交箭頭視窗',
    microSlotSummary: '觀察速度向量永遠與向心加速度垂直、僅改變方向不改速率。',
    dataSlotTitle: '軌道半徑、週期與角速率分析圖',
    dataSlotSummary: '檢驗轉速加倍時向心力變為四倍之平方關係與軌道面積掃掠紀錄。',
    sharedInstruments: ['碼錶', '彈簧秤', '即時折線圖', '數據表'],
    canvasTheme: 'dark-exception',
    canvasThemeNote: '太空行星軌道畫布採深色宇宙底色，其餘面板維持高對比淺色',
    status: 'ready',
    missionPreviews: [
      { id: 'M13-T1', title: '剪斷細繩切線精準擊靶', prompt: '於合適切線點剪斷細繩，使飛出的小球精準沿切線擊中圓外靶心。' },
      { id: 'M13-T2', title: '4 倍砝碼穩定頻率變為 2 倍', prompt: '維持半徑不變並將砝碼增為 4 倍，驗證穩定頻率變為原本的 2 倍。' },
      { id: 'M13-T3', title: '穩定橢圓軌道與克卜勒面積掃描', prompt: '調整切線初速進入穩定橢圓軌道，並開啟等時面積掃描驗證克卜勒第二定律。' },
    ],
  },
] as const;

export function getModuleById(id: ModuleId): ModuleRegistryEntry {
  const found = MODULE_REGISTRY.find((entry) => entry.id === id);
  if (!found) {
    throw new Error(`Unknown module id: ${id}`);
  }
  return found;
}

export function getModulesByGradeBand(gradeBand: GradeBandId): ModuleRegistryEntry[] {
  return MODULE_REGISTRY.filter((entry) => entry.gradeBand === gradeBand);
}
