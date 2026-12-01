/**
 * 폰트 렌더 확인용 — 각 패밀리로 같은 글자를 재서 폭·픽셀 시그니처가 다른지 본다.
 *   CHROME_PATH=... node scripts/font-check.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
const server = http.createServer((req, res) => {
  const p = decodeURIComponent((req.url || '/').split('?')[0]);
  let f = path.join(dist, p === '/' ? 'index.html' : p);
  if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

const FAMILIES = [
  ['Pretendard', 400],
  ['Gmarket Sans', 700],
  ['Paperlogy', 800],
  ['Cafe24 Ssurround', 400],
  ['Do Hyeon', 400],
  ['Galmuri11', 400],
  ['Nanum Myeongjo', 400],
  ['Jua', 400],
  ['Black Han Sans', 400],
  ['Nanum Pen Script', 400],
  ['MaruBuri', 400],
  ['Gaegu', 400],
  ['Bagel Fat One', 400],
  ['NEXON Lv2 Gothic', 700],
  ['Bookk Gothic', 700],
  ['Hakgyoansim Byeoljari', 700],
  ['Jeju Myeongjo', 400],
  ['Wanjunuriche', 400],
  ['ELAND Choice', 700],
  ['Hankyoreh Gyeolche', 400],
  ['Chosun Gulim', 400],
];

async function main() {
  await new Promise((r) => server.listen(4184, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:4184/', { waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]');
  const rows = await page.evaluate(async (families) => {
    const out = [];
    for (const [family, weight] of families) {
      await document.fonts.load(`${weight} 64px "${family}"`, '망원동 비밀산책코스');
      await document.fonts.ready;
      const c = document.createElement('canvas');
      c.width = 900;
      c.height = 120;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 900, 120);
      ctx.fillStyle = '#000';
      ctx.font = `${weight} 64px "${family}"`;
      ctx.fillText('망원동 비밀산책코스', 8, 84);
      const d = ctx.getImageData(0, 0, 900, 120).data;
      let ink = 0;
      let sig = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 120) { ink += 1; sig = (sig * 31 + i) % 1e9; }
      out.push({ family, weight, width: Math.round(ctx.measureText('망원동 비밀산책코스').width), ink, sig, ok: document.fonts.check(`${weight} 64px "${family}"`) });
    }
    return out;
  }, FAMILIES);
  for (const r of rows) console.log(`${r.ok ? 'OK ' : 'NO '} ${r.family.padEnd(24)} w=${String(r.width).padStart(4)} ink=${String(r.ink).padStart(4)} sig=${r.sig}`);
  await browser.close();
  server.close();
}

main().catch((e) => {
  console.error(e);
  server.close();
  process.exit(1);
});
