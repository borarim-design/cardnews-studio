import type { CardStyle } from './types';
import { isLight } from './colors';

/**
 * 캡컷 자막 레시피(인스타 릴스/캐러셀 자막)를 카드뉴스 스타일로 옮긴 원클릭 프리셋.
 *
 * `captionPatch(style, id)` 는 **효과·색·서브태그만** 바꾼다(폰트·크기·배경은 그대로).
 * 글자색은 지금 배경이 밝은지 어두운지 보고 골라서, 흰 배경에 흰 글씨가 되는 일을 막는다.
 */

export type CaptionPresetId = 'neon-outline' | 'label-box' | 'jeju-3d' | 'clean' | 'bubble';

export interface CaptionPreset {
  id: CaptionPresetId;
  emoji: string;
  label: string;
  desc: string;
}

export const CAPTION_PRESETS: CaptionPreset[] = [
  {
    id: 'neon-outline',
    emoji: '🟢',
    label: '망원동 네온 아웃라인',
    desc: '두꺼운 검정 외곽선 + 네온 라임 글자, 기울인 형광펜 태그',
  },
  {
    id: 'label-box',
    emoji: '🏷️',
    label: '화이트 라벨 박스',
    desc: '상단 흰색 캡슐 라벨 + 형광펜 강조 포인트',
  },
  {
    id: 'jeju-3d',
    emoji: '🏝️',
    label: '제주 3D 입체 타이틀',
    desc: '두꺼운 외곽선 + 깊은 그림자로 글자를 띄우기',
  },
  {
    id: 'clean',
    emoji: '🤍',
    label: '클린 자막',
    desc: '외곽선 없이 은은한 그림자만, 가장 담백한 자막',
  },
  {
    id: 'bubble',
    emoji: '💬',
    label: '말풍선 자막',
    desc: '꼬리 달린 말풍선 태그 + 본문은 말풍선 카드로',
  },
];

export function captionPreset(id: CaptionPresetId): CaptionPreset {
  return CAPTION_PRESETS.find((p) => p.id === id) ?? CAPTION_PRESETS[0];
}

/** 지금 배경(사진 포함)이 밝은 편인지 — 사진은 어둡다고 보고 판단한다. */
function lightBg(st: CardStyle): boolean {
  if (st.bgType === 'photo') return false;
  if (st.bgType === 'gradient') return isLight(st.gradFrom) && isLight(st.gradTo);
  return isLight(st.bgSolid);
}

/** 프리셋이 입히는 스타일 조각 */
export function captionPatch(st: CardStyle, id: CaptionPresetId): Partial<CardStyle> {
  const light = lightBg(st);
  switch (id) {
    case 'neon-outline':
      return {
        outline: true,
        outlineColor: '#111111',
        outlineWidth: 13,
        shadow: true,
        shadowColor: '#00000066',
        shadowBlur: 10,
        shadowOffsetX: 0,
        shadowOffsetY: 3,
        textColor: '#E9FF70',
        subColor: '#FFFFFF',
        accent: '#DBFE59',
        accentText: '#141414',
        subTagStyle: 'tilted-hl',
      };
    case 'label-box':
      return {
        outline: false,
        shadow: true,
        shadowColor: '#00000055',
        shadowBlur: 14,
        shadowOffsetX: 0,
        shadowOffsetY: 2,
        textColor: light ? '#1A1A1A' : '#FFFFFF',
        subColor: light ? '#3A3A3A' : '#F2F2F2',
        accent: '#FF5C8A',
        accentText: '#FFFFFF',
        subTagStyle: 'pill-white',
      };
    case 'jeju-3d':
      return {
        outline: true,
        outlineColor: '#1B2A41',
        outlineWidth: 14,
        shadow: true,
        shadowColor: '#0B1220CC',
        shadowBlur: 24,
        shadowOffsetX: 10,
        shadowOffsetY: 15,
        textColor: '#FFFFFF',
        subColor: '#FFF6E4',
        accent: '#FFB876',
        accentText: '#3A2410',
        subTagStyle: 'none',
      };
    case 'clean':
      return {
        outline: false,
        shadow: true,
        shadowColor: light ? '#00000044' : '#00000059',
        shadowBlur: 12,
        shadowOffsetX: 0,
        shadowOffsetY: 2,
        textColor: light ? '#141414' : '#FFFFFF',
        subColor: light ? '#4A4A4A' : '#F0F0F0',
        subTagStyle: 'none',
      };
    case 'bubble':
      return {
        outline: false,
        shadow: true,
        shadowColor: light ? '#00000033' : '#00000066',
        shadowBlur: 16,
        shadowOffsetX: 0,
        shadowOffsetY: 4,
        textColor: light ? '#1A1A1A' : '#FFFFFF',
        subColor: light ? '#3A3A3A' : '#F2F2F2',
        accent: light ? '#FFD84D' : '#FFE066',
        accentText: '#1A1A1A',
        subTagStyle: 'speech-bubble',
        bubbleBody: true,
      };
    default:
      return {};
  }
}
