import { useMemo } from 'react';
import {
  formatDataCellDisplay,
  inferSeriesList,
  normalizeZero,
  type SeriesMeta,
} from '../../engines/dataLoggerMath';
import type { DataPoint } from '../../types/simulation';

export interface DataTableProps {
  dataPoints: readonly DataPoint[];
  series?: readonly SeriesMeta[];
  xLabel?: string;
  xUnit?: string;
  xPrecision?: number;
  emptyMessage?: string;
  activePointId?: string | null;
}

const CELL_BADGE_CLASS: Record<string, string> = {
  unmodeled: 'bg-slate-100 text-slate-700 border-slate-300',
  invalid: 'bg-rose-50 text-rose-800 border-rose-300',
  paused_condition: 'bg-amber-50 text-amber-800 border-amber-300',
  running: 'bg-sky-50 text-sky-800 border-sky-300',
  empty: 'bg-slate-50 text-slate-500 border-slate-200',
};

export function DataTable({
  dataPoints,
  series,
  xLabel = '時間 t',
  xUnit = 's',
  xPrecision = 2,
  emptyMessage = '尚無數據紀錄，點擊「單步」或「播放」開始累積樣本。',
  activePointId = null,
}: DataTableProps) {
  const resolvedSeries = useMemo(
    () => inferSeriesList(dataPoints, series),
    [dataPoints, series],
  );

  const hasNotes = useMemo(
    () => dataPoints.some((pt) => Boolean(pt.note?.trim())),
    [dataPoints],
  );

  // 最新數據顯示於最上方，方便學生在實驗進行中直接看到剛記錄的列
  const reversedPoints = useMemo(() => [...dataPoints].reverse(), [dataPoints]);

  if (dataPoints.length === 0) {
    return (
      <div
        data-testid="data-table"
        className="flex flex-1 min-h-0 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/90 p-3 text-center text-xs font-medium text-slate-600"
      >
        {emptyMessage}
      </div>
    );
  }

  return (
    <div
      data-testid="data-table"
      className="flex flex-1 min-h-0 flex-col rounded-xl border border-slate-200 bg-white overflow-hidden"
    >
      <div className="flex-1 min-h-0 overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-100/95 text-[11px] font-bold text-slate-700 backdrop-blur">
            <tr>
              <th scope="col" className="w-10 px-2 py-1.5 font-mono">
                #
              </th>
              <th scope="col" className="whitespace-nowrap px-2 py-1.5 font-mono">
                {xUnit ? `${xLabel} (${xUnit})` : xLabel}
              </th>
              {resolvedSeries.map((col) => (
                <th key={col.key} scope="col" className="whitespace-nowrap px-2 py-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: col.color }}
                      aria-hidden="true"
                    />
                    <span>{col.unit ? `${col.label} (${col.unit})` : col.label}</span>
                  </span>
                </th>
              ))}
              {hasNotes ? (
                <th scope="col" className="whitespace-nowrap px-2 py-1.5">
                  備註
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
            {reversedPoints.map((pt, revIndex) => {
              const rowNumber = dataPoints.length - revIndex;
              const isHighlighted = activePointId === pt.id || revIndex === 0;
              return (
                <tr
                  key={pt.id}
                  data-testid={`data-table-row-${rowNumber}`}
                  className={
                    isHighlighted
                      ? 'bg-sky-50/60 text-slate-900'
                      : 'bg-white text-slate-800 hover:bg-slate-50'
                  }
                >
                  <td className="px-2 py-1 text-[11px] text-slate-500">{rowNumber}</td>
                  <td className="whitespace-nowrap px-2 py-1 font-semibold text-slate-900">
                    {normalizeZero(pt.t).toFixed(xPrecision)}
                  </td>
                  {resolvedSeries.map((col) => {
                    const cell = formatDataCellDisplay(
                      pt.series[col.key],
                      col.precision ?? 2,
                    );
                    return (
                      <td key={col.key} className="whitespace-nowrap px-2 py-1">
                        {cell.kind === 'value' ? (
                          <span className="font-semibold text-slate-900">{cell.text}</span>
                        ) : (
                          <span
                            title={cell.reason}
                            className={`inline-block rounded border px-1.5 py-0.5 font-sans text-[11px] font-semibold ${
                              CELL_BADGE_CLASS[cell.kind] ?? CELL_BADGE_CLASS.empty
                            }`}
                          >
                            {cell.text}
                          </span>
                        )}
                      </td>
                    );
                  })}
                  {hasNotes ? (
                    <td className="max-w-[140px] truncate px-2 py-1 font-sans text-[11px] text-slate-700">
                      {pt.note || '—'}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
