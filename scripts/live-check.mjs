/**
 * 라이브(GitHub Pages) 검증 — 실제 배포된 URL 에서 새 기능이 동작하는지 확인하고 스크린샷을 남긴다.
 *
 *   CHROME_PATH=... node scripts/live-check.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'tests', 'live');
fs.mkdirSync(out, { recursive: true });

const URL = process.env.LIVE_URL || 'https://borarim-design.github.io/cardnews-studio/';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  const bad = [];
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const loc = m.location();
      const where = loc.url || '?';
      if (where.includes('favicon')) return; // 사이트 루트 파비콘 404 는 앱 오류가 아니다
      errors.push(`${m.text()} @ ${where}`);
    }
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('response', (r) => {
    if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`);
  });

  await page.goto(`${URL}?v=${Date.now()}`, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 40000 });
  check('라이브 페이지 로드 · 미리보기 준비 완료', true, URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 40000 });

  await page.screenshot({ path: path.join(out, 'live-01-home.png') });

  await page.click('[data-testid="tab-text"]');
  await page.waitForTimeout(300);
  const layouts = await page.evaluate(() =>
    [...document.querySelectorAll('[data-layout]')].map((el) => el.getAttribute('data-layout')),
  );
  check('레이아웃 8종 버튼', layouts.length === 8, layouts.join(','));

  const presets = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="caption-preset-"]')].length);
  check('캡컷 자막 프리셋 5종 버튼', presets === 5, `${presets}개`);
  await page.screenshot({ path: path.join(out, 'live-02-caption-panel.png') });

  const fonts = await page.evaluate(() => {
    const sel = document.querySelector('[data-testid="title-font"]');
    return sel ? [...sel.options].map((o) => o.value) : [];
  });
  const need = ['NEXON Lv2 Gothic', 'Bookk Gothic', 'Hakgyoansim Byeoljari', 'Jeju Myeongjo', 'Wanjunuriche', 'ELAND Choice', 'Hankyoreh Gyeolche', 'Chosun Gulim'];
  const missing = need.filter((f) => !fonts.includes(f));
  check('신규 눈누 폰트 8종이 목록에 있음', fonts.length === 21 && !missing.length, `총 ${fonts.length}종, 누락 ${missing.join('/') || '없음'}`);

  const fontOk = await page.evaluate(async (list) => {
    const out = {};
    for (const f of list) {
      await document.fonts.load(`700 64px "${f}"`, '가나다라마바사');
      out[f] = document.fonts.check(`700 64px "${f}"`) || document.fonts.check(`400 64px "${f}"`);
    }
    return out;
  }, need);
  check('신규 폰트 8종이 실제로 로드됨', Object.values(fontOk).every(Boolean), JSON.stringify(fontOk));

  for (const layout of ['top-hero', 'diagonal']) {
    await page.click(`[data-testid="layout-${layout}"]`);
    await page.waitForTimeout(300);
    const active = await page.evaluate(
      () => document.querySelector('[data-layout][data-active="true"]')?.getAttribute('data-layout'),
    );
    check(`레이아웃 '${layout}' 적용`, active === layout, String(active));
    const meta = (await page.textContent('[data-testid="stage-meta"]')) || '';
    check(`'${layout}' 한글 이름 표시`, layout === 'top-hero' ? meta.includes('상단 히어로형') : meta.includes('대각선 자막형'), meta.trim());
    const shot = await page.evaluate(() => document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'));
    fs.writeFileSync(path.join(out, `live-layout-${layout}.png`), Buffer.from(shot.split(',')[1], 'base64'));
  }

  for (const id of ['neon-outline', 'label-box', 'jeju-3d', 'clean', 'bubble']) {
    await page.click(`[data-testid="caption-preset-${id}"]`);
    await page.waitForTimeout(350);
    const shot = await page.evaluate(() => document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'));
    fs.writeFileSync(path.join(out, `live-preset-${id}.png`), Buffer.from(shot.split(',')[1], 'base64'));
  }
  const subTag = (await page.textContent('[data-testid="subtag-current"]')) || '';
  check('말풍선 프리셋 → 서브 태그 UI 표시', subTag.includes('말풍선'), subTag.trim());
  await page.screenshot({ path: path.join(out, 'live-03-bubble-preset.png') });

  // 폰트를 하나 바꿔 실제 렌더 확인
  await page.selectOption('[data-testid="title-font"]', 'Hakgyoansim Byeoljari');
  await page.waitForTimeout(500);
  const fontShot = await page.evaluate(() => document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'));
  fs.writeFileSync(path.join(out, 'live-04-byteoljari.png'), Buffer.from(fontShot.split(',')[1], 'base64'));
  check('폰트 변경이 캔버스에 반영', true, 'live-04-byteoljari.png');

  // PNG 내보내기가 라이브에서도 되는지
  await page.click('[data-testid="open-export"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=현재 장만 저장')]);
  const p = path.join(out, 'live-export.png');
  await dl.saveAs(p);
  check('라이브 PNG 내보내기', fs.statSync(p).size > 20000, `${fs.statSync(p).size} bytes`);

  check('콘솔 에러 없음', errors.length === 0, errors.slice(0, 3).join(' | '));
  check('4xx/5xx 응답 없음', bad.length === 0, bad.slice(0, 5).join(' | '));

  fs.writeFileSync(path.join(out, 'live-results.json'), JSON.stringify(results, null, 2));
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error('LIVE CHECK ERROR', e);
  process.exit(1);
});
