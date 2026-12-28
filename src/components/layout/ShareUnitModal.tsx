import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, QrCode, X } from 'lucide-react';
import type { ModuleRegistryEntry, SimulationMode } from '../../types/simulation';
import { generateQrMatrix } from '../../utils/qrCode';
import { buildShareUnitUrl } from '../../utils/urlParams';

export interface ShareUnitModalProps {
  isOpen: boolean;
  activeModule: ModuleRegistryEntry;
  activeSubIndex: number;
  mode: SimulationMode;
  onClose: () => void;
}

export function ShareUnitModal({
  isOpen,
  activeModule,
  activeSubIndex,
  mode,
  onClose,
}: ShareUnitModalProps) {
  const [includeSub, setIncludeSub] = useState(false);
  const [includeMissionMode, setIncludeMissionMode] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCopied(false);
    setIncludeMissionMode(mode === 'mission');
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, mode, onClose]);

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return buildShareUnitUrl({
      baseHref: window.location.href,
      moduleId: activeModule.id,
      subIndex: includeSub ? activeSubIndex : null,
      mode: includeMissionMode ? 'mission' : 'explore',
    });
  }, [activeModule.id, activeSubIndex, includeSub, includeMissionMode]);

  const qrMatrix = useMemo(() => {
    if (!isOpen || !shareUrl) return null;
    try {
      return generateQrMatrix(shareUrl);
    } catch {
      return null;
    }
  }, [isOpen, shareUrl]);

  const isLocalhost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  if (!isOpen) {
    return null;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback: 無法寫入剪貼簿時保留可手動選取的輸入框
      setCopied(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="分享單一單元直連連結與 QR Code"
      data-testid="share-unit-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-5"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-slate-900">
                派發學生平板直連（{activeModule.id} {activeModule.shortTitle}）
              </h2>
              <p className="truncate text-xs text-slate-600">
                學生開啟後將鎖定本單元、隱藏其他單元，且只載入本單元程式
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="share-modal-close"
            aria-label="關閉分享視窗"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 離線即時繪製 QR Code（大字高對比，可直接投影給全班掃描） */}
          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-4">
            {qrMatrix ? (
              <div className="rounded-xl border border-slate-300 bg-white p-3 shadow-sm">
                <svg
                  data-testid="share-qr-svg"
                  role="img"
                  aria-label={`${activeModule.id} 單一單元直連 QR Code`}
                  viewBox={`-4 -4 ${qrMatrix.size + 8} ${qrMatrix.size + 8}`}
                  className="h-52 w-52 sm:h-56 sm:w-56"
                  shapeRendering="crispEdges"
                >
                  <rect
                    x={-4}
                    y={-4}
                    width={qrMatrix.size + 8}
                    height={qrMatrix.size + 8}
                    fill="#ffffff"
                  />
                  {qrMatrix.modules.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? (
                        <rect
                          key={`${r}-${c}`}
                          x={c}
                          y={r}
                          width={1}
                          height={1}
                          fill="#0f172a"
                        />
                      ) : null,
                    ),
                  )}
                </svg>
              </div>
            ) : null}
            <p className="mt-2.5 text-center text-xs font-semibold text-slate-700">
              純離線即時產生 QR Code · 掃描直接進入 {activeModule.id}
              {includeSub ? `（第 ${activeSubIndex} 子實驗）` : ''}
            </p>
          </div>

          {/* 選項切換 */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              data-testid="share-toggle-sub"
              aria-pressed={includeSub}
              onClick={() => setIncludeSub((prev) => !prev)}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                includeSub
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{includeSub ? '✓' : '○'} 直接跳至子實驗 {activeSubIndex}</span>
            </button>

            <button
              type="button"
              data-testid="share-toggle-mission"
              aria-pressed={includeMissionMode}
              onClick={() => setIncludeMissionMode((prev) => !prev)}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                includeMissionMode
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{includeMissionMode ? '✓' : '○'} 預設開啟過關任務</span>
            </button>
          </div>

          {/* 網址與一鍵複製 */}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              readOnly
              data-testid="share-url-input"
              aria-label="單一單元直連網址"
              value={shareUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            />
            <button
              type="button"
              data-testid="share-copy-button"
              onClick={() => void handleCopy()}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>已複製</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>複製連結</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <a
              href={shareUrl}
              target="_blank"
              rel="noreferrer"
              data-testid="share-open-preview"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 font-semibold text-teal-700 underline-offset-2 hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>在新分頁預覽學生單一單元視角</span>
            </a>
          </div>

          {isLocalhost ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
              目前為本機 <code className="font-mono font-bold">localhost</code> 位址，供本機預覽使用。若要讓同 Wi-Fi 的學生平板掃碼連線，請改用 <code className="font-mono font-bold">npm.cmd run preview -- --host</code> 開啟區域網路網址，或發布至靜態網站（如 GitHub Pages）。
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
