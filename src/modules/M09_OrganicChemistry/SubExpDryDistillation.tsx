import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPlus,
  Flame,
  FlaskConical,
  ShieldCheck,
  Sparkles,
  TestTube2,
  XCircle,
} from 'lucide-react';
import {
  formatPhysicalState,
  physicalValue,
  type DataPoint,
} from '../../types/simulation';
import {
  DRY_DISTILLATION_SAMPLES,
  computeDryDistillationState,
  evaluateDryDistillationClassification,
  type ClassificationEvaluation,
  type DryDistillationSampleId,
} from './m09Engine';

export interface DryDistillationObservation {
  sampleId: DryDistillationSampleId;
  isFoilWrapped: boolean;
  temperatureC: number;
  smokeTested: boolean;
  litmusTested: boolean;
  carbonized: boolean;
  classificationPassed?: boolean;
}

export interface SubExpDryDistillationProps {
  onRecordDataPoint?: (point: DataPoint) => void;
  onObserved?: (obs: DryDistillationObservation) => void;
}

export function SubExpDryDistillation({
  onRecordDataPoint,
  onObserved,
}: SubExpDryDistillationProps) {
  const [sampleId, setSampleId] = useState<DryDistillationSampleId>('bamboo_chopstick');
  const [isFoilWrapped, setIsFoilWrapped] = useState<boolean>(true);
  const [showClassifyDrawer, setShowClassifyDrawer] = useState<boolean>(false);
  const [temperatureC, setTemperatureC] = useState<number>(25);
  const [igniteSmoke, setIgniteSmoke] = useState<boolean>(false);
  const [testLitmus, setTestLitmus] = useState<boolean>(false);
  const [guessResult, setGuessResult] = useState<ClassificationEvaluation | null>(null);
  const [recordCount, setRecordCount] = useState<number>(0);

  const result = useMemo(
    () =>
      computeDryDistillationState({
        sampleId,
        isFoilWrapped,
        temperatureC,
        igniteSmoke,
        testLitmus,
      }),
    [sampleId, isFoilWrapped, temperatureC, igniteSmoke, testLitmus],
  );

  const formattedReaction = formatPhysicalState(result.reactionState);
  const formattedLitmus = formatPhysicalState(result.litmusState);

  const handleSelectSample = (nextId: DryDistillationSampleId) => {
    setSampleId(nextId);
    setIgniteSmoke(false);
    setTestLitmus(false);
    setGuessResult(null);
  };

  const handleToggleFoil = (wrapped: boolean) => {
    setIsFoilWrapped(wrapped);
    if (!wrapped) {
      setIgniteSmoke(false);
    }
  };

  const handleTempChange = (nextTemp: number) => {
    setTemperatureC(nextTemp);
    if (nextTemp < 240) {
      setIgniteSmoke(false);
      setTestLitmus(false);
    }
    onObserved?.({
      sampleId,
      isFoilWrapped,
      temperatureC: nextTemp,
      smokeTested: igniteSmoke && nextTemp >= 240 && isFoilWrapped && result.smokeCombustible,
      litmusTested: testLitmus && nextTemp >= 240,
      carbonized: result.carbonized,
    });
  };

  const handleToggleIgniteSmoke = () => {
    const next = !igniteSmoke;
    setIgniteSmoke(next);
    onObserved?.({
      sampleId,
      isFoilWrapped,
      temperatureC,
      smokeTested: next && result.smokeCombustible,
      litmusTested: testLitmus,
      carbonized: result.carbonized,
    });
  };

  const handleToggleLitmus = () => {
    const next = !testLitmus;
    setTestLitmus(next);
    onObserved?.({
      sampleId,
      isFoilWrapped,
      temperatureC,
      smokeTested: igniteSmoke && result.smokeCombustible,
      litmusTested: next,
      carbonized: result.carbonized,
    });
  };

  const handleClassifyGuess = (guessedOrganic: boolean) => {
    const evaluation = evaluateDryDistillationClassification(sampleId, guessedOrganic);
    setGuessResult(evaluation);
    onObserved?.({
      sampleId,
      isFoilWrapped,
      temperatureC,
      smokeTested: igniteSmoke && result.smokeCombustible,
      litmusTested: testLitmus,
      carbonized: result.carbonized,
      classificationPassed: evaluation.isCorrect,
    });
  };

  const handleRecordPoint = () => {
    const nextCount = recordCount + 1;
    setRecordCount(nextCount);
    onRecordDataPoint?.({
      id: `m09-dry-${nextCount}`,
      t: nextCount,
      series: {
        溫度: physicalValue(temperatureC, { unit: '°C', precision: 0 }),
        炭化與否: physicalValue(result.carbonized ? 1 : 0, { precision: 0 }),
        液態pH:
          result.liquidPh !== null
            ? physicalValue(result.liquidPh, { precision: 1 })
            : result.litmusState,
      },
      note: `${result.sample.nameZh}（${isFoilWrapped ? '鋁箔乾餾' : '直接燃燒'}）`,
    });
  };

  const isHeatingActive = temperatureC >= 120;

  return (
    <div
      data-testid="m09-subexp-dry-distillation"
      className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      {/* 精簡單行頂部工具列 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="m09-foil-wrapped-btn"
            aria-pressed={isFoilWrapped}
            onClick={() => handleToggleFoil(true)}
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              isFoilWrapped
                ? 'border-indigo-700 bg-indigo-700 text-white shadow-sm'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            鋁箔包覆乾餾
          </button>
          <button
            type="button"
            data-testid="m09-open-flame-btn"
            aria-pressed={!isFoilWrapped}
            onClick={() => handleToggleFoil(false)}
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              !isFoilWrapped
                ? 'border-orange-700 bg-orange-600 text-white shadow-sm'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Flame className="h-4 w-4 shrink-0" aria-hidden="true" />
            直接燃燒
          </button>

          <span className="hidden h-6 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />

          <button
            type="button"
            data-testid="m09-ignite-smoke-btn"
            aria-pressed={igniteSmoke}
            disabled={!isFoilWrapped || temperatureC < 240}
            onClick={handleToggleIgniteSmoke}
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              igniteSmoke
                ? 'border-amber-700 bg-amber-600 text-white'
                : 'border-slate-300 bg-white text-slate-900 hover:bg-amber-50'
            }`}
          >
            <Flame className="h-4 w-4 shrink-0" aria-hidden="true" />
            {igniteSmoke ? '移開火柴' : '點火驗白煙'}
          </button>
          <button
            type="button"
            data-testid="m09-litmus-test-btn"
            aria-pressed={testLitmus}
            disabled={temperatureC < 240}
            onClick={handleToggleLitmus}
            className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              testLitmus
                ? 'border-rose-700 bg-rose-700 text-white'
                : 'border-slate-300 bg-white text-slate-900 hover:bg-rose-50'
            }`}
          >
            <TestTube2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {testLitmus ? '收回試紙' : '石蕊測液體'}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-expanded={showClassifyDrawer}
            onClick={() => setShowClassifyDrawer((prev) => !prev)}
            className={`flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              showClassifyDrawer
                ? 'border-indigo-700 bg-indigo-700 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            判讀與鑑定
          </button>
          <button
            type="button"
            data-testid="m09-dry-record-btn"
            onClick={handleRecordPoint}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-teal-700 bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
          >
            <ClipboardPlus className="h-4 w-4" aria-hidden="true" />
            記錄 ({recordCount})
          </button>
        </div>
      </div>

      {/* 超大主實驗舞台（佔畫面 80%+） */}
      <div className="relative flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
        {/* 教室遠距可讀大字狀態列 */}
        <div className="shrink-0 mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <span className="flex items-center gap-1.5 text-lg font-extrabold text-slate-900 sm:text-xl">
              <FlaskConical className="h-5 w-5 text-teal-700" aria-hidden="true" />
              {result.sample.nameZh}
            </span>
            <span
              data-testid="m09-dry-temp-value"
              className="font-mono text-lg font-extrabold text-rose-700 tabular-nums sm:text-xl"
            >
              {temperatureC} °C
            </span>
            <span
              data-testid="m09-dry-status-badge"
              className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                result.reactionState.kind === 'paused_condition'
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : result.reactionState.kind === 'running'
                    ? 'border-sky-300 bg-sky-50 text-sky-900'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-900'
              }`}
            >
              {formattedReaction.text}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
            <span
              data-testid="m09-dry-smoke-result"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-800"
            >
              白煙：{result.whiteSmokeProduced ? (result.smokeFlameLit ? '可燃白煙' : '大量白煙') : '無'}
            </span>
            <span
              data-testid="m09-dry-liquid-result"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-800"
            >
              液體：{result.liquidProduct === 'tar_and_acetic_acid' ? '焦油＋醋酸' : result.liquidProduct === 'oxidized_vapor_escaped' ? '氧化逸散' : '無'}
            </span>
            <span
              data-testid="m09-dry-litmus-result"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-800"
            >
              石蕊：{result.blueLitmusColor === 'red' ? `藍→紅 (pH ${formattedLitmus.text})` : formattedLitmus.kind === 'paused_condition' ? '待測' : formattedLitmus.text}
            </span>
            <span
              data-testid="m09-dry-residue-result"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-800"
            >
              殘留：{result.solidResidue === 'black_carbon' ? '黑色炭渣' : result.solidResidue === 'gray_ash' ? '灰燼' : '不變'}
            </span>
          </div>
        </div>

        {/* 巨幅乾餾實驗 SVG */}
        <div className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1.5">
          <svg
            viewBox="0 0 560 270"
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full max-h-full"
            role="img"
            aria-label={`${result.sample.nameZh} ${isFoilWrapped ? '鋁箔包覆乾餾' : '直接燃燒'}實驗示意圖`}
          >
            {/* 實驗桌面 */}
            <rect x={20} y={240} width={520} height={14} rx={4} fill="#cbd5e1" />

            {/* 酒精燈 */}
            <rect x={225} y={208} width={60} height={32} rx={6} fill="#e0f2fe" stroke="#475569" strokeWidth={2} />
            <rect x={247} y={196} width={16} height={12} rx={2} fill="#94a3b8" stroke="#475569" strokeWidth={1.5} />
            <line x1={255} y1={196} x2={255} y2={186} stroke="#334155" strokeWidth={3} />
            {isHeatingActive && (
              <g>
                <path
                  d="M255 152 C268 168 267 185 255 189 C243 185 242 168 255 152 Z"
                  fill="#f97316"
                  opacity={0.9}
                />
                <path
                  d="M255 166 C261 175 260 184 255 187 C250 184 249 175 255 166 Z"
                  fill="#fde047"
                />
              </g>
            )}

            {/* 三腳架與石綿心網 */}
            <line x1={195} y1={240} x2={212} y2={155} stroke="#475569" strokeWidth={4} />
            <line x1={315} y1={240} x2={298} y2={155} stroke="#475569" strokeWidth={4} />
            <rect x={198} y={149} width={114} height={7} rx={3} fill="#64748b" />

            {/* 鋁箔包 vs 直接加熱皿 */}
            {isFoilWrapped ? (
              <g>
                <path
                  d="M205 144 L318 112 L332 132 L212 150 Z"
                  fill="#cbd5e1"
                  stroke="#475569"
                  strokeWidth={2}
                />
                <text x={225} y={142} fontSize={10} fontWeight={700} fill="#1e293b">
                  鋁箔包（隔絕空氣）
                </text>
                <rect
                  x={110}
                  y={104}
                  width={82}
                  height={56}
                  rx={8}
                  fill="#ffffff"
                  stroke="#64748b"
                  strokeWidth={1.5}
                />
                <text x={151} y={118} textAnchor="middle" fontSize={10} fontWeight={700} fill="#334155">
                  鋁箔內殘留物
                </text>
                <rect
                  x={124}
                  y={126}
                  width={54}
                  height={20}
                  rx={4}
                  fill={
                    result.solidResidue === 'black_carbon'
                      ? '#1e293b'
                      : result.sample.isOrganic && temperatureC >= 180
                        ? '#78350f'
                        : '#f1f5f9'
                  }
                  stroke="#94a3b8"
                />
                <text
                  x={151}
                  y={156}
                  textAnchor="middle"
                  fontSize={9}
                  fontWeight={700}
                  fill="#0f172a"
                >
                  {result.solidResidue === 'black_carbon'
                    ? '黑色炭渣'
                    : result.sample.isOrganic && temperatureC >= 180
                      ? '焦化變深'
                      : '白色／原外觀'}
                </text>
              </g>
            ) : (
              <g>
                <path
                  d="M214 134 Q255 156 296 134 Z"
                  fill="#f8fafc"
                  stroke="#475569"
                  strokeWidth={2}
                />
                <rect
                  x={236}
                  y={131}
                  width={38}
                  height={9}
                  rx={3}
                  fill={
                    result.solidResidue === 'gray_ash'
                      ? '#94a3b8'
                      : result.sample.isOrganic && temperatureC >= 240
                        ? '#475569'
                        : '#f1f5f9'
                  }
                />
                {result.isDecomposed && result.sample.isOrganic && (
                  <path
                    d="M255 96 C272 115 268 134 255 136 C242 134 238 115 255 96 Z"
                    fill="#ef4444"
                    opacity={0.85}
                  />
                )}
                <text x={255} y={88} textAnchor="middle" fontSize={10} fontWeight={700} fill="#9a3412">
                  直接暴露空氣中加熱
                </text>
              </g>
            )}

            {/* 乾餾白煙與點火 */}
            {result.whiteSmokeProduced && (
              <g>
                <circle cx={340} cy={104} r={10} fill="#e2e8f0" opacity={0.85} />
                <circle cx={354} cy={88} r={13} fill="#cbd5e1" opacity={0.75} />
                <circle cx={366} cy={68} r={16} fill="#e2e8f0" opacity={0.65} />
                <text x={386} y={72} fontSize={11} fontWeight={700} fill="#334155">
                  大量白煙（含可燃氣體）
                </text>
                {result.smokeFlameLit && (
                  <g>
                    <path
                      d="M342 74 C355 90 353 108 342 112 C331 108 329 90 342 74 Z"
                      fill="#f59e0b"
                    />
                    <path
                      d="M342 86 C348 95 347 105 342 108 C337 105 336 95 342 86 Z"
                      fill="#fef08a"
                    />
                    <text x={358} y={102} fontSize={11} fontWeight={800} fill="#b45309">
                      點火燃燒！
                    </text>
                  </g>
                )}
              </g>
            )}

            {/* 液態產物凝結與石蕊試紙檢驗區 */}
            <g transform="translate(360, 125)">
              <rect
                x={0}
                y={0}
                width={175}
                height={102}
                rx={10}
                fill="#ffffff"
                stroke="#cbd5e1"
                strokeWidth={1.5}
              />
              <text x={12} y={18} fontSize={11} fontWeight={700} fill="#0f172a">
                液態產物與石蕊試紙檢驗
              </text>
              {result.liquidProduct === 'tar_and_acetic_acid' ? (
                <g>
                  <ellipse cx={36} cy={46} rx={18} ry={8} fill="#78350f" opacity={0.85} />
                  <ellipse cx={64} cy={50} rx={14} ry={7} fill="#bae6fd" stroke="#0284c7" />
                  <text x={12} y={70} fontSize={10} fill="#334155">
                    黑褐焦油 + 醋酸液滴
                  </text>
                </g>
              ) : (
                <text x={12} y={52} fontSize={10} fill="#64748b">
                  {result.liquidProduct === 'oxidized_vapor_escaped'
                    ? '氣體逸散（未收集）'
                    : '無焦油與液態產物'}
                </text>
              )}

              <g transform="translate(108, 30)">
                <rect
                  x={0}
                  y={0}
                  width={22}
                  height={52}
                  rx={3}
                  fill={result.blueLitmusColor === 'red' ? '#ef4444' : '#3b82f6'}
                  stroke="#334155"
                  strokeWidth={1.2}
                />
                <text x={11} y={64} textAnchor="middle" fontSize={9} fontWeight={700} fill="#1e293b">
                  藍試紙
                </text>
                <rect
                  x={32}
                  y={0}
                  width={22}
                  height={52}
                  rx={3}
                  fill="#ef4444"
                  stroke="#334155"
                  strokeWidth={1.2}
                />
                <text x={43} y={64} textAnchor="middle" fontSize={9} fontWeight={700} fill="#1e293b">
                  紅試紙
                </text>
              </g>
            </g>
          </svg>
        </div>

        {/* 右上可收合判讀與未知物鑑定抽屜 */}
        {showClassifyDrawer && (
          <div className="absolute right-3 top-14 z-20 w-[min(460px,calc(100%-24px))] rounded-2xl border border-slate-300 bg-white/95 p-3 shadow-xl backdrop-blur">
            <p className="mb-1 text-xs font-bold text-slate-600">
              外觀：{result.sample.appearanceZh}
            </p>
            <p data-testid="m09-dry-summary" className="text-xs leading-relaxed text-slate-800">
              <span className="font-bold text-teal-800">現象解析：</span>
              {result.summaryZh}
            </p>

            <div className="mt-2.5 border-t border-slate-200 pt-2.5">
              <p className="mb-2 flex items-center gap-1 text-xs font-bold text-indigo-950">
                <Sparkles className="h-3.5 w-3.5 text-indigo-700" aria-hidden="true" />
                依乾餾證據判定「{result.sample.nameZh}」屬性：
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="m09-guess-organic-btn"
                  onClick={() => handleClassifyGuess(true)}
                  className="min-h-[44px] min-w-[44px] rounded-xl border border-emerald-700 bg-emerald-50 px-3 text-xs font-bold text-emerald-950 hover:bg-emerald-100"
                >
                  有機物（含碳）
                </button>
                <button
                  type="button"
                  data-testid="m09-guess-inorganic-btn"
                  onClick={() => handleClassifyGuess(false)}
                  className="min-h-[44px] min-w-[44px] rounded-xl border border-sky-700 bg-sky-50 px-3 text-xs font-bold text-sky-950 hover:bg-sky-100"
                >
                  無機物（不含碳）
                </button>
              </div>

              {guessResult && (
                <div
                  data-testid="m09-dry-classification-feedback"
                  className={`mt-2 flex items-start gap-2 rounded-xl border p-2.5 text-xs font-semibold ${
                    guessResult.isCorrect
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-rose-300 bg-rose-50 text-rose-950'
                  }`}
                >
                  {guessResult.isCorrect ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                  )}
                  <span>{guessResult.feedbackZh}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 精簡底部操作列：樣本切換 + 溫度滑桿與快捷 */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          {DRY_DISTILLATION_SAMPLES.map((item) => {
            const selected = item.id === sampleId;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`m09-sample-${item.id}`}
                aria-pressed={selected}
                onClick={() => handleSelectSample(item.id)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                  selected
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                }`}
              >
                {item.nameZh}
              </button>
            );
          })}
        </div>

        <div className="flex flex-1 min-w-[260px] items-center gap-2">
          <label htmlFor="m09-dry-temp-slider" className="shrink-0 text-xs font-bold text-slate-700">
            溫度
          </label>
          <input
            id="m09-dry-temp-slider"
            data-testid="m09-dry-temp-slider"
            type="range"
            min={25}
            max={400}
            step={5}
            value={temperatureC}
            onChange={(e) => handleTempChange(Number(e.target.value))}
            className="h-11 flex-1 min-w-[100px] cursor-pointer touch-none accent-rose-600"
          />
          <div className="flex items-center gap-1">
            {[
              { label: '25°C', temp: 25 },
              { label: '200°C', temp: 200 },
              { label: '320°C', temp: 320 },
            ].map((preset) => (
              <button
                key={preset.temp}
                type="button"
                onClick={() => handleTempChange(preset.temp)}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-2 font-mono text-xs font-bold transition-colors ${
                  temperatureC === preset.temp
                    ? 'border-rose-700 bg-rose-600 text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
