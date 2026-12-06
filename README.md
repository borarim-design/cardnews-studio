# 카드뉴스 스튜디오 (Cardnews Studio)

글만 붙여넣으면 인스타 카드뉴스 캐러셀이 한 벌로 완성되는 **정적 웹앱**입니다.
React + TypeScript + Vite 로 만들었고, 서버 없이 브라우저에서만 동작합니다.
(경쟁 서비스 '네몽'의 유료 기능들을 기본으로 제공하는 것을 목표로 한 1차 버전입니다.)

- 라이브: https://borarim-design.github.io/cardnews-studio/
- 저장소: https://github.com/borarim-design/cardnews-studio

## 🤖 AI 자동화 에이전트용 안내

카드뉴스를 자동으로 기획·생성·렌더링하는 외부 AI 에이전트를 위해, 코드에서 추출한 **기계용 기술 명세**를 [`AGENTS.md`](AGENTS.md)에 두었습니다. 타입·상수·분할 규칙·렌더링 파이프라인·연동 방법이 전부 실제 코드 값과 함께 정리되어 있습니다.

| 알아둘 것 | 요약 |
| --- | --- |
| 실행 형태 | 서버·API·인증 없는 정적 SPA. 상태는 브라우저 `localStorage['cardnews-studio:v1']` 의 `Doc` JSON 하나 |
| 문서 스키마 | `Doc { themeId, ratio, cards[], watermark, pageNumber, showGuides, useBrackets, autoLayout }` / `Card { id, role, title, body, style, stickers[] }` / `CardStyle`(폰트·크기·색·배경·사진 + `layout` 등 전체 필드 필수) / `BubbleSticker`(말풍선 스티커) |
| ID·프리셋 | 테마 6종(`taptap` `charcoal` `editorial` `retro` `wedding` `handwriting`) · 폰트 24종(패밀리명 기준, 웨이트 표 포함) · 비율 `4:5`=1080×1350, `1:1`=1080×1080, `9:16`=1080×1920 |
| 텍스트 문법 | `[단어]` = 형광펜 강조(`useBrackets`), `\n` = 강제 줄바꿈, 빈 줄 = 여백(형광펜 안 칠해짐) |
| 자동 분할 | `generateCards(text, style, { autoLayout })` → 문단·불릿·문장 단위로 3~10장, 첫 장 표지 / 마지막 장 엔딩 (+ 장마다 어울리는 글 배치 추천) |
| 글 배치 | `CardLayoutPreset` 8종(`classic` `magazine` `badge-list` `quote` `split` `big-cover` `top-hero` `diagonal`) + `recommendLayout(card, index, total)` 자동 추천 |
| 캡컷 자막 | `CAPTION_PRESETS` 9종(네온 아웃라인 · 화이트 라벨 박스 · 제주 3D · 클린 · 말풍선 · 보라 네온 · 제주 빈속 3D · 기울인 팝 · 네온 글로우) + 서브 태그 4택(없음/형광펜/라벨/말풍선) + 본문 말풍선 카드 (`src/captions.ts`) |
| 말풍선 스티커 | `Card.stickers: BubbleSticker[]` — 글자·위치(%·9개 프리셋)·크기·색 9종·**디자인 6종**·꼬리 9방향·기울기. 미리보기에서 손가락으로 끌어 옮길 수 있고, PNG 내보내기에도 그대로 들어간다 |
| 렌더링 | `layoutCard()` → `layoutFor()`/`prepareAssets()` → `drawLayout()` — 미리보기와 PNG 가 같은 함수·같은 1080 기준 좌표 |
| 연동 경로 A | 헤드리스 브라우저(Playwright): `localStorage` 에 `Doc` 주입 → 새로고침 → `[data-testid="preview-canvas"]` 추출 또는 `[data-testid="export-zip"]` 다운로드 (코드 수정 불필요) |
| 연동 경로 B | 모듈 재사용/JSON Import: `autogen.ts`·`layout.ts`·`render.ts` 재사용, URL query·JSON import 를 추가할 때 건드릴 파일(`doc.ts`, `App.tsx`) 명시 |
| 검증 | `npm run typecheck` · `npm run build` · `npm run check:static`(빌드 후) · `npm run e2e` · `node scripts/copy-check.mjs`(이미지 복사) · `python3 scripts/verify-png.py` |

> 에이전트에게 넘길 때는 `AGENTS.md` 하나만 주면 됩니다. 사람이 읽는 사용법은 아래에 이어집니다.

## 무엇이 되나

| 기능 | 내용 |
| --- | --- |
| 한 벌 자동 생성 | 긴 글·블로그 초안·메모를 붙여넣고 **✨ 카드뉴스 한 벌 만들기** → 첫 문단은 표지, 문단·불릿은 본문 카드, 마지막은 엔딩 카드로 3~10장 자동 분할 |
| 카드 편집 | 빈 장 추가, 복제, 삭제, ↑↓ 이동, 썸네일 드래그로 순서 변경, 장별 역할(표지/본문/엔딩) 변경 |
| 글 배치 8종 + 자동 추천 | 기본 중앙형 · 하단 매거진형 · 배지 리스트형 · 인용구 강조형 · 상하 분할형 · 빅타이틀 표지형 · 상단 히어로형 · 대각선 자막형. 장의 역할·사진 유무·글 모양을 보고 어울리는 배치를 8종 중에서 추천해 주고, 한 장에 적용하거나 전체 장에 한 번에 적용 (사진 속 피사체를 살리는 상단 히어로형·대각선 자막형 포함) |
| 🎬 캡컷 자막 스타일 9종 | 망원동 네온 아웃라인(굵은 검정 외곽선 + 네온 글자 + 기울인 형광펜 태그) · 화이트 라벨 박스(흰 캡슐 태그 + 컬러 형광펜) · 제주 3D 입체 타이틀(두꺼운 외곽선 + 깊은 그림자) · 클린 자막 · 💬 말풍선 자막(꼬리 달린 말풍선 태그 + 본문 말풍선 카드) · 보라 네온 아웃라인(레시피 01) · 제주 빈속 3D(속을 비운 글자, 레시피 02) · 기울인 팝 자막(레시피 03·04) · 네온 글로우(레시피 05). 버튼 한 번에 효과·색·태그가 입혀지고, 배경이 밝으면 글자색을 알아서 어둡게 잡는다 |
| 💬 말풍선 스티커 | 카드 위에 원하는 만큼 붙이는 꼬리 달린 말풍선. **디자인 6종**(아이메시지 캡슐 · 만화 팝 아웃라인 · 손그림 다이어리 · 글래스 반투명 · 만화 생각 구름 · 만화 외침)에 글자·크기·색(화이트/옐로우/핑크/라임/블랙/스카이/코랄/아이 블루/카톡 옐로우)·꼬리 방향 9가지·기울기를 바꾸고, 9개 위치 프리셋 + 가로·세로 슬라이더로 옮기며, 미리보기에서 **손가락으로 직접 끌어** 옮길 수도 있다. 몸통과 꼬리를 한 패스로 그려 테두리가 겹치지 않고, 미리보기와 PNG 내보내기가 같은 그림 |
| 테마 6종 원클릭 | 라임 탭탭 매거진 · 다크 차콜 · 미니멀 에디토리얼 · 레트로 픽셀 · 파스텔 웨딩 · 손글씨 다이어리. 한 번 누르면 전 장의 배경·폰트·색이 동기화되고, 장별 커스텀도 가능 |
| 무료 폰트 24종 | 프리텐다드, 지마켓산스, 페이퍼로지, 카페24 써라운드, 도현체, 갈무리11, 나눔명조, 주아체, 검은고딕, 나눔손글씨 펜, 마루부리, 개구체, 베이글팻원 + **넥슨 Lv.2 고딕, 부크크 고딕, 학교안심 별자리, 제주명조, 완주누리체, 이랜드 초이스체, 한겨레결체, 조선굴림체** + **느좋체, 엘리스 DX널리체, 김정대2벌체** (모두 상업적 사용 가능 · 배포본 그대로 번들) |
| 배경 | 단색 / 그라데이션(각도) / **사진 업로드**(확대·위치·어둡기·흐림) |
| 텍스트 | `[단어]` 형광펜 강조(선택 구간 버튼), 외곽선, 그림자, 자간, 줄간격, 정렬, 제목/본문 폰트·굵기·크기 분리 |
| 빈 줄 처리 | **줄 단위 렌더링** — 줄바꿈한 빈 줄에는 형광펜이 칠해지지 않습니다 (네몽 리뷰 불만 해결) |
| 캐러셀 자동 요소 | `@계정` 워터마크, `1/N` 페이지 번호(숫자만/알약 배지) 토글 + 9개 위치 선택 |
| 비율·안전영역 | 4:5(1080×1350) · 1:1(1080×1080) · 9:16(1080×1920) + 인스타 안전영역 가이드 오버레이(내보내기에는 미포함) |
| 내보내기 | 현재 장 PNG(정확히 1080×H), 전체 ZIP, 전체 개별 PNG(순차) — 모두 `document.fonts` 로딩 후 Canvas 렌더링 |
| 📋 이미지 복사 | 현재 장을 PNG 로 그려 클립보드에 바로 복사 — 네이버 블로그 편집기에 ⌘V/Ctrl+V 로 붙이면 **대표 이미지**로 잡힌다. 상단바·비율 패널·내보내기 시트에 버튼, 미지원/권한 거부 시 PNG 저장 폴백 안내 |
| 자동 저장 | localStorage 에 작업 내용을 자동 저장 |

## 화면

- **모바일(390×844)**: 상단 카드 미리보기 → 가로 썸네일 바 → 5개 탭(`✨ 자동생성` / `🎨 테마` / `✍️ 글·강조` / `💬 말풍선` / `📐 비율`) → 스크롤 패널 (`글·강조` 탭 맨 위에 글 배치 8종 선택·추천 + 캡컷 자막 스타일 9종, `말풍선` 탭에 스티커 추가·편집)
- **데스크톱(900px~)**: 좌측 편집 패널 + 우측 대형 미리보기 + 하단 썸네일 바

## 미리보기와 결과물이 같은 픽셀인 이유

`src/layout.ts` 가 카드 1장을 1080 기준 좌표의 그리기 목록(배경·장식·줄·런·워터마크)으로 계산하고,
`src/render.ts` 의 `drawLayout()` 하나가 그 목록을 Canvas 에 그립니다.
화면 미리보기와 PNG 내보내기가 같은 함수·같은 좌표계를 쓰므로 **미리보기 = 결과물**이 보장됩니다
(E2E 에서 픽셀 단위로 비교해 확인합니다).

## 개발

```bash
npm install
npm run dev        # http://localhost:5180
npm run typecheck  # tsc -b
npm run build      # dist/ 생성
npm run preview    # 빌드 결과 미리보기 (http://localhost:4180)
```

### file:// 로 열면 안 됩니다

빌드 결과물은 ES 모듈이라 브라우저가 `file://` 에서 스크립트/폰트 로딩을 막습니다(CORS).
`npm run preview` 나 GitHub Pages 처럼 **http(s) 로 서빙**해서 열어야 합니다.
(E2E 에서도 로컬 HTTP 서버로 dist 를 서빙해 검증합니다.)

## 테스트

```bash
# 1) 정적 검사 — 하위 경로 배포 안전성(절대 경로/누락 자산/폰트 개수)
npm run check:static

# 2) 실제 Chromium E2E (모바일 390×844 + 데스크톱 1440×900)
#    playwright 는 저장소 의존성에 넣지 않았습니다.
npm i -D playwright && npx playwright install chromium
CHROME_PATH=<chromium 경로> npm run e2e

# 2-1) 이미지 복사 전용 검증 — 클립보드에 실제 1080×H PNG 가 들어가는지까지 확인
CHROME_PATH=<chromium 경로> node scripts/copy-check.mjs                 # 로컬 dist
CHROME_PATH=<chromium 경로> LIVE_URL=https://borarim-design.github.io/cardnews-studio/ OUT_DIR=browser/cardnews-live node scripts/copy-check.mjs

# 3) PNG 픽셀 검증 (해상도, 미리보기=내보내기, ZIP 내용, 빈 줄 형광펜, 레이아웃 8종, 자막 프리셋)
python3 scripts/verify-png.py

# 4) 눈으로 보는 용도: 테마 6종 × 레이아웃 8종 + 사진 배경 → tests/gallery/
CHROME_PATH=<chromium 경로> node scripts/layout-gallery.mjs
CHROME_PATH=<chromium 경로> node scripts/caption-gallery.mjs   # 자막 프리셋·신규 폰트까지

# 5) 말풍선 디자인 6종을 한 장에 붙여 보기 → tests/artifacts/bubble-shapes.png
CHROME_PATH=<chromium 경로> node scripts/bubble-gallery.mjs

# 6) 내보낸 PNG 를 잘라 확대하거나 픽셀을 찍어 보기 (외부 라이브러리 불필요)
node scripts/crop-png.mjs in.png out.png 300 600 480 160 3
node scripts/png-probe.mjs in.png --line 340,560 340,800 24
node scripts/montage.mjs out.png 280 560 560 230 1 a.png b.png c.png
```

E2E 가 확인하는 것: 위 기능 표의 자동 생성/카드 조작/테마 전환/비율/가이드/사진 배경/텍스트 편집/PNG·ZIP 다운로드,
레이아웃 8종 선택·추천 배지·장별/전체 추천 적용, 캡컷 자막 프리셋 9종(저장된 스타일 값까지 확인), 말풍선 스티커 추가·편집·드래그·삭제·**디자인 6종 전환**과 PNG 반영, 모바일 5개 영역 비겹침·가로 스크롤 없음, 데스크톱 2단 레이아웃, 콘솔 에러 0.
스크린샷과 결과는 `tests/artifacts/` 에 남습니다.

## 배포 (GitHub Pages)

`vite.config.ts` 의 `base: './'` 덕분에 `https://<user>.github.io/cardnews-studio/` 하위 경로에서 그대로 동작합니다.

```bash
npm run build
# dist/ 내용물 + .nojekyll 을 gh-pages 브랜치 루트로 푸시
```

`.github/workflows/` 없이 `gh-pages` 브랜치를 직접 밀어 배포합니다(워크플로 권한 제한 회피).

## 폰트 라이선스

모든 폰트는 상업적 사용이 가능한 무료 글꼴입니다. 웹에서 받아 쓰지 않고 `woff2`/`woff` 로 번들에 담았기 때문에
캔버스 PNG 내보내기에서 CORS 로 깨지지 않습니다(처음 13종은 한글 음절 전체로 서브셋, 눈누에서 받은 8종은
수정 금지 약관이 있어 원본 그대로). 원본·라이선스는 [`src/assets/fonts/LICENSE.md`](src/assets/fonts/LICENSE.md) 참고.

## 구조

```
src/
  App.tsx                화면 셸 · 상태 · 내보내기 오케스트레이션
  types.ts               카드/문서/테마 타입
  themes.ts              테마 6종(배경·폰트·색·장식)
  fonts.ts               폰트 목록(24종), 로딩 보장(ensureFont), Canvas 폰트 문자열
  captions.ts            캡컷 자막 프리셋 9종(네온·라벨·3D·클린·말풍선·보라·빈속·기울임·글로우)의 스타일 패치
  autogen.ts             글 → 카드 분할(문단/불릿/문장, 3~10장)
  format.ts              [강조] 파싱, 문장/청크 나누기
  layout.ts              카드 → 그리기 목록(줄바꿈·정렬·자동 크기·워터마크·장식·레이아웃 8종·서브태그·말풍선·스티커)
  render.ts              그리기 목록 → Canvas
  export.ts              PNG/ZIP 생성, 다운로드, iOS 폴백
  images.ts              사진 업로드/축소/캐시
  doc.ts                 기본 문서, 테마 일괄 적용, localStorage
  components/            Preview · Thumbs · ExportSheet · panels/*
```
