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
    // 1. 桌面橫向 1280x720：M08 全 3 個子實驗與 3 題過關任務實際通關
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
    });
    const desktopPage = await desktopContext.newPage();
    desktopPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[1280x720] ${msg.text()}`);
      }
    });
    desktopPage.on('pageerror', (err) => {
      pageErrors.push(`[1280x720] ${err.message}`);
    });
    desktopPage.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push(`[1280x720] ${res.status()} ${res.url()}`);
      }
    });

    await desktopPage.goto(url, { waitUntil: 'networkidle' });
    await desktopPage.getByTestId('grade-band-8B').click();
    await desktopPage.getByTestId('module-tab-M08').click();
    await desktopPage.getByTestId('m08-module-root').waitFor({ state: 'visible' });

    assert.equal(
      await desktopPage
        .getByTestId('macro-canvas-stage')
        .getAttribute('data-canvas-theme'),
      'light',
      'M08 must use light canvas theme',
    );
    assert.equal(
      await desktopPage.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'M08 must start paused',
    );
    assert.match(
      await desktopPage.getByTestId('module-status-pill').innerText(),
      /M08 已就緒/,
    );
    assert.equal(
      await desktopPage.getByTestId('micro-lens-overlay').getAttribute('data-mode'),
      'dissociation',
      'M08 sub1 must link MicroLensOverlay to electrolyte dissociation mode',
    );

    // 子實驗 1 (a) 標準物質導電與電中性測試（含固態食鹽未建模 pH）
    await desktopPage.getByTestId('m08-specimen-cacl2_aq').click();
    assert.match(
      await desktopPage.getByTestId('m08-cond-electroneutrality').innerText(),
      /4 × \(\+2\) \+ 8 × \(-1\) = 0/,
    );
    await desktopPage.getByTestId('m08-specimen-nacl_solid').click();
    assert.equal(
      await desktopPage.getByTestId('m08-cond-ph-readout').innerText(),
      '—',
      'Solid NaCl pH must be unmodeled "—"',
    );
    assert.match(
      await desktopPage.getByTestId('m08-cond-bulb-badge').innerText(),
      /不導電/,
    );

    const sub1Audit = await assertAllTouchTargetsAndNoOverflow(
      desktopPage,
      '1280x720 M08 Sub1 explore',
    );
    await assertCleanScienceText(desktopPage, '1280x720 M08 Sub1 explore');

    // 子實驗 1 (b) 酸鹼中和放熱與蒸發結晶
    await desktopPage.getByTestId('m08-sub1-tab-neutralization').click();
    await desktopPage.getByTestId('m08-neut-add-10').click();
    await desktopPage.getByTestId('m08-neut-add-10').click();
    assert.match(
      await desktopPage.getByTestId('m08-neut-status-badge').innerText(),
      /恰好完全中和/,
    );
    assert.equal(
      await desktopPage.getByTestId('m08-neut-ph').innerText(),
      '7.00',
    );
    await desktopPage.getByTestId('m08-neut-record').click();
    assert.match(
      await desktopPage.getByTestId('data-point-count').innerText(),
      /1 筆數據點/,
    );
    await desktopPage.getByTestId('m08-neut-evaporate').click();
    assert.match(
      await desktopPage.getByTestId('m08-neut-crystal-text').innerText(),
      /純白食鹽晶體/,
    );
    await desktopPage.getByTestId('m08-neutralization-svg').scrollIntoViewIfNeeded();
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 'm08-02-sub1-neutralization-1280x720.png'),
    });

    // 切至過關任務模式並確認保持暫停
    await desktopPage.getByTestId('mode-mission').click();
    await desktopPage.getByTestId('mission-panel').waitFor({ state: 'visible' });
    assert.equal(
      await desktopPage.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
      'Switching to mission mode must stay paused',
    );

    // 任務 1：切回導電分頁 -> 5 杯未知液盲測鑑別 + 石蕊試紙分類
    await desktopPage.getByTestId('m08-sub1-tab-conductivity').click();
    await desktopPage.getByTestId('m08-cond-source-unknown').click();

    const unknownTargets = [
      ['unknown_a', 'acidic_electrolyte'],
      ['unknown_b', 'basic_electrolyte'],
      ['unknown_c', 'neutral_electrolyte'],
      ['unknown_d', 'non_electrolyte'],
      ['unknown_e', 'non_electrolyte'],
    ];
    for (const [id, category] of unknownTargets) {
      await desktopPage.getByTestId(`m08-unknown-beaker-${id}`).click();
      await desktopPage.getByTestId('m08-cond-litmus-test').click();
      await desktopPage.getByTestId(`m08-unknown-classify-${category}`).click();
    }

    await desktopPage.getByTestId('m08-conductivity-svg').scrollIntoViewIfNeeded();
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 'm08-01-sub1-conductivity-1280x720.png'),
    });

    await desktopPage.getByTestId('m08-mission-check-M08-T1').click();
    assert.match(
      await desktopPage.getByTestId('m08-mission-feedback').innerText(),
      /過關！/,
    );
    assert.match(
      await desktopPage.getByTestId('m08-mission-progress-badge').innerText(),
      /已通關 1 \/ 3/,
    );

    // 任務 2：前往子實驗 2，驗證微觀放大鏡切換至 reaction 模式 + 硫代硫酸鈉 3 組不同溫度 1/t 採點
    await desktopPage.getByTestId('mission-card-M08-T2').click();
    await desktopPage.getByTestId('m08-mission-jump-M08-T2').click();
    await desktopPage
      .getByTestId('m08-sub2-reaction-rate')
      .waitFor({ state: 'visible' });
    assert.equal(
      await desktopPage.getByTestId('micro-lens-overlay').getAttribute('data-mode'),
      'reaction',
      'M08 sub2 must link MicroLensOverlay to reaction mode',
    );

    for (const tempC of [20, 40, 60]) {
      await desktopPage.getByTestId(`m08-thio-temp-${tempC}`).click();
      await desktopPage.getByTestId('m08-thio-fast-obscure').click();
      await desktopPage.getByTestId('m08-thio-record-point').click();
    }

    const sub2Audit = await assertAllTouchTargetsAndNoOverflow(
      desktopPage,
      '1280x720 M08 Sub2 thiosulfate',
    );
    await assertCleanScienceText(desktopPage, '1280x720 M08 Sub2 thiosulfate');
    await desktopPage.getByTestId('m08-thio-flask-svg').scrollIntoViewIfNeeded();
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 'm08-03-sub2-thiosulfate-1280x720.png'),
    });

    // 也測試子實驗 2 的大理岩與雙氧水情境確保無錯誤
    await desktopPage.getByTestId('m08-rate-tab-marble').click();
    await desktopPage.getByTestId('m08-marble-form-powder').click();
    await desktopPage.getByTestId('m08-marble-conc-2').click();
    await desktopPage.getByTestId('m08-rate-tab-h2o2').click();
    await desktopPage.getByTestId('m08-h2o2-catalyst-toggle').click();
    await desktopPage.getByTestId('m08-rate-tab-thiosulfate').click();

    await desktopPage.getByTestId('m08-t2-choice-higher_temp_faster').click();
    await desktopPage.getByTestId('m08-mission-check-M08-T2').click();
    assert.match(
      await desktopPage.getByTestId('m08-mission-feedback').innerText(),
      /過關！/,
    );
    assert.match(
      await desktopPage.getByTestId('m08-mission-progress-badge').innerText(),
      /已通關 2 \/ 3/,
    );

    // 任務 3：前往子實驗 3，驗證微觀放大鏡維持 reaction 模式 + 兩套平衡系統 + 橘紅色 rightward 過關
    await desktopPage.getByTestId('mission-card-M08-T3').click();
    await desktopPage.getByTestId('m08-mission-jump-M08-T3').click();
    await desktopPage
      .getByTestId('m08-sub3-equilibrium')
      .waitFor({ state: 'visible' });
    assert.equal(
      await desktopPage.getByTestId('micro-lens-overlay').getAttribute('data-mode'),
      'reaction',
      'M08 sub3 must link MicroLensOverlay to reaction mode',
    );

    // 測試 N2O4 / NO2 溫度擾動系統
    await desktopPage.getByTestId('m08-eq-sys-no2').click();
    await desktopPage.getByTestId('m08-eq-temp-5').click();
    assert.match(
      await desktopPage.getByTestId('m08-eq-shift-badge').innerText(),
      /向左移動/,
    );
    await desktopPage.getByTestId('m08-eq-temp-60').click();
    assert.match(
      await desktopPage.getByTestId('m08-eq-color-badge').innerText(),
      /深紅棕色/,
    );
    await desktopPage.getByTestId('m08-eq-rate-svg').scrollIntoViewIfNeeded();
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 'm08-05-sub3-no2-equilibrium-1280x720.png'),
    });

    // 切回鉻酸鉀/二鉻酸鉀系統，先加鹼變黃再加酸變橘紅
    await desktopPage.getByTestId('m08-eq-sys-chromate').click();
    await desktopPage.getByTestId('m08-eq-add-base').click();
    assert.match(
      await desktopPage.getByTestId('m08-eq-color-badge').innerText(),
      /黃色/,
    );
    await desktopPage.getByTestId('m08-eq-add-acid').click();
    await desktopPage.getByTestId('m08-eq-add-acid').click();
    assert.match(
      await desktopPage.getByTestId('m08-eq-color-badge').innerText(),
      /橘紅色/,
    );
    assert.match(
      await desktopPage.getByTestId('m08-eq-shift-badge').innerText(),
      /向右移動/,
    );

    await desktopPage.getByTestId('m08-t3-choice-forward').click();
    await desktopPage.getByTestId('m08-mission-check-M08-T3').click();
    assert.match(
      await desktopPage.getByTestId('m08-mission-feedback').innerText(),
      /過關！/,
    );
    assert.match(
      await desktopPage.getByTestId('m08-mission-progress-badge').innerText(),
      /已通關 3 \/ 3/,
    );

    const sub3Audit = await assertAllTouchTargetsAndNoOverflow(
      desktopPage,
      '1280x720 M08 Sub3 chromate equilibrium',
    );
    await assertCleanScienceText(
      desktopPage,
      '1280x720 M08 Sub3 chromate equilibrium',
    );
    await desktopPage.getByTestId('m08-eq-rate-svg').scrollIntoViewIfNeeded();
    await desktopPage.screenshot({
      path: path.join(screenshotDir, 'm08-04-sub3-chromate-equilibrium-1280x720.png'),
    });

    // 切換模式保留任務進度且不自動播放
    await desktopPage.getByTestId('mode-explore').click();
    await desktopPage.getByTestId('explore-panel').waitFor({ state: 'visible' });
    await desktopPage.getByTestId('mode-mission').click();
    assert.match(
      await desktopPage.getByTestId('m08-mission-progress-badge').innerText(),
      /已通關 3 \/ 3/,
    );
    assert.equal(
      await desktopPage.getByTestId('playback-toggle').getAttribute('aria-pressed'),
      'false',
    );
    await desktopContext.close();

    // 2. 平板橫向 1024x768 觸控測試
    const tabletLandscapeContext = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const tabletLandscapePage = await tabletLandscapeContext.newPage();
    tabletLandscapePage.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[1024x768] ${msg.text()}`);
      }
    });
    tabletLandscapePage.on('pageerror', (err) => {
      pageErrors.push(`[1024x768] ${err.message}`);
    });

    await tabletLandscapePage.goto(url, { waitUntil: 'networkidle' });
    await tabletLandscapePage.getByTestId('grade-band-8B').tap();
    await tabletLandscapePage.getByTestId('module-tab-M08').tap();
    await tabletLandscapePage
      .getByTestId('m08-subtab-sub2_reaction_rate')
      .tap();
    await tabletLandscapePage.getByTestId('m08-thio-temp-50').tap();
    await tabletLandscapePage.getByTestId('m08-thio-fast-obscure').tap();
    await tabletLandscapePage.getByTestId('m08-thio-record-point').tap();

    const landscapeAudit = await assertAllTouchTargetsAndNoOverflow(
      tabletLandscapePage,
      '1024x768 M08 Sub2',
    );
    await assertCleanScienceText(tabletLandscapePage, '1024x768 M08 Sub2');
    await tabletLandscapePage.screenshot({
      path: path.join(screenshotDir, 'm08-06-tablet-landscape-1024x768.png'),
    });
    await tabletLandscapeContext.close();

    // 3. 平板直向 768x1024 觸控測試
    const tabletPortraitContext = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const tabletPortraitPage = await tabletPortraitContext.newPage();
    tabletPortraitPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[768x1024] ${msg.text()}`);
      }
    });
    tabletPortraitPage.on('pageerror', (err) => {
      pageErrors.push(`[768x1024] ${err.message}`);
    });

    await tabletPortraitPage.goto(url, { waitUntil: 'networkidle' });
    await tabletPortraitPage.getByTestId('grade-band-8B').tap();
    await tabletPortraitPage.getByTestId('module-tab-M08').tap();
    await tabletPortraitPage.getByTestId('mode-mission').tap();
    await tabletPortraitPage
      .getByTestId('m08-subtab-sub3_equilibrium')
      .tap();
    await tabletPortraitPage.getByTestId('mission-card-M08-T3').tap();
    await tabletPortraitPage.getByTestId('m08-eq-add-acid').tap();
    await tabletPortraitPage.waitForTimeout(200);

    const portraitAudit = await assertAllTouchTargetsAndNoOverflow(
      tabletPortraitPage,
      '768x1024 M08 mission',
    );
    await assertCleanScienceText(tabletPortraitPage, '768x1024 M08 mission');
    await tabletPortraitPage.screenshot({
      path: path.join(screenshotDir, 'm08-07-tablet-portrait-768x1024.png'),
    });
    await tabletPortraitContext.close();

    assert.deepEqual(
      consoleErrors,
      [],
      `Console errors: ${consoleErrors.join('; ')}`,
    );
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(
      failedResponses,
      [],
      `HTTP >= 400 responses: ${failedResponses.join('; ')}`,
    );

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          missionsPassed: ['M08-T1', 'M08-T2', 'M08-T3'],
          consoleErrors: 0,
          pageErrors: 0,
          audits: {
            sub1Desktop: sub1Audit,
            sub2Desktop: sub2Audit,
            sub3Desktop: sub3Audit,
            tablet1024x768: landscapeAudit,
            tablet768x1024: portraitAudit,
          },
          screenshots: [
            'tests/e2e/screenshots/m08-01-sub1-conductivity-1280x720.png',
            'tests/e2e/screenshots/m08-02-sub1-neutralization-1280x720.png',
            'tests/e2e/screenshots/m08-03-sub2-thiosulfate-1280x720.png',
            'tests/e2e/screenshots/m08-04-sub3-chromate-equilibrium-1280x720.png',
            'tests/e2e/screenshots/m08-05-sub3-no2-equilibrium-1280x720.png',
            'tests/e2e/screenshots/m08-06-tablet-landscape-1024x768.png',
            'tests/e2e/screenshots/m08-07-tablet-portrait-768x1024.png',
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
