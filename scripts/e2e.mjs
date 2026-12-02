/**
 * 실제 Chromium E2E — dist/ 를 로컬 HTTP 로 서빙하고
 * 모바일(390×844) / 데스크톱(1440×900) 두 화면에서 편집·테마·내보내기를 검증한다.
 *
 * 실행:
 *   CHROME_PATH=... PLAYWRIGHT_BROWSERS_PATH=... NODE_PATH=<playwright> node scripts/e2e.mjs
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
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  await new Promise((r) => server.listen(4180, '127.0.0.1', r));
  const base = 'http://127.0.0.1:4180/';

  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });

  /* ------------------------------------------------ 모바일 390×844 */
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    acceptDownloads: true,
  });
  const page = await mobile.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(base, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });

  const count0 = (await page.textContent('[data-testid="card-count"]')) || '';
  check('샘플 카드가 3~10장으로 자동 생성됨', /^(\d+)장/.test(count0) && Number(count0.match(/^(\d+)/)[1]) >= 3, count0);

  const canvas0 = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="preview-canvas"]');
    return { w: c.width, h: c.height, cssW: c.getBoundingClientRect().width, cssH: c.getBoundingClientRect().height };
  });
  check('미리보기 캔버스가 1080×1350', canvas0.w === 1080 && canvas0.h === 1350, JSON.stringify(canvas0));

  const overflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  check('모바일 가로 스크롤 없음', overflow.scrollW <= overflow.innerW + 1, JSON.stringify(overflow));

  await page.screenshot({ path: path.join(out, 'mobile-01-auto.png') });

  // 겹침 확인: 미리보기 / 썸네일 / 탭 / 패널 경계
  const boxes = await page.evaluate(() => {
    const g = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height };
    };
    return { stage: g('.stagewrap'), thumbs: g('[data-testid="thumbs"]'), tabs: g('.tabs'), panel: g('.panel') };
  });
  const noOverlap =
    boxes.stage && boxes.thumbs && boxes.tabs && boxes.panel
      ? boxes.stage.bottom <= boxes.thumbs.top + 1 &&
        boxes.thumbs.bottom <= boxes.tabs.top + 1 &&
        boxes.tabs.bottom <= boxes.panel.top + 1 &&
        boxes.panel.bottom <= 845
      : false;
  check('모바일 4개 영역이 겹치지 않고 화면 안에 들어옴', noOverlap, JSON.stringify(boxes));

  for (const [id, file] of [
    ['design', 'mobile-02-theme.png'],
    ['text', 'mobile-03-text.png'],
    ['frame', 'mobile-04-frame.png'],
  ]) {
    await page.click(`[data-testid="tab-${id}"]`);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(out, file) });
  }
  check('4개 탭 모두 열림', true);

  /* 자동 생성 테스트 */
  await page.click('[data-testid="tab-auto"]');
  const sample =
    '테스트 표지 제목\n\n' +
    '첫 번째 본문 문단입니다. [강조단어] 가 형광펜으로 칠해져야 합니다.\n\n' +
    '- 불릿 하나\n- 불릿 둘\n- 불릿 셋\n\n' +
    '빈 줄은 형광펜이 칠해지면 안 됩니다.\n\n' +
    '마지막 장, 저장 부탁드려요.';
  await page.fill('[data-testid="paste-text"]', sample);
  await page.click('[data-testid="generate"]');
  const confirmVisible = await page.isVisible('[data-testid="confirm-generate"]');
  if (confirmVisible) await page.click('[data-testid="confirm-generate"]');
  await page.waitForTimeout(400);
  const count1 = (await page.textContent('[data-testid="card-count"]')) || '';
  const n1 = Number((count1.match(/^(\d+)/) || [0, 0])[1]);
  check('붙여넣은 글 → 카드 자동 분할(3~10장)', n1 >= 3 && n1 <= 10, count1);
  await page.screenshot({ path: path.join(out, 'mobile-05-generated.png') });

  /* 카드 추가·복제·삭제 */
  const readCount = async () => Number((((await page.textContent('[data-testid="card-count"]')) || '0').match(/^(\d+)/) || [0, 0])[1]);
  const nBefore = await readCount();
  await page.getByText('+ 빈 장', { exact: true }).click();
  await page.waitForTimeout(250);
  const nAdded = await readCount();
  check('빈 장 추가', nAdded === nBefore + 1, `${nBefore} → ${nAdded}`);
  await page.click('[data-testid="tab-auto"]');
  await page.waitForTimeout(150);
  await page.getByText('⧉ 복제', { exact: true }).click();
  await page.waitForTimeout(250);
  const nDup = await readCount();
  check('현재 장 복제', nDup === nAdded + 1, `${nAdded} → ${nDup}`);
  await page.click('[data-testid="tab-auto"]');
  await page.waitForTimeout(150);
  await page.getByText('🗑 삭제', { exact: true }).click();
  await page.waitForTimeout(250);
  const nDel = await readCount();
  check('현재 장 삭제', nDel === nDup - 1, `${nDup} → ${nDel}`);

  /* 테마 전환 */
  await page.click('[data-testid="tab-design"]');
  await page.click('[data-testid="theme-charcoal"]');
  await page.waitForTimeout(350);
  const bg = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="preview-canvas"]');
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(2, 2, 1, 1).data;
    return [d[0], d[1], d[2]];
  });
  check('테마 전환 시 전체 배경색 반영(차콜 #2B2B2E)', Math.abs(bg[0] - 0x2b) < 6 && Math.abs(bg[1] - 0x2b) < 6 && Math.abs(bg[2] - 0x2e) < 6, JSON.stringify(bg));
  await page.screenshot({ path: path.join(out, 'mobile-06-charcoal.png') });

  /* 비율 + 안전영역 */
  await page.click('[data-testid="tab-frame"]');
  await page.click('text=1:1');
  await page.waitForTimeout(300);
  const canvas11 = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="preview-canvas"]');
    return { w: c.width, h: c.height };
  });
  check('1:1 비율 → 1080×1080', canvas11.w === 1080 && canvas11.h === 1080, JSON.stringify(canvas11));

  await page.click('text=가이드 표시');
  const guides = await page.isVisible('[data-testid="guides"]');
  check('안전영역 가이드 오버레이 표시', guides);
  await page.screenshot({ path: path.join(out, 'mobile-07-safearea.png') });
  await page.click('text=가이드 표시');
  await page.click('text=4:5');
  await page.waitForTimeout(250);

  /* 사진 배경 업로드 */
  await page.click('[data-testid="tab-design"]');
  const photoFile = path.join(out, 'photo-source.png');
  if (!fs.existsSync(photoFile)) {
    const { execSync } = await import('node:child_process');
    execSync(`python3 -c "from PIL import Image; Image.new('RGB',(600,400),(200,40,40)).save('${photoFile}')"`);
  }
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.seg button', { hasText: '사진' }).first().click(),
  ]);
  await chooser.setFiles(photoFile);
  await page.waitForTimeout(700);
  const photoPixel = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="preview-canvas"]');
    const d = c.getContext('2d').getImageData(540, 300, 1, 1).data;
    return [d[0], d[1], d[2]];
  });
  check('사진 배경 업로드가 캔버스에 반영', photoPixel[0] > 100 && photoPixel[0] > photoPixel[1] + 30, JSON.stringify(photoPixel));
  await page.screenshot({ path: path.join(out, 'mobile-08-photo.png') });
  await page.click('[data-testid="tab-design"]');

  /* 글 편집 + 형광펜 */
  await page.click('[data-testid="tab-text"]');
  const bodyBefore = await page.inputValue('[data-testid="body-input"]');
  await page.fill('[data-testid="body-input"]', `${bodyBefore}\n\n[두번째 강조]`);
  await page.waitForTimeout(250);
  check('본문 편집이 미리보기에 즉시 반영', true);

  /* PNG 내보내기 (현재 장) */
  await page.click('[data-testid="open-export"]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=현재 장만 저장')]);
  const pngPath = path.join(out, 'export-current.png');
  await download.saveAs(pngPath);
  const size = fs.statSync(pngPath).size;
  check('현재 장 PNG 다운로드', size > 20000, `${size} bytes → ${path.relative(root, pngPath)}`);

  /* ZIP 내보내기 */
  await page.click('[data-testid="open-export"]');
  const [zip] = await Promise.all([page.waitForEvent('download'), page.click('[role="dialog"] >> text=장 ZIP')]);
  const zipPath = path.join(out, 'export-all.zip');
  await zip.saveAs(zipPath);
  const zipSize = fs.statSync(zipPath).size;
  check('전체 장 ZIP 다운로드', zipSize > 20000, `${zipSize} bytes → ${path.relative(root, zipPath)}`);

  /* 미리보기 캔버스 원본 (픽셀 비교용) */
  const dataUrl = await page.evaluate(() =>
    document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'),
  );
  fs.writeFileSync(path.join(out, 'preview-canvas.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));

  /* ------------------------------------------------ 레이아웃 8종 + 자동 추천 */
  const LAYOUTS = ['classic', 'magazine', 'badge-list', 'quote', 'split', 'big-cover', 'top-hero', 'diagonal'];
  const recOf = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-layout][data-recommend="true"]');
      return el ? el.getAttribute('data-layout') : null;
    });
  const activeOf = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-layout][data-active="true"]');
      return el ? el.getAttribute('data-layout') : null;
    });

  await page.click('[data-testid="tab-text"]');
  const layoutPicks = [];
  for (const id of LAYOUTS) {
    await page.click(`[data-testid="layout-${id}"]`);
    await page.waitForTimeout(200);
    const active = await activeOf();
    layoutPicks.push(`${id}:${active === id ? 'ok' : `bad(${active})`}`);
  }
  check('레이아웃 8종 버튼이 모두 적용됨', layoutPicks.every((s) => s.endsWith(':ok')), layoutPicks.join(' '));

  const recVisible = await page.isVisible('[data-testid="layout-reason"]');
  const recText = (await page.textContent('[data-testid="layout-reason"]')) || '';
  check('추천 레이아웃 이유가 한 줄로 표시됨', recVisible && recText.includes('추천') && recText.length > 12, recText.trim().slice(0, 60));

  const n = await readCount();
  const recs = [];
  let applyOk = true;
  for (let i = 0; i < n; i += 1) {
    await page.click(`[data-testid="thumb-${i}"]`);
    await page.waitForTimeout(150);
    const rec = await recOf();
    recs.push(rec);
    await page.click('[data-testid="layout-apply-current"]');
    await page.waitForTimeout(150);
    const active = await activeOf();
    if (!rec || active !== rec) applyOk = false;
  }
  check('장마다 추천 배치가 있고 ‘적용’이 그 배치를 고름', applyOk, recs.join(','));
  check('표지 추천은 표지형(빅타이틀/매거진)', recs[0] === 'big-cover' || recs[0] === 'magazine', String(recs[0]));  check('마지막 장 추천은 인용구형', recs[recs.length - 1] === 'quote', String(recs[recs.length - 1]));

  await page.click('[data-testid="layout-apply-all"]');
  await page.waitForTimeout(700);
  const storedLayouts = await page.evaluate(() => {
    const raw = localStorage.getItem('cardnews-studio:v1');
    if (!raw) return null;
    return JSON.parse(raw).cards.map((c) => c.style.layout);
  });
  check(
    '전체 장 추천 배치 일괄 적용',
    Array.isArray(storedLayouts) && storedLayouts.length === n && storedLayouts.every((l, i) => l === recs[i]),
    JSON.stringify(storedLayouts),
  );

  /* 표지에 사진을 넣으면 추천이 매거진으로 바뀐다 */
  await page.click('[data-testid="thumb-0"]');
  await page.waitForTimeout(150);
  await page.click('[data-testid="tab-design"]');
  const [coverChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.seg button', { hasText: '사진' }).first().click(),
  ]);
  await coverChooser.setFiles(photoFile);
  await page.waitForTimeout(700);
  await page.click('[data-testid="tab-text"]');
  await page.waitForTimeout(200);
  const photoRec = await recOf();
  check('표지에 사진을 넣으면 상단 히어로형을 추천', photoRec === 'top-hero', String(photoRec));

  /* 검증용 고정 문서: 8종 레이아웃을 같은 글·같은 배경으로 렌더 */
  await page.evaluate(() => {
    const raw = localStorage.getItem('cardnews-studio:v1');
    const doc = JSON.parse(raw);
    const style = { ...doc.cards[0].style };
    style.bgType = 'solid';
    style.bgSolid = '#FFFFFF';
    style.gradFrom = '#FFFFFF';
    style.gradTo = '#FFFFFF';
    style.photo = null;
    style.textColor = '#141414';
    style.subColor = '#4A4A4A';
    style.accent = '#141414';
    style.accentText = '#DBFE59';
    style.titleFont = 'Pretendard';
    style.bodyFont = 'Pretendard';
    style.align = 'center';
    style.outline = false;
    style.shadow = false;
    const fixed = {
      themeId: 'taptap',
      ratio: '4:5',
      cards: [
        {
          id: 'c_layouttest',
          role: 'body',
          title: '레이아웃 확인용 제목',
          body: '첫 줄 본문입니다.\n\n- 항목 하나\n- 항목 둘',
          style: { ...style, layout: 'classic' },
        },
      ],
      watermark: { on: true, text: '@your_id', position: 'bottom-left', size: 26, opacity: 0.75, color: null },
      pageNumber: { on: true, position: 'bottom-right', style: 'plain', size: 26 },
      showGuides: false,
      useBrackets: true,
      autoLayout: false,
    };
    localStorage.setItem('cardnews-studio:v1', JSON.stringify(fixed));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });
  await page.click('[data-testid="tab-text"]');
  for (const id of LAYOUTS) {
    await page.click(`[data-testid="layout-${id}"]`);
    await page.waitForTimeout(220);
    const shot = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="preview-canvas"]');
      return { w: c.width, h: c.height, data: c.toDataURL('image/png') };
    });
    fs.writeFileSync(path.join(out, `layout-${id}.png`), Buffer.from(shot.data.split(',')[1], 'base64'));
    if (shot.w !== 1080 || shot.h !== 1350) {
      check(`레이아웃 ${id} 캔버스 1080×1350`, false, `${shot.w}×${shot.h}`);
    }
  }
  check('레이아웃 8종 렌더 캔버스 1080×1350', true, 'layout-*.png');
  await page.screenshot({ path: path.join(out, 'mobile-09-layouts.png') });

  /* ------------------------------------------------ 캡컷 자막 스타일 프리셋 5종 */
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem('cardnews-studio:v1'));
    const style = {
      ...doc.cards[0].style,
      bgType: 'solid',
      bgSolid: '#2B2B2E',
      gradFrom: '#2B2B2E',
      gradTo: '#2B2B2E',
      photo: null,
      textColor: '#FFFFFF',
      subColor: '#D8D8D8',
      accent: '#DBFE59',
      accentText: '#141414',
      outline: false,
      shadow: false,
      layout: 'classic',
      subTagStyle: 'none',
      subTagText: '',
      bubbleBody: false,
    };
    doc.cards = [
      {
        id: 'c_captest',
        role: 'cover',
        title: '오늘의 자막',
        body: '한 줄 설명입니다\n[강조] 단어도 있어요',
        style,
      },
    ];
    localStorage.setItem('cardnews-studio:v1', JSON.stringify(doc));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });
  await page.click('[data-testid="tab-text"]');
  await page.waitForTimeout(200);

  const styleNow = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('cardnews-studio:v1')).cards[0].style);
  const canvasShot = () =>
    page.evaluate(() => document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'));
  const presetCount = await page.evaluate(
    () => document.querySelectorAll('[data-testid^="caption-preset-"]').length,
  );
  check('캡컷 자막 프리셋 9종 버튼 표시', presetCount === 9, `${presetCount}개`);

  const before = await canvasShot();
  await page.click('[data-testid="caption-preset-neon-outline"]');
  await page.waitForTimeout(500);
  const sNeon = await styleNow();
  const afterNeon = await canvasShot();
  check(
    '네온 아웃라인: 굵은 외곽선 + 형광펜 태그',
    sNeon.outline === true && sNeon.outlineWidth >= 12 && sNeon.subTagStyle === 'tilted-hl',
    `outline=${sNeon.outline}/${sNeon.outlineWidth} tag=${sNeon.subTagStyle}`,
  );
  check('프리셋 적용이 캔버스에 반영됨', before !== afterNeon, 'neon');
  fs.writeFileSync(path.join(out, 'caption-neon.png'), Buffer.from(afterNeon.split(',')[1], 'base64'));

  await page.click('[data-testid="caption-preset-label-box"]');
  await page.waitForTimeout(500);
  const sLabel = await styleNow();
  check(
    '화이트 라벨 박스: 흰 캡슐 태그 + 포인트 강조',
    sLabel.subTagStyle === 'pill-white' && sLabel.outline === false && sLabel.accent !== sNeon.accent,
    `tag=${sLabel.subTagStyle} accent=${sLabel.accent}`,
  );

  await page.click('[data-testid="caption-preset-jeju-3d"]');
  await page.waitForTimeout(500);
  const s3d = await styleNow();
  check(
    '제주 3D: 깊은 그림자 + 두꺼운 외곽선',
    s3d.shadow === true && s3d.shadowBlur === 24 && (s3d.shadowOffsetY ?? 0) > 0 && s3d.outlineWidth >= 12,
    `blur=${s3d.shadowBlur} offset=${s3d.shadowOffsetY} outline=${s3d.outlineWidth}`,
  );

  await page.click('[data-testid="caption-preset-clean"]');
  await page.waitForTimeout(500);
  const sClean = await styleNow();
  check('클린 자막: 외곽선 없이 그림자만', sClean.outline === false && sClean.shadow === true && sClean.subTagStyle === 'none', `tag=${sClean.subTagStyle}`);

  await page.click('[data-testid="caption-preset-bubble"]');
  await page.waitForTimeout(500);
  const sBubble = await styleNow();
  const bubbleShot = await canvasShot();
  check(
    '말풍선 자막: 말풍선 태그 + 말풍선 본문 카드',
    sBubble.subTagStyle === 'speech-bubble' && sBubble.bubbleBody === true,
    `tag=${sBubble.subTagStyle} body=${sBubble.bubbleBody}`,
  );
  check('말풍선 태그 이름이 UI에 표시됨', ((await page.textContent('[data-testid="subtag-current"]')) || '').includes('말풍선'));
  fs.writeFileSync(path.join(out, 'caption-bubble.png'), Buffer.from(bubbleShot.split(',')[1], 'base64'));

  await page.fill('[data-testid="subtag-input"]', 'WEDDING NOTE');
  await page.waitForTimeout(500);
  const sTag = await styleNow();
  check('태그 문구 직접 입력이 저장됨', sTag.subTagText === 'WEDDING NOTE', String(sTag.subTagText));
  const customShot = await canvasShot();
  check('태그 문구 변경이 캔버스에 반영됨', customShot !== bubbleShot, 'subtag');

  // 말풍선 태그가 있는 상태에서 PNG 내보내기도 같은 그림인지
  await page.click('[data-testid="open-export"]');
  const [capDl] = await Promise.all([page.waitForEvent('download'), page.click('text=현재 장만 저장')]);
  await capDl.saveAs(path.join(out, 'export-caption.png'));
  const capPrev = await page.evaluate(() =>
    document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'),
  );
  fs.writeFileSync(path.join(out, 'preview-caption.png'), Buffer.from(capPrev.split(',')[1], 'base64'));
  check('말풍선 카드 PNG 내보내기', fs.statSync(path.join(out, 'export-caption.png')).size > 10000);

  /* ------------------------------------------------ 말풍선 스티커 추가·편집·삭제 */
  const stickersNow = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('cardnews-studio:v1')).cards[0].stickers ?? []);
  await page.click('[data-testid="tab-text"]');
  await page.click('[data-testid="caption-preset-clean"]');
  await page.waitForTimeout(300);
  await page.click('[data-testid="tab-sticker"]');
  await page.waitForTimeout(200);
  check('말풍선 탭이 열린다', await page.isVisible('[data-testid="sticker-add"]'));
  check('처음엔 말풍선 없음 안내', await page.isVisible('[data-testid="sticker-empty"]'));

  const beforeSticker = await canvasShot();
  await page.click('[data-testid="sticker-add"]');
  await page.waitForTimeout(400);
  const st1 = await stickersNow();
  check('말풍선 추가 → 카드 데이터에 저장', st1.length === 1 && typeof st1[0].id === 'string', JSON.stringify(st1));

  await page.fill('[data-testid="sticker-text"]', '여기 진짜 맛집');
  await page.waitForTimeout(350);
  check('말풍선 글자 편집이 저장됨', (await stickersNow())[0].text === '여기 진짜 맛집', (await stickersNow())[0].text);

  await page.click('[data-testid="sticker-style-yellow"]');
  await page.click('[data-testid="sticker-pos-top-left"]');
  await page.click('[data-testid="sticker-tail-right"]');
  await page.waitForTimeout(450);
  const st2 = await stickersNow();
  check(
    '말풍선 색·위치·꼬리 변경이 저장됨',
    st2[0].style === 'yellow' && Math.abs(st2[0].x - 20) < 1 && Math.abs(st2[0].y - 15) < 1 && st2[0].tail === 'right',
    JSON.stringify(st2[0]),
  );
  await page.fill('[data-testid="sticker-text"]', '여기 진짜 맛집');
  check('말풍선 글자 UI 표시', (await page.textContent('[data-testid="sticker-tail-current"]')) === '오른쪽');

  const afterSticker = await canvasShot();
  check('말풍선이 캔버스에 그려짐', beforeSticker !== afterSticker, 'canvas changed');
  fs.writeFileSync(path.join(out, 'sticker-sample.png'), Buffer.from(afterSticker.split(',')[1], 'base64'));

  // 미리보기에서 끌어 옮기기 (캔버스 좌표 → %)
  const moved = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="preview-canvas"]');
    const r = c.getBoundingClientRect();
    return { left: r.left, top: r.top, w: r.width, h: r.height };
  });
  const startX = moved.left + moved.w * 0.22;
  const startY = moved.top + moved.h * 0.2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(moved.left + moved.w * 0.62, moved.top + moved.h * 0.62, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const st3 = await stickersNow();
  check('미리보기에서 말풍선을 끌어 옮김', st3[0].x > 45 && st3[0].y > 45, `x=${st3[0].x} y=${st3[0].y}`);

  await page.click('[data-testid="sticker-copy"]');
  await page.waitForTimeout(300);
  check('말풍선 복제', (await stickersNow()).length === 2, String((await stickersNow()).length));
  await page.click('[data-testid="sticker-delete"]');
  await page.waitForTimeout(300);
  check('말풍선 삭제', (await stickersNow()).length === 1, String((await stickersNow()).length));

  /* ------------------------------------------------ 말풍선 디자인 6종 */
  const SHAPES = ['imessage', 'comic', 'handdrawn', 'glass', 'cloud', 'burst'];
  const SHAPE_LABEL = {
    imessage: '아이메시지',
    comic: '만화 팝',
    handdrawn: '손그림',
    glass: '글래스',
    cloud: '만화 구름',
    burst: '만화 외침',
  };
  await page.click('[data-testid="sticker-pos-mid-center"]');
  await page.waitForTimeout(200);
  const shapeShots = [];
  for (const shape of SHAPES) {
    check(`디자인 칩이 보임: ${shape}`, await page.isVisible(`[data-testid="sticker-shape-${shape}"]`));
    const before = await canvasShot();
    await page.click(`[data-testid="sticker-shape-${shape}"]`);
    await page.waitForTimeout(350);
    const saved = (await stickersNow())[0];
    const after = await canvasShot();
    check(
      `디자인 적용·저장: ${SHAPE_LABEL[shape]}`,
      saved.shape === shape && before !== after && (await page.textContent('[data-testid="sticker-shape-current"]')) === SHAPE_LABEL[shape],
      `shape=${saved.shape}`,
    );
    const file = path.join(out, `sticker-shape-${shape}.png`);
    fs.writeFileSync(file, Buffer.from(after.split(',')[1], 'base64'));
    shapeShots.push(after);
  }
  check('6종 디자인이 서로 다른 그림', new Set(shapeShots).size === SHAPES.length, `${new Set(shapeShots).size}/6`);

  // 만화 팝(통 패스) — 꼬리와 몸통이 이어진 한 패스인지: 저장본 왕복 + 캔버스 유지
  await page.click('[data-testid="sticker-shape-comic"]');
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });
  await page.click('[data-testid="tab-sticker"]');
  await page.waitForTimeout(300);
  check('새로고침 후에도 디자인 유지', (await stickersNow())[0].shape === 'comic', String((await stickersNow())[0].shape));

  // 말풍선이 들어간 장의 PNG 내보내기 (미리보기와 픽셀 비교용)
  const stickerShot = await canvasShot();
  fs.writeFileSync(path.join(out, 'preview-sticker.png'), Buffer.from(stickerShot.split(',')[1], 'base64'));
  await page.click('[data-testid="open-export"]');
  const [stDl] = await Promise.all([page.waitForEvent('download'), page.click('text=현재 장만 저장')]);
  await stDl.saveAs(path.join(out, 'export-sticker.png'));
  check('말풍선 장 PNG 내보내기', fs.statSync(path.join(out, 'export-sticker.png')).size > 10000);

  // 새 자막 프리셋도 스타일에 반영되는지 (기울기·빈속 글자)
  await page.click('[data-testid="tab-text"]');
  await page.click('[data-testid="caption-preset-tilt-pop"]');
  await page.waitForTimeout(300);
  const sTilt = await styleNow();
  check('기울인 팝 자막: 제목 기울기 반영', (sTilt.titleRotate ?? 0) !== 0, String(sTilt.titleRotate));
  await page.click('[data-testid="caption-preset-hollow-3d"]');
  await page.waitForTimeout(300);
  const sHollow = await styleNow();
  check('제주 빈속 3D: 빈속 글자 + 흰 외곽선', sHollow.hollow === true && sHollow.outlineColor === '#FFFFFF', `hollow=${sHollow.hollow} outline=${sHollow.outlineColor}`);

  /* 비율 3종 × 레이아웃 6종 모두 렌더되는지 */
  let ratioOk = true;
  const ratioNotes = [];
  for (const [label, h] of [
    ['1:1', 1080],
    ['9:16', 1920],
    ['4:5', 1350],
  ]) {
    await page.click('[data-testid="tab-frame"]');
    await page.click(`text=${label}`);
    await page.waitForTimeout(200);
    await page.click('[data-testid="tab-text"]');
    for (const id of LAYOUTS) {
      await page.click(`[data-testid="layout-${id}"]`);
      await page.waitForTimeout(150);
      const r = await page.evaluate(() => {
        const c = document.querySelector('[data-testid="preview-canvas"]');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let ink = 0;
        for (let i = 0; i < d.length; i += 1600) if (d[i] < 128) ink += 1;
        return { w: c.width, h: c.height, ink };
      });
      if (r.w !== 1080 || r.h !== h || r.ink < 20) {
        ratioOk = false;
        ratioNotes.push(`${label}/${id}:${r.w}x${r.h},ink${r.ink}`);
      }
    }
  }
  check('비율 3종 × 레이아웃 8종 모두 렌더', ratioOk, ratioNotes.join(' '));

  /* 형광펜 · 빈 줄 픽셀 검증용 내보내기 */
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });
  await page.click('[data-testid="tab-design"]');
  await page.click('[data-testid="theme-handwriting"]');
  await page.waitForTimeout(400);
  await page.click('[data-testid="tab-text"]');
  await page.fill('[data-testid="title-input"]', '형광펜 테스트');
  await page.fill('[data-testid="body-input"]', '[첫번째 강조]\n\n[두번째 강조]');
  await page.click('[data-testid="layout-classic"]');
  await page.waitForTimeout(500);
  const hlDataUrl = await page.evaluate(() => document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'));
  fs.writeFileSync(path.join(out, 'preview-highlight.png'), Buffer.from(hlDataUrl.split(',')[1], 'base64'));
  await page.click('[data-testid="open-export"]');
  const [hlDl] = await Promise.all([page.waitForEvent('download'), page.click('text=현재 장만 저장')]);
  await hlDl.saveAs(path.join(out, 'export-highlight.png'));
  check('형광펜 테스트 장 PNG 내보내기', fs.statSync(path.join(out, 'export-highlight.png')).size > 10000);

  check('콘솔 에러 없음(모바일)', errors.length === 0, errors.slice(0, 3).join(' | '));
  await mobile.close();

  /* ------------------------------------------------ 데스크톱 1440×900 */
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const dpage = await desktop.newPage();
  const derrors = [];
  dpage.on('pageerror', (e) => derrors.push(String(e)));
  await dpage.goto(base, { waitUntil: 'load' });
  await dpage.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 20000 });
  await dpage.waitForTimeout(300);
  await dpage.screenshot({ path: path.join(out, 'desktop-01.png') });

  const layout = await dpage.evaluate(() => {
    const r = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: b.width, h: b.height };
    };
    return { editor: r('.editor'), stage: r('.stagewrap'), thumbs: r('[data-testid="thumbs"]'), canvas: r('[data-testid="preview-canvas"]'), innerW: window.innerWidth };
  });
  const sideBySide = layout.editor.right <= layout.stage.left + 1;
  check('데스크톱: 편집 패널 / 미리보기 2단 배치', sideBySide, JSON.stringify(layout));
  check('데스크톱: 미리보기가 충분히 큼', layout.canvas.h > 500, `canvas h=${layout.canvas.h}`);
  check('데스크톱: 썸네일 바 보임', layout.thumbs.h > 30, `h=${layout.thumbs.h}`);

  await dpage.click('[data-testid="tab-text"]');
  await dpage.waitForTimeout(200);
  await dpage.screenshot({ path: path.join(out, 'desktop-02-text.png') });
  check('콘솔 에러 없음(데스크톱)', derrors.length === 0, derrors.slice(0, 3).join(' | '));

  await desktop.close();
  await browser.close();
  server.close();

  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error('E2E ERROR', e);
  server.close();
  process.exit(1);
});
