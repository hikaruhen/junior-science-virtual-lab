import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..');
const distDir = path.join(projectRoot, 'dist');
const screenshotDir = path.join(__dirname, 'screenshots');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

const FORBIDDEN_TEXT_REGEX =
  /(翰林|康軒|南一|龍騰|部編|課本|習作|頁碼|P\.\d+|p\.\d+|CH\d|第[一二三四五六七八九十\d]+章|2上|2下|3上|3下)/i;

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(path.join(rootDir, 'index.html'))) {
      reject(new Error(`Missing dist/index.html at ${rootDir}. Run build first.`));
      return;
    }
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.resolve(rootDir, rel);
      if (!fullPath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const target =
        fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()
          ? fullPath
          : path.join(rootDir, 'index.html');
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind static server port'));
        return;
      }
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function auditTouchTargetsAndLayout(page, label) {
  const res = await page.evaluate(() => {
    const els = Array.from(
      document.querySelectorAll('button, [role="button"], [role="tab"], a[href], input, select'),
    );
    const violations = [];
    let checked = 0;
    let minWidth = Infinity;
    let minHeight = Infinity;

    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      checked += 1;
      minWidth = Math.min(minWidth, r.width);
      minHeight = Math.min(minHeight, r.height);
      if (r.width < 43.9 || r.height < 43.9) {
        violations.push({
          tag: el.tagName,
          testId: el.getAttribute('data-testid') || '',
          text: (el.textContent || '').trim().slice(0, 24),
          w: Number(r.width.toFixed(1)),
          h: Number(r.height.toFixed(1)),
        });
      }
    }

    const slot = document.querySelector('[data-testid="micro-slot"]');
    const overlay = document.querySelector('[data-testid="micro-lens-overlay"]');
    const canvas = document.querySelector('[data-testid="micro-lens-canvas"]');
    const slider = document.querySelector('[data-testid="micro-temp-slider"]');
    const slotRect = slot ? slot.getBoundingClientRect() : null;
    const overlayRect = overlay ? overlay.getBoundingClientRect() : null;
    const canvasRect = canvas ? canvas.getBoundingClientRect() : null;
    const sliderRect = slider ? slider.getBoundingClientRect() : null;

    const clippedInMicroSlot = Boolean(
      slotRect &&
        ((overlayRect &&
          (overlayRect.bottom > slotRect.bottom + 2 || overlayRect.right > slotRect.right + 2)) ||
          (sliderRect && sliderRect.bottom > slotRect.bottom + 2) ||
          (canvasRect && canvasRect.bottom > slotRect.bottom + 2)),
    );

    return {
      checked,
      minWidth: checked > 0 ? Number(minWidth.toFixed(1)) : 0,
      minHeight: checked > 0 ? Number(minHeight.toFixed(1)) : 0,
      violations,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      clippedInMicroSlot,
      slotRect: slotRect
        ? { w: Math.round(slotRect.width), h: Math.round(slotRect.height), bottom: Math.round(slotRect.bottom) }
        : null,
      sliderRect: sliderRect
        ? { w: Math.round(sliderRect.width), h: Math.round(sliderRect.height), bottom: Math.round(sliderRect.bottom) }
        : null,
      canvasRect: canvasRect
        ? { w: Math.round(canvasRect.width), h: Math.round(canvasRect.height) }
        : null,
    };
  });

  assert.equal(
    res.violations.length,
    0,
    `[${label}] Touch target < 44px: ${JSON.stringify(res.violations)}`,
  );
  assert.ok(
    res.scrollWidth <= res.innerWidth + 1,
    `[${label}] Horizontal overflow: ${res.scrollWidth} > ${res.innerWidth}`,
  );
  assert.equal(
    res.clippedInMicroSlot,
    false,
    `[${label}] MicroSlot content clipped outside container: ${JSON.stringify({
      slotRect: res.slotRect,
      sliderRect: res.sliderRect,
      canvasRect: res.canvasRect,
    })}`,
  );

  return res;
}

async function assertCleanScienceText(page, label) {
  const bodyText = await page.evaluate(() => document.body.innerText);
  const match = bodyText.match(FORBIDDEN_TEXT_REGEX);
  assert.equal(match, null, `[${label}] Forbidden text leaked: ${match ? match[0] : ''}`);
}

async function getCanvasSnapshot(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="micro-lens-canvas"]');
    if (!(canvas instanceof HTMLCanvasElement)) return '';
    return canvas.toDataURL();
  });
}

async function getEngineStats(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="micro-lens-overlay"]');
    return {
      playing: el?.getAttribute('data-playing') ?? '',
      mode: el?.getAttribute('data-mode') ?? '',
      steps: Number(el?.getAttribute('data-engine-steps') ?? '0'),
      time: Number(el?.getAttribute('data-engine-time') ?? '0'),
    };
  });
}

async function setRangeTemperature(page, tempC) {
  await page.evaluate((value) => {
    const slider = document.querySelector('[data-testid="micro-temp-slider"]');
    if (!(slider instanceof HTMLInputElement)) {
      throw new Error('Missing micro-temp-slider');
    }
    const nativeSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    if (nativeSetter) {
      nativeSetter.call(slider, String(value));
    } else {
      slider.value = String(value);
    }
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.dispatchEvent(new Event('change', { bubbles: true }));
  }, tempC);
}

async function run() {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const { server, url } = await startStaticServer(distDir);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  const consoleErrors = [];
  const pageErrors = [];
  const failedResponses = [];

  try {
    // 1. 桌面 1280x720 完整測試
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
    });
    const desktopPage = await desktopContext.newPage();
    desktopPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[1280x720] ${msg.text()}`);
    });
    desktopPage.on('pageerror', (err) => pageErrors.push(`[1280x720] ${err.message}`));
    desktopPage.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`[1280x720] ${res.status()} ${res.url()}`);
    });

    await desktopPage.goto(url, { waitUntil: 'networkidle' });
    await desktopPage.getByTestId('micro-slot').waitFor({ state: 'visible' });
    await desktopPage.getByTestId('micro-lens-overlay').waitFor({ state: 'visible' });
    await desktopPage.getByTestId('micro-lens-canvas').waitFor({ state: 'visible' });

    // (a) 嚴格驗證預設暫停：300ms 內步數與 Canvas 像素皆不應偷偷變動
    const initialStats = await getEngineStats(desktopPage);
    assert.equal(initialStats.playing, 'false', 'Initial micro-lens must be paused');
    assert.equal(initialStats.steps, 0, 'Initial engine stepCount must be 0');
    const initialCanvas = await getCanvasSnapshot(desktopPage);
    assert.ok(initialCanvas.startsWith('data:image/png;base64,'), 'Canvas must render valid PNG');

    await desktopPage.waitForTimeout(300);
    const statsAfterIdle = await getEngineStats(desktopPage);
    const canvasAfterIdle = await getCanvasSnapshot(desktopPage);
    assert.equal(statsAfterIdle.steps, 0, 'Paused micro-lens must not auto-advance steps');
    assert.equal(canvasAfterIdle, initialCanvas, 'Paused micro-lens canvas must remain static');

    const desktopAudit = await auditTouchTargetsAndLayout(desktopPage, '1280x720 initial');
    await assertCleanScienceText(desktopPage, '1280x720 initial');
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 't04-desktop-1280x720-thermal.png'),
    });

    // (b) 驗證單步推進與推進後恢復靜止
    await desktopPage.getByTestId('playback-step').click();
    await desktopPage.waitForTimeout(220);
    const statsAfterStep = await getEngineStats(desktopPage);
    const canvasAfterStep = await getCanvasSnapshot(desktopPage);
    assert.ok(statsAfterStep.steps > 0, `Expected engine steps > 0 after step, got ${statsAfterStep.steps}`);
    assert.notEqual(canvasAfterStep, initialCanvas, 'Canvas must update after single step');

    await desktopPage.waitForTimeout(280);
    const statsAfterStepHold = await getEngineStats(desktopPage);
    assert.equal(
      statsAfterStepHold.steps,
      statsAfterStep.steps,
      'Single step must stop after completing step increment',
    );

    // (c) 驗證 60fps 播放與暫停
    await desktopPage.getByTestId('playback-toggle').click();
    await desktopPage.waitForTimeout(450);
    const statsPlaying = await getEngineStats(desktopPage);
    assert.equal(statsPlaying.playing, 'true', 'Overlay data-playing must be true during play');
    assert.ok(
      statsPlaying.steps > statsAfterStep.steps + 5,
      `Expected 60fps playback steps > ${statsAfterStep.steps + 5}, got ${statsPlaying.steps}`,
    );

    await desktopPage.getByTestId('playback-toggle').click();
    await desktopPage.waitForTimeout(150);
    const statsPaused = await getEngineStats(desktopPage);
    assert.equal(statsPaused.playing, 'false', 'Overlay data-playing must return false on pause');
    await desktopPage.waitForTimeout(250);
    const statsPausedHold = await getEngineStats(desktopPage);
    assert.equal(statsPausedHold.steps, statsPaused.steps, 'Paused simulation must not drift');

    // (d) 驗證溫度滑桿與讀數更新 (25°C -> 95°C)
    const keBefore = await desktopPage.getByTestId('micro-mean-ke').innerText();
    await setRangeTemperature(desktopPage, 95);
    const tempReadout = await desktopPage.getByTestId('micro-temp-readout').innerText();
    assert.match(tempReadout, /95 °C \(368\.15 K\)/);
    const keAfter = await desktopPage.getByTestId('micro-mean-ke').innerText();
    assert.notEqual(keAfter, keBefore, 'Mean kinetic energy must update with temperature');

    // (e) 驗證五種微觀模式切換與不自動播放
    const modeExpectations = [
      { id: 'thermal', summaryPattern: /均方根速率/ },
      { id: 'brownian', summaryPattern: /花粉淨位移/ },
      { id: 'dissolution', summaryPattern: /已溶/ },
      { id: 'dissociation', summaryPattern: /電中性成立/ },
      { id: 'reaction', summaryPattern: /有效碰撞/ },
    ];

    for (const modeItem of modeExpectations) {
      await desktopPage.getByTestId(`micro-mode-${modeItem.id}`).click();
      const stats = await getEngineStats(desktopPage);
      assert.equal(stats.mode, modeItem.id, `Mode should switch to ${modeItem.id}`);
      assert.equal(stats.playing, 'false', `Mode switch to ${modeItem.id} must stay paused`);
      const summary = await desktopPage.getByTestId('micro-status-summary').innerText();
      assert.match(summary, modeItem.summaryPattern, `Summary mismatch for mode ${modeItem.id}`);
      await assertCleanScienceText(desktopPage, `1280x720 mode-${modeItem.id}`);
    }

    // 切換到布朗運動並短暫播放以呈現花粉隨機軌跡截圖
    await desktopPage.getByTestId('micro-mode-brownian').click();
    await desktopPage.getByTestId('playback-toggle').click();
    await desktopPage.waitForTimeout(850);
    await desktopPage.getByTestId('playback-toggle').click();
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 't04-desktop-1280x720-brownian.png'),
    });

    // 切換至反應碰撞模式（95°C）驗證有效碰撞與產物生成截圖
    await desktopPage.getByTestId('micro-mode-reaction').click();
    await desktopPage.getByTestId('playback-toggle').click();
    await desktopPage.waitForTimeout(850);
    await desktopPage.getByTestId('playback-toggle').click();
    const rxSummary = await desktopPage.getByTestId('micro-status-summary').innerText();
    assert.match(rxSummary, /有效碰撞 [1-9]\d*\//, `Expected >= 1 effective collision at 95°C, got: ${rxSummary}`);
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 't04-desktop-1280x720-reaction.png'),
    });

    // 切換至 M08 並驗證溶解/離子解離視窗截圖
    await desktopPage.getByTestId('grade-band-8B').click();
    await desktopPage.getByTestId('module-tab-M08').click();
    const m08Stats = await getEngineStats(desktopPage);
    assert.equal(m08Stats.mode, 'dissociation', 'M08 should default to dissociation micro mode');
    assert.equal(m08Stats.playing, 'false', 'Switching module must stay paused');
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 't04-desktop-1280x720-dissociation.png'),
    });

    // (f) 驗證右上角收合／開啟開關
    await desktopPage.getByTestId('micro-lens-toggle').click();
    assert.equal(
      await desktopPage.getByTestId('micro-lens-toggle').getAttribute('aria-pressed'),
      'false',
    );
    assert.equal(await desktopPage.getByTestId('micro-lens-overlay').count(), 0);
    await desktopPage.getByTestId('micro-lens-toggle').click();
    assert.equal(
      await desktopPage.getByTestId('micro-lens-toggle').getAttribute('aria-pressed'),
      'true',
    );
    await desktopPage.getByTestId('micro-lens-overlay').waitFor({ state: 'visible' });

    await desktopContext.close();

    // 2. 平板直向 768x1024 觸控與版面驗證
    const tabletContext = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const tabletPage = await tabletContext.newPage();
    tabletPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[768x1024] ${msg.text()}`);
    });
    tabletPage.on('pageerror', (err) => pageErrors.push(`[768x1024] ${err.message}`));
    tabletPage.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`[768x1024] ${res.status()} ${res.url()}`);
    });

    await tabletPage.goto(url, { waitUntil: 'networkidle' });
    await tabletPage.getByTestId('micro-lens-overlay').waitFor({ state: 'visible' });

    const tabletInitialStats = await getEngineStats(tabletPage);
    assert.equal(tabletInitialStats.playing, 'false', 'Tablet initial state must be paused');

    await tabletPage.getByTestId('micro-mode-reaction').tap();
    assert.equal((await getEngineStats(tabletPage)).mode, 'reaction');

    await setRangeTemperature(tabletPage, 80);
    assert.match(await tabletPage.getByTestId('micro-temp-readout').innerText(), /80 °C/);

    await tabletPage.getByTestId('playback-step').tap();
    await tabletPage.waitForTimeout(180);
    const tabletAfterStep = await getEngineStats(tabletPage);
    assert.ok(tabletAfterStep.steps > 0, 'Tablet tap single-step must advance engine');

    await tabletPage.getByTestId('playback-toggle').tap();
    await tabletPage.waitForTimeout(350);
    await tabletPage.getByTestId('playback-toggle').tap();
    const tabletAfterPlay = await getEngineStats(tabletPage);
    assert.ok(
      tabletAfterPlay.steps > tabletAfterStep.steps,
      'Tablet tap playback must advance engine',
    );

    const tabletAudit = await auditTouchTargetsAndLayout(tabletPage, '768x1024');
    await assertCleanScienceText(tabletPage, '768x1024');
    await tabletPage.screenshot({
      path: path.join(screenshotDir, 't04-tablet-768x1024-micro-lens.png'),
    });

    // 平板收合／展開測試
    await tabletPage.getByTestId('micro-lens-toggle').tap();
    assert.equal(await tabletPage.getByTestId('micro-lens-overlay').count(), 0);
    await tabletPage.getByTestId('micro-lens-toggle').tap();
    await tabletPage.getByTestId('micro-lens-overlay').waitFor({ state: 'visible' });

    await tabletContext.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktop1280x720: desktopAudit,
            tablet768x1024: tabletAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/t04-desktop-1280x720-thermal.png',
            'tests/e2e/screenshots/t04-desktop-1280x720-brownian.png',
            'tests/e2e/screenshots/t04-desktop-1280x720-reaction.png',
            'tests/e2e/screenshots/t04-desktop-1280x720-dissociation.png',
            'tests/e2e/screenshots/t04-tablet-768x1024-micro-lens.png',
          ],
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
