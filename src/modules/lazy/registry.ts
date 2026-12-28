import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { ModuleId } from '../../types/simulation';
import type { LazyModuleEntryProps } from './types';

/**
 * 13 單元各自獨立 React.lazy 動態載入表：
 * 學生平板開啟 ?unit=M04 時，瀏覽器僅下載 M04 單一 chunk，完全不下載其餘 12 個單元。
 */
export const LAZY_MODULE_ENTRIES: Record<
  ModuleId,
  LazyExoticComponent<ComponentType<LazyModuleEntryProps>>
> = {
  M01: lazy(() => import('./M01Entry')),
  M02: lazy(() => import('./M02Entry')),
  M03: lazy(() => import('./M03Entry')),
  M04: lazy(() => import('./M04Entry')),
  M05: lazy(() => import('./M05Entry')),
  M06: lazy(() => import('./M06Entry')),
  M07: lazy(() => import('./M07Entry')),
  M08: lazy(() => import('./M08Entry')),
  M09: lazy(() => import('./M09Entry')),
  M10: lazy(() => import('./M10Entry')),
  M11: lazy(() => import('./M11Entry')),
  M12: lazy(() => import('./M12Entry')),
  M13: lazy(() => import('./M13Entry')),
};
