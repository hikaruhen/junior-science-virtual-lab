import { useEffect, useRef } from 'react';
import type { DataPoint } from '../../types/simulation';
import {
  mountGeoOptics,
  type GeoLensObservation,
  type GeoOpticsController,
  type GeoOpticsMode,
  type GeoOpticsUnitId,
  type GeoRefractionObservation,
} from './geoOptics/mountGeoOptics.js';
import './geoOptics/geoOptics.css';

export interface GeoOpticsWorkbenchProps {
  activeUnit: GeoOpticsUnitId;
  activeMode: GeoOpticsMode;
  hidden?: boolean;
  resetCounter: number;
  onRecordDataPoint?: (point: DataPoint) => void;
  onRefractionObservationChange?: (obs: GeoRefractionObservation) => void;
  onLensObservationChange?: (obs: GeoLensObservation) => void;
}

export function GeoOpticsWorkbench({
  activeUnit,
  activeMode,
  hidden = false,
  resetCounter,
  onRecordDataPoint,
  onRefractionObservationChange,
  onLensObservationChange,
}: GeoOpticsWorkbenchProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<GeoOpticsController | null>(null);
  const lastResetRef = useRef<number>(resetCounter);

  const callbacksRef = useRef({
    onRecordDataPoint,
    onRefractionObservationChange,
    onLensObservationChange,
  });
  callbacksRef.current = {
    onRecordDataPoint,
    onRefractionObservationChange,
    onLensObservationChange,
  };

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const ctrl = mountGeoOptics(el, {
      initialUnit: activeUnit,
      initialMode: activeMode,
      onStateChange: (snapshot) => {
        callbacksRef.current.onRefractionObservationChange?.(snapshot.refractionObs);
        callbacksRef.current.onLensObservationChange?.(snapshot.lensObs);
      },
      onRecordDataPoint: (pt) => {
        callbacksRef.current.onRecordDataPoint?.({
          id: `m04-geo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          t: pt.x,
          series: { measured: pt.y },
          note: pt.label,
        });
      },
    });
    controllerRef.current = ctrl;

    return () => {
      ctrl.destroy();
      controllerRef.current = null;
    };
    // Mount once; subsequent prop updates drive the imperative controller
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    if (activeMode === 'quiz') {
      ctrl.setMode('quiz');
    } else {
      ctrl.setUnit(activeUnit);
    }
  }, [activeMode, activeUnit]);

  useEffect(() => {
    if (resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      controllerRef.current?.resetCurrent();
    }
  }, [resetCounter]);

  useEffect(() => {
    if (!hidden) {
      const raf = requestAnimationFrame(() => {
        controllerRef.current?.syncLayout();
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [hidden]);

  return (
    <div
      ref={rootRef}
      data-testid="m04-geo-workbench"
      hidden={hidden}
      className="m04-geo-root"
    >
      <div className="app-shell">
        {/* Exploration Mode Workspace (Shared across all 6 optics units) */}
        <main id="sim-workspace" className="workspace sim-workspace">
          <section className="info-strip" aria-label="光學即時資訊">
            <div className="info-pills" id="info-cards">
              <div className="info-pill" id="card-obj-pos">
                <strong id="info-obj-pos" className="info-main">
                  物：&gt;2F
                </strong>
                <span id="info-obj-num" className="info-sub">
                  195cm
                </span>
              </div>
              <div className="info-pill" id="card-img-pos">
                <strong id="info-img-pos" className="info-main">
                  像：異側 F~2F
                </strong>
                <span id="info-img-num" className="info-sub">
                  136cm
                </span>
              </div>
              <div className="info-pill" id="card-img-prop">
                <strong id="info-img-prop" className="info-main">
                  倒立縮小實像
                </strong>
                <span id="info-img-mag" className="info-sub">
                  0.70×
                </span>
                <span id="lamp-screen-badge" className="screen-badge" hidden>
                  已聚焦
                </span>
              </div>
            </div>
            <div className="info-strip-actions">
              <button
                type="button"
                id="btn-record-data"
                data-testid="m04-record-data-btn"
                className="record-data-btn"
                title="將目前光學量測數值寫入右側數據表"
              >
                ＋記錄
              </button>
              <button
                type="button"
                id="btn-toggle-info"
                data-testid="m04-poe-toggle-btn"
                className="toggle-info-btn"
                aria-pressed="false"
                title="課堂提問模式：隱藏或揭曉結果與光路"
              >
                👁 提問
              </button>
              <button
                type="button"
                id="btn-help"
                data-testid="m04-help-btn"
                className="help-icon-btn"
                title="操作與物理說明"
                aria-label="操作與物理說明"
              >
                ?
              </button>
            </div>
          </section>

          <section className="stage-container" aria-label="光學實驗舞台">
            <svg
              id="sim-svg"
              className="optics-svg"
              viewBox="-320 -165 640 330"
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="光學實驗光路示意圖"
            />
            <div id="sim-ray-legend" className="ray-legend" aria-hidden="true" hidden />
            <div id="sim-hit-layer" className="hit-layer" />
            <div id="quick-jump-group" className="quick-jump-float" aria-label="快速定位" />
          </section>

          <div className="dock-wrapper">
            <section id="core-dock" className="core-dock" aria-label="核心光學控制">
              <div id="lens-mirror-dock" className="dock-slot">
                <div id="element-selector" className="dock-group" role="group" aria-label="光學元件" />
                <div id="object-selector" className="dock-group" role="group" aria-label="物體種類" />
                <div id="core-slider-box" className="core-slider-box">
                  <label htmlFor="core-slider" id="core-slider-label" className="core-slider-label">
                    f
                  </label>
                  <input
                    id="core-slider"
                    className="slider-input"
                    type="range"
                    min="40"
                    max="115"
                    step="1"
                    defaultValue="80"
                    aria-label="焦距調整"
                  />
                  <span id="core-slider-val" className="core-slider-val">
                    80cm
                  </span>
                </div>
                <div id="ray-selector" className="dock-group ray-group" role="group" aria-label="光線模式">
                  <button type="button" className="seg-btn ray-btn" data-ray="principal" title="主光線" aria-label="主光線">
                    主
                  </button>
                  <button type="button" className="seg-btn ray-btn" data-ray="marginal" title="邊緣光線" aria-label="邊緣光線">
                    邊
                  </button>
                  <button type="button" className="seg-btn ray-btn" data-ray="many" title="多道光線" aria-label="多道光線">
                    多
                  </button>
                  <button type="button" className="seg-btn ray-btn" data-ray="none" title="無光線" aria-label="無光線">
                    無
                  </button>
                </div>
              </div>

              <div id="extra-dock" className="dock-slot" hidden />

              <button
                type="button"
                id="btn-settings"
                data-testid="m04-settings-btn"
                className="settings-btn"
                aria-expanded="false"
                aria-controls="settings-drawer"
                title="展開進階設定與輔助工具"
              >
                <span aria-hidden="true">⚙</span>
                <span className="settings-btn-text"> 設定</span>
              </button>
            </section>

            <aside id="settings-drawer" className="settings-drawer" role="dialog" aria-label="進階光學設定" hidden>
              <div className="drawer-header">
                <span className="drawer-title">進階設定</span>
                <button type="button" id="btn-close-settings" className="icon-btn" aria-label="關閉設定">
                  ✕
                </button>
              </div>

              <div id="lens-mirror-drawer" className="drawer-slot">
                <div className="drawer-section">
                  <div className="drawer-row-head">
                    <span className="drawer-label">進階參數</span>
                    <div id="param-mode-toggle" className="mini-seg">
                      <button type="button" className="mini-seg-btn is-active" data-param-mode="direct">
                        直接焦距
                      </button>
                      <button type="button" id="btn-indirect-mode" className="mini-seg-btn" data-param-mode="indirect">
                        曲率與折射率
                      </button>
                    </div>
                  </div>
                  <div id="drawer-sliders" className="slider-stack" />
                </div>

                <div className="drawer-section">
                  <span className="drawer-label">顯示圖層</span>
                  <div id="layer-toggles" className="chip-wrap" />
                </div>

                <div className="drawer-section">
                  <span className="drawer-label">輔助工具</span>
                  <div className="chip-wrap">
                    <button type="button" id="btn-snap-toggle" className="chip-btn is-active" aria-pressed="true">
                      吸附 F/2F
                    </button>
                    <button type="button" id="btn-hruler" className="chip-btn" aria-pressed="false">
                      水平尺
                    </button>
                    <button type="button" id="btn-vruler" className="chip-btn" aria-pressed="false">
                      垂直尺
                    </button>
                    <button
                      type="button"
                      id="btn-straightedge"
                      className="chip-btn"
                      aria-pressed="false"
                      title="顯示半透明可旋轉長尺，對齊光線方向與焦點"
                    >
                      旋轉長尺
                    </button>
                  </div>
                </div>
              </div>

              <div id="extra-drawer" className="drawer-slot" hidden />
            </aside>
          </div>
        </main>

        {/* Quiz Mode Workspace (5 Levels) */}
        <main id="quiz-workspace" className="workspace quiz-workspace" hidden>
          <section id="quiz-hub" className="quiz-hub">
            <div className="quiz-hub-header">
              <div>
                <h2>光學全單元分關挑戰（5 關）</h2>
                <p className="quiz-hub-sub">
                  所有關卡皆可直接點選練習；答錯附提示可重試，答對立即展開真實光路驗證。
                </p>
              </div>
              <div className="info-strip-actions">
                <button
                  type="button"
                  id="btn-quiz-help"
                  className="help-icon-btn"
                  title="測驗關卡說明"
                  aria-label="測驗關卡說明"
                >
                  ?
                </button>
                <button type="button" id="btn-reset-quiz-progress" className="danger-outline-btn">
                  重設星等進度
                </button>
              </div>
            </div>
            <div id="quiz-level-grid" className="quiz-level-grid" />
          </section>

          <section id="quiz-play" className="quiz-play" hidden>
            <div className="quiz-topbar">
              <button type="button" id="btn-quiz-back" className="icon-btn quiz-back-btn">
                ← 關卡
              </button>
              <div className="quiz-progress-meta">
                <span id="quiz-level-name" className="quiz-level-title" />
                <span id="quiz-type-badge" className="quiz-type-badge" />
                <span id="quiz-counter" className="quiz-counter" />
              </div>
            </div>

            <div id="quiz-prompt" className="quiz-prompt" />

            <div className="stage-container quiz-stage-container" aria-label="測驗光學舞台">
              <svg
                id="quiz-svg"
                className="optics-svg"
                viewBox="-320 -165 640 330"
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label="測驗光路圖"
              />
              <div id="quiz-ray-legend" className="ray-legend" aria-hidden="true" hidden />
              <div id="quiz-hit-layer" className="hit-layer" />
            </div>

            <div id="quiz-answer-panel" className="quiz-answer-panel" />
          </section>

          <section id="quiz-summary" className="quiz-summary" hidden />
        </main>

        {/* Context-Aware Help Modal */}
        <div id="help-modal" className="modal-backdrop" hidden>
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="help-modal-title">
            <div className="modal-header">
              <h2 id="help-modal-title">操作說明與物理法則</h2>
              <button type="button" id="btn-close-help" className="icon-btn" aria-label="關閉說明">
                ✕
              </button>
            </div>
            <div id="help-modal-body" className="modal-body" />
          </div>
        </div>

        {/* Confirm Reset Quiz Stars Modal */}
        <div id="confirm-reset-modal" className="modal-backdrop" hidden>
          <div
            className="modal-card modal-card-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-reset-title"
          >
            <div className="modal-header">
              <h2 id="confirm-reset-title">確認重設星等進度？</h2>
              <button type="button" id="btn-confirm-reset-close" className="icon-btn" aria-label="取消重設">
                ✕
              </button>
            </div>
            <div className="modal-body">
              <p className="confirm-desc">
                此操作將清空所有關卡儲存在本機瀏覽器的星等紀錄，且無法復原。確定要繼續嗎？
              </p>
            </div>
            <div className="modal-actions">
              <button type="button" id="btn-confirm-reset-cancel">
                取消
              </button>
              <button type="button" id="btn-confirm-reset-yes" className="danger-solid-btn">
                確認清空星等
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
