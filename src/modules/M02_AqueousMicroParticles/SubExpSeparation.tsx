import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { DataPoint } from '../../types/simulation';
import {
  createInitialEvaporationRigState,
  createInitialFilterPaperState,
  createInitialFiltrationRigState,
  createInitialSeparationState,
  dissolveSeparationMixture,
  evaluateFiltrationPourStep,
  evaluateSeparationProtocolCompliance,
  filterSeparationMixture,
  heatSeparationEvaporate,
  verifySeparationMassConservation,
  type EvaporationRigState,
  type FilterPaperState,
  type FiltrationRigState,
  type SeparationProtocolCompliance,
  type SeparationStage,
  type SeparationState,
} from './m02Engine';

export interface SubExpSeparationObservation {
  stage: SeparationStage;
  recoveredSaltG: number;
  recoveredSandG: number;
  isMassConserved: boolean;
  protocolCompliance: SeparationProtocolCompliance;
}

export interface SubExpSeparationProps {
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpSeparationObservation) => void;
}

type WorkbenchStation = 'dissolve' | 'fold_paper' | 'filter' | 'evaporate';
type DragItemId =
  | 'cylinder'
  | 'stir_rod'
  | 'fold_right'
  | 'fold_top'
  | 'tear_corner'
  | 'open_cone'
  | 'cone_to_funnel'
  | 'dropper'
  | 'stand'
  | 'funnel_rig'
  | 'recv_beaker'
  | 'filter_rod'
  | 'pour_beaker'
  | 'tripod'
  | 'gauze'
  | 'dish'
  | 'filtrate_beaker'
  | 'igniter'
  | 'lamp_cap';

interface DragSession {
  item: DragItemId;
  startX: number;
  startY: number;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
}

const STATIONS: readonly { id: WorkbenchStation; num: string; label: string }[] = [
  { id: 'dissolve', num: '1', label: '溶解攪拌' },
  { id: 'fold_paper', num: '2', label: '濾紙摺疊撕角' },
  { id: 'filter', num: '3', label: '過濾架與引流' },
  { id: 'evaporate', num: '4', label: '加熱蒸發結晶' },
] as const;

const SVG_W = 680;
const SVG_H = 310;

export function SubExpSeparation({
  onRecordDataPoint,
  onObservationChange,
}: SubExpSeparationProps) {
  const [station, setStation] = useState<WorkbenchStation>('dissolve');
  const [showHints, setShowHints] = useState<boolean>(true);
  const [showTeacherDrawer, setShowTeacherDrawer] = useState<boolean>(false);

  const [initialSaltG, setInitialSaltG] = useState<number>(10);
  const [initialSandG, setInitialSandG] = useState<number>(10);
  const [waterToAddG, setWaterToAddG] = useState<number>(50);

  const [separationState, setSeparationState] = useState<SeparationState>(() =>
    createInitialSeparationState({ saltMassG: 10, sandMassG: 10, temperatureC: 25 }),
  );

  // 階段 1：倒水與攪拌互動狀態
  const [waterPouredInStation1, setWaterPouredInStation1] = useState<boolean>(false);
  const [stirProgress, setStirProgress] = useState<number>(0);

  // 階段 2：濾紙摺疊、撕角、打開與潤濕狀態
  const [paperState, setPaperState] = useState<FilterPaperState>(createInitialFilterPaperState);
  const [foldPreviewRatio, setFoldPreviewRatio] = useState<number>(0);
  const [wettingSplash, setWettingSplash] = useState<boolean>(false);

  // 階段 3：過濾架組裝與傾倒引流狀態
  const [rigState, setRigState] = useState<FiltrationRigState>(createInitialFiltrationRigState);
  const [activePourRate, setActivePourRate] = useState<'idle' | 'slow' | 'fast'>('idle');

  // 階段 4：蒸發加熱裝置狀態
  const [evapState, setEvapState] = useState<EvaporationRigState>(createInitialEvaporationRigState);

  // 教師示範動畫狀態（依序移動器材與手勢操作，支援 1×/2×/4× 快轉與跳過）
  const [demoAnim, setDemoAnim] = useState<{
    active: boolean;
    targetStation: WorkbenchStation;
    stepIndex: number;
    progress: number;
    speedMult: 1 | 2 | 4;
  }>({ active: false, targetStation: 'dissolve', stepIndex: 0, progress: 0, speedMult: 1 });

  const [feedbackBanner, setFeedbackBanner] = useState<{
    kind: 'info' | 'warning' | 'success';
    text: string;
  } | null>(null);
  const [drag, setDrag] = useState<DragSession | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const animPhaseRef = useRef<number>(0);
  const [animPhase, setAnimPhase] = useState<number>(0);

  const conservation = useMemo(
    () => verifySeparationMassConservation(separationState),
    [separationState],
  );

  const protocolCompliance = useMemo(
    () =>
      evaluateSeparationProtocolCompliance({
        paper: paperState,
        rig: rigState,
        evap: evapState,
      }),
    [paperState, rigState, evapState],
  );

  useEffect(() => {
    onObservationChange?.({
      stage: separationState.stage,
      recoveredSaltG: separationState.dishSaltCrystalG,
      recoveredSandG: separationState.filterPaperSandG,
      isMassConserved: conservation.isTotalMassConserved,
      protocolCompliance,
    });
  }, [separationState, conservation.isTotalMassConserved, protocolCompliance, onObservationChange]);

  const recordStagePoint = useCallback(
    (next: SeparationState, label: string) => {
      const check = verifySeparationMassConservation(next);
      onRecordDataPoint?.({
        id: `m02-sep-${Date.now()}`,
        t:
          next.stage === 'mixed'
            ? 1
            : next.stage === 'dissolved'
              ? 2
              : next.stage === 'filtered'
                ? 3
                : 4,
        series: {
          recoveredSaltG: Number(next.dishSaltCrystalG.toFixed(2)),
          retainedSandG: Number(next.filterPaperSandG.toFixed(2)),
          totalAccountedG: Number(check.totalAccountedMassG.toFixed(2)),
        },
        note: label,
      });
    },
    [onRecordDataPoint],
  );

  const clientToSvg = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: SVG_W / 2, y: SVG_H / 2 };
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      return { x: svgPt.x, y: svgPt.y };
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: SVG_W / 2, y: SVG_H / 2 };
    return {
      x: ((clientX - rect.left) / rect.width) * SVG_W,
      y: ((clientY - rect.top) / rect.height) * SVG_H,
    };
  }, []);

  const handleFullReset = useCallback(
    (saltG = initialSaltG, sandG = initialSandG) => {
      setDemoAnim((d) => ({ ...d, active: false }));
      setStation('dissolve');
      setWaterPouredInStation1(false);
      setStirProgress(0);
      setPaperState(createInitialFilterPaperState());
      setFoldPreviewRatio(0);
      setRigState(createInitialFiltrationRigState());
      setActivePourRate('idle');
      setEvapState(createInitialEvaporationRigState());
      setFeedbackBanner(null);
      setDrag(null);
      setSeparationState(
        createInitialSeparationState({
          saltMassG: saltG,
          sandMassG: sandG,
          temperatureC: 25,
        }),
      );
    },
    [initialSaltG, initialSandG],
  );

  const handleRedoFiltration = useCallback(() => {
    setRigState((prev) => ({
      ...prev,
      filtrateTurbid: false,
      paperTornByPour: false,
      splashingOccurred: false,
      pourProgress: 0,
      lastWarning: null,
    }));
    setActivePourRate('idle');
    setSeparationState((prev) => {
      if (prev.stage === 'filtered' || prev.stage === 'crystallized') {
        const base = createInitialSeparationState({
          saltMassG: initialSaltG,
          sandMassG: initialSandG,
          temperatureC: 25,
        });
        return dissolveSeparationMixture(base, waterToAddG);
      }
      return prev;
    });
    setFeedbackBanner({
      kind: 'info',
      text: '已更換乾淨濾紙與接液燒杯！請確認漏斗斜口靠杯壁、玻棒靠三層濾紙側，再緩慢傾倒。',
    });
  }, [initialSaltG, initialSandG, waterToAddG]);

  // 立即完成目前階段（供教師示範「跳過動畫」呼叫）
  const finishCurrentStationImmediately = useCallback(
    (targetSt: WorkbenchStation) => {
      setDemoAnim((d) => ({ ...d, active: false }));
      if (targetSt === 'dissolve') {
        setWaterPouredInStation1(true);
        setStirProgress(1);
        const next = dissolveSeparationMixture(separationState, waterToAddG);
        setSeparationState(next);
        recordStagePoint(next, '階段 1–2 加水溶解（教師示範）');
        setFeedbackBanner({ kind: 'success', text: '已完成溶解攪拌示範，可切換至「2. 濾紙摺疊撕角」。' });
      } else if (targetSt === 'fold_paper') {
        setPaperState({
          foldCount: 2,
          cornerTorn: true,
          openedToCone: true,
          placedInFunnel: true,
          wetted: true,
        });
        setFeedbackBanner({ kind: 'success', text: '已完成標準濾紙對摺、撕角、撐開與滴水潤濕貼合。' });
      } else if (targetSt === 'filter') {
        let currentSep = separationState;
        if (currentSep.stage === 'mixed') {
          currentSep = dissolveSeparationMixture(currentSep, waterToAddG);
          setWaterPouredInStation1(true);
          setStirProgress(1);
        }
        setPaperState({
          foldCount: 2,
          cornerTorn: true,
          openedToCone: true,
          placedInFunnel: true,
          wetted: true,
        });
        setRigState({
          standPlaced: true,
          funnelOnStand: true,
          receivingBeakerPlaced: true,
          stemTouchingWall: true,
          glassRodPlacement: 'triple_layer',
          filtrateTurbid: false,
          paperTornByPour: false,
          splashingOccurred: false,
          pourProgress: 1,
          lastWarning: null,
        });
        const filtered = filterSeparationMixture(currentSep);
        setSeparationState(filtered);
        recordStagePoint(filtered, '階段 3 規範過濾（教師示範）');
        setFeedbackBanner({ kind: 'success', text: '已完成標準過濾架組裝與玻棒引流過濾示範。' });
      } else {
        let currentSep = separationState;
        if (currentSep.stage === 'mixed') {
          currentSep = dissolveSeparationMixture(currentSep, waterToAddG);
        }
        if (currentSep.stage === 'dissolved') {
          currentSep = filterSeparationMixture(currentSep);
        }
        const done = heatSeparationEvaporate(currentSep, 1);
        setSeparationState(done);
        setPaperState({
          foldCount: 2,
          cornerTorn: true,
          openedToCone: true,
          placedInFunnel: true,
          wetted: true,
        });
        setRigState({
          standPlaced: true,
          funnelOnStand: true,
          receivingBeakerPlaced: true,
          stemTouchingWall: true,
          glassRodPlacement: 'triple_layer',
          filtrateTurbid: false,
          paperTornByPour: false,
          splashingOccurred: false,
          pourProgress: 1,
          lastWarning: null,
        });
        setEvapState({
          tripodPlaced: true,
          gauzePlaced: true,
          dishPlaced: true,
          filtratePoured: true,
          lampLit: false,
          extinguishedWithCap: true,
          blowAttempted: false,
          crackedWarning: false,
          spatterWarning: false,
        });
        recordStagePoint(done, '階段 4 蒸發結晶（教師示範）');
        setFeedbackBanner({ kind: 'success', text: '已完成蒸發結晶並以燈帽熄火示範！' });
      }
    },
    [separationState, waterToAddG, recordStagePoint],
  );

  // 教師示範動畫迴圈（使用 ref 避免在 setState updater 內巢狀呼叫其他 setState）
  const demoStateRef = useRef(demoAnim);
  demoStateRef.current = demoAnim;
  const finishDemoRef = useRef(finishCurrentStationImmediately);
  finishDemoRef.current = finishCurrentStationImmediately;

  useEffect(() => {
    if (!demoAnim.active) return;
    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const prev = demoStateRef.current;
      if (!prev.active) return;

      const dt = Math.min(0.06, (now - lastNow) / 1000);
      lastNow = now;
      animPhaseRef.current = (animPhaseRef.current + dt * 7) % 100;
      setAnimPhase(animPhaseRef.current);

      const stepDur =
        prev.targetStation === 'dissolve' && prev.stepIndex === 1
          ? 3.2
          : prev.targetStation === 'dissolve' && prev.stepIndex === 0
            ? 1.4
            : prev.targetStation === 'filter' && prev.stepIndex === 4
              ? 2.2
              : 0.95;
      const nextP = prev.progress + (dt * prev.speedMult) / stepDur;

      if (prev.targetStation === 'dissolve') {
        if (prev.stepIndex === 1) {
          setStirProgress(Math.min(1, nextP));
        }
        if (nextP >= 1) {
          if (prev.stepIndex === 0) {
            setWaterPouredInStation1(true);
            setDemoAnim({ ...prev, stepIndex: 1, progress: 0 });
          } else {
            finishDemoRef.current('dissolve');
            return;
          }
        } else {
          setDemoAnim({ ...prev, progress: nextP });
        }
      } else if (prev.targetStation === 'fold_paper') {
        if (prev.stepIndex <= 3) setFoldPreviewRatio(Math.min(1, nextP));
        if (nextP >= 1) {
          setFoldPreviewRatio(0);
          if (prev.stepIndex === 0) setPaperState((p) => ({ ...p, foldCount: 1 }));
          else if (prev.stepIndex === 1) setPaperState((p) => ({ ...p, foldCount: 2 }));
          else if (prev.stepIndex === 2) setPaperState((p) => ({ ...p, cornerTorn: true }));
          else if (prev.stepIndex === 3) setPaperState((p) => ({ ...p, openedToCone: true }));
          else if (prev.stepIndex === 4) setPaperState((p) => ({ ...p, placedInFunnel: true }));
          else {
            finishDemoRef.current('fold_paper');
            return;
          }
          setDemoAnim({ ...prev, stepIndex: prev.stepIndex + 1, progress: 0 });
        } else {
          setDemoAnim({ ...prev, progress: nextP });
        }
      } else if (prev.targetStation === 'filter') {
        if (prev.stepIndex === 4) {
          setRigState((r) => ({ ...r, pourProgress: Math.min(1, nextP) }));
        }
        if (nextP >= 1) {
          if (prev.stepIndex === 0) setRigState((r) => ({ ...r, standPlaced: true }));
          else if (prev.stepIndex === 1) setRigState((r) => ({ ...r, funnelOnStand: true }));
          else if (prev.stepIndex === 2)
            setRigState((r) => ({ ...r, receivingBeakerPlaced: true, stemTouchingWall: true }));
          else if (prev.stepIndex === 3)
            setRigState((r) => ({ ...r, glassRodPlacement: 'triple_layer' }));
          else {
            finishDemoRef.current('filter');
            return;
          }
          setDemoAnim({ ...prev, stepIndex: prev.stepIndex + 1, progress: 0 });
        } else {
          setDemoAnim({ ...prev, progress: nextP });
        }
      } else {
        if (prev.stepIndex === 4) {
          setSeparationState((sep) => {
            let base = sep;
            if (base.stage === 'mixed') base = dissolveSeparationMixture(base, waterToAddG);
            if (base.stage === 'dissolved') base = filterSeparationMixture(base);
            return heatSeparationEvaporate(base, Math.min(1, nextP));
          });
        }
        if (nextP >= 1) {
          if (prev.stepIndex === 0) setEvapState((e) => ({ ...e, tripodPlaced: true }));
          else if (prev.stepIndex === 1) setEvapState((e) => ({ ...e, gauzePlaced: true }));
          else if (prev.stepIndex === 2) setEvapState((e) => ({ ...e, dishPlaced: true }));
          else if (prev.stepIndex === 3) setEvapState((e) => ({ ...e, filtratePoured: true, lampLit: true }));
          else if (prev.stepIndex === 4) setEvapState((e) => ({ ...e, lampLit: true }));
          else {
            finishDemoRef.current('evaporate');
            return;
          }
          setDemoAnim({ ...prev, stepIndex: prev.stepIndex + 1, progress: 0 });
        } else {
          setDemoAnim({ ...prev, progress: nextP });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [demoAnim.active, waterToAddG]);

  // 連續動畫迴圈：手動過濾傾倒 + 酒精燈蒸發結晶
  useEffect(() => {
    const shouldRunPour =
      station === 'filter' && activePourRate !== 'idle' && rigState.pourProgress < 1;
    const shouldRunHeat =
      station === 'evaporate' &&
      evapState.lampLit &&
      evapState.filtratePoured &&
      separationState.evaporationFraction < 1 &&
      !demoAnim.active;

    if (!shouldRunPour && !shouldRunHeat) return;

    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.08, (now - lastNow) / 1000);
      lastNow = now;
      animPhaseRef.current = (animPhaseRef.current + dt * 6) % 100;
      setAnimPhase(animPhaseRef.current);

      if (shouldRunPour) {
        const currentPourRate = activePourRate === 'fast' ? 'fast' : 'slow';
        setRigState((prev) => {
          if (prev.pourProgress >= 1) return prev;
          const res = evaluateFiltrationPourStep({
            paper: paperState,
            rig: prev,
            pourRate: currentPourRate,
            dtSec: dt,
          });
          if (res.warning) {
            setFeedbackBanner({ kind: 'warning', text: res.warning });
          }
          if (res.nextRig.pourProgress >= 1) {
            setActivePourRate('idle');
            setSeparationState((sep) => {
              const filtered = filterSeparationMixture(sep);
              recordStagePoint(filtered, '階段 3 玻棒引流過濾');
              return filtered;
            });
            if (!res.nextRig.filtrateTurbid && !res.nextRig.splashingOccurred) {
              setFeedbackBanner({
                kind: 'success',
                text: '過濾完成！濾液清澈透明、細砂完整截留於濾紙上，可前往「4. 加熱蒸發結晶」。',
              });
            }
          }
          return res.nextRig;
        });
      }

      if (shouldRunHeat) {
        setSeparationState((prev) => {
          if (prev.stage !== 'filtered' && prev.stage !== 'crystallized') return prev;
          const nextFrac = Math.min(1, prev.evaporationFraction + dt * 0.22);
          const nextSep = heatSeparationEvaporate(prev, nextFrac);
          if (nextFrac >= 1 && prev.evaporationFraction < 1) {
            recordStagePoint(nextSep, '階段 4 蒸發結晶完成');
            setEvapState((e) => ({ ...e, spatterWarning: true }));
            setFeedbackBanner({
              kind: 'success',
              text: '水分已蒸乾、白色食鹽結晶完全析出！請立刻拖曳「燈帽」蓋熄酒精燈（切勿用嘴吹熄）。',
            });
          }
          return nextSep;
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    station,
    activePourRate,
    rigState.pourProgress,
    paperState,
    evapState.lampLit,
    evapState.filtratePoured,
    separationState.evaporationFraction,
    demoAnim.active,
    recordStagePoint,
  ]);

  // 全域 Pointer 拖曳事件處理
  useEffect(() => {
    if (!drag) return;

    const onMove = (e: PointerEvent) => {
      const pt = clientToSvg(e.clientX, e.clientY);
      setDrag((prev) => {
        if (!prev) return null;

        if (prev.item === 'stir_rod' && waterPouredInStation1) {
          const inBeaker = pt.x >= 250 && pt.x <= 430 && pt.y >= 90 && pt.y <= 255;
          if (inBeaker) {
            const dist = Math.hypot(pt.x - prev.lastX, pt.y - prev.lastY);
            if (dist > 2) {
              setStirProgress((sp) => {
                // 放慢手動攪拌進度（需數圈充分攪拌，讓學生清楚觀察食鹽晶體逐漸縮小溶解）
                const next = Math.min(1, sp + dist / 1350);
                if (next >= 1 && sp < 1) {
                  setSeparationState((sep) => {
                    const dissolved = dissolveSeparationMixture(sep, waterToAddG);
                    recordStagePoint(dissolved, '階段 1–2 加水攪拌溶解');
                    return dissolved;
                  });
                  setFeedbackBanner({
                    kind: 'success',
                    text: '攪拌完成！食鹽完全溶於水，細砂不溶沉於杯底。請切換至「2. 濾紙摺疊撕角」。',
                  });
                }
                return next;
              });
            }
          }
        }

        if (prev.item === 'fold_right') {
          setFoldPreviewRatio(Math.max(0, Math.min(1, (prev.startX - pt.x) / 110)));
        } else if (prev.item === 'fold_top') {
          setFoldPreviewRatio(Math.max(0, Math.min(1, (pt.y - prev.startY) / 90)));
        } else if (prev.item === 'tear_corner') {
          setFoldPreviewRatio(Math.max(0, Math.min(1, Math.hypot(pt.x - prev.startX, pt.y - prev.startY) / 70)));
        } else if (prev.item === 'open_cone') {
          setFoldPreviewRatio(Math.max(0, Math.min(1, Math.hypot(pt.x - prev.startX, pt.y - prev.startY) / 65)));
        }

        if (prev.item === 'pour_beaker') {
          const inPourZone = pt.x >= 210 && pt.x <= 420 && pt.y >= 18 && pt.y <= 155;
          if (inPourZone) {
            const isTooFast = pt.x > 335 || pt.y < 52;
            setActivePourRate(isTooFast ? 'fast' : 'slow');
          } else {
            setActivePourRate('idle');
          }
        }

        return { ...prev, x: pt.x, y: pt.y, lastX: pt.x, lastY: pt.y };
      });
    };

    const onUp = (e: PointerEvent) => {
      const pt = clientToSvg(e.clientX, e.clientY);

      if (drag.item === 'cylinder') {
        if (pt.x >= 230 && pt.x <= 450 && pt.y >= 30 && pt.y <= 210) {
          setWaterPouredInStation1(true);
          setFeedbackBanner({
            kind: 'info',
            text: `已倒入 ${waterToAddG} g 純水！請拖曳右側「玻璃棒」放入燒杯中來回攪拌溶解食鹽。`,
          });
        }
      } else if (drag.item === 'fold_right') {
        if (drag.startX - pt.x >= 55) {
          setPaperState((p) => ({ ...p, foldCount: 1 }));
          setFeedbackBanner({
            kind: 'info',
            text: '已對摺成半圓！接下來請向下拖曳濾紙上緣，再對摺成 1/4 扇形。',
          });
        }
        setFoldPreviewRatio(0);
      } else if (drag.item === 'fold_top') {
        if (pt.y - drag.startY >= 45) {
          setPaperState((p) => ({ ...p, foldCount: 2 }));
          setFeedbackBanner({
            kind: 'info',
            text: '已摺成 1/4 扇形！請拉動虛線外層角「撕去一角」，讓濾紙更緊貼漏斗壁。',
          });
        }
        setFoldPreviewRatio(0);
      } else if (drag.item === 'tear_corner') {
        if (Math.hypot(pt.x - drag.startX, pt.y - drag.startY) >= 35) {
          setPaperState((p) => ({ ...p, cornerTorn: true }));
          setFeedbackBanner({
            kind: 'info',
            text: '外層一角已撕去！請拖曳扇形開口撐開成「三層／一層」圓錐狀。',
          });
        }
        setFoldPreviewRatio(0);
      } else if (drag.item === 'open_cone') {
        if (Math.hypot(pt.x - drag.startX, pt.y - drag.startY) >= 32) {
          setPaperState((p) => ({ ...p, openedToCone: true }));
          setFeedbackBanner({
            kind: 'info',
            text: '濾紙已撐開成圓錐！請拖曳濾紙放入右側「玻璃漏斗」中。',
          });
        }
        setFoldPreviewRatio(0);
      } else if (drag.item === 'cone_to_funnel') {
        if (pt.x >= 410 && pt.x <= 630 && pt.y >= 40 && pt.y <= 250) {
          setPaperState((p) => ({ ...p, openedToCone: true, placedInFunnel: true }));
          setFeedbackBanner({
            kind: paperState.cornerTorn ? 'info' : 'warning',
            text: paperState.cornerTorn
              ? '濾紙已放入漏斗！請拖曳「純水滴管」至漏斗上方滴水潤濕，使濾紙緊貼內壁無氣隙。'
              : '濾紙已放入漏斗（但未撕去外層角，濾紙較易翹起留氣隙）。可用滴管滴水潤濕。',
          });
        }
      } else if (drag.item === 'dropper') {
        if (paperState.placedInFunnel && pt.x >= 420 && pt.x <= 620 && pt.y >= 20 && pt.y <= 210) {
          setPaperState((p) => ({ ...p, wetted: true }));
          setWettingSplash(true);
          setTimeout(() => setWettingSplash(false), 600);
          setFeedbackBanner({
            kind: 'success',
            text: '濾紙已滴水潤濕並緊貼漏斗內壁！請前往「3. 過濾架與引流」組裝過濾裝置。',
          });
        }
      } else if (drag.item === 'stand') {
        if (pt.x >= 220 && pt.x <= 520) {
          setRigState((r) => ({ ...r, standPlaced: true }));
          setFeedbackBanner({ kind: 'info', text: '鐵架台與漏斗環已定位！請拖曳「含濾紙漏斗」放上鐵環。' });
        }
      } else if (drag.item === 'funnel_rig') {
        if (!rigState.standPlaced) {
          setFeedbackBanner({ kind: 'warning', text: '請先從器材托盤拖曳「鐵架漏斗架」到實驗桌中央！' });
        } else if (pt.x >= 240 && pt.x <= 480) {
          setRigState((r) => ({ ...r, funnelOnStand: true }));
          setFeedbackBanner({
            kind: 'info',
            text: '漏斗已就位！請拖曳「接液燒杯」至漏斗下方，並讓漏斗頸斜口緊靠燒杯內壁。',
          });
        }
      } else if (drag.item === 'recv_beaker') {
        if (pt.x >= 240 && pt.x <= 500 && pt.y >= 120) {
          const touching = pt.x >= 325 && pt.x <= 405;
          setRigState((r) => ({ ...r, receivingBeakerPlaced: true, stemTouchingWall: touching }));
          setFeedbackBanner({
            kind: touching ? 'success' : 'warning',
            text: touching
              ? '接液燒杯已定位，漏斗頸斜口緊靠燒杯內壁（防濾液飛濺）！請拖曳「玻璃棒」靠在三層濾紙側。'
              : '接液燒杯已放入，但漏斗頸斜口懸空未靠杯壁（過濾易飛濺）！請左右微調燒杯使斜口靠壁。',
          });
        }
      } else if (drag.item === 'filter_rod') {
        if (!rigState.funnelOnStand) {
          setFeedbackBanner({ kind: 'warning', text: '請先將漏斗放上鐵環，再放置玻璃棒！' });
        } else if (pt.x >= 250 && pt.x <= 470 && pt.y >= 30 && pt.y <= 210) {
          const placement = pt.x >= 355 ? 'triple_layer' : 'single_layer';
          setRigState((r) => ({ ...r, glassRodPlacement: placement }));
          setFeedbackBanner({
            kind: placement === 'triple_layer' ? 'success' : 'warning',
            text:
              placement === 'triple_layer'
                ? '玻璃棒已斜靠於「三層濾紙」側！現在可按住左側「鹽水＋細砂燒杯」拖往玻棒上方緩慢傾倒。'
                : '注意！玻璃棒靠在「單層濾紙」側，傾倒時容易戳破濾紙！請拖曳玻棒改靠右側三層濾紙處。',
          });
        }
      } else if (drag.item === 'pour_beaker') {
        setActivePourRate('idle');
      } else if (drag.item === 'tripod') {
        if (pt.x >= 220 && pt.x <= 500) {
          setEvapState((ev) => ({ ...ev, tripodPlaced: true }));
          setFeedbackBanner({ kind: 'info', text: '三腳架已就位！請放上「陶瓷纖維網」使受熱均勻。' });
        }
      } else if (drag.item === 'gauze') {
        if (!evapState.tripodPlaced) {
          setFeedbackBanner({ kind: 'warning', text: '請先放上「三腳架」，再鋪上陶瓷纖維網！' });
        } else if (pt.x >= 220 && pt.x <= 500) {
          setEvapState((ev) => ({ ...ev, gauzePlaced: true, crackedWarning: false }));
          setFeedbackBanner({ kind: 'info', text: '陶瓷纖維網已鋪妥！請放上「蒸發皿」。' });
        }
      } else if (drag.item === 'dish') {
        if (!evapState.tripodPlaced) {
          setFeedbackBanner({ kind: 'warning', text: '請先放上「三腳架」！' });
        } else if (pt.x >= 220 && pt.x <= 500) {
          setEvapState((ev) => ({ ...ev, dishPlaced: true }));
          setFeedbackBanner({
            kind: evapState.gauzePlaced ? 'info' : 'warning',
            text: evapState.gauzePlaced
              ? '蒸發皿已放妥！請拖曳「濾液燒杯」將澄清食鹽水倒入蒸發皿。'
              : '注意：尚未鋪放陶瓷纖維網！直接加熱容易導致蒸發皿受熱不均破裂。',
          });
        }
      } else if (drag.item === 'filtrate_beaker') {
        if (!evapState.dishPlaced) {
          setFeedbackBanner({ kind: 'warning', text: '請先將蒸發皿放到三腳架上，再倒入濾液！' });
        } else if (pt.x >= 230 && pt.x <= 490) {
          setEvapState((ev) => ({ ...ev, filtratePoured: true }));
          setFeedbackBanner({
            kind: 'info',
            text: '濾液已倒入蒸發皿！請拖曳「打火機」至酒精燈芯點火加熱。',
          });
        }
      } else if (drag.item === 'igniter') {
        if (pt.x >= 280 && pt.x <= 440 && pt.y >= 150) {
          if (!evapState.dishPlaced || !evapState.filtratePoured) {
            setFeedbackBanner({ kind: 'warning', text: '請先放好蒸發皿並倒入濾液，再點燃酒精燈！' });
          } else {
            const noGauze = !evapState.gauzePlaced;
            setEvapState((ev) => ({
              ...ev,
              lampLit: true,
              extinguishedWithCap: false,
              crackedWarning: ev.crackedWarning || noGauze,
            }));
            setFeedbackBanner({
              kind: noGauze ? 'warning' : 'info',
              text: noGauze
                ? '警告：未放置陶瓷纖維網直接加熱，蒸發皿受熱不均出現裂痕風險！請先蓋熄酒精燈補放陶瓷纖維網。'
                : '酒精燈已點燃！觀察水分持續蒸發與蒸發皿內白色食鹽晶體析出。',
            });
          }
        }
      } else if (drag.item === 'lamp_cap') {
        if (evapState.lampLit && pt.x >= 280 && pt.x <= 440 && pt.y >= 140) {
          setEvapState((ev) => ({ ...ev, lampLit: false, extinguishedWithCap: true }));
          setFeedbackBanner({
            kind: 'success',
            text:
              separationState.stage === 'crystallized'
                ? '已用燈帽安全熄滅酒精燈！完整完成「溶解 → 濾紙過濾 → 蒸發結晶」規範實驗。'
                : '已用燈帽安全熄滅酒精燈。',
          });
        }
      }

      setDrag(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [
    drag,
    clientToSvg,
    waterPouredInStation1,
    waterToAddG,
    paperState,
    rigState,
    evapState,
    separationState.stage,
    recordStagePoint,
  ]);

  const startDrag = (item: DragItemId, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const pt = clientToSvg(e.clientX, e.clientY);
    setDrag({ item, startX: pt.x, startY: pt.y, x: pt.x, y: pt.y, lastX: pt.x, lastY: pt.y });
  };

  // 教師示範抽屜：啟動移動器材組裝示範動畫（而非瞬間完成）
  const handleStartTeacherDemo = () => {
    if (station === 'dissolve') {
      setWaterPouredInStation1(false);
      setStirProgress(0);
    } else if (station === 'fold_paper') {
      setPaperState(createInitialFilterPaperState());
    } else if (station === 'filter') {
      setRigState(createInitialFiltrationRigState());
    } else {
      setEvapState(createInitialEvaporationRigState());
    }
    setDemoAnim({ active: true, targetStation: station, stepIndex: 0, progress: 0, speedMult: 1 });
    setFeedbackBanner({
      kind: 'info',
      text: `教師示範動畫進行中：「${STATIONS.find((s) => s.id === station)?.label}」（可點下方「示範快轉」加速或「跳過動畫」）。`,
    });
    setShowTeacherDrawer(false);
  };

  const nextStepHint = useMemo(() => {
    if (station === 'dissolve') {
      if (!waterPouredInStation1) return '拖曳左側「量筒」至燒杯口倒入純水';
      if (stirProgress < 1) return '拖曳右側「玻璃棒」放入燒杯中來回攪拌至食鹽完全溶解';
      return '溶解完成！點擊上方「2. 濾紙摺疊撕角」繼續';
    }
    if (station === 'fold_paper') {
      if (paperState.foldCount === 0) return '按住濾紙右緣向左拖曳，對摺成半圓';
      if (paperState.foldCount === 1) return '按住濾紙上緣向下拖曳，再對摺成 1/4 扇形';
      if (!paperState.cornerTorn && !paperState.openedToCone)
        return '拉動虛線外層角「撕去一角」（讓濾紙緊貼漏斗內壁）';
      if (!paperState.openedToCone) return '拖曳扇形開口撐開成「三層／一層」圓錐';
      if (!paperState.placedInFunnel) return '將撐開的圓錐濾紙拖入右側「玻璃漏斗」中';
      if (!paperState.wetted) return '拖曳「純水滴管」至漏斗上方滴水潤濕貼合';
      return '濾紙準備完成！點擊上方「3. 過濾架與引流」繼續';
    }
    if (station === 'filter') {
      if (!rigState.standPlaced) return '從托盤拖曳「鐵架漏斗架」到實驗桌中央';
      if (!rigState.funnelOnStand) return '從托盤拖曳「含濾紙漏斗」放上鐵環';
      if (!rigState.receivingBeakerPlaced) return '拖曳「接液燒杯」至漏斗下方（使漏斗頸斜口緊靠杯壁）';
      if (!rigState.stemTouchingWall) return '左右微調接液燒杯，讓漏斗頸斜口緊靠燒杯內壁';
      if (rigState.glassRodPlacement !== 'triple_layer')
        return '拖曳「玻璃棒」斜靠於漏斗右側的「三層濾紙」處';
      if (rigState.pourProgress < 1)
        return '按住左側「鹽水＋細砂燒杯」拖至玻棒上方緩慢傾倒（別倒太快！）';
      return '過濾完成！點擊上方「4. 加熱蒸發結晶」繼續';
    }
    if (!evapState.tripodPlaced) return '從托盤拖曳「三腳架」放到酒精燈上方';
    if (!evapState.gauzePlaced) return '拖曳「陶瓷纖維網」鋪在三腳架頂部';
    if (!evapState.dishPlaced) return '拖曳「蒸發皿」放上陶瓷纖維網';
    if (!evapState.filtratePoured) return '拖曳「濾液燒杯」將澄清食鹽水倒入蒸發皿';
    if (!evapState.lampLit && separationState.stage !== 'crystallized')
      return '拖曳「打火機」至酒精燈芯點火加熱';
    if (evapState.lampLit)
      return separationState.stage === 'crystallized'
        ? '食鹽已完全結晶！請立刻拖曳「燈帽」蓋熄酒精燈'
        : '加熱蒸發中…待水分蒸乾後以「燈帽」蓋熄酒精燈';
    return '全部實驗完成！食鹽結晶與細砂已成功分離且滿足質量守恆。';
  }, [station, waterPouredInStation1, stirProgress, paperState, rigState, evapState, separationState.stage]);

  const saltRemainingVisualRatio = Math.max(0, 1 - stirProgress);

  return (
    <div
      data-testid="m02-sub2-separation"
      className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      {/* 頂部精簡工作檯階段列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-300 bg-white px-2 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="過濾分離操作階段">
          {STATIONS.map((st) => {
            const active = station === st.id;
            const done =
              (st.id === 'dissolve' && separationState.stage !== 'mixed') ||
              (st.id === 'fold_paper' && paperState.placedInFunnel && paperState.wetted) ||
              (st.id === 'filter' && rigState.pourProgress >= 1 && !rigState.filtrateTurbid) ||
              (st.id === 'evaporate' &&
                separationState.stage === 'crystallized' &&
                evapState.extinguishedWithCap);
            return (
              <button
                key={st.id}
                type="button"
                role="tab"
                data-testid={`m02-sep-station-${st.id}`}
                aria-selected={active}
                onClick={() => setStation(st.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  active
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : done
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-white'
                }`}
              >
                <span>
                  {st.num}. {st.label}
                </span>
                {done ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="m02-sep-stage-badge"
            className="hidden rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-extrabold text-teal-950 xl:inline-flex"
          >
            {separationState.stage === 'crystallized'
              ? '4／4 · 加熱結晶'
              : separationState.stage === 'filtered'
                ? '3／4 · 過濾完成'
                : separationState.stage === 'dissolved'
                  ? '2／4 · 已溶解'
                  : '1／4 · 固體混合'}
          </span>

          <button
            type="button"
            data-testid="m02-sep-hint-toggle"
            aria-pressed={showHints}
            onClick={() => setShowHints((v) => !v)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
              showHints
                ? 'border-sky-300 bg-sky-50 text-sky-950'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            {showHints ? <Eye className="h-3.5 w-3.5" aria-hidden="true" /> : <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{showHints ? '提示開' : '提示關'}</span>
          </button>

          <button
            type="button"
            data-testid="m02-sep-teacher-drawer-btn"
            aria-pressed={showTeacherDrawer}
            onClick={() => setShowTeacherDrawer((v) => !v)}
            className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
              showTeacherDrawer
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>教師示範／微調</span>
          </button>

          <button
            type="button"
            data-testid="m02-sep-reset-btn"
            onClick={() => handleFullReset()}
            aria-label="重設實驗"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* ==================== 全幅精細實驗工作檯 ==================== */}
      <div className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs font-extrabold sm:text-sm">
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-slate-900">
              鹽 {initialSaltG}g · 砂 {initialSandG}g
            </span>
            <span className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-teal-950">
              回收鹽 {separationState.dishSaltCrystalG.toFixed(1)}g
            </span>
            <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-amber-950">
              截留砂 {separationState.filterPaperSandG.toFixed(1)}g
            </span>
          </div>

          {showHints ? (
            <div
              data-testid="m02-sep-step-hint"
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-0.5 text-xs font-bold text-sky-950"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-700" aria-hidden="true" />
              <span>{nextStepHint}</span>
            </div>
          ) : null}
        </div>

        {/* 互動 SVG 實驗桌 */}
        <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-gradient-to-b from-slate-50 to-slate-100/80 p-1">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full max-h-full select-none"
            style={{ touchAction: 'none' }}
            role="img"
            aria-label="食鹽與細砂混合物分離擬真互動實驗工作檯"
          >
            <defs>
              <linearGradient id="m02-glass-grad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
                <stop offset="18%" stopColor="#f8fafc" stopOpacity="0.42" />
                <stop offset="78%" stopColor="#e2e8f0" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#cbd5e1" stopOpacity="0.72" />
              </linearGradient>
              <linearGradient id="m02-metal-grad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#94a3b8" />
                <stop offset="45%" stopColor="#475569" />
                <stop offset="100%" stopColor="#1e293b" />
              </linearGradient>
              <linearGradient id="m02-porcelain-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="75%" stopColor="#f1f5f9" />
                <stop offset="100%" stopColor="#cbd5e1" />
              </linearGradient>
              <linearGradient id="m02-water-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.78" />
                <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.52" />
              </linearGradient>
              <linearGradient id="m02-turbid-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fde68a" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#b45309" stopOpacity="0.76" />
              </linearGradient>
              <linearGradient id="m02-bench-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#e2e8f0" />
                <stop offset="100%" stopColor="#cbd5e1" />
              </linearGradient>
              <linearGradient id="m02-paper-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="65%" stopColor="#f8fafc" />
                <stop offset="100%" stopColor="#e2e8f0" />
              </linearGradient>
              {/* 陶瓷纖維網金屬網格紋理 */}
              <pattern id="m02-wire-mesh" width="8" height="8" patternUnits="userSpaceOnUse">
                <path d="M 8 0 L 0 0 0 8" fill="none" stroke="#64748b" strokeWidth="1" />
              </pattern>
            </defs>

            {/* 實驗桌面與台面陰影 */}
            <rect x="0" y="256" width={SVG_W} height="54" fill="url(#m02-bench-grad)" />
            <line x1="0" y1="256" x2={SVG_W} y2="256" stroke="#94a3b8" strokeWidth="2.2" />

            {/* ==================== 站點 1：溶解攪拌檯 ==================== */}
            {station === 'dissolve' ? (
              <g data-testid="m02-sep-canvas-dissolve">
                {showHints && !waterPouredInStation1 ? (
                  <ellipse
                    cx="340"
                    cy="92"
                    rx="76"
                    ry="22"
                    fill="#e0f2fe"
                    fillOpacity="0.5"
                    stroke="#0284c7"
                    strokeWidth="2"
                    strokeDasharray="6 4"
                  />
                ) : null}

                {/* 燒杯底座投影 */}
                <ellipse cx="340" cy="257" rx="76" ry="7" fill="#94a3b8" opacity="0.35" />

                {/* 中央高擬真玻璃燒杯（帶倒嘴唇緣與刻度） */}
                <g transform="translate(256, 94)">
                  <path
                    d="M 4 8 Q 10 8 12 16 L 12 148 Q 12 160 26 160 L 142 160 Q 156 160 156 148 L 156 12 Q 156 8 162 8"
                    fill="url(#m02-glass-grad)"
                    stroke="#334155"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                  {/* 玻璃高光反射條 */}
                  <line x1="22" y1="22" x2="22" y2="146" stroke="#ffffff" strokeWidth="4.5" strokeLinecap="round" opacity="0.82" />
                  <line x1="146" y1="26" x2="146" y2="142" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" opacity="0.5" />

                  {/* 燒杯內鹽水＋動態液面彎月面 */}
                  {waterPouredInStation1 ? (
                    <g>
                      <path
                        d="M 15 68 Q 84 74 153 68 L 153 148 Q 153 157 142 157 L 26 157 Q 15 157 15 148 Z"
                        fill="url(#m02-water-grad)"
                      />
                      <ellipse cx="84" cy="68" rx="69" ry="5" fill="#e0f2fe" fillOpacity="0.65" stroke="#0284c7" strokeWidth="1.2" />
                    </g>
                  ) : null}

                  {/* 細砂顆粒群（攪拌時隨水流旋動、靜止沉底） */}
                  <g>
                    <ellipse cx="84" cy="150" rx="58" ry="8" fill="#92400e" opacity="0.65" />
                    {[36, 48, 60, 72, 84, 96, 108, 120, 130].map((sx, idx) => (
                      <circle
                        key={sx}
                        cx={sx}
                        cy={
                          148 +
                          (idx % 2) * 3 -
                          (drag?.item === 'stir_rod' || (demoAnim.active && demoAnim.stepIndex === 1)
                            ? Math.abs(Math.sin(idx + stirProgress * 16)) * 18
                            : 0)
                        }
                        r={idx % 3 === 0 ? 3.5 : 2.6}
                        fill={idx % 2 === 0 ? '#78350f' : '#d97706'}
                      />
                    ))}
                  </g>

                  {/* 食鹽白色晶粒（隨攪拌進度逐漸縮小溶解並釋出微粒） */}
                  {saltRemainingVisualRatio > 0.04 ? (
                    <g opacity={saltRemainingVisualRatio}>
                      {[42, 62, 82, 102, 120].map((sx, idx) => {
                        const sz = 4 + saltRemainingVisualRatio * 7.5;
                        return (
                          <rect
                            key={sx}
                            x={sx}
                            y={134 + (idx % 2) * 5}
                            width={sz}
                            height={sz}
                            rx="1.2"
                            fill="#ffffff"
                            stroke="#475569"
                            strokeWidth="1.3"
                          />
                        );
                      })}
                    </g>
                  ) : null}

                  {/* 刻度線 */}
                  {[48, 78, 108, 134].map((y, idx) => (
                    <g key={y}>
                      <line x1="134" y1={y} x2="152" y2={y} stroke="#475569" strokeWidth="1.5" />
                      <text x="129" y={y + 4} textAnchor="end" fill="#475569" fontSize="10" fontWeight="700" fontFamily="ui-monospace, monospace">
                        {(4 - idx) * 25}
                      </text>
                    </g>
                  ))}

                  <text x="84" y="186" textAnchor="middle" fill="#0f172a" fontSize="13" fontWeight="800">
                    {stirProgress >= 1
                      ? '食鹽已完全溶解 · 細砂沉底'
                      : waterPouredInStation1
                        ? `玻璃棒攪拌中 (${Math.round(stirProgress * 100)}%)`
                        : '食鹽＋細砂混合燒杯'}
                  </text>
                </g>

                {/* 左側量筒（含教師示範飛入傾斜倒水動畫） */}
                <g
                  data-testid="m02-sep-drag-cylinder"
                  transform={
                    drag?.item === 'cylinder'
                      ? `translate(${drag.x - 32}, ${drag.y - 60}) rotate(42 32 50)`
                      : demoAnim.active && demoAnim.targetStation === 'dissolve' && demoAnim.stepIndex === 0
                        ? `translate(${92 + demoAnim.progress * 145}, ${118 - demoAnim.progress * 65}) rotate(${demoAnim.progress * 48} 32 50)`
                        : 'translate(92, 118)'
                  }
                  onPointerDown={(e) => startDrag('cylinder', e)}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <rect x="-10" y="-10" width="84" height="156" fill="transparent" />
                  <rect x="14" y="10" width="36" height="122" rx="4" fill="url(#m02-glass-grad)" stroke="#334155" strokeWidth="2.4" />
                  {!waterPouredInStation1 ? (
                    <rect x="16" y="42" width="32" height="88" rx="2" fill="url(#m02-water-grad)" />
                  ) : null}
                  {[35, 58, 81, 104].map((gy) => (
                    <line key={gy} x1="38" y1={gy} x2="49" y2={gy} stroke="#475569" strokeWidth="1.2" />
                  ))}
                  <rect x="4" y="132" width="56" height="8" rx="3" fill="url(#m02-metal-grad)" />
                  <text x="32" y="158" textAnchor="middle" fill="#0369a1" fontSize="12" fontWeight="800">
                    {waterPouredInStation1 ? '已倒水' : `量筒 ${waterToAddG}g 水`}
                  </text>
                </g>

                {/* 右側玻璃棒（含教師示範自動畫圈攪拌動畫） */}
                <g
                  data-testid="m02-sep-drag-stir-rod"
                  transform={
                    drag?.item === 'stir_rod'
                      ? `translate(${drag.x - 16}, ${drag.y - 80})`
                      : demoAnim.active && demoAnim.targetStation === 'dissolve' && demoAnim.stepIndex === 1
                        ? `translate(${324 + Math.sin(demoAnim.progress * Math.PI * 6) * 28}, ${90})`
                        : 'translate(540, 96)'
                  }
                  onPointerDown={(e) => startDrag('stir_rod', e)}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <rect x="-18" y="-8" width="68" height="176" fill="transparent" />
                  <line x1="16" y1="6" x2="16" y2="152" stroke="#0284c7" strokeWidth="7.5" strokeLinecap="round" opacity="0.86" />
                  <line x1="14" y1="10" x2="14" y2="148" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" opacity="0.88" />
                  <text x="16" y="176" textAnchor="middle" fill="#0f172a" fontSize="12" fontWeight="800">
                    玻璃棒（拖入攪拌）
                  </text>
                </g>
              </g>
            ) : null}

            {/* ==================== 站點 2：濾紙摺疊、撕角與潤濕特寫 ==================== */}
            {station === 'fold_paper' ? (
              <g data-testid="m02-sep-canvas-fold">
                {/* 矽膠實驗墊 */}
                <rect x="24" y="18" width="364" height="230" rx="18" fill="#f8fafc" stroke="#94a3b8" strokeWidth="2" />
                <rect x="32" y="26" width="348" height="214" rx="12" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.2" strokeDasharray="4 4" />
                <text x="206" y="46" textAnchor="middle" fill="#0f172a" fontSize="14" fontWeight="800">
                  圓形濾紙摺疊與撕角操作墊
                </text>

                {/* 狀態 0：完整圓形濾紙 */}
                {paperState.foldCount === 0 && !paperState.placedInFunnel ? (
                  <g transform="translate(206, 146)">
                    <circle cx="4" cy="5" r="78" fill="#cbd5e1" opacity="0.45" />
                    <circle cx="0" cy="0" r="78" fill="url(#m02-paper-grad)" stroke="#64748b" strokeWidth="2.2" />
                    <line x1="0" y1="-78" x2="0" y2="78" stroke="#0284c7" strokeWidth="1.8" strokeDasharray="5 4" />
                    {foldPreviewRatio > 0 ? (
                      <path
                        d={`M 0 -78 A ${Math.max(2, 78 * (1 - foldPreviewRatio))} 78 0 0 1 0 78 Z`}
                        fill="#e2e8f0"
                        stroke="#475569"
                        strokeWidth="1.8"
                      />
                    ) : null}
                    <g
                      data-testid="m02-sep-fold-half-handle"
                      onPointerDown={(e) => startDrag('fold_right', e)}
                      className="cursor-ew-resize"
                    >
                      <circle cx="72" cy="0" r="28" fill="transparent" />
                      <circle cx="72" cy="0" r="14" fill="#0284c7" stroke="#ffffff" strokeWidth="2.5" />
                      <text x="72" y="4" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="900">←</text>
                    </g>
                    <text x="0" y="96" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="800">
                      按住藍點向左拖曳：對摺成半圓
                    </text>
                  </g>
                ) : null}

                {/* 狀態 1：半圓形濾紙（雙層紙緣細節） */}
                {paperState.foldCount === 1 && !paperState.placedInFunnel ? (
                  <g transform="translate(206, 146)">
                    <path d="M 3 -75 A 78 78 0 0 0 3 81 Z" fill="#cbd5e1" opacity="0.45" />
                    <path d="M 0 -78 A 78 78 0 0 0 0 78 Z" fill="url(#m02-paper-grad)" stroke="#475569" strokeWidth="2.4" />
                    <path d="M -3 -76 A 75 75 0 0 0 -3 76" fill="none" stroke="#94a3b8" strokeWidth="1.2" />
                    <line x1="-78" y1="0" x2="0" y2="0" stroke="#0284c7" strokeWidth="1.8" strokeDasharray="5 4" />
                    {foldPreviewRatio > 0 ? (
                      <path
                        d={`M 0 0 L -78 0 A 78 ${Math.max(2, 78 * (1 - foldPreviewRatio))} 0 0 1 0 ${-78 * (1 - foldPreviewRatio)} Z`}
                        fill="#e2e8f0"
                        stroke="#475569"
                        strokeWidth="1.5"
                      />
                    ) : null}
                    <g
                      data-testid="m02-sep-fold-quarter-handle"
                      onPointerDown={(e) => startDrag('fold_top', e)}
                      className="cursor-ns-resize"
                    >
                      <circle cx="-30" cy="-62" r="28" fill="transparent" />
                      <circle cx="-30" cy="-62" r="14" fill="#0284c7" stroke="#ffffff" strokeWidth="2.5" />
                      <text x="-30" y="-58" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="900">↓</text>
                    </g>
                    <text x="0" y="96" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="800">
                      按住藍點向下拖曳：再對摺成 1/4 扇形
                    </text>
                  </g>
                ) : null}

                {/* 狀態 2：1/4 扇形（4 層紙緣立體感＋撕去外層一角） */}
                {paperState.foldCount === 2 && !paperState.openedToCone && !paperState.placedInFunnel ? (
                  <g transform="translate(226, 126)">
                    <path
                      d="M 4 4 L -84 4 A 88 88 0 0 0 4 92 Z"
                      fill="#cbd5e1"
                      opacity="0.45"
                    />
                    <path
                      d={
                        paperState.cornerTorn
                          ? 'M 0 0 L -88 0 A 88 88 0 0 0 -18 86 L 0 64 Z'
                          : 'M 0 0 L -88 0 A 88 88 0 0 0 0 88 Z'
                      }
                      fill="url(#m02-paper-grad)"
                      stroke="#475569"
                      strokeWidth="2.4"
                    />
                    {/* 4 層濾紙邊緣線條 */}
                    <path d="M -84 4 A 84 84 0 0 0 -18 82" fill="none" stroke="#94a3b8" strokeWidth="1" />
                    <path d="M -80 8 A 80 80 0 0 0 -20 77" fill="none" stroke="#cbd5e1" strokeWidth="1" />

                    {!paperState.cornerTorn ? (
                      <g
                        data-testid="m02-sep-tear-corner-handle"
                        onPointerDown={(e) => startDrag('tear_corner', e)}
                        className="cursor-grab active:cursor-grabbing"
                      >
                        <line x1="-18" y1="86" x2="0" y2="64" stroke="#dc2626" strokeWidth="2.2" strokeDasharray="4 3" />
                        <polygon
                          points="-18,86 0,64 0,88"
                          fill="#fee2e2"
                          stroke="#dc2626"
                          strokeWidth="1.5"
                          transform={`translate(${foldPreviewRatio * 20}, ${foldPreviewRatio * 18}) rotate(${foldPreviewRatio * 25})`}
                        />
                        <circle cx="-6" cy="78" r="26" fill="transparent" />
                        <circle cx="-6" cy="78" r="13" fill="#dc2626" stroke="#ffffff" strokeWidth="2.2" />
                        <text x="-6" y="82" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="900">撕</text>
                      </g>
                    ) : (
                      <polygon
                        points="12,84 30,68 28,90"
                        fill="#f8fafc"
                        stroke="#94a3b8"
                        strokeWidth="1.5"
                        strokeDasharray="2 2"
                      />
                    )}

                    <g
                      data-testid="m02-sep-open-cone-handle"
                      onPointerDown={(e) => startDrag('open_cone', e)}
                      className="cursor-grab active:cursor-grabbing"
                    >
                      <circle cx="-54" cy="30" r="26" fill="transparent" />
                      <circle
                        cx="-54"
                        cy="30"
                        r="14"
                        fill={paperState.cornerTorn ? '#0d9488' : '#64748b'}
                        stroke="#ffffff"
                        strokeWidth="2.2"
                      />
                      <text x="-54" y="34" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="900">開</text>
                    </g>

                    <text x="-28" y="112" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="800">
                      {paperState.cornerTorn
                        ? '已撕去外層一角！拖曳綠點撐開成三層／一層圓錐'
                        : '拖曳紅點撕去外層一角（讓濾紙緊貼漏斗內壁）'}
                    </text>
                  </g>
                ) : null}

                {/* 狀態 3：3D 立體圓錐濾紙（清楚區分三層側 vs 一層側） */}
                {paperState.openedToCone && !paperState.placedInFunnel ? (
                  <g
                    data-testid="m02-sep-drag-cone-to-funnel"
                    transform={
                      drag?.item === 'cone_to_funnel'
                        ? `translate(${drag.x}, ${drag.y})`
                        : demoAnim.active && demoAnim.targetStation === 'fold_paper' && demoAnim.stepIndex === 4
                          ? `translate(${206 + demoAnim.progress * 289}, ${144 - demoAnim.progress * 22})`
                          : 'translate(206, 144)'
                    }
                    onPointerDown={(e) => startDrag('cone_to_funnel', e)}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <circle cx="0" cy="0" r="64" fill="transparent" />
                    <polygon points="-58,-28 58,-28 0,64" fill="url(#m02-paper-grad)" stroke="#475569" strokeWidth="2.4" />
                    <ellipse cx="0" cy="-28" rx="58" ry="16" fill="#f1f5f9" stroke="#475569" strokeWidth="2" />
                    {/* 右側三層紙弧線強調 */}
                    <path d="M 0 -12 C 24 -12 46 -19 56 -28" fill="none" stroke="#0d9488" strokeWidth="3.8" />
                    <path d="M 4 -16 C 24 -16 42 -21 51 -28" fill="none" stroke="#14b8a6" strokeWidth="2" />
                    <text x="36" y="-48" textAnchor="middle" fill="#0f766e" fontSize="11.5" fontWeight="800">三層側</text>
                    <text x="-36" y="-48" textAnchor="middle" fill="#64748b" fontSize="11" fontWeight="700">一層側</text>
                    <text x="0" y="84" textAnchor="middle" fill="#0f766e" fontSize="12" fontWeight="800">
                      拖曳圓錐濾紙放入右側玻璃漏斗 →
                    </text>
                  </g>
                ) : null}

                {paperState.placedInFunnel ? (
                  <text x="206" y="150" textAnchor="middle" fill="#0f766e" fontSize="14" fontWeight="800">
                    ✓ 濾紙已置入玻璃漏斗
                  </text>
                ) : null}

                {/* 右側：精細玻璃漏斗與純水滴管 */}
                <g transform="translate(495, 74)">
                  {showHints && paperState.openedToCone && !paperState.placedInFunnel ? (
                    <ellipse cx="0" cy="26" rx="66" ry="22" fill="#ccfbf1" fillOpacity="0.55" stroke="#0d9488" strokeWidth="2.2" strokeDasharray="6 4" />
                  ) : null}
                  <polygon points="-64,24 64,24 12,102 -12,102" fill="url(#m02-glass-grad)" stroke="#334155" strokeWidth="2.8" />
                  <ellipse cx="0" cy="24" rx="64" ry="8" fill="#f8fafc" fillOpacity="0.6" stroke="#334155" strokeWidth="2" />
                  <polygon points="-10,102 10,102 10,166 -10,152" fill="url(#m02-glass-grad)" stroke="#334155" strokeWidth="2.5" />
                  <line x1="-44" y1="36" x2="-14" y2="90" stroke="#ffffff" strokeWidth="3.5" strokeLinecap="round" opacity="0.8" />

                  {paperState.placedInFunnel ? (
                    <g data-testid="m02-sep-paper-in-funnel">
                      {paperState.wetted ? (
                        /* 浸濕後完全緊貼 60° 玻璃漏斗內壁（零氣隙） */
                        <>
                          <polygon
                            points="-58,33 58,33 11,101 -11,101"
                            fill="#bae6fd"
                            fillOpacity="0.58"
                            stroke="#0284c7"
                            strokeWidth="1.6"
                          />
                          <ellipse cx="0" cy="33" rx="58" ry="6.5" fill="#e0f2fe" fillOpacity="0.6" stroke="#0284c7" strokeWidth="1.5" />
                        </>
                      ) : (
                        /* 未潤濕時濾紙翹起、與漏斗內壁留有明顯空隙 */
                        <polygon
                          points="-48,20 50,24 0,93"
                          fill="#fffbeb"
                          fillOpacity="0.96"
                          stroke="#d97706"
                          strokeWidth="2"
                        />
                      )}
                      {wettingSplash ? (
                        <g fill="#38bdf8">
                          <circle cx="-16" cy="40" r="3.5" />
                          <circle cx="0" cy="52" r="4" />
                          <circle cx="18" cy="42" r="3.5" />
                        </g>
                      ) : null}
                      <text x="0" y="8" textAnchor="middle" fill={paperState.wetted ? '#0369a1' : '#b45309'} fontSize="11.5" fontWeight="800">
                        {paperState.wetted ? '✓ 濾紙潤濕緊貼內壁' : '濾紙略翹起（請滴水潤濕）'}
                      </text>
                    </g>
                  ) : null}
                  <text x="0" y="198" textAnchor="middle" fill="#0f172a" fontSize="13" fontWeight="800">
                    玻璃漏斗（60° 錐角）
                  </text>
                </g>

                {/* 純水滴管 */}
                <g
                  data-testid="m02-sep-drag-dropper"
                  transform={
                    drag?.item === 'dropper'
                      ? `translate(${drag.x - 16}, ${drag.y - 36})`
                      : demoAnim.active && demoAnim.targetStation === 'fold_paper' && demoAnim.stepIndex === 5
                        ? `translate(${604 - demoAnim.progress * 124}, ${52 - demoAnim.progress * 20})`
                        : 'translate(604, 52)'
                  }
                  onPointerDown={(e) => startDrag('dropper', e)}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <rect x="-18" y="-12" width="68" height="120" fill="transparent" />
                  <ellipse cx="16" cy="14" rx="11" ry="15" fill="#dc2626" stroke="#7f1d1d" strokeWidth="1.8" />
                  <polygon points="9,28 23,28 19,84 13,84" fill="url(#m02-glass-grad)" stroke="#334155" strokeWidth="2" />
                  <rect x="12" y="48" width="8" height="30" fill="#38bdf8" opacity="0.85" />
                  <text x="16" y="104" textAnchor="middle" fill="#0369a1" fontSize="11" fontWeight="800">
                    純水滴管
                  </text>
                </g>
              </g>
            ) : null}

            {/* ==================== 站點 3：鐵架過濾組裝與玻棒引流檯 ==================== */}
            {station === 'filter' ? (
              <g data-testid="m02-sep-canvas-filter">
                {/* 器材托盤 */}
                <rect x="498" y="16" width="168" height="232" rx="14" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2" />
                <text x="582" y="36" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="800">
                  器材托盤（拖曳組裝）
                </text>

                {!rigState.standPlaced ? (
                  <g
                    data-testid="m02-sep-tray-stand"
                    transform={
                      drag?.item === 'stand'
                        ? `translate(${drag.x - 36}, ${drag.y - 45})`
                        : demoAnim.active && demoAnim.targetStation === 'filter' && demoAnim.stepIndex === 0
                          ? `translate(${514 - demoAnim.progress * 240}, ${48 + demoAnim.progress * 110})`
                          : 'translate(514, 48)'
                    }
                    onPointerDown={(e) => startDrag('stand', e)}
                    className="cursor-grab"
                  >
                    <rect x="0" y="0" width="66" height="82" rx="10" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.6" />
                    <line x1="18" y1="14" x2="18" y2="62" stroke="#475569" strokeWidth="4" />
                    <line x1="8" y1="62" x2="54" y2="62" stroke="#1e293b" strokeWidth="5.5" />
                    <line x1="18" y1="28" x2="52" y2="28" stroke="#475569" strokeWidth="3.2" />
                    <text x="33" y="76" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="800">鐵架漏斗架</text>
                  </g>
                ) : null}

                {!rigState.funnelOnStand ? (
                  <g
                    data-testid="m02-sep-tray-funnel"
                    transform={
                      drag?.item === 'funnel_rig'
                        ? `translate(${drag.x - 36}, ${drag.y - 45})`
                        : demoAnim.active && demoAnim.targetStation === 'filter' && demoAnim.stepIndex === 1
                          ? `translate(${588 - demoAnim.progress * 250}, ${48 + demoAnim.progress * 55})`
                          : 'translate(588, 48)'
                    }
                    onPointerDown={(e) => startDrag('funnel_rig', e)}
                    className="cursor-grab"
                  >
                    <rect x="0" y="0" width="66" height="82" rx="10" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.6" />
                    <polygon points="12,16 54,16 37,44 29,44" fill="#ffffff" stroke="#334155" strokeWidth="2" />
                    <rect x="30" y="44" width="6" height="18" fill="#ffffff" stroke="#334155" strokeWidth="1.8" />
                    <polygon points="16,18 50,18 33,42" fill="#e0f2fe" stroke="#0284c7" strokeWidth="1.2" />
                    <text x="33" y="76" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="800">濾紙漏斗</text>
                  </g>
                ) : null}

                {!rigState.receivingBeakerPlaced ? (
                  <g
                    data-testid="m02-sep-tray-beaker"
                    transform={
                      drag?.item === 'recv_beaker'
                        ? `translate(${drag.x - 36}, ${drag.y - 45})`
                        : demoAnim.active && demoAnim.targetStation === 'filter' && demoAnim.stepIndex === 2
                          ? `translate(${514 - demoAnim.progress * 210}, ${144 + demoAnim.progress * 40})`
                          : 'translate(514, 144)'
                    }
                    onPointerDown={(e) => startDrag('recv_beaker', e)}
                    className="cursor-grab"
                  >
                    <rect x="0" y="0" width="66" height="82" rx="10" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.6" />
                    <path d="M 16 18 L 16 58 Q 16 62 22 62 L 44 62 Q 50 62 50 58 L 50 18" fill="#ffffff" stroke="#334155" strokeWidth="2.2" />
                    <text x="33" y="76" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="800">接液燒杯</text>
                  </g>
                ) : null}

                {rigState.glassRodPlacement === 'none' ? (
                  <g
                    data-testid="m02-sep-tray-rod"
                    transform={
                      drag?.item === 'filter_rod'
                        ? `translate(${drag.x - 36}, ${drag.y - 45})`
                        : demoAnim.active && demoAnim.targetStation === 'filter' && demoAnim.stepIndex === 3
                          ? `translate(${588 - demoAnim.progress * 240}, ${144 - demoAnim.progress * 70})`
                          : 'translate(588, 144)'
                    }
                    onPointerDown={(e) => startDrag('filter_rod', e)}
                    className="cursor-grab"
                  >
                    <rect x="0" y="0" width="66" height="82" rx="10" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.6" />
                    <line x1="20" y1="14" x2="46" y2="60" stroke="#0284c7" strokeWidth="4.5" strokeLinecap="round" />
                    <text x="33" y="76" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="800">玻璃棒</text>
                  </g>
                ) : null}

                {/* 精細鐵架台（底座＋立桿＋十字夾＋金屬鐵環） */}
                {rigState.standPlaced ? (
                  <g data-testid="m02-sep-assembled-stand">
                    <rect x="242" y="246" width="176" height="10" rx="3" fill="url(#m02-metal-grad)" />
                    <rect x="262" y="48" width="9" height="198" rx="3" fill="url(#m02-metal-grad)" />
                    {/* 十字固定夾與旋鈕 */}
                    <rect x="256" y="124" width="22" height="16" rx="3" fill="#334155" />
                    <circle cx="253" cy="132" r="5" fill="#94a3b8" stroke="#1e293b" strokeWidth="1.5" />
                    {/* 金屬漏斗鐵環 */}
                    <rect x="278" y="129" width="62" height="6" rx="2" fill="#475569" />
                    <ellipse cx="370" cy="132" rx="32" ry="6" fill="none" stroke="#334155" strokeWidth="4" />
                  </g>
                ) : showHints ? (
                  <rect x="252" y="148" width="160" height="102" rx="12" fill="#e0f2fe" fillOpacity="0.4" stroke="#0284c7" strokeWidth="2" strokeDasharray="6 4" />
                ) : null}

                {/* 接液燒杯（stemTouchingWall 時右內壁精準貼齊漏斗頸斜口 x=375） */}
                {rigState.receivingBeakerPlaced ? (
                  <g
                    data-testid="m02-sep-assembled-beaker"
                    transform={
                      drag?.item === 'recv_beaker'
                        ? `translate(${Math.max(255, Math.min(410, drag.x - 44))}, 178)`
                        : `translate(${rigState.stemTouchingWall ? 288 : 322}, 178)`
                    }
                    onPointerDown={(e) => startDrag('recv_beaker', e)}
                    className="cursor-ew-resize"
                  >
                    <path d="M 6 4 Q 8 4 8 10 L 8 68 Q 8 76 18 76 L 78 76 Q 88 76 88 68 L 88 4" fill="url(#m02-glass-grad)" stroke="#334155" strokeWidth="2.6" />
                    <line x1="16" y1="14" x2="16" y2="66" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" opacity="0.75" />
                    {rigState.pourProgress > 0.02 ? (
                      <rect
                        x="11"
                        y={74 - rigState.pourProgress * 46}
                        width="74"
                        height={rigState.pourProgress * 46}
                        rx="3"
                        fill={rigState.filtrateTurbid ? 'url(#m02-turbid-grad)' : 'url(#m02-water-grad)'}
                      />
                    ) : null}
                    <text x="48" y="96" textAnchor="middle" fill={rigState.filtrateTurbid ? '#b45309' : '#0369a1'} fontSize="11" fontWeight="800">
                      {rigState.filtrateTurbid
                        ? '濾液混濁（細砂漏入）'
                        : rigState.stemTouchingWall
                          ? '✓ 斜口緊靠杯壁'
                          : '⚠ 斜口未靠杯壁（可左右拖曳）'}
                    </text>
                  </g>
                ) : null}

                {/* 含濾紙玻璃漏斗（浸濕濾紙緊貼漏斗內壁） */}
                {rigState.funnelOnStand ? (
                  <g data-testid="m02-sep-assembled-funnel">
                    <polygon points="326,96 414,96 377,154 363,154" fill="url(#m02-glass-grad)" stroke="#334155" strokeWidth="2.6" />
                    <polygon points="365,154 375,154 375,204 365,196" fill="url(#m02-glass-grad)" stroke="#334155" strokeWidth="2.2" />
                    <polygon
                      points={paperState.wetted ? '330,101 410,101 376,153 364,153' : '334,94 406,96 370,148'}
                      fill={paperState.wetted ? '#bae6fd' : '#fffbeb'}
                      fillOpacity={paperState.wetted ? 0.58 : 0.94}
                      stroke={rigState.paperTornByPour ? '#dc2626' : paperState.wetted ? '#0284c7' : '#d97706'}
                      strokeWidth="1.6"
                    />
                    {rigState.pourProgress > 0.05 ? (
                      <polygon
                        data-testid="svg-filter-sand-residue"
                        points={`${370 - rigState.pourProgress * 22},${146 - rigState.pourProgress * 22} ${370 + rigState.pourProgress * 22},${146 - rigState.pourProgress * 22} 370,148`}
                        fill="#b45309"
                        opacity="0.92"
                      />
                    ) : null}
                    <text x="414" y="90" fill="#0f766e" fontSize="10.5" fontWeight="800">三層側</text>
                  </g>
                ) : null}

                {/* 引流玻璃棒 */}
                {rigState.glassRodPlacement !== 'none' ? (
                  <g
                    data-testid="m02-sep-assembled-rod"
                    onPointerDown={(e) => startDrag('filter_rod', e)}
                    className="cursor-grab"
                  >
                    <line
                      x1={rigState.glassRodPlacement === 'triple_layer' ? 314 : 332}
                      y1="50"
                      x2={rigState.glassRodPlacement === 'triple_layer' ? 386 : 352}
                      y2="130"
                      stroke={rigState.glassRodPlacement === 'triple_layer' ? '#0284c7' : '#dc2626'}
                      strokeWidth="5.2"
                      strokeLinecap="round"
                    />
                    <line
                      x1={rigState.glassRodPlacement === 'triple_layer' ? 313 : 331}
                      y1="52"
                      x2={rigState.glassRodPlacement === 'triple_layer' ? 384 : 350}
                      y2="128"
                      stroke="#ffffff"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      opacity="0.7"
                    />
                    {activePourRate !== 'idle' || (demoAnim.active && demoAnim.targetStation === 'filter' && demoAnim.stepIndex === 4) ? (
                      <line
                        x1="316"
                        y1="54"
                        x2="384"
                        y2="128"
                        stroke="#38bdf8"
                        strokeWidth="3.2"
                        strokeDasharray="6 4"
                        strokeDashoffset={-animPhase * 4}
                      />
                    ) : null}
                  </g>
                ) : null}

                {/* 左側待傾倒燒杯（含教師示範舉起傾倒動畫） */}
                <g
                  data-testid="m02-sep-drag-pour-beaker"
                  transform={
                    drag?.item === 'pour_beaker'
                      ? `translate(${drag.x - 42}, ${drag.y - 44}) rotate(${
                          activePourRate === 'fast' ? 58 : activePourRate === 'slow' ? 34 : 8
                        } 42 44)`
                      : demoAnim.active && demoAnim.targetStation === 'filter' && demoAnim.stepIndex === 4
                        ? `translate(226, 20) rotate(36 42 44)`
                        : 'translate(84, 152)'
                  }
                  onPointerDown={(e) => startDrag('pour_beaker', e)}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <rect x="-12" y="-12" width="110" height="120" fill="transparent" />
                  <path d="M 10 8 L 10 86 Q 10 96 20 96 L 74 96 Q 84 96 84 86 L 84 8" fill="url(#m02-glass-grad)" stroke="#334155" strokeWidth="2.8" />
                  <line x1="18" y1="16" x2="18" y2="82" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" opacity="0.75" />
                  {rigState.pourProgress < 0.99 ? (
                    <>
                      <rect
                        x="13"
                        y={32 + rigState.pourProgress * 58}
                        width="68"
                        height={Math.max(4, (1 - rigState.pourProgress) * 60)}
                        rx="3"
                        fill="url(#m02-water-grad)"
                      />
                      <ellipse cx="47" cy="90" rx="28" ry="5" fill="#92400e" opacity="0.82" />
                    </>
                  ) : null}
                  <text x="47" y="116" textAnchor="middle" fill="#0f172a" fontSize="12" fontWeight="800">
                    {rigState.pourProgress >= 1 ? '已傾倒完畢' : '鹽水＋細砂（拖曳傾倒）'}
                  </text>
                </g>
              </g>
            ) : null}

            {/* ==================== 站點 4：精細加熱蒸發結晶檯 ==================== */}
            {station === 'evaporate' ? (
              <g data-testid="m02-sep-canvas-evaporate">
                <rect x="498" y="16" width="168" height="232" rx="14" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2" />
                <text x="582" y="36" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="800">
                  加熱器材托盤
                </text>

                {!evapState.tripodPlaced ? (
                  <g
                    data-testid="m02-sep-tray-tripod"
                    transform={
                      drag?.item === 'tripod'
                        ? `translate(${drag.x - 33}, ${drag.y - 40})`
                        : demoAnim.active && demoAnim.targetStation === 'evaporate' && demoAnim.stepIndex === 0
                          ? `translate(${514 - demoAnim.progress * 185}, ${48 + demoAnim.progress * 105})`
                          : 'translate(514, 48)'
                    }
                    onPointerDown={(e) => startDrag('tripod', e)}
                    className="cursor-grab"
                  >
                    <rect x="0" y="0" width="66" height="60" rx="10" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.6" />
                    <line x1="12" y1="18" x2="54" y2="18" stroke="#334155" strokeWidth="4" />
                    <line x1="18" y1="18" x2="10" y2="44" stroke="#475569" strokeWidth="3" />
                    <line x1="48" y1="18" x2="56" y2="44" stroke="#475569" strokeWidth="3" />
                    <text x="33" y="54" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="800">三腳架</text>
                  </g>
                ) : null}

                {!evapState.gauzePlaced ? (
                  <g
                    data-testid="m02-sep-tray-gauze"
                    transform={
                      drag?.item === 'gauze'
                        ? `translate(${drag.x - 33}, ${drag.y - 30})`
                        : demoAnim.active && demoAnim.targetStation === 'evaporate' && demoAnim.stepIndex === 1
                          ? `translate(${588 - demoAnim.progress * 260}, ${48 + demoAnim.progress * 82})`
                          : 'translate(588, 48)'
                    }
                    onPointerDown={(e) => startDrag('gauze', e)}
                    className="cursor-grab"
                  >
                    <rect x="0" y="0" width="66" height="60" rx="10" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.6" />
                    <rect x="10" y="20" width="46" height="12" rx="2" fill="url(#m02-wire-mesh)" stroke="#475569" strokeWidth="1.8" />
                    <circle cx="33" cy="26" r="5" fill="#ffffff" stroke="#94a3b8" strokeWidth="1.2" />
                    <text x="33" y="54" textAnchor="middle" fill="#0f172a" fontSize="10.5" fontWeight="800">陶瓷纖維網</text>
                  </g>
                ) : null}

                {!evapState.dishPlaced ? (
                  <g
                    data-testid="m02-sep-tray-dish"
                    transform={
                      drag?.item === 'dish'
                        ? `translate(${drag.x - 33}, ${drag.y - 30})`
                        : demoAnim.active && demoAnim.targetStation === 'evaporate' && demoAnim.stepIndex === 2
                          ? `translate(${514 - demoAnim.progress * 185}, ${118 - demoAnim.progress * 18})`
                          : 'translate(514, 118)'
                    }
                    onPointerDown={(e) => startDrag('dish', e)}
                    className="cursor-grab"
                  >
                    <rect x="0" y="0" width="66" height="60" rx="10" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.6" />
                    <path d="M 10 20 Q 16 40 33 40 Q 50 40 56 20 Z" fill="url(#m02-porcelain-grad)" stroke="#334155" strokeWidth="2.2" />
                    <text x="33" y="54" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="800">蒸發皿</text>
                  </g>
                ) : null}

                {!evapState.filtratePoured ? (
                  <g
                    data-testid="m02-sep-tray-filtrate"
                    transform={
                      drag?.item === 'filtrate_beaker'
                        ? `translate(${drag.x - 33}, ${drag.y - 30})`
                        : demoAnim.active && demoAnim.targetStation === 'evaporate' && demoAnim.stepIndex === 3
                          ? `translate(${588 - demoAnim.progress * 245}, ${118 - demoAnim.progress * 68}) rotate(${-demoAnim.progress * 38} 33 30)`
                          : 'translate(588, 118)'
                    }
                    onPointerDown={(e) => startDrag('filtrate_beaker', e)}
                    className="cursor-grab"
                  >
                    <rect x="0" y="0" width="66" height="60" rx="10" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.6" />
                    <path d="M 18 14 L 18 40 Q 18 43 22 43 L 44 43 Q 48 43 48 40 L 48 14" fill="#ffffff" stroke="#334155" strokeWidth="2" />
                    <rect x="20" y="25" width="26" height="16" fill="#7dd3fc" />
                    <text x="33" y="54" textAnchor="middle" fill="#0369a1" fontSize="11" fontWeight="800">澄清濾液</text>
                  </g>
                ) : null}

                <g
                  data-testid="m02-sep-tray-igniter"
                  transform={drag?.item === 'igniter' ? `translate(${drag.x - 24}, ${drag.y - 24})` : 'translate(514, 186)'}
                  onPointerDown={(e) => startDrag('igniter', e)}
                  className="cursor-grab"
                >
                  <rect x="0" y="0" width="66" height="54" rx="10" fill="#fff7ed" stroke="#fb923c" strokeWidth="1.8" />
                  <rect x="24" y="14" width="18" height="22" rx="3" fill="#ea580c" />
                  <ellipse cx="33" cy="10" rx="4" ry="6" fill="#facc15" />
                  <text x="33" y="48" textAnchor="middle" fill="#9a3412" fontSize="11" fontWeight="800">打火機</text>
                </g>

                <g
                  data-testid="m02-sep-tray-cap"
                  transform={
                    drag?.item === 'lamp_cap'
                      ? `translate(${drag.x - 24}, ${drag.y - 24})`
                      : demoAnim.active && demoAnim.targetStation === 'evaporate' && demoAnim.stepIndex === 5
                        ? `translate(${588 - demoAnim.progress * 260}, ${186 - demoAnim.progress * 10})`
                        : 'translate(588, 186)'
                  }
                  onPointerDown={(e) => startDrag('lamp_cap', e)}
                  className="cursor-grab"
                >
                  <rect x="0" y="0" width="66" height="54" rx="10" fill="#f0fdf4" stroke="#4ade80" strokeWidth="1.8" />
                  <path d="M 20 34 L 24 14 L 42 14 L 46 34 Z" fill="url(#m02-metal-grad)" stroke="#334155" strokeWidth="1.6" />
                  <text x="33" y="48" textAnchor="middle" fill="#166534" fontSize="11" fontWeight="800">燈帽蓋熄</text>
                </g>

                {/* 三腳架（繪於酒精燈後方，後腳斜向透視不穿過酒精燈帽） */}
                {evapState.tripodPlaced ? (
                  <g data-testid="m02-sep-assembled-tripod">
                    <line x1="398" y1="145" x2="412" y2="254" stroke="#94a3b8" strokeWidth="3.5" strokeLinecap="round" opacity="0.6" />
                    <rect x="274" y="139" width="176" height="7" rx="3" fill="url(#m02-metal-grad)" />
                    <line x1="292" y1="145" x2="268" y2="256" stroke="#334155" strokeWidth="5.5" strokeLinecap="round" />
                    <line x1="432" y1="145" x2="456" y2="256" stroke="#334155" strokeWidth="5.5" strokeLinecap="round" />
                  </g>
                ) : null}

                {/* 精細玻璃酒精燈（棉線燈芯僅於瓶內與未蓋帽時露出，蓋帽後完整覆蓋不露出一根） */}
                <g transform="translate(306, 172)">
                  <ellipse cx="56" cy="85" rx="38" ry="5" fill="#94a3b8" opacity="0.35" />
                  <path
                    d="M 42 32 L 70 32 Q 88 38 88 60 L 88 78 Q 88 84 80 84 L 32 84 Q 24 84 24 78 L 24 60 Q 24 38 42 32 Z"
                    fill="url(#m02-glass-grad)"
                    stroke="#334155"
                    strokeWidth="2.5"
                  />
                  {/* 瓶內酒精 */}
                  <path d="M 27 56 L 85 56 L 85 77 Q 85 81 79 81 L 33 81 Q 27 81 27 77 Z" fill="#bae6fd" fillOpacity="0.58" />
                  {/* 瓶內自然彎曲的棉繩燈芯 */}
                  <path d="M 56 32 C 56 54, 52 68, 63 76" fill="none" stroke="#d6c7a9" strokeWidth="4" strokeLinecap="round" />
                  <path d="M 56 32 C 56 54, 52 68, 63 76" fill="none" stroke="#a8997a" strokeWidth="1.2" strokeDasharray="3 3" />
                  {/* 黃銅燈芯座 */}
                  <rect x="46" y="21" width="20" height="12" rx="2.5" fill="#d97706" stroke="#78350f" strokeWidth="1.5" />

                  {/* 未蓋上燈帽時才露出短燈芯頭 */}
                  {!evapState.extinguishedWithCap || evapState.lampLit ? (
                    <line x1="56" y1="14" x2="56" y2="21" stroke="#57534e" strokeWidth="3.5" strokeLinecap="round" />
                  ) : null}

                  {evapState.lampLit ? (
                    <g
                      data-testid="m02-sep-flame"
                      onClick={() => {
                        setEvapState((e) => ({ ...e, blowAttempted: true }));
                        setFeedbackBanner({
                          kind: 'warning',
                          text: '危險！嚴禁用嘴吹熄酒精燈，請拖曳右側「燈帽」蓋熄火焰！',
                        });
                      }}
                      className="cursor-pointer"
                    >
                      <ellipse cx="56" cy="-6" rx={12 + Math.sin(animPhase) * 1.5} ry={22 + Math.cos(animPhase) * 2} fill="#f97316" opacity="0.88" />
                      <ellipse cx="56" cy="-1" rx="7.5" ry="14" fill="#fde047" />
                      <ellipse cx="56" cy="6" rx="4" ry="7" fill="#38bdf8" opacity="0.9" />
                    </g>
                  ) : null}

                  {/* 蓋上燈帽後完整罩住燈芯與燈芯座 */}
                  {evapState.extinguishedWithCap && !evapState.lampLit ? (
                    <path d="M 41 25 L 46 6 L 66 6 L 71 25 Z" fill="url(#m02-metal-grad)" stroke="#1e293b" strokeWidth="1.8" />
                  ) : null}
                </g>

                {/* 陶瓷纖維網（金屬網格＋白色陶瓷圓心） */}
                {evapState.gauzePlaced ? (
                  <g data-testid="m02-sep-assembled-gauze">
                    <rect x="282" y="130" width="160" height="10" rx="2" fill="url(#m02-wire-mesh)" stroke="#475569" strokeWidth="1.8" />
                    <ellipse cx="362" cy="135" rx="36" ry="4" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1" />
                  </g>
                ) : null}

                {/* 陶瓷蒸發皿＋沸騰濾液＋結晶食鹽簇 */}
                {evapState.dishPlaced ? (
                  <g data-testid="m02-sep-assembled-dish">
                    <path
                      d="M 290 92 Q 298 134 362 134 Q 426 134 434 92 Z"
                      fill="url(#m02-porcelain-grad)"
                      stroke={evapState.crackedWarning ? '#dc2626' : '#334155'}
                      strokeWidth="2.8"
                    />
                    <ellipse cx="362" cy="92" rx="72" ry="7" fill="#ffffff" stroke="#475569" strokeWidth="1.8" />
                    {evapState.crackedWarning ? (
                      <path d="M 352 130 L 360 118 L 355 108 L 366 100" fill="none" stroke="#dc2626" strokeWidth="2.2" />
                    ) : null}
                    {evapState.filtratePoured && separationState.evaporationFraction < 0.99 ? (
                      <path
                        d={`M ${302 + separationState.evaporationFraction * 20} ${104 + separationState.evaporationFraction * 16} Q 362 130 ${422 - separationState.evaporationFraction * 20} ${104 + separationState.evaporationFraction * 16} Q 408 131 362 131 Q 316 131 ${302 + separationState.evaporationFraction * 20} ${104 + separationState.evaporationFraction * 16} Z`}
                        fill="url(#m02-water-grad)"
                      />
                    ) : null}
                    {separationState.dishSaltCrystalG > 0.05 ? (
                      <g data-testid="svg-dish-salt-crystals">
                        {[330, 342, 353, 364, 375, 386].map((cx, idx) => (
                          <rect
                            key={cx}
                            x={cx}
                            y={117 + (idx % 3) * 2.5}
                            width={idx % 2 === 0 ? 9 : 7.5}
                            height={idx % 2 === 0 ? 9 : 7.5}
                            rx="1"
                            fill="#ffffff"
                            stroke="#0284c7"
                            strokeWidth="1.4"
                          />
                        ))}
                      </g>
                    ) : null}
                    {evapState.lampLit && separationState.evaporationFraction < 1 ? (
                      <g stroke="#38bdf8" strokeWidth="2.4" fill="none" opacity="0.82">
                        <path d={`M 336 ${82 - (animPhase % 16)} Q 328 ${64 - (animPhase % 16)} 338 ${46 - (animPhase % 16)}`} />
                        <path d={`M 362 ${76 - (animPhase % 16)} Q 370 ${58 - (animPhase % 16)} 360 ${40 - (animPhase % 16)}`} />
                        <path d={`M 388 ${82 - (animPhase % 16)} Q 380 ${64 - (animPhase % 16)} 390 ${46 - (animPhase % 16)}`} />
                      </g>
                    ) : null}
                    <text x="362" y="284" textAnchor="middle" fill="#0f766e" fontSize="13" fontWeight="800">
                      蒸發進度 {Math.round(separationState.evaporationFraction * 100)}% · 結晶食鹽 {separationState.dishSaltCrystalG.toFixed(1)} g
                    </text>
                  </g>
                ) : null}
              </g>
            ) : null}
          </svg>
        </div>

        {/* 底部即時回饋列（含教師示範快轉／跳過與重整步驟） */}
        {feedbackBanner || demoAnim.active ? (
          <div
            data-testid="m02-sep-alert"
            className={`shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold ${
              feedbackBanner?.kind === 'warning'
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : feedbackBanner?.kind === 'success'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-sky-200 bg-sky-50 text-sky-950'
            }`}
          >
            <div className="flex items-center gap-1.5">
              {feedbackBanner?.kind === 'warning' ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
              )}
              <span>{feedbackBanner?.text}</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {demoAnim.active ? (
                <>
                  <button
                    type="button"
                    data-testid="m02-sep-demo-speed-btn"
                    onClick={() =>
                      setDemoAnim((d) => ({
                        ...d,
                        speedMult: d.speedMult === 1 ? 2 : d.speedMult === 2 ? 4 : 1,
                      }))
                    }
                    className="min-h-[44px] rounded-lg border border-indigo-400 bg-indigo-50 px-3 text-xs font-extrabold text-indigo-950 hover:bg-indigo-100"
                  >
                    示範快轉 {demoAnim.speedMult}×
                  </button>
                  <button
                    type="button"
                    data-testid="m02-sep-demo-skip-btn"
                    onClick={() => finishCurrentStationImmediately(demoAnim.targetStation)}
                    className="min-h-[44px] rounded-lg bg-slate-800 px-3 text-xs font-bold text-white hover:bg-slate-900"
                  >
                    跳過動畫
                  </button>
                </>
              ) : null}

              {station === 'filter' && (rigState.filtrateTurbid || rigState.splashingOccurred) ? (
                <button
                  type="button"
                  data-testid="m02-sep-redo-filter-btn"
                  onClick={handleRedoFiltration}
                  className="min-h-[44px] rounded-lg border border-amber-500 bg-white px-3 text-xs font-extrabold text-amber-950 hover:bg-amber-100"
                >
                  重整過濾步驟
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* 右上角收合：「教師示範／微調」抽屜 */}
      {showTeacherDrawer ? (
        <div
          data-testid="m02-sep-teacher-drawer"
          className="absolute right-2 top-14 z-30 w-[min(92vw,390px)] rounded-2xl border border-slate-300 bg-white p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-bold text-slate-900">教師示範動畫與配方微調</span>
            <button
              type="button"
              onClick={() => setShowTeacherDrawer(false)}
              aria-label="關閉教師抽屜"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <button
              type="button"
              data-testid="m02-sep-teacher-complete-btn"
              onClick={handleStartTeacherDemo}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 font-bold text-white hover:bg-teal-800"
            >
              <Flame className="h-4 w-4" aria-hidden="true" />
              <span>播放「{STATIONS.find((s) => s.id === station)?.label}」組裝示範動畫</span>
            </button>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
              <div className="font-bold text-slate-800">樣本與水量微調</div>
              <label className="flex items-center justify-between gap-2">
                <span>起始食鹽 ({initialSaltG} g)</span>
                <input
                  type="range"
                  min={4}
                  max={16}
                  step={2}
                  value={initialSaltG}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setInitialSaltG(v);
                    handleFullReset(v, initialSandG);
                  }}
                  className="h-11 w-40 cursor-pointer accent-teal-700"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span>起始細砂 ({initialSandG} g)</span>
                <input
                  type="range"
                  min={4}
                  max={16}
                  step={2}
                  value={initialSandG}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setInitialSandG(v);
                    handleFullReset(initialSaltG, v);
                  }}
                  className="h-11 w-40 cursor-pointer accent-amber-700"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span>加入純水 ({waterToAddG} g)</span>
                <input
                  type="range"
                  min={20}
                  max={80}
                  step={10}
                  value={waterToAddG}
                  onChange={(e) => setWaterToAddG(Number(e.target.value))}
                  className="h-11 w-40 cursor-pointer accent-sky-700"
                />
              </label>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-[11px] font-semibold text-emerald-950">
              質量守恆檢核：總起始 {conservation.totalInitialMassG.toFixed(1)} g ＝ 總計入{' '}
              {conservation.totalAccountedMassG.toFixed(1)} g（{conservation.isTotalMassConserved ? '完全守恆 ✓' : '待核對'}）
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
