// The comparison of two versions of the same audio (#1109): `ours` against `reference`,
// at the same rate. It finds the offset of `ours` (the lag with the largest correlation), the gain
// that fits it best (least squares), and the residual after the fit: its SNR, its peak, and where
// its energy is (the band of each 1 kHz).

/** The fit of `ours` to `reference`, and its residual. */
export interface Fit {
  /** `ours[i + offset]` is `reference[i]`. */
  offset: number;
  /** `ours` is `gain` times `reference`, plus the residual. */
  gain: number;
  /** The SNR of the residual, in dB: the energy of the reference over the energy of the residual. */
  snr: number;
  /** The largest residual sample, in dB under the largest reference sample. */
  peak: number;
  /** The residual of each band of `bandHz` (from 0 Hz), in dB under the energy of all the
   * reference. */
  bands: number[];
  /** The width of a band in Hz. */
  bandHz: number;
}

/** The dot product of `a` from `i` and `b` from `j`, over `n` samples. */
function dot(a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number, n: number): number {
  let sum = 0;
  for (let k = 0; k < n; k++) sum += (a[i + k] ?? 0) * (b[j + k] ?? 0);
  return sum;
}

/** The in-place radix-2 FFT of `re` and `im` (the length is a power of 2). */
export function fft(re: Float64Array, im: Float64Array): void {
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
        const xr = (re[b] ?? 0) * wr - (im[b] ?? 0) * wi;
        const xi = (re[b] ?? 0) * wi + (im[b] ?? 0) * wr;
        re[b] = (re[a] ?? 0) - xr;
        im[b] = (im[a] ?? 0) - xi;
        re[a] = (re[a] ?? 0) + xr;
        im[a] = (im[a] ?? 0) + xi;
      }
    }
  }
}

/** The power of `x` in each band of `bandHz` at `rate`: Welch's method, Hann windows of 2048 with
 * half overlap. The sum over the bands is the energy of `x` (Parseval, within the window's loss). */
function bandPower(x: ArrayLike<number>, rate: number, bandHz: number): number[] {
  const size = 2048;
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const norm = window.reduce((s, w) => s + w * w, 0);
  const bands = Array.from({ length: Math.ceil(rate / 2 / bandHz) }, () => 0);
  const padded = Math.max(x.length, size);
  for (let start = 0; start + size <= padded; start += size / 2) {
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = (x[start + i] ?? 0) * (window[i] ?? 0);
    fft(re, im);
    for (let k = 0; k <= size / 2; k++) {
      const power = ((re[k] ?? 0) ** 2 + (im[k] ?? 0) ** 2) / norm;
      const band = Math.min(bands.length - 1, Math.floor((k * rate) / size / bandHz));
      // The bins inside the spectrum count twice (their negative frequency).
      bands[band] = (bands[band] ?? 0) + (k === 0 || k === size / 2 ? power : 2 * power) / 2;
    }
  }
  return bands;
}

/** The fit of `ours` to `reference` (the same rate `rate`), with an offset in `[-search, search]`,
 * over the samples of `reference` in `[from, to)`. */
export function fit(
  ours: ArrayLike<number>,
  reference: ArrayLike<number>,
  rate: number,
  {
    search = 0,
    from = 0,
    to = reference.length,
  }: { search?: number | null | undefined; from?: number | null | undefined; to?: number | null | undefined },
): Fit {
  const span = search ?? 0;
  const start = from ?? 0;
  const end = to ?? reference.length;
  const n = end - start;
  let offset = 0;
  let best = -Infinity;
  for (let lag = -span; lag <= span; lag++) {
    const c = dot(ours, start + lag, reference, start, n);
    if (c > best) {
      best = c;
      offset = lag;
    }
  }
  const energy = dot(reference, start, reference, start, n);
  const gain = dot(ours, start + offset, reference, start, n) / energy;
  const residual = new Float64Array(n);
  let peak = 0;
  let refPeak = 0;
  for (let i = 0; i < n; i++) {
    const r = reference[start + i] ?? 0;
    residual[i] = (ours[start + i + offset] ?? 0) - gain * r;
    peak = Math.max(peak, Math.abs(residual[i] ?? 0));
    refPeak = Math.max(refPeak, Math.abs(gain * r));
  }
  const error = residual.reduce((s, e) => s + e * e, 0);
  const bandHz = 1000;
  const refTotal = bandPower(
    Float64Array.from({ length: n }, (_, i) => gain * (reference[start + i] ?? 0)),
    rate,
    bandHz,
  ).reduce((s, p) => s + p, 0);
  const bands = bandPower(residual, rate, bandHz).map((p) => (p === 0 ? -Infinity : 10 * Math.log10(p / refTotal)));
  return {
    offset,
    gain,
    snr: error === 0 ? Infinity : 10 * Math.log10((gain * gain * energy) / error),
    peak: peak === 0 ? -Infinity : 20 * Math.log10(peak / refPeak),
    bands,
    bandHz,
  };
}
