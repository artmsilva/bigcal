import { crc32, deflateSync } from 'node:zlib';

/** Encodes RGBA pixels as a greyscale PNG with 1, 2 or 4 bits per pixel, the forms e-ink panels take. */
export function encodeGray(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, bits: 1 | 2 | 4): Buffer {
  const levels = (1 << bits) - 1;
  const stride = Math.ceil((w * bits) / 8);
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (stride + 1) + 1;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const grey = (rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114) / 255;
      const at = x * bits;
      raw[row + (at >> 3)] |= Math.round(grey * levels) << (8 - bits - (at & 7));
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = bits;
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}
