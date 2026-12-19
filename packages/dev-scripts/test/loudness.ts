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
  const [b0, b1, b2] = b;
  const [a0, a1] = a;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let n = 0; n < samples.length; n++) {
    const x = samples[n] ?? 0;
    const y = b0 * x + b1 * x1 + b2 * x2 - a0 * y1 - a1 * y2;
    out[n] = y;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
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
    for (let n = start; n < start + block; n++) {
      const value = weighted[n] ?? 0;
      sum += value * value;
    }
    powers.push(sum / block);
  }
  const loud = powers.filter((z) => lufs(z) > -70);
  if (loud.length === 0) return -Infinity;
  const gate = lufs(mean(loud)) - 10;
  return lufs(mean(loud.filter((z) => lufs(z) > gate)));
}

/** The side of the interpolation filter and its taps for the fractional phase `p` (p/4). */
const SIDE = 32;
function phaseTaps(p: number): Float64Array {
  const taps = new Float64Array(2 * SIDE);
  for (let k = -SIDE + 1; k <= SIDE; k++) {
    // The value at n + p/4 from the samples n + k.
    const x = k - p / 4;
    const sinc = Math.sin(Math.PI * x) / (Math.PI * x);
    const w = (x + SIDE) / (2 * SIDE);
    taps[k + SIDE - 1] = sinc * (0.42 - 0.5 * Math.cos(2 * Math.PI * w) + 0.08 * Math.cos(4 * Math.PI * w));
  }
  return taps;
}
const PHASE_1 = phaseTaps(1);
const PHASE_2 = phaseTaps(2);
const PHASE_3 = phaseTaps(3);

/** The true peak of mono `samples` in dBTP (ITU-R BS.1770-4, Annex 2): the largest absolute value
 * after 4× oversampling. The interpolation filter is a windowed sinc (Blackman) of 32 samples on
 * each side. The three phases share one pass over the taps; the edges read zero past the samples. */
export function truePeak(samples: Float32Array): number {
  const length = samples.length;
  const start = SIDE - 1;
  const last = length - SIDE;
  const [taps0, taps1, taps2] = [PHASE_1, PHASE_2, PHASE_3];
  let peak = 0;
  const edge = (n: number): void => {
    const x = samples[n] ?? 0;
    if (x < 0 ? -x > peak : x > peak) peak = x < 0 ? -x : x;
    const base = n - SIDE + 1;
    let y0 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < 2 * SIDE; i++) {
      const at = base + i;
      const sample = at >= 0 && at < length ? (samples[at] ?? 0) : 0;
      y0 += (taps0[i] ?? 0) * sample;
      y1 += (taps1[i] ?? 0) * sample;
      y2 += (taps2[i] ?? 0) * sample;
    }
    const a0 = y0 < 0 ? -y0 : y0;
    const a1 = y1 < 0 ? -y1 : y1;
    const a2 = y2 < 0 ? -y2 : y2;
    const max = a0 > a1 ? (a0 > a2 ? a0 : a2) : a1 > a2 ? a1 : a2;
    if (max > peak) peak = max;
  };
  for (let n = 0; n < Math.min(start, length); n++) edge(n);
  for (let n = start; n < last; n++) {
    const x = samples[n] ?? 0;
    if (x < 0 ? -x > peak : x > peak) peak = x < 0 ? -x : x;
    const base = n - SIDE + 1;
    let y0 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < 2 * SIDE; i++) {
      const sample = samples[base + i] ?? 0;
      y0 += (taps0[i] ?? 0) * sample;
      y1 += (taps1[i] ?? 0) * sample;
      y2 += (taps2[i] ?? 0) * sample;
    }
    const a0 = y0 < 0 ? -y0 : y0;
    const a1 = y1 < 0 ? -y1 : y1;
    const a2 = y2 < 0 ? -y2 : y2;
    if (a0 > peak) peak = a0;
    if (a1 > peak) peak = a1;
    if (a2 > peak) peak = a2;
  }
  for (let n = Math.max(last, start); n < length; n++) edge(n);
  return 20 * Math.log10(peak);
}

/** A radix-2 FFT of `re` and `im` (length a power of two), in place. The bit reversal and the
 * twiddle factors of each size are computed one time: every frame of the bands reuses them. */
interface FftPlan {
  readonly rev: Uint32Array;
  readonly twiddles: readonly { readonly cos: Float64Array; readonly sin: Float64Array }[];
}

const FFT_PLANS = new Map<number, FftPlan>();

function fftPlan(n: number): FftPlan {
  const known = FFT_PLANS.get(n);
  if (known != null) return known;
  const rev = new Uint32Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; (j & bit) !== 0; bit >>= 1) j ^= bit;
    j ^= bit;
    rev[i] = j;
  }
  const twiddles: { readonly cos: Float64Array; readonly sin: Float64Array }[] = [];
  for (let size = 2; size <= n; size <<= 1) {
    const half = size / 2;
    const angle = (-2 * Math.PI) / size;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let k = 0; k < half; k++) {
      cos[k] = Math.cos(angle * k);
      sin[k] = Math.sin(angle * k);
    }
    twiddles.push({ cos, sin });
  }
  const plan = { rev, twiddles };
  FFT_PLANS.set(n, plan);
  return plan;
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  const { rev, twiddles } = fftPlan(n);
  for (let i = 1; i < n; i++) {
    const j = rev[i] ?? 0;
    if (i < j) {
      const r = re[i] ?? 0;
      const m = im[i] ?? 0;
      re[i] = re[j] ?? 0;
      im[i] = im[j] ?? 0;
      re[j] = r;
      im[j] = m;
    }
  }
  let twiddle = 0;
  for (let size = 2; size <= n; size <<= 1) {
    const wr = twiddles[twiddle]?.cos;
    const wi = twiddles[twiddle]?.sin;
    if (wr == null || wi == null) throw new Error("no FFT twiddles");
    twiddle += 1;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const cosine = wr[k] ?? 0;
        const sine = wi[k] ?? 0;
        const a = start + k;
        const b = a + size / 2;
        const br = re[b] ?? 0;
        const bi = im[b] ?? 0;
        const tr = br * cosine - bi * sine;
        const ti = br * sine + bi * cosine;
        const ar = re[a] ?? 0;
        const ai = im[a] ?? 0;
        re[b] = ar - tr;
        im[b] = ai - ti;
        re[a] = ar + tr;
        im[a] = ai + ti;
      }
    }
  }
}

/** The Hann window of one frame of `bandLevels`. */
const BAND_SIZE = 8192;
const HANN = Float64Array.from({ length: BAND_SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / BAND_SIZE));

/** The mean power of mono `samples` at `rate` in each 1/3-octave band with a center in
 * `centers` (Hz; the band is center × 2^(±1/6)), in dB: Welch's method, Hann frames of 8192
 * samples with half overlap. */
export function bandLevels(samples: Float32Array, rate: number, centers: readonly number[]): number[] {
  const size = BAND_SIZE;
  const power = new Float64Array(size / 2);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let frames = 0;
  for (let start = 0; start + size <= samples.length; start += size / 2) {
    for (let i = 0; i < size; i++) re[i] = (samples[start + i] ?? 0) * (HANN[i] ?? 0);
    im.fill(0);
    fft(re, im);
    for (let k = 0; k < size / 2; k++) {
      const r = re[k] ?? 0;
      const m = im[k] ?? 0;
      power[k] = (power[k] ?? 0) + r * r + m * m;
    }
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
