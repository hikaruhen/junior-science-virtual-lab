/**
 * 全站巨幅舞台快速視覺＋觸控稽核腳本（支援透過命令列參數指定模組，如 node tests/e2e/verify-batch.mjs M02 M03）
 * 逐一巡檢指定單元所有子實驗分頁，驗證零 console/page 錯誤、零水平溢出、全互動目標 >= 44px、零課本字樣，並輸出 L3 截圖。
 */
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

const MODULE_SUB_COUNTS = {
  M01: 3,
  M02: 3,
  M03: 5,
  M04: 4,
  M05: 3,
  M06: 3,
  M07: 3,
  M08: 3,
  M09: 3,
  M10: 4,
  M11: 4,
  M12: 4,
  M13: 3,
};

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
    const els = Array.from(document.querySelectorAll('button, [role="button"], a[href], input, select'));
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

  assert.equal(res.violations.length, 0, `[${label}] <44px touch targets: ${JSON.stringify(res.violations)}`);
  assert.ok(res.scrollWidth <= res.innerWidth + 1, `[${label}] horizontal overflow ${res.scrollWidth} > ${res.innerWidth}`);
  const match = res.bodyText.match(FORBIDDEN_TEXT_REGEX);
  assert.equal(match, null, `[${label}] forbidden text leaked: ${match ? match[0] : ''}`);
  return { checked: res.checked };
}

async function run() {
  const targets = process.argv.slice(2);
  const modules = targets.length > 0 ? targets : Object.keys(MODULE_SUB_COUNTS);
  fs.mkdirSync(screenshotDir, { recursive: true });
  const { server, url } = await startStaticServer(distDir);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  const errors = [];
  const results = [];

  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: false });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    for (const mod of modules) {
      const subCount = MODULE_SUB_COUNTS[mod] || 1;
      for (let sub = 1; sub <= subCount; sub += 1) {
        const label = `${mod}-sub${sub}`;
        await page.goto(`${url}?unit=${mod}&sub=${sub}`, { waitUntil: 'networkidle' });
        await page.getByTestId('macro-canvas-stage').waitFor({ state: 'visible' });
        await page.waitForTimeout(180);
        const audit = await auditPage(page, label);
        const shotName = `batch-${mod.toLowerCase()}-sub${sub}.png`;
        await page.screenshot({ path: path.join(screenshotDir, shotName) });
        results.push({ label, checked: audit.checked, shot: `tests/e2e/screenshots/${shotName}` });
      }
    }

    await ctx.close();
    assert.deepEqual(errors, [], `Browser errors: ${errors.join('; ')}`);
    console.log(JSON.stringify({ status: 'PASS', results }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
