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
      const safeRelative =
        urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const candidatePath = path.resolve(rootDir, safeRelative);

      if (!candidatePath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      const targetPath =
        fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()
          ? candidatePath
          : path.join(rootDir, 'index.html');

      const ext = path.extname(targetPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      });
      fs.createReadStream(targetPath).pipe(res);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to bind static server port'));
        return;
      }
      resolve({
        server,
        url: `http://127.0.0.1:${address.port}/`,
      });
    });
  });
}

async function assertAllTouchTargetsAndNoOverflow(page, viewportLabel) {
  const audit = await page.evaluate(() => {
    const selectors = 'button, [role="button"], a[href], input, select';
    const elements = Array.from(document.querySelectorAll(selectors));
    const violations = [];
    let minWidth = Infinity;
    let minHeight = Infinity;
    let checkedCount = 0;

    for (const el of elements) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        continue;
      }
      checkedCount += 1;
      minWidth = Math.min(minWidth, rect.width);
      minHeight = Math.min(minHeight, rect.height);
      if (rect.width < 43.9 || rect.height < 43.9) {
        violations.push({
          tag: el.tagName,
          testId: el.getAttribute('data-testid') || '',
          text: (el.textContent || '').trim().slice(0, 32),
          width: Number(rect.width.toFixed(2)),
          height: Number(rect.height.toFixed(2)),
        });
      }
    }

    return {
      checkedCount,
      minWidth: checkedCount > 0 ? Number(minWidth.toFixed(2)) : 0,
      minHeight: checkedCount > 0 ? Number(minHeight.toFixed(2)) : 0,
      violations,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });

  assert.equal(
    audit.violations.length,
    0,
    `[${viewportLabel}] Touch target < 44px found: ${JSON.stringify(audit.violations)}`,
  );
  assert.ok(
    audit.scrollWidth <= audit.innerWidth + 1,
    `[${viewportLabel}] Horizontal overflow detected: scrollWidth=${audit.scrollWidth}, innerWidth=${audit.innerWidth}`,
  );

  return audit;
}

async function assertCleanScienceText(page, contextLabel) {
  const bodyText = await page.evaluate(() => document.body.innerText);
  const match = bodyText.match(FORBIDDEN_TEXT_REGEX);
  assert.equal(
    match,
    null,
    `[${contextLabel}] Forbidden textbook/publisher text leaked: ${match ? match[0] : ''}`,
  );
}

async function setRangeValue(locator, value) {
  await locator.evaluate((el, val) => {
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    if (nativeSetter) {
      nativeSetter.call(el, String(val));
    } else {
      el.value = String(val);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function run() {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const { server, url } = await startStaticServer(distDir);
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
  });

  const consoleErrors = [];
  const pageErrors = [];
  const failedResponses = [];

  try {
    // 1. Desktop 1280x720: All 4 sub-experiments + 3 Missions
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
    });
    const page = await desktopCtx.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[1280x720] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(`[1280x720] ${err.message}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push(`[1280x720] ${res.status()} ${res.url()}`);
      }
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.getByTestId('grade-band-9A').click();
    await page.getByTestId('module-tab-M12').click();
    await page.getByTestId('m12-module').waitFor({ state: 'visible' });

    assert.equal(
      await page.getByTestId('macro-canvas-stage').getAttribute('data-canvas-theme'),
      'light',
      'M12 macro-canvas-stage must use light theme',
    );
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'M12 must start paused by default',
    );

    // --- 子實驗 1：牛頓第一運動定律（硬幣塔、伽利略雙斜面、公車雙參考系） ---
    await page.getByTestId('m12-first-step').click();
    await page.getByTestId('m12-coin-mode-slow').click();
    await page.getByTestId('m12-coin-mode-fast').click();
    await page.getByTestId('m12-first-tab-galileo').click();
    await page.getByTestId('m12-galileo-angle-0').click();
    await page.getByTestId('m12-galileo-friction-off').click();
    assert.equal(
      (await page.getByTestId('m12-galileo-travel-dist').innerText()).trim(),
      '—',
      '0° frictionless horizontal plane must show unmodeled —',
    );
    await page.getByTestId('m12-first-tab-bus').click();
    await page.getByTestId('m12-bus-scenario-emergency_brake').click();
    await page.getByTestId('m12-bus-frame-cabin').click();
    await page.getByTestId('m12-bus-scenario-sudden_start').click();
    await page.getByTestId('m12-bus-frame-ground').click();
    const sub1Audit = await assertAllTouchTargetsAndNoOverflow(page, '1280x720 M12 Sub1');
    await assertCleanScienceText(page, '1280x720 M12 Sub1');
    await page.locator('[data-testid="macro-canvas-stage"] svg').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(screenshotDir, 'm12-01-desktop-sub1-first-law.png'),
    });

    // --- 切換至過關任務模式 ---
    await page.getByTestId('mode-mission').click();
    await page.getByTestId('mission-panel').waitFor({ state: 'visible' });
    assert.match(
      await page.getByTestId('m12-mission-progress-badge').innerText(),
      /0 \/ 3/,
    );
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'Mode switch must not auto-play',
    );

    // --- 任務 1：子實驗 2 固定系統總質量採集 ≥ 3 組數據點並驗證 a-F 過原點直線 ---
    await page.getByTestId('m12-mission-jump-M12-T1').click();
    await page.getByTestId('m12-pulley-mode-fixed-mass').waitFor({ state: 'visible' });
    await page.getByTestId('m12-pulley-capture').click();
    await page.getByTestId('m12-transfer-to-hanger').click();
    await page.getByTestId('m12-pulley-capture').click();
    await page.getByTestId('m12-transfer-to-hanger').click();
    await page.getByTestId('m12-pulley-capture').click();

    assert.match(
      await page.getByTestId('m12-pulley-regression-summary').innerText(),
      /已通過原點/,
    );
    await page.getByTestId('m12-mission-check-M12-T1').click();
    assert.match(
      await page.getByTestId('m12-mission-feedback').innerText(),
      /過關/,
    );
    assert.match(
      await page.getByTestId('m12-mission-progress-badge').innerText(),
      /1 \/ 3/,
    );
    const sub2Audit = await assertAllTouchTargetsAndNoOverflow(page, '1280x720 M12 Sub2');
    await assertCleanScienceText(page, '1280x720 M12 Sub2');
    await page.getByTestId('m12-pulley-regression-summary').scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(screenshotDir, 'm12-02-desktop-sub2-mission1.png'),
    });

    // --- 任務 2：子實驗 3 電梯視重 60 kg 減重調校至 48.0 kgw (a = -1.96 m/s²) ---
    await page.getByTestId('mission-card-M12-T2').click();
    await page.getByTestId('m12-mission-jump-M12-T2').click();
    await page.getByTestId('m12-sub3-elevator').waitFor({ state: 'visible' });

    // 驗證 5 組快選情境
    await page.getByTestId('m12-elev-preset-accel_up').click();
    assert.match(
      await page.getByTestId('m12-elev-regime-badge').innerText(),
      /超重/,
    );
    await page.getByTestId('m12-elev-preset-const_up').click();
    assert.match(
      await page.getByTestId('m12-elev-reading-kgw').innerText(),
      /60\.00 kgw/,
    );
    await page.getByTestId('m12-elev-preset-free_fall').click();
    assert.match(
      await page.getByTestId('m12-elev-reading-kgw').innerText(),
      /0\.00 kgw/,
    );
    assert.match(
      await page.getByTestId('m12-elev-regime-badge').innerText(),
      /完全失重/,
    );
    await page.getByTestId('m12-elev-preset-decel_up').click();
    await page.getByTestId('m12-elev-preset-rest').click();

    // 調整至 a = -1.96 m/s² 使 60 kg 讀數為 48.0 kgw
    await setRangeValue(page.getByTestId('m12-elev-accel-slider'), -1.96);
    assert.match(
      await page.getByTestId('m12-elev-reading-kgw').innerText(),
      /48\.00 kgw/,
    );
    assert.match(
      await page.getByTestId('m12-elev-reading-n').innerText(),
      /470\.4 N/,
    );
    await page.getByTestId('m12-elev-unit-n').click();
    await page.getByTestId('m12-elev-unit-kgw').click();

    await page.getByTestId('m12-mission-check-M12-T2').click();
    assert.match(
      await page.getByTestId('m12-mission-feedback').innerText(),
      /過關/,
    );
    assert.match(
      await page.getByTestId('m12-mission-progress-badge').innerText(),
      /2 \/ 3/,
    );
    const sub3Audit = await assertAllTouchTargetsAndNoOverflow(page, '1280x720 M12 Sub3');
    await assertCleanScienceText(page, '1280x720 M12 Sub3');
    await page.getByTestId('m12-elev-svg-stage').scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(screenshotDir, 'm12-03-desktop-sub3-elevator-mission2.png'),
    });

    // --- 任務 3：子實驗 4 牛頓第三運動定律（雙彈簧秤、火箭噴氣、冰面互推 1:3） ---
    await page.getByTestId('mission-card-M12-T3').click();
    await page.getByTestId('m12-mission-jump-M12-T3').click();
    await page.getByTestId('m12-sub4-third-law').waitFor({ state: 'visible' });

    // 驗證雙彈簧秤對拉
    await page.getByTestId('m12-dual-preset-25').click();
    assert.match(
      await page.getByTestId('m12-dual-scale-a').innerText(),
      /25\.00 N/,
    );
    assert.match(
      await page.getByTestId('m12-dual-scale-b').innerText(),
      /25\.00 N/,
    );
    await page.getByTestId('m12-dual-equilibrium-comparison').waitFor({ state: 'visible' });

    // 驗證火箭噴氣推進
    await page.getByTestId('m12-third-tab-rocket_thrust').click();
    assert.match(
      await page.getByTestId('m12-rocket-thrust-value').innerText(),
      /25000\.00 N/,
    );
    await page.getByTestId('m12-rocket-env-earth').click();
    await page.getByTestId('m12-rocket-step').click();
    await page.getByTestId('m12-rocket-env-space').click();

    // 驗證無摩擦冰面互推 1:3 (30 vs 90 kg) 並執行互推
    await page.getByTestId('m12-third-tab-ice_push').click();
    await page.getByTestId('m12-ice-preset-30-90').click();
    await page.getByTestId('m12-ice-execute-push').click();
    await page.waitForTimeout(260);
    assert.match(
      await page.getByTestId('m12-ice-force-ratio').innerText(),
      /1 : 1/,
    );
    assert.match(
      await page.getByTestId('m12-ice-accel-ratio').innerText(),
      /3\.00 : 1/,
    );

    await page.getByTestId('m12-mission-check-M12-T3').click();
    assert.match(
      await page.getByTestId('m12-mission-feedback').innerText(),
      /過關/,
    );
    assert.match(
      await page.getByTestId('m12-mission-progress-badge').innerText(),
      /3 \/ 3/,
    );

    // 切換模式保留進度且不自動播放
    await page.getByTestId('mode-explore').click();
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
    );
    await page.getByTestId('mode-mission').click();
    assert.match(
      await page.getByTestId('m12-mission-progress-badge').innerText(),
      /3 \/ 3/,
    );

    const sub4Audit = await assertAllTouchTargetsAndNoOverflow(page, '1280x720 M12 Sub4');
    await assertCleanScienceText(page, '1280x720 M12 Sub4');
    await page.getByTestId('m12-ice-svg-stage').scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(screenshotDir, 'm12-04-desktop-sub4-ice-mission3.png'),
    });
    await desktopCtx.close();

    // 2. 平板橫向 1024x768（觸控）
    const tabletLandCtx = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const landPage = await tabletLandCtx.newPage();
    landPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[1024x768] ${msg.text()}`);
    });
    landPage.on('pageerror', (err) => {
      pageErrors.push(`[1024x768] ${err.message}`);
    });

    await landPage.goto(url, { waitUntil: 'networkidle' });
    await landPage.getByTestId('grade-band-9A').tap();
    await landPage.getByTestId('module-tab-M12').tap();
    await landPage.getByTestId('m12-subexp-tab-sub2_second_law').tap();
    await landPage.getByTestId('m12-pulley-mode-fixed-force').tap();
    await landPage.getByTestId('m12-pulley-capture').tap();
    await landPage.getByTestId('m12-subexp-tab-sub3_elevator_apparent_weight').tap();
    await landPage.getByTestId('m12-elev-preset-accel_up').tap();
    const landSub3Audit = await assertAllTouchTargetsAndNoOverflow(
      landPage,
      '1024x768 M12 Sub3',
    );
    await assertCleanScienceText(landPage, '1024x768 M12 Sub3');
    await landPage.getByTestId('m12-elev-svg-stage').scrollIntoViewIfNeeded();
    await landPage.waitForTimeout(220);
    await landPage.screenshot({
      path: path.join(screenshotDir, 'm12-05-tablet-landscape-1024x768-sub3.png'),
    });
    await tabletLandCtx.close();

    // 3. 平板直向 768x1024（觸控）
    const tabletPortCtx = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const portPage = await tabletPortCtx.newPage();
    portPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[768x1024] ${msg.text()}`);
    });
    portPage.on('pageerror', (err) => {
      pageErrors.push(`[768x1024] ${err.message}`);
    });

    await portPage.goto(url, { waitUntil: 'networkidle' });
    await portPage.getByTestId('grade-band-9A').tap();
    await portPage.getByTestId('module-tab-M12').tap();
    await portPage.getByTestId('mode-mission').tap();
    await portPage.getByTestId('m12-subexp-tab-sub4_third_law').tap();
    await portPage.getByTestId('m12-dual-preset-40').tap();
    const portSub4Audit = await assertAllTouchTargetsAndNoOverflow(
      portPage,
      '768x1024 M12 Sub4',
    );
    await assertCleanScienceText(portPage, '768x1024 M12 Sub4');
    await portPage.screenshot({
      path: path.join(screenshotDir, 'm12-06-tablet-portrait-768x1024-sub4.png'),
    });
    await tabletPortCtx.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          missionsPassed: 3,
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktopSub1: sub1Audit,
            desktopSub2: sub2Audit,
            desktopSub3: sub3Audit,
            desktopSub4: sub4Audit,
            tabletLandscapeSub3: landSub3Audit,
            tabletPortraitSub4: portSub4Audit,
          },
          screenshots: [
            'tests/e2e/screenshots/m12-01-desktop-sub1-first-law.png',
            'tests/e2e/screenshots/m12-02-desktop-sub2-mission1.png',
            'tests/e2e/screenshots/m12-03-desktop-sub3-elevator-mission2.png',
            'tests/e2e/screenshots/m12-04-desktop-sub4-ice-mission3.png',
            'tests/e2e/screenshots/m12-05-tablet-landscape-1024x768-sub3.png',
            'tests/e2e/screenshots/m12-06-tablet-portrait-768x1024-sub4.png',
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
