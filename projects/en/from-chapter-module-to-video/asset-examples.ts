// The picture of the objects that only this video has, in each state and at the smallest size of the plan. The objects
// that it shares with From Request to Video are in the asset-examples.ts of example-kit/request-video.
//
//   cd projects/en/from-chapter-module-to-video
//   pnpm aula draw /tmp/objects.png --repository .. < asset-examples.ts
import { m } from "@beff/aula";
import {
  chapterFile,
  codePanel,
  contactSheet,
  engine,
  folder,
  longWords,
  moveTime,
  playButton,
  reader,
  ruler,
  scene,
  silence,
  soundFile,
  sounds,
  speech,
  tag,
} from "example-kit/chapter-video";
import { moon, panel } from "example-kit/request-video";

import { EXAMPLE } from "./example.ts";

const row = (y: number, ...items: m.Mobject[]) =>
  m
    .VGroup(...items)
    .arrange(m.RIGHT, { buff: 0.4 })
    .moveTo([0, y]);

const CODE = `say\`The Moon goes around the Earth.\`,
show\`the Moon moves\`\`50%\`((s) => {
  s.play(
    m.MoveAlongPath(moon, orbit),
  );
}),`;

const MOON = EXAMPLE.moon.signs;
const STARTS = EXAMPLE.starts;

export default () => {
  const holds = engine(2.2);
  const kept = m.VGroup(holds, moon(0.7).moveTo(holds.window.getCenter()));
  return m.VGroup(
    row(2.95, chapterFile(1.8), chapterFile(1.8, false), engine(2.2), kept, scene(1.8), tag(0.7), ruler(1.6)),
    row(
      0.9,
      codePanel(CODE, 13),
      sounds(MOON, [0.7, 0.7, 0.7]),
      sounds(
        MOON,
        EXAMPLE.moon.frames.map((n) => n * 0.1),
      ),
      longWords(2, 0.1),
    ),
    row(-0.45, moveTime(1, 1.2), moveTime(1.8, 0.01), silence(1), reader(1.4, 0.4), speech(2.4, 0.6, STARTS)),
    row(
      -1.95,
      contactSheet(2.6),
      contactSheet(3.4, true),
      folder(1.8),
      folder(1.8, scene(0.62), scene(0.62), scene(0.62)),
      soundFile(1.3),
      playButton(0.9),
    ),
    row(
      -3.4,
      chapterFile(0.9),
      engine(1.2),
      scene(0.9),
      tag(0.35),
      ruler(0.9),
      contactSheet(1.4),
      folder(1.2, scene(0.55), scene(0.55)),
      speech(1.6, 0.4, STARTS),
      panel(1.4),
    ),
  );
};
