// The rate functions of Manim CE's `rate_functions` that the engine does not run: they run in
// JavaScript, as a custom rate function does. engine.ts has the built-in ones.
import { smooth, thereAndBack, type RateFunc } from "./engine.ts";

/** `f` on 0..1; 0 below and 1 above (Manim's `unit_interval`). */
function unitInterval(t: number, f: (t: number) => number): number {
  return t < 0 ? 0 : t > 1 ? 1 : f(t);
}

/** Manim `smoothstep`: `3t² - 2t³`. */
export function smoothstep(t: number): number {
  return unitInterval(t, (u) => 3 * u ** 2 - 2 * u ** 3);
}
/** Manim `smootherstep`: `6t⁵ - 15t⁴ + 10t³`. */
export function smootherstep(t: number): number {
  return unitInterval(t, (u) => 6 * u ** 5 - 15 * u ** 4 + 10 * u ** 3);
}
/** Manim `smoothererstep`: `35t⁴ - 84t⁵ + 70t⁶ - 20t⁷`. */
export function smoothererstep(t: number): number {
  return unitInterval(t, (u) => 35 * u ** 4 - 84 * u ** 5 + 70 * u ** 6 - 20 * u ** 7);
}
/** Manim `running_start`: goes back by `pullFactor` first, then forward. */
export function runningStart(t: number, pullFactor = -0.5): number {
  return unitInterval(t, (u) => {
    const mt = 1 - u;
    return (
      15 * u ** 2 * mt ** 4 * pullFactor +
      20 * u ** 3 * mt ** 3 * pullFactor +
      15 * u ** 4 * mt ** 2 +
      6 * u ** 5 * mt +
      u ** 6
    );
  });
}
/** Manim `not_quite_there`: a rate function that stops at `proportion` of `func`. */
export function notQuiteThere(func: RateFunc = smooth, proportion = 0.7): RateFunc {
  return (t) => proportion * func(t);
}
/** Manim `wiggle`: `wiggles` half swings, larger in the middle; 0 at both ends. */
export function wiggle(t: number, wiggles = 2): number {
  return t < 0 || t > 1 ? 0 : thereAndBack(t) * Math.sin(wiggles * Math.PI * t);
}
/** Manim `squish_rate_func`: `func` plays between `a` and `b` and holds before and after. */
export function squishRateFunc(func: RateFunc, a = 0.4, b = 0.6): RateFunc {
  return (t) => {
    if (a === b) return a;
    return func(t < a ? 0 : t > b ? 1 : (t - a) / (b - a));
  };
}
/** Manim `lingering`: linear in the first 80% of the time, then it holds at 1. */
export function lingering(t: number): number {
  return unitInterval(
    t,
    squishRateFunc((u) => u, 0, 0.8),
  );
}
/** Manim `exponential_decay`: `1 - e^(-t / halfLife)`. */
export function exponentialDecay(t: number, halfLife = 0.1): number {
  return unitInterval(t, (u) => 1 - Math.exp(-u / halfLife));
}
