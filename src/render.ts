import type { BubbleShape, CardLayout, Chip, RectShape, StickerDraw, TextBlock } from './layout';
import { measureText } from './layout';
import { cssFont } from './fonts';
import { getImage } from './images';
import { isLight, mix, withAlpha } from './colors';

type Ctx = CanvasRenderingContext2D;

function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rr);
    return;
  }
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function fillRectShape(ctx: Ctx, s: RectShape) {
  ctx.save();
  roundRectPath(ctx, s.x, s.y, s.w, s.h, s.r);
  if (s.grad) {
    const theta = (s.grad.angle * Math.PI) / 180;
    const dx = Math.sin(theta);
    const dy = -Math.cos(theta);
    const half = (Math.abs(dx) * s.w + Math.abs(dy) * s.h) / 2;
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    const g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
    g.addColorStop(0, s.grad.from);
    g.addColorStop(1, s.grad.to);
    ctx.fillStyle = g;
    ctx.fill();
  } else if (s.fill) {
    ctx.fillStyle = s.fill;
    ctx.fill();
  }
  if (s.stroke) {
    ctx.strokeStyle = s.stroke;
    ctx.lineWidth = s.lw ?? 2;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * ── 말풍선 모양 ──────────────────────────────────────────────────────────────
 * 6가지 디자인을 모두 **몸통+꼬리가 하나로 이어진 단일 Path**로 그린다.
 * 따로 그리면 몸통 테두리와 꼬리 테두리가 겹쳐 경계선이 보이기 때문이다.
 * (사용자 지적: "두번째는 그 도형 테두리가 보임")
 */

interface BubbleFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  /** 꼬리 밑변 시작점(변을 따라) / 밑변 폭 / 길이 */
  tb: number;
  tw: number;
  len: number;
  tail: boolean;
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 같은 말풍선은 늘 같은 흔들림으로 그려지게 하는 결정적 난수 (0~1) */
function wobble(seed: number, i: number): number {
  const s = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * 꼬리는 항상 '아래 변'에 달린 것으로 그린다.
 * 위/왼쪽/오른쪽 꼬리는 캔버스를 뒤집거나 돌려서 같은 코드를 재사용한다.
 */
function bubbleFrame(ctx: Ctx, s: BubbleShape): BubbleFrame {
  const side = s.tail?.side ?? 'bottom';
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  if (side === 'top') {
    ctx.translate(0, cy * 2);
    ctx.scale(1, -1);
  } else if (side === 'left' || side === 'right') {
    ctx.translate(cx, cy);
    ctx.rotate(side === 'left' ? Math.PI / 2 : -Math.PI / 2);
    ctx.translate(-cx, -cy);
  }
  const swapped = side === 'left' || side === 'right';
  const f: BubbleFrame = {
    x: swapped ? cx - s.h / 2 : s.x,
    y: swapped ? cy - s.w / 2 : s.y,
    w: swapped ? s.h : s.w,
    h: swapped ? s.w : s.h,
    r: s.r,
    tb: 0,
    tw: 0,
    len: 0,
    tail: !!s.tail,
  };
  if (s.tail) {
    f.tw = Math.max(10, Math.min(f.w * 0.62, s.tail.w));
    f.len = Math.max(8, s.tail.h);
    f.tb = clampNum(s.tail.x, 0, Math.max(0, f.w - f.tw));
  }
  return f;
}

/** 둥근 사각형 + 꼬리 = 한 개의 외곽선 */
function bubbleBodyPath(f: BubbleFrame, radius: number, tail: 'soft' | 'blade' | 'none'): Path2D {
  const p = new Path2D();
  const { x, y, w, h } = f;
  const b = y + h;
  const tw = Math.min(f.tw, w * 0.62);
  let r = Math.max(0, Math.min(radius, h / 2, w / 2));
  let t0 = x + f.tb;
  if (f.tail && tail !== 'none') {
    // 꼬리 밑변이 코너 곡선에 걸치면 되돌아가는 구간이 생겨 테두리가 겹쳐 보인다.
    // 둥글이를 줄여 **평평한 변**을 확보하고 그 안에 밑변을 둡다.
    r = Math.min(r, Math.max(6, (w - tw) / 2));
    const flat0 = x + r;
    const flat1 = x + w - r;
    t0 = clampNum(t0, flat0, Math.max(flat0, flat1 - tw));
  }
  const t1 = t0 + tw;
  const len = f.len;
  // 원호 대신 3차 베지어 모서리 — 꼬리와 만나는 지점에서 접선이 짧아도 모양이 깨지지 않는다
  const k = r * 0.5523;

  p.moveTo(x + r, y);
  p.lineTo(x + w - r, y);
  if (r > 0) p.bezierCurveTo(x + w - r + k, y, x + w, y + r - k, x + w, y + r);
  p.lineTo(x + w, b - r);
  if (r > 0) p.bezierCurveTo(x + w, b - r + k, x + w - r + k, b, x + w - r, b);
  if (f.tail && tail !== 'none') {
    p.lineTo(Math.min(x + w - r, t1), b);
    if (tail === 'soft') {
      // iMessage·카톡 꼬리 — 오른쪽에서 시작해 왼쪽 아래로 부드럽게 빠져나간다
      p.bezierCurveTo(t1 - f.tw * 0.1, b + len * 0.44, t0 + f.tw * 0.5, b + len * 0.9, t0 + f.tw * 0.04, b + len);
      p.bezierCurveTo(t0 + f.tw * 0.18, b + len * 0.6, t0 + f.tw * 0.3, b + len * 0.3, t0, b);
    } else {
      // 예능·웹툰 칼날 꼬리 — 왼쪽으로 살짝 눕는다
      p.quadraticCurveTo(t1 - f.tw * 0.24, b + len * 0.6, t0 - f.tw * 0.08, b + len);
      p.lineTo(t0, b);
    }
  } else {
    p.lineTo(x + r, b);
  }
  if (r > 0) p.bezierCurveTo(x + r - k, b, x, b - r + k, x, b - r);
  p.lineTo(x, y + r);
  if (r > 0) p.bezierCurveTo(x, y + r - k, x + r - k, y, x + r, y);
  p.closePath();
  return p;
}

interface PeriPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/** 둥근 사각형 둘레를 같은 간격의 점 + 바깥 법선으로 훑는다 (시계방향, 왼쪽 위부터) */
function roundRectPerimeter(f: BubbleFrame, radius: number, count: number): PeriPoint[] {
  const { x, y, w, h } = f;
  const b = y + h;
  const r = Math.max(0, Math.min(radius, h / 2, w / 2));
  const segs: Array<{ len: number; at: (u: number) => PeriPoint }> = [];
  const arc = (cx: number, cy: number, a0: number, a1: number) => ({
    len: Math.abs(a1 - a0) * r,
    at: (u: number): PeriPoint => {
      const a = a0 + (a1 - a0) * u;
      return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, nx: Math.cos(a), ny: Math.sin(a) };
    },
  });
  const line = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => ({
    len: Math.hypot(x1 - x0, y1 - y0),
    at: (u: number): PeriPoint => ({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u, nx, ny }),
  });
  if (r > 0.5) {
    segs.push(line(x + r, y, x + w - r, y, 0, -1));
    segs.push(arc(x + w - r, y + r, -Math.PI / 2, 0));
    segs.push(line(x + w, y + r, x + w, b - r, 1, 0));
    segs.push(arc(x + w - r, b - r, 0, Math.PI / 2));
    segs.push(line(x + w - r, b, x + r, b, 0, 1));
    segs.push(arc(x + r, b - r, Math.PI / 2, Math.PI));
    segs.push(line(x, b - r, x, y + r, -1, 0));
    segs.push(arc(x + r, y + r, Math.PI, Math.PI * 1.5));
  } else {
    segs.push(line(x, y, x + w, y, 0, -1));
    segs.push(line(x + w, y, x + w, b, 1, 0));
    segs.push(line(x + w, b, x, b, 0, 1));
    segs.push(line(x, b, x, y, -1, 0));
  }
  const total = segs.reduce((n, sg) => n + sg.len, 0) || 1;
  const out: PeriPoint[] = [];
  for (let i = 0; i < count; i += 1) {
    let t = (i / count) * total;
    let seg = segs[0];
    for (const sg of segs) {
      if (t <= sg.len || sg === segs[segs.length - 1]) {
        seg = sg;
        break;
      }
      t -= sg.len;
    }
    out.push(seg.at(seg.len > 0 ? Math.min(1, t / seg.len) : 0));
  }
  return out;
}

/** 점들을 지나는 부드러운 닫힌 곡선 (손그림 외곽선) */
function smoothClosedPath(p: Path2D, pts: Array<{ x: number; y: number }>): void {
  if (pts.length < 3) return;
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const last = pts[pts.length - 1];
  const start = mid(last, pts[0]);
  p.moveTo(start.x, start.y);
  for (let i = 0; i < pts.length; i += 1) {
    const cur = pts[i];
    const next = pts[(i + 1) % pts.length];
    const m = mid(cur, next);
    p.quadraticCurveTo(cur.x, cur.y, m.x, m.y);
  }
  p.closePath();
}

/** ③ 손그림 — 불규칙하게 흔들리는 외곽선 + 손그림 꼬리 */
function handDrawnPath(f: BubbleFrame, seed: number): Path2D {
  const amp = clampNum(f.h * 0.018, 1, 3.2);
  const per = 2 * (f.w + f.h);
  const count = Math.max(26, Math.round(per / Math.max(12, Math.min(20, f.h * 0.16))));
  const base = roundRectPerimeter(f, Math.min(f.r, f.h * 0.42), count);
  const pts = base.map((pt, i) => {
    const k = (wobble(seed, i) - 0.5) * 2 * amp;
    return { x: pt.x + pt.nx * k, y: pt.y + pt.ny * k };
  });
  let outline = pts;
  if (f.tail) {
    // 꼬리 자리를 비우고 손그림 꼬리 세 점을 끼운다
    const b = f.y + f.h;
    const t0 = f.x + f.tb;
    const t1 = t0 + f.tw;
    const kept: Array<{ x: number; y: number }> = [];
    let done = false;
    for (let i = 0; i < pts.length; i += 1) {
      const pt = pts[i];
      const onBottom = base[i].y > b - 1.5 && base[i].ny > 0.8;
      if (onBottom && base[i].x > t0 - 1 && base[i].x < t1 + 1) {
        if (!done) {
          kept.push({ x: t1 + (wobble(seed, 91) - 0.5) * amp * 2, y: b });
          kept.push({ x: t0 + f.tw * 0.2, y: b + f.len * (0.92 + wobble(seed, 92) * 0.16) });
          kept.push({ x: t0, y: b });
          done = true;
        }
        continue;
      }
      kept.push(pt);
    }
    if (!done) {
      kept.push({ x: t1, y: b });
      kept.push({ x: t0 + f.tw * 0.2, y: b + f.len });
      kept.push({ x: t0, y: b });
    }
    outline = kept;
  }
  const p = new Path2D();
  smoothClosedPath(p, outline);
  return p;
}

/** ⑤ 만화 생각 구름 — 몸통 둘레에 몽글몽글한 로브 */
function cloudPath(f: BubbleFrame): Path2D {
  const per = 2 * (f.w + f.h);
  // 로브 수는 짧은 변 기준 — 꼬리 방향(회전)이 바뀌어도 같은 몽글이가 나온다
  const count = Math.max(9, Math.min(20, Math.round(per / (Math.min(f.w, f.h) * 0.9))));
  const pts = roundRectPerimeter(f, Math.min(Math.min(f.w, f.h) / 2, Math.min(f.w, f.h) * 0.3), count);
  const bump = clampNum(Math.min(f.w, f.h) * 0.3, 5, 34);
  const p = new Path2D();
  const midOut = (a: PeriPoint, bb: PeriPoint) => {
    const mx = (a.x + bb.x) / 2;
    const my = (a.y + bb.y) / 2;
    let nx = a.nx + bb.nx;
    let ny = a.ny + bb.ny;
    const d = Math.hypot(nx, ny) || 1;
    nx /= d;
    ny /= d;
    return { x: mx + nx * bump, y: my + ny * bump };
  };
  p.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b2 = pts[(i + 1) % pts.length];
    const c = midOut(a, b2);
    p.quadraticCurveTo(c.x, c.y, b2.x, b2.y);
  }
  p.closePath();
  return p;
}

/**
 * ⑥ 만화 외침 — 각도 순서로 만드는 별 모양 버스트 + 꼬리.
 * 점을 각도 순으로만 배열해 스스로 교차하지 않는다(교차하면 그림자가 비집고 나와 선처럼 보인다).
 */
function burstPath(f: BubbleFrame): Path2D {
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const rx = f.w / 2;
  const ry = f.h / 2;
  const spike = clampNum(Math.min(f.w, f.h) * 0.24, 5, 28);
  const spikes = Math.max(7, Math.min(16, Math.round((rx + ry) / (spike * 1.7))));
  const exp = 6; // 슈퍼타원 지수 — 클수록 모서리까지 덮는 네모에 가깝다(글자가 밖으로 안 나가게)
  const baseAt = (theta: number) => {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return {
      x: cx + rx * Math.sign(c) * Math.abs(c) ** (2 / exp),
      y: cy + ry * Math.sign(s) * Math.abs(s) ** (2 / exp),
    };
  };
  const tau = Math.PI * 2;
  const norm = (theta: number) => (((theta + Math.PI / 2) % tau) + tau) % tau;

  interface BPoint {
    t: number;
    x: number;
    y: number;
  }
  let pts: BPoint[] = [];
  const total = spikes * 2;
  for (let i = 0; i < total; i += 1) {
    const theta = -Math.PI / 2 + (i / total) * tau;
    const p = baseAt(theta);
    let x = p.x;
    let y = p.y;
    if (i % 2 === 1) {
      const dx = p.x - cx;
      const dy = p.y - cy;
      const d = Math.hypot(dx, dy) || 1;
      x = p.x + (dx / d) * spike;
      y = p.y + (dy / d) * spike;
    }
    pts.push({ t: norm(theta), x, y });
  }

  if (f.tail) {
    const b = f.y + f.h;
    const t0 = f.x + f.tb;
    const t1 = t0 + f.tw;
    const a0 = norm(Math.atan2(b - cy, t0 - cx));
    const a1 = norm(Math.atan2(b - cy, t1 - cx));
    const lo = Math.min(a0, a1);
    const hi = Math.max(a0, a1);
    // 꼬리 밑변 구간의 별 점은 버리고 꼬리 세 점을 끼운다
    pts = pts.filter((p) => p.t < lo - 0.001 || p.t > hi + 0.001);
    pts.push({ t: lo, x: t1, y: b });
    pts.push({ t: (lo + hi) / 2, x: t0 + f.tw * 0.2, y: b + f.len });
    pts.push({ t: hi, x: t0, y: b });
    pts.sort((p, q) => p.t - q.t);
  }

  const p = new Path2D();
  if (!pts.length) return p;
  p.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) p.lineTo(pts[i].x, pts[i].y);
  p.closePath();
  return p;
}

/**
 * 말풍선 하나를 그린다 — 미리보기와 PNG 내보내기가 같은 이 함수를 쓴다.
 * 바탕 → (모양별) 테두리 → 그림자 순서로 한 패스에서 처리한다.
 */
function drawBubbleShape(ctx: Ctx, s: BubbleShape) {
  const kind = s.variant ?? 'imessage';
  const fill = s.fill ?? '#FFFFFF';
  const light = isLight(fill);
  ctx.save();
  const f = bubbleFrame(ctx, s);
  const unit = Math.min(f.w, f.h);

  if (kind === 'comic') {
    const path = bubbleBodyPath(f, f.r, 'blade');
    const off = clampNum(unit * 0.055, 3, 11);
    // 솔리드 오프셋 그림자도 같은 통 패스 → 몸통과 꼬리 사이에 선이 생길 수 없다
    ctx.save();
    ctx.translate(off, off * 0.92);
    ctx.fillStyle = light ? 'rgba(17,15,20,0.92)' : 'rgba(0,0,0,0.62)';
    ctx.fill(path);
    ctx.restore();
    ctx.fillStyle = fill;
    ctx.fill(path);
    ctx.lineJoin = 'round';
    ctx.lineWidth = clampNum(unit * 0.075, 2.5, 9);
    ctx.strokeStyle = light ? '#141414' : 'rgba(255,255,255,0.92)';
    ctx.stroke(path);
  } else if (kind === 'handdrawn') {
    const path = handDrawnPath(f, s.seed ?? 1);
    const ink = light ? 'rgba(52,40,32,0.8)' : 'rgba(255,250,242,0.9)';
    ctx.fillStyle = fill;
    ctx.fill(path);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = clampNum(unit * 0.035, 1.6, 4.2);
    ctx.strokeStyle = ink;
    ctx.stroke(path);
    // 이중 펜선 — 살짝 비껴 한 번 더
    ctx.save();
    ctx.translate(clampNum(unit * 0.014, 0.8, 2.4), clampNum(unit * 0.01, 0.6, 1.8));
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = clampNum(unit * 0.02, 1, 2.6);
    ctx.stroke(path);
    ctx.restore();
  } else if (kind === 'glass') {
    const path = bubbleBodyPath(f, f.r, 'soft');
    const g = ctx.createLinearGradient(f.x, f.y, f.x, f.y + f.h);
    g.addColorStop(0, withAlpha(fill, light ? 0.46 : 0.5));
    g.addColorStop(1, withAlpha(fill, light ? 0.14 : 0.24));
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = clampNum(unit * 0.34, 10, 40);
    ctx.shadowOffsetY = clampNum(unit * 0.1, 3, 12);
    ctx.fillStyle = g;
    ctx.fill(path);
    ctx.restore();
    ctx.lineWidth = clampNum(unit * 0.022, 1.5, 3);
    ctx.strokeStyle = 'rgba(255,255,255,0.62)';
    ctx.stroke(path);
  } else if (kind === 'cloud') {
    const path = cloudPath(f);
    const ink = light ? 'rgba(30,26,34,0.62)' : 'rgba(255,255,255,0.78)';
    // 생각 구름 꼬리 — 점점 작아지는 원 3개. 몸통보다 **먼저** 그려서 겹친 자리에 경계선이 남지 않게 한다
    if (f.tail) {
      const b = f.y + f.h;
      const cxx = f.x + f.tb + f.tw / 2;
      const r1 = Math.max(5, f.tw * 0.58);
      const dirs: Array<[number, number, number]> = [
        [cxx, b + r1 * 0.5, r1],
        [cxx - f.tw * 0.5, b + f.len * 0.72, r1 * 0.64],
        [cxx - f.tw * 0.95, b + f.len * 1.08, r1 * 0.38],
      ];
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.16)';
      ctx.shadowBlur = clampNum(unit * 0.16, 6, 22);
      ctx.shadowOffsetY = clampNum(unit * 0.05, 2, 8);
      for (const [ex, ey, er] of dirs) {
        const cp = new Path2D();
        cp.ellipse(ex, ey, er, er, 0, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill(cp);
        ctx.strokeStyle = ink;
        ctx.lineWidth = clampNum(unit * 0.03, 1.5, 3.6);
        ctx.stroke(cp);
      }
      ctx.restore();
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.16)';
    ctx.shadowBlur = clampNum(unit * 0.16, 6, 22);
    ctx.shadowOffsetY = clampNum(unit * 0.05, 2, 8);
    ctx.fillStyle = fill;
    ctx.fill(path);
    ctx.restore();
    ctx.lineJoin = 'round';
    ctx.lineWidth = clampNum(unit * 0.036, 1.8, 4.5);
    ctx.strokeStyle = ink;
    ctx.stroke(path);
  } else if (kind === 'burst') {
    const path = burstPath(f);
    const off = clampNum(unit * 0.03, 2, 6);
    ctx.save();
    ctx.translate(off, off);
    ctx.fillStyle = light ? 'rgba(20,17,26,0.3)' : 'rgba(0,0,0,0.35)';
    ctx.fill(path);
    ctx.restore();
    ctx.fillStyle = fill;
    ctx.fill(path);
    ctx.lineJoin = 'round';
    ctx.lineWidth = clampNum(unit * 0.03, 2, 5);
    ctx.strokeStyle = light ? '#141414' : 'rgba(255,255,255,0.88)';
    ctx.stroke(path);
  } else {
    const path = bubbleBodyPath(f, f.r, 'soft');
    ctx.save();
    ctx.shadowColor = 'rgba(12,18,30,0.22)';
    ctx.shadowBlur = clampNum(unit * 0.26, 8, 34);
    ctx.shadowOffsetY = clampNum(unit * 0.07, 2, 10);
    ctx.fillStyle = fill;
    ctx.fill(path);
    ctx.restore();
    ctx.lineWidth = clampNum(unit * 0.016, 1.2, 2.4);
    ctx.strokeStyle = s.stroke ?? (light ? 'rgba(20,20,20,0.1)' : 'rgba(255,255,255,0.2)');
    ctx.stroke(path);
  }
  ctx.restore();
}

function drawBackground(ctx: Ctx, lay: CardLayout) {
  const { w, h } = lay;
  if (lay.bg.type === 'gradient') {
    const theta = (lay.bg.angle * Math.PI) / 180;
    const dx = Math.sin(theta);
    const dy = -Math.cos(theta);
    const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
    g.addColorStop(0, lay.bg.from);
    g.addColorStop(0.42, lay.bg.from);
    g.addColorStop(0.76, mix(lay.bg.from, lay.bg.to, 0.72));
    g.addColorStop(1, lay.bg.to);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = lay.bg.solid;
  }
  ctx.fillRect(0, 0, w, h);

  if (lay.photo) {
    const img = getImage(lay.photo.src);
    if (img) {
      const k = Math.max(w / img.naturalWidth, h / img.naturalHeight) * (lay.photo.scale / 100);
      const dw = img.naturalWidth * k;
      const dh = img.naturalHeight * k;
      const x = (w - dw) / 2 + (lay.photo.offsetX / 100) * w;
      const y = (h - dh) / 2 + (lay.photo.offsetY / 100) * h;
      ctx.save();
      if (lay.photo.blur > 0 && 'filter' in ctx) {
        ctx.filter = `blur(${lay.photo.blur}px)`;
      }
      ctx.drawImage(img, x, y, dw, dh);
      ctx.restore();
      if (lay.photo.dim > 0) {
        ctx.fillStyle = `rgba(0,0,0,${Math.min(0.92, lay.photo.dim / 100)})`;
        ctx.fillRect(0, 0, w, h);
      }
    } else {
      ctx.fillStyle = '#E7E7E7';
      ctx.fillRect(0, 0, w, h);
    }
  }
}

function drawBlock(ctx: Ctx, block: TextBlock, accent: string, accentText: string) {
  const font = cssFont(block.family, block.weight, block.size);
  const baselineOffset = block.size * 0.79;
  const padX = block.size * 0.14;

  ctx.save();
  // 블록 전체 기울기(캡컷 레시피 03·04) — 덩어리 중심을 축으로 돌린다
  if (block.rotate) {
    const rcx = block.x + block.maxW / 2;
    const rcy = block.top + block.height / 2;
    ctx.translate(rcx, rcy);
    ctx.rotate((block.rotate * Math.PI) / 180);
    ctx.translate(-rcx, -rcy);
  }

  for (const line of block.lines) {
    if (line.blank) continue;
    const baseline = block.top + line.y + (line.h - block.size) / 2 + baselineOffset;
    for (const run of line.runs) {
      if (run.hl) {
        ctx.save();
        ctx.fillStyle = accent;
        const rTop = baseline - block.size * 0.82;
        roundRectPath(ctx, block.x + run.x - padX, rTop, run.w + padX * 2, block.size * 1.04, block.size * 0.16);
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      ctx.font = font;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      if (block.shadow) {
        ctx.shadowColor = block.shadow.color;
        ctx.shadowBlur = block.shadow.blur;
        ctx.shadowOffsetX = block.shadow.offsetX ?? 0;
        ctx.shadowOffsetY = block.shadow.offsetY ?? block.size * 0.05;
      }
      const color = run.hl ? accentText : block.color;
      // 형광펜으로 칠한 구간은 바탕이 이미 있으니 외곽선을 그리지 않는다(글자가 묻히는 걸 막음)
      const strokeOn = block.stroke && !run.hl;
      // 속이 빈 글자: 외곽선만 그리고 채우기는 건너뛴다(외곽선이 없으면 그냥 채운다)
      const fillOn = !block.hollow || !block.stroke || run.hl;
      if (strokeOn) {
        ctx.strokeStyle = block.stroke!.color;
        ctx.lineWidth = block.stroke!.width;
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
      }
      if (Math.abs(block.ls) < 0.01) {
        if (strokeOn) ctx.strokeText(run.text, block.x + run.x, baseline);
        if (fillOn) {
          ctx.fillStyle = color;
          ctx.fillText(run.text, block.x + run.x, baseline);
        }
      } else {
        let x = block.x + run.x;
        for (const ch of run.text) {
          if (strokeOn) ctx.strokeText(ch, x, baseline);
          if (fillOn) {
            ctx.fillStyle = color;
            ctx.fillText(ch, x, baseline);
          }
          x += measureText(ch, font, 0) + block.ls;
        }
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawChip(ctx: Ctx, chip: Chip) {
  const font = cssFont(chip.family, chip.weight, chip.size);
  ctx.save();
  if (chip.opacity !== undefined) ctx.globalAlpha = Math.max(0.05, Math.min(1, chip.opacity));
  const w = measureText(chip.text, font, 0);
  const top = chip.y;
  const bg = chip.bg;
  // 태그 박스 중심을 축으로 회전시킨다(기울인 형광펜 태그)
  if (chip.rotate) {
    const cx = chip.x + (chip.align === 'left' ? w / 2 : chip.align === 'center' ? 0 : -w / 2);
    const cy = top + chip.size * 0.57;
    ctx.translate(cx, cy);
    ctx.rotate((chip.rotate * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  if (bg) {
    const bx = chip.align === 'left' ? chip.x - bg.padX : chip.align === 'center' ? chip.x - w / 2 - bg.padX : chip.x - w - bg.padX;
    const by = top - bg.padY;
    const bw = w + bg.padX * 2;
    const bh = chip.size * 1.14 + bg.padY * 2;
    ctx.save();
    ctx.fillStyle = bg.color;
    roundRectPath(ctx, bx, by, bw, bh, bg.radius);
    ctx.fill();
    if (bg.tail) {
      const tx = bg.tail.side === 'left' ? bx + bw * 0.16 : bg.tail.side === 'right' ? bx + bw * 0.68 : bx + bw / 2 - bw * 0.09;
      ctx.beginPath();
      ctx.moveTo(tx, by + bh - 2);
      ctx.lineTo(tx + bw * 0.18 + 6, by + bh - 2);
      ctx.lineTo(tx + (bw * 0.18 + 6) * 0.28, by + bh + bg.tail.h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = chip.color;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = chip.align === 'center' ? 'center' : chip.align === 'right' ? 'right' : 'left';
  ctx.fillText(chip.text, chip.x, top + chip.size * 0.82);
  ctx.restore();
  ctx.restore();
}

function drawSticker(ctx: Ctx, s: StickerDraw, accent: string, accentText: string) {
  ctx.save();
  if (s.rotate) {
    ctx.translate(s.cx, s.cy);
    ctx.rotate((s.rotate * Math.PI) / 180);
    ctx.translate(-s.cx, -s.cy);
  }
  drawBubbleShape(ctx, s.bubble);
  drawBlock(ctx, s.text, accent, accentText);
  ctx.restore();
}

export function drawLayout(ctx: Ctx, lay: CardLayout, scale = 1) {
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, lay.w, lay.h);
  drawBackground(ctx, lay);

  for (const e of lay.ellipses) {
    ctx.save();
    ctx.fillStyle = e.fill;
    ctx.beginPath();
    ctx.ellipse(e.x, e.y, e.rx, e.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const s of lay.rects) fillRectShape(ctx, s);
  for (const b of lay.bubbles) drawBubbleShape(ctx, b);
  for (const b of lay.blocks) drawBlock(ctx, b, lay.accent, lay.accentText);
  for (const c of lay.chips) drawChip(ctx, c);
  // 말풍선 스티커는 맨 위 — 붙인 스티커처럼 글자·장식을 덮는다
  for (const s of lay.stickers ?? []) drawSticker(ctx, s, lay.accent, lay.accentText);
  ctx.restore();
}

export function renderToCanvas(lay: CardLayout, scale = 1): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(lay.w * scale);
  canvas.height = Math.round(lay.h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context 를 만들 수 없습니다');
  drawLayout(ctx, lay, scale);
  return canvas;
}
