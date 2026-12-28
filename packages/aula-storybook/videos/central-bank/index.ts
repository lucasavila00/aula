import { m, say } from "@beff/aula";
import { kit } from "example-kit";

import { label, path, storyVideo } from "../shared/story-video.ts";

/** One bank in the middle of the others. */
const centralBank = () => {
  const around = Array.from({ length: 6 }, (_, at): m.Point => {
    const angle = (at * Math.PI) / 3;
    return [4.6 * Math.cos(angle), 2.7 * Math.sin(angle)];
  });
  return m.VGroup(
    ...around.map((at) => path([[0, 0], at], kit.DIM, 6)),
    ...around.map((at) =>
      m.Circle({ radius: 0.65, color: kit.LIAB }).setStroke({ width: 6 }).setFill("#243A5C", { opacity: 1 }).moveTo(at),
    ),
    m.Circle({ radius: 1.4, color: kit.VIOLET }).setStroke({ width: 8 }).setFill("#4A3F66", { opacity: 1 }),
    label("2%", [0, 0], kit.INK, 72),
  );
};

export default storyVideo({ title: say`What a Central Bank Does`, chapters: 4, picture: centralBank });
