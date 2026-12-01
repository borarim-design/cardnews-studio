export type Role = 'cover' | 'body' | 'ending';
export type Align = 'left' | 'center' | 'right';
export type Ratio = '4:5' | '1:1' | '9:16';
export type BgType = 'solid' | 'gradient' | 'photo';

/**
 * 한 장의 글 배치 방식(레이아웃 프리셋).
 * (raster 결과물인 `CardLayout` 은 `src/layout.ts` 에 있고, 이쪽은 사용자가 고르는 값이다.)
 */
export type CardLayoutPreset =
  | 'classic'
  | 'magazine'
  | 'badge-list'
  | 'quote'
  | 'split'
  | 'big-cover'
  | 'top-hero'
  | 'diagonal';
export const CARD_LAYOUTS: CardLayoutPreset[] = [
  'classic',
  'magazine',
  'badge-list',
  'quote',
  'split',
  'big-cover',
  'top-hero',
  'diagonal',
];
export const DEFAULT_LAYOUT: CardLayoutPreset = 'classic';

/**
 * 제목 위에 얹는 캡컷 자막식 서브 태그 장식.
 * - `none`: 그리지 않음 (기본값 · 옛 저장본과 호환)
 * - `tilted-hl`: 형광펜 박스를 -4° 기울여 찍은 네온 태그
 * - `pill-white`: 흰색 라운드 캡슐 라벨 (글자는 어둡게)
 */
export type SubTagStyle = 'none' | 'tilted-hl' | 'pill-white' | 'speech-bubble';
export const SUB_TAG_STYLES: SubTagStyle[] = ['none', 'tilted-hl', 'pill-white', 'speech-bubble'];
export const SUB_TAG_LABEL: Record<SubTagStyle, string> = {
  none: '없음',
  'tilted-hl': '형광펜 태그',
  'pill-white': '라벨 박스',
  'speech-bubble': '말풍선',
};

export type GridPos =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'mid-left'
  | 'mid-center'
  | 'mid-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface PhotoAdjust {
  /** data URL (없으면 배경 사진 없음) */
  src: string;
  /** 100 = 폭을 꽉 채우는 기본 크기 */
  scale: number;
  /** -50 ~ 50 (%) */
  offsetX: number;
  offsetY: number;
  /** 0 ~ 90 (어둡게) */
  dim: number;
  /** 0 ~ 12 (px, 1080 기준) */
  blur: number;
}

export interface CardStyle {
  titleFont: string;
  bodyFont: string;
  titleWeight: number;
  bodyWeight: number;
  titleSize: number;
  bodySize: number;
  titleLineHeight: number;
  bodyLineHeight: number;
  titleLetterSpacing: number;
  bodyLetterSpacing: number;
  textColor: string;
  subColor: string;
  accent: string;
  accentText: string;
  align: Align;
  outline: boolean;
  outlineColor: string;
  outlineWidth: number;
  shadow: boolean;
  shadowColor: string;
  shadowBlur: number;
  bgType: BgType;
  bgSolid: string;
  gradFrom: string;
  gradTo: string;
  gradAngle: number;
  paddingX: number;
  photo: PhotoAdjust | null;
  /** 글 배치 프리셋. 없으면(옛 저장본·직접 주입한 문서) 'classic'. */
  layout?: CardLayoutPreset;
  /** 제목 위 서브 태그 장식. 없으면 'none'. */
  subTagStyle?: SubTagStyle;
  /** 서브 태그 문구. 비면 워터마크 계정 → 역할 라벨 순으로 자동 채운다. */
  subTagText?: string;
  /** 그림자 좌우 오프셋 (px @1080). 없으면 0. */
  shadowOffsetX?: number;
  /** 그림자 위아래 오프셋 (px @1080). 없으면 글자 크기의 5%. */
  shadowOffsetY?: number;
  /** 본문 글자를 말풍선 카드로 감싸 그린다. 없으면 false. */
  bubbleBody?: boolean;
}

export interface Card {
  id: string;
  role: Role;
  title: string;
  body: string;
  style: CardStyle;
}

export interface Watermark {
  on: boolean;
  text: string;
  position: GridPos;
  size: number;
  opacity: number;
  /** null 이면 테마 색을 따른다 */
  color: string | null;
}

export interface PageNumber {
  on: boolean;
  position: GridPos;
  style: 'plain' | 'pill';
  size: number;
}

export interface Doc {
  themeId: string;
  ratio: Ratio;
  cards: Card[];
  watermark: Watermark;
  pageNumber: PageNumber;
  showGuides: boolean;
  /** 본문의 [대괄호] 구간을 강조로 해석할지 */
  useBrackets: boolean;
  /** 글을 자동으로 나눌 때 장마다 어울리는 레이아웃을 함께 골라줄지 */
  autoLayout: boolean;
}

export interface ThemeStyle extends Omit<CardStyle, 'photo'> {
  paddingX: number;
}

export type Deco = 'browser' | 'frame' | 'bar' | 'rule' | 'pixel' | 'blob' | 'none';

export interface Theme {
  id: string;
  name: string;
  tagline: string;
  deco: Deco;
  style: ThemeStyle;
  /** [배경, 글자, 포인트] */
  swatch: [string, string, string];
}
