import { useEffect, useState, type RefObject } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

export interface FullscreenToggleProps {
  targetRef?: RefObject<HTMLElement | null>;
  className?: string;
  compactLabel?: boolean;
}

export function FullscreenToggle({
  targetRef,
  className = '',
  compactLabel = false,
}: FullscreenToggleProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const syncState = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    syncState();
    document.addEventListener('fullscreenchange', syncState);
    return () => {
      document.removeEventListener('fullscreenchange', syncState);
    };
  }, []);

  const handleToggle = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      const target = targetRef?.current ?? document.documentElement;
      if (typeof target.requestFullscreen === 'function') {
        await target.requestFullscreen();
      }
    } catch {
      // 部分瀏覽器環境無使用者權限或沙盒限制全螢幕，維持現狀且不拋錯
    }
  };

  return (
    <button
      type="button"
      data-testid="fullscreen-toggle"
      aria-pressed={isFullscreen}
      aria-label={isFullscreen ? '退出全螢幕' : '全螢幕'}
      title={isFullscreen ? '退出全螢幕' : '全螢幕'}
      onClick={() => void handleToggle()}
      className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-800 whitespace-nowrap shadow-sm transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${className}`}
    >
      {isFullscreen ? (
        <Minimize2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
      ) : (
        <Maximize2 className="h-4 w-4 shrink-0 text-slate-700" aria-hidden="true" />
      )}
      <span className={compactLabel ? 'hidden 2xl:inline' : ''}>
        {isFullscreen ? '退出全螢幕' : '全螢幕'}
      </span>
    </button>
  );
}
