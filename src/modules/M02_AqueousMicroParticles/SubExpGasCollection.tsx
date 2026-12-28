import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  StepForward,
  Wrench,
  X,
} from 'lucide-react';
import {
  formatPhysicalState,
  type DataPoint,
  type PlayIntentState,
  type PlaybackSpeed,
} from '../../types/simulation';
import {
  computeFlaskLiquidLevelRatio,
  computeGasGenerationRate,
  createInitialGasCollectionState,
  evaluateGasApparatusLeak,
  evaluateGasTest,
  stepGasCollectionState,
  type GasCollectionState,
  type GasReactionType,
  type GasTestEvaluation,
  type GasTestTool,
} from './m02Engine';

export interface SubExpGasCollectionObservation {
  gasType: GasReactionType;
  hasCatalyst: boolean;
  isApparatusSealed: boolean;
  hasPurgedInitialAir: boolean;
  collectedTotalMl: number;
  gasPurityRatio: number;
  lastTest: GasTestEvaluation | null;
}

export interface SubExpGasCollectionProps {
  playIntent?: PlayIntentState;
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpGasCollectionObservation) => void;
}

type GasDragItem =
  | 'solid_scoop'
  | 'stopper_set'
  | 'delivery_tube'
  | 'thistle_depth'
  | 'reagent_bottle'
  | 'water_bottle'
  | 'tube_exit'
  | 'splint_tool'
  | 'limewater_tool';

interface GasDragSession {
  item: GasDragItem;
  x: number;
  y: number;
}

const DEFAULT_O2_VOLUME_ML = 25;
const DEFAULT_CO2_ACID_ML = 30;
const DEFAULT_CO2_MARBLE_G = 10;
const SVG_W = 680;
const SVG_H = 320;

export function SubExpGasCollection({
  playIntent,
  onRecordDataPoint,
  onObservationChange,
}: SubExpGasCollectionProps) {
  const [gasType, setGasType] = useState<GasReactionType>('O2');
  const [reagentVolumeMl, setReagentVolumeMl] = useState<number>(0);
  const [hasCatalyst, setHasCatalyst] = useState<boolean>(false);
  const [solidMassG, setSolidMassG] = useState<number>(0);

  // 吸濾瓶組裝狀態
  const [stopperInserted, setStopperInserted] = useState<boolean>(false);
  const [tubeAttached, setTubeAttached] = useState<boolean>(false);
  // 薊頭漏斗深度比 (0.48 = 高於液面, 0.90 = 接近瓶底形成液封；確保漏斗杯恆在橡皮塞上方不陷入)
  const [thistleDepthRatio, setThistleDepthRatio] = useState<number>(0.48);
  const [bottleSubmerged, setBottleSubmerged] = useState<boolean>(false);
  const [isCollectingIntoBottle, setIsCollectingIntoBottle] = useState<boolean>(false);

  // 緩慢倒水動畫狀態（避免雙氧水／稀鹽酸一口氣瞬間出現）
  const [pourAnim, setPourAnim] = useState<{
    active: boolean;
    targetMl: number;
    progress: number;
  }>({ active: false, targetMl: 0, progress: 0 });

  // 教師示範動畫狀態（依序移動器材並組裝，支援 1×/2×/4× 快轉與跳過）
  const [demoAnim, setDemoAnim] = useState<{
    active: boolean;
    stepIndex: number;
    progress: number;
    speedMult: 1 | 2 | 4;
  }>({ active: false, stepIndex: 0, progress: 0, speedMult: 1 });

  const [showHints, setShowHints] = useState<boolean>(true);
  const [showTeacherDrawer, setShowTeacherDrawer] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const prevExternalStepRef = useRef<number>(playIntent?.stepCounter ?? 0);

  const [collectionState, setCollectionState] = useState<GasCollectionState>(() =>
    createInitialGasCollectionState(
      {
        gasType: 'O2',
        reagentVolumeMl: 0,
        hasCatalyst: false,
        solidMassG: 0,
      },
      false,
    ),
  );
  const [activeTestTool, setActiveTestTool] = useState<GasTestTool | null>(null);
  const [lastTestResult, setLastTestResult] = useState<GasTestEvaluation | null>(null);
  const [bubblePhase, setBubblePhase] = useState<number>(0);
  const [drag, setDrag] = useState<GasDragSession | null>(null);
  const [banner, setBanner] = useState<{ kind: 'info' | 'warning' | 'success'; text: string } | null>(
    null,
  );

  const lastTickRef = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const leakCheck = useMemo(
    () =>
      evaluateGasApparatusLeak({
        stopperInserted: stopperInserted && tubeAttached,
        thistleDepthRatio,
        reagentVolumeMl,
      }),
    [stopperInserted, tubeAttached, thistleDepthRatio, reagentVolumeMl],
  );

  const rateInfo = useMemo(
    () =>
      computeGasGenerationRate({
        gasType,
        reagentVolumeMl,
        hasCatalyst,
        solidMassG: gasType === 'CO2' ? solidMassG : 0,
      }),
    [gasType, reagentVolumeMl, hasCatalyst, solidMassG],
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

  const syncCollectionConfig = useCallback(
    (next: {
      gasType?: GasReactionType;
      reagentVolumeMl?: number;
      hasCatalyst?: boolean;
      solidMassG?: number;
      collecting?: boolean;
    }) => {
      const g = next.gasType ?? gasType;
      const vol = next.reagentVolumeMl ?? reagentVolumeMl;
      const cat = next.hasCatalyst ?? hasCatalyst;
      const sol = next.solidMassG ?? solidMassG;
      const col = next.collecting ?? isCollectingIntoBottle;
      setCollectionState(
        createInitialGasCollectionState(
          {
            gasType: g,
            reagentVolumeMl: vol,
            hasCatalyst: cat,
            solidMassG: g === 'CO2' ? sol : 0,
          },
          col,
        ),
      );
    },
    [gasType, reagentVolumeMl, hasCatalyst, solidMassG, isCollectingIntoBottle],
  );

  // 緩慢傾倒試劑動畫迴圈（使用 ref 避免在 setState updater 內巢狀呼叫其他 setState）
  const pourAnimRef = useRef(pourAnim);
  pourAnimRef.current = pourAnim;

  useEffect(() => {
    if (!pourAnim.active) return;
    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const prev = pourAnimRef.current;
      if (!prev.active) return;

      const dt = Math.min(0.06, (now - lastNow) / 1000);
      lastNow = now;
      setBubblePhase((p) => (p + dt * 4.5) % 100);

      const nextProgress = Math.min(1, prev.progress + dt / 1.6);
      const currentVol = Number((prev.targetMl * nextProgress).toFixed(1));
      setReagentVolumeMl(currentVol);
      syncConfigRef.current({ reagentVolumeMl: currentVol });

      if (nextProgress >= 1) {
        const nextLeak = evaluateGasApparatusLeak({
          stopperInserted: stopperInserted && tubeAttached,
          thistleDepthRatio,
          reagentVolumeMl: prev.targetMl,
        });
        setIsPlaying(true);
        setBanner({
          kind: nextLeak.isSealed ? 'success' : 'warning',
          text: nextLeak.isSealed
            ? `已緩慢注入 ${prev.targetMl} mL ${gasType === 'O2' ? '雙氧水' : '稀鹽酸'}且形成液封，反應已持續產氣！請先排淨初期空氣再將導管伸入集氣瓶。`
            : nextLeak.leakReason || '請向下拖曳薊頭漏斗至液面下以防漏氣！',
        });
        setPourAnim({ active: false, targetMl: prev.targetMl, progress: 1 });
        return;
      }

      setPourAnim({ ...prev, progress: nextProgress });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    pourAnim.active,
    gasType,
    stopperInserted,
    tubeAttached,
    thistleDepthRatio,
  ]);

  // 教師示範動畫（使用 ref 避免在 setState updater 內巢狀呼叫其他 setState）
  const demoStateRef = useRef(demoAnim);
  demoStateRef.current = demoAnim;
  const syncConfigRef = useRef(syncCollectionConfig);
  syncConfigRef.current = syncCollectionConfig;

  useEffect(() => {
    if (!demoAnim.active) return;
    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const prev = demoStateRef.current;
      if (!prev.active) return;

      const dt = Math.min(0.06, (now - lastNow) / 1000);
      lastNow = now;
      setBubblePhase((p) => (p + dt * 4.5) % 100);

      const stepDuration = prev.stepIndex === 4 ? 1.4 : 0.75;
      const nextProgress = prev.progress + (dt * prev.speedMult) / stepDuration;

      if (prev.stepIndex === 3) {
        const d = 0.48 + Math.min(1, nextProgress) * (0.88 - 0.48);
        setThistleDepthRatio(d);
      } else if (prev.stepIndex === 4) {
        const targetVol = gasType === 'O2' ? DEFAULT_O2_VOLUME_ML : DEFAULT_CO2_ACID_ML;
        const curVol = Number((targetVol * Math.min(1, nextProgress)).toFixed(1));
        setReagentVolumeMl(curVol);
        syncConfigRef.current({ reagentVolumeMl: curVol });
      }

      if (nextProgress >= 1) {
        if (prev.stepIndex === 0) {
          if (gasType === 'O2') {
            setHasCatalyst(true);
            syncConfigRef.current({ hasCatalyst: true });
          } else {
            setSolidMassG(DEFAULT_CO2_MARBLE_G);
            syncConfigRef.current({ solidMassG: DEFAULT_CO2_MARBLE_G });
          }
          setDemoAnim({ ...prev, stepIndex: 1, progress: 0 });
        } else if (prev.stepIndex === 1) {
          setStopperInserted(true);
          setDemoAnim({ ...prev, stepIndex: 2, progress: 0 });
        } else if (prev.stepIndex === 2) {
          setTubeAttached(true);
          setDemoAnim({ ...prev, stepIndex: 3, progress: 0 });
        } else if (prev.stepIndex === 3) {
          setThistleDepthRatio(0.88);
          setDemoAnim({ ...prev, stepIndex: 4, progress: 0 });
        } else if (prev.stepIndex === 4) {
          const targetVol = gasType === 'O2' ? DEFAULT_O2_VOLUME_ML : DEFAULT_CO2_ACID_ML;
          setReagentVolumeMl(targetVol);
          syncConfigRef.current({ reagentVolumeMl: targetVol });
          setDemoAnim({ ...prev, stepIndex: 5, progress: 0 });
        } else if (prev.stepIndex === 5) {
          setBottleSubmerged(true);
          setIsPlaying(true);
          setBanner({
            kind: 'success',
            text: '教師示範組裝完成並持續產氣中！先排淨初期空氣，再拖曳導管深入集氣瓶。',
          });
          setDemoAnim({ ...prev, active: false, stepIndex: 6, progress: 1 });
          return;
        }
      } else {
        setDemoAnim({ ...prev, progress: nextProgress });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [demoAnim.active, gasType]);

  const handleSelectGasType = useCallback((nextType: GasReactionType) => {
    setIsPlaying(false);
    setDemoAnim({ active: false, stepIndex: 0, progress: 0, speedMult: 1 });
    setPourAnim({ active: false, targetMl: 0, progress: 0 });
    setGasType(nextType);
    setReagentVolumeMl(0);
    setHasCatalyst(false);
    setSolidMassG(0);
    setStopperInserted(false);
    setTubeAttached(false);
    setThistleDepthRatio(0.48);
    setBottleSubmerged(false);
    setIsCollectingIntoBottle(false);
    setActiveTestTool(null);
    setLastTestResult(null);
    setBanner(null);
    setCollectionState(
      createInitialGasCollectionState(
        {
          gasType: nextType,
          reagentVolumeMl: 0,
          hasCatalyst: false,
          solidMassG: 0,
        },
        false,
      ),
    );
  }, []);

  const handleReset = useCallback(() => {
    handleSelectGasType(gasType);
  }, [gasType, handleSelectGasType]);

  // 教師示範抽屜：啟動移動器材組裝動畫（或於跳過時直接完成）
  const finishTeacherAssembleImmediately = useCallback(() => {
    const targetVol = gasType === 'O2' ? DEFAULT_O2_VOLUME_ML : DEFAULT_CO2_ACID_ML;
    const targetSolid = gasType === 'CO2' ? DEFAULT_CO2_MARBLE_G : 0;
    const targetCat = gasType === 'O2';
    setDemoAnim((d) => ({ ...d, active: false, stepIndex: 6, progress: 1 }));
    setPourAnim({ active: false, targetMl: targetVol, progress: 1 });
    setHasCatalyst(targetCat);
    setSolidMassG(targetSolid);
    setStopperInserted(true);
    setTubeAttached(true);
    setThistleDepthRatio(0.88);
    setReagentVolumeMl(targetVol);
    setBottleSubmerged(true);
    setIsCollectingIntoBottle(false);
    setActiveTestTool(null);
    setLastTestResult(null);
    setCollectionState(
      createInitialGasCollectionState(
        {
          gasType,
          reagentVolumeMl: targetVol,
          hasCatalyst: targetCat,
          solidMassG: targetSolid,
        },
        false,
      ),
    );
    setIsPlaying(true);
    setBanner({
      kind: 'success',
      text: '已完成吸濾瓶組裝與液封並持續產氣中！先排淨初期空氣，再拖曳導管深入集氣瓶。',
    });
    setShowTeacherDrawer(false);
  }, [gasType]);

  const handleTeacherQuickAssemble = useCallback(() => {
    setIsPlaying(false);
    setHasCatalyst(false);
    setSolidMassG(0);
    setStopperInserted(false);
    setTubeAttached(false);
    setThistleDepthRatio(0.48);
    setReagentVolumeMl(0);
    setBottleSubmerged(false);
    setIsCollectingIntoBottle(false);
    setActiveTestTool(null);
    setLastTestResult(null);
    setCollectionState(
      createInitialGasCollectionState(
        {
          gasType,
          reagentVolumeMl: 0,
          hasCatalyst: false,
          solidMassG: 0,
        },
        false,
      ),
    );
    setDemoAnim({ active: true, stepIndex: 0, progress: 0, speedMult: 1 });
    setBanner({
      kind: 'info',
      text: '教師示範動畫進行中：依序組裝吸濾瓶、橡皮塞、導氣管、調液封、緩慢注液與倒扣集氣瓶（可快轉或跳過）。',
    });
    setShowTeacherDrawer(false);
  }, [gasType]);

  const collectionStateRef = useRef(collectionState);
  collectionStateRef.current = collectionState;

  const advanceBySeconds = useCallback(
    (dtSec: number) => {
      if (!stopperInserted || !tubeAttached || reagentVolumeMl <= 0) {
        setBanner({
          kind: 'warning',
          text: '請先將橡皮塞與薊頭漏斗裝上吸濾瓶、將導氣管接上側管，並緩慢倒入液體藥品！',
        });
        return;
      }
      if (!leakCheck.isSealed && leakCheck.leakReason) {
        setBanner({ kind: 'warning', text: leakCheck.leakReason });
      }
      const effDt = dtSec * leakCheck.deliveryEfficiency;
      const next = stepGasCollectionState(
        {
          ...collectionStateRef.current,
          isCollectingIntoBottle: isCollectingIntoBottle && bottleSubmerged,
        },
        effDt,
      );
      setCollectionState(next);
      onRecordDataPoint?.({
        id: `m02-gas-${Date.now()}-${Math.round(next.elapsedTimeSec * 100)}`,
        t: Number(next.elapsedTimeSec.toFixed(2)),
        series: {
          collectedMl: Number(next.collectedTotalMl.toFixed(1)),
          rateMlPerSec: Number((next.rateMlPerSec * leakCheck.deliveryEfficiency).toFixed(2)),
        },
        note: `${next.gasType} 集氣`,
      });
      setBubblePhase((p) => (p + dtSec * 3.5) % 100);
    },
    [
      stopperInserted,
      tubeAttached,
      reagentVolumeMl,
      leakCheck,
      isCollectingIntoBottle,
      bottleSubmerged,
      onRecordDataPoint,
    ],
  );

  useEffect(() => {
    if (!playIntent) return;
    setIsPlaying(playIntent.isPlaying);
    setSpeed(playIntent.speed);
  }, [playIntent?.isPlaying, playIntent?.speed]);

  useEffect(() => {
    if (!playIntent) return;
    if (playIntent.stepCounter !== prevExternalStepRef.current) {
      prevExternalStepRef.current = playIntent.stepCounter;
      advanceBySeconds(1.0 * playIntent.speed);
    }
  }, [playIntent, advanceBySeconds]);

  useEffect(() => {
    if (!isPlaying) {
      lastTickRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = now;
      }
      const rawDt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;

      if (rawDt > 0) {
        // 課堂示範友善節奏（實時播放採 0.45× 模擬時間倍率，排空氣約 8 秒方便講解）
        const simDt = rawDt * speed * 0.45;
        const effDt = simDt * leakCheck.deliveryEfficiency;
        const next = stepGasCollectionState(
          {
            ...collectionStateRef.current,
            isCollectingIntoBottle: isCollectingIntoBottle && bottleSubmerged,
          },
          effDt,
        );
        setCollectionState(next);
        // 僅當藥品反應耗盡時才停止產氣；集滿或導管移出後反應仍持續產氣！
        if (next.remainingPotentialGasMl <= 1e-6) {
          setIsPlaying(false);
        }
        setBubblePhase((p) => (p + simDt * 4) % 100);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, leakCheck.deliveryEfficiency, isCollectingIntoBottle, bottleSubmerged]);

  useEffect(() => {
    onObservationChange?.({
      gasType: collectionState.gasType,
      hasCatalyst: collectionState.hasCatalyst,
      isApparatusSealed: leakCheck.isSealed,
      hasPurgedInitialAir: collectionState.hasPurgedInitialAir,
      collectedTotalMl: collectionState.collectedTotalMl,
      gasPurityRatio: collectionState.gasPurityRatio,
      lastTest: lastTestResult,
    });
  }, [collectionState, leakCheck.isSealed, lastTestResult, onObservationChange]);

  const handleRunTest = useCallback(
    (tool: GasTestTool) => {
      setIsPlaying(false);
      setActiveTestTool(tool);
      const evaluation = evaluateGasTest(collectionState, tool);
      setLastTestResult(evaluation);
      setBanner({
        kind: evaluation.isPositiveForTarget ? 'success' : 'info',
        text: `${evaluation.label}：${evaluation.description}`,
      });
    },
    [collectionState],
  );

  // 全域拖曳手勢處理
  useEffect(() => {
    if (!drag) return;

    const onMove = (e: PointerEvent) => {
      const pt = clientToSvg(e.clientX, e.clientY);
      setDrag((prev) => (prev ? { ...prev, x: pt.x, y: pt.y } : null));

      if (drag.item === 'thistle_depth') {
        // 寬鬆滑順的上下拖曳區間：y=55（高於液面）到 y=195（浸入液面下），對應 ratio 0.48..0.92
        const ratio = Math.max(0.48, Math.min(0.92, 0.48 + ((pt.y - 55) / 140) * 0.44));
        setThistleDepthRatio(ratio);
      } else if (drag.item === 'tube_exit') {
        const intoBottle = bottleSubmerged && pt.x >= 365;
        setIsCollectingIntoBottle(intoBottle);
        setCollectionState((curr) => ({ ...curr, isCollectingIntoBottle: intoBottle }));
      }
    };

    const onUp = (e: PointerEvent) => {
      const pt = clientToSvg(e.clientX, e.clientY);

      if (drag.item === 'solid_scoop') {
        if (pt.x >= 80 && pt.x <= 240 && pt.y >= 80 && pt.y <= 280) {
          if (gasType === 'O2') {
            setHasCatalyst(true);
            syncCollectionConfig({ hasCatalyst: true });
            setBanner({
              kind: 'info',
              text: '已加入二氧化錳 (MnO₂) 催化劑至吸濾瓶！請拖曳「單孔塞與薊頭漏斗」塞緊瓶口。',
            });
          } else {
            setSolidMassG(DEFAULT_CO2_MARBLE_G);
            syncCollectionConfig({ solidMassG: DEFAULT_CO2_MARBLE_G });
            setBanner({
              kind: 'info',
              text: '已加入大理石 (CaCO₃) 至吸濾瓶！請拖曳「單孔塞與薊頭漏斗」塞緊瓶口。',
            });
          }
        }
      } else if (drag.item === 'stopper_set') {
        if (pt.x >= 80 && pt.x <= 240 && pt.y >= 20 && pt.y <= 190) {
          setStopperInserted(true);
          setBanner({
            kind: 'info',
            text: '單孔橡皮塞與薊頭漏斗已裝上！請拖曳「橡皮導氣管」接上吸濾瓶側管，並將薊頭漏斗拉至液面下。',
          });
        }
      } else if (drag.item === 'delivery_tube') {
        if (pt.x >= 140 && pt.x <= 460 && pt.y >= 40 && pt.y <= 260) {
          setTubeAttached(true);
          setBanner({
            kind: 'info',
            text: '橡皮導氣管已接上吸濾瓶側管並從水槽上方伸入水中！現在可緩慢倒入液體藥品。',
          });
        }
      } else if (drag.item === 'reagent_bottle') {
        if (!stopperInserted) {
          setBanner({ kind: 'warning', text: '請先塞上單孔橡皮塞與薊頭漏斗，再由漏斗口緩慢倒入液體！' });
        } else if (pt.x >= 85 && pt.x <= 240 && pt.y >= 5 && pt.y <= 165) {
          const vol = gasType === 'O2' ? DEFAULT_O2_VOLUME_ML : DEFAULT_CO2_ACID_ML;
          setPourAnim({ active: true, targetMl: vol, progress: 0.02 });
          setBanner({
            kind: 'info',
            text: `正在緩慢倒入 ${gasType === 'O2' ? '雙氧水' : '稀鹽酸'}…（分次緩慢注入可避免反應過於劇烈）`,
          });
        }
      } else if (drag.item === 'water_bottle') {
        if (pt.x >= 285 && pt.x <= 515 && pt.y >= 55 && pt.y <= 280) {
          setBottleSubmerged(true);
          setBanner({
            kind: 'info',
            text: '裝滿水的廣口集氣瓶已倒扣於水槽！請先在水槽旁排氣，排淨後拖曳導氣管彎口伸入瓶口。',
          });
        }
      } else if (drag.item === 'splint_tool') {
        if (pt.x >= 520 && pt.x <= 675 && pt.y >= 30 && pt.y <= 255) {
          handleRunTest('glowing_splint');
        }
      } else if (drag.item === 'limewater_tool') {
        if (pt.x >= 520 && pt.x <= 675 && pt.y >= 30 && pt.y <= 255) {
          handleRunTest('limewater');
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
    gasType,
    stopperInserted,
    tubeAttached,
    thistleDepthRatio,
    bottleSubmerged,
    syncCollectionConfig,
    handleRunTest,
  ]);

  const startDrag = (item: GasDragItem, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const pt = clientToSvg(e.clientX, e.clientY);
    setDrag({ item, x: pt.x, y: pt.y });
  };

  const formattedRate = formatPhysicalState(rateInfo.rateState);
  const bottleFillFraction = Math.min(
    1,
    collectionState.collectedTotalMl / collectionState.bottleCapacityMl,
  );
  const isActivelyBubbling =
    (isPlaying || pourAnim.active) &&
    collectionState.rateMlPerSec > 0 &&
    collectionState.remainingPotentialGasMl > 0;

  const liquidLevelRatio = computeFlaskLiquidLevelRatio(reagentVolumeMl);
  const flaskLiquidTopY = 266 - liquidLevelRatio * 124;

  // 薊頭漏斗幾何：漏斗杯恆在橡皮塞 (y=102) 上方絕不陷入！
  // ratio 0.48 -> tipY = 198 (高於液面), ratio 0.92 -> tipY = 254 (浸入液面下近瓶底)
  // stem 總長 190 -> cupTopY 範圍 8..64, cupBottom 範圍 32..88 (恆留至少 14px 長管在橡皮塞上方)
  const thistleTipY = 137 + thistleDepthRatio * 127;
  const thistleCupTopY = thistleTipY - 190;
  const thistleGripY = thistleCupTopY + 34;

  // 廣口集氣瓶幾何（倒立於水槽中）
  const jarBodyTopY = 82;
  const jarMouthY = 216;
  const jarInnerH = jarMouthY - jarBodyTopY;
  const gasSpaceH = bottleFillFraction * jarInnerH;
  const waterLevelInJarY = jarBodyTopY + gasSpaceH;

  // 導氣管路徑：從吸濾瓶側管 (196, 134) 跨過水槽上緣進入水中；集氣時深入倒立廣口集氣瓶頸內 (y=194)！
  const tubeExitX = isCollectingIntoBottle && bottleSubmerged ? 406 : 336;
  const tubeExitY = isCollectingIntoBottle && bottleSubmerged ? 194 : 230;
  const tubePathD =
    isCollectingIntoBottle && bottleSubmerged
      ? 'M 196 134 L 228 134 Q 252 134 268 118 Q 288 100 306 122 Q 320 142 320 176 L 320 242 Q 320 256 340 256 L 392 256 Q 406 256 406 238 L 406 194'
      : 'M 196 134 L 228 134 Q 252 134 268 118 Q 288 100 306 122 Q 320 142 320 176 L 320 236 Q 320 248 330 248 Q 336 248 336 230';

  const nextHint = useMemo(() => {
    if (gasType === 'O2' && !hasCatalyst)
      return '拖曳「MnO₂ 藥匙」加入吸濾瓶（亦可不加催化劑對照速率）';
    if (gasType === 'CO2' && solidMassG <= 0)
      return '拖曳「大理石」放入吸濾瓶';
    if (!stopperInserted) return '拖曳「單孔塞＋薊頭漏斗」塞緊吸濾瓶口';
    if (!tubeAttached) return '拖曳「橡皮導氣管」接上吸濾瓶側管（從水槽上方進入水中）';
    if (pourAnim.active) return '正在緩慢傾倒液體藥品，觀察液面平順上升…';
    if (reagentVolumeMl <= 0)
      return `拖曳「${gasType === 'O2' ? '雙氧水' : '稀鹽酸'}瓶」至薊頭漏斗口緩慢倒水`;
    if (!leakCheck.isSealed)
      return '按住薊頭漏斗上的「⇅ 深度拉柄」往下拖曳，使管口浸入液面下形成液封！';
    if (!bottleSubmerged) return '拖曳「滿水集氣瓶」倒扣放入水槽中';
    if (!collectionState.hasPurgedInitialAir)
      return `按下方「開始反應／單步」先在水槽旁排淨初期空氣 (${collectionState.initialAirDeadVolumeMl} mL)`;
    if (!isCollectingIntoBottle)
      return '初期空氣已排淨！拖曳水中導氣管彎口移至集氣瓶口下方集氣';
    if (collectionState.collectedTotalMl < 20)
      return '持續集氣至至少 20 mL（可按「開始反應」或「單步 +1s」）';
    return '集氣完成！拖曳右側「餘燼線香」或「石灰水滴管」進檢驗瓶測試';
  }, [
    gasType,
    hasCatalyst,
    solidMassG,
    stopperInserted,
    tubeAttached,
    pourAnim.active,
    reagentVolumeMl,
    leakCheck.isSealed,
    bottleSubmerged,
    collectionState.hasPurgedInitialAir,
    collectionState.collectedTotalMl,
    isCollectingIntoBottle,
  ]);

  return (
    <div
      data-testid="m02-sub1-gas-collection"
      className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      {/* 精簡頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-300 bg-white px-2 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              data-testid="m02-select-gas-o2"
              aria-pressed={gasType === 'O2'}
              onClick={() => handleSelectGasType('O2')}
              className={`min-h-[44px] min-w-[44px] rounded-lg px-3 text-xs font-bold whitespace-nowrap ${
                gasType === 'O2'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              氧氣 O₂ 製備
            </button>
            <button
              type="button"
              data-testid="m02-select-gas-co2"
              aria-pressed={gasType === 'CO2'}
              onClick={() => handleSelectGasType('CO2')}
              className={`min-h-[44px] min-w-[44px] rounded-lg px-3 text-xs font-bold whitespace-nowrap ${
                gasType === 'CO2'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              二氧化碳 CO₂ 製備
            </button>
          </div>

          <span
            data-testid="m02-seal-status-badge"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-extrabold ${
              leakCheck.isSealed
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-amber-300 bg-amber-50 text-amber-950'
            }`}
          >
            {leakCheck.isSealed ? '✓ 裝置已液封' : '⚠ 待組裝／未液封'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m02-gas-hint-toggle"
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
            data-testid="m02-gas-reagent-popover-toggle"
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
            data-testid="m02-gas-reset-btn"
            onClick={handleReset}
            aria-label="重設"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* ==================== 全幅吸濾瓶排水集氣動手實驗工作檯 ==================== */}
      <div className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
        {/* 讀數指標與步驟提示 */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs font-extrabold sm:text-sm">
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-slate-900">
              速率{' '}
              <span data-testid="m02-gas-rate-value" className="text-teal-800">
                {formattedRate.text}
              </span>
            </span>
            <span className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-sky-950">
              已集{' '}
              <span data-testid="m02-gas-collected-value">
                {collectionState.collectedTotalMl.toFixed(1)} mL
              </span>
            </span>
            <span className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-teal-950">
              純度{' '}
              <span data-testid="m02-gas-purity-value">
                {collectionState.collectedTotalMl > 0
                  ? `${Math.round(collectionState.gasPurityRatio * 100)}%`
                  : '0%'}
              </span>
            </span>
            <span
              data-testid="m02-purge-status-badge"
              className={`rounded-full border px-2.5 py-0.5 font-sans text-xs font-extrabold ${
                collectionState.hasPurgedInitialAir
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              {collectionState.hasPurgedInitialAir
                ? '✓ 初期空氣已排淨'
                : `排氣 ${collectionState.purgedAirMl.toFixed(0)}/${collectionState.initialAirDeadVolumeMl} mL`}
            </span>
          </div>

          {showHints ? (
            <div className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-3 py-0.5 text-xs font-bold text-sky-950">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-700" aria-hidden="true" />
              <span>{nextHint}</span>
            </div>
          ) : null}
        </div>

        {/* 互動 SVG 裝置舞台 */}
        <div className="flex flex-1 min-h-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-gradient-to-b from-slate-50 to-slate-100/80 p-1">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full max-h-full select-none"
            style={{ touchAction: 'none' }}
            role="img"
            aria-label="吸濾瓶氣體製備器材組裝與排水集氣擬真互動工作檯"
          >
            <defs>
              <linearGradient id="m02-gas-glass" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
                <stop offset="28%" stopColor="#f8fafc" stopOpacity="0.45" />
                <stop offset="82%" stopColor="#e2e8f0" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#cbd5e1" stopOpacity="0.72" />
              </linearGradient>
              {/* 廣口集氣瓶裁剪路徑（倒立形狀：平底在上、縮頸廣口在下） */}
              <clipPath id="m02-inverted-jar-clip">
                <path d="M 374 84 L 438 84 Q 446 84 446 94 L 446 176 Q 446 188 430 194 L 428 216 L 384 216 L 382 194 Q 366 188 366 176 L 366 94 Q 366 84 374 84 Z" />
              </clipPath>
            </defs>

            {/* 桌面 */}
            <rect x="0" y="274" width={SVG_W} height="46" fill="#e2e8f0" />
            <line x1="0" y1="274" x2={SVG_W} y2="274" stroke="#94a3b8" strokeWidth="2" />

            {/* === 左側器材托盤（5 件器材依序拖曳組裝） === */}
            <rect x="6" y="8" width="84" height="260" rx="12" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.8" />
            <text x="48" y="24" textAnchor="middle" fill="#475569" fontSize="10" fontWeight="800">
              器材藥品盤
            </text>

            {/* 1. 固體藥匙 */}
            {(gasType === 'O2' ? !hasCatalyst : solidMassG <= 0) ? (
              <g
                data-testid="m02-gas-drag-solid"
                transform={drag?.item === 'solid_scoop' ? `translate(${drag.x - 32}, ${drag.y - 22})` : 'translate(14, 30)'}
                onPointerDown={(e) => startDrag('solid_scoop', e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect x="0" y="0" width="68" height="42" rx="8" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.5" />
                <line x1="12" y1="18" x2="46" y2="18" stroke="#64748b" strokeWidth="3.2" strokeLinecap="round" />
                <ellipse cx="49" cy="16" rx="8" ry="4.5" fill={gasType === 'O2' ? '#1e293b' : '#cbd5e1'} stroke="#334155" strokeWidth="1.2" />
                <text x="34" y="36" textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="800">
                  {gasType === 'O2' ? 'MnO₂ 藥匙' : '大理石'}
                </text>
              </g>
            ) : null}

            {/* 2. 單孔橡皮塞＋薊頭漏斗 */}
            {!stopperInserted ? (
              <g
                data-testid="m02-gas-drag-stopper"
                transform={drag?.item === 'stopper_set' ? `translate(${drag.x - 32}, ${drag.y - 22})` : 'translate(14, 78)'}
                onPointerDown={(e) => startDrag('stopper_set', e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect x="0" y="0" width="68" height="42" rx="8" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.5" />
                <polygon points="24,16 44,16 41,25 27,25" fill="#475569" />
                <path d="M 28 4 L 40 4 L 36 12 L 36 28 L 32 28 L 32 12 Z" fill="#ffffff" stroke="#0284c7" strokeWidth="1.5" />
                <text x="34" y="37" textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="800">
                  塞與薊頭漏斗
                </text>
              </g>
            ) : null}

            {/* 3. 橡皮導氣管（接吸濾瓶側管） */}
            {!tubeAttached ? (
              <g
                data-testid="m02-gas-drag-tube"
                transform={drag?.item === 'delivery_tube' ? `translate(${drag.x - 32}, ${drag.y - 22})` : 'translate(14, 126)'}
                onPointerDown={(e) => startDrag('delivery_tube', e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect x="0" y="0" width="68" height="42" rx="8" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1.5" />
                <path d="M 12 22 Q 26 6 40 18 T 56 20" fill="none" stroke="#64748b" strokeWidth="4.5" strokeLinecap="round" />
                <path d="M 12 22 Q 26 6 40 18 T 56 20" fill="none" stroke="#e2e8f0" strokeWidth="1.8" strokeLinecap="round" />
                <text x="34" y="37" textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="800">
                  橡皮導氣管
                </text>
              </g>
            ) : null}

            {/* 4. 試劑瓶（雙氧水 / 稀鹽酸） */}
            {reagentVolumeMl <= 0 && !pourAnim.active ? (
              <g
                data-testid="m02-gas-drag-reagent"
                transform={drag?.item === 'reagent_bottle' ? `translate(${drag.x - 32}, ${drag.y - 22}) rotate(38 34 21)` : 'translate(14, 174)'}
                onPointerDown={(e) => startDrag('reagent_bottle', e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect x="0" y="0" width="68" height="42" rx="8" fill="#f0f9ff" stroke="#38bdf8" strokeWidth="1.5" />
                <rect x="25" y="6" width="18" height="20" rx="3" fill="#ffffff" stroke="#0369a1" strokeWidth="1.6" />
                <rect x="27" y="15" width="14" height="9" fill="#7dd3fc" />
                <text x="34" y="37" textAnchor="middle" fill="#0369a1" fontSize="9.5" fontWeight="800">
                  {gasType === 'O2' ? '雙氧水' : '稀鹽酸'}
                </text>
              </g>
            ) : null}

            {/* 5. 滿水廣口集氣瓶 */}
            {!bottleSubmerged ? (
              <g
                data-testid="m02-gas-drag-bottle"
                transform={drag?.item === 'water_bottle' ? `translate(${drag.x - 32}, ${drag.y - 22})` : 'translate(14, 222)'}
                onPointerDown={(e) => startDrag('water_bottle', e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect x="0" y="0" width="68" height="42" rx="8" fill="#f0f9ff" stroke="#38bdf8" strokeWidth="1.5" />
                <path d="M 27 5 L 41 5 L 41 11 L 45 15 L 45 26 L 23 26 L 23 15 L 27 11 Z" fill="#7dd3fc" stroke="#1e293b" strokeWidth="1.5" />
                <text x="34" y="37" textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="800">
                  廣口集氣瓶
                </text>
              </g>
            ) : null}

            {/* === 中左：吸濾瓶（含右側玻璃側管） === */}
            <g data-testid="m02-gas-filter-flask">
              {/* 吸濾瓶本體＋側管 */}
              <path
                d="M 140 112 L 182 112 L 182 128 L 198 128 L 198 139 L 182 139 L 182 146 L 228 256 Q 232 268 218 270 L 104 270 Q 90 268 94 256 L 140 146 Z"
                fill="url(#m02-gas-glass)"
                stroke="#334155"
                strokeWidth="2.6"
                strokeLinejoin="round"
              />
              {/* 吸濾瓶口翻唇 */}
              <rect x="135" y="108" width="52" height="6" rx="3" fill="#f8fafc" stroke="#334155" strokeWidth="2" />
              {/* 側管接頭提示 */}
              {!tubeAttached && showHints ? (
                <circle cx="198" cy="134" r="10" fill="#e0f2fe" fillOpacity="0.7" stroke="#0284c7" strokeWidth="1.8" strokeDasharray="3 2" />
              ) : null}
              <text x="161" y="289" textAnchor="middle" fill="#334155" fontSize="11.5" fontWeight="800">
                吸濾瓶（側管出氣）
              </text>
            </g>

            {/* 吸濾瓶內液體 */}
            {reagentVolumeMl > 0 ? (
              <path
                d={`M ${140 - (268 - flaskLiquidTopY) * 0.4} ${flaskLiquidTopY} L ${182 + (268 - flaskLiquidTopY) * 0.4} ${flaskLiquidTopY} L 226 256 Q 229 266 218 268 L 104 268 Q 93 266 96 256 Z`}
                fill={gasType === 'O2' ? '#bae6fd' : '#e0f2fe'}
                fillOpacity="0.86"
              />
            ) : null}

            {/* 固體藥品 (MnO2 或大理石) */}
            {gasType === 'O2' && hasCatalyst ? (
              <g data-testid="svg-catalyst-mno2">
                <ellipse cx="161" cy="261" rx="34" ry="5.5" fill="#1e293b" />
                <circle cx="142" cy="259" r="3.4" fill="#0f172a" />
                <circle cx="158" cy="258" r="3.8" fill="#0f172a" />
                <circle cx="174" cy="260" r="3.4" fill="#0f172a" />
              </g>
            ) : gasType === 'CO2' && solidMassG > 0 ? (
              <g data-testid="svg-marble-caCO3">
                <polygon points="132,263 144,250 160,254 154,265" fill="#cbd5e1" stroke="#475569" strokeWidth="1.3" />
                <polygon points="160,264 170,248 188,252 184,265" fill="#e2e8f0" stroke="#475569" strokeWidth="1.3" />
              </g>
            ) : null}

            {/* 吸濾瓶內緩慢產氣氣泡 */}
            {reagentVolumeMl > 0 && collectionState.rateMlPerSec > 0 ? (
              <g>
                {[0, 1, 2, 3].map((idx) => {
                  const rise = (bubblePhase * 10 + idx * 14) % Math.max(18, 258 - flaskLiquidTopY);
                  return (
                    <circle
                      key={idx}
                      cx={146 + idx * 10}
                      cy={258 - rise}
                      r={isActivelyBubbling ? 3.2 : 2}
                      fill="#ffffff"
                      stroke="#0284c7"
                      strokeWidth="1.2"
                      opacity={isActivelyBubbling ? 0.9 : 0.45}
                    />
                  );
                })}
              </g>
            ) : null}

            {/* 單孔橡皮塞與好拖曳的薊頭漏斗 */}
            {stopperInserted ? (
              <g data-testid="m02-gas-assembled-stopper">
                <polygon points="139,102 183,102 179,122 143,122" fill="#475569" />

                {/* 倒水動畫：傾斜的試劑瓶＋流入薊頭漏斗與長管的水柱（手動倒水或教師示範第 4 步） */}
                {pourAnim.active || (demoAnim.active && demoAnim.stepIndex === 4) ? (
                  <g data-testid="m02-gas-pouring-anim">
                    <g transform={`translate(${184}, ${Math.max(4, thistleCupTopY - 20)}) rotate(-52 18 18)`}>
                      <rect x="6" y="4" width="24" height="34" rx="4" fill="#ffffff" stroke="#0369a1" strokeWidth="2" />
                      <rect
                        x="8"
                        y={12 + (pourAnim.active ? pourAnim.progress : demoAnim.progress) * 20}
                        width="20"
                        height={Math.max(3, (1 - (pourAnim.active ? pourAnim.progress : demoAnim.progress)) * 24)}
                        fill="#38bdf8"
                      />
                    </g>
                    {/* 傾斜水柱落入漏斗並沿長管緩緩流入瓶底 */}
                    <path
                      d={`M 184 ${Math.max(18, thistleCupTopY - 4)} Q 165 ${thistleCupTopY + 6} 161 ${thistleCupTopY + 18} L 161 ${Math.min(264, thistleTipY + 10)}`}
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="3.2"
                      strokeDasharray="7 4"
                      strokeDashoffset={-bubblePhase * 5}
                    />
                  </g>
                ) : null}

                {/* 薊頭漏斗（真實鬱金香球狀薊頭杯身＋細長直管，含顯眼好拖的「⇅」把手） */}
                <g
                  data-testid="m02-gas-thistle-handle"
                  onPointerDown={(e) => startDrag('thistle_depth', e)}
                  className="cursor-ns-resize"
                >
                  {/* 寬大透明命中區方便觸控／滑鼠直接拖拉 */}
                  <rect x="128" y={Math.max(4, thistleCupTopY - 10)} width="66" height={246} fill="transparent" />
                  {/* 鬱金香薊頭杯身（頂部略外翻、中段圓弧膨出、底部平滑收束為細長直管） */}
                  <path
                    d={`M 146 ${thistleCupTopY} C 148 ${thistleCupTopY + 4}, 145 ${thistleCupTopY + 16}, 150 ${thistleCupTopY + 24} C 154 ${thistleCupTopY + 30}, 157 ${thistleCupTopY + 31}, 157 ${thistleCupTopY + 36} L 157 ${thistleTipY} L 165 ${thistleTipY} L 165 ${thistleCupTopY + 36} C 165 ${thistleCupTopY + 31}, 168 ${thistleCupTopY + 30}, 172 ${thistleCupTopY + 24} C 177 ${thistleCupTopY + 16}, 174 ${thistleCupTopY + 4}, 176 ${thistleCupTopY} Z`}
                    fill="url(#m02-gas-glass)"
                    stroke={leakCheck.isSealed || reagentVolumeMl <= 0 ? '#0369a1' : '#dc2626'}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                  {/* 薊頭口緣橢圓與玻璃反光 */}
                  <ellipse
                    cx="161"
                    cy={thistleCupTopY}
                    rx="15"
                    ry="3.2"
                    fill="#f8fafc"
                    stroke={leakCheck.isSealed || reagentVolumeMl <= 0 ? '#0369a1' : '#dc2626'}
                    strokeWidth="1.8"
                  />
                  <path
                    d={`M 151 ${thistleCupTopY + 7} Q 150 ${thistleCupTopY + 16} 154 ${thistleCupTopY + 22}`}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="2"
                    strokeLinecap="round"
                    opacity="0.85"
                  />
                  {/* 明確的雙向拖曳拉柄 */}
                  <g transform={`translate(110, ${Math.max(22, thistleGripY)})`}>
                    <rect
                      x="0"
                      y="-13"
                      width="36"
                      height="26"
                      rx="13"
                      fill={leakCheck.isSealed || reagentVolumeMl <= 0 ? '#0284c7' : '#dc2626'}
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                    <text x="18" y="4" textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="900">
                      ⇅
                    </text>
                  </g>

                  {/* 漏氣動畫與狀態標語 */}
                  {reagentVolumeMl > 0 && !leakCheck.isSealed ? (
                    <g>
                      <circle cx="157" cy={Math.max(10, thistleCupTopY - 8)} r="4" fill="#fca5a5" stroke="#dc2626" strokeWidth="1.2" />
                      <circle cx="166" cy={Math.max(6, thistleCupTopY - 16)} r="3" fill="#fca5a5" stroke="#dc2626" strokeWidth="1.2" />
                      <text x="161" y="306" textAnchor="middle" fill="#dc2626" fontSize="11" fontWeight="800">
                        ⚠ 未浸入液面下（漏氣！向下拖 ⇅）
                      </text>
                    </g>
                  ) : (
                    <text x="161" y="306" textAnchor="middle" fill="#0f766e" fontSize="11" fontWeight="800">
                      {reagentVolumeMl > 0 ? '✓ 液封完成' : '可拖 ⇅ 調整漏斗深度'}
                    </text>
                  )}
                </g>
              </g>
            ) : null}

            {/* === 中間：透明水槽 === */}
            <rect x="294" y="162" width="216" height="110" rx="4" fill="#ffffff" stroke="#334155" strokeWidth="2.6" />
            <rect x="296" y="188" width="212" height="82" fill="#bae6fd" fillOpacity="0.62" />
            <line x1="296" y1="188" x2="508" y2="188" stroke="#0284c7" strokeWidth="2" />

            {/* 倒立「廣口集氣瓶」（真實瓶肩、瓶頸、瓶口翻唇，不再像可樂罐） */}
            {bottleSubmerged ? (
              <g data-testid="svg-collection-bottle">
                {/* 瓶內氣體與水柱（嚴格裁切於廣口瓶輪廓內） */}
                <g clipPath="url(#m02-inverted-jar-clip)">
                  <rect
                    x="364"
                    y={jarBodyTopY}
                    width="84"
                    height={Math.max(0, gasSpaceH)}
                    fill={
                      collectionState.gasPurityRatio < 0.75 && collectionState.collectedTotalMl > 0
                        ? '#fef3c7'
                        : gasType === 'O2'
                          ? '#ecfeff'
                          : '#f1f5f9'
                    }
                  />
                  {jarMouthY - waterLevelInJarY > 1 ? (
                    <rect
                      x="364"
                      y={waterLevelInJarY}
                      width="84"
                      height={Math.max(0, jarMouthY - waterLevelInJarY + 4)}
                      fill="#7dd3fc"
                      fillOpacity="0.76"
                    />
                  ) : null}
                  <line x1="366" y1={waterLevelInJarY} x2="446" y2={waterLevelInJarY} stroke="#0369a1" strokeWidth="2.2" />
                </g>

                {/* 廣口集氣瓶玻璃外框（平底在上、圓弧瓶肩、縮口頸部、翻唇瓶口在下） */}
                <path
                  d="M 374 84 L 438 84 Q 446 84 446 94 L 446 176 Q 446 188 430 194 L 428 214 L 433 214 L 433 219 L 379 219 L 379 214 L 384 214 L 382 194 Q 366 188 366 176 L 366 94 Q 366 84 374 84 Z"
                  fill="url(#m02-gas-glass)"
                  fillOpacity="0.35"
                  stroke="#1e293b"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                />
                {/* 玻璃垂直反光條 */}
                <line x1="376" y1="94" x2="376" y2="174" stroke="#ffffff" strokeWidth="3.5" strokeLinecap="round" opacity="0.75" />
                <text x="406" y="68" textAnchor="middle" fill="#0f172a" fontSize="13" fontWeight="800">
                  廣口集氣瓶 {collectionState.collectedTotalMl.toFixed(0)} / {collectionState.bottleCapacityMl} mL
                </text>
              </g>
            ) : showHints ? (
              <path
                d="M 374 84 L 438 84 Q 446 84 446 94 L 446 176 Q 446 188 430 194 L 428 216 L 384 216 L 382 194 Q 366 188 366 176 L 366 94 Q 366 84 374 84 Z"
                fill="#e0f2fe"
                fillOpacity="0.4"
                stroke="#0284c7"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
            ) : null}

            {/* 橡皮導氣管：從吸濾瓶側管跨過水槽上方進入水中（可直接在水中左右拖曳彎口！） */}
            {tubeAttached ? (
              <g data-testid="m02-gas-delivery-tube">
                <path
                  d={tubePathD}
                  fill="none"
                  stroke="#475569"
                  strokeWidth="7.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={tubePathD}
                  fill="none"
                  stroke="#e2e8f0"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* 可拖曳的玻璃導管彎口（不再是一個孤立的圓點） */}
                <g
                  data-testid="m02-tube-drag-handle"
                  onPointerDown={(e) => startDrag('tube_exit', e)}
                  className="cursor-ew-resize"
                >
                  <circle cx={tubeExitX} cy={236} r={28} fill="transparent" />
                  <rect
                    x={tubeExitX - 18}
                    y={246}
                    width="36"
                    height="18"
                    rx="9"
                    fill={isCollectingIntoBottle && bottleSubmerged ? '#0284c7' : '#d97706'}
                    stroke="#ffffff"
                    strokeWidth="1.6"
                  />
                  <text x={tubeExitX} y={259} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="900">
                    ⇆
                  </text>
                </g>
              </g>
            ) : null}

            {/* 水中導氣管出口氣泡 */}
            {stopperInserted && tubeAttached && leakCheck.isSealed && collectionState.rateMlPerSec > 0 && collectionState.remainingPotentialGasMl > 0 ? (
              <g>
                {[0, 1, 2].map((idx) => {
                  const bx = tubeExitX + (idx - 1) * 5;
                  const maxRise = isCollectingIntoBottle && bottleSubmerged ? Math.max(16, tubeExitY - waterLevelInJarY) : 38;
                  const rise = (bubblePhase * 15 + idx * 14) % maxRise;
                  return (
                    <circle
                      key={idx}
                      cx={bx}
                      cy={tubeExitY - rise}
                      r={isActivelyBubbling ? 4.2 : 2.5}
                      fill="#ffffff"
                      stroke="#0284c7"
                      strokeWidth="1.4"
                      opacity={isActivelyBubbling ? 0.95 : 0.45}
                    />
                  );
                })}
              </g>
            ) : null}

            {/* === 右側：氣體檢驗檯（廣口集氣瓶正立特寫） === */}
            <g transform="translate(524, 14)">
              <rect x="0" y="0" width="148" height="252" rx="14" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2" />
              <text x="74" y="20" textAnchor="middle" fill="#0f172a" fontSize="13" fontWeight="800">
                氣體檢驗瓶
              </text>
              {/* 正立廣口集氣瓶輪廓 + 玻璃片 */}
              <rect x="44" y="28" width="60" height="5" rx="2" fill="#94a3b8" />
              <path
                d="M 52 33 L 96 33 L 96 46 Q 112 52 112 64 L 112 142 Q 112 150 102 150 L 46 150 Q 36 150 36 142 L 36 64 Q 36 52 52 46 Z"
                fill="#f8fafc"
                stroke="#334155"
                strokeWidth="2.4"
              />

              {activeTestTool === 'glowing_splint' ? (
                <g data-testid="svg-test-glowing-splint">
                  <line x1="74" y1="20" x2="74" y2="112" stroke="#92400e" strokeWidth="4" strokeLinecap="round" />
                  {lastTestResult?.outcome === 'reignited' ? (
                    <>
                      <ellipse cx="74" cy="116" rx="13" ry="18" fill="#f97316" opacity="0.9" />
                      <ellipse cx="74" cy="118" rx="7" ry="10" fill="#fde047" />
                      <text x="74" y="168" textAnchor="middle" fill="#c2410c" fontSize="12" fontWeight="800">
                        劇烈復燃！
                      </text>
                    </>
                  ) : lastTestResult?.outcome === 'extinguished' ? (
                    <>
                      <circle cx="74" cy="114" r="3.5" fill="#475569" />
                      <text x="74" y="168" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="800">
                        火星熄滅
                      </text>
                    </>
                  ) : (
                    <text x="74" y="168" textAnchor="middle" fill="#92400e" fontSize="11" fontWeight="800">
                      氣量／純度不足
                    </text>
                  )}
                </g>
              ) : activeTestTool === 'limewater' ? (
                <g data-testid="svg-test-limewater">
                  <rect
                    x="39"
                    y="114"
                    width="70"
                    height="34"
                    rx="4"
                    fill={lastTestResult?.outcome === 'turned_cloudy' ? '#e2e8f0' : '#e0f2fe'}
                    fillOpacity={lastTestResult?.outcome === 'turned_cloudy' ? 0.96 : 0.72}
                  />
                  {lastTestResult?.outcome === 'turned_cloudy' ? (
                    <text x="74" y="168" textAnchor="middle" fill="#0f172a" fontSize="12" fontWeight="800">
                      變混濁沉澱
                    </text>
                  ) : lastTestResult?.outcome === 'remained_clear' ? (
                    <text x="74" y="168" textAnchor="middle" fill="#0369a1" fontSize="12" fontWeight="800">
                      維持澄清
                    </text>
                  ) : (
                    <text x="74" y="168" textAnchor="middle" fill="#92400e" fontSize="11" fontWeight="800">
                      氣量／純度不足
                    </text>
                  )}
                </g>
              ) : (
                <text x="74" y="168" textAnchor="middle" fill="#64748b" fontSize="11" fontWeight="700">
                  拖曳下方工具進瓶檢驗
                </text>
              )}

              {/* 可拖曳工具 1：餘燼線香 */}
              <g
                data-testid="m02-gas-drag-splint"
                transform={
                  drag?.item === 'splint_tool'
                    ? `translate(${drag.x - 524 - 32}, ${drag.y - 14 - 24})`
                    : 'translate(8, 184)'
                }
                onPointerDown={(e) => startDrag('splint_tool', e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect x="0" y="0" width="62" height="56" rx="8" fill="#fff7ed" stroke="#fb923c" strokeWidth="1.6" />
                <line x1="16" y1="30" x2="44" y2="14" stroke="#92400e" strokeWidth="3.5" strokeLinecap="round" />
                <circle cx="46" cy="13" r="4" fill="#ea580c" />
                <text x="31" y="48" textAnchor="middle" fill="#9a3412" fontSize="10.5" fontWeight="800">
                  餘燼線香
                </text>
              </g>

              {/* 可拖曳工具 2：澄清石灰水滴管 */}
              <g
                data-testid="m02-gas-drag-limewater"
                transform={
                  drag?.item === 'limewater_tool'
                    ? `translate(${drag.x - 524 - 32}, ${drag.y - 14 - 24})`
                    : 'translate(78, 184)'
                }
                onPointerDown={(e) => startDrag('limewater_tool', e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect x="0" y="0" width="62" height="56" rx="8" fill="#f0f9ff" stroke="#38bdf8" strokeWidth="1.6" />
                <ellipse cx="31" cy="12" rx="6" ry="7" fill="#0284c7" />
                <polygon points="27,18 35,18 33,34 29,34" fill="#ffffff" stroke="#0369a1" strokeWidth="1.5" />
                <text x="31" y="48" textAnchor="middle" fill="#0369a1" fontSize="10.5" fontWeight="800">
                  石灰水
                </text>
              </g>
            </g>
            {/* 教師示範飛行移動組裝動畫覆蓋層 */}
            {demoAnim.active ? (
              <g data-testid="m02-gas-demo-moving-item" pointerEvents="none">
                {demoAnim.stepIndex === 0 ? (
                  <g
                    transform={`translate(${48 + demoAnim.progress * 113}, ${51 + demoAnim.progress * 145}) rotate(${demoAnim.progress * 35})`}
                  >
                    <line x1="-22" y1="0" x2="12" y2="0" stroke="#64748b" strokeWidth="3.8" strokeLinecap="round" />
                    <ellipse cx="15" cy="-2" rx="9" ry="5" fill={gasType === 'O2' ? '#1e293b' : '#cbd5e1'} stroke="#334155" strokeWidth="1.2" />
                  </g>
                ) : demoAnim.stepIndex === 1 ? (
                  <g transform={`translate(${48 + demoAnim.progress * 113}, ${99 + demoAnim.progress * 13})`}>
                    <polygon points="-20,-6 20,-6 16,12 -16,12" fill="#475569" />
                    <path d="M -14 -56 C -12 -52, -14 -40, -10 -34 C -6 -28, -4 -26, -4 -22 L -4 62 L 4 62 L 4 -22 C 4 -26, 6 -28, 10 -34 C 14 -40, 12 -52, 14 -56 Z" fill="#f8fafc" stroke="#0369a1" strokeWidth="2" />
                  </g>
                ) : demoAnim.stepIndex === 2 ? (
                  <g transform={`translate(${48 + demoAnim.progress * 170}, ${147 - demoAnim.progress * 14})`}>
                    <path d="M -24 6 Q 0 -16 26 2 T 56 12" fill="none" stroke="#475569" strokeWidth="6" strokeLinecap="round" />
                    <path d="M -24 6 Q 0 -16 26 2 T 56 12" fill="none" stroke="#e2e8f0" strokeWidth="2.4" strokeLinecap="round" />
                  </g>
                ) : demoAnim.stepIndex === 5 ? (
                  <g transform={`translate(${48 + demoAnim.progress * 358}, ${243 - demoAnim.progress * 90})`}>
                    <path d="M -32 -56 L 32 -56 Q 40 -56 40 -46 L 40 24 Q 40 36 24 42 L 22 62 L -22 62 L -24 42 Q -40 36 -40 24 L -40 -46 Q -40 -56 -32 -56 Z" fill="#7dd3fc" fillOpacity="0.65" stroke="#1e293b" strokeWidth="2.4" />
                  </g>
                ) : null}
              </g>
            ) : null}
          </svg>
        </div>

        {/* 底部播放與回饋列（含教師示範快轉／跳過控制） */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {demoAnim.active ? (
              <>
                <button
                  type="button"
                  data-testid="m02-gas-demo-speed-btn"
                  onClick={() =>
                    setDemoAnim((d) => ({
                      ...d,
                      speedMult: d.speedMult === 1 ? 2 : d.speedMult === 2 ? 4 : 1,
                    }))
                  }
                  className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-indigo-400 bg-indigo-50 px-3 text-xs font-extrabold text-indigo-950 hover:bg-indigo-100"
                >
                  <span>示範快轉 {demoAnim.speedMult}×</span>
                </button>
                <button
                  type="button"
                  data-testid="m02-gas-demo-skip-btn"
                  onClick={finishTeacherAssembleImmediately}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-slate-800 px-3 text-xs font-bold text-white hover:bg-slate-900"
                >
                  <span>跳過動畫</span>
                </button>
              </>
            ) : null}
            <button
              type="button"
              data-testid="m02-gas-play-btn"
              onClick={() => {
                if (!stopperInserted || !tubeAttached || reagentVolumeMl <= 0) {
                  setBanner({
                    kind: 'warning',
                    text: '請先組裝橡皮塞與薊頭漏斗、接上側管導氣管，並倒入液體藥品！',
                  });
                  return;
                }
                setIsPlaying((p) => !p);
              }}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white hover:bg-teal-800"
            >
              {isPlaying ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
              <span>{isPlaying ? '暫停反應' : '開始反應'}</span>
            </button>

            <button
              type="button"
              data-testid="m02-gas-step-btn"
              onClick={() => advanceBySeconds(1.0)}
              className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <StepForward className="h-4 w-4" aria-hidden="true" />
              <span>單步 +1s</span>
            </button>
          </div>

          {banner ? (
            <div
              data-testid="m02-gas-test-feedback"
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                banner.kind === 'warning'
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : banner.kind === 'success'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-sky-200 bg-sky-50 text-sky-950'
              }`}
            >
              {banner.kind === 'warning' ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
              )}
              <span>{banner.text}</span>
            </div>
          ) : null}
        </div>
      </div>

      {/* 右上角收合：教師示範／微調抽屜 */}
      {showTeacherDrawer ? (
        <div
          data-testid="m02-gas-reagent-popover"
          className="absolute right-2 top-14 z-30 w-[min(92vw,370px)] rounded-2xl border border-slate-300 bg-white p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-bold text-slate-900">教師示範與藥品微調</span>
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
              data-testid="m02-gas-quick-assemble-btn"
              onClick={handleTeacherQuickAssemble}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 font-bold text-white hover:bg-teal-800"
            >
              <Wrench className="h-4 w-4" aria-hidden="true" />
              <span>一鍵組裝吸濾瓶裝置並注液（教師示範）</span>
            </button>

            {gasType === 'O2' ? (
              <button
                type="button"
                data-testid="m02-catalyst-toggle"
                aria-pressed={hasCatalyst}
                onClick={() => {
                  const next = !hasCatalyst;
                  setHasCatalyst(next);
                  setCollectionState((c) => ({ ...c, hasCatalyst: next }));
                }}
                className={`min-h-[44px] w-full rounded-xl border px-3 font-bold ${
                  hasCatalyst
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                    : 'border-amber-400 bg-amber-50 text-amber-950'
                }`}
              >
                {hasCatalyst ? 'MnO₂ 催化劑：已加入（快）' : 'MnO₂ 催化劑：未加入（極慢對照）'}
              </button>
            ) : null}

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
              <label className="flex items-center justify-between gap-2">
                <span>
                  {gasType === 'O2' ? '雙氧水' : '稀鹽酸'} ({reagentVolumeMl.toFixed(0)} mL)
                </span>
                <input
                  type="range"
                  min={0}
                  max={50}
                  step={5}
                  value={reagentVolumeMl}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setReagentVolumeMl(v);
                    syncCollectionConfig({ reagentVolumeMl: v });
                  }}
                  className="h-11 w-36 cursor-pointer accent-sky-700"
                />
              </label>

              {gasType === 'CO2' ? (
                <label className="flex items-center justify-between gap-2">
                  <span>大理石 ({solidMassG} g)</span>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    step={2}
                    value={solidMassG}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setSolidMassG(v);
                      syncCollectionConfig({ solidMassG: v });
                    }}
                    className="h-11 w-36 cursor-pointer accent-slate-700"
                  />
                </label>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
