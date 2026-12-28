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

async function assertMissionPanelNotOccluded(page, contextLabel) {
  const layout = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="mission-panel"]');
    const playback = document.querySelector('[data-testid="playback-toggle"]');
    if (!panel || !playback) return null;
    const panelRect = panel.getBoundingClientRect();
    const playbackRect = playback.getBoundingClientRect();
    return {
      panelBottom: Number(panelRect.bottom.toFixed(1)),
      playbackTop: Number(playbackRect.top.toFixed(1)),
      panelHeight: Number(panelRect.height.toFixed(1)),
    };
  });
  assert.ok(layout, `[${contextLabel}] Missing mission-panel or playback-toggle`);
  assert.ok(
    layout.panelBottom <= layout.playbackTop + 2,
    `[${contextLabel}] MissionPanel bottom (${layout.panelBottom}) overlaps PlaybackBar top (${layout.playbackTop})`,
  );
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
    // 1. 桌面橫向 1280x720：M07 子實驗 1–3 與 3 題過關任務完整通關
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
    });
    const page = await desktopContext.newPage();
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
    await page.getByTestId('grade-band-8B').click();
    await page.getByTestId('module-tab-M07').click();
    await page.getByTestId('macro-canvas-stage').waitFor({ state: 'visible' });

    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'M07 initial playback must be paused',
    );
    assert.equal(
      await page.getByTestId('macro-canvas-stage').getAttribute('data-canvas-theme'),
      'light',
      'M07 must use light canvas theme',
    );

    // 切至過關任務模式，確認不自動播放且任務面板不被底欄遮擋
    await page.getByTestId('mode-mission').click();
    await page.getByTestId('mission-panel').waitFor({ state: 'visible' });
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'Mode switch must not auto-play',
    );
    await assertMissionPanelNotOccluded(page, '1280x720 M07-T1');

    // --- 任務 1：子實驗 1 密閉容器小蘇打＋稀鹽酸反應前後記錄 ---
    const sub1Audit = await assertAllTouchTargetsAndNoOverflow(page, '1280x720 M07 Sub1');
    await assertCleanScienceText(page, '1280x720 M07 Sub1');

    // 先記錄 0% 密閉質量
    await page.getByRole('button', { name: '記錄數據' }).click();
    assert.match(await page.getByTestId('data-point-count').innerText(), /1 筆數據點/);

    // 2x 播放至 100% 完成
    await page.getByTestId('playback-speed-2').click();
    await page.getByTestId('playback-toggle').click();
    await page.getByText('反應完成 · 100%').waitFor({ state: 'visible', timeout: 8000 });
    await page.getByTestId('playback-toggle').click();

    // 記錄 100% 密閉質量
    await page.getByRole('button', { name: '記錄數據' }).click();
    assert.match(await page.getByTestId('data-point-count').innerText(), /2 筆數據點/);

    // 驗證任務 1 通關
    await page.getByTestId('m07-mission-check-M07-T1').click();
    assert.match(await page.getByTestId('m07-mission-feedback').innerText(), /過關/);
    assert.match(await page.getByTestId('m07-mission-progress-badge').innerText(), /已通關 1 \/ 3/);

    await page.screenshot({
      path: path.join(screenshotDir, 'm07-01-sub1-desktop-1280x720.png'),
    });

    // --- 任務 2：子實驗 2 獨立平衡至少 2 道反應式 ---
    await page.getByTestId('mission-card-M07-T2').click();
    await page.getByTestId('m07-mission-jump-M07-T2').click();
    const sub2Audit = await assertAllTouchTargetsAndNoOverflow(page, '1280x720 M07 Sub2');
    await assertCleanScienceText(page, '1280x720 M07 Sub2');

    // 平衡「生成水」：2 H2 + O2 -> 2 H2O
    await page.getByRole('button', { name: '增加 H2', exact: true }).click();
    await page.getByRole('button', { name: '增加 H2O', exact: true }).click();
    assert.match(await page.getByRole('status').innerText(), /平衡，已是最簡整數比/);

    // 平衡「甲烷燃燒」：CH4 + 2 O2 -> CO2 + 2 H2O
    await page.getByRole('button', { name: /甲烷燃燒/ }).click();
    await page.getByRole('button', { name: '增加 O2', exact: true }).click();
    await page.getByRole('button', { name: '增加 H2O', exact: true }).click();
    assert.match(await page.getByRole('status').innerText(), /平衡，已是最簡整數比/);

    await page.getByTestId('m07-mission-check-M07-T2').click();
    assert.match(await page.getByTestId('m07-mission-feedback').innerText(), /過關/);
    assert.match(await page.getByTestId('m07-mission-progress-badge').innerText(), /已通關 2 \/ 3/);

    await page.screenshot({
      path: path.join(screenshotDir, 'm07-02-sub2-desktop-1280x720.png'),
    });

    // --- 任務 3：子實驗 3 燃燒、石蕊、氧化還原與活性排序 ---
    await page.getByTestId('mission-card-M07-T3').click();
    await page.getByTestId('m07-mission-jump-M07-T3').click();
    await page.getByTestId('m07-redox-section-a').waitFor({ state: 'visible' });
    const sub3Audit = await assertAllTouchTargetsAndNoOverflow(page, '1280x720 M07 Sub3');
    await assertCleanScienceText(page, '1280x720 M07 Sub3');

    // 區塊 A：Mg, Zn, Cu, S 燃燒與石蕊測試
    for (const sym of ['Mg', 'Zn', 'Cu', 'S']) {
      await page.getByTestId(`m07-sample-${sym}`).click();
      await page.getByTestId('m07-burn-btn').click();
      await page.getByTestId('m07-litmus-btn').click();
    }
    assert.match(
      await page.getByTestId('m07-redox-section-a').innerText(),
      /藍色石蕊 → 變紅色/,
    );

    await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="macro-canvas-stage"]');
      if (stage) stage.scrollTop = 0;
    });
    await page.screenshot({
      path: path.join(screenshotDir, 'm07-03a-sub3-combustion-1280x720.png'),
    });

    // 區塊 B：Mg + CO2、C + CuO 與高爐煉鐵演示
    for (const demo of ['mg_co2', 'c_cuo', 'c_fe2o3']) {
      await page.getByTestId(`m07-redox-demo-${demo}`).click();
      await page.getByTestId('m07-run-redox-btn').click();
    }

    // 排出 Mg > C > Zn > Cu
    for (const sym of ['Mg', 'C', 'Zn', 'Cu']) {
      await page.getByTestId(`m07-order-chip-${sym}`).click();
    }
    assert.match(await page.getByTestId('m07-order-status').innerText(), /排序正確/);

    await page.getByTestId('m07-mission-check-M07-T3').click();
    assert.match(await page.getByTestId('m07-mission-feedback').innerText(), /過關/);
    assert.match(await page.getByTestId('m07-mission-progress-badge').innerText(), /已通關 3 \/ 3/);

    // 切換模式保留過關進度與暫停狀態
    await page.getByTestId('mode-explore').click();
    await page.getByTestId('mode-mission').click();
    assert.match(await page.getByTestId('m07-mission-progress-badge').innerText(), /已通關 3 \/ 3/);
    assert.equal(
      await page.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
    );
    await assertMissionPanelNotOccluded(page, '1280x720 M07-T3');

    await page.getByTestId('m07-activity-order-section').scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(screenshotDir, 'm07-03b-sub3-redox-1280x720.png'),
    });
    await desktopContext.close();

    // 2. 平板橫向 1024x768（真實觸控 tap）
    const landscapeContext = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const landscapePage = await landscapeContext.newPage();
    landscapePage.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[1024x768] ${msg.text()}`);
      }
    });
    landscapePage.on('pageerror', (err) => {
      pageErrors.push(`[1024x768] ${err.message}`);
    });

    await landscapePage.goto(url, { waitUntil: 'networkidle' });
    await landscapePage.getByTestId('grade-band-8B').tap();
    await landscapePage.getByTestId('module-tab-M07').tap();
    await landscapePage.getByTestId('m07-subtab-sub3_redox').tap();
    await landscapePage.getByTestId('mode-mission').tap();
    await landscapePage.getByTestId('m07-redox-section-a').waitFor({ state: 'visible' });
    await landscapePage.getByTestId('m07-burn-btn').tap();
    await landscapePage.getByTestId('m07-litmus-btn').tap();
    await assertMissionPanelNotOccluded(landscapePage, '1024x768 M07 Sub3 mission');
    const landscapeAudit = await assertAllTouchTargetsAndNoOverflow(
      landscapePage,
      '1024x768 M07 Sub3',
    );
    await assertCleanScienceText(landscapePage, '1024x768 M07 Sub3');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm07-04-tablet-landscape-1024x768.png'),
    });
    await landscapeContext.close();

    // 3. 平板直向 768x1024（真實觸控 tap）
    const portraitContext = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const portraitPage = await portraitContext.newPage();
    portraitPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[768x1024] ${msg.text()}`);
      }
    });
    portraitPage.on('pageerror', (err) => {
      pageErrors.push(`[768x1024] ${err.message}`);
    });

    await portraitPage.goto(url, { waitUntil: 'networkidle' });
    await portraitPage.getByTestId('grade-band-8B').tap();
    await portraitPage.getByTestId('module-tab-M07').tap();
    await portraitPage.getByTestId('m07-subtab-sub2_balance').tap();
    await portraitPage.getByTestId('mode-mission').tap();
    const portraitAudit = await assertAllTouchTargetsAndNoOverflow(
      portraitPage,
      '768x1024 M07 Sub2',
    );
    await assertCleanScienceText(portraitPage, '768x1024 M07 Sub2');
    await portraitPage.screenshot({
      path: path.join(screenshotDir, 'm07-05-tablet-portrait-768x1024.png'),
    });
    await portraitContext.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400 responses: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          missionsPassed: ['M07-T1', 'M07-T2', 'M07-T3'],
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            desktopSub1: sub1Audit,
            desktopSub2: sub2Audit,
            desktopSub3: sub3Audit,
            tablet1024x768: landscapeAudit,
            tablet768x1024: portraitAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/m07-01-sub1-desktop-1280x720.png',
            'tests/e2e/screenshots/m07-02-sub2-desktop-1280x720.png',
            'tests/e2e/screenshots/m07-03a-sub3-combustion-1280x720.png',
            'tests/e2e/screenshots/m07-03b-sub3-redox-1280x720.png',
            'tests/e2e/screenshots/m07-04-tablet-landscape-1024x768.png',
            'tests/e2e/screenshots/m07-05-tablet-portrait-768x1024.png',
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
