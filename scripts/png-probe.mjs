/**
 * PNG 픽셀 읽기 (검증용) — crop-png.mjs 와 같은 디코더를 쓴다.
 *
 *   node scripts/png-probe.mjs <in.png> <x,y> [<x,y> ...]
 *   node scripts/png-probe.mjs <in.png> --line <x1,y1> <x2,y2> <n>
 *
 * --line 은 두 점 사이를 n 등분해 RGB 를 찍는다 (말풍선 이음매 확인용).
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

const [, , inPath, ...rest] = process.argv;

const buf = fs.readFileSync(inPath);
let pos = 8;
let width = 0;
let height = 0;
let bitDepth = 0;
let colorType = 0;
const idat = [];
while (pos < buf.length) {
  const len = buf.readUInt32BE(pos);
  const type = buf.toString('ascii', pos + 4, pos + 8);
  const data = buf.subarray(pos + 8, pos + 8 + len);
  if (type === 'IHDR') {
    width = data.readUInt32BE(0);
    height = data.readUInt32BE(4);
    bitDepth = data[8];
    colorType = data[9];
  } else if (type === 'IDAT') idat.push(data);
  else if (type === 'IEND') break;
  pos += 12 + len;
}
const ch = colorType === 6 ? 4 : 3;
if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error('8비트 RGB/RGBA 만 지원');
const raw = zlib.inflateSync(Buffer.concat(idat));
const stride = width * ch;
const px = Buffer.alloc(stride * height);
for (let y = 0; y < height; y += 1) {
  const ft = raw[y * (stride + 1)];
  const row = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
  const prev = y > 0 ? px.subarray((y - 1) * stride, y * stride) : null;
  const cur = px.subarray(y * stride, (y + 1) * stride);
  for (let i = 0; i < stride; i += 1) {
    const a = i >= ch ? cur[i - ch] : 0;
    const b = prev ? prev[i] : 0;
    const c = prev && i >= ch ? prev[i - ch] : 0;
    let v = row[i];
    if (ft === 1) v += a;
    else if (ft === 2) v += b;
    else if (ft === 3) v += (a + b) >> 1;
    else if (ft === 4) {
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
    cur[i] = v & 255;
  }
}

const at = (x, y) => {
  const i = (y * width + x) * ch;
  return `#${[px[i], px[i + 1], px[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

if (rest[0] === '--line') {
  const [ax, ay] = rest[1].split(',').map(Number);
  const [bx, by] = rest[2].split(',').map(Number);
  const n = Number(rest[3] || 20);
  const out = [];
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    const x = Math.round(ax + (bx - ax) * t);
    const y = Math.round(ay + (by - ay) * t);
    out.push(`${x},${y}=${at(x, y)}`);
  }
  console.log(out.join('\n'));
} else {
  for (const p of rest) {
    const [x, y] = p.split(',').map(Number);
    console.log(`${x},${y} = ${at(x, y)}`);
  }
}
