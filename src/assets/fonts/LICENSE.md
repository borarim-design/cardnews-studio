# 폰트 라이선스와 출처

이 폴더의 폰트는 모두 **무료로 사용할 수 있고 상업적 이용도 허용되는** 글꼴입니다.
서브셋한 13종은 원본의 파생물이므로 아래 라이선스가 그대로 적용됩니다.

## 처음 들어 있던 13종 (서브셋 woff2)

한글 음절 전체(U+AC00–D7A3) + 자모 + ASCII + 주요 문장부호로 **서브셋**한 파일입니다.

| 파일 | 원본 | 라이선스 | 받은 곳 |
| --- | --- | --- | --- |
| `pretendard-{400,700,800}.woff2` | Pretendard 1.3.9 | SIL Open Font License 1.1 | https://github.com/orioncactus/pretendard |
| `gmarket-{500,700}.woff2` | G마켓 산스 (Gmarket Sans) | 지마켓 산스 무료 사용 라이선스(상업적 사용 허용) | https://corp.gmarket.com/fonts/ · 눈누 배포본 |
| `blackhan-400.woff2` | Black Han Sans | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/blackhansans |
| `nanummyeongjo-{400,700}.woff2` | Nanum Myeongjo | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/nanummyeongjo |
| `maruburi-400.woff2` | MaruBuri (마루부리) | SIL Open Font License 1.1 | https://hangeul.naver.com/font |
| `nanumpen-400.woff2` | Nanum Pen Script (나눔손글씨 펜) | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/nanumpenscript |
| `gaegu-{400,700}.woff2` | Gaegu (개구) | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/gaegu |
| `jua-400.woff2` | Jua (주아) | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/jua |
| `galmuri11-400.woff2` | Galmuri 11 (갈무리 11) | SIL Open Font License 1.1 | https://github.com/quiple/galmuri |
| `cafe24surround-400.woff2` | 카페24 써라운드 (Cafe24 Ssurround) | 카페24 무료 배포 라이선스(상업적 사용 허용) | https://noonnu.cc/font_page/669 |
| `paperlogy-800.woff2` | Paperlogy 8ExtraBold | SIL Open Font License 1.1 | https://noonnu.cc/font_page/1456 |
| `dohyeon-400.woff2` | 배민 도현체 (Do Hyeon) | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/dohyeon |
| `bagel-400.woff2` | Bagel Fat One (베이글팻원) | SIL Open Font License 1.1 | https://github.com/google/fonts/tree/main/ofl/bagelfatone |

## 눈누(noonnu.cc)에서 추가한 8종 (2026-12-01)

눈누가 공개한 **상업적 사용 가능** 무료 폰트를 눈누의 CDN(jsDelivr)에서 직접 받아
`src/assets/fonts/` 에 로컬로 담았습니다. (웹에서 받아 쓰지 않아야 캔버스 `toDataURL` PNG 내보내기에서 CORS 로 깨지지 않습니다.)
약관이 "임의로 수정·편집 금지" 또는 "배포된 형태 그대로"인 폰트가 있어 **서브셋하지 않고 배포된 파일 그대로** 넣었습니다.

| 파일 | 폰트 | 라이선스(눈누 '라이선스 본문' 기준) | 받은 곳 |
| --- | --- | --- | --- |
| `nexonlv2-{400,700}.woff` | 넥슨 Lv.2 고딕 | 넥슨 무료 배포 — 개인·기업 무료, 상업적 사용 가능, **임의 수정·편집 금지** | https://noonnu.cc/font_page/435 · `projectnoonnu/noonfonts_20-04@2.1` |
| `bookkgothic-{300,700}.woff2` | 부크크 고딕 | 부크크 무료 배포 — 상업적 사용 가능, **임의 수정·편집 금지** | https://noonnu.cc/font_page/1082 · `projectnoonnu/noonfonts_2302@1.0` |
| `byeoljari-{300,700}.woff2` | 학교안심 별자리 | SIL Open Font License 1.1 | https://noonnu.cc/font_page/1473 · `projectnoonnu/2408-5@1.0` |
| `jejumyeongjo-400.woff2` | 제주명조 | 제주전용서체 — 매체 제한 없이 무료, 유료 양도·판매만 금지 | https://noonnu.cc/font_page/50 · `Project-Noonnu/2611021659@webfont-50` |
| `wanjunuri-400.woff2` | 완주누리체 | 공공누리 제1유형 — 출처 표시 의무, 상업적 이용·2차적 저작물 가능 | https://noonnu.cc/font_page/1158 · `projectnoonnu/noonfonts_2307-1@1.1` |
| `elandchoice-{300,500,700}.woff` | 이랜드 초이스체 | 이랜드 리테일 무료 배포 — 수정·재배포 가능(상업적 사용 가능) | https://noonnu.cc/font_page/502 · `projectnoonnu/noonfonts-20-12@1.0` |
| `hankyoreh-400.woff2` | 한겨레결체 | 한겨레신문사·태시스템 — 무료 배포, **수정·판매 금지**, 출판물에는 출처 표시 | https://noonnu.cc/font_page/24 · `korean-webfonts/1/corps/hani/Hankc` |
| `chosungulim-400.woff` | 조선굴림체 | 조선일보 전용서체 — 무료 배포, **수정·판매 금지**, 배포된 형태 그대로 | https://noonnu.cc/font_page/415 · `projectnoonnu/noonfonts_20-04@1.0` |

- 전문은 위 눈누 페이지의 "라이선스 본문"에서 확인할 수 있습니다.
- 재배포 시에는 위 표의 출처 표기를 함께 남겨 주세요. (완주누리체·한겨레결체는 출처 표시가 의무/조건입니다.)

## SIL Open Font License 1.1 요약
- 자유롭게 사용·복제·수정·재배포할 수 있습니다(상업적 사용 포함).
- 수정한 폰트를 재배포할 때는 **OFL 1.1 라이선스를 함께 포함**해야 하며, 폰트 자체를 단독으로 판매할 수는 없습니다.
- 전체 라이선스 전문: https://scripts.sil.org/OFL

## G마켓 산스
- 지마켓(현 SSG)이 무료로 배포하는 글꼴로, 상업적 사용이 허용됩니다.
- 재배포 시 출처를 밝히는 것을 권장합니다.

문의: 폰트별 원본 저장소의 라이선스 문서를 참고하세요.
