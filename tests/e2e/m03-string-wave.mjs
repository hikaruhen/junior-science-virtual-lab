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
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.resolve(rootDir, rel);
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

async function auditPage(page, label) {
  const res = await page.evaluate(() => {
    const els = Array.from(
      document.querySelectorAll('button, [role="button"], a[href], input, select'),
    );
    const violations = [];
    let checked = 0;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      checked += 1;
      if (r.width < 43.9 || r.height < 43.9) {
        violations.push({
          tag: el.tagName,
          testId: el.getAttribute('data-testid') || '',
          text: (el.textContent || '').trim().slice(0, 28),
          w: Number(r.width.toFixed(1)),
          h: Number(r.height.toFixed(1)),
        });
      }
    }
    return {
      checked,
      violations,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyText: document.body.innerText,
    };
  });

  assert.equal(
    res.violations.length,
    0,
    `[${label}] <44px touch targets: ${JSON.stringify(res.violations)}`,
  );
  assert.ok(
    res.scrollWidth <= res.innerWidth + 1,
    `[${label}] horizontal overflow ${res.scrollWidth} > ${res.innerWidth}`,
  );
  const match = res.bodyText.match(FORBIDDEN_TEXT_REGEX);
  assert.equal(match, null, `[${label}] forbidden text leaked: ${match ? match[0] : ''}`);
  return { checked: res.checked };
}

async function run() {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const { server, url } = await startStaticServer(distDir);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  const errors = [];
  const audits = {};

  try {
    // 1. Desktop 1280x720
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
    });
    const page = await desktopCtx.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`[1280x720] ${m.text()}`);
    });
    page.on('pageerror', (e) => errors.push(`[1280x720] ${e.message}`));

    await page.goto(`${url}?unit=M03&sub=5`, { waitUntil: 'networkidle' });
    await page.getByTestId('m03-sub5-string-wave').waitFor({ state: 'visible' });

    // A. 振盪模式 + 固定端 + 播放產生駐波/行進波
    await page.getByTestId('playback-toggle').click();
    await page.waitForTimeout(700);
    await page.getByTestId('playback-toggle').click();
    audits.desktopOscillate = await auditPage(page, '1280x720 Sub5 Oscillate');
    await page.screenshot({
      path: path.join(screenshotDir, 'm03-sub5-desktop-oscillate.png'),
    });

    // B. 脈衝模式 + 自由端 + 尺 + 計時器 + 發射脈衝 + 記錄數據
    await page.getByTestId('m03-string-flatten').click();
    await page.getByTestId('m03-string-drive-pulse').click();
    await page.getByTestId('m03-string-end-loose').click();
    await page.getByTestId('m03-string-toggle-rulers').click();
    await page.getByTestId('m03-string-toggle-timer').click();
    await page.getByTestId('m03-string-ruler-h').waitFor({ state: 'visible' });
    await page.getByTestId('m03-string-ruler-v').waitFor({ state: 'visible' });
    await page.getByTestId('m03-string-timer').waitFor({ state: 'visible' });
    await page.getByTestId('m03-string-timer-toggle').click();
    await page.getByTestId('m03-string-fire-pulse').click();
    await page.waitForTimeout(650);
    const timerText = await page.getByTestId('m03-string-timer-readout').innerText();
    assert.notEqual(timerText, '00:00.00', 'Timer should advance when pulse runs');
    await page.getByTestId('m03-string-record-point').click();
    audits.desktopPulseTools = await auditPage(page, '1280x720 Sub5 Pulse+Tools');
    await page.screenshot({
      path: path.join(screenshotDir, 'm03-sub5-desktop-pulse-tools.png'),
    });

    // C. 手動模式 + 無端點 + 拖曳黃色扳手
    await page.getByTestId('m03-string-toggle-rulers').click();
    await page.getByTestId('m03-string-toggle-timer').click();
    await page.getByTestId('m03-string-flatten').click();
    await page.getByTestId('m03-string-drive-manual').click();
    await page.getByTestId('m03-string-end-none').click();
    const wrench = page.getByTestId('m03-string-wrench-handle');
    await wrench.waitFor({ state: 'visible' });
    const box = await wrench.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, 'Wrench hit box >= 44px');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 55, { steps: 8 });
    await page.waitForTimeout(180);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 45, { steps: 8 });
    await page.waitForTimeout(180);
    await page.mouse.up();
    audits.desktopManual = await auditPage(page, '1280x720 Sub5 Manual');
    await page.screenshot({
      path: path.join(screenshotDir, 'm03-sub5-desktop-manual.png'),
    });
    await desktopCtx.close();

    // 2. Tablet Landscape 1024x768 (Touch)
    const landscapeCtx = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const landscapePage = await landscapeCtx.newPage();
    landscapePage.on('console', (m) => {
      if (m.type() === 'error') errors.push(`[1024x768] ${m.text()}`);
    });
    landscapePage.on('pageerror', (e) => errors.push(`[1024x768] ${e.message}`));
    await landscapePage.goto(`${url}?unit=M03&sub=5`, { waitUntil: 'networkidle' });
    await landscapePage.getByTestId('m03-sub5-string-wave').waitFor({ state: 'visible' });
    await landscapePage.getByTestId('m03-string-drive-pulse').tap();
    await landscapePage.getByTestId('m03-string-fire-pulse').tap();
    await landscapePage.waitForTimeout(450);
    audits.tabletLandscape = await auditPage(landscapePage, '1024x768 Sub5');
    await landscapePage.screenshot({
      path: path.join(screenshotDir, 'm03-sub5-tablet-landscape-1024x768.png'),
    });
    await landscapeCtx.close();

    // 3. Tablet Portrait 768x1024 (Touch)
    const portraitCtx = await browser.newContext({
      viewport: { width: 768, height: 1024 },
      hasTouch: true,
    });
    const portraitPage = await portraitCtx.newPage();
    portraitPage.on('console', (m) => {
      if (m.type() === 'error') errors.push(`[768x1024] ${m.text()}`);
    });
    portraitPage.on('pageerror', (e) => errors.push(`[768x1024] ${e.message}`));
    await portraitPage.goto(`${url}?unit=M03&sub=5`, { waitUntil: 'networkidle' });
    await portraitPage.getByTestId('m03-sub5-string-wave').waitFor({ state: 'visible' });
    await portraitPage.getByTestId('m03-string-toggle-rulers').tap();
    await portraitPage.getByTestId('m03-string-drive-pulse').tap();
    await portraitPage.getByTestId('m03-string-fire-pulse').tap();
    await portraitPage.waitForTimeout(450);
    audits.tabletPortrait = await auditPage(portraitPage, '768x1024 Sub5');
    await portraitPage.screenshot({
      path: path.join(screenshotDir, 'm03-sub5-tablet-portrait-768x1024.png'),
    });
    await portraitCtx.close();

    assert.deepEqual(errors, [], `Browser errors: ${errors.join('; ')}`);
    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          audits,
          screenshots: [
            'tests/e2e/screenshots/m03-sub5-desktop-oscillate.png',
            'tests/e2e/screenshots/m03-sub5-desktop-pulse-tools.png',
            'tests/e2e/screenshots/m03-sub5-desktop-manual.png',
            'tests/e2e/screenshots/m03-sub5-tablet-landscape-1024x768.png',
            'tests/e2e/screenshots/m03-sub5-tablet-portrait-768x1024.png',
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
