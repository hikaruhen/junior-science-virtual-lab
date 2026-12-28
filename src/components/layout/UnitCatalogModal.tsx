import { labs, labLink } from '../../gradeNine'
import { useEffect } from 'react';
import { Check, FlaskConical, X } from 'lucide-react';
import {
  GRADE_BANDS,
  getModulesByGradeBand,
  type ModuleId,
} from '../../types/simulation';

export interface UnitCatalogModalProps {
  isOpen: boolean;
  activeModuleId: ModuleId;
  onSelectModule: (id: ModuleId) => void;
  onClose: () => void;
}

export function UnitCatalogModal({
  isOpen,
  activeModuleId,
  onSelectModule,
  onClose,
}: UnitCatalogModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const back = new URLSearchParams(location.search).get('catalog')
    if (back) {
      document.getElementById('lab-'+back)?.scrollIntoView({block:'center'})
      history.replaceState(null,'',location.pathname)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="選擇實驗單元目錄"
      data-testid="unit-catalog-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[1px] sm:p-5"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white">
              <FlaskConical className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-slate-900">
                國中理化虛擬實驗室 · 單元總目錄
              </h2>
              <p className="truncate text-xs text-slate-600">
                點選任一單元即可進入實驗室
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="unit-catalog-close"
            aria-label="關閉單元目錄"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          <nav className="flex gap-2" aria-label="九年級快速導覽">
            {['九上','九下'].map(term => <button key={term} className="min-h-[44px] rounded-xl bg-teal-50 px-4 font-bold text-teal-800"
              onClick={()=>document.getElementById(term)?.scrollIntoView()}>{term}實驗 ↓</button>)}
          </nav>
          {GRADE_BANDS.map((band) => {
            const entries = getModulesByGradeBand(band.id);
            return (
              <section id={band.label==='九上'?'九上':undefined} key={band.id} aria-label={band.label}>
                <div className="mb-2 flex items-center gap-2">
                  <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white">
                    {band.label}
                  </span>
                  <span className="font-mono text-xs font-semibold text-slate-500">
                    {band.rangeLabel}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {entries.map((entry) => {
                    const isActive = entry.id === activeModuleId;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        data-testid={`module-tab-${entry.id}`}
                        data-module-id={entry.id}
                        aria-pressed={isActive}
                        onClick={() => {
                          onSelectModule(entry.id);
                          onClose();
                        }}
                        className={`flex min-h-[56px] w-full items-start justify-between gap-2 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                          isActive
                            ? 'border-teal-700 bg-teal-50 ring-1 ring-teal-700'
                            : 'border-slate-200 bg-white hover:border-teal-400 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded-md px-1.5 py-0.5 font-mono text-xs font-bold ${
                                isActive
                                  ? 'bg-teal-700 text-white'
                                  : 'bg-slate-200 text-slate-800'
                              }`}
                            >
                              {entry.id}
                            </span>
                            <span className="truncate text-sm font-bold text-slate-900">
                              {entry.shortTitle}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-1 text-xs text-slate-600">
                            {entry.title}
                          </p>
                        </div>

                        {isActive ? (
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-700 text-white">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        ) : (
                          <span
                            className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {['九上','九下'].map(term => <section id={term==='九下'?term:undefined} key={term}>
            <h3 className="mb-2 font-bold text-slate-900">{term} · 章節實驗</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {labs.filter(lab=>lab.chapter.startsWith(term)).map(lab=>
                <article key={lab.id} id={'lab-'+lab.id} className="rounded-xl border border-slate-200 p-3">
                  <a href={labLink(lab,0)} className="flex min-h-[44px] items-center gap-2 font-bold hover:text-teal-700">
                    <span className="rounded-md bg-slate-900 px-2 py-1 text-xs text-white">{lab.id}</span>
                    <span>{lab.chapter.slice(5)} · {lab.title}</span>
                  </a>
                  {lab.topics.length>1 && <div className="flex flex-wrap gap-1">
                    {lab.topics.map(([title],i)=><a className="inline-flex min-h-[44px] items-center rounded-lg bg-teal-50 px-3 text-sm font-semibold text-teal-900 hover:bg-teal-100"
                      key={title} href={labLink(lab,i)}>{title}</a>)}
                  </div>}
                </article>)}
            </div>
          </section>)}
        </div>
      </div>
    </div>
  );
}
