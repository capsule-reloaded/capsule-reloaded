// A small PNG reader for the game's pictures (8 bits per sample; greyscale, RGB, palette or RGBA; not
// interlaced), so that every browser gives exactly the bytes in the file: no colour management, no alpha
// premultiplication, the same pixels the tests see in Node.

import type { PictureData } from '../game/app.ts';

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function decodePng(file: Uint8Array): Promise<PictureData> {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (v.getUint32(0) !== 0x89504e47 || v.getUint32(4) !== 0x0d0a1a0a) throw new Error('not a PNG file');
  let width = 0;
  let height = 0;
  let colourType = 0;
  let palette: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  for (let o = 8; o + 8 <= file.length; ) {
    const len = v.getUint32(o);
    const type = String.fromCharCode(file[o + 4], file[o + 5], file[o + 6], file[o + 7]);
    const body = file.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      width = v.getUint32(o + 8);
      height = v.getUint32(o + 12);
      colourType = body[9];
      if (body[8] !== 8 || body[12] !== 0) throw new Error('unsupported PNG (needs 8 bits per sample, not interlaced)');
    } else if (type === 'PLTE') palette = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  const channels = colourType === 0 ? 1 : colourType === 2 ? 3 : colourType === 3 ? 1 : colourType === 4 ? 2 : 4;
  let total = 0;
  for (const c of idat) total += c.length;
  const packed = new Uint8Array(total);
  let p = 0;
  for (const c of idat) {
    packed.set(c, p);
    p += c.length;
  }
  const raw = await inflate(packed);
  const stride = width * channels;
  const rgba = new Uint8Array(width * height * 4);
  let prev = new Uint8Array(stride);
  let cur = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    const filter = raw[start];
    for (let i = 0; i < stride; i++) {
      const x = raw[start + 1 + i];
      const a = i >= channels ? cur[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let val: number;
      if (filter === 0) val = x;
      else if (filter === 1) val = x + a;
      else if (filter === 2) val = x + b;
      else if (filter === 3) val = x + ((a + b) >> 1);
      else {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        val = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      cur[i] = val & 0xff;
    }
    const out = y * width * 4;
    for (let x = 0; x < width; x++) {
      const o = out + x * 4;
      if (colourType === 0) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = cur[x];
      } else if (colourType === 2) {
        rgba[o] = cur[x * 3];
        rgba[o + 1] = cur[x * 3 + 1];
        rgba[o + 2] = cur[x * 3 + 2];
      } else if (colourType === 3) {
        const k = cur[x] * 3;
        rgba[o] = palette ? palette[k] : 0;
        rgba[o + 1] = palette ? palette[k + 1] : 0;
        rgba[o + 2] = palette ? palette[k + 2] : 0;
      } else if (colourType === 4) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = cur[x * 2];
      } else {
        rgba[o] = cur[x * 4];
        rgba[o + 1] = cur[x * 4 + 1];
        rgba[o + 2] = cur[x * 4 + 2];
      }
      rgba[o + 3] = 255;
    }
    const t = prev;
    prev = cur;
    cur = t;
  }
  return { width, height, rgba };
}
