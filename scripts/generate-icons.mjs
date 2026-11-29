import { Buffer } from 'node:buffer';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crcVal = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter type 0
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const r = size * 0.22;

  const setPx = (x, y, red, green, blue, alpha = 255) => {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const idx = (y * size + x) * 4;
    rgba[idx] = red;
    rgba[idx + 1] = green;
    rgba[idx + 2] = blue;
    rgba[idx + 3] = alpha;
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // Rounded square background (#141820) with subtle border (#2d3544)
      const cx = Math.max(r - x, 0, x - (size - 1 - r));
      const cy = Math.max(r - y, 0, y - (size - 1 - r));
      const dist = Math.hypot(cx, cy);
      if (dist > r + 0.5) {
        setPx(x, y, 0, 0, 0, 0);
        continue;
      }
      if (dist > r - Math.max(1, size * 0.06)) {
        setPx(x, y, 45, 53, 68, 255);
      } else {
        setPx(x, y, 20, 24, 32, 255);
      }

      // Draw crisp geometric "S" / saddle curve in #4f8cff
      const nx = x / size;
      const ny = y / size;
      const inTopBar = ny >= 0.24 && ny <= 0.36 && nx >= 0.26 && nx <= 0.74;
      const inMidBar = ny >= 0.44 && ny <= 0.56 && nx >= 0.26 && nx <= 0.74;
      const inBotBar = ny >= 0.64 && ny <= 0.76 && nx >= 0.26 && nx <= 0.74;
      const inUpperLeft = ny >= 0.24 && ny <= 0.56 && nx >= 0.26 && nx <= 0.40;
      const inLowerRight = ny >= 0.44 && ny <= 0.76 && nx >= 0.60 && nx <= 0.74;

      if (inTopBar || inMidBar || inBotBar || inUpperLeft || inLowerRight) {
        setPx(x, y, 79, 140, 255, 255);
      }
    }
  }

  return encodePng(size, size, rgba);
}

const iconsDir = path.join(process.cwd(), 'icons');
await fs.mkdir(iconsDir, { recursive: true });

for (const size of [16, 48, 128]) {
  const png = renderIcon(size);
  await fs.writeFile(path.join(iconsDir, `icon${size}.png`), png);
}

console.log('Generated icons/icon16.png, icon48.png, icon128.png');
