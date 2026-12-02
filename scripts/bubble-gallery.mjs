/**
 * 말풍선 디자인 6종 로컬 검증 — dist/ 를 서빙하고 6종을 한 장에 붙여 PNG 로 남긴다.
 *
 *   node scripts/bubble-gallery.mjs
 *
 * 결과: tests/artifacts/bubble-shapes.png (캔버스), bubble-panel.png (말풍선 탭 UI)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const out = path.join(root, 'tests', 'artifacts');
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

const SHAPES = [
  { shape: 'imessage', style: 'white', text: '오사카 빈티지샵 어디가 좋아?', x: 48, y: 12 },
  { shape: 'comic', style: 'yellow', text: '저장 안 하면 손해!', x: 52, y: 27 },
  { shape: 'handdrawn', style: 'pink', text: '여긴 진짜 나만 알고 싶은 곳', x: 48, y: 42 },
  { shape: 'glass', style: 'black', text: '분위기 해치지 않는 포인트', x: 50, y: 56 },
  { shape: 'cloud', style: 'white', text: '이거 진짜 실화야?', x: 46, y: 71 },
  { shape: 'burst', style: 'coral', text: '꿀팁 대방출!!', x: 50, y: 87 },
];

async function main() {
  await new Promise((r) => server.listen(4190, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('http://127.0.0.1:4190/', { waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });

  // 글자가 말풍선에 가리지 않도록 짧은 카드로 바꾼다
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('cardnews-studio:v1'));
    raw.cards = raw.cards.slice(0, 1);
    raw.cards[0].role = 'body';
    raw.cards[0].title = '오사카 12월, 이건 꼭';
    raw.cards[0].body = '현지에서 바로 써먹는 팁만 모았어요.\n말풍선 디자인 6종 미리보기.';
    raw.cards[0].stickers = [];
    localStorage.setItem('cardnews-studio:v1', JSON.stringify(raw));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });
  await page.click('[data-testid="tab-sticker"]');

  for (const s of SHAPES) {
    await page.click('[data-testid="sticker-add"]');
    await page.waitForTimeout(150);
    await page.fill('[data-testid="sticker-text"]', s.text);
    await page.click(`[data-testid="sticker-shape-${s.shape}"]`);
    await page.click(`[data-testid="sticker-style-${s.style}"]`);
    await page.evaluate(
      ({ x, y }) => {
        // 위치 슬라이더는 testid 가 없어 저장본을 직접 고친 뒤 다시 그린다
        const raw = JSON.parse(localStorage.getItem('cardnews-studio:v1'));
        const list = raw.cards[0].stickers;
        const last = list[list.length - 1];
        last.x = x;
        last.y = y;
        localStorage.setItem('cardnews-studio:v1', JSON.stringify(raw));
      },
      { x: s.x, y: s.y },
    );
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });
    await page.click('[data-testid="tab-sticker"]');
    await page.click(`[data-testid="sticker-item-${(await page.locator('[data-testid^="sticker-item-"]').count()) - 1}"]`);
  }

  await page.waitForTimeout(500);
  const shot = await page.evaluate(() =>
    document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'),
  );
  fs.writeFileSync(path.join(out, 'bubble-shapes.png'), Buffer.from(shot.split(',')[1], 'base64'));

  // 말풍선 탭 UI (모양 칩 6개)
  await page.screenshot({ path: path.join(out, 'bubble-panel.png'), fullPage: false });
  const chips = await page.locator('[data-testid^="sticker-shape-"]').count();
  const stickers = await page.evaluate(
    () => JSON.parse(localStorage.getItem('cardnews-studio:v1')).cards[0].stickers,
  );
  console.log('shapes saved:', stickers.map((s) => `${s.shape}:${s.style}`).join(' '));
  console.log('shape chips:', chips);
  console.log('console errors:', errors.length ? errors.join(' | ') : 'none');

  await browser.close();
  server.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
