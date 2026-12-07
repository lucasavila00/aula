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
