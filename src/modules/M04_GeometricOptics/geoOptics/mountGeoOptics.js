/**
 * Mountable controller for the ported geometric-optics module inside junior-science-virtual-lab.
 * Preserves 100% of geometric-optics physics, SVG rendering, hit-layer, POE, settings drawer,
 * help modal, and 5-level interactive quiz while integrating cleanly with React AppShell.
 */

import { UNIT_CATALOG, createStore } from './state/store.js';
import { createHitLayer } from './ui/hit-layer.js';
import { createSimView } from './views/sim-view.js';
import { createPinholeView } from './views/pinhole-view.js';
import { createRefractionView } from './views/refraction-view.js';
import { createPrismView } from './views/prism-view.js';
import { createColorView } from './views/color-view.js';
import { createQuizView } from './views/quiz-view.js';
import {
  ELEMENT_TYPES,
  computeImage,
  computeOpticalParams,
  computeScreenSpot,
} from './physics/optics.js';
import { computeInterfaceRefraction, computeApparentDepth } from './physics/refraction.js';
import { computePinholeState } from './physics/pinhole.js';
import { computePrismScene } from './physics/prism.js';

const HELP_CONTENT = {
  lens: {
    title: '透鏡成像 — 操作與物理法則',
    html: `
      <h3>直接拖曳與互動操作</h3>
      <ul>
        <li><strong>左右拖曳物體底座</strong>：改變物距 p（物高鎖定不誤偏）；<strong>上下拖曳頂端圓點</strong>：單獨改變物高 h。</li>
        <li><strong>拖曳焦點 F 與平行光(∞)</strong>：直接焦距模式下可拖曳焦點 F；點選舞台下方 <strong>平行光(∞) / &gt;2F / =2F / F~2F / =F / &lt;F</strong> 可快速跳位（點選「平行光(∞)」可演示無窮遠平行光聚焦或發散）。</li>
        <li><strong>光源＋紙屏與旋轉長尺</strong>：切換物體為「光源」時可拖曳右側紙屏觀察聚焦光點（搭配「平行光(∞)」可將紙屏移至 x = +f 演示太陽光聚光）；於 ⚙ 設定可開啟<strong>旋轉長尺</strong>對齊光線與焦點。</li>
        <li><strong>課堂提問（👁 提問／👁 揭曉）</strong>：隱藏像、光線與成像數據，保留物距供預測討論。</li>
      </ul>
      <h3>三條主光線與成像公式</h3>
      <ul>
        <li><strong style="color:#fde047">黃線（平行→過焦點）</strong>：平行主軸入射，經凸透鏡通過對側焦點 F（凹透鏡則反向延長過同側 F）。</li>
        <li><strong style="color:#4ade80">綠線（過鏡心不偏折）</strong>：通過透鏡光心 O 的光線直線前進。</li>
        <li><strong style="color:#fb923c">橘線（過焦點→平行）</strong>：通過焦點入射，折射後平行主軸射出。</li>
        <li>薄透鏡高斯公式：<strong>1/f = 1/p + 1/q</strong>，放大率 <strong>M = |q / p|</strong>。</li>
      </ul>
    `,
  },
  mirror: {
    title: '面鏡反射成像 — 操作與物理法則',
    html: `
      <h3>直接拖曳與互動操作</h3>
      <ul>
        <li><strong>凹面鏡／凸面鏡／平面鏡與平行光(∞)</strong>：可於底部切換元件，並點選舞台下方「平行光(∞)」演示凹面鏡聚光、凸面鏡發散與平面鏡平行反射；⚙ 設定提供<strong>旋轉長尺</strong>輔助對齊光路。</li>
        <li><strong>企鵝左右翻轉</strong>：透過不對稱企鵝物體，清楚觀察平面鏡「左右相反、正立等大虛像」與球面鏡倒立實像的差別。</li>
        <li><strong>單側焦點標示</strong>：球面鏡焦點僅位於單側（凹面鏡在鏡前實焦點、凸面鏡在鏡後虛焦點）。</li>
      </ul>
      <h3>反射定律與主光線</h3>
      <ul>
        <li><strong style="color:#fde047">黃線</strong>：平行主軸入射，反射後通過（或反向延長過）焦點 F；平面鏡為垂直鏡面入射原路反射。</li>
        <li><strong style="color:#4ade80">綠線</strong>：射向鏡面頂點，依「入射角＝反射角」對稱反射。</li>
        <li><strong style="color:#fb923c">橘線</strong>：通過焦點入射，反射後平行主軸射出。</li>
      </ul>
    `,
  },
  pinhole: {
    title: '立體 3D 針孔成像 — 操作與物理法則',
    html: `
      <h3>立體四色光線與互動操作</h3>
      <ul>
        <li><strong>四色 3D 光路</strong>：<strong style="color:#fde047">黃（上→下）</strong>、<strong style="color:#fb923c">橘（下→上）</strong>、<strong style="color:#38bdf8">青（左→右）</strong>、<strong style="color:#f472b6">粉（右→左）</strong>四道直線光束全數穿過針孔，直觀呈現「上下顛倒且左右相反」。</li>
        <li><strong>三元件自由拖曳</strong>：直接左右拖曳「物體」、「立體針孔板」與「立體紙屏」改變物距 u 與像距 v；上下拖曳頂端圓點可調物高。</li>
        <li><strong>孔徑與雙針孔實驗</strong>：展開 ⚙ 設定可切換圓／三角／方孔並開啟相似三角形；孔過大時像會模糊並漸退化為孔形亮斑，雙孔則同時呈現兩個 3D 實像。</li>
      </ul>
      <h3>核心原理</h3>
      <ul>
        <li><strong>光的直線傳播</strong>：光源各點直線穿過針孔抵達紙屏，形成<strong>上下顛倒、左右相反的實像</strong>。</li>
        <li><strong>相似三角形</strong>：像高 / 物高 ＝ 像距 v / 物距 u；當 v = u 成等大實像、v &gt; u 成放大、v &lt; u 成縮小。</li>
      </ul>
    `,
  },
  refraction: {
    title: '光的折射與視深 — 操作與物理法則',
    html: `
      <h3>直接拖曳與互動操作</h3>
      <ul>
        <li><strong>交界面折射</strong>：拖曳雷射筆改變入射角 θ₁；可切換光線／波前模式、快速選擇介質組合，並在 ⚙ 設定開啟可拖曳的 360° 量角器與<strong>旋轉長尺</strong>對齊入射／折射光線方向。</li>
        <li><strong>水中視深</strong>：切換子模式後，可直接拖曳水中實魚與岸上觀察者眼睛，並搭配<strong>旋轉長尺</strong>對齊折射光與水中虛像延長線。</li>
      </ul>
      <h3>核心原理</h3>
      <ul>
        <li><strong>司乃耳定律</strong>：<strong>n₁ sin θ₁ = n₂ sin θ₂</strong>，光在折射率 n 越大的介質中速率越慢（v = c / n）、波長越短。</li>
        <li><strong>偏折口訣</strong>：由快（光疏）進入慢（光密）會<strong>偏向法線</strong>；由慢進入快會<strong>偏離法線</strong>。</li>
        <li><strong>全反射（TIR）</strong>：光由光密射向光疏且入射角 θ₁ &gt; 臨界角 θc（sin θc = n₂/n₁）時，無折射光、100% 反射。</li>
      </ul>
    `,
  },
  prism: {
    title: '三稜鏡與色散（含雙光源聚光）— 操作與物理法則',
    html: `
      <h3>直接拖曳與互動操作</h3>
      <ul>
        <li><strong>獨立雙光源（光源 1／光源 2）</strong>：點擊底部「光源2」可開啟第二道獨立雷射筆，自由上下拖曳位置與旋轉角度；單色模式下可在 ⚙ 設定獨立波長以同屏比較紅、紫光偏折差。</li>
        <li><strong>雙稜鏡「聚光」與「合光」</strong>：選擇「雙稜鏡」後可切換<strong>聚光（底對底上下對齊，演繹凸透鏡會聚於聚光點）</strong>與<strong>合光（牛頓倒置雙稜鏡將七色合回白光）</strong>。</li>
        <li><strong>自由移動與旋轉</strong>：拖曳稜鏡／玻璃磚中心移動位置，拖曳外圈旋轉鈕改變角度；⚙ 設定提供<strong>旋轉長尺</strong>對齊入射原方向與偏折出射光；另有長方磚（側向平移）與半圓磚。</li>
      </ul>
      <h3>核心原理</h3>
      <ul>
        <li><strong>色散成因</strong>：白光由多種色光混合而成；玻璃中<strong>紅光速率最快、偏折最小</strong>；<strong>紫光速率最慢、偏折最大</strong>。</li>
        <li><strong>雙三稜鏡聚光原理</strong>：光線通過稜鏡會向較厚的底部偏折，因此上下底對底拼接的雙稜鏡可將平行光會聚於同一個聚光點。</li>
      </ul>
    `,
  },
  color: {
    title: '光與顏色 — 操作與物理法則',
    html: `
      <h3>直接拖曳與互動操作</h3>
      <ul>
        <li><strong>三原色混色</strong>：拖曳紅（R）、綠（G）、藍（B）三盞投射光束自由重疊，或拖動下方強度滑桿與 ⚙ 預設組合。</li>
        <li><strong>濾光片與物體</strong>：自由搭配入射光色、第一片與第二片濾光片，觀察「白底紅花綠葉」或單色卡在各色光下的所見顏色。</li>
      </ul>
      <h3>核心原理</h3>
      <ul>
        <li><strong>光的加法混色</strong>：紅＋綠＝黃、綠＋藍＝青、紅＋藍＝洋紅、紅＋綠＋藍＝白。</li>
        <li><strong>透明濾光片</strong>：只允許自身對應的色光通過，其餘色光全數吸收（紅＋綠兩片疊加將完全不透光呈黑色）。</li>
        <li><strong>不透明物體</strong>：物體的顏色取決於「被反射進眼睛的色光」；白物體全反射、黑物體全吸收、紅花只反射紅光（綠光照射下呈黑色）。</li>
      </ul>
    `,
  },
  quiz: {
    title: '測驗模式 — 5 關挑戰說明',
    html: `
      <h3>關卡架構與計分方式</h3>
      <ul>
        <li><strong>關卡 1～3（透鏡與面鏡）</strong>：涵蓋凸透鏡、凹透鏡、凹面鏡、凸面鏡與平面鏡之觀念判斷、實作拖曳與元件反推。</li>
        <li><strong>關卡 4（針孔與折射）</strong>：涵蓋 F 字三角形針孔迷思、拖曳紙屏達等大成像、折射偏折方向、全反射與水中視深。</li>
        <li><strong>關卡 5（色散與光色）</strong>：涵蓋紅紫光速率與偏折比較、單色光不色散、RGB 加法混色、雙濾光片與紅花綠葉經典題。</li>
        <li><strong>作答與星等</strong>：答錯立即提供提示並可無限次重試，答對立即展開真實光路驗證；星等依首次答對率紀錄於本機瀏覽器。</li>
      </ul>
    `,
  },
};

function buildRefractionObservation(cfg) {
  const res = computeInterfaceRefraction({
    n1: cfg.n1,
    n2: cfg.n2,
    incidentDeg: cfg.incidentDeg,
  });
  return {
    subMode: cfg.subMode,
    n1: cfg.n1,
    n2: cfg.n2,
    incidentDeg: cfg.incidentDeg,
    refractedDeg: res.theta2Deg,
    criticalAngleDeg: res.criticalAngleDeg,
    isTotalInternalReflection: res.isTIR,
  };
}

function buildLensObservation(cfg) {
  const params = computeOpticalParams({
    elementType: cfg.elementType,
    controlMode: cfg.controlMode,
    focalLengthMag: cfg.focalLengthMag,
    radiusOfCurvature: cfg.radiusOfCurvature,
    refractiveIndex: cfg.refractiveIndex,
    diameter: cfg.diameter,
  });
  const img = computeImage({
    elementType: cfg.elementType,
    signedF: params.signedF,
    objectX: cfg.objectX,
    objectY: cfg.objectY,
    diameter: cfg.diameter,
    objectKind: cfg.objectKind,
    objectAtInfinity: Boolean(cfg.objectAtInfinity),
  });
  const isLamp = cfg.objectKind === 'lamp';
  const spot = isLamp
    ? computeScreenSpot({
        elementType: cfg.elementType,
        signedF: params.signedF,
        diameter: cfg.diameter,
        objectX: cfg.objectX,
        objectY: cfg.objectY,
        screenX: cfg.screenX,
        objectAtInfinity: Boolean(cfg.objectAtInfinity),
      })
    : null;

  const isFormed = img.status === 'ok';
  const isReal = isFormed && img.imageType === 'real';
  const isVirtual = isFormed && img.imageType === 'virtual';
  const magAbs = isFormed && Number.isFinite(img.absMagnification) ? img.absMagnification : null;
  const signedMag =
    magAbs === null ? null : img.orientation === 'inverted' ? -magAbs : magAbs;

  return {
    elementType: cfg.elementType,
    focalLengthCm: params.focalMag,
    objectDistanceCm: img.p,
    imageDistanceCm: img.q,
    nature: isReal ? 'real' : isVirtual ? 'virtual' : 'none',
    orientation: img.orientation === 'inverted' ? 'inverted' : img.orientation === 'upright' ? 'upright' : 'none',
    magnification: signedMag,
    showScreen: isLamp,
    isScreenFocused: isLamp ? Boolean(spot?.isFocused) : true,
  };
}

function buildDataPointForActiveUnit(state) {
  const unit = state.config.activeUnit;
  const cfg = state.config[unit];
  if (!cfg) return null;

  if (unit === 'refraction') {
    if (cfg.subMode === 'apparent-depth') {
      const app = computeApparentDepth({
        nWater: cfg.n2 > 1.05 ? cfg.n2 : 1.33,
        fishX: cfg.fishX,
        fishDepth: cfg.fishDepth,
        eyeX: cfg.eyeX,
        eyeHeight: cfg.eyeHeight,
      });
      return {
        x: Number(cfg.fishDepth.toFixed(1)),
        y: Number(app.apparentDepth.toFixed(1)),
        label: `視深(實${cfg.fishDepth.toFixed(0)}→視${app.apparentDepth.toFixed(1)})`,
      };
    }
    const res = computeInterfaceRefraction({
      n1: cfg.n1,
      n2: cfg.n2,
      incidentDeg: cfg.incidentDeg,
    });
    return {
      x: Number(cfg.incidentDeg.toFixed(1)),
      y: res.isTIR ? Number(cfg.incidentDeg.toFixed(1)) : Number((res.theta2Deg ?? 0).toFixed(1)),
      label: res.isTIR
        ? `全反射 θ₁=${cfg.incidentDeg.toFixed(1)}°`
        : `折射 θ₁=${cfg.incidentDeg.toFixed(1)}°→θ₂=${(res.theta2Deg ?? 0).toFixed(1)}°`,
    };
  }

  if (unit === 'lens' || unit === 'mirror') {
    const obs = buildLensObservation(cfg);
    if (!Number.isFinite(obs.objectDistanceCm) || obs.imageDistanceCm === null || !Number.isFinite(obs.imageDistanceCm)) {
      return {
        x: Number(obs.focalLengthCm.toFixed(1)),
        y: 0,
        label: `${unit === 'lens' ? '透鏡' : '面鏡'} f=${obs.focalLengthCm.toFixed(0)}cm(無成像)`,
      };
    }
    return {
      x: Number(Math.abs(obs.objectDistanceCm).toFixed(1)),
      y: Number(Math.abs(obs.imageDistanceCm).toFixed(1)),
      label: `${unit === 'lens' ? '透鏡' : '面鏡'} p=${Math.abs(obs.objectDistanceCm).toFixed(0)} q=${Math.abs(obs.imageDistanceCm).toFixed(0)}`,
    };
  }

  if (unit === 'pinhole') {
    const ph = computePinholeState(cfg);
    return {
      x: Number(ph.u.toFixed(1)),
      y: Number(ph.v.toFixed(1)),
      label: `針孔 u=${ph.u.toFixed(0)} v=${ph.v.toFixed(0)} (${ph.magnification.toFixed(2)}×)`,
    };
  }

  if (unit === 'prism') {
    const scene = computePrismScene(cfg);
    const dev = Number.isFinite(scene.redDeflectionDeg) ? Math.abs(scene.redDeflectionDeg) : 0;
    return {
      x: Number(cfg.laserAngleDeg.toFixed(1)),
      y: Number(dev.toFixed(1)),
      label: `稜鏡 入射${cfg.laserAngleDeg.toFixed(0)}° 偏折${dev.toFixed(1)}°`,
    };
  }

  if (unit === 'color') {
    const r = Math.round((cfg.spotR?.intensity ?? 0) * 100);
    const g = Math.round((cfg.spotG?.intensity ?? 0) * 100);
    const b = Math.round((cfg.spotB?.intensity ?? 0) * 100);
    return {
      x: r,
      y: g,
      label: `光色 R${r}% G${g}% B${b}%`,
    };
  }

  return null;
}

export function mountGeoOptics(rootEl, options = {}) {
  const {
    initialUnit = 'lens',
    initialMode = 'explore',
    onStateChange,
    onRecordDataPoint,
  } = options;

  const store = createStore();
  store.state.config.activeUnit = initialUnit;
  store.state.config.activeMode = initialMode;
  store.state.config.activeTab = initialMode === 'quiz' ? 'quiz' : initialUnit;

  const simSvgEl = rootEl.querySelector('#sim-svg');
  const simHitOverlayEl = rootEl.querySelector('#sim-hit-layer');
  const simHitLayer = createHitLayer(simSvgEl, simHitOverlayEl);

  const simView = createSimView(store, simHitLayer);
  const extraViews = {
    pinhole: createPinholeView(store, simHitLayer),
    refraction: createRefractionView(store, simHitLayer),
    prism: createPrismView(store, simHitLayer),
    color: createColorView(store, simHitLayer),
  };
  const quizView = createQuizView(store);

  const simWorkspaceEl = rootEl.querySelector('#sim-workspace');
  const quizWorkspaceEl = rootEl.querySelector('#quiz-workspace');
  const lensMirrorDockEl = rootEl.querySelector('#lens-mirror-dock');
  const extraDockEl = rootEl.querySelector('#extra-dock');
  const lensMirrorDrawerEl = rootEl.querySelector('#lens-mirror-drawer');
  const extraDrawerEl = rootEl.querySelector('#extra-drawer');

  const btnToggleInfo = rootEl.querySelector('#btn-toggle-info');
  const btnRecordData = rootEl.querySelector('#btn-record-data');
  const btnHelp = rootEl.querySelector('#btn-help');
  const btnQuizHelp = rootEl.querySelector('#btn-quiz-help');
  const helpModalEl = rootEl.querySelector('#help-modal');
  const helpModalTitleEl = rootEl.querySelector('#help-modal-title');
  const helpModalBodyEl = rootEl.querySelector('#help-modal-body');
  const btnCloseHelp = rootEl.querySelector('#btn-close-help');

  const btnSettings = rootEl.querySelector('#btn-settings');
  const settingsDrawerEl = rootEl.querySelector('#settings-drawer');
  const btnCloseSettings = rootEl.querySelector('#btn-close-settings');

  const confirmResetModalEl = rootEl.querySelector('#confirm-reset-modal');
  const btnConfirmResetClose = rootEl.querySelector('#btn-confirm-reset-close');
  const btnConfirmResetCancel = rootEl.querySelector('#btn-confirm-reset-cancel');
  const btnConfirmResetYes = rootEl.querySelector('#btn-confirm-reset-yes');

  let lastRenderedUnit = null;
  let destroyed = false;

  const onToggleInfoClick = () => {
    if (store.state.config.activeMode !== 'explore') return;
    const unit = store.state.config.activeUnit;
    const cfg = store.state.config[unit];
    if (!cfg) return;
    store.updateBench(unit, { showInfoCard: !cfg.showInfoCard });
  };
  btnToggleInfo?.addEventListener('click', onToggleInfoClick);

  const onRecordClick = () => {
    if (!onRecordDataPoint) return;
    const pt = buildDataPointForActiveUnit(store.state);
    if (pt) onRecordDataPoint(pt);
  };
  btnRecordData?.addEventListener('click', onRecordClick);

  const openHelp = () => {
    store.setSettingsDrawer(false);
    store.setHelpModal(true);
  };
  btnHelp?.addEventListener('click', openHelp);
  btnQuizHelp?.addEventListener('click', openHelp);

  const closeHelp = () => store.setHelpModal(false);
  btnCloseHelp?.addEventListener('click', closeHelp);
  const onHelpBackdropClick = (e) => {
    if (e.target === helpModalEl) store.setHelpModal(false);
  };
  helpModalEl?.addEventListener('click', onHelpBackdropClick);

  const onSettingsClick = (e) => {
    e.stopPropagation();
    store.setSettingsDrawer(!store.state.playIntent.showSettingsDrawer);
  };
  btnSettings?.addEventListener('click', onSettingsClick);
  const onCloseSettings = () => store.setSettingsDrawer(false);
  btnCloseSettings?.addEventListener('click', onCloseSettings);

  const onDocumentPointerDown = (e) => {
    if (store.state.playIntent.showSettingsDrawer) {
      if (
        settingsDrawerEl &&
        btnSettings &&
        !settingsDrawerEl.contains(e.target) &&
        !btnSettings.contains(e.target)
      ) {
        store.setSettingsDrawer(false);
      }
    }
  };
  document.addEventListener('pointerdown', onDocumentPointerDown);

  const closeConfirmReset = () => store.setConfirmResetModal(false);
  btnConfirmResetClose?.addEventListener('click', closeConfirmReset);
  btnConfirmResetCancel?.addEventListener('click', closeConfirmReset);
  const confirmResetYes = () => store.resetAllQuizProgress();
  btnConfirmResetYes?.addEventListener('click', confirmResetYes);
  const onConfirmBackdropClick = (e) => {
    if (e.target === confirmResetModalEl) store.setConfirmResetModal(false);
  };
  confirmResetModalEl?.addEventListener('click', onConfirmBackdropClick);

  const onWindowKeyDown = (e) => {
    if (e.key === 'Escape') {
      if (store.state.playIntent.showConfirmResetModal) {
        e.preventDefault();
        store.setConfirmResetModal(false);
      } else if (store.state.playIntent.showHelpModal) {
        e.preventDefault();
        store.setHelpModal(false);
      } else if (store.state.playIntent.showSettingsDrawer) {
        e.preventDefault();
        store.setSettingsDrawer(false);
      }
    }
  };
  window.addEventListener('keydown', onWindowKeyDown);

  function computeResponsiveViewBox(svgEl, mode, unit) {
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    const stageW = rect.width;
    const stageH = rect.height;
    if (!stageW || !stageH || stageW > 500 || stageH <= stageW * 1.15) {
      svgEl.setAttribute('viewBox', '-320 -165 640 330');
      svgEl.classList.remove('is-portrait-stage');
      delete svgEl.dataset.portrait;
      svgEl.style.removeProperty('--portrait-label-size');
      return;
    }

    let xMin = -245;
    let xMax = 245;
    if (mode === 'quiz') {
      xMin = -255;
      xMax = 255;
    } else if (unit === 'lens' || unit === 'mirror') {
      const cfg = store.state.config[unit];
      const objX = cfg.objectAtInfinity ? -205 : (cfg.objectX ?? -195);
      const f = cfg.focalLengthMag ?? 80;
      const rightNeed =
        cfg.objectKind === 'lamp' && unit === 'lens'
          ? Math.max(210, (cfg.screenX ?? 145) + 46)
          : Math.max(210, Math.min(260, 2 * f + 38));
      const leftNeed = Math.min(-230, objX - 42);
      xMin = Math.max(-310, leftNeed);
      xMax = Math.min(310, rightNeed);
    } else if (unit === 'refraction') {
      xMin = -210;
      xMax = 210;
    } else if (unit === 'pinhole') {
      xMin = -205;
      xMax = 332;
    } else if (unit === 'prism') {
      const cfg = store.state.config.prism;
      xMin = -292;
      xMax = cfg.shape === 'double-focus' ? 218 : 308;
    } else if (unit === 'color') {
      const cfg = store.state.config.color;
      if (cfg.subMode === 'mix') {
        xMin = -205;
        xMax = 205;
      } else {
        xMin = -295;
        xMax = 295;
      }
    }

    const vbW = Math.max(400, xMax - xMin);
    const vbH = Math.max(330, Math.round(vbW * (stageH / stageW)));
    const yMin = -Math.round(vbH / 2);

    svgEl.setAttribute('viewBox', `${Math.round(xMin)} ${yMin} ${Math.round(vbW)} ${vbH}`);
    svgEl.classList.add('is-portrait-stage');
    svgEl.dataset.portrait = '1';

    const pxPerUnit = stageW / vbW;
    const labelSvgPx = Math.max(13.5, Math.min(21, Math.ceil(12.4 / pxPerUnit)));
    svgEl.style.setProperty('--portrait-label-size', `${labelSvgPx}px`);
  }

  function syncActiveLayout() {
    if (destroyed) return;
    const mode = store.state.config.activeMode;
    const unit = store.state.config.activeUnit;
    if (mode === 'quiz') {
      const quizSvgEl = rootEl.querySelector('#quiz-svg');
      if (quizSvgEl) {
        const prev = quizSvgEl.dataset.portrait || '';
        computeResponsiveViewBox(quizSvgEl, 'quiz', unit);
        if ((quizSvgEl.dataset.portrait || '') !== prev) {
          quizView.render();
          return;
        }
      }
      quizView.syncLayout();
      return;
    }
    const prev = simSvgEl.dataset.portrait || '';
    computeResponsiveViewBox(simSvgEl, 'explore', unit);
    if ((simSvgEl.dataset.portrait || '') !== prev) {
      renderAll();
      return;
    }
    if (unit === 'lens' || unit === 'mirror') {
      simView.syncLayout();
    } else if (extraViews[unit]) {
      extraViews[unit].syncLayout();
    }
  }

  function emitState() {
    if (!onStateChange) return;
    onStateChange({
      mode: store.state.config.activeMode,
      unit: store.state.config.activeUnit,
      refractionObs: buildRefractionObservation(store.state.config.refraction),
      lensObs: buildLensObservation(store.state.config.lens),
    });
  }

  function renderAll() {
    if (destroyed) return;
    const mode = store.state.config.activeMode;
    const unit = store.state.config.activeUnit;

    simWorkspaceEl.hidden = mode === 'quiz';
    quizWorkspaceEl.hidden = mode !== 'quiz';
    helpModalEl.hidden = !store.state.playIntent.showHelpModal;
    confirmResetModalEl.hidden = !store.state.playIntent.showConfirmResetModal;

    const helpKey = mode === 'quiz' ? 'quiz' : unit;
    const helpEntry = HELP_CONTENT[helpKey] || HELP_CONTENT.lens;
    helpModalTitleEl.textContent = helpEntry.title;
    helpModalBodyEl.innerHTML = helpEntry.html;

    const drawerOpen = mode !== 'quiz' && store.state.playIntent.showSettingsDrawer;
    settingsDrawerEl.hidden = !drawerOpen;
    btnSettings.classList.toggle('is-open', drawerOpen);
    btnSettings.setAttribute('aria-expanded', String(drawerOpen));

    if (mode === 'quiz') {
      simHitLayer.cancelActiveDrag();
      const quizSvgEl = rootEl.querySelector('#quiz-svg');
      if (quizSvgEl) computeResponsiveViewBox(quizSvgEl, 'quiz', unit);
      quizView.render();
      emitState();
      return;
    }

    if (lastRenderedUnit && lastRenderedUnit !== unit && extraViews[lastRenderedUnit]) {
      extraViews[lastRenderedUnit].unmount();
    }
    lastRenderedUnit = unit;

    const isLensOrMirror = unit === 'lens' || unit === 'mirror';
    lensMirrorDockEl.hidden = !isLensOrMirror;
    extraDockEl.hidden = isLensOrMirror;
    lensMirrorDrawerEl.hidden = !isLensOrMirror;
    extraDrawerEl.hidden = isLensOrMirror;

    computeResponsiveViewBox(simSvgEl, 'explore', unit);

    if (isLensOrMirror) {
      simView.render();
    } else if (extraViews[unit]) {
      extraViews[unit].render();
    }
    emitState();
  }

  const unsubscribe = store.subscribe(renderAll);

  let resizeRaf = null;
  const scheduleSync = () => {
    if (destroyed) return;
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(syncActiveLayout);
  };
  window.addEventListener('resize', scheduleSync);

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(scheduleSync);
    resizeObserver.observe(rootEl);
  }

  renderAll();
  const initialSyncRaf = requestAnimationFrame(syncActiveLayout);

  return {
    UNIT_CATALOG,
    setUnit(unitId) {
      if (destroyed) return;
      simHitLayer.cancelActiveDrag();
      quizView.cancelDrag();
      if (store.state.config.activeMode !== 'explore') {
        store.state.config.activeMode = 'explore';
      }
      store.setUnit(unitId);
      requestAnimationFrame(syncActiveLayout);
    },
    setMode(mode) {
      if (destroyed) return;
      simHitLayer.cancelActiveDrag();
      quizView.cancelDrag();
      store.setMode(mode);
      requestAnimationFrame(syncActiveLayout);
    },
    resetCurrent() {
      if (destroyed) return;
      const mode = store.state.config.activeMode;
      if (mode === 'explore') {
        simHitLayer.cancelActiveDrag();
        store.resetBench(store.state.config.activeUnit);
      } else {
        const session = store.state.progress.quizSession;
        if (session) {
          quizView.cancelDrag();
          store.startQuizLevel(session.levelId);
        }
      }
      requestAnimationFrame(syncActiveLayout);
    },
    syncLayout: syncActiveLayout,
    destroy() {
      destroyed = true;
      cancelAnimationFrame(initialSyncRaf);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      unsubscribe();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('keydown', onWindowKeyDown);
      document.removeEventListener('pointerdown', onDocumentPointerDown);
      btnToggleInfo?.removeEventListener('click', onToggleInfoClick);
      btnRecordData?.removeEventListener('click', onRecordClick);
      btnHelp?.removeEventListener('click', openHelp);
      btnQuizHelp?.removeEventListener('click', openHelp);
      btnCloseHelp?.removeEventListener('click', closeHelp);
      helpModalEl?.removeEventListener('click', onHelpBackdropClick);
      btnSettings?.removeEventListener('click', onSettingsClick);
      btnCloseSettings?.removeEventListener('click', onCloseSettings);
      btnConfirmResetClose?.removeEventListener('click', closeConfirmReset);
      btnConfirmResetCancel?.removeEventListener('click', closeConfirmReset);
      btnConfirmResetYes?.removeEventListener('click', confirmResetYes);
      confirmResetModalEl?.removeEventListener('click', onConfirmBackdropClick);
      simHitLayer.destroy();
      quizView.destroy();
    },
  };
}
