// The picture of the objects that only this video has, in each state and at the smallest size of the plan. The objects
// that it shares with From Request to Video are in the asset-examples.ts of example-kit/request-video.
//
//   cd projects/en
//   pnpm aula draw /tmp/objects.png < from-chapter-module-to-video/asset-examples.ts
import { m } from "@beff/aula";
import { moon, panel } from "example-kit/request-video";

import {
  chapterFile,
  codePanel,
  contactSheet,
  engine,
  folder,
  moveTime,
  reader,
  ruler,
  scene,
  silence,
  sounds,
  speech,
  ticket,
} from "./from-chapter-module-to-video/assets.ts";

const row = (y: number, ...items: m.Mobject[]) =>
  m
    .VGroup(...items)
    .arrange(m.RIGHT, { buff: 0.4 })
    .moveTo([0, y]);

const CODE = `say\`The Moon goes around the Earth.\`,
show\`the Moon moves on its orbit\`\`50%\`((s) => {
  s.play(m.MoveAlongPath(moon, orbit));
}),`;

/** The sounds of the word Moon. */
const MOON = ["m", "uː", "n"];

const STARTS = [0, 0.12, 0.3, 0.45, 0.68, 0.78];

export default () => {
  const holds = engine(2.2);
  const kept = m.VGroup(holds, moon(0.7).moveTo(holds.window.getCenter()));
  return m.VGroup(
    row(2.95, chapterFile(1.8), chapterFile(1.8, false), engine(2.2), kept, scene(1.8), ticket(0.7), ruler(1.6)),
    row(0.9, codePanel(CODE, 15), sounds(MOON, [0.7, 0.7, 0.7]), sounds(MOON, [0.6, 1.2, 0.5])),
    row(
      -0.45,
      speech(2.4, 0.6, STARTS),
      speech(2.4, 0.6, STARTS, false),
      moveTime(1, 1.2),
      moveTime(1.8, 0.01),
      silence(1),
      reader(1.4, 0.4),
    ),
    row(
      -1.95,
      contactSheet(2.6),
      contactSheet(4, true),
      folder(1.8),
      folder(1.8, scene(0.62), scene(0.62), scene(0.62)),
    ),
    row(
      -3.4,
      chapterFile(0.9),
      engine(1.2),
      scene(0.9),
      ticket(0.35),
      ruler(0.9),
      contactSheet(1.4),
      folder(1.2, scene(0.55), scene(0.55)),
      speech(1.6, 0.4, STARTS),
      panel(1.4),
    ),
  );
};
