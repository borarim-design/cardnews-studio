/**
 * PNG 여러 장을 한 장으로 붙이기 (검증용) — 같은 영역을 잘라 세로로 쌓는다.
 *
 *   node scripts/montage.mjs <out.png> <x> <y> <w> <h> <scale> <in1.png> <in2.png> ...
 *
 * 8비트 RGB/RGBA · 비인터레이스 PNG 만 다룬다.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

const [, , outPath, xs, ys, ws, hs, scaleS, ...inputs] = process.argv;
const crop = { x: Number(xs), y: Number(ys), w: Number(ws), h: Number(hs) };
const scale = Math.max(1, Number(scaleS || 1));

function decode(file) {
  const buf = fs.readFileSync(file);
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
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error(`지원하지 않는 PNG: ${file}`);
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
  return { width, height, ch, px };
}

const tiles = inputs.map(decode);
const cw = crop.w * scale;
const chh = crop.h * scale;
const gap = 10;
const cols = 2;
const rows = Math.ceil(tiles.length / cols);
const ow = cols * cw + (cols + 1) * gap;
const oh = rows * chh + (rows + 1) * gap;
const out = Buffer.alloc(ow * oh * 4);
for (let i = 0; i < out.length; i += 4) {
  out[i] = 245;
  out[i + 1] = 245;
  out[i + 2] = 243;
  out[i + 3] = 255;
}

tiles.forEach((t, idx) => {
  const col = idx % cols;
  const row = Math.floor(idx / cols);
  const ox = gap + col * (cw + gap);
  const oy = gap + row * (chh + gap);
  for (let y = 0; y < chh; y += 1) {
    const sy = Math.min(t.height - 1, crop.y + Math.floor(y / scale));
    for (let x = 0; x < cw; x += 1) {
      const sx = Math.min(t.width - 1, crop.x + Math.floor(x / scale));
      const si = (sy * t.width + sx) * t.ch;
      const di = ((oy + y) * ow + ox + x) * 4;
      out[di] = t.px[si];
      out[di + 1] = t.px[si + 1];
      out[di + 2] = t.px[si + 2];
      out[di + 3] = 255;
    }
  }
});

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
const rowsBuf = Buffer.alloc((ow * 4 + 1) * oh);
for (let y = 0; y < oh; y += 1) {
  rowsBuf[y * (ow * 4 + 1)] = 0;
  out.copy(rowsBuf, y * (ow * 4 + 1) + 1, y * ow * 4, (y + 1) * ow * 4);
}
fs.writeFileSync(
  outPath,
  Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(rowsBuf, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]),
);
console.log(`${outPath} — ${ow}×${oh} (${tiles.length}컷)`);
