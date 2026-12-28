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
      const safeRelative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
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

async function assertTouchTargetsAndNoOverflow(page, label) {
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
    `[${label}] Touch target < 44px: ${JSON.stringify(audit.violations)}`,
  );
  assert.ok(
    audit.scrollWidth <= audit.innerWidth + 1,
    `[${label}] Horizontal overflow: scrollWidth=${audit.scrollWidth}, innerWidth=${audit.innerWidth}`,
  );
  return audit;
}

async function assertCleanScienceText(page, label) {
  const bodyText = await page.evaluate(() => document.body.innerText);
  const match = bodyText.match(FORBIDDEN_TEXT_REGEX);
  assert.equal(
    match,
    null,
    `[${label}] Forbidden textbook/publisher text leaked: ${match ? match[0] : ''}`,
  );
}

async function setRangeValue(page, testId, value) {
  await page.getByTestId(testId).evaluate((el, val) => {
    const input = el;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    ).set;
    setter.call(input, String(val));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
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
    // 1. 桌面橫向 1280x720：M13 全部 3 個子實驗與 3 題過關任務完整實測
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
    });
    const page = await desktopContext.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[1280x720] ${msg.text()}`);
    });
    page.on('pageerror', (err) => pageErrors.push(`[1280x720] ${err.message}`));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`[1280x720] ${res.status()} ${res.url()}`);
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.getByTestId('grade-band-9A').click();
    await page.getByTestId('module-tab-M13').click();
    await page.getByTestId('m13-module').waitFor({ state: 'visible' });

    assert.equal(
      await page.getByTestId('macro-canvas-stage').getAttribute('data-canvas-theme'),
      'dark-exception',
      'M13 macro-canvas-stage must declare dark-exception',
    );
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'M13 must default to paused playback',
    );

    // 子實驗 1：等速率圓周運動與剪斷細繩切線精準擊靶
    await page.getByTestId('m13-sub1-circular').waitFor({ state: 'visible' });
    await page.getByTestId('m13-toggle-tangent-guide').click();
    await page.getByTestId('m13-jump-deg-270').click();
    // 270° + 15 steps * 4.5837° ≈ 338.75°，精準切線命中右上靶心 (2.2, 2.0)
    for (let i = 0; i < 15; i++) {
      await page.getByTestId('m13-sub1-step').click();
    }
    await page.getByTestId('m13-cut-string-btn').click();
    await page.waitForTimeout(200);
    await page.getByTestId('m13-sub1-record').click();
    assert.match(await page.getByTestId('data-point-count').innerText(), /[1-9]\d* 筆數據點/);

    const sub1Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M13 SubExp1');
    await assertCleanScienceText(page, '1280x720 M13 SubExp1');
    await page.screenshot({
      path: path.join(screenshotDir, 'm13-desktop-sub1-circular.png'),
    });

    // 子實驗 2：手搖橡皮塞 1 砝碼 vs 4 砝碼（頻率變 2 倍）
    await page.getByTestId('m13-tab-sub2_rubber_stopper').click();
    await page.getByTestId('m13-sub2-rubber-stopper').waitFor({ state: 'visible' });
    await page.getByTestId('m13-weight-preset-1').click();
    await setRangeValue(page, 'm13-sub2-freq-slider', 1.25);
    await page.getByTestId('m13-sub2-record').click();

    await page.getByTestId('m13-weight-preset-4').click();
    await setRangeValue(page, 'm13-sub2-freq-slider', 2.49);
    await page.getByTestId('m13-sub2-record').click();

    const sub2Audit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M13 SubExp2');
    await assertCleanScienceText(page, '1280x720 M13 SubExp2');
    await page.screenshot({
      path: path.join(screenshotDir, 'm13-desktop-sub2-stopper.png'),
    });

    // 子實驗 3：萬有引力定律與深色太空克卜勒第二定律軌道
    await page.getByTestId('m13-tab-sub3_gravity_kepler').click();
    await page.getByTestId('m13-sub3-gravity-kepler').waitFor({ state: 'visible' });
    assert.equal(
      await page.getByTestId('m13-space-canvas').getAttribute('data-canvas-theme'),
      'dark-exception',
    );

    // 驗證萬有引力 1/r^2（距離 r=2m 時倍率 0.250×）
    await page.getByTestId('m13-sub3-mode-gravitation').click();
    await page.getByTestId('m13-grav-r-2').click();
    assert.match(await page.getByTestId('m13-grav-inverse-badge').innerText(), /0\.250×/);
    const sub3GravAudit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M13 SubExp3 Grav');
    await page.screenshot({
      path: path.join(screenshotDir, 'm13-desktop-sub3-gravitation.png'),
    });

    // 切回衛星軌道：測試墜落、逃逸、橢圓並開啟克卜勒面積掃描
    await page.getByTestId('m13-sub3-mode-kepler').click();
    await page.getByTestId('m13-orbit-preset-crash').click();
    assert.match(await page.getByTestId('m13-orbit-regime-badge').innerText(), /墜落軌道/);
    await page.getByTestId('m13-orbit-preset-escape').click();
    assert.match(await page.getByTestId('m13-orbit-regime-badge').innerText(), /逃逸軌道/);
    await page.getByTestId('m13-orbit-preset-elliptical').click();
    assert.match(await page.getByTestId('m13-orbit-regime-badge').innerText(), /穩定橢圓軌道/);
    await page.getByTestId('m13-kepler-area-toggle').click();
    await page.getByTestId('m13-kepler-sectors').waitFor({ state: 'visible' });
    await page.getByTestId('m13-sub3-step').click();
    await page.getByTestId('m13-sub3-record').click();
    await page.getByTestId('m13-space-canvas').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);

    const sub3KeplerAudit = await assertTouchTargetsAndNoOverflow(
      page,
      '1280x720 M13 SubExp3 Kepler',
    );
    await assertCleanScienceText(page, '1280x720 M13 SubExp3 Kepler');
    await page.screenshot({
      path: path.join(screenshotDir, 'm13-desktop-sub3-kepler.png'),
    });

    // 切換過關任務模式：不自動播放、不清空進度、不遮擋底欄，依序通過 3 題
    const pointsBeforeMission = await page.getByTestId('data-point-count').innerText();
    await page.getByTestId('mode-mission').click();
    await page.getByTestId('mission-panel').waitFor({ state: 'visible' });
    assert.equal(await page.getByTestId('playback-toggle').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.getByTestId('data-point-count').innerText(), pointsBeforeMission);

    const layoutCheck = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="mission-panel"]');
      const footer = document.querySelector('footer[aria-label="模擬播放控制列"]');
      if (!panel || !footer) return null;
      return {
        panelBottom: panel.getBoundingClientRect().bottom,
        footerTop: footer.getBoundingClientRect().top,
      };
    });
    assert.ok(layoutCheck, 'Mission panel and footer must exist');
    assert.ok(
      layoutCheck.panelBottom <= layoutCheck.footerTop + 1,
      `Mission panel overlaps footer: panelBottom=${layoutCheck.panelBottom}, footerTop=${layoutCheck.footerTop}`,
    );

    // 任務 1 檢核
    await page.getByTestId('mission-card-M13-T1').click();
    await page.getByTestId('m13-mission-check-M13-T1').click();
    assert.match(await page.getByTestId('m13-mission-feedback').innerText(), /過關/);

    // 任務 2 檢核
    await page.getByTestId('mission-card-M13-T2').click();
    await page.getByTestId('m13-mission-check-M13-T2').click();
    assert.match(await page.getByTestId('m13-mission-feedback').innerText(), /過關/);

    // 任務 3 檢核
    await page.getByTestId('mission-card-M13-T3').click();
    await page.getByTestId('m13-mission-check-M13-T3').click();
    assert.match(await page.getByTestId('m13-mission-feedback').innerText(), /過關/);
    assert.match(await page.getByTestId('m13-mission-progress-badge').innerText(), /已通關 3 \/ 3/);

    const missionAudit = await assertTouchTargetsAndNoOverflow(page, '1280x720 M13 Missions');
    await assertCleanScienceText(page, '1280x720 M13 Missions');
    await page.screenshot({
      path: path.join(screenshotDir, 'm13-desktop-missions-passed.png'),
    });
    await desktopContext.close();

    // 2. 平板橫向 1024x768（真實觸控 tap）
    const landscapeContext = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const landscapePage = await landscapeContext.newPage();
    landscapePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[1024x768] ${msg.text()}`);
    });
    landscapePage.on('pageerror', (err) => pageErrors.push(`[1024x768] ${err.message}`));

    await landscapePage.goto(url, { waitUntil: 'networkidle' });
    await landscapePage.getByTestId('grade-band-9A').tap();
    await landscapePage.getByTestId('module-tab-M13').tap();
    await landscapePage.getByTestId('m13-tab-sub3_gravity_kepler').tap();
    await landscapePage.getByTestId('m13-orbit-preset-elliptical').tap();
    await landscapePage.getByTestId('m13-kepler-area-toggle').tap();
    await landscapePage.getByTestId('m13-space-canvas').scrollIntoViewIfNeeded();
    await landscapePage.waitForTimeout(150);
    const landscapeAudit = await assertTouchTargetsAndNoOverflow(
      landscapePage,
      '1024x768 M13 SubExp3',
    );
    await assertCleanScienceText(landscapePage, '1024x768 M13 SubExp3');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm13-tablet-landscape-1024x768.png'),
    });
    await landscapeContext.close();

    // 3. 平板直向 768x1024（真實觸控 tap）
    const portraitContext = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const portraitPage = await portraitContext.newPage();
    portraitPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[768x1024] ${msg.text()}`);
    });
    portraitPage.on('pageerror', (err) => pageErrors.push(`[768x1024] ${err.message}`));

    await portraitPage.goto(url, { waitUntil: 'networkidle' });
    await portraitPage.getByTestId('grade-band-9A').tap();
    await portraitPage.getByTestId('module-tab-M13').tap();
    await portraitPage.getByTestId('m13-tab-sub3_gravity_kepler').tap();
    await portraitPage.getByTestId('mode-mission').tap();
    await portraitPage.getByTestId('mission-card-M13-T3').tap();
    const portraitAudit = await assertTouchTargetsAndNoOverflow(
      portraitPage,
      '768x1024 M13 Mission',
    );
    await assertCleanScienceText(portraitPage, '768x1024 M13 Mission');
    await portraitPage.screenshot({
      path: path.join(screenshotDir, 'm13-tablet-portrait-768x1024.png'),
    });
    await portraitContext.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400 responses: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          subExperimentsChecked: 3,
          missionsPassed: 3,
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktopSub1: sub1Audit,
            desktopSub2: sub2Audit,
            desktopSub3Grav: sub3GravAudit,
            desktopSub3Kepler: sub3KeplerAudit,
            desktopMissions: missionAudit,
            tablet1024x768: landscapeAudit,
            tablet768x1024: portraitAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/m13-desktop-sub1-circular.png',
            'tests/e2e/screenshots/m13-desktop-sub2-stopper.png',
            'tests/e2e/screenshots/m13-desktop-sub3-gravitation.png',
            'tests/e2e/screenshots/m13-desktop-sub3-kepler.png',
            'tests/e2e/screenshots/m13-desktop-missions-passed.png',
            'tests/e2e/screenshots/m13-tablet-landscape-1024x768.png',
            'tests/e2e/screenshots/m13-tablet-portrait-768x1024.png',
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
