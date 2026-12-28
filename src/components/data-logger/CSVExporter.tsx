import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download } from 'lucide-react';
import {
  buildCsvContent,
  buildCsvFilename,
  inferSeriesList,
  type CsvColumnSpec,
  type SeriesMeta,
} from '../../engines/dataLoggerMath';
import type { DataPoint } from '../../types/simulation';

export interface CSVExporterProps {
  dataPoints: readonly DataPoint[];
  series?: readonly SeriesMeta[];
  filenamePrefix?: string;
  xLabel?: string;
  xUnit?: string;
  xPrecision?: number;
  disabled?: boolean;
  onExport?: (csvContent: string, filename: string) => void;
}

export function CSVExporter({
  dataPoints,
  series,
  filenamePrefix = 'lab-data',
  xLabel = '時間 t',
  xUnit = 's',
  xPrecision = 2,
  disabled = false,
  onExport,
}: CSVExporterProps) {
  const [exportedRecently, setExportedRecently] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const resolvedColumns = useMemo<CsvColumnSpec[]>(() => {
    return inferSeriesList(dataPoints, series).map((s) => ({
      key: s.key,
      label: s.label,
      unit: s.unit,
      precision: s.precision,
    }));
  }, [dataPoints, series]);

  const isDisabled = disabled || dataPoints.length === 0;

  const handleExport = () => {
    if (isDisabled) return;

    const csvContent = buildCsvContent(dataPoints, resolvedColumns, {
      xLabel,
      xUnit,
      xPrecision,
      includeBom: true,
    });
    const filename = buildCsvFilename(filenamePrefix);

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    onExport?.(csvContent, filename);
    setExportedRecently(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setExportedRecently(false);
    }, 1500);
  };

  return (
    <button
      type="button"
      data-testid="csv-export-btn"
      disabled={isDisabled}
      onClick={handleExport}
      title={isDisabled ? '尚無數據點可匯出' : '匯出 UTF-8 BOM CSV 數據檔'}
      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {exportedRecently ? (
        <>
          <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
          <span className="text-emerald-800">已匯出</span>
        </>
      ) : (
        <>
          <Download className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
          <span>匯出 CSV</span>
        </>
      )}
    </button>
  );
}
