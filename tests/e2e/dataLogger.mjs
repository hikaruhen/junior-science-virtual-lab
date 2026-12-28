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
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function auditTouchTargetsAndOverflow(page, label) {
  const res = await page.evaluate(() => {
    const els = Array.from(
      document.querySelectorAll('button, [role="button"], a[href], input, select'),
    );
    const violations = [];
    let checked = 0;
    let minWidth = Infinity;
    let minHeight = Infinity;

    for (const el of elementsOrEmpty(els)) {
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

    function elementsOrEmpty(list) {
      return list;
    }

    return {
      checked,
      minWidth: checked > 0 ? Number(minWidth.toFixed(1)) : 0,
      minHeight: checked > 0 ? Number(minHeight.toFixed(1)) : 0,
      violations,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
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
  return res;
}

async function assertCleanScienceText(page, label) {
  const bodyText = await page.evaluate(() => document.body.innerText);
  const match = bodyText.match(FORBIDDEN_TEXT_REGEX);
  assert.equal(match, null, `[${label}] Forbidden text leaked: ${match ? match[0] : ''}`);
}

async function run() {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const { server, url } = await startStaticServer(distDir);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  const consoleErrors = [];
  const pageErrors = [];
  const failedResponses = [];

  try {
    // 1. 桌面橫向 1280x720 驗證圖表繪製、趨勢線、Hover 十字線、數據表切換與 CSV 匯出
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      acceptDownloads: true,
    });
    const page = await desktopCtx.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[1280x720] ${m.text()}`);
    });
    page.on('pageerror', (e) => pageErrors.push(`[1280x720] ${e.message}`));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`[1280x720] ${res.status()} ${res.url()}`);
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.getByTestId('data-slot').waitFor({ state: 'visible' });

    // 無數據時匯出按鈕應處於停用狀態
    assert.equal(
      await page.getByTestId('csv-export-btn').isDisabled(),
      true,
      'CSV export button should be disabled when 0 data points exist',
    );

    // 累積 6 筆數據點
    for (let i = 0; i < 6; i += 1) {
      await page.getByTestId('playback-step').click();
    }
    assert.match(await page.getByTestId('data-point-count').innerText(), /6 筆數據點/);

    // 驗證折線圖渲染路徑與資料點
    const pathCount = await page.locator('[data-testid="live-plotter-svg"] path').count();
    const circleCount = await page.locator('[data-testid="live-plotter-svg"] circle').count();
    assert.ok(pathCount >= 1, `Expected >= 1 polyline path, got ${pathCount}`);
    assert.equal(circleCount, 6, `Expected 6 data circles, got ${circleCount}`);

    // 開啟趨勢線並驗證回歸線與斜率/R² 標籤
    await page.getByTestId('plotter-trendline-toggle').click();
    assert.equal(
      await page.getByTestId('plotter-trendline-toggle').getAttribute('aria-pressed'),
      'true',
    );
    await page.getByTestId('trendline-signal').waitFor({ state: 'visible' });
    const badgeText = await page.getByTestId('plotter-trendline-badge').innerText();
    assert.match(badgeText, /斜率/);
    assert.match(badgeText, /R²\s*=/);

    const desktopChartAudit = await auditTouchTargetsAndOverflow(page, '1280x720 chart+trendline');
    await assertCleanScienceText(page, '1280x720 chart+trendline');
    await page.screenshot({
      path: path.join(screenshotDir, 't03-desktop-1280x720-chart-trendline.png'),
    });

    // 滑鼠 Hover 十字線讀值
    const svgBox = await page.getByTestId('live-plotter-svg').boundingBox();
    assert.ok(svgBox && svgBox.width > 100, 'SVG bounding box should be visible');
    await page.mouse.move(svgBox.x + svgBox.width * 0.5, svgBox.y + svgBox.height * 0.5);
    await page.getByTestId('plotter-crosshair').waitFor({ state: 'visible' });
    const readoutText = await page.getByTestId('plotter-hover-readout').innerText();
    assert.match(readoutText, /t =/);

    // 切換至數據表並驗證列數與觸控尺寸
    await page.getByTestId('data-tab-table').click();
    await page.getByTestId('data-table').waitFor({ state: 'visible' });
    const rowCount = await page.locator('[data-testid^="data-table-row-"]').count();
    assert.equal(rowCount, 6, `Expected 6 table rows, got ${rowCount}`);

    const desktopTableAudit = await auditTouchTargetsAndOverflow(page, '1280x720 table');
    await page.screenshot({
      path: path.join(screenshotDir, 't03-desktop-1280x720-table.png'),
    });

    // 驗證 CSV 匯出（含 UTF-8 BOM 位元組檢查）
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('csv-export-btn').click();
    const download = await downloadPromise;
    assert.match(download.suggestedFilename(), /^M01-\d{8}-\d{4}\.csv$/);
    const csvPath = await download.path();
    assert.ok(csvPath, 'Downloaded CSV file path should exist');
    const rawBuf = fs.readFileSync(csvPath);
    assert.equal(rawBuf[0], 0xef, 'Missing UTF-8 BOM byte 0');
    assert.equal(rawBuf[1], 0xbb, 'Missing UTF-8 BOM byte 1');
    assert.equal(rawBuf[2], 0xbf, 'Missing UTF-8 BOM byte 2');
    const csvText = rawBuf.toString('utf8').slice(1);
    const csvLines = csvText.trim().split(/\r?\n/);
    assert.equal(csvLines.length, 7, `Expected header + 6 rows, got ${csvLines.length}`);
    assert.match(csvLines[0], /時間 t \(s\),量測訊號/);

    await desktopCtx.close();

    // 2. 平板直向 768x1024 觸控測試（tap 操作、觸控十字線與無溢位）
    const tabletCtx = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const tPage = await tabletCtx.newPage();
    tPage.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[768x1024] ${m.text()}`);
    });
    tPage.on('pageerror', (e) => pageErrors.push(`[768x1024] ${e.message}`));

    await tPage.goto(url, { waitUntil: 'networkidle' });
    await tPage.getByTestId('grade-band-8A').tap();
    await tPage.getByTestId('module-tab-M05').tap();
    for (let i = 0; i < 5; i += 1) {
      await tPage.getByTestId('playback-step').tap();
    }
    await tPage.getByTestId('plotter-trendline-toggle').tap();
    await tPage.getByTestId('trendline-signal').waitFor({ state: 'visible' });

    const tSvg = tPage.getByTestId('live-plotter-svg');
    await tSvg.scrollIntoViewIfNeeded();
    const tSvgBox = await tSvg.boundingBox();
    assert.ok(tSvgBox && tSvgBox.width > 100);
    await tPage.touchscreen.tap(tSvgBox.x + tSvgBox.width * 0.6, tSvgBox.y + tSvgBox.height * 0.5);
    await tPage.getByTestId('plotter-crosshair').waitFor({ state: 'visible' });
    await tPage.getByTestId('plotter-hover-readout').waitFor({ state: 'visible' });

    const tabletAudit = await auditTouchTargetsAndOverflow(tPage, '768x1024 chart');
    await assertCleanScienceText(tPage, '768x1024 chart');
    await tPage.screenshot({
      path: path.join(screenshotDir, 't03-tablet-768x1024-chart.png'),
    });

    await tabletCtx.close();

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `HTTP >= 400: ${failedResponses.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          desktopChartAudit,
          desktopTableAudit,
          tabletAudit,
          csvRowsVerified: csvLines.length,
          screenshots: [
            'tests/e2e/screenshots/t03-desktop-1280x720-chart-trendline.png',
            'tests/e2e/screenshots/t03-desktop-1280x720-table.png',
            'tests/e2e/screenshots/t03-tablet-768x1024-chart.png',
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
