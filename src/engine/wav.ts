// WAV files of the original game: IMA ADPCM (format tag 0x11), mono, 22050 Hz, 512-byte blocks. The original
// hands them to Windows' Audio Compression Manager, whose IMA codec is the standard algorithm implemented
// here, so the samples are the same 16-bit values the original plays. Plain PCM files are read too.

export interface Pcm {
  sampleRate: number;
  channels: number;
  /** interleaved 16-bit samples */
  samples: Int16Array;
}

const INDEX_TABLE = [-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8];
const STEP_TABLE = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130,
  143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282,
  1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630,
  9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];

interface Chunks {
  fmt: DataView;
  data: Uint8Array;
  fact: DataView | null;
}

function chunks(file: Uint8Array): Chunks {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const tag = (o: number) => String.fromCharCode(file[o], file[o + 1], file[o + 2], file[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAVE file');
  let fmt: DataView | null = null;
  let data: Uint8Array | null = null;
  let fact: DataView | null = null;
  for (let o = 12; o + 8 <= file.length; ) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    const body = o + 8;
    const end = Math.min(file.length, body + size);
    if (id === 'fmt ') fmt = new DataView(file.buffer, file.byteOffset + body, end - body);
    else if (id === 'data') data = file.subarray(body, end);
    else if (id === 'fact') fact = new DataView(file.buffer, file.byteOffset + body, end - body);
    o = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAVE file without fmt or data chunk');
  return { fmt, data, fact };
}

function decodeIma(data: Uint8Array, channels: number, blockAlign: number, totalFrames: number | null): Int16Array {
  const perBlock = ((blockAlign - 4 * channels) * 8) / (4 * channels) + 1; // sample frames in a full block
  const blocks = Math.floor(data.length / blockAlign);
  const frames = blocks * perBlock;
  const out = new Int16Array(frames * channels);
  const predictor = new Int32Array(channels);
  const index = new Int32Array(channels);
  for (let b = 0; b < blocks; b++) {
    let p = b * blockAlign;
    const base = b * perBlock;
    for (let c = 0; c < channels; c++) {
      let s = data[p] | (data[p + 1] << 8);
      if (s & 0x8000) s -= 0x10000;
      predictor[c] = s;
      index[c] = Math.min(88, data[p + 2]);
      out[base * channels + c] = s;
      p += 4;
    }
    // then groups of 4 bytes (8 samples) per channel, low nibble first
    let n = 1;
    while (n < perBlock) {
      for (let c = 0; c < channels; c++) {
        for (let k = 0; k < 8; k++) {
          const byte = data[p + (k >> 1)];
          const nib = k & 1 ? byte >> 4 : byte & 15;
          const step = STEP_TABLE[index[c]];
          let diff = step >> 3;
          if (nib & 4) diff += step;
          if (nib & 2) diff += step >> 1;
          if (nib & 1) diff += step >> 2;
          let s = predictor[c] + (nib & 8 ? -diff : diff);
          if (s > 32767) s = 32767;
          else if (s < -32768) s = -32768;
          predictor[c] = s;
          let i = index[c] + INDEX_TABLE[nib];
          if (i < 0) i = 0;
          else if (i > 88) i = 88;
          index[c] = i;
          if (n + k < perBlock) out[(base + n + k) * channels + c] = s;
        }
        p += 4;
      }
      n += 8;
    }
  }
  // The length the file states (`totalFrames`, its "fact" chunk) is not used: the original's sound buffers hold
  // every decoded block in full (measured: speedup.wav states 11969 samples, its buffer has 12204).
  void totalFrames;
  return out;
}

/** Decode a WAV file (IMA ADPCM or 8 / 16-bit PCM) to 16-bit samples. */
export function decodeWav(file: Uint8Array): Pcm {
  const { fmt, data, fact } = chunks(file);
  const format = fmt.getUint16(0, true);
  const channels = fmt.getUint16(2, true);
  const sampleRate = fmt.getUint32(4, true);
  const blockAlign = fmt.getUint16(12, true);
  const bits = fmt.getUint16(14, true);
  if (format === 0x11) {
    const total = fact && fact.byteLength >= 4 ? fact.getUint32(0, true) : null;
    return { sampleRate, channels, samples: decodeIma(data, channels, blockAlign, total) };
  }
  if (format === 1 && bits === 16) {
    const n = data.length >> 1;
    const samples = new Int16Array(n);
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let i = 0; i < n; i++) samples[i] = v.getInt16(i * 2, true);
    return { sampleRate, channels, samples };
  }
  if (format === 1 && bits === 8) {
    const samples = new Int16Array(data.length);
    for (let i = 0; i < data.length; i++) samples[i] = (data[i] - 128) << 8;
    return { sampleRate, channels, samples };
  }
  throw new Error(`unsupported WAVE format ${format} (${bits} bits)`);
}
