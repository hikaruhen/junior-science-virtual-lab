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
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const FORBIDDEN_TEXT_REGEX =
  /(翰林|康軒|南一|龍騰|部編|課本|習作|頁碼|P\.\d+|p\.\d+|CH\d|第[一二三四五六七八九十\d]+章|2上|2下|3上|3下)/i;

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.resolve(rootDir, rel);
      const target = fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()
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

async function auditTouchTargets(page, label) {
  const res = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('button, [role="button"], input, select'));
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
    };
  });
  assert.equal(res.violations.length, 0, `[${label}] <44px touch targets: ${JSON.stringify(res.violations)}`);
  assert.ok(res.scrollWidth <= res.innerWidth + 1, `[${label}] overflow ${res.scrollWidth} > ${res.innerWidth}`);
  return res;
}

async function run() {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const { server, url } = await startStaticServer(distDir);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [];

  try {
    // 1. Desktop 1280x720 互動驗證 6 項共用虛擬儀器
    const desktop = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await desktop.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.getByTestId('toggle-instrument-workbench').click();
    await page.getByTestId('instrument-workbench').waitFor({ state: 'visible' });

    // 確認 6 項儀器均渲染
    for (const id of [
      'instrument-ruler',
      'instrument-protractor',
      'instrument-stopwatch',
      'instrument-thermometer',
      'instrument-scale',
      'instrument-spring-scale',
    ]) {
      await page.getByTestId(id).waitFor({ state: 'visible' });
    }

    // 1) 直尺切換最小刻度 1cm -> 0.1cm
    await page.getByTestId('ruler-scale-1cm').click();
    const ruler1cm = (await page.getByTestId('ruler-reading').textContent() || '').replace(/\s+/g, '');
    assert.match(ruler1cm, /^6\.\dcm$/);
    await page.getByTestId('ruler-scale-01cm').click();
    const ruler01cm = (await page.getByTestId('ruler-reading').textContent() || '').replace(/\s+/g, '');
    assert.equal(ruler01cm, '6.45cm');

    // 2) 量角器歸正 45°
    await page.getByTestId('protractor-reset-rotation').click();
    assert.equal((await page.getByTestId('protractor-reading').innerText()).trim(), '45.0°');

    // 3) 碼錶啟動、分圈、歸零
    await page.getByTestId('stopwatch-toggle').click();
    await page.waitForTimeout(220);
    await page.getByTestId('stopwatch-lap').click();
    await page.getByTestId('stopwatch-toggle').click();
    const swText = (await page.getByTestId('stopwatch-display').innerText()).trim();
    assert.notEqual(swText, '00:00.00', 'Stopwatch should advance after running');
    await page.getByTestId('stopwatch-laps').waitFor({ state: 'visible' });

    // 4) 溫度計切換 °F
    await page.getByTestId('thermometer-unit-f').click();
    assert.match(await page.getByTestId('thermometer-reading').innerText(), /77\.0 °F/);

    // 5) 上皿天平校準歸零 + 加砝碼
    await page.getByTestId('scale-auto-zero').click();
    await page.getByTestId('scale-add-5g').click();
    assert.match(await page.getByTestId('scale-reading').innerText(), /40\.0 g/);

    // 6) 彈簧秤切換 N 單位
    await page.getByTestId('spring-unit-n').click();
    assert.match(await page.getByTestId('spring-reading').innerText(), /1\.47 N/);

    // 零課本字樣 & 觸控目標稽核
    const bodyText = await page.evaluate(() => document.body.innerText);
    assert.equal(bodyText.match(FORBIDDEN_TEXT_REGEX), null, 'Forbidden textbook text found');
    const desktopAudit = await auditTouchTargets(page, '1280x720 instruments');

    await page.screenshot({
      path: path.join(screenshotDir, 't02-desktop-1280x720-instruments.png'),
      fullPage: true,
    });
    await desktop.close();

    // 2. 平板直向 768x1024 觸控測試
    const tablet = await browser.newContext({ viewport: { width: 768, height: 1024 }, hasTouch: true });
    const tPage = await tablet.newPage();
    tPage.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    tPage.on('pageerror', (e) => errors.push(e.message));
    await tPage.goto(url, { waitUntil: 'networkidle' });
    await tPage.getByTestId('toggle-instrument-workbench').tap();
    await tPage.getByTestId('instrument-workbench').waitFor({ state: 'visible' });
    const tabletAudit = await auditTouchTargets(tPage, '768x1024 instruments');
    await tPage.screenshot({
      path: path.join(screenshotDir, 't02-tablet-768x1024-instruments.png'),
      fullPage: true,
    });
    await tablet.close();

    assert.deepEqual(errors, [], `Browser errors: ${errors.join('; ')}`);
    console.log(JSON.stringify({ status: 'PASS', desktopAudit, tabletAudit }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
