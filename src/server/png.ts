import { crc32, deflateSync } from 'node:zlib';
/** The smallest PNG writer that is still a good one: opaque colour, with the row filter that suits smooth pictures. */
export function png(width: number, height: number, rgba: Uint8Array): Buffer {
  const line = width * 3 + 1, raw = Buffer.alloc(line * height); for (let y = 0; y < height; y++) { raw[y * line] = 4; for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) { const at = (y * width + x) * 4 + c, a = x ? rgba[at - 4] : 0, b = y ? rgba[at - width * 4] : 0, d = x && y ? rgba[at - width * 4 - 4] : 0, p = a + b - d, pa = Math.abs(p - a), pb = Math.abs(p - b), pd = Math.abs(p - d); raw[y * line + 1 + x * 3 + c] = rgba[at] - (pa <= pb && pa <= pd ? a : pb <= pd ? b : d); } }
  const chunk = (type: string, data: Buffer) => { const h = Buffer.from(type, 'latin1'), out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); h.copy(out, 4); data.copy(out, 8); out.writeUInt32BE(crc32(data, crc32(h)) >>> 0, 8 + data.length); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
