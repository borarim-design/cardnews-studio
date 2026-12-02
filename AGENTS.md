# AGENTS.md — Cardnews Studio (machine spec for automation agents)

> 이 문서는 **카드뉴스 자동화 AI 에이전트용 기술 명세**입니다. 사람이 읽는 설명은 [`README.md`](README.md)를 보세요.
> This document is the contract for external agents that plan, generate, render, or export card news with this repository.
> Everything below is taken from `src/` (checked 2026-12-01, `main`), not from prose. If code and this file disagree, the code wins.

- App: https://borarim-design.github.io/cardnews-studio/
- Repo: https://github.com/borarim-design/cardnews-studio
- Stack: React 19 + TypeScript + Vite 8. **Static only** — no server, no API, no auth, no network calls at runtime (fonts are bundled as local `woff2`).

---

## 0. TL;DR (fast path for an agent)

1. **You do not need the UI to produce cards.** Import `src/autogen.ts` → `generateCards(text, style)` returns `Card[]` (no DOM needed).
2. **You need a browser to rasterize.** `src/layout.ts` measures text with `document.createElement('canvas')`, and `src/render.ts` draws on a real `CanvasRenderingContext2D`.
3. **The fastest full pipeline:** build/serve the app over HTTP → inject a `Doc` JSON into `localStorage['cardnews-studio:v1']` → reload → read `canvas[data-testid="preview-canvas"]` or click `[data-testid="export-zip"]`.
4. **Canonical units:** output width is always `1080` px; height is `1350` (4:5), `1080` (1:1) or `1920` (9:16). Preview and export use the *same* layout/draw functions, so they are pixel-identical.
5. **Copy `baseStyle` (§3.6) when building a `Doc` by hand.** `themeId` alone does **not** style cards (it only selects the `deco` ornament) — every `Card.style` must be a complete `CardStyle`.
6. **Layout presets are opt-in per card.** `style.layout` (default `'classic'`) picks one of `classic | magazine | badge-list | quote | split | big-cover | top-hero | diagonal` (§6.2); `recommendLayout(card, index, total)` (§5.5) chooses one from the text, and `generateCards(..., { autoLayout: true })` fills it for every card.

---

## 1. Overview & live URL

| Item | Value |
| --- | --- |
| Live | https://borarim-design.github.io/cardnews-studio/ |
| Source | `main` branch → build → `gh-pages` branch (no GitHub Actions workflow) |
| Nature | Pure client-side SPA; all state in the browser (`localStorage`); no backend, no upload |
| Rendering | HTML5 Canvas 2D, `1080 × H` logical pixels, upscaled by an integer-ish `scale` (default `1`) |
| Input | One long text (blog draft, memo, script) → 3–10 card carousel; or per-card manual editing |
| Output | PNG per card (`1080 × H`), all-card ZIP, or sequential PNG downloads |
| Language | UI text is Korean only; content can be any script the bundled fonts cover (Korean + Latin + punctuation) |
| Base path | `vite.config.ts` sets `base: './'` (override with `VITE_BASE_PATH`), so it also runs under a sub-path |

There is **no JSON import/export UI, no CLI, no HTTP endpoint**. Integration therefore happens in one of two ways (§7): drive the DOM/`localStorage` from a headless browser, or add a small import hook to the source.

---

## 2. Repository layout

```
src/
  main.tsx        entry: imports fonts.css, styles.css, mounts <App/>
  App.tsx         shell + state; owns Doc, autosave, export orchestration, keyboard ⌘/Ctrl+S
  types.ts        all types: Role, Align, Ratio, BgType, GridPos, PhotoAdjust, CardStyle, Card,
                  Watermark, PageNumber, Doc, ThemeStyle, Deco, Theme
  themes.ts       THEMES (6 presets) + base style + getTheme() + styleFromTheme()
  fonts.ts        FONTS (24 families), weights, nearestWeight(), cssFont(), ensureFont(s)
  captions.ts     CAPTION_PRESETS (캡컷 자막 9종) + captionPatch(style, id)
  format.ts       parseRuns() [bracket highlight], charCount(), splitSentences(), chunkText()
  autogen.ts      generateCards(rawText, style, {autoLayout}) → Card[] (3–10 cards) + recommendLayout() + SAMPLE_TEXT
  colors.ts       parseColor/mix/withAlpha/luminance/isLight — used by layout presets and render
  layout.ts       CANVAS_W, RATIO_H, layoutCard(), layoutPreset() 8종, sub tag/말풍선, layoutStickers(), measureText(), safeGuide(), content boxes
  render.ts       drawLayout(ctx, layout, scale), renderToCanvas()
  export.ts       prepareAssets(), layoutFor(), renderCardCanvas(), PNG blob, ZIP builder, downloads
  doc.ts          STORAGE_KEY, defaultDoc(), emptyCard(), applyTheme(), loadDoc(), saveDoc(), moveCard()
  images.ts       photo cache, readImageFile() (≤1600px re-encode), preloadAll()
  components/     Preview.tsx, Thumbs.tsx, ExportSheet.tsx, ui.tsx, LayoutPicker.tsx, panels/{AutoPanel,ThemePanel,TextPanel,StickerPanel,FramePanel}.tsx
  fonts.css       37 @font-face rules for the 24 families
  assets/fonts/   subsetted woff2 + LICENSE.md
scripts/
  check-static.mjs  static build sanity (relative paths, asset existence, woff2 count, bundle size)
  e2e.mjs           Playwright E2E (mobile 390×844 + desktop 1440×900), writes tests/artifacts/
  verify-png.py     Pillow pixel checks on the E2E artifacts (incl. the six layout PNGs)
  snap.mjs          screenshot helper
  layout-gallery.mjs  theme×layout contact sheet renderer → tests/gallery/ (dev only)
  caption-gallery.mjs 8 layouts × caption presets × new fonts → tests/gallery/ (dev only)
  font-check.mjs    measures every family (width/ink) to prove each face really loads
```

---

## 3. Data schema (`src/types.ts`)

The root document type is **`Doc`** (there is no `DeckDoc`). `localStorage` stores exactly `JSON.stringify(Doc)`.

### 3.1 `Doc`

```ts
interface Doc {
  themeId: string;        // selects Theme.deco ornament + default style source; see §4.1
  ratio: Ratio;           // '4:5' | '1:1' | '9:16'
  cards: Card[];          // 1..n cards; order = carousel order
  watermark: Watermark;   // '@account' text, every card
  pageNumber: PageNumber; // '1/N' badge, every card
  showGuides: boolean;    // UI-only safe-area overlay; never drawn into PNG
  useBrackets: boolean;   // master switch for [highlight] parsing
  autoLayout: boolean;    // when true, generateCards() picks a recommended layout per card (missing in old docs → true)
}
```

### 3.2 `Card`

```ts
interface Card {
  id: string;      // must be unique; app generates `c_` + 7 base36 chars
  role: Role;      // 'cover' | 'body' | 'ending' — drives type scale + vertical bias
  title: string;   // '\n' allowed; '[..]' allowed when useBrackets
  body: string;    // '\n' allowed; '[..]' allowed when useBrackets
  style: CardStyle;// per-card, complete; theme changes are copied into here
  stickers?: BubbleSticker[]; // 말풍선 스티커 (§3.8); missing → none
}
```

`role` matters beyond semantics:

| role | title size source | title height cap | body = | vertical bias |
| --- | --- | --- | --- | --- |
| `cover` | `style.titleSize` | `0.44 × box.h`, max 3 lines | lead sentence (`subColor` when a title exists) | `0.44` with body, `0.5` without |
| `body` | `round(style.bodySize × 1.52)` (subtitle) | `0.30 × box.h`, max 3 lines | main paragraph | `0.45` |
| `ending` | `style.titleSize` | `0.44 × box.h`, max 3 lines | closing line | `0.5` |

### 3.3 `CardStyle` (all keys required at runtime)

```ts
interface CardStyle {
  titleFont: string;          // font **family**, not key: e.g. 'Gmarket Sans'  (§4.2)
  bodyFont: string;           // same
  titleWeight: number;        // 400 | 500 | 700 | 800 (snapped by nearestWeight)
  bodyWeight: number;
  titleSize: number;          // px @1080, UI range 48–150 (cover/ending)
  bodySize: number;           // px @1080, UI range 24–72 (body text, and body-card subtitles)
  titleLineHeight: number;    // 1.0–2.0
  bodyLineHeight: number;     // 1.0–2.4
  titleLetterSpacing: number; // -8..12 px
  bodyLetterSpacing: number;  // -4..8 px
  textColor: string;          // hex, titles
  subColor: string;           // hex, body text when the card also has a title
  accent: string;             // highlight background (the [bracket] fill), also pageNumber pill bg
  accentText: string;         // text color *inside* a highlight
  align: 'left' | 'center' | 'right';
  outline: boolean;           // stroke text
  outlineColor: string;
  outlineWidth: number;       // 1..16 px
  shadow: boolean;
  shadowColor: string;        // may be 8-digit hex like '#00000055'
  shadowBlur: number;         // 0..40
  bgType: 'solid' | 'gradient' | 'photo';
  bgSolid: string;            // hex
  gradFrom: string;
  gradTo: string;
  gradAngle: number;          // 0..360 deg, CSS linear-gradient convention (0 = bottom→top, 180 = top→bottom)
  paddingX: number;           // horizontal padding; used by the content box (§6.1)
  photo: PhotoAdjust | null;  // only used when bgType === 'photo'
  layout?: CardLayoutPreset;  // text placement preset (§6.2); missing → 'classic'
  subTagStyle?: 'none' | 'tilted-hl' | 'pill-white' | 'speech-bubble'; // tag above the title (§6.2b); missing → 'none'
  subTagText?: string;        // tag text; empty → watermark handle → role label (§6.2b)
  shadowOffsetX?: number;     // px @1080; missing → 0
  shadowOffsetY?: number;     // px @1080; missing → size × 0.05
  bubbleBody?: boolean;       // draw the body text inside a speech-bubble card; missing → false
  titleRotate?: number;       // title block rotation in degrees (preview = export); missing → 0
  hollow?: boolean;           // outline-only text (fill skipped); missing → false
  subTagFont?: string;        // sub tag font family; missing → 'Pretendard'
}
```

### 3.4 `PhotoAdjust`

```ts
interface PhotoAdjust {
  src: string;    // any loadable URL; the app's builder readImageFile() keeps the original file when it is
                  // already ≤1600px and <900KB, otherwise re-encodes to ≤1600px JPEG q0.9 as a data URL
  scale: number;  // 100 = cover-fit; UI 100..320 (percent of cover size)
  offsetX: number;// -50..50 (% of canvas width, positive = right)
  offsetY: number;// -50..50 (% of canvas height, positive = down)
  dim: number;    // 0..90 → black overlay opacity dim/100
  blur: number;   // 0..14 px canvas filter
}
```

### 3.5 `Watermark`, `PageNumber`, small unions

```ts
interface Watermark {
  on: boolean;
  text: string;               // e.g. '@your_id'
  position: GridPos;
  size: number;               // 16..56 px
  opacity: number;            // 0.1..1
  color: string | null;       // null → style.textColor
}

interface PageNumber {
  on: boolean;
  position: GridPos;
  style: 'plain' | 'pill';    // pill = rounded badge filled with style.accent
  size: number;               // 16..56 px
}

type Role = 'cover' | 'body' | 'ending';
type Align = 'left' | 'center' | 'right';
type Ratio = '4:5' | '1:1' | '9:16';
type BgType = 'solid' | 'gradient' | 'photo';
type CardLayoutPreset = 'classic' | 'magazine' | 'badge-list' | 'quote' | 'split' | 'big-cover';
const CARD_LAYOUTS: CardLayoutPreset[] = ['classic', 'magazine', 'badge-list', 'quote', 'split', 'big-cover'];
const DEFAULT_LAYOUT: CardLayoutPreset = 'classic';
type GridPos = 'top-left' | 'top-center' | 'top-right'
             | 'mid-left' | 'mid-center' | 'mid-right'
             | 'bottom-left' | 'bottom-center' | 'bottom-right';
type Deco = 'browser' | 'frame' | 'bar' | 'rule' | 'pixel' | 'blob' | 'none';
```

Notes: `'frame'` exists in the `Deco` union but **no theme uses it** and `decoShapes()` has no branch for it — it falls through to the `default` box (same as `'none'`), drawing no ornament. Page number text is `${index + 1}/${cards.length}`.

### 3.6 `baseStyle` — copy this, then override

`src/themes.ts` builds every theme as `{ ...base, ...overrides }`. This is `base` verbatim (with `photo: null` added, which is what `styleFromTheme()` returns):

```json
{
  "titleFont": "Pretendard",
  "bodyFont": "Pretendard",
  "titleWeight": 700,
  "bodyWeight": 400,
  "titleSize": 92,
  "bodySize": 42,
  "titleLineHeight": 1.22,
  "bodyLineHeight": 1.62,
  "titleLetterSpacing": -1,
  "bodyLetterSpacing": 0,
  "textColor": "#141414",
  "subColor": "#4A4A4A",
  "accent": "#141414",
  "accentText": "#DBFE59",
  "align": "center",
  "outline": false,
  "outlineColor": "#000000",
  "outlineWidth": 6,
  "shadow": false,
  "shadowColor": "#00000055",
  "shadowBlur": 18,
  "bgType": "solid",
  "bgSolid": "#FFFFFF",
  "gradFrom": "#DBFE59",
  "gradTo": "#FAFAFA",
  "gradAngle": 90,
  "paddingX": 96,
  "photo": null,
  "layout": "classic"
}
```

`layout` is optional in the type (old saved docs and hand-written docs may omit it); everything reads it as `style.layout ?? 'classic'`, and `loadDoc()` fills `'classic'` in.

The caption keys (`subTagStyle`, `subTagText`, `shadowOffsetX`, `shadowOffsetY`, `bubbleBody`) are optional too — omit them and you get exactly the pre-caption behaviour (`subTagStyle: 'none'`, shadow offsets `0` / `size × 0.05`, no body bubble).

To get a theme's full style in code (recommended over hand-editing): `styleFromTheme(themeId)` from `src/themes.ts`. In another language/runtime, take `THEMES[].style` from the table in §4.1 and merge onto `baseStyle`.

### 3.7 Example: complete `Doc` (2 cards, `taptap`)

Field values are real output of `defaultDoc()`/`styleFromTheme('taptap')`; ids and text are placeholders.

```json
{
  "themeId": "taptap",
  "ratio": "4:5",
  "cards": [
    {
      "id": "c_a1b2c3d",
      "role": "cover",
      "title": "무료 폰트 5가지 뽑아봤어요",
      "body": "릴스 자막 만들 때 \"이거 무슨 폰트지?\" 싶었던 순간 있죠.",
      "style": {
        "titleFont": "Gmarket Sans", "bodyFont": "Pretendard",
        "titleWeight": 700, "bodyWeight": 400,
        "titleSize": 94, "bodySize": 40,
        "titleLineHeight": 1.2, "bodyLineHeight": 1.62,
        "titleLetterSpacing": -2, "bodyLetterSpacing": 0,
        "textColor": "#141414", "subColor": "#3B4A1E",
        "accent": "#141414", "accentText": "#DBFE59",
        "align": "center",
        "outline": false, "outlineColor": "#000000", "outlineWidth": 6,
        "shadow": false, "shadowColor": "#00000055", "shadowBlur": 18,
        "bgType": "gradient", "bgSolid": "#FFFFFF",
        "gradFrom": "#DBFE59", "gradTo": "#FAFAFA", "gradAngle": 180,
        "paddingX": 92, "photo": null, "layout": "classic"
      }
    },
    {
      "id": "c_e4f5g6h",
      "role": "body",
      "title": "1. 갈무리11",
      "body": "닌텐도 DS 감성의 픽셀 서체.\n작은 글씨로 넣으면 분위기가 확 살아나요.\n[저장]해두고 다음에 써보세요.",
      "style": {
        "titleFont": "Gmarket Sans", "bodyFont": "Pretendard",
        "titleWeight": 700, "bodyWeight": 400,
        "titleSize": 94, "bodySize": 40,
        "titleLineHeight": 1.2, "bodyLineHeight": 1.62,
        "titleLetterSpacing": -2, "bodyLetterSpacing": 0,
        "textColor": "#141414", "subColor": "#3B4A1E",
        "accent": "#141414", "accentText": "#DBFE59",
        "align": "center",
        "outline": false, "outlineColor": "#000000", "outlineWidth": 6,
        "shadow": false, "shadowColor": "#00000055", "shadowBlur": 18,
        "bgType": "gradient", "bgSolid": "#FFFFFF",
        "gradFrom": "#DBFE59", "gradTo": "#FAFAFA", "gradAngle": 180,
        "paddingX": 92, "photo": null, "layout": "classic"
      }
    }
  ],
  "watermark": { "on": true, "text": "@your_id", "position": "bottom-left", "size": 26, "opacity": 0.75, "color": null },
  "pageNumber": { "on": true, "position": "bottom-right", "style": "plain", "size": 26 },
  "showGuides": false,
  "useBrackets": true,
  "autoLayout": true
}
```

`defaultDoc()` uses exactly these watermark/pageNumber defaults, `ratio: '4:5'`, `themeId: 'taptap'`, and cards generated from `SAMPLE_TEXT` (8 cards in current code) with `{ autoLayout: true }`, so each card's `layout` is whatever `recommendLayout()` returned for it.

### 3.8 `BubbleSticker` (`Card.stickers[]`) — 말풍선 스티커

```ts
interface BubbleSticker {
  id: string;                 // unique inside the card (app: `s_` + 6 base36)
  text: string;               // '\n' allowed; wrapped at 0.62 × 1080 px
  x: number;                  // 0..100 — center of the bubble body, % of canvas width
  y: number;                  // 0..100 — center of the bubble body, % of canvas height
  size: number;               // text px @1080, clamped 16..120 (UI 18..96)
  style: BubbleStyle;         // 'white' | 'yellow' | 'pink' | 'lime' | 'black' | 'sky' | 'coral' | 'blue' | 'kakao'
  shape?: BubbleShapeKind;    // 'imessage' | 'comic' | 'handdrawn' | 'glass' | 'cloud' | 'burst'; missing → 'imessage'
  tail: BubbleTail;           // 'none' | 'bottom' | 'bottom-left' | 'bottom-right' | 'top' | 'top-left' | 'top-right' | 'left' | 'right'
  rotate: number;             // degrees, clamped ±45 (UI ±24)
  weight?: number;            // missing → 700 (snapped by nearestWeight)
  font?: string;              // family; missing → 'Pretendard'
}
```

- Coordinates are **percent of the canvas**, so the same sticker keeps its place across `4:5` / `1:1` / `9:16`. The bubble is clamped inside the canvas (12 px margin + tail room + the shape's own `bleed`).
- Fill/text colors come from `BUBBLE_PALETTE` (`src/layout.ts`); `BUBBLE_STYLES`, `BUBBLE_STYLE_LABEL`, `BUBBLE_TAILS`, `BUBBLE_TAIL_LABEL`, `BUBBLE_SHAPES`, `BUBBLE_SHAPE_LABEL`, `BUBBLE_SHAPE_HINT`, `DEFAULT_BUBBLE_SHAPE` live in `src/types.ts`. `blue` is iMessage blue `#0A84FF`, `kakao` is Kakao yellow `#FEE500`.
- Empty/whitespace text is skipped. Stickers are drawn **last** (over text, decorations, watermark and page number) and are included in PNG/ZIP export because they only add `CardLayout.stickers[]`.
- Old docs without `stickers` render exactly as before; `layoutCard` always returns `stickers: []`.

#### 3.8b 말풍선 디자인 6종 (`BubbleShape.variant`)

| `shape` | label | 몸통 | 꼬리 | 그림자/테두리 |
| --- | --- | --- | --- | --- |
| `imessage` | 아이메시지 | 캡슐(둥글기 `size × 1.2`, 최대 높이의 절반) | 부드러운 훅(베지어) | 드롭 섀도우 + 얇은 테두리 |
| `comic` | 만화 팝 | 둥근 사각(`size × 0.4`) | 웹툰 칼날 꼬리 | 두꺼운 검정 외곽선(최대 9px) + 솔리드 오프셋 그림자 |
| `handdrawn` | 손그림 | 불규칙 외곽선(시드 기반 흔들림) + 이중 펜선 | 손그림 손맛 꼬리 | 잉크 펜선(면 색에 따라 밝/어두움) |
| `glass` | 글래스 | 둥근 사각(`size × 0.6`), 반투명 그라데이션 | 부드러운 훅 | 1.5~3px 흰 테두리 + 은은한 그림자 |
| `cloud` | 만화 구름 | 몽글이 로브(둘레를 따라 부푼 곡선) | 점점 작아지는 원 2~3개(몸통 **뒤**에 그림) | 회색 외곽선 + 연한 그림자 |
| `burst` | 만화 외침 | 각도순 별 모양(슈퍼타원 꼭짓점 + 뾰족이) | 별 가장자리를 지나는 긴 꼬리 | 검정 외곽선 + 오프셋 그림자 |

- **몸통과 꼬리는 반드시 하나의 Path2D 로 그린다.** 따로 그리면 두 테두리가 겹쳐 꼬리 밑변에 경계선이 보인다(사용자 지적: "두번째는 그 도형 테두리가 보임"). `bubbleBodyPath()` 가 둥근 사각형 + 꼬리를 이어 붙이고, 그림자도 같은 패스를 평행이동해 채운다.
- 꼬리 방향은 캔버스를 회전/반전해 처리한다(`bubbleFrame`): 모든 모양은 `tail.side = 'bottom'` 기준으로 그린 뒤 위/왼쪽/오른쪽은 좌표계를 돌린다. 왼쪽·오른쪽 꼬리에서는 사각형의 폭/높이가 바뀌므로 `f.w`/`f.h` 를 쓴다(원본 `s.w`/`s.h` 아님).
- 모양별 여백·둥글기·꼬리 크기는 `bubbleMetrics(kind, size)` (`src/layout.ts`)가 정하고, `layoutStickers` 가 그 값으로 글자 폭을 잡는다. `BubbleShape.pad` 는 모양이 사각형 밖으로 나가는 거리(구름 몽글이·외침 뾰족이)로, 캔버스 가장자리 클램핑과 미리보기 히트테스트에 쓰인다.
- `BubbleShape.seed` 는 손그림 흔들림 시드다. 같은 스티커는 늘 같은 모양으로 그려져야 하므로 `id + shape + 크기` 로 만든 결정적 해시를 넣는다.
- `style.bubbleBody` 로 본문을 감싸는 카드 말풍선(`CardLayout.bubbles[]`)도 같은 `drawBubbleShape()` 를 타고 `variant: 'imessage'` 를 쓴다.

---

## 4. Available IDs, presets and constants

### 4.1 `themeId` — 6 themes (`THEMES` in `src/themes.ts`)

| `themeId` | name | tagline | `deco` | background | title font / weight | text / sub / accent |
| --- | --- | --- | --- | --- | --- | --- |
| `taptap` | 라임 탭탭 매거진 | 브라우저 창 + 라임 그라데이션 | `browser` | gradient `#DBFE59`→`#FAFAFA`, 180° | Gmarket Sans 700 (94px) | `#141414` / `#3B4A1E` / `#141414` on `#DBFE59` |
| `charcoal` | 다크 차콜 감성 | 차콜 배경 + 스카이블루 포인트 | `bar` | solid `#2B2B2E` | Cafe24 Ssurround 400 (96px) | `#F4F5F1` / `#98CFE0` / `#98CFE0` on `#23252A` |
| `editorial` | 미니멀 에디토리얼 | 밝은 회색 + 다크그레이 정돈 | `rule` | solid `#F6F7FA` | Paperlogy 800 (84px) | `#23262B` / `#4C4E4D` / `#DDE3EC` |
| `retro` | 레트로 픽셀 | 노랑 바탕 + 픽셀 서체 | `pixel` | solid `#FAED27` | Galmuri11 400 (76px, body also Galmuri11 34px) | `#1A1A1A` / `#1A1A1A` / `#1A1A1A` on `#FAED27` |
| `wedding` | 파스텔 웨딩 | 핑크 크림 그라데이션 | `blob` | gradient `#FFF0F3`→`#FFFCF6`, 160° | MaruBuri 400 (84px) | `#4A3B3B` / `#8A7373` / `#FFCCE6` |
| `handwriting` | 손글씨 다이어리 | 꾸불꾸불 손글씨 + 형광펜 | `none` | solid `#FBFBFA` | Gaegu 700 (104px, body Gaegu 400 46px) | `#1E1E1E` / `#5B5B5B` / `#FFE066` |

Full styles (fill in `baseStyle` from §3.6 with these overrides):

| themeId | titleFont | titleWeight | titleSize | bodyFont | bodySize | titleLH | bodyLH | titleLS | align | textColor | subColor | accent | accentText | bgType | bg * | grad* | paddingX |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| taptap | Gmarket Sans | 700 | 94 | Pretendard | 40 | 1.2 | 1.62 | -2 | center | #141414 | #3B4A1E | #141414 | #DBFE59 | gradient | #FFFFFF | DBFE59→FAFAFA @180 | 92 |
| charcoal | Cafe24 Ssurround | 400 | 96 | Pretendard | 40 | 1.24 | 1.62 | -1 | center | #F4F5F1 | #98CFE0 | #98CFE0 | #23252A | solid | #2B2B2E | (base) | 100 |
| editorial | Paperlogy | 800 | 84 | Pretendard | 38 | 1.26 | 1.7 | -2 | left | #23262B | #4C4E4D | #DDE3EC | #23262B | solid | #F6F7FA | (base) | 104 |
| retro | Galmuri11 | 400 | 76 | Galmuri11 | 34 | 1.34 | 1.8 | 0 | left | #1A1A1A | #1A1A1A | #1A1A1A | #FAED27 | solid | #FAED27 | (base) | 100 |
| wedding | MaruBuri | 400 | 84 | Pretendard | 38 | 1.32 | 1.72 | -1 | center | #4A3B3B | #8A7373 | #FFCCE6 | #4A3B3B | gradient | #FFFFFF | FFF0F3→FFFCF6 @160 | 104 |
| handwriting | Gaegu | 700 | 104 | Gaegu | 46 | 1.14 | 1.5 | 0 | left | #1E1E1E | #5B5B5B | #FFE066 | #1E1E1E | solid | #FBFBFA | (base) | 96 |

\* themes that do not override gradient values keep `gradFrom #DBFE59`, `gradTo #FAFAFA`, `gradAngle 90`, which is irrelevant while `bgType` is `solid`.

`swatch` (`[bg, text/accent, secondary]` per theme) is presentation metadata for the theme picker only — it does not affect rendering:
`taptap ['#DBFE59','#141414','#FAFAFA']`, `charcoal ['#2B2B2E','#98CFE0','#F4F5F1']`, `editorial ['#F6F7FA','#4C4E4D','#DDE3EC']`, `retro ['#FAED27','#1A1A1A','#FFFFFF']`, `wedding ['#FFF0F3','#FFCCE6','#4A3B3B']`, `handwriting ['#FBFBFA','#FFE066','#1E1E1E']`.

`getTheme(id)` falls back to `THEMES[0]` (`taptap`) for an unknown id — never fails.

### 4.2 `fontId` — 13 families (`FONTS` in `src/fonts.ts`)

Style fields use the **`family`** string. `key` is only an internal identifier; do not write it into `CardStyle`.

| `key` | `label` (UI) | `family` (use this) | weights | note |
| --- | --- | --- | --- | --- |
| `pretendard` | 프리텐다드 | `Pretendard` | 400, 700, 800 | 가장 무난한 본문·제목 기본 |
| `gmarket` | 지마켓산스 | `Gmarket Sans` | 500, 700 | 광고·매거진 제목 |
| `paperlogy` | 페이퍼로지 | `Paperlogy` | 800 | 카드뉴스 제목, 정보량 많은 본문 |
| `cafe24` | 카페24 써라운드 | `Cafe24 Ssurround` | 400 | 동글동글 귀여운 제목 |
| `dohyeon` | 도현체 | `Do Hyeon` | 400 | 굵고 단단한 제목 |
| `galmuri` | 갈무리11 | `Galmuri11` | 400 | 닌텐도 DS 감성 픽셀 |
| `myeongjo` | 나눔명조 | `Nanum Myeongjo` | 400, 700 | 차분한 에디토리얼·웨딩 |
| `jua` | 주아체 | `Jua` | 400 | 말랑한 강조 제목 |
| `blackhan` | 검은고딕 | `Black Han Sans` | 400 | 한 줄 후킹 카피 |
| `nanumpen` | 나눔손글씨 펜 | `Nanum Pen Script` | 400 | 손편지 감성 |
| `maruburi` | 마루부리 | `MaruBuri` | 400 | 정갈한 명조 계열 |
| `gaegu` | 개구체 | `Gaegu` | 400, 700 | 꾸불꾸불 손글씨 |
| `bagel` | 베이글팻원 | `Bagel Fat One` | 400 | 영문 포인트 |
| `nexonlv2` | 넥슨 Lv.2 고딕 | `NEXON Lv2 Gothic` | 400, 700 | 깔끔한 게임·브랜드 고딕 |
| `bookkgothic` | 부크크 고딕 | `Bookk Gothic` | 300, 700 | 책 본문 같은 단정한 고딕 |
| `byeoljari` | 학교안심 별자리 | `Hakgyoansim Byeoljari` | 300, 700 | 동글동글 학교 감성 |
| `jejumyeongjo` | 제주명조 | `Jeju Myeongjo` | 400 | 제주 감성 붓 명조 |
| `wanjunuri` | 완주누리체 | `Wanjunuriche` | 400 | 부드러운 붓글씨 본문 |
| `elandchoice` | 이랜드 초이스체 | `ELAND Choice` | 300, 500, 700 | 패션 브랜드 감성 고딕 |
| `hankyoreh` | 한겨레결체 | `Hankyoreh Gyeolche` | 400 | 신문 제목 같은 결 |
| `chosungulim` | 조선굴림체 | `Chosun Gulim` | 400 | 옛 신문 굴림 제목 |
| `neunjo` | 느좋체 | `Neunjo` | 400, 700 | 요즘 느낌 좋은 장체 제목 |
| `elice` | 엘리스 DX널리체 | `Elice DX Neolli` | 300, 500, 700 | 간결한 정보형 고딕 |
| `kimjd2` | 김정대2벌체 | `KimJeongDae 2 Beol` | 400 | 탈네모 실험적 제목 |

- 24 families → 37 `@font-face` rules in `src/fonts.css` (one face per weight). All are free for commercial use and served from the bundle — no Google Fonts or CDN request at runtime (`toDataURL` export must not be tainted).
- The first 13 families are subsetted woff2 (U+AC00–D7A3 + Latin + punctuation). 느좋체·엘리스 DX널리체는 OFL 이라 같은 방식으로 서브셋했고, 나머지 눈누 추가분(김정대2벌체 포함)은 "수정 금지·배포 형태 그대로" 조건이라 **배포된 파일 그대로** 넣었습니다 — sources and licences in `src/assets/fonts/LICENSE.md`.
- `nearestWeight(family, weight)` silently snaps an unsupported weight to the closest available one; `cssFont(family, weight, size)` produces the Canvas `font` string `${weight} ${size}px "${family}"`.
- An unknown `family` is not an error: it renders with the browser's fallback font, and `ensureFont` swallows the load failure. Validate families yourself against this table.

### 4.3 Ratios (`RATIO_H` in `src/layout.ts`)

| `ratio` | canvas | typical use |
| --- | --- | --- |
| `4:5` | `1080 × 1350` | Instagram feed default |
| `1:1` | `1080 × 1080` | square feed |
| `9:16` | `1080 × 1920` | Reels / Stories |

`CANVAS_W = 1080` is fixed. `RATIO_LABEL` strings (used in UI): `4:5 · 1080×1350`, `1:1 · 1080×1080`, `9:16 · 1080×1920`.

Some helpers export static constants: `CANVAS_W`, `RATIO_H`, `RATIOS` (`['4:5','1:1','9:16']`), `RATIO_LABEL`.

---

## 5. Text markup and auto-generation rules

### 5.1 `[강조]` highlight (`parseRuns` in `src/format.ts`)

```ts
parseRuns(line: string, hlOn: boolean): Run[]   // Run = { text: string; hl: boolean }
```

- Regex: `/\[([^\]\n]*)\]/g` — matches `[` + any chars except `]`/newline + `]`. No nesting, no escaping, no markdown.
- `hlOn` is `doc.useBrackets`; when false the whole line is one `hl: false` run and brackets are printed literally.
- `[]` (empty) produces no run (the empty capture is skipped, so the brackets vanish and nothing is highlighted).
- Unmatched `[` or `]` stays as literal text.
- A span cannot cross a newline; write `[첫 줄` / `둘째 줄]` as two separate spans if needed.
- Applies to **both** `title` and `body`.
- Rendered as a rounded rectangle behind the run: height `size × 1.04`, radius `size × 0.16`, horizontal padding `size × 0.14`, top at `baseline − size × 0.82`; the text inside switches to `style.accentText`, everything else uses `textColor`/`subColor`.

### 5.2 Newlines, blank lines, tabs (`layoutLines` in `src/layout.ts`)

- `\n` = hard line break. Each source line is wrapped independently; wrapping is word-based on whitespace, with character-level splitting for a single word wider than the line.
- A blank line (a line whose `trim()` is empty) becomes a **gap** of `round(fontSize × lineHeight × 0.52)` px. The gap has no runs, so **no highlight is painted there** (a deliberate fix for highlighters that smear over empty lines).
- Multiple consecutive blank lines → multiple gaps (same size each).
- `\t` is expanded to 4 spaces before layout.
- Leading/trailing whitespace of each line is not trimmed inside layout; `makeBlock` trims the whole block once. Trailing spaces are collapsed by the tokenizer.
- Colors: when a card has both title and body, the body uses `subColor`; with no title, the body uses `textColor`.

### 5.3 `charCount`

`Array.from(text.replace(/\s/g, '')).length` — whitespace-insensitive character count (emoji count as one codepoint). All the chunking limits below use this unit.

### 5.4 `generateCards(rawText, style)` — text → 3–10 cards

Signature: `generateCards(rawText: string, style: CardStyle): Card[]` (`src/autogen.ts`). It is DOM-free and can run in Node. All produced cards share the **same** style object (with `photo: null`); `style` is typically `styleFromTheme(doc.themeId)`.

Pipeline:

1. **Normalize** — `\r\n|\r` → `\n`, `3+` newlines → `2` newlines, trim. Empty text → `[]`.
2. **Paragraph blocks** — split on `\n{2,}` (`buildBlocks`). Inside a paragraph, split on `\n`:
   - all lines (≥2) are bullets → `list` block;
   - ≥ `ceil(lines × 0.6)` lines are bullets → `list` block (non-bullets kept as items);
   - otherwise → `p` block with `\n` preserved.
   - Bullet regex: `^\s*(?:[-*•·▶→]|\d{1,2}[.)]|[①-⑩])\s+`
3. **Cover** from the first block (`splitCover`):
   - `list` → first item = title, remaining items joined with `\n` = body;
   - multi-line paragraph → first line = title, rest = body;
   - one line, `charCount > 70`, more than one sentence → first sentence = title, remaining sentences = body;
   - otherwise the whole line = title, empty body.
4. **Body cards** for each later block (`bodyCards`):
   - `list` → items grouped into chunks of at most **5** items, or split when adding an item would push the projected length (`sum(chars) + 2 per item`) over **190**; each chunk = one `body` card with empty title and `\n`-joined items (bullets are rendered as plain text; the bullet glyph is stripped).
   - `p` → if it has more than one line and the first line is ≤ **34** chars, that line becomes the card's `title` (subtitle) and the remainder is chunked; otherwise the whole paragraph is chunked. Chunking uses `chunkText(rest, 165)`: sentence-aware greedy packing to ≤ **165** chars per card; a text with no sentence breakers is cut every 165 raw chars, and a single-sentence text ≤ `165 × 1.6 = 264` chars stays whole.
5. **Merge down to 10** (`mergeShortest`): while there are more than 10 cards, merge the interior card with the smallest `charCount(title)+charCount(body)` into the card **before** it (title then body, joined by `\n`).
6. **Pad up to 3** (`padToThree`): 2 cards → split the cover's lead sentence into a body card, or split the second card's sentences into a body + ending; 1 card → split its sentences into cover/body/ending. If there are not enough sentences, the card count may stay at 1 or 2 (so treat "3–10" as the normal range, not a guarantee).
7. **Assign roles by position**: index 0 → `cover`, last → `ending`, the rest → `body`. This overwrites any earlier role.

Sentence splitting (`splitSentences`): ends on `. ! ? 。 ！ ？ …` or `다. 요. 죠. 니다. 습니다.`, minimum 8 chars per sentence; a trailing fragment shorter than 12 chars is appended to the previous sentence. Total length is not capped — the layout auto-shrinks text instead (§6.3).

`SAMPLE_TEXT` is the built-in demo article used by `defaultDoc()` and the “예시 글” button.

### 5.5 `recommendLayout(card, index, total)` — text-aware layout picker

```ts
recommendLayout(card: Card, index: number, total: number): { layout: CardLayoutPreset; reason: string }
recommendLayouts(cards: Card[]): LayoutRecommendation[]
applyRecommendedLayouts(cards: Card[]): Card[]   // returns new cards with style.layout filled in
```

DOM-free (pure string work on `title`/`body`), so it runs in Node. Signals and priority:

| # | Condition | Layout | Sample reason |
| --- | --- | --- | --- |
| 1 | `role === 'cover'` or `index === 0`, `bgType === 'photo'` with `photo.src` | `top-hero` | 사진 속 피사체를 가리지 않게 제목을 위로 올리는 상단 히어로형이 좋아요 |
| 2 | `role === 'cover'` or `index === 0`, no photo, `charCount(title) ≤ 32` | `big-cover` | 첫 장은 큰 제목으로 눈을 잡는 게 저장·클릭에 유리해요 |
| 2b | cover with an empty title, or a title longer than 32 chars | `classic` | 표지 제목이 길어 기본 중앙형이 읽기 편해요 |
| 3 | `role === 'ending'` or last index, body has ≥ 4 non-empty lines | `badge-list` | 마지막 장에 챙길 항목이 여러 줄이라 리스트형이 읽기 좋아요 |
| 4 | `role === 'ending'` or last index | `quote` | 마지막 한 문장은 인용구처럼 강조하면 여운이 남아요 |
| 5 | photo background on a body card | `magazine` | 사진 배경을 살리고 글은 아래쪽에 두는 배치예요 |
| 6 | ≥ 2 bullet lines, ≥ 2 numbered lines, or ≥ 3 body lines all ≤ 30 chars | `badge-list` | 목록이 N줄이라 번호 배지로 정리하면 한눈에 들어와요 |
| 6b | a title plus ≤ 2 body lines and `charCount(body) ≤ 70` | `diagonal` | 짧은 자막 한두 줄이라 제목·본문을 대각선으로 나누면 여백이 살아나요 |
| 7 | body/title matches `vs` / `비교` / `차이` / `장단점` / `대신` / `:` / `\|` / `｜`, or `정리` / `요약` / `마무리` / `결론` / `저장해` | `split` | 비교·정리 항목이 있어 위아래로 나눠 보여주면 대비가 살아요 |
| 8 | otherwise | `classic` | 짧은 문단 한 덩어리라 기본 중앙형이 가장 안정적이에요 |

List detection regex: `^\s*(?:[-*•·▶→✓☑✔●○■]|\d{1,2}[.)]|[①-⑩]|[OX]\s)\s*` (numbering: `^\s*(?:\d{1,2}[.)]|[①-⑩])\s*`). The recommendation only reads `title`, `body`, `role`, `index`, `total` and the photo flag — it never mutates the card.

`generateCards(text, style, { autoLayout: true })` applies `applyRecommendedLayouts()` to its output (the app passes `doc.autoLayout`, default `true`). `defaultDoc()` uses it, so a fresh install shows different layouts out of the box.

---

## 6. Rendering and export pipeline

```
Doc ──layoutCard(card, doc, theme.deco, index, total)──▶ CardLayout (pure data: backgrounds, shapes, laid-out lines, chips)
CardLayout ──drawLayout(ctx, layout, scale)──▶ pixels (preview canvas and export canvas use the same call)
```

### 6.1 `layoutCard` (`src/layout.ts`)

```ts
layoutCard(card: Card, doc: Doc, deco: Deco, pageIndex: number, pageTotal: number): CardLayout
```

`CardLayout` fields: `{ w, h, deco, accent, accentText, bg, photo, rects[], ellipses[], blocks[], chips[] }`.

`style.layout ?? 'classic'` selects one of the six presets; `classic` is the code path described in 1–5 below, the other five replace steps 2–5 with their own box + block stack and may append `rects`, `chips` (§6.2).

1. `H = RATIO_H[doc.ratio]`; **content box** depends on `deco` and `style.paddingX`, with `bottomPad = round(H × 0.14)`:

   | deco | x | y | w | h |
   | --- | --- | --- | --- | --- |
   | `browser` | `36 + 54 = 90` | `30 + 56 + 46 = 132` | `900` | `H − 224` |
   | `pixel` | `paddingX + 24` | `round(H × 0.11) + 24` | `1080 − 2(paddingX+24)` | `H − y − bottomPad` |
   | `bar` | `paddingX + 30` | `round(H × 0.115)` | `1080 − 2(paddingX+30)` | `H − y − bottomPad` |
   | others (`rule`, `blob`, `none`, `frame`) | `paddingX` | `round(H × 0.11)` | `1080 − 2·paddingX` | `H − y − bottomPad` |

   For `4:5` (`H = 1350`) `bottomPad = 189`; e.g. `taptap` browser box = `x 90, y 132, w 900, h 1126`.
2. Text blocks are built title-first, body second. Title base size = `titleSize` for `cover`/`ending`, `round(bodySize × 1.52)` for `body`, then multiplied by a fit `scale`.
3. `fitTitleSize` shrinks the title by ×0.94 until it fits in ≤ 3 lines and ≤ `0.30·box.h` (body) / `0.44·box.h` (cover/ending), floor 34px, max 26 iterations.
4. `placeBlocks` shrinks **everything** by ×0.93 while total content height > `box.h` (guard 18 iterations, floor scale 0.5). If a `body` card uses < 52% of the box, it grows the text by ×1.05 steps up to ×1.34, stopping when content would exceed 88%.
5. Blocks are vertically positioned by `bias` of the leftover space (`cover` with body 0.44, `cover`/`ending` without 0.5, `body` 0.45); inter-block gap = `round(bodySize × scale × 0.78)` for cover/ending, `× 0.62` for body.
6. Ornaments (`decoShapes`): `browser` = window border + title bar + 3 dots + URL pill; `pixel` = 12px black frame + 4 corner squares; `rule` = short bar + hairline above the text box; `bar` = 8px accent bar left of the box + hairline; `blob` = two translucent ellipses + thin inner frame; `none`/`frame` = nothing.
7. Chips: watermark (`weight 500`, Pretendard) then page number (`weight 700`, Pretendard, pill uses `accent`/`accentText`). Margin from edge: `52` when `deco === 'browser'`, else `44`. `chipX`: left → `margin`, center → `w/2` (centered alignment), right → `w − margin`. `chipY` uses `h − margin − size` for `bottom-*`, `h/2 − size/2` for `mid-*`, `margin` for `top-*` (with `size = watermark.size × 1.2`).

`measureText` caches widths in a module-level `Map`; `clearMeasureCache()` empties it. Widths are measured with a hidden 8×8 canvas — **this requires a DOM**.

`safeGuide(ratio)` returns the Instagram safe-area rectangles used only by the UI overlay.

### 6.2 Layout presets (`CardLayoutPreset`, `layoutCard` dispatch)

`layoutCard()` ends in `layoutPreset(preset, ctx, pageIndex)`; every preset returns text blocks plus extra rects/chips and is drawn by the same `drawLayout()`, so **preview = export holds for all eight**. All presets work in all three ratios and reuse the `deco` content box (§6.1), so the `0.14 × H` bottom pad and Instagram safe areas are unchanged. `style.align` is honoured by `classic`/`magazine`/`quote`/`big-cover`/`top-hero`; `badge-list` and `split` are left-aligned by design, `diagonal` is left for the title and right for the body.

| `layout` | geometry (content box `frame`, height `H`) | look |
| --- | --- | --- |
| `classic` | `frame` | unchanged: title + body, vertical bias 0.44–0.5, auto shrink/grow (§6.1) |
| `magazine` | text box `y = max(frame.y, 0.55·H)`, bottom `H − 0.14·H`, width `frame.w` | text bottom-anchored in the lower third; with a photo a full-bleed scrim `0.5·H → H` (transparent → `rgba(0,0,0,.75)` for light text, `rgba(255,255,255,.75)` for dark text) is painted automatically; without a photo a 96×8 accent rule sits above the text |
| `badge-list` | pill badge at `frame.y`, text starts `badgeH + 40` below | pill = `style.accent` fill, `style.accentText` text, label `COVER` / `ENDING` / zero-padded index (`01`, `02`…), 6×N accent line left of the body; grows type ×1.06 up to 90% fill |
| `quote` | text width `0.96·frame.w` (centred) or `0.94` with 40px indent (left/right) | `“` mark above the text in `style.titleFont`, `rgba(accent, .85–.9)`; with left/right align an 8px accent vertical line runs beside the text; on photos a rounded scrim panel is drawn first |
| `split` | top block `0.42·frame.h` (full height when the card has no body), 22px gap, bottom panel fills the rest | top block = `style.accent` with `style.accentText` title; bottom panel = background mixed 7% toward black (light bg) / 10% toward white (dark bg), or a translucent veil on photos; no title → panel only, no body → accent block only |
| `big-cover` | `frame`, title capped at `0.62·frame.h` and 3 lines | title ×1.34 of `style.titleSize` shrunk until it fits; a body of ≤ 60 chars with no newline becomes a small letter-spaced kicker above the title, longer bodies go below at `0.86 × bodySize`; a 132×12 accent bar under the title; photos get a symmetric scrim band (0.2–0.82·H) |
| `top-hero` | hero box at `frame.y`, height `min(0.36·H, 0.68·frame.h)` | title ×1.06 of `titleSize` (body cards ×1.5 of `bodySize`) in the top band; a body of ≤ 48 chars with no newline becomes the kicker above the title, a longer body becomes a `0.74 × bodySize` caption at the bottom of `frame` (3 lines); on photos a scrim `0 → 0.72` covers the top band and, when a caption exists, `0 → 0.62` the bottom |
| `diagonal` | title box `0.62·frame.w × 0.4·frame.h` at `frame.y`; body box `0.54·frame.w` right-aligned, bottom-anchored at `frame.y + frame.h` | title top-left (×0.88 of `titleSize`), body right-bottom at `0.94 × bodySize` with a 64×6 accent rule 30px above it; photos get a top (`0.6 → 0`) and a bottom (`0 → 0.66`) scrim, leaving the middle — the subject — clear |

Titles are capped at 3 lines in `magazine`/`badge-list`/`split`/`big-cover`/`top-hero`/`diagonal` and 4 in `quote`, so a long cover title shrinks instead of filling the card (`fitText(..., maxLines)`).

Sizing rules per preset: each text block is first fitted with `fitTitleSize` (shrink ×0.94 until it fits the block's height budget), then the whole stack shrinks (×0.93, floor 0.52) while it exceeds its box. `badge-list` additionally grows short content so the card does not look empty. Text always starts at `box.x` (the presets set each block's `x` explicitly — `makeBlock` returns `x: 0`).

Scrims are ordinary `rects` with a new `grad` field (`RectShape.grad = { from, to, angle }`, CSS angle convention); `drawLayout` creates a `createLinearGradient` inside the rect's bbox. Presets add their rects **after** the theme's `decoShapes`, so decorations stay underneath.

### 6.2b Sub tag and 캡컷 caption presets (`subTagStyle`, `src/captions.ts`)

`layoutCard` draws one optional tag above the text, from `style.subTagStyle` (missing → `'none'`):

| `subTagStyle` | look |
| --- | --- |
| `none` | nothing is drawn |
| `tilted-hl` | 형광펜 tag: rounded box in `style.accent`, text in `style.accentText`, rotated **−4°** around the box centre (`Chip.rotate`) |
| `pill-white` | white 999-radius capsule, text `#141414` |
| `speech-bubble` | rounded bubble (`radius = size×0.9`) with a **tail** pointing down (`Chip.bg.tail`), fill = `style.accent` when the background is light, white otherwise; its text color is `accentText` / `#141414` so it always contrasts |

Tag text resolution: `style.subTagText` → `doc.watermark.text` with leading `@` stripped → `COVER` / `ENDING` / zero-padded page index.
Placement: the tag sits at the top of the content box when the text stack starts there (the layout is re-run with `frame.y += tagH + gap` so nothing overlaps), otherwise it sits just above the topmost text or chip (badge). Tag height = `size×1.14 + 2×padY` (+ tail for the bubble); `size = round(bodySize × 0.52)` (`× 0.56` for the bubble). Alignment follows `style.align`, forced left for `badge-list`/`split`/`diagonal`.

`style.bubbleBody: true` wraps the **last** text block in a bubble card (`CardLayout.bubbles[]`): padding `0.7 × block.size` horizontally and `0.62` vertically, radius capped at 46, tail at the bottom-left. The fill follows the **text color** (light text → dark bubble, dark text → white bubble), so it narrates like a chat bubble on photos or solid backgrounds. `badge-list` and `split` skip it (they already have their own panels).

`CAPTION_PRESETS` (`src/captions.ts`) is what the “🎬 캡컷 자막 스타일” buttons apply; `captionPatch(style, id)` returns only effect/color/tag fields (fonts, sizes and background are untouched), and picks light or dark text from the current background so a preset never produces white-on-white:

| id | label | sets |
| --- | --- | --- |
| `neon-outline` | 망원동 네온 아웃라인 | `outline 13 / #111111`, lime fill `#E9FF70`, white body, `shadow 10`, `subTagStyle: 'tilted-hl'` |
| `label-box` | 화이트 라벨 박스 | no outline, `shadow 14`, accent `#FF5C8A`, `subTagStyle: 'pill-white'` |
| `jeju-3d` | 제주 3D 입체 타이틀 | `outline 14 / #1B2A41`, `shadowBlur 24`, `shadowOffsetX 10`, `shadowOffsetY 15` |
| `clean` | 클린 자막 | no outline, `shadow 12`, tag off |
| `bubble` | 말풍선 자막 | `subTagStyle: 'speech-bubble'`, `bubbleBody: true`, accent `#FFD84D`, `shadow 16` |
| `neon-purple` | 보라 네온 아웃라인 | 레시피 01 — `outline 15 / #111111`, text `#D7A8FF`, accent `#C9F04B` (형광펜 태그), `subTagStyle: 'tilted-hl'` |
| `hollow-3d` | 제주 빈속 3D | 레시피 02 — `hollow: true`, `outline 12 / #FFFFFF`, `shadow 18` offset `6/10` |
| `tilt-pop` | 기울인 팝 자막 | 레시피 03·04 — `titleRotate: -8`, `outline 12 / #111111`, shadow offset `8/9` |
| `glow-soft` | 네온 글로우 | 레시피 05 — no outline, `shadowBlur 28`, offset `0/0`, shadow color follows the background |

Every preset also writes `titleRotate` / `hollow` explicitly, so pressing a preset fully resets the previous one's tilt/hollow state.

Highlight runs never get the outline stroke (`drawBlock` skips `strokeText` for `run.hl`): the accent box already provides contrast, and an outline of the same color as `accentText` made highlighted words unreadable.

### 6.3 `drawLayout` (`src/render.ts`)

```ts
drawLayout(ctx: CanvasRenderingContext2D, lay: CardLayout, scale = 1): void
renderToCanvas(lay: CardLayout, scale = 1): HTMLCanvasElement
```

Draw order (after `ctx.setTransform(scale,0,0,scale,0,0)` and `clearRect`):

1. **Background** — solid fill, or a linear gradient across the canvas diagonal extent with stops `0: from`, `0.42: from`, `0.76: mix(from,to,0.72)`, `1: to`. Angle uses the CSS convention: `dx = sin(θ)`, `dy = −cos(θ)`, so `0°` = bottom→top and `180°` = top→bottom.
2. **Photo** (if `bgType === 'photo'` and `photo` present) — cover-fit `k = max(w/iw, h/ih) × scale/100`, centered plus `offsetX/Y` percentages, optional `ctx.filter = blur(px)`, then a black overlay at `dim/100` (clamped to 0.92). If the image is not in the cache yet, a `#E7E7E7` placeholder is painted — **preload before export** (`prepareAssets`).
3. **Ellipses**, then **rounded rects** (`roundRect` with a manual fallback).
4. **Bubbles** (`CardLayout.bubbles[]`) — `drawBubbleShape()`: one `Path2D` per bubble that already contains the body **and** its tail (see §3.8b), filled, stroked, and (for `comic`/`burst`) drawn twice with a solid offset copy behind for the shadow (body speech-bubble cards, §6.2b).
5. **Text blocks** — per line, per run: highlight rect first, then `strokeText` (if outline **and the run is not a highlight**) and `fillText`, honoring `letterSpacing` char-by-char and `shadowColor/shadowBlur/shadowOffsetX/shadowOffsetY` (offsets default to `0` / `size × 0.05`).
6. **Chips** — optional alpha (clamped 0.05–1), optional rounded background (pill, optional `bg.tail` triangle), optional `rotate` (°) around the box centre, then text.
7. **Stickers** (`CardLayout.stickers[]`) — each is a `BubbleShape` (6 designs, optional tail on all four sides, §3.8b) followed by its own `TextBlock`, drawn rotated around the bubble centre. `TextBlock.rotate` and `TextBlock.hollow` (outline-only title) are honoured in step 5.

### 6.4 Fonts must be loaded before drawing

```ts
ensureFont(family: string, weight: number): Promise<void>
ensureFontsFor(pairs: Array<{ family: string; weight: number }>): Promise<void>
ensureFontsFor → document.fonts.load(`${nearestWeight} 48px "${family}"`, '가나다라마바사 ABC 0123') + document.fonts.ready
```

Canvas falls back silently if a face is not loaded, producing wrong metrics. `prepareAssets(doc)` (`src/export.ts`) loads every card's title/body font pair, plus `Pretendard 500` and `700` (watermark/page chip), then preloads every photo `src`. **Always `await prepareAssets(doc)` before reading or exporting a canvas.** The UI preview does this and sets `data-ready="true"` on the canvas when done.

### 6.5 Export (`src/export.ts`)

| Function | Result |
| --- | --- |
| `layoutFor(doc, index)` | `CardLayout` for one card using `getTheme(doc.themeId).deco` |
| `renderCardCanvas(doc, index, scale = 1)` | `HTMLCanvasElement` of `1080×H × scale` |
| `canvasToBlob(canvas)` | `Promise<Blob>` `image/png` (falls back to `toDataURL` decoding) |
| `exportCardBlob(doc, index)` | `prepareAssets` + render + PNG blob (exactly `1080×H`) |
| `exportFileName(doc, index)` | `cardnews_{ratio with ':'→'x'}_{index+1 padded to 2}.png` → `cardnews_4x5_01.png` |
| `exportAllZip(doc)` | every card rendered at scale 1, packed into one ZIP |
| `exportAllSequential(doc, onProgress?)` | downloads each PNG with 350 ms spacing |
| `buildZip(files)` | **stored (no compression)** ZIP, UTF-8 names, CRC32 — PNGs are already compressed |
| `exportSize(doc)` | `1080×H` string |
| `downloadBlob(blob, name)` / `openBlobInNewTab(blob)` | anchor download / iOS “open in new tab” fallback |

The ZIP file name is composed in `App.tsx`: `cardnews_{ratio}_{n}장.zip`. Entries inside the ZIP always use `exportFileName()`.

### 6.6 Persistence (`src/doc.ts`)

- Key: **`cardnews-studio:v1`** in `localStorage`, value `JSON.stringify(Doc)`.
- `loadDoc()` returns `null` unless parsed JSON has a non-empty `cards` array; otherwise it runs `normalizeDoc()`, which fills `style.layout: 'classic'` where missing and `autoLayout: true` when absent (no other migration).
- `saveDoc()` swallows quota errors (large photo data URLs can exceed ~5 MB), so an injected doc with big images may not persist — render it in the same page load.
- `App.tsx` autosaves with a 400 ms debounce on every `doc` change; the keyboard shortcut `⌘/Ctrl + S` exports the current card.
- Other doc helpers: `defaultDoc()` (sample cards with recommended layouts), `emptyCard(themeId, role)`, `applyTheme(doc, themeId)` (replaces every card's style with the theme style but keeps each card's `photo`, `layout`, and sets `bgType: 'photo'` when a photo exists), `normalizeDoc(doc)`, `moveCard(doc, index, delta)`, `uid()`.

---

## 7. How an automation agent can integrate

Two production-grade routes. Both assume the app is served over **http(s)** — opening `dist/index.html` via `file://` is blocked by CORS for ES modules and fonts.

### 7.1 Route A — headless browser + `localStorage` injection (no code change)

Because the whole document is a JSON blob in `localStorage`, an agent can drive the app without adding any interface.

**DOM contract (`data-testid`)** — panels only exist while their tab is active, so click the tab first:

| Selector | Element | Notes |
| --- | --- | --- |
| `[data-testid="tab-auto"]`, `tab-design`, `tab-text`, `tab-frame` | tab buttons | `panel-{tab}` is the active panel container |
| `[data-testid="paste-text"]` | textarea | raw text input for auto-generation |
| `[data-testid="generate"]` | button | runs `generateCards`; disabled when the textarea is empty |
| `[data-testid="confirm-generate"]` | button | appears only when existing cards have content (replace confirmation) |
| `[data-testid="theme-grid"]`, `[data-testid="theme-{themeId}"]` | buttons | one per `themeId`; applies `applyTheme` to all cards |
| `[data-testid="layout-{preset}"]` | buttons (text tab) | one per `CardLayoutPreset`; `data-active="true"` = current card's layout, `data-recommend="true"` = recommendation for the current card |
| `[data-testid="layout-apply-current"]`, `layout-apply-all` | buttons | apply the recommendation to the current card / to every card |
| `[data-testid="layout-reason"]`, `layout-current` | text | one-line recommendation reason / current preset label |
| `[data-testid="caption-preset-{id}"]` | buttons (text tab) | one per caption preset: `neon-outline` `label-box` `jeju-3d` `clean` `bubble` `neon-purple` `hollow-3d` `tilt-pop` `glow-soft` (§6.2b) |
| `[data-testid="subtag-current"]` | text | current sub tag style label (없음/형광펜 태그/라벨 박스/말풍선) |
| `[data-testid="subtag-input"]` | `<input type="text">` | tag text; only rendered while `subTagStyle !== 'none'` |
| `[data-testid="title-input"]`, `body-input` | textareas | current card's title/body (newlines and `[ ]` are literal input) |
| `[data-testid="title-font"]`, `body-font` | `<select>` | option value = font **family** |
| `[data-testid="photo-input"]` | hidden `<input type="file">` | usable with Playwright `setInputFiles` |
| `[data-testid="watermark-input"]` | `<input type="text">` | watermark text |
| `[data-testid="preview-canvas"]` | `<canvas width=1080 height=H>` | full-size render of the **current** card; `data-ready="true"` after assets load; `data-stickers="true"` when the card has stickers |
| `[data-testid="tab-sticker"]` | tab button | 말풍선 스티커 panel |
| `[data-testid="sticker-add"]`, `sticker-add-big`, `sticker-add-shout`, `sticker-add-dark` | buttons | append a sticker (default iMessage / large comic / cartoon shout / small black tilted) |
| `[data-testid="sticker-item-{i}"]` | buttons | select the i-th sticker of the current card |
| `[data-testid="sticker-text"]` | `<textarea>` | sticker text (`\n` allowed) |
| `[data-testid="sticker-pos-{pos}"]` | buttons | 9 position presets: `top-left` `top-center` `top-right` `mid-left` `mid-center` `mid-right` `bottom-left` `bottom-center` `bottom-right` |
| `[data-testid="sticker-style-{style}"]` | buttons | `white` `yellow` `pink` `lime` `black` `sky` `coral` `blue` `kakao` |
| `[data-testid="sticker-shape-{shape}"]` | buttons | `imessage` `comic` `handdrawn` `glass` `cloud` `burst` (§3.8b) |
| `[data-testid="sticker-tail-{tail}"]` | buttons | tail direction (§3.8) |
| `[data-testid="sticker-font"]` | `<select>` | sticker font family |
| `[data-testid="sticker-copy"]`, `sticker-delete` | buttons | duplicate / remove the selected sticker |
| `[data-testid="sticker-count"]`, `sticker-style-current`, `sticker-shape-current`, `sticker-shape-hint`, `sticker-tail-current`, `sticker-empty` | text | readouts |
| `[data-testid="card-frame"]`, `guides` | wrappers | safe-area overlay when `showGuides` |
| `[data-testid="thumbs"]`, `[data-testid="thumb-{i}"]` | buttons | thumbnail index `i` is 0-based; clicking selects the card |
| `[data-testid="thumb-add"]` | button | append an empty body card |
| `[data-testid="open-export"]` | header button | opens the export sheet (its buttons have **no** testids) |
| `[data-testid="export-current"]`, `export-zip`, `export-seq` | buttons in the `frame` panel | trigger downloads |
| `[data-testid="card-count"]`, `stage-meta`, `toast` | text | status readouts |

**Recipe 1 — inject a `Doc` and export every card as PNG**

```js
import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const BASE = 'https://borarim-design.github.io/cardnews-studio/'; // or http://127.0.0.1:4180/
const doc = { /* complete Doc JSON, see §3.7 */ };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
page.on('console', (m) => m.type() === 'error' && console.error('page error:', m.text()));

await page.goto(BASE);                                              // 1) establish the origin
await page.evaluate((d) => localStorage.setItem('cardnews-studio:v1', JSON.stringify(d)), doc); // 2) inject
await page.reload();                                                // 3) boot with the injected doc
await page.waitForSelector('[data-testid="preview-canvas"][data-ready="true"]', { timeout: 30000 });

// Full-resolution, pixel-exact captures (same renderer as export)
const { width, height } = await page.evaluate(() => {
  const c = document.querySelector('[data-testid="preview-canvas"]');
  return { width: c.width, height: c.height };                     // 1080 × 1350 for 4:5
});

for (let i = 0; i < doc.cards.length; i += 1) {
  await page.click(`[data-testid="thumb-${i}"]`);
  await page.waitForTimeout(250);                                   // fonts/images already cached; redraw is quick
  const dataUrl = await page.evaluate(() =>
    document.querySelector('[data-testid="preview-canvas"]').toDataURL('image/png'));
  await fs.writeFile(`card_${String(i + 1).padStart(2, '0')}.png`,
    Buffer.from(dataUrl.split(',')[1], 'base64'));
}
```

**Recipe 2 — one deterministic ZIP of all cards (preferred for batch jobs)**

```js
await page.click('[data-testid="tab-frame"]');
const [download] = await Promise.all([
  page.waitForEvent('download'),
  page.click('[data-testid="export-zip"]'),
]);
await download.saveAs('cardnews.zip');   // entries: cardnews_4x5_01.png, cardnews_4x5_02.png, ...
```

`export-current` (`[data-testid="export-current"]`) exports **the selected card** — select with `thumb-{i}` first and you get `cardnews_{ratio}_{NN}.png` at exactly `1080×H`. `export-seq` downloads every card one by one (350 ms apart) and is easier to miss in automation; `export-zip` is the reliable bulk path.

**Recipe 3 — text → cards, no JSON at all**

```js
await page.click('[data-testid="tab-auto"]');
await page.fill('[data-testid="paste-text"]', articleText);
await page.click('[data-testid="generate"]');
if (await page.$('[data-testid="confirm-generate"]')) await page.click('[data-testid="confirm-generate"]');
await page.click('[data-testid="tab-design"]');
await page.click('[data-testid="theme-charcoal"]');   // optional: theme everything
```

Caveats for Route A:

- The app autosaves 400 ms after each change — if you inject and *do not* reload, the old in-memory doc can overwrite your value. `page.evaluate(setItem)` → `reload()` avoids this.
- An injected doc that fails the `cards` array check is silently replaced by `defaultDoc()` (sample content); assert `[data-testid="card-count"]` after load.
- The preview canvas shows only the current card; thumbnails are 0.09-scale canvases.
- Fonts are local files: on the GitHub Pages host they load from the same origin, so no extra network egress is needed.
- Generated PNG is exactly `1080 × H` only at scale 1 (the app always uses 1). Do not pass `scale` to exports if you need the exact size.

### 7.2 Route B — reuse the modules / add a JSON import hook (code change)

What is importable where (this decides whether you need a browser):

| Module | DOM needed? | Use it for |
| --- | --- | --- |
| `src/format.ts` | no | sentence/chunk splitting, char counts — pure text |
| `src/autogen.ts` | no | `generateCards(text, style)` → `Card[]` (server-side planning OK) |
| `src/themes.ts` | no | `THEMES`, `getTheme(id)`, `styleFromTheme(id)` |
| `src/fonts.ts` | partially | data tables are pure; `ensureFont` needs `document.fonts` |
| `src/doc.ts` | partially | `defaultDoc`, `emptyCard`, `applyTheme`, `moveCard` pure; `load/saveDoc` need `localStorage` |
| `src/layout.ts` | **yes** | `measureText` uses a hidden canvas |
| `src/render.ts` | **yes** | Canvas 2D + `Image` |
| `src/export.ts` | **yes** | rendering, PNG, ZIP |

So an external agent can plan a deck in plain Node/Python terms using the §5 rules and `THEMES`, but rasterization must happen in a browser (or a `node-canvas`-style polyfill that provides `document.createElement('canvas')`, `document.fonts`, `Image`, and `canvas.toBlob`).

To add a first-class import interface, touch exactly these places:

1. **`src/doc.ts`** — next to `loadDoc`/`saveDoc`, add a normalizer, e.g.
   `export function parseDoc(raw: unknown): Doc | null` that validates `ratio ∈ RATIOS`, `cards.length ≥ 1`, each card has `id/role/title/body/style`, fills missing `watermark`/`pageNumber`/`showGuides`/`useBrackets` from `defaultDoc()`, dedupes ids, and returns `null` on failure. Keep `STORAGE_KEY` as the single source of the version tag.
2. **`src/App.tsx`** — the initial state line
   `const [doc, setDoc] = useState<Doc>(() => loadDoc() ?? defaultDoc());`
   is the single mounting point. Wrap it: `parseDoc(fromUrl()) ?? loadDoc() ?? defaultDoc()`, and add a `useEffect` that clears the query/hash after import if you do not want it re-applied on reload.
3. **URL surface (optional)** — `?doc=<base64url(JSON)>`, or the friendlier `?text=<urlencoded>&theme=<themeId>&ratio=4:5`, which calls `generateCards(text, styleFromTheme(themeId))` and builds a `Doc` around the result. `src/main.tsx` only mounts `<App/>`; no routing exists, so read `window.location.search` in `App.tsx` (or in `doc.ts` as a helper) rather than adding a router.
4. **If you add a real API route**, keep the app static: render on the client and return PNG bytes from a headless browser, or re-implement `drawLayout` in the caller. Editing `layout.ts`/`render.ts` is only needed if you change the visual contract — which would invalidate the “preview = export” guarantee in `scripts/verify-png.py`.
5. **Type safety** — `Doc`/`CardStyle` are compile-time only; there is no JSON schema file yet. If you need one, generate it from `src/types.ts` rather than hand-writing it, and keep the exhaustive `CardStyle` key list in sync (the renderer reads every key unconditionally; a missing key yields `undefined` sizes and NaN geometry).

### 7.3 Recommended shape for an external pipeline

```
content (LLM) ──▶ Doc JSON  (build cards: §3, split text: §5.4, style: §4)
              ──▶ localStorage injection (Route A)  ──▶ preview canvas / export-zip
              ──▶ PNG files (1080×1350)  ──▶ Instagram uploader
```

Keep the `Doc` as the single intermediate artifact: it is complete, portable, and re-renderable — no need to re-run text splitting once it exists, and no need to touch the UI for styling.

---

## 8. Build & verification commands

```bash
npm install          # React 19, Vite 8, TypeScript 5.9 (playwright is NOT a dependency)
npm run dev          # http://localhost:5180
npm run typecheck    # tsc -b --pretty false
npm run build        # tsc -b && vite build → dist/ (relative asset paths)
npm run preview      # serve dist/ at http://localhost:4180
npm run check:static # node scripts/check-static.mjs — reads dist/, so build first
npm run e2e          # node scripts/e2e.mjs — serves dist/ on 127.0.0.1:4180 and drives Chromium
python3 scripts/verify-png.py  # Pillow checks on tests/artifacts/ produced by e2e
CHROME_PATH=<chromium> node scripts/layout-gallery.mjs  # 눈으로 보는 용도: 테마 6종 × 레이아웃 8종 → tests/gallery/
CHROME_PATH=<chromium> node scripts/caption-gallery.mjs   # 레이아웃 8종 + 자막 프리셋 9종 + 신규 폰트 11종 + 말풍선 스티커 → tests/gallery/
CHROME_PATH=<chromium> node scripts/font-check.mjs        # 패밀리별 폭·잉크 측정(폰트가 실제로 걸렸는지)
```

- `check:static` asserts: no absolute asset refs in `dist/index.html`, referenced files exist, `type="module"` present, CSS `url()` refs are relative and exist, ≥ 8 `woff2` files (currently 24 families → 31 woff2 + 6 woff faces), and reports bundle size.
- `e2e` needs `playwright` resolvable and a Chromium binary: `npm i -D playwright && npx playwright install chromium`, then run with `CHROME_PATH=<chromium>` (optionally `PLAYWRIGHT_BROWSERS_PATH`). It writes screenshots/PNGs/ZIP to `tests/artifacts/` and checks mobile 390×844 + desktop 1440×900 layouts, zero console errors, the eight layout buttons, per-card recommendation + apply, apply-to-all (verified through `localStorage`), and writes `layout-{preset}.png` from a fixed test doc. The caption block then applies all nine presets one by one, reads the stored `style` back (outline width, shadow blur/offset, `subTagStyle`, `bubbleBody`, `subTagText`, `titleRotate`, `hollow`), proves the canvas changed, and writes `caption-neon.png`, `caption-bubble.png`, `preview-caption.png`, `export-caption.png`. The sticker block then adds a 말풍선, edits its text/color/position/tail, drags it on the preview canvas, duplicates and deletes it (all verified through `localStorage`), then cycles **all six designs** (`sticker-shape-{shape}`) checking the stored `shape`, the `sticker-shape-current` label and a changed canvas every time, proves the six renders differ from each other and survive a reload, and writes `sticker-sample.png`, `sticker-shape-{shape}.png` (6), `preview-sticker.png`, `export-sticker.png`.
- `verify-png.py` re-checks the artifacts: 1080×1350 resolution, preview canvas == exported PNG pixel-for-pixel, ZIP contains all cards, blank lines are not highlighted, and the eight layout renders are pairwise different with preset-specific pixel evidence (split accent block, empty magazine top, badge pill, bigger big-cover title, narrower centred quote text, top-heavy `top-hero`, `diagonal` ink top-left + bottom-right with an empty bottom-left), plus the caption presets (lime tilted tag band with a measurable slope, thick black title outline, white speech bubble + tail, dark body bubble) and the sticker card (yellow bubble at its preset position, sticker present in the exported PNG, preview == export).

Deployment is a manual `dist/` + `.nojekyll` push to the `gh-pages` branch. **Documentation-only changes on `main` do not need a redeploy.**

---

## 9. Invariants and gotchas

- **Preview = export.** One `CardLayout` producer and one drawer; do not fork them. Any new visual feature must go through `layoutCard` + `drawLayout`, otherwise the pixel-equality test breaks. All eight layout presets obey this: they only produce `blocks`/`rects`/`bubbles`/`chips`/`stickers`.
- **Preset text blocks must set `x`.** `makeBlock()` returns `x: 0`; `classic` sets it in `placeBlocks()`, the other presets must assign `b.x = box.x` (or the panel/centre offset) themselves, or the text drifts to the left edge.
- **New presets need a `CardLayoutPreset` entry in three places**: `types.ts` (`CARD_LAYOUTS`), `layout.ts` (`LAYOUT_PRESET_LABEL` + `layoutPreset()`), and a thumbnail rule in `styles.css` (`.lp-<preset>`) for the picker.
- **`themeId` is not styling.** `layoutCard` uses `card.style` for everything and takes only `deco` from `getTheme(doc.themeId)`. Half-filled `CardStyle` objects render as garbage (NaN geometry). Always start from `styleFromTheme()` / `baseStyle`.
- **Font fields are families** (`'Gmarket Sans'`), never keys (`'gmarket'`). Wrong strings silently fall back to a default browser font.
- **Assets before pixels.** Missing `prepareAssets` ⇒ fonts measured before load ⇒ overlapping/clipped Korean text; missing photo preload ⇒ grey placeholder in the PNG.
- **Blank lines are gaps, not highlightable lines.** For a “highlighted line break” effect, split the text into more cards instead.
- **`showGuides` never reaches the canvas** — it is a DOM overlay (`safeGuide()` rectangles) only.
- **Stickers are the last layer.** They may cover text, the watermark and the page number by design. `Card.stickers` is optional; `layoutCard` always returns `stickers: []` for old docs. Rotation is applied around the bubble centre and is **not** reflected in `bubble` coordinates, so hit-testing in `Preview.tsx` uses the axis-aligned box.
- **Scrims are per-preset, not per-theme.** `magazine`/`big-cover`/`quote` paint their own photo scrim based on `isLight(style.textColor)`; `dim` still applies underneath from the photo layer. A light text color on a photo therefore gets a dark scrim and vice versa.
- **`useBrackets: false` disables highlights globally** — set it per `Doc`, not per card.
- **Photo data URLs inflate the JSON** (re-encoded to ≤1600 px JPEG q0.9 only when the source is larger than 1600 px or 900 KB; otherwise the original data URL is stored). `saveDoc` silently drops the write when `localStorage` is full; and a doc that big should be rendered immediately rather than round-tripped through storage.
- **Card ids must be unique** — React keys and `currentId` selection rely on it. The app's id format is `c_` + 7 base36 chars.
- **`naturalWidth`-based photo math** means a broken image src silently degrades to `#E7E7E7`.
- **No i18n** — UI copy is Korean; the document itself is language-agnostic.
- **`deco: 'frame'`** is declared but unimplemented (behaves like `'none'`).

---

## 10. UI map (Korean labels → code)

| Tab (`data-testid`) | Label | Panel | Scope |
| --- | --- | --- | --- |
| `tab-auto` | ✨ 자동생성 | `AutoPanel` | paste text → generate 3–10 cards; per-card role, add/duplicate/delete/reorder |
| `tab-design` | 🎨 테마 | `ThemePanel` | apply one of 6 themes to all cards; per-card background (theme / solid / gradient / photo with scale, offsets, dim, blur) |
| `tab-text` | ✍️ 글·강조 | `TextPanel` + `LayoutPicker` | top section = 6 layout presets (`[data-testid="layout-{preset}"]`, `data-active`, `data-recommend`, `[data-testid="layout-reason"]`, `[data-testid="layout-apply-current"]`, `[data-testid="layout-apply-all"]`, auto-layout toggle); then title/body text, `[ ]` wrapping button, `useBrackets` toggle, fonts + weights, sizes, line heights, letter spacing, alignment, 4 colors, caption presets (9), sub tag + tag font, title tilt / hollow, outline, shadow |
| `tab-sticker` | 💬 말풍선 | `StickerPanel` | per-card 말풍선 스티커: add / select / text / 9 위치 프리셋 / X·Y 슬라이더 / 미세조정 / 크기 / 기울기 / 색 7 / 꼬리 9 / 글꼴·굵기 / 복사·삭제. 미리보기 캔버스에서 포인터로 끌어 옮기기도 지원(`%` 좌표) |
| `tab-frame` | 📐 비율 | `FramePanel` | ratio, safe-area guide toggle, watermark (on/text/position/size/opacity), page number (on/style/position/size), export buttons |

Header: `카드뉴스 스튜디오`, card count pill (`N장 · ratio`), `PNG 저장` button (opens `ExportSheet`, no testids inside).
Stage: current card canvas + `n/N장 · 역할 · 배치 · 1080×H` meta, thumbnail bar (drag to reorder; `title` carries role + preset), toast messages.
