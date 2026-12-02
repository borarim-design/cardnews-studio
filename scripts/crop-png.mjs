/**
 * PNG 자르기 + 확대 (검증용) — 외부 라이브러리 없이 zlib 만 쓴다.
 *
 *   node scripts/crop-png.mjs <in.png> <out.png> <x> <y> <w> <h> [확대배수]
 *
 * 8비트 RGB/RGBA · 비인터레이스 PNG 만 다룬다(브라우저 캔버스 내보내기 결과물).
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

const [, , inPath, outPath, xs, ys, ws, hs, scaleS] = process.argv;
const scale = Math.max(1, Number(scaleS || 1));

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
    if (data[12] !== 0) throw new Error('interlaced PNG 은 지원하지 않습니다');
  } else if (type === 'IDAT') {
    idat.push(data);
  } else if (type === 'IEND') break;
  pos += 12 + len;
}
if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
  throw new Error(`지원하지 않는 PNG: depth=${bitDepth} color=${colorType}`);
}
const ch = colorType === 6 ? 4 : 3;
const raw = zlib.inflateSync(Buffer.concat(idat));
const stride = width * ch;
const out = Buffer.alloc(stride * height);

for (let y = 0; y < height; y += 1) {
  const ft = raw[y * (stride + 1)];
  const row = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
  const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
  const cur = out.subarray(y * stride, (y + 1) * stride);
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

const cx = Math.max(0, Math.min(width - 1, Number(xs)));
const cy = Math.max(0, Math.min(height - 1, Number(ys)));
const cw = Math.max(1, Math.min(width - cx, Number(ws)));
const chh = Math.max(1, Math.min(height - cy, Number(hs)));
const ow = cw * scale;
const oh = chh * scale;
const rows = Buffer.alloc((ow * 4 + 1) * oh);
for (let y = 0; y < oh; y += 1) {
  const sy = cy + Math.floor(y / scale);
  rows[y * (ow * 4 + 1)] = 0;
  for (let x = 0; x < ow; x += 1) {
    const sx = cx + Math.floor(x / scale);
    const si = (sy * width + sx) * ch;
    const di = y * (ow * 4 + 1) + 1 + x * 4;
    rows[di] = out[si];
    rows[di + 1] = out[si + 1];
    rows[di + 2] = out[si + 2];
    rows[di + 3] = ch === 4 ? out[si + 3] : 255;
  }
}

const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i += 1) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(ow, 0);
ihdr.writeUInt32BE(oh, 4);
ihdr[8] = 8;
ihdr[9] = 6;
fs.writeFileSync(
  outPath,
  Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]),
);
console.log(`${outPath} — ${ow}×${oh} (${inPath} ${width}×${height} 에서 ${cx},${cy} ${cw}×${chh} ×${scale})`);
