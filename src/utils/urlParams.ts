import { MODULE_REGISTRY, type ModuleId, type SimulationMode } from '../types/simulation';

export interface ParsedLabUrlParams {
  /** 是否進入單一單元直連模式（帶有效 ?unit=MXX 時為 true，隱藏其他 12 個單元選單防分心） */
  isSoloMode: boolean;
  /** 初始模組 ID（預設 M01） */
  initialModuleId: ModuleId;
  /** 初始子實驗 1-based 編號（對應 ?sub=1..4，未指定為 null） */
  initialSubIndex: number | null;
  /** 初始模式（預設 explore） */
  initialMode: SimulationMode;
}

const VALID_MODULE_IDS = new Set<string>(MODULE_REGISTRY.map((entry) => entry.id));

/**
 * 解析網址查詢參數：
 * - `?unit=M04`：進入 M04 單一單元直連模式（學生平板防分心、只載入 M04 chunk）
 * - `&sub=2`：直接開啟該單元的第 2 個子實驗（1-based）
 * - `&mode=mission`：直接開啟過關任務模式
 */
export function parseLabUrlParams(search: string): ParsedLabUrlParams {
  const params = new URLSearchParams(search);
  const rawUnit = (params.get('unit') ?? '').trim().toUpperCase();
  const isValidUnit = VALID_MODULE_IDS.has(rawUnit);

  const rawSub = params.get('sub');
  let initialSubIndex: number | null = null;
  if (rawSub !== null) {
    const parsedSub = Number.parseInt(rawSub.trim(), 10);
    if (Number.isInteger(parsedSub) && parsedSub >= 1 && parsedSub <= 6) {
      initialSubIndex = parsedSub;
    }
  }

  const rawMode = (params.get('mode') ?? '').trim().toLowerCase();
  const initialMode: SimulationMode = rawMode === 'mission' ? 'mission' : 'explore';

  return {
    isSoloMode: isValidUnit,
    initialModuleId: isValidUnit ? (rawUnit as ModuleId) : 'M01',
    initialSubIndex,
    initialMode,
  };
}

export interface BuildShareUrlOptions {
  baseHref: string;
  moduleId: ModuleId;
  /** 若提供 1-based 子實驗索引，將加上 `&sub=N` */
  subIndex?: number | null;
  /** 若設為 mission，將加上 `&mode=mission` */
  mode?: SimulationMode;
}

/**
 * 產生乾淨的單一單元直連網址（相容 localhost、區域網路 --host 與 GitHub Pages）
 */
export function buildShareUnitUrl({
  baseHref,
  moduleId,
  subIndex = null,
  mode = 'explore',
}: BuildShareUrlOptions): string {
  const url = new URL(baseHref);
  url.search = '';
  url.hash = '';
  url.searchParams.set('unit', moduleId);
  if (subIndex !== null && Number.isInteger(subIndex) && subIndex >= 1) {
    url.searchParams.set('sub', String(subIndex));
  }
  if (mode === 'mission') {
    url.searchParams.set('mode', 'mission');
  }
  return url.toString();
}
