/**
 * '이미지 복사' 기능 검증 — 로컬 dist 또는 라이브 URL 에서
 * ① 버튼 노출 ② 클립보드에 1080×H PNG 가 실제로 들어가는지
 * ③ 성공/폴백 토스트 ④ 모바일·데스크톱 레이아웃 ⑤ 콘솔 에러 0 을 확인한다.
 *
 *   CHROME_PATH=... node scripts/copy-check.mjs            # 로컬 dist 서빙
 *   LIVE_URL=https://... node scripts/copy-check.mjs       # 라이브
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const live = !!process.env.LIVE_URL;
const out = path.join(root, process.env.OUT_DIR || (live ? 'tests/live' : 'tests/artifacts'));
fs.mkdirSync(out, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = path.join(dist, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(dist)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function pngSize(buf) {
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

/** 페이지 클립보드에서 이미지 Blob 을 꺼내 파일로 저장하고 크기를 돌려준다. */
async function readClipboardPng(page, file, timeout = 12000) {
  const started = Date.now();
  let got = null;
  while (Date.now() - started < timeout) {
    got = await page.evaluate(async () => {
      const items = await navigator.clipboard.read();
      const types = items.flatMap((i) => i.types);
      for (const item of items) {
        for (const t of item.types) {
          if (!t.startsWith('image/')) continue;
          const blob = await item.getType(t);
          const b64 = await new Promise((resolve) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result).split(',')[1]);
            fr.readAsDataURL(blob);
          });
          return { types, type: t, b64, size: blob.size };
        }
      }
      return { types, type: null, b64: null, size: 0 };
    });
    if (got.b64) break;
    await page.waitForTimeout(300);
  }
  let info = null;
  if (got?.b64) {
    const buf = Buffer.from(got.b64, 'base64');
    fs.writeFileSync(file, buf);
    info = pngSize(buf);
  }
  return { ...(got || { types: [], type: null, b64: null, size: 0 }), info };
}

async function main() {
  if (!live) await new Promise((r) => server.listen(4180, '127.0.0.1', r));
  const URL = process.env.LIVE_URL || 'http://127.0.0.1:4180/';
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });

  const errors = [];
  const watch = (page) => {
    page.on('console', (m) => {
      if (m.type() === 'error') {
        const where = m.location()?.url || '?';
        if (where.includes('favicon')) return;
        errors.push(`${m.text()} @ ${where}`);
      }
    });
    page.on('pageerror', (e) => errors.push(String(e)));
  };

  /* ------------------------------------------------ 데스크톱 1440×960 */
  const deskCtx = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await deskCtx.newPage();
  watch(page);
  await page.goto(`${URL}${URL.includes('?') ? '&' : '?'}v=${Date.now()}`, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 40000 });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 40000 });

  const btn = page.locator('[data-testid="copy-image"]');
  check('데스크톱: 상단바에 이미지 복사 버튼 노출', await btn.isVisible(), await btn.innerText());
  const btnText = (await btn.innerText()).replace(/\s+/g, ' ').trim();
  check('데스크톱: 버튼 라벨에 “이미지 복사”', btnText.includes('이미지 복사'), btnText);

  const layout = await page.evaluate(() => {
    const r = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right };
    };
    return {
      copy: r('[data-testid="copy-image"]'),
      save: r('[data-testid="open-export"]'),
      pill: r('[data-testid="card-count"]'),
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    };
  });
  check(
    '데스크톱: 버튼들이 겹치지 않고 화면 안에 있음',
    layout.copy && layout.save && layout.copy.right <= layout.save.x + 0.5 && layout.save.right <= layout.innerW,
    JSON.stringify(layout),
  );
  await page.screenshot({ path: path.join(out, 'copy-desktop-01-topbar.png'), clip: { x: 900, y: 0, width: 540, height: 70 } });

  await page.click('[data-testid="copy-image"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="toast"]')?.textContent?.includes('붙여넣'), null, {
    timeout: 15000,
  });
  const toast = ((await page.textContent('[data-testid="toast"]')) || '').replace(/\s+/g, ' ').trim();
  check('성공 토스트 문구', toast.includes('⌘V / Ctrl+V') && toast.includes('대표 이미지'), toast);
  await page.screenshot({ path: path.join(out, 'copy-desktop-02-toast.png') });

  const desk = await readClipboardPng(page, path.join(out, 'copy-desktop-clip.png'));
  check('클립보드에 image/png 가 들어감', desk.type === 'image/png', desk.types.join(','));
  check(
    '복사된 PNG 가 1080×1350 (4:5)',
    !!desk.info && desk.info.width === 1080 && desk.info.height === 1350,
    JSON.stringify(desk.info),
  );
  check('복사된 PNG 파일 크기 20KB 이상', (desk.info?.bytes ?? 0) > 20000, `${desk.info?.bytes ?? 0} bytes`);

  /* 현재 장·비율을 바꾸면 그대로 반영되는지 (1:1 → 1080×1080) */
  await page.click('[data-testid="tab-frame"]');
  await page.click('text=1:1');
  await page.waitForTimeout(500);
  const ratioCanvas = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="preview-canvas"]');
    return { w: c.width, h: c.height };
  });
  check('비율 1:1 선택 → 미리보기 1080×1080', ratioCanvas.w === 1080 && ratioCanvas.h === 1080, JSON.stringify(ratioCanvas));
  // 이전 성공 토스트가 남아 있지 않도록 클립보드를 먼저 비우고 새 토스트를 기다린다
  await page.evaluate(() => navigator.clipboard.writeText('clear'));
  await page.click('[data-testid="copy-image-frame"]');
  await page.waitForFunction(
    () => {
      const t = document.querySelector('[data-testid="toast"]')?.textContent || '';
      return t.includes('붙여넣') || t.includes('받아 주세요');
    },
    null,
    { timeout: 15000 },
  );
  const square = await readClipboardPng(page, path.join(out, 'copy-desktop-clip-1x1.png'));
  check(
    '비율 변경(1:1) 후 복사 = 1080×1080',
    !!square.info && square.info.width === 1080 && square.info.height === 1080,
    JSON.stringify(square.info),
  );
  await page.screenshot({ path: path.join(out, 'copy-desktop-03-frame-panel.png') });
  await page.click('text=4:5');

  /* 내보내기 시트에도 복사 버튼 */
  await page.click('[data-testid="open-export"]');
  const sheetCopy = page.locator('[data-testid="copy-image-sheet"]');
  check('내보내기 시트에 이미지 복사 버튼', await sheetCopy.isVisible(), ((await sheetCopy.innerText()) || '').trim());
  await page.screenshot({ path: path.join(out, 'copy-desktop-04-sheet.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  if (await page.locator('.sheet-backdrop').count()) await page.mouse.click(20, 20);

  /* ------------------------------------------------ 모바일 390×844 */
  const mobCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const mob = await mobCtx.newPage();
  watch(mob);
  await mob.goto(`${URL}${URL.includes('?') ? '&' : '?'}v=${Date.now()}`, { waitUntil: 'load' });
  await mob.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 40000 });
  await mob.waitForTimeout(500);

  const m = await mob.evaluate(() => {
    const r = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), right: Math.round(b.right), bottom: Math.round(b.bottom) };
    };
    return {
      copy: r('[data-testid="copy-image"]'),
      save: r('[data-testid="open-export"]'),
      pill: r('[data-testid="card-count"]'),
      brand: r('.brand'),
      topbar: r('.topbar'),
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    };
  });
  check('모바일: 가로 스크롤 없음', m.scrollW <= m.innerW + 1, `${m.scrollW} <= ${m.innerW}`);
  check(
    '모바일: 상단바 버튼 4개가 한 줄에 겹치지 않음',
    !!m.copy && !!m.save && !!m.pill && m.brand.right <= m.pill.x + 0.5 && m.pill.right <= m.copy.x + 0.5 && m.copy.right <= m.save.x + 0.5,
    JSON.stringify(m),
  );
  check('모바일: 복사 버튼이 40px 이상 터치 영역', (m.copy?.w ?? 0) >= 40 && (m.copy?.bottom ?? 0) <= (m.topbar?.bottom ?? 0), JSON.stringify(m.copy));
  await mob.screenshot({ path: path.join(out, 'copy-mobile-01-home.png') });

  await mob.tap('[data-testid="copy-image"]');
  await mob.waitForFunction(() => document.querySelector('[data-testid="toast"]')?.textContent?.includes('붙여넣'), null, {
    timeout: 15000,
  });
  const mToast = ((await mob.textContent('[data-testid="toast"]')) || '').replace(/\s+/g, ' ').trim();
  check('모바일: 성공 토스트', mToast.includes('Ctrl+V'), mToast);
  const mClip = await readClipboardPng(mob, path.join(out, 'copy-mobile-clip.png'));
  check(
    '모바일: 클립보드에 1080×1350 PNG',
    mClip.type === 'image/png' && mClip.info?.width === 1080 && mClip.info?.height === 1350,
    JSON.stringify(mClip.info),
  );
  await mob.screenshot({ path: path.join(out, 'copy-mobile-02-toast.png') });

  /* ------------------------------------------------ 미지원 브라우저 폴백 */
  const fbCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await fbCtx.addInitScript(() => {
    Object.defineProperty(window, 'ClipboardItem', { value: undefined, configurable: true });
  });
  const fb = await fbCtx.newPage();
  watch(fb);
  await fb.goto(`${URL}${URL.includes('?') ? '&' : '?'}v=${Date.now()}`, { waitUntil: 'load' });
  await fb.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 40000 });
  await fb.click('[data-testid="copy-image"]');
  await fb.waitForFunction(() => document.querySelector('[data-testid="toast"]')?.textContent?.includes('PNG 저장'), null, {
    timeout: 10000,
  });
  const fbToast = ((await fb.textContent('[data-testid="toast"]')) || '').replace(/\s+/g, ' ').trim();
  check('미지원 브라우저: PNG 저장 폴백 안내', fbToast.includes('지원하지 않아요') && fbToast.includes('PNG 저장'), fbToast);
  await fb.screenshot({ path: path.join(out, 'copy-mobile-03-unsupported.png') });

  await fb.click('[data-testid="open-export"]');
  const fbNote = fb.locator('[data-testid="copy-unsupported"]');
  check('미지원 시트: PNG 저장 안내 표시', (await fbNote.count()) === 1, ((await fbNote.innerText()) || '').trim());
  await fb.screenshot({ path: path.join(out, 'copy-mobile-04-unsupported-sheet.png') });

  check('콘솔 에러 없음(폴백 경로 포함)', errors.length === 0, errors.slice(0, 4).join(' | '));

  fs.writeFileSync(path.join(out, 'copy-check-results.json'), JSON.stringify(results, null, 2));
  await browser.close();
  if (server.listening) server.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error('COPY CHECK ERROR', e);
  process.exit(1);
});
