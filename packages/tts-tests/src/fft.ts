// The in-place FFT of the tests: the spectrum of the log-mel distance (mel.ts).

/** The bit reversal and twiddle factors of one FFT size, computed one time. */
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

/** The in-place radix-2 FFT of `re` and `im` (the length is a power of 2). */
export function fft(re: Float64Array, im: Float64Array): void {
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
        const xr = br * cosine - bi * sine;
        const xi = br * sine + bi * cosine;
        const ar = re[a] ?? 0;
        const ai = im[a] ?? 0;
        re[b] = ar - xr;
        im[b] = ai - xi;
        re[a] = ar + xr;
        im[a] = ai + xi;
      }
    }
  }
}
