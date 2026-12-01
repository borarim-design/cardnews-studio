/**
 * 개발용 갤러리 — 레이아웃 8종 × 테마 + 캡컷 자막 프리셋 4종을 PNG 로 떠 본다.
 * UI 버튼을 그대로 눌러서 확인한다(미리보기 = 내보내기 경로 검증 겸용).
 *
 *   CHROME_PATH=... node scripts/caption-gallery.mjs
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
  '.woff': 'font/woff',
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

const LAYOUTS = ['classic', 'magazine', 'badge-list', 'quote', 'split', 'big-cover', 'top-hero', 'diagonal'];
const PRESETS = ['neon-outline', 'label-box', 'jeju-3d', 'clean', 'bubble'];

async function capture(page, name) {
  await page.waitForTimeout(240);
  const dataUrl = await page.evaluate(() =>
    document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'),
  );
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(dataUrl.split(',')[1], 'base64'));
}

async function main() {
  await new Promise((r) => server.listen(4182, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.goto('http://127.0.0.1:4182/', { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });

  const photo = path.join(out, 'subject.png');
  if (!fs.existsSync(photo)) {
    const { execSync } = await import('node:child_process');
    execSync(
      `python3 -c "from PIL import Image, ImageDraw; im=Image.new('RGB',(900,1200),(58,72,96)); d=ImageDraw.Draw(im); [d.rectangle([0,y,900,y+200],fill=c) for y,c in [(0,(96,118,150)),(200,(120,140,168)),(800,(52,62,82)),(1000,(38,46,62))]]; d.ellipse([330,330,570,570],fill=(226,196,170)); d.rounded_rectangle([300,540,600,1150],radius=80,fill=(30,36,48)); im.save('${photo}')"`,
    );
  }

  // 사진 배경 + 사진 있는 표지
  await page.click('[data-testid="tab-design"]');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.seg button', { hasText: '사진' }).first().click(),
  ]);
  await chooser.setFiles(photo);
  await page.waitForTimeout(900);
  await page.click('[data-testid="tab-text"]');
  await page.fill('[data-testid="title-input"]', '망원동 비밀산책코스');
  await page.fill('[data-testid="body-input"]', '해질 무렵 [한강] 쪽으로 걸으면\n사람 없는 골목이 나와요');

  for (const layout of LAYOUTS) {
    await page.click(`[data-testid="layout-${layout}"]`);
    await capture(page, `photo-layout-${layout}`);
  }

  for (const id of PRESETS) {
    await page.click('[data-testid="layout-top-hero"]');
    await page.click(`[data-testid="caption-preset-${id}"]`);
    await capture(page, `preset-${id}`);
  }

  // 서브 태그가 붙을 때 레이아웃별로 겹치지 않는지
  await page.click('[data-testid="caption-preset-neon-outline"]');
  for (const layout of LAYOUTS) {
    await page.click(`[data-testid="layout-${layout}"]`);
    await capture(page, `tag-${layout}`);
  }

  // 클린 텍스트 배경(사진 없이) — 흰 배경에서도 글자가 보이는지
  await page.click('[data-testid="tab-design"]');
  await page.locator('.seg button', { hasText: '단색' }).first().click();
  await page.waitForTimeout(400);
  await page.click('[data-testid="tab-text"]');
  for (const id of PRESETS) {
    await page.click(`[data-testid="caption-preset-${id}"]`);
    await capture(page, `solid-preset-${id}`);
  }

  // 서브 태그 문구 직접 입력 + 기울인 태그 확인
  await page.click('[data-testid="caption-preset-neon-outline"]');
  await page.fill('[data-testid="subtag-input"]', 'WEDDING NOTE');
  await capture(page, 'subtag-custom');

  // 새 폰트 8종 렌더 확인 (같은 카드에서 제목 폰트만 교체)
  await page.click('[data-testid="layout-classic"]');
  await page.click('[data-testid="caption-preset-clean"]');
  const NEW_FONTS = [
    'NEXON Lv2 Gothic',
    'Bookk Gothic',
    'Hakgyoansim Byeoljari',
    'Jeju Myeongjo',
    'Wanjunuriche',
    'ELAND Choice',
    'Hankyoreh Gyeolche',
    'Chosun Gulim',
  ];
  for (const family of NEW_FONTS) {
    await page.click('[data-testid="tab-text"]');
    await page.selectOption('[data-testid="title-font"]', family);
    const ok = await page.evaluate(async (f) => {
      await document.fonts.load(`700 48px "${f}"`, '가나다라마바사');
      await document.fonts.ready;
      return document.fonts.check(`700 48px "${f}"`);
    }, family);
    await page.waitForTimeout(600);
    await capture(page, `font-${family.replace(/\s+/g, '-').toLowerCase()}`);
    console.log(`${family}: fonts.check=${ok}`);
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
