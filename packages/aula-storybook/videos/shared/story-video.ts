import { AulaThumbnail, AulaVideo, m, type SayTimelineItem } from "@beff/aula";
import { kit } from "example-kit";

/** The chapters of the videos that the stories do not play. */
const PARTS = [
  () => import("./parts/part-one.ts"),
  () => import("./parts/part-two.ts"),
  () => import("./parts/part-three.ts"),
  () => import("./parts/part-four.ts"),
];

/** A video that a story lists and does not play: its title, its number of chapters (1 to 4) and the
 * picture of its thumbnail. */
export const storyVideo = ({
  title,
  chapters,
  picture,
}: {
  readonly title: SayTimelineItem;
  readonly chapters: number;
  readonly picture: () => m.Mobject;
}): AulaVideo =>
  AulaVideo({
    title,
    music: false,
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(picture) }),
    chapters: PARTS.slice(0, chapters),
  });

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
