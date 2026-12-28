import { m } from "@beff/aula";
import { kit } from "example-kit";

/** A box of `width` and `height` at `at`, filled with `color`. */
export const box = (width: number, height: number, at: m.Point, color: m.Color, opacity: number): m.Mobject =>
  m
    .RoundedRectangle({ width, height, cornerRadius: Math.min(0.15, width / 4, height / 4) })
    .setStroke(color, { width: 5 })
    .setFill(color, { opacity })
    .moveTo(at);

/** A thick line through `points`. */
export const path = (points: readonly m.Point[], color: m.Color, width: number): m.Mobject =>
  m
    .VMobject()
    .setPointsAsCorners([...points])
    .setStroke(color, { width });

/** A text of `size` at `at`. */
export const label = (text: string, at: m.Point, color: m.Color, size: number): m.Mobject =>
  m.Text(text, { fontSize: size, color }).moveTo(at);

/** A person of `color` at `at`. */
export const person = (at: m.Point, color: m.Color, scale: number): m.Mobject =>
  kit.figure({ color, scale, fill: 1 }).moveTo(at);
