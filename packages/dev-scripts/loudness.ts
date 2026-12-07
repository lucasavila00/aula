// Loudness of mono audio, as EBU R128 measures it (ITU-R BS.1770-4): the K-weighting filter,
// blocks of 400 ms every 100 ms, an absolute gate at -70 LUFS and a relative gate 10 LU under
// the mean. The filter coefficients come from the analog prototype, so they hold at any sample
// rate (libebur128 does the same). The music-level test measures the bed with it.

/** A biquad filter: `b` and `a` with `a[0] = 1`. */
interface Biquad {
  b: [number, number, number];
  a: [number, number];
}

/** The two K-weighting stages at `rate` samples a second: a high shelf, then a high-pass. */
function kWeighting(rate: number): Biquad[] {
  const shelf = (): Biquad => {
    const db = 3.999843853973347;
    const q = 0.7071752369554196;
    const k = Math.tan((Math.PI * 1681.974450955533) / rate);
    const vh = 10 ** (db / 20);
    const vb = vh ** 0.4996667741545416;
    const a0 = 1 + k / q + k * k;
    return {
      b: [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0],
      a: [(2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0],
    };
  };
  const highPass = (): Biquad => {
    const q = 0.5003270373238773;
    const k = Math.tan((Math.PI * 38.13547087602444) / rate);
    const a0 = 1 + k / q + k * k;
    return { b: [1, -2, 1], a: [(2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0] };
  };
  return [shelf(), highPass()];
}

/** `samples` through `filter`. */
function run(samples: Float32Array, { b, a }: Biquad): Float64Array {
  const out = new Float64Array(samples.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  samples.forEach((x, n) => {
    const y = b[0] * x + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
    out[n] = y;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  });
  return out;
}

/** The loudness of a block of mean square `z`, in LUFS. */
const lufs = (z: number): number => -0.691 + 10 * Math.log10(z);

/** The mean of `z`. */
const mean = (z: number[]): number => z.reduce((sum, x) => sum + x, 0) / z.length;

/** The integrated loudness of mono `samples` at `rate`, in LUFS. */
export function loudness(samples: Float32Array, rate: number): number {
  const [shelf, highPass] = kWeighting(rate);
  if (!shelf || !highPass) throw new Error("no filter");
  const weighted = run(Float32Array.from(run(samples, shelf)), highPass);
  const block = Math.round(0.4 * rate);
  const step = Math.round(0.1 * rate);
  const powers: number[] = [];
  for (let start = 0; start + block <= weighted.length; start += step) {
    let sum = 0;
    for (let n = start; n < start + block; n++) sum += (weighted[n] ?? 0) ** 2;
    powers.push(sum / block);
  }
  const loud = powers.filter((z) => lufs(z) > -70);
  if (loud.length === 0) return -Infinity;
  const gate = lufs(mean(loud)) - 10;
  return lufs(mean(loud.filter((z) => lufs(z) > gate)));
}

/** The true peak of mono `samples` in dBTP (ITU-R BS.1770-4, Annex 2): the largest absolute value
 * after 4× oversampling. The interpolation filter is a windowed sinc (Blackman) of 32 samples on
 * each side. */
export function truePeak(samples: Float32Array): number {
  const side = 32;
  const phases = [1, 2, 3].map((p) => {
    const taps: number[] = [];
    for (let k = -side + 1; k <= side; k++) {
      // The value at n + p/4 from the samples n + k.
      const x = k - p / 4;
      const sinc = Math.sin(Math.PI * x) / (Math.PI * x);
      const w = (x + side) / (2 * side);
      taps.push(sinc * (0.42 - 0.5 * Math.cos(2 * Math.PI * w) + 0.08 * Math.cos(4 * Math.PI * w)));
    }
    return taps;
  });
  let peak = 0;
  for (let n = 0; n < samples.length; n++) {
    peak = Math.max(peak, Math.abs(samples[n] ?? 0));
    for (const taps of phases) {
      let y = 0;
      for (let i = 0; i < taps.length; i++) y += (taps[i] ?? 0) * (samples[n - side + 1 + i] ?? 0);
      peak = Math.max(peak, Math.abs(y));
    }
  }
  return 20 * Math.log10(peak);
}

/** A radix-2 FFT of `re` and `im` (length a power of two), in place. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] ?? 0, re[i] ?? 0];
      [im[i], im[j]] = [im[j] ?? 0, im[i] ?? 0];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const wr = Math.cos(angle * k);
        const wi = Math.sin(angle * k);
        const a = start + k;
        const b = a + size / 2;
        const tr = (re[b] ?? 0) * wr - (im[b] ?? 0) * wi;
        const ti = (re[b] ?? 0) * wi + (im[b] ?? 0) * wr;
        re[b] = (re[a] ?? 0) - tr;
        im[b] = (im[a] ?? 0) - ti;
        re[a] = (re[a] ?? 0) + tr;
        im[a] = (im[a] ?? 0) + ti;
      }
    }
  }
}

/** The mean power of mono `samples` at `rate` in each 1/3-octave band with a center in
 * `centers` (Hz; the band is center × 2^(±1/6)), in dB: Welch's method, Hann frames of 8192
 * samples with half overlap. */
export function bandLevels(samples: Float32Array, rate: number, centers: readonly number[]): number[] {
  const size = 8192;
  const power = new Float64Array(size / 2);
  let frames = 0;
  for (let start = 0; start + size <= samples.length; start += size / 2) {
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = (samples[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    fft(re, im);
    for (let k = 0; k < size / 2; k++) power[k] = (power[k] ?? 0) + (re[k] ?? 0) ** 2 + (im[k] ?? 0) ** 2;
    frames += 1;
  }
  return centers.map((center) => {
    const low = center * 2 ** (-1 / 6);
    const high = center * 2 ** (1 / 6);
    let sum = 0;
    for (let k = 0; k < size / 2; k++) {
      const hz = (k * rate) / size;
      if (hz >= low && hz < high) sum += power[k] ?? 0;
    }
    return 10 * Math.log10(sum / Math.max(frames, 1));
  });
}
