import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  LineChart,
  Pin,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Thermometer,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatPhysicalState,
  physicalValue,
  type DataPoint,
} from '../../types/simulation';
import {
  M02_SOLUTES,
  computeCoolingCrystallization,
  computeWeightPercentConcentration,
  evaluateSolutionSaturation,
  getSolubilityCurveSeries,
  type SaturationStatus,
  type SoluteId,
} from './m02Engine';

export interface CoolingComparisonSnapshot {
  soluteId: SoluteId;
  initialTempC: number;
  finalTempC: number;
  addedSoluteG: number;
  waterMassG: number;
  newlyCrystallizedG: number;
  totalPrecipitateG: number;
  isSoluteMassConserved: boolean;
  initialStatus: SaturationStatus;
  finalStatus: SaturationStatus;
  initialDissolvedG: number;
  finalDissolvedG: number;
}

export interface SubExpSolubilityObservation {
  soluteId: SoluteId;
  addedSoluteG: number;
  waterMassG: number;
  temperatureC: number;
  solutionMassG: number;
  actualConcentrationPct: number;
  status: SaturationStatus;
  precipitateG: number;
  solubilityPer100gWater: number;
  coolingVerified: CoolingComparisonSnapshot | null;
}

export interface SubExpSolubilityLabProps {
  onRecordDataPoint?: (point: DataPoint) => void;
  onObservationChange?: (obs: SubExpSolubilityObservation) => void;
}

type Sub3Stage = 'prepare' | 'solubility';
type SolDragItem =
  | 'scoop_big'
  | 'scoop_small'
  | 'water_big'
  | 'water_small'
  | 'lamp'
  | 'ice_bath'
  | 'stir_rod';

interface SolDragSession {
  item: SolDragItem;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
}

interface EmpiricalPoint {
  id: string;
  soluteId: SoluteId;
  tempC: number;
  solubilityPer100g: number;
}

const SOLUTE_ORDER: readonly SoluteId[] = ['KNO3', 'NaCl', 'sugar'] as const;
const QUICK_TEMPS_C: readonly number[] = [0, 20, 40, 60, 80, 100] as const;

const CHART_W = 480;
const CHART_H = 248;
const PAD_L = 50;
const PAD_R = 16;
const PAD_T = 16;
const PAD_B = 34;
const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;

const LAB_W = 320;
const LAB_H = 264;
const EMPTY_BEAKER_TARE_G = 85.0;

function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function SubExpSolubilityLab({
  onRecordDataPoint,
  onObservationChange,
}: SubExpSolubilityLabProps) {
  const [stage, setStage] = useState<Sub3Stage>('prepare');
  const [soluteId, setSoluteId] = useState<SoluteId>('NaCl');
  const [addedSoluteG, setAddedSoluteG] = useState<number>(0);
  const [waterMassG, setWaterMassG] = useState<number>(0);
  const [temperatureC, setTemperatureC] = useState<number>(25);

  // 電子天平去皮歸零（預設已去皮顯示淨重，也可按歸零重新扣除當前重）
  const [tareOffsetG, setTareOffsetG] = useState<number>(EMPTY_BEAKER_TARE_G);
  // 攪拌溶解進度 (0=剛投入未攪拌, 1=已充分攪拌達該溫溶解平衡)
  const [stirProgress, setStirProgress] = useState<number>(1);

  // 階段 2：熱源／冰浴、實測描點與理論曲線對照開關（預設關閉理論曲線，讓學生先實測描點）
  const [thermalSource, setThermalSource] = useState<'none' | 'lamp' | 'ice'>('none');
  const [empiricalPoints, setEmpiricalPoints] = useState<EmpiricalPoint[]>([]);
  const [showTheoryCurves, setShowTheoryCurves] = useState<boolean>(false);

  const [coolingInitialTempC, setCoolingInitialTempC] = useState<number>(80);
  const [coolingFinalTempC, setCoolingFinalTempC] = useState<number>(20);
  const [coolingSnapshot, setCoolingSnapshot] =
    useState<CoolingComparisonSnapshot | null>(null);

  const [showHints, setShowHints] = useState<boolean>(true);
  const [showTeacherDrawer, setShowTeacherDrawer] = useState<boolean>(false);
  const [drag, setDrag] = useState<SolDragSession | null>(null);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [animPhase, setAnimPhase] = useState<number>(0);

  const labSvgRef = useRef<SVGSVGElement | null>(null);

  const soluteMeta = M02_SOLUTES[soluteId];

  const saturationResult = useMemo(
    () =>
      evaluateSolutionSaturation({
        soluteId,
        temperatureC,
        addedSoluteG,
        waterMassG,
      }),
    [soluteId, temperatureC, addedSoluteG, waterMassG],
  );

  // 實際呈現的已溶解量會隨攪拌進度平順趨近平衡值（未攪拌時大部分固體暫沉杯底，攪拌後才逐漸溶解！）
  const effectiveDissolvedG =
    waterMassG > 0 ? saturationResult.dissolvedG * stirProgress : 0;
  const effectiveUndissolvedG = Math.max(0, addedSoluteG - effectiveDissolvedG);

  const totalMixedMassG = useMemo(() => {
    const conc = computeWeightPercentConcentration({
      soluteMassG: effectiveDissolvedG,
      solventMassG: waterMassG,
    });
    return {
      solutionMassG: conc.solutionMassG,
      percentState: conc.percentState,
      rawTotalMassG: addedSoluteG + waterMassG,
    };
  }, [effectiveDissolvedG, addedSoluteG, waterMassG]);

  const balanceDisplayG = Math.max(
    0,
    EMPTY_BEAKER_TARE_G + addedSoluteG + waterMassG - tareOffsetG,
  );

  const addedPer100gWater = useMemo(
    () => (waterMassG > 0 ? (addedSoluteG / waterMassG) * 100 : 0),
    [addedSoluteG, waterMassG],
  );

  const curvesBySolute = useMemo(
    () => ({
      KNO3: getSolubilityCurveSeries('KNO3', 10),
      NaCl: getSolubilityCurveSeries('NaCl', 10),
      sugar: getSolubilityCurveSeries('sugar', 10),
    }),
    [],
  );

  useEffect(() => {
    onObservationChange?.({
      soluteId,
      addedSoluteG,
      waterMassG,
      temperatureC,
      solutionMassG:
        saturationResult.precipitateG > 1e-6
          ? saturationResult.dissolvedG + waterMassG
          : addedSoluteG + waterMassG,
      actualConcentrationPct: saturationResult.actualConcentrationPct,
      status: saturationResult.status,
      precipitateG: saturationResult.precipitateG,
      solubilityPer100gWater: saturationResult.solubilityPer100gWater,
      coolingVerified: coolingSnapshot,
    });
  }, [
    soluteId,
    addedSoluteG,
    waterMassG,
    temperatureC,
    saturationResult,
    coolingSnapshot,
    onObservationChange,
  ]);

  // 熱源／冰浴平滑改變溫度＋結晶飄落動畫
  useEffect(() => {
    if (thermalSource === 'none') return;
    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.08, (now - lastNow) / 1000);
      lastNow = now;
      setAnimPhase((p) => (p + dt * 6) % 100);
      setTemperatureC((prev) => {
        const delta = thermalSource === 'lamp' ? dt * 12 : -dt * 12;
        const next = clampNumber(round1(prev + delta), 0, 100);
        if ((thermalSource === 'lamp' && next >= 100) || (thermalSource === 'ice' && next <= 0)) {
          setThermalSource('none');
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [thermalSource]);

  const clientToLabSvg = useCallback((clientX: number, clientY: number) => {
    const svg = labSvgRef.current;
    if (!svg) return { x: LAB_W / 2, y: LAB_H / 2 };
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      return { x: svgPt.x, y: svgPt.y };
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: LAB_W / 2, y: LAB_H / 2 };
    return {
      x: ((clientX - rect.left) / rect.width) * LAB_W,
      y: ((clientY - rect.top) / rect.height) * LAB_H,
    };
  }, []);

  useEffect(() => {
    if (!drag) return;

    const onMove = (e: PointerEvent) => {
      const pt = clientToLabSvg(e.clientX, e.clientY);
      setDrag((prev) => {
        if (!prev) return null;
        if (prev.item === 'stir_rod' && waterMassG > 0 && addedSoluteG > 0) {
          const inBeaker = pt.x >= 96 && pt.x <= 228 && pt.y >= 42 && pt.y <= 198;
          if (inBeaker) {
            const dist = Math.hypot(pt.x - prev.lastX, pt.y - prev.lastY);
            if (dist > 2) {
              setAnimPhase((p) => (p + dist * 0.15) % 100);
              setStirProgress((sp) => {
                const next = Math.min(1, sp + dist / 750);
                if (next >= 1 && sp < 1) {
                  setActionNote('攪拌完成！溶液已達該溫度之溶解平衡，可觀察最終濃度 P%。');
                }
                return next;
              });
            }
          }
        }
        return { ...prev, x: pt.x, y: pt.y, lastX: pt.x, lastY: pt.y };
      });
    };

    const onUp = (e: PointerEvent) => {
      const pt = clientToLabSvg(e.clientX, e.clientY);
      const overBeaker = pt.x >= 80 && pt.x <= 240 && pt.y >= 10 && pt.y <= 205;
      const underBeaker = pt.x >= 80 && pt.x <= 240 && pt.y >= 150 && pt.y <= 264;

      if ((drag.item === 'scoop_big' || drag.item === 'scoop_small') && overBeaker) {
        const deltaG = drag.item === 'scoop_big' ? 10 : 1;
        setAddedSoluteG((prev) => clampNumber(round1(prev + deltaG), 0, 500));
        setStirProgress((prev) => (waterMassG > 0 ? Math.min(prev, 0.15) : 0));
        setCoolingSnapshot(null);
        setActionNote(
          `已舀入 +${deltaG} g ${soluteMeta.nameZh.split('（')[0]}！${waterMassG > 0 ? '固體暫沉杯底，請拖曳「玻棒攪拌」加速溶解並觀察濃度上升！' : '請接著倒入純水。'}`,
        );
      } else if ((drag.item === 'water_big' || drag.item === 'water_small') && overBeaker) {
        const deltaW = drag.item === 'water_big' ? 20 : 5;
        setWaterMassG((prev) => clampNumber(round1(prev + deltaW), 0, 300));
        setStirProgress((prev) => (addedSoluteG > 0 ? Math.min(prev, 0.15) : 1));
        setCoolingSnapshot(null);
        setActionNote(
          `已加入 +${deltaW} g 純水！${addedSoluteG > 0 ? '請拖曳「玻棒攪拌」觀察固體溶解與濃度 P% 變化！' : '觀察電子天平總重同步增加。'}`,
        );
      } else if (drag.item === 'lamp') {
        if (underBeaker) {
          setThermalSource('lamp');
          setStirProgress(1);
          setActionNote('已點燃酒精燈持續升溫（觀察杯底沉澱隨溫度升高逐漸重新溶解）。');
        } else {
          setThermalSource((t) => (t === 'lamp' ? 'none' : t));
        }
      } else if (drag.item === 'ice_bath') {
        if (underBeaker) {
          setThermalSource('ice');
          setStirProgress(1);
          setActionNote('已放入冰塊浴杯降溫（觀察過飽和溶質析出結晶並飄落杯底）。');
        } else {
          setThermalSource((t) => (t === 'ice' ? 'none' : t));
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
  }, [drag, clientToLabSvg, soluteMeta.nameZh, waterMassG, addedSoluteG]);

  const startDrag = (item: SolDragItem, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const pt = clientToLabSvg(e.clientX, e.clientY);
    setDrag({ item, x: pt.x, y: pt.y, lastX: pt.x, lastY: pt.y });
  };

  const handleSwitchStage = (nextStage: Sub3Stage) => {
    setStage(nextStage);
    setThermalSource('none');
    if (nextStage === 'solubility' && waterMassG <= 0) {
      setSoluteId('KNO3');
      setWaterMassG(100);
      setAddedSoluteG(40);
      setTemperatureC(20);
      setStirProgress(1);
    }
  };

  const handleSelectSolute = useCallback((nextId: SoluteId) => {
    setSoluteId(nextId);
    setCoolingSnapshot(null);
    setThermalSource('none');
  }, []);

  const handleEmptyBeaker = useCallback(() => {
    setAddedSoluteG(0);
    setWaterMassG(0);
    setStirProgress(1);
    setCoolingSnapshot(null);
    setThermalSource('none');
    setTareOffsetG(EMPTY_BEAKER_TARE_G);
    setActionNote('已倒空並洗淨燒杯，電子天平歸零為 0.0 g。');
  }, []);

  const handleTareBalance = useCallback(() => {
    setTareOffsetG(EMPTY_BEAKER_TARE_G + addedSoluteG + waterMassG);
    setActionNote('電子天平已去皮歸零（0.0 g）。');
  }, [addedSoluteG, waterMassG]);

  const handleReset = useCallback(() => {
    setSoluteId(stage === 'prepare' ? 'NaCl' : 'KNO3');
    setAddedSoluteG(stage === 'prepare' ? 0 : 40);
    setWaterMassG(stage === 'prepare' ? 0 : 100);
    setTemperatureC(25);
    setTareOffsetG(EMPTY_BEAKER_TARE_G);
    setStirProgress(1);
    setThermalSource('none');
    setEmpiricalPoints([]);
    setShowTheoryCurves(false);
    setCoolingSnapshot(null);
    setActionNote(null);
  }, [stage]);

  const handleRecordEmpiricalPoint = useCallback(() => {
    if (waterMassG <= 0 || saturationResult.state.kind !== 'value') {
      setActionNote('請先加入純水並在 0–100°C 內操作，才能記錄飽和點！');
      return;
    }
    if (saturationResult.status === 'unsaturated') {
      setActionNote('目前溶液尚未飽和！請繼續加溶質直到剛出現沉澱（飽和狀態），再記錄該溫度溶解度點。');
      return;
    }
    const solVal = round1(saturationResult.solubilityPer100gWater);
    const tVal = round1(temperatureC);
    setEmpiricalPoints((prev) => {
      const filtered = prev.filter(
        (p) => !(p.soluteId === soluteId && Math.abs(p.tempC - tVal) < 2),
      );
      return [
        ...filtered,
        { id: `emp-${soluteId}-${tVal}-${Date.now()}`, soluteId, tempC: tVal, solubilityPer100g: solVal },
      ].sort((a, b) => a.tempC - b.tempC);
    });
    onRecordDataPoint?.({
      id: `m02-emp-${soluteId}-${Date.now()}`,
      t: tVal,
      series: {
        solubility: physicalValue(solVal, { unit: 'g/100g水', precision: 1 }),
      },
      note: `實測 ${soluteMeta.nameZh.split('（')[0]} 飽和點 (${tVal}°C)`,
    });
    setActionNote(`已記錄實測飽和點：${tVal}°C 下每 100 g 水最多可溶 ${solVal.toFixed(1)} g！`);
  }, [waterMassG, saturationResult, temperatureC, soluteId, soluteMeta.nameZh, onRecordDataPoint]);

  const handleSetSaturatedAtCurrentTemp = useCallback(() => {
    if (saturationResult.state.kind !== 'value') return;
    setAddedSoluteG(round1(saturationResult.maxSolubleG));
    setStirProgress(1);
    setCoolingSnapshot(null);
  }, [saturationResult]);

  const handleSyncCurveToPlotter = useCallback(() => {
    if (!onRecordDataPoint) return;
    const series = curvesBySolute[soluteId];
    const nowTag = Date.now();
    series.forEach((pt, idx) => {
      onRecordDataPoint({
        id: `m02-curve-${soluteId}-${pt.tempC}-${nowTag}-${idx}`,
        t: pt.tempC,
        series: {
          solubility: physicalValue(round1(pt.gramsPer100gWater), {
            unit: 'g/100g水',
            precision: 1,
          }),
        },
        note: `${soluteMeta.nameZh} 飽和溶解度 (${pt.tempC}°C)`,
      });
    });
  }, [onRecordDataPoint, curvesBySolute, soluteId, soluteMeta.nameZh]);

  const handleRunCoolingComparison = useCallback(() => {
    const res = computeCoolingCrystallization({
      soluteId,
      initialTempC: coolingInitialTempC,
      finalTempC: coolingFinalTempC,
      addedSoluteG,
      waterMassG,
    });
    if (res.crystallizedState.kind !== 'value') return;

    const snapshot: CoolingComparisonSnapshot = {
      soluteId,
      initialTempC: coolingInitialTempC,
      finalTempC: coolingFinalTempC,
      addedSoluteG,
      waterMassG,
      newlyCrystallizedG: res.newlyCrystallizedG,
      totalPrecipitateG: res.totalPrecipitateG,
      isSoluteMassConserved: res.isSoluteMassConserved,
      initialStatus: res.initialState.status,
      finalStatus: res.finalState.status,
      initialDissolvedG: res.initialState.dissolvedG,
      finalDissolvedG: res.finalState.dissolvedG,
    };

    setCoolingSnapshot(snapshot);
    setThermalSource('none');
    setStirProgress(1);
    setTemperatureC(clampNumber(coolingFinalTempC, 0, 100));
    setShowTheoryCurves(true);
    setActionNote(
      `降溫對照完成（${coolingInitialTempC}°C → ${coolingFinalTempC}°C）：新析出 ${res.newlyCrystallizedG.toFixed(1)} g（溶質質量守恆 ✓）`,
    );

    if (onRecordDataPoint) {
      const nowTag = Date.now();
      onRecordDataPoint({
        id: `m02-cool-end-${nowTag}`,
        t: coolingFinalTempC,
        series: {
          solubility: physicalValue(round1(res.finalState.solubilityPer100gWater), {
            unit: 'g/100g水',
            precision: 1,
          }),
          dissolvedG: physicalValue(round1(res.finalState.dissolvedG), {
            unit: 'g',
            precision: 1,
          }),
        },
        note: `降溫終點 ${coolingFinalTempC}°C：析出 ${res.newlyCrystallizedG.toFixed(1)} g`,
      });
    }
  }, [soluteId, coolingInitialTempC, coolingFinalTempC, addedSoluteG, waterMassG, onRecordDataPoint]);

  const yAxisMax = soluteId === 'sugar' ? 500 : 260;
  const yTicks =
    soluteId === 'sugar' ? [0, 100, 200, 300, 400, 500] : [0, 50, 100, 150, 200, 250];
  const xToPx = (t: number) => PAD_L + (clampNumber(t, 0, 100) / 100) * PLOT_W;
  const yToPx = (g: number) =>
    PAD_T + PLOT_H - (clampNumber(g, 0, yAxisMax) / yAxisMax) * PLOT_H;

  const activeEmpiricalPoints = useMemo(
    () => empiricalPoints.filter((p) => p.soluteId === soluteId),
    [empiricalPoints, soluteId],
  );

  const formattedPercent = formatPhysicalState(totalMixedMassG.percentState);
  const isOutOfTempRange =
    saturationResult.state.kind === 'unmodeled' || temperatureC < 0 || temperatureC > 100;

  const waterHeightPx = waterMassG > 0 ? clampNumber(26 + (waterMassG / 200) * 76, 22, 102) : 0;
  const crystalHeightPx =
    effectiveUndissolvedG > 0.05
      ? clampNumber(6 + Math.sqrt(effectiveUndissolvedG) * 1.6, 6, 28)
      : 0;
  const thermometerFillPx = clampNumber((temperatureC / 100) * 86, 3, 86);

  return (
    <div
      data-testid="m02-sub3-solubility"
      className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      {/* 頂部精簡分階段列 + 溶質切換 + 教師示範抽屜 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-300 bg-white px-2 py-1 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 兩階段切換 */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50/70 p-0.5" role="tablist" aria-label="子實驗 3 探究階段">
            <button
              type="button"
              role="tab"
              data-testid="m02-sub3-stage-prepare"
              aria-selected={stage === 'prepare'}
              onClick={() => handleSwitchStage('prepare')}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold whitespace-nowrap ${
                stage === 'prepare'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-950 hover:bg-white'
              }`}
            >
              <Scale className="h-3.5 w-3.5" aria-hidden="true" />
              <span>1. 電子天平定濃度配製</span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="m02-sub3-stage-solubility"
              aria-selected={stage === 'solubility'}
              onClick={() => handleSwitchStage('solubility')}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold whitespace-nowrap ${
                stage === 'solubility'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-950 hover:bg-white'
              }`}
            >
              <Thermometer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>2. 飽和溶解度曲線探究</span>
            </button>
          </div>

          {/* 溶質切換 */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5">
            {SOLUTE_ORDER.map((id) => {
              const meta = M02_SOLUTES[id];
              const isSelected = soluteId === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`m02-sub3-solute-${id}`}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectSolute(id)}
                  className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 text-xs font-bold whitespace-nowrap ${
                    isSelected
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {meta.nameZh.split('（')[0]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m02-sub3-hint-toggle"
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
            data-testid="m02-sub3-plot-curve-btn"
            onClick={handleSyncCurveToPlotter}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            <LineChart className="h-3.5 w-3.5" aria-hidden="true" />
            <span>同步圖表</span>
          </button>

          <button
            type="button"
            data-testid="m02-sub3-teacher-drawer-btn"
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
            data-testid="m02-sub3-reset-btn"
            onClick={handleReset}
            aria-label="重設"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* ==================== 雙欄主舞台（左：擬真實驗檯 ｜ 右：濃度解析或探索描點曲線） ==================== */}
      <div className="relative flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
        {/* 教室投影大字讀數條 */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs font-extrabold sm:text-sm">
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-slate-900">
              投入 {addedSoluteG.toFixed(1)}g ＋ 水 {waterMassG.toFixed(0)}g ＝{' '}
              <span data-testid="m02-sub3-total-mass">
                {totalMixedMassG.rawTotalMassG.toFixed(1)} g
              </span>
            </span>
            <span className="rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-0.5 text-teal-950">
              P% ={' '}
              <span data-testid="m02-sub3-concentration-pct">
                {isOutOfTempRange ? '—' : formattedPercent.text}
              </span>
            </span>
            <span className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-amber-950">
              沉澱{' '}
              <span data-testid="m02-sub3-precipitate">
                {isOutOfTempRange ? '—' : `${saturationResult.precipitateG.toFixed(2)} g`}
              </span>
            </span>
          </div>

          <span
            data-testid="m02-sub3-status-badge"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${
              isOutOfTempRange
                ? 'border-slate-300 bg-slate-100 text-slate-900'
                : saturationResult.status === 'oversaturated_precipitate'
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : saturationResult.status === 'saturated'
                    ? 'border-teal-300 bg-teal-50 text-teal-950'
                    : 'border-sky-300 bg-sky-50 text-sky-950'
            }`}
          >
            {isOutOfTempRange ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                限 0–100°C
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {waterMassG <= 0 ? '尚未加水' : `${saturationResult.statusLabelZh}（上限 ${saturationResult.maxSolubleG.toFixed(1)} g）`}
              </>
            )}
          </span>
        </div>

        <div className="grid flex-1 min-h-0 grid-cols-1 gap-2 sm:grid-cols-12">
          {/* 左：擬真手勢實驗檯（階段 1 = 電子天平配藥檯；階段 2 = 熱冷溶解度探究檯） */}
          <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-gradient-to-b from-slate-50 to-slate-100/80 p-1 sm:col-span-6">
            <svg
              ref={labSvgRef}
              viewBox={`0 0 ${LAB_W} ${LAB_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="flex-1 min-h-0 w-full select-none"
              style={{ touchAction: 'none' }}
              role="img"
              aria-label={stage === 'prepare' ? '電子天平定濃度溶液配製實驗檯' : '溫度與飽和溶解度結晶探究實驗檯'}
            >
              <rect x="0" y="232" width={LAB_W} height="32" fill="#e2e8f0" />
              <line x1="0" y1="232" x2={LAB_W} y2="232" stroke="#94a3b8" strokeWidth="2" />

              {/* 中央燒杯與溫度計先繪製（確保所有拖曳投料器材永遠在燒杯前方、不被遮擋！） */}
              <g transform="translate(96, 22)">
                <text x="64" y="10" textAnchor="middle" fill="#0f172a" fontSize="13" fontWeight="800">
                  {soluteMeta.nameZh.split('（')[0]} ({soluteMeta.formula})
                </text>
                {waterMassG > 0 && addedSoluteG > 0 && stirProgress < 0.99 ? (
                  <text x="64" y="21" textAnchor="middle" fill="#0284c7" fontSize="9.5" fontWeight="800">
                    溶解中 {Math.round(stirProgress * 100)}%（拖曳玻棒攪拌）
                  </text>
                ) : null}

                <path
                  d="M 10 24 Q 14 24 14 30 L 14 148 Q 14 158 24 158 L 104 158 Q 114 158 114 148 L 114 24"
                  fill="#ffffff"
                  stroke="#334155"
                  strokeWidth="2.8"
                />
                <line x1="22" y1="32" x2="22" y2="146" stroke="#ffffff" strokeWidth="3.5" strokeLinecap="round" opacity="0.8" />

                {waterHeightPx > 0 ? (
                  <rect
                    x="17"
                    y={155 - waterHeightPx}
                    width="94"
                    height={waterHeightPx}
                    rx="4"
                    fill={
                      soluteId === 'KNO3'
                        ? '#e0f2fe'
                        : soluteId === 'sugar'
                          ? '#fef3c7'
                          : '#dbeafe'
                    }
                    fillOpacity="0.85"
                  />
                ) : null}

                {/* 攪拌水流渦線（拖曳玻璃棒攪拌時即時出現） */}
                {drag?.item === 'stir_rod' && waterHeightPx > 0 ? (
                  <g stroke="#0284c7" strokeWidth="1.6" fill="none" opacity="0.55">
                    <path d={`M 30 ${136 - waterHeightPx * 0.45} Q 64 ${144 - waterHeightPx * 0.45 + Math.sin(animPhase) * 4} 98 ${136 - waterHeightPx * 0.45}`} />
                    <path d={`M 34 ${146 - waterHeightPx * 0.25} Q 64 ${138 - waterHeightPx * 0.25 + Math.cos(animPhase) * 4} 94 ${146 - waterHeightPx * 0.25}`} />
                  </g>
                ) : null}

                {/* 已溶解粒子（數量與不透明度隨攪拌進度真實增加！） */}
                {effectiveDissolvedG > 0.1
                  ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => {
                      const visibleCount = Math.max(1, Math.round(stirProgress * 10));
                      if (i >= visibleCount) return null;
                      const cx = 28 + ((i * 23 + (drag?.item === 'stir_rod' ? Math.sin(animPhase + i) * 6 : 0)) % 72);
                      const cy = 144 - ((i * 19) % Math.max(18, waterHeightPx - 14));
                      return (
                        <circle key={i} cx={cx} cy={cy} r={3} fill={soluteMeta.colorHex} opacity={0.4 + stirProgress * 0.5} />
                      );
                    })
                  : null}

                {/* 降溫結晶飄落動畫 */}
                {thermalSource === 'ice' && crystalHeightPx > 0 ? (
                  <g fill="#ffffff" stroke={soluteMeta.colorHex} strokeWidth="1.2">
                    {[0, 1, 2, 3].map((idx) => (
                      <rect
                        key={idx}
                        x={34 + idx * 18}
                        y={82 + ((animPhase * 4 + idx * 19) % 58)}
                        width="5"
                        height="5"
                        rx="1"
                      />
                    ))}
                  </g>
                ) : null}

                {/* 杯底沉澱／未溶晶體層（未攪拌時較高、攪拌時逐漸縮小！） */}
                {crystalHeightPx > 0 ? (
                  <g data-testid="svg-solubility-precipitate">
                    <path
                      d={`M 20 155 Q 64 ${155 - crystalHeightPx * 1.45} 108 155 Z`}
                      fill={soluteMeta.colorHex}
                      opacity={0.9}
                    />
                    <rect x="44" y="145" width="7" height="7" fill="#ffffff" opacity="0.88" />
                    <rect x="64" y="142" width="8" height="8" fill="#ffffff" opacity="0.88" />
                    <rect x="82" y="146" width="6" height="6" fill="#ffffff" opacity="0.88" />
                  </g>
                ) : null}

                {/* 階段 1：電子天平 */}
                {stage === 'prepare' ? (
                  <g data-testid="m02-sub3-digital-balance" transform="translate(-8, 160)">
                    <rect x="10" y="0" width="124" height="7" rx="3" fill="#94a3b8" stroke="#334155" strokeWidth="1.6" />
                    <path d="M 4 7 L 140 7 L 148 48 Q 148 54 140 54 L 4 54 Q -4 54 -4 48 Z" fill="#f8fafc" stroke="#334155" strokeWidth="2.2" />
                    <rect x="14" y="15" width="116" height="28" rx="5" fill="#0f172a" stroke="#475569" strokeWidth="1.5" />
                    <text
                      data-testid="m02-sub3-balance-lcd"
                      x="122"
                      y="35"
                      textAnchor="end"
                      fill="#4ade80"
                      fontFamily="ui-monospace, monospace"
                      fontSize="17"
                      fontWeight="900"
                    >
                      {balanceDisplayG.toFixed(1)} g
                    </text>
                    <text x="20" y="34" fill="#94a3b8" fontSize="9.5" fontWeight="700">
                      淨重
                    </text>
                  </g>
                ) : thermalSource === 'lamp' ? (
                  <g onClick={() => setThermalSource('none')} className="cursor-pointer">
                    <ellipse cx="64" cy="176" rx="11" ry="15" fill="#f97316" opacity="0.92" />
                    <ellipse cx="64" cy="178" rx="6" ry="9" fill="#fde047" />
                    <rect x="46" y="188" width="36" height="20" rx="4" fill="#f1f5f9" stroke="#334155" strokeWidth="1.8" />
                  </g>
                ) : thermalSource === 'ice' ? (
                  <g onClick={() => setThermalSource('none')} className="cursor-pointer">
                    <rect x="18" y="162" width="92" height="44" rx="6" fill="#bae6fd" fillOpacity="0.82" stroke="#0284c7" strokeWidth="2" />
                    <rect x="28" y="172" width="14" height="14" rx="2" fill="#ffffff" stroke="#0284c7" strokeWidth="1.4" />
                    <rect x="56" y="178" width="14" height="14" rx="2" fill="#ffffff" stroke="#0284c7" strokeWidth="1.4" />
                    <rect x="84" y="170" width="14" height="14" rx="2" fill="#ffffff" stroke="#0284c7" strokeWidth="1.4" />
                  </g>
                ) : showHints ? (
                  <text x="64" y="200" textAnchor="middle" fill="#64748b" fontSize="10" fontWeight="700">
                    拖曳酒精燈／冰浴至此處調溫
                  </text>
                ) : null}
              </g>

              {/* 右側溫度計 */}
              <g transform="translate(268, 24)">
                <rect x="12" y="0" width="12" height="106" rx="6" fill="#ffffff" stroke="#334155" strokeWidth="2" />
                <circle cx="18" cy="114" r="12" fill="#ef4444" stroke="#334155" strokeWidth="2" />
                <rect x="15" y={100 - thermometerFillPx} width="6" height={thermometerFillPx + 10} rx="2" fill="#ef4444" />
                <text x="18" y="144" textAnchor="middle" fill="#0f172a" fontFamily="ui-monospace, monospace" fontSize="13" fontWeight="800">
                  {temperatureC.toFixed(0)}°C
                </text>
              </g>

              {/* 所有可拖曳投料／攪拌器材繪於最上層（確保拖過燒杯時永遠顯示在前景不被擋住！） */}
              <g
                data-testid="m02-sub3-drag-scoop"
                transform={drag?.item === 'scoop_big' ? `translate(${drag.x - 32}, ${drag.y - 20}) rotate(22 33 22)` : 'translate(8, 12)'}
                onPointerDown={(e) => startDrag('scoop_big', e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect x="0" y="0" width="66" height="44" rx="8" fill="#ffffff" stroke="#0d9488" strokeWidth="1.6" />
                <line x1="10" y1="19" x2="45" y2="19" stroke="#64748b" strokeWidth="3.2" strokeLinecap="round" />
                <ellipse cx="49" cy="17" rx="9" ry="5" fill={soluteMeta.colorHex} />
                <text x="33" y="38" textAnchor="middle" fill="#0f766e" fontSize="9.5" fontWeight="800">
                  大藥匙 +10g
                </text>
              </g>

              <g
                data-testid="m02-sub3-drag-scoop-small"
                transform={drag?.item === 'scoop_small' ? `translate(${drag.x - 32}, ${drag.y - 20}) rotate(22 33 22)` : 'translate(8, 62)'}
                onPointerDown={(e) => startDrag('scoop_small', e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect x="0" y="0" width="66" height="44" rx="8" fill="#ffffff" stroke="#14b8a6" strokeWidth="1.5" />
                <line x1="14" y1="19" x2="46" y2="19" stroke="#94a3b8" strokeWidth="2.4" strokeLinecap="round" />
                <ellipse cx="48" cy="18" rx="5.5" ry="3.5" fill={soluteMeta.colorHex} />
                <text x="33" y="38" textAnchor="middle" fill="#0f766e" fontSize="9.5" fontWeight="800">
                  小藥匙 +1g
                </text>
              </g>

              {stage === 'prepare' ? (
                <>
                  <g
                    data-testid="m02-sub3-drag-water"
                    transform={drag?.item === 'water_big' ? `translate(${drag.x - 32}, ${drag.y - 20}) rotate(30 33 22)` : 'translate(8, 112)'}
                    onPointerDown={(e) => startDrag('water_big', e)}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <rect x="0" y="0" width="66" height="44" rx="8" fill="#f0f9ff" stroke="#0284c7" strokeWidth="1.6" />
                    <rect x="25" y="6" width="16" height="22" rx="2" fill="#ffffff" stroke="#0369a1" strokeWidth="1.6" />
                    <rect x="27" y="13" width="12" height="13" fill="#7dd3fc" />
                    <text x="33" y="38" textAnchor="middle" fill="#0369a1" fontSize="9.5" fontWeight="800">
                      量筒 +20g
                    </text>
                  </g>

                  <g
                    data-testid="m02-sub3-drag-water-small"
                    transform={drag?.item === 'water_small' ? `translate(${drag.x - 32}, ${drag.y - 20})` : 'translate(8, 162)'}
                    onPointerDown={(e) => startDrag('water_small', e)}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <rect x="0" y="0" width="66" height="44" rx="8" fill="#f0f9ff" stroke="#38bdf8" strokeWidth="1.5" />
                    <ellipse cx="33" cy="10" rx="5" ry="6" fill="#0284c7" />
                    <polygon points="30,15 36,15 34.5,27 31.5,27" fill="#ffffff" stroke="#0369a1" strokeWidth="1.4" />
                    <text x="33" y="38" textAnchor="middle" fill="#0369a1" fontSize="9.5" fontWeight="800">
                      滴管 +5g水
                    </text>
                  </g>
                </>
              ) : (
                <>
                  <g
                    data-testid="m02-sub3-drag-lamp"
                    transform={drag?.item === 'lamp' ? `translate(${drag.x - 32}, ${drag.y - 20})` : 'translate(8, 112)'}
                    onPointerDown={(e) => startDrag('lamp', e)}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <rect x="0" y="0" width="66" height="44" rx="8" fill={thermalSource === 'lamp' ? '#ffedd5' : '#fff7ed'} stroke="#ea580c" strokeWidth="1.6" />
                    <rect x="23" y="16" width="20" height="13" rx="3" fill="#ffffff" stroke="#334155" strokeWidth="1.5" />
                    <ellipse cx="33" cy="10" rx="4.5" ry="7" fill="#f97316" />
                    <text x="33" y="39" textAnchor="middle" fill="#9a3412" fontSize="9.5" fontWeight="800">
                      酒精燈升溫
                    </text>
                  </g>

                  <g
                    data-testid="m02-sub3-drag-ice"
                    transform={drag?.item === 'ice_bath' ? `translate(${drag.x - 32}, ${drag.y - 20})` : 'translate(8, 162)'}
                    onPointerDown={(e) => startDrag('ice_bath', e)}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <rect x="0" y="0" width="66" height="44" rx="8" fill={thermalSource === 'ice' ? '#dbeafe' : '#f0f9ff'} stroke="#0284c7" strokeWidth="1.6" />
                    <rect x="21" y="12" width="10" height="10" rx="2" fill="#bae6fd" stroke="#0284c7" strokeWidth="1.3" />
                    <rect x="35" y="14" width="10" height="10" rx="2" fill="#e0f2fe" stroke="#0284c7" strokeWidth="1.3" />
                    <text x="33" y="39" textAnchor="middle" fill="#0369a1" fontSize="9.5" fontWeight="800">
                      冰浴降溫
                    </text>
                  </g>
                </>
              )}

              {/* 可拖曳玻璃棒（最前景） */}
              <g
                data-testid="m02-sub3-drag-rod"
                transform={drag?.item === 'stir_rod' ? `translate(${drag.x - 10}, ${drag.y - 54})` : 'translate(228, 36)'}
                onPointerDown={(e) => startDrag('stir_rod', e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <rect x="-12" y="-6" width="36" height="128" fill="transparent" />
                <line x1="8" y1="6" x2="8" y2="112" stroke="#0284c7" strokeWidth="5.5" strokeLinecap="round" />
                <text x="8" y="128" textAnchor="middle" fill="#0369a1" fontSize="9.5" fontWeight="800">
                  玻棒攪拌
                </text>
              </g>
            </svg>

            {/* 左側底部快捷：電子天平去皮歸零＋倒空燒杯（或移開熱源） */}
            <div className="shrink-0 flex flex-wrap items-center justify-center gap-1.5 px-1 pb-0.5">
              {stage === 'prepare' ? (
                <>
                  <button
                    type="button"
                    data-testid="m02-sub3-tare-btn"
                    onClick={handleTareBalance}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-100"
                  >
                    <Scale className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                    <span>天平歸零</span>
                  </button>
                  <button
                    type="button"
                    data-testid="m02-sub3-empty-btn"
                    onClick={handleEmptyBeaker}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-900 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>倒空燒杯</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="m02-sub3-record-point-btn"
                    onClick={handleRecordEmpiricalPoint}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>記錄實測飽和點</span>
                  </button>
                  {thermalSource !== 'none' ? (
                    <button
                      type="button"
                      data-testid="m02-sub3-stop-thermal-btn"
                      onClick={() => setThermalSource('none')}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border border-rose-400 bg-rose-50 px-3 text-xs font-bold text-rose-950"
                    >
                      移開{thermalSource === 'lamp' ? '酒精燈' : '冰浴'}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>

          {/* 右欄：階段 1 顯示「濃度組成與沉澱迷思解析板」；階段 2 顯示「探索描點式溶解度曲線」 */}
          <div className="flex min-h-0 flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-slate-50/80 p-2.5 sm:col-span-6">
            {stage === 'prepare' ? (
              <div data-testid="m02-sub3-concentration-board" className="flex flex-1 flex-col justify-between gap-2 text-xs">
                <div>
                  <div className="mb-1.5 text-sm font-extrabold text-slate-900">
                    重量百分濃度即時解析（破解常見迷思）
                  </div>

                  {/* 質量拆解視覺條 */}
                  <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    <div className="flex items-center justify-between font-mono text-sm font-extrabold">
                      <span className="text-teal-800">已溶溶質 {effectiveDissolvedG.toFixed(1)} g</span>
                      <span className="text-sky-800">純水 {waterMassG.toFixed(1)} g</span>
                      <span className="text-amber-700">未溶固體 {effectiveUndissolvedG.toFixed(1)} g</span>
                    </div>

                    {/* 視覺比例長條 */}
                    <div className="flex h-5 w-full overflow-hidden rounded-full bg-slate-200">
                      {totalMixedMassG.rawTotalMassG > 0 ? (
                        <>
                          <div
                            style={{
                              width: `${(effectiveDissolvedG / totalMixedMassG.rawTotalMassG) * 100}%`,
                              backgroundColor: '#0d9488',
                            }}
                            className="h-full shrink-0 transition-all"
                          />
                          <div
                            style={{
                              width: `${(waterMassG / totalMixedMassG.rawTotalMassG) * 100}%`,
                              backgroundColor: '#38bdf8',
                            }}
                            className="h-full shrink-0 transition-all"
                          />
                          <div
                            style={{
                              width: `${(effectiveUndissolvedG / totalMixedMassG.rawTotalMassG) * 100}%`,
                              backgroundColor: '#f59e0b',
                            }}
                            className="h-full shrink-0 transition-all"
                          />
                        </>
                      ) : null}
                    </div>

                    {/* 即時公式代入 */}
                    <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-2.5 text-center font-mono">
                      <div className="text-[11px] font-sans font-bold text-teal-900">
                        重量百分濃度 P% ＝ 已溶溶質 ÷ (已溶溶質 ＋ 水) × 100%
                      </div>
                      <div className="mt-1 text-base font-extrabold text-teal-950">
                        {waterMassG > 0
                          ? `${effectiveDissolvedG.toFixed(1)} ÷ (${effectiveDissolvedG.toFixed(1)} + ${waterMassG.toFixed(0)}) × 100% ＝ ${formattedPercent.text}`
                          : '請先拖曳左側藥匙與量筒至電子天平上的燒杯配製'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 迷思點破提醒卡 */}
                {saturationResult.precipitateG > 0.05 ? (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 font-semibold text-amber-950">
                    ⚠ 迷思破解：杯底有 {saturationResult.precipitateG.toFixed(1)} g 未溶解沉澱！沉澱物不屬於均勻水溶液，
                    <strong className="font-extrabold underline">不可計入濃度 P% 的分子與分母</strong>
                    ，此時液體維持該溫度飽和濃度（{formattedPercent.text}）。
                  </div>
                ) : (
                  <div className="rounded-xl border border-sky-200 bg-sky-50 p-2.5 font-semibold text-sky-950">
                    💡 實作提示：試著在天平上配出「20%、總重 150 g 的食鹽水」（先舀 30 g 食鹽，再加 120 g 水使天平總重達 150.0 g），再用玻棒攪拌觀察！
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
                  <span>目前水溫 {temperatureC.toFixed(0)}°C 下最大可溶上限：{saturationResult.maxSolubleG.toFixed(1)} g</span>
                  <button
                    type="button"
                    onClick={() => handleSwitchStage('solubility')}
                    className="min-h-[44px] rounded-lg border border-teal-300 bg-teal-50 px-2.5 text-xs font-extrabold text-teal-900 hover:bg-teal-100"
                  >
                    前往階段 2：探索溶解度曲線 →
                  </button>
                </div>
              </div>
            ) : (
              /* 階段 2：探索描點式 0–100°C 溶解度曲線 */
              <div className="flex flex-1 min-h-0 flex-col gap-1">
                <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-xs font-extrabold text-slate-900">
                    實測溶解度曲線（已記 {activeEmpiricalPoints.length} 點）
                  </span>
                  <button
                    type="button"
                    data-testid="m02-sub3-toggle-theory-btn"
                    aria-pressed={showTheoryCurves}
                    onClick={() => setShowTheoryCurves((v) => !v)}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                      showTheoryCurves
                        ? 'border-indigo-700 bg-indigo-700 text-white'
                        : 'border-indigo-300 bg-indigo-50 text-indigo-950 hover:bg-indigo-100'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{showTheoryCurves ? '隱藏理論曲線' : '顯示理論曲線對照'}</span>
                  </button>
                </div>

                <svg
                  data-testid="m02-sub3-solubility-curve-svg"
                  viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                  preserveAspectRatio="xMidYMid meet"
                  className="flex-1 min-h-0 w-full select-none"
                  role="img"
                  aria-label="0至100度C實測與理論溶解度曲線圖"
                >
                  <defs>
                    <clipPath id="m02-st-plot-clip">
                      <rect x={PAD_L} y={PAD_T} width={PLOT_W} height={PLOT_H} />
                    </clipPath>
                  </defs>

                  {yTicks.map((tick) => {
                    const py = yToPx(tick);
                    return (
                      <g key={tick}>
                        <line x1={PAD_L} y1={py} x2={PAD_L + PLOT_W} y2={py} stroke="#e2e8f0" strokeWidth="1.2" />
                        <text x={PAD_L - 8} y={py + 4} textAnchor="end" fill="#475569" fontFamily="ui-monospace, monospace" fontSize={11} fontWeight={700}>
                          {tick}
                        </text>
                      </g>
                    );
                  })}

                  {[0, 20, 40, 60, 80, 100].map((t) => {
                    const px = xToPx(t);
                    return (
                      <g key={t}>
                        <line x1={px} y1={PAD_T} x2={px} y2={PAD_T + PLOT_H} stroke="#e2e8f0" strokeWidth="1.2" />
                        <text x={px} y={PAD_T + PLOT_H + 16} textAnchor="middle" fill="#475569" fontFamily="ui-monospace, monospace" fontSize={11} fontWeight={700}>
                          {t}°C
                        </text>
                      </g>
                    );
                  })}

                  <text x={PAD_L + PLOT_W / 2} y={CHART_H - 3} textAnchor="middle" fill="#334155" fontSize={11} fontWeight={800}>
                    溫度 T (°C)
                  </text>
                  <text
                    x={14}
                    y={PAD_T + PLOT_H / 2}
                    textAnchor="middle"
                    transform={`rotate(-90 14 ${PAD_T + PLOT_H / 2})`}
                    fill="#334155"
                    fontSize={11}
                    fontWeight={800}
                  >
                    g / 100g 水
                  </text>

                  <g clipPath="url(#m02-st-plot-clip)">
                    {/* 理論曲線對照（預設隱藏，點擊開關後顯示） */}
                    {showTheoryCurves
                      ? SOLUTE_ORDER.map((id) => {
                          const pts = curvesBySolute[id];
                          const isActive = id === soluteId;
                          const d = pts
                            .map(
                              (pt, idx) =>
                                `${idx === 0 ? 'M' : 'L'} ${xToPx(pt.tempC).toFixed(1)} ${yToPx(pt.gramsPer100gWater).toFixed(1)}`,
                            )
                            .join(' ');
                          return (
                            <path
                              key={id}
                              data-testid={`m02-sub3-theory-curve-${id}`}
                              d={d}
                              fill="none"
                              stroke={M02_SOLUTES[id].colorHex}
                              strokeWidth={isActive ? 3.2 : 1.6}
                              strokeDasharray={isActive ? undefined : '5 4'}
                              opacity={isActive ? 0.92 : 0.45}
                            />
                          );
                        })
                      : null}

                    {/* 學生實測描繪折線與點位 */}
                    {activeEmpiricalPoints.length >= 2 ? (
                      <path
                        data-testid="m02-sub3-empirical-polyline"
                        d={activeEmpiricalPoints
                          .map(
                            (pt, idx) =>
                              `${idx === 0 ? 'M' : 'L'} ${xToPx(pt.tempC).toFixed(1)} ${yToPx(pt.solubilityPer100g).toFixed(1)}`,
                          )
                          .join(' ')}
                        fill="none"
                        stroke="#0f766e"
                        strokeWidth={3}
                      />
                    ) : null}
                    {activeEmpiricalPoints.map((pt) => (
                      <circle
                        key={pt.id}
                        data-testid="m02-sub3-empirical-dot"
                        cx={xToPx(pt.tempC)}
                        cy={yToPx(pt.solubilityPer100g)}
                        r={5.5}
                        fill="#0f766e"
                        stroke="#ffffff"
                        strokeWidth={2}
                      />
                    ))}

                    {/* 降溫結晶折線路徑 */}
                    {coolingSnapshot && coolingSnapshot.soluteId === soluteId ? (
                      <g data-testid="svg-cooling-path">
                        <line
                          x1={xToPx(coolingSnapshot.initialTempC)}
                          y1={yToPx((coolingSnapshot.addedSoluteG / coolingSnapshot.waterMassG) * 100)}
                          x2={xToPx(coolingSnapshot.finalTempC)}
                          y2={yToPx((coolingSnapshot.addedSoluteG / coolingSnapshot.waterMassG) * 100)}
                          stroke="#0f766e"
                          strokeWidth={2.4}
                          strokeDasharray="5 3"
                        />
                        <line
                          x1={xToPx(coolingSnapshot.finalTempC)}
                          y1={yToPx((coolingSnapshot.addedSoluteG / coolingSnapshot.waterMassG) * 100)}
                          x2={xToPx(coolingSnapshot.finalTempC)}
                          y2={yToPx((coolingSnapshot.finalDissolvedG / coolingSnapshot.waterMassG) * 100)}
                          stroke="#b45309"
                          strokeWidth={3}
                        />
                      </g>
                    ) : null}

                    {/* 目前燒杯即時狀態點 */}
                    {!isOutOfTempRange && waterMassG > 0 ? (
                      <g>
                        <line
                          x1={xToPx(temperatureC)}
                          y1={yToPx(0)}
                          x2={xToPx(temperatureC)}
                          y2={yToPx(addedPer100gWater)}
                          stroke="#475569"
                          strokeWidth="1.2"
                          strokeDasharray="4 3"
                        />
                        <circle
                          cx={xToPx(temperatureC)}
                          cy={yToPx(addedPer100gWater)}
                          r={6.5}
                          fill={
                            saturationResult.status === 'oversaturated_precipitate'
                              ? '#d97706'
                              : saturationResult.status === 'saturated'
                                ? '#0f766e'
                                : '#0284c7'
                          }
                          stroke="#ffffff"
                          strokeWidth={2.2}
                        />
                      </g>
                    ) : null}
                  </g>

                  <rect x={PAD_L} y={PAD_T} width={PLOT_W} height={PLOT_H} fill="none" stroke="#94a3b8" strokeWidth="1.4" />
                </svg>
              </div>
            )}
          </div>
        </div>

        {/* 底部即時回饋列 */}
        {actionNote ? (
          <div
            data-testid="m02-sub3-cooling-result"
            className="shrink-0 flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-950"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
            <span>{actionNote}</span>
          </div>
        ) : null}
      </div>

      {/* 右上角收合：「教師示範／微調」抽屜 */}
      {showTeacherDrawer ? (
        <div
          data-testid="m02-sub3-teacher-drawer"
          className="absolute right-2 top-14 z-30 w-[min(92vw,400px)] rounded-2xl border border-slate-300 bg-white p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-bold text-slate-900">教師示範、精準微調與降溫對照</span>
            <button
              type="button"
              onClick={() => setShowTeacherDrawer(false)}
              aria-label="關閉教師抽屜"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 font-bold text-slate-800">
                <span>溶質質量 (g)</span>
                <input
                  type="number"
                  data-testid="m02-sub3-solute-input"
                  min={0}
                  max={500}
                  step={0.5}
                  value={addedSoluteG}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    if (Number.isFinite(next)) {
                      setAddedSoluteG(clampNumber(next, 0, 500));
                      setStirProgress(1);
                      setCoolingSnapshot(null);
                    }
                  }}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2 font-mono text-sm font-bold"
                />
              </label>
              <label className="flex flex-col gap-1 font-bold text-slate-800">
                <span>純水質量 (g)</span>
                <input
                  type="number"
                  data-testid="m02-sub3-water-input"
                  min={0}
                  max={300}
                  step={5}
                  value={waterMassG}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    if (Number.isFinite(next)) {
                      setWaterMassG(clampNumber(next, 0, 300));
                      setStirProgress(1);
                      setCoolingSnapshot(null);
                    }
                  }}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-slate-50 px-2 font-mono text-sm font-bold"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {QUICK_TEMPS_C.map((t) => (
                <button
                  key={t}
                  type="button"
                  data-testid={`m02-sub3-quick-temp-${t}`}
                  onClick={() => {
                    setThermalSource('none');
                    setTemperatureC(t);
                  }}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold ${
                    Math.abs(temperatureC - t) < 0.5
                      ? 'border-rose-700 bg-rose-50 text-rose-900'
                      : 'border-slate-300 bg-slate-50 text-slate-700'
                  }`}
                >
                  {t}°C
                </button>
              ))}
            </div>

            <button
              type="button"
              data-testid="m02-sub3-saturate-btn"
              disabled={isOutOfTempRange || waterMassG <= 0}
              onClick={handleSetSaturatedAtCurrentTemp}
              className="flex min-h-[44px] w-full items-center justify-center gap-1 rounded-xl border border-teal-700 bg-teal-50 px-3 font-bold text-teal-950 hover:bg-teal-100 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span>依目前水溫 ({temperatureC.toFixed(0)}°C) 配成恰好飽和</span>
            </button>

            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-2.5 space-y-2">
              <div className="font-bold text-sky-950">降溫結晶對照實驗</div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 font-bold text-slate-700">
                  <span>起始溫度 (°C)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={coolingInitialTempC}
                    onChange={(e) => setCoolingInitialTempC(clampNumber(Number(e.target.value), 0, 100))}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 font-mono font-bold"
                  />
                </label>
                <label className="flex flex-col gap-1 font-bold text-slate-700">
                  <span>降溫目標 (°C)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={coolingFinalTempC}
                    onChange={(e) => setCoolingFinalTempC(clampNumber(Number(e.target.value), 0, 100))}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2 font-mono font-bold"
                  />
                </label>
              </div>
              <button
                type="button"
                data-testid="m02-sub3-run-cooling-btn"
                onClick={handleRunCoolingComparison}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-3 font-bold text-white hover:bg-sky-800"
              >
                <Snowflake className="h-4 w-4" aria-hidden="true" />
                <span>執行 {coolingInitialTempC}°C → {coolingFinalTempC}°C 降溫結晶對照</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
