---
"@beff/aula": minor
---

More of `m` works as in Manim CE:

- A rate function is a function `(t: number) => number`. `rateFunc` and `setRateFunc` take a built-in one, such as `m.smooth`, or your own function. The built-in rate functions are functions now, not names: `m.smooth(0.5)` is 0.5. The `RateFunc` type is `(t: number) => number`.
- New rate functions: `m.thereAndBackWithPause` and Manim's `ease*` family, `m.easeInSine` … `m.easeInOutBounce`.
- `m.Unwrite(mob, { reverse })`: `Write` backwards, then the mobject is removed.
- `m.TransformMatchingShapes(a, b)`: the parts of `a` and `b` that have the same shape morph into each other, and the others fade.

WIT: the `rate-func` enum is now `rate-name`, with the new names. The new variant `rate` is `named(rate-name)` or `custom(u32)`, a JS function that the host calls through the new `call-rate`. `set-rate-func` takes a `rate`. New functions: `unwrite`, `transform-matching-shapes` and `rate-at`.
