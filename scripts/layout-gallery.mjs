/**
 * 6종 레이아웃을 실제 테마 6종에 하나씩 적용해 PNG 로 떠 보는 개발용 갤러리 스크립트.
 * UI(테마 버튼·레이아웃 버튼)를 그대로 눌러서 확인한다.
 *
 *   CHROME_PATH=... node scripts/layout-gallery.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const out = path.join(root, 'tests', 'gallery');
fs.mkdirSync(out, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = path.join(dist, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(dist)) return res.writeHead(403).end();
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const THEMES = ['taptap', 'charcoal', 'editorial', 'retro', 'wedding', 'handwriting'];
const LAYOUTS = ['classic', 'magazine', 'badge-list', 'quote', 'split', 'big-cover'];

async function capture(page, name) {
  await page.waitForTimeout(220);
  const dataUrl = await page.evaluate(() => document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'));
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(dataUrl.split(',')[1], 'base64'));
}

async function main() {
  await new Promise((r) => server.listen(4181, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.goto('http://127.0.0.1:4181/', { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });

  const photo = path.join(out, 'photo.png');
  if (!fs.existsSync(photo)) {
    const { execSync } = await import('node:child_process');
    execSync(
      `python3 -c "from PIL import Image, ImageDraw; im=Image.new('RGB',(900,1200),(38,86,120)); d=ImageDraw.Draw(im); [d.rectangle([0,y,900,y+180],fill=(c)) for y,c in [(0,(210,120,90)),(300,(250,225,170)),(600,(120,170,140)),(900,(60,70,110))]]; im.save('${photo}')"`,
    );
  }

  for (const theme of THEMES) {
    await page.click('[data-testid="tab-design"]');
    await page.click(`[data-testid="theme-${theme}"]`);
    await page.click('[data-testid="tab-text"]');
    await page.fill('[data-testid="title-input"]', '혼주 메이크업 9만원대');
    await page.fill('[data-testid="body-input"]', '강남·잠실 기준 [9만 원대] 샵이 있어요.\n\n- 출장비 별도\n- 예약은 2주 전\n- 주말은 +2만');
    for (const layout of LAYOUTS) {
      await page.click(`[data-testid="layout-${layout}"]`);
      await capture(page, `${theme}-${layout}`);
    }
  }

  // 긴 제목이 빅타이틀·매거진에서 몇 줄로 줄어드는지
  await page.fill('[data-testid="title-input"]', '요즘 카드뉴스 만들 때 제일 많이 쓰는 무료 폰트 5가지 뽑아봤어요.');
  for (const layout of ['big-cover', 'magazine', 'split']) {
    await page.click(`[data-testid="layout-${layout}"]`);
    await capture(page, `longtitle-${layout}`);
  }

  // 사진 배경 위 매거진·빅커버·인용구
  await page.click('[data-testid="tab-design"]');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.seg button', { hasText: '사진' }).first().click()]);
  await chooser.setFiles(photo);
  await page.waitForTimeout(900);
  await page.click('[data-testid="tab-text"]');
  for (const layout of ['magazine', 'big-cover', 'quote']) {
    await page.click(`[data-testid="layout-${layout}"]`);
    await capture(page, `photo-${layout}`);
  }

  console.log('gallery →', path.relative(root, out));
  await browser.close();
  server.close();
}

main().catch((e) => {
  console.error(e);
  server.close();
  process.exit(1);
});
