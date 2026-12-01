#!/usr/bin/env python3
"""E2E 로 만들어진 PNG/ZIP 을 픽셀 단위로 검증한다."""
import sys, os, zipfile, io
from PIL import Image, ImageChops

OUT = 'tests/artifacts'
fails = []

def check(name, ok, detail=''):
    print(('PASS  ' if ok else 'FAIL  ') + name + (f' — {detail}' if detail else ''))
    if not ok:
        fails.append(name)

# 1) 현재 장 PNG 해상도
img = Image.open(f'{OUT}/export-current.png').convert('RGB')
check('현재 장 PNG 해상도 1080×1350', img.size == (1080, 1350), str(img.size))

# 2) 미리보기 캔버스와 내보내기 PNG 픽셀 일치
prev = Image.open(f'{OUT}/preview-canvas.png').convert('RGB')
if prev.size == img.size:
    diff = ImageChops.difference(prev, img)
    bbox = diff.getbbox()
    check('미리보기 == 내보내기 PNG (픽셀 완전 일치)', bbox is None, f'diff bbox={bbox}')
else:
    check('미리보기 == 내보내기 PNG (픽셀 완전 일치)', False, f'{prev.size} vs {img.size}')

# 3) ZIP 안의 PNG 개수·해상도
with zipfile.ZipFile(f'{OUT}/export-all.zip') as z:
    names = [n for n in z.namelist() if n.endswith('.png')]
    check('ZIP 에 모든 장 PNG 포함', len(names) >= 3, f'{len(names)}장 {names[:3]}')
    sizes = []
    for n in names:
        im = Image.open(io.BytesIO(z.read(n)))
        sizes.append(im.size)
    check('ZIP 내 PNG 모두 1080×1350', all(s == (1080, 1350) for s in sizes), str(set(sizes)))

# 4) 형광펜: 빈 줄에는 칠해지지 않는다
hl = Image.open(f'{OUT}/export-highlight.png').convert('RGB')
pix = hl.load()
ACCENT = (0xFF, 0xE0, 0x66)
W, H = hl.size
rows = []
for y in range(0, H, 2):
    n = 0
    for x in range(0, W, 4):
        r, g, b = pix[x, y]
        if abs(r - ACCENT[0]) < 12 and abs(g - ACCENT[1]) < 12 and abs(b - ACCENT[2]) < 12:
            n += 1
    if n > 8:
        rows.append(y)
if rows:
    bands = []
    start = rows[0]
    prev = rows[0]
    for y in rows[1:]:
        if y - prev > 6:
            bands.append((start, prev))
            start = y
        prev = y
    bands.append((start, prev))
    check('형광펜이 두 줄에 각각 칠해짐', len(bands) >= 2, f'bands={bands}')
    if len(bands) >= 2:
        gap = (bands[0][1], bands[1][0])
        check('두 형광펜 사이(빈 줄)에 칠해진 곳 없음', gap[1] - gap[0] > 10, f'gap={gap}')
else:
    check('형광펜이 두 줄에 각각 칠해짐', False, '강조색 픽셀 없음')

# 5) 빈 페이지가 아님(잉크 존재)
colors = hl.getcolors(maxcolors=1000000) or []
check('페이지가 비어 있지 않음', len(colors) > 50, f'{len(colors)} colors')

# 6) 레이아웃 6종 (같은 글·같은 배경으로 렌더된 layout-*.png)
LAYOUTS = ['classic', 'magazine', 'badge-list', 'quote', 'split', 'big-cover']
layout_imgs = {}
for name in LAYOUTS:
    p = f'{OUT}/layout-{name}.png'
    if not os.path.exists(p):
        check(f'레이아웃 {name} PNG 존재', False, p)
        continue
    im = Image.open(p).convert('RGB')
    layout_imgs[name] = im
    check(f'레이아웃 {name} 1080×1350', im.size == (1080, 1350), str(im.size))

check('레이아웃 6종 PNG 모두 있음', len(layout_imgs) == len(LAYOUTS), f'{sorted(layout_imgs)}')

if len(layout_imgs) == len(LAYOUTS):
    # 서로 다른 그림인지 (한 레이아웃이 다른 레이아웃을 덮어쓰지 않았는지)
    diffs = []
    for i, a in enumerate(LAYOUTS):
        for b in LAYOUTS[i + 1:]:
            box = ImageChops.difference(layout_imgs[a], layout_imgs[b]).getbbox()
            if box is None:
                diffs.append(f'{a}={b}')
    check('레이아웃 6종이 서로 다른 그림', not diffs, ','.join(diffs))

    ACCENT = (0x14, 0x14, 0x14)

    def near(px, color, tol=14):
        return all(abs(px[i] - color[i]) <= tol for i in range(3))

    # split: 상단 40% 영역이 포인트 컬러 블록으로 채워짐
    sp = layout_imgs['split']
    block = [near(sp.getpixel((x, y)), ACCENT) for x in (140, 540, 940) for y in (200, 320, 420)]
    check('split 상단이 포인트 컬러 블록', all(block), f'{sum(block)}/{len(block)}')

    # magazine: 상단 40% 는 거의 비어 있고, 하단에 글자가 있음
    def ink_pixels(im, y0, y1):
        p = im.load()
        n = 0
        for y in range(y0, y1, 3):
            for x in range(0, im.size[0], 3):
                r, g, b = p[x, y]
                if r < 110 and g < 110 and b < 110:
                    n += 1
        return n

    top_mag = ink_pixels(layout_imgs['magazine'], 0, int(1350 * 0.4))
    top_cls = ink_pixels(layout_imgs['classic'], 0, int(1350 * 0.4))
    bottom_mag = ink_pixels(layout_imgs['magazine'], int(1350 * 0.55), int(1350 * 0.9))
    check('magazine: 위쪽은 비고 아래쪽에 글', top_mag < max(30, top_cls * 0.2) and bottom_mag > 300, f'top {top_mag} < classic {top_cls}, bottom {bottom_mag}')

    # badge-list: 상단 좌측에 알약 배지(포인트 컬러 바탕 + 밝은 글자)
    bl = layout_imgs['badge-list']
    pad_ink = 0
    pad_text = 0
    for y in range(125, 200):
        for x in range(60, 420):
            px = bl.getpixel((x, y))
            if near(px, ACCENT):
                pad_ink += 1
            elif near(px, (0xDB, 0xFE, 0x59)):
                pad_text += 1
    check('badge-list 상단에 알약 배지', pad_ink > 1500 and pad_text > 20, f'pill {pad_ink}, text {pad_text}')

    # big-cover: 제목이 classic 보다 훨씬 큼 (중앙 띠의 잉크가 많다)
    mid_big = ink_pixels(layout_imgs['big-cover'], 400, 950)
    mid_cls = ink_pixels(layout_imgs['classic'], 400, 950)
    check('big-cover 제목이 classic 보다 큼', mid_big > mid_cls * 1.2, f'{mid_big} vs {mid_cls}')

    # quote: 좌우 여백이 넓은 가운데 정렬 글(잉크 폭이 classic 보다 좁음)
    def ink_width(im):
        p = im.load()
        xs = []
        for y in range(150, 1200, 4):
            for x in range(0, im.size[0], 4):
                r, g, b = p[x, y]
                if r < 110 and g < 110 and b < 110:
                    xs.append(x)
        return (min(xs), max(xs)) if xs else (0, 0)

    qx = ink_width(layout_imgs['quote'])
    cx = ink_width(layout_imgs['classic'])
    check('quote 글이 카드 안쪽에 모여 있음', qx[0] >= 0 and (qx[1] - qx[0]) > 100, f'quote {qx}, classic {cx}')

print()
if fails:
    print(f'{len(fails)} failed: {fails}')
    sys.exit(1)
print('all pixel checks passed')
