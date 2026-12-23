import { AulaThumbnail, m } from "@beff/aula";
import { kit } from "../../../examples/example-kit/index.ts";

const { arrow, engineBox, segment, tick, timeLine, timelineColumn } = kit.aula;

/** The main picture: the timeline column, the engine, and the time line of the narration. */
function mainPicture(): m.Mobject {
  const column = timelineColumn(["paragraph", "say", "show", "say", "show"], { top: [-4.7, 1.5] });
  const tiles = column.tiles.flatMap((t) => [t.body, t.words, t.socket, t.plug].filter((p) => p !== undefined));
  const engine = engineBox(2.4, 2.0);
  engine.group.shift([0, 0.3]);
  const ticks = [2.8, 3.5, 4.3, 5.0, 5.7].map((x) => tick(x, 0.15));
  return m.VGroup(
    ...tiles,
    arrow([-3.1, 0.3], [-1.3, 0.3]),
    engine.group,
    arrow([1.3, 0.3], [2.3, 0.3]),
    timeLine(2.4, 6.2, 0.15),
    segment(2.6, 6.0, 0.15),
    ...ticks,
  );
}

export default AulaThumbnail(mainPicture);
