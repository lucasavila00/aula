import { m, say } from "@beff/aula";
import { kit } from "example-kit";

import { box, storyVideo } from "../shared/story-video.ts";

/** Bars that grow faster each year, and the curve over them. */
const compound = () => {
  const tops = Array.from({ length: 8 }, (_, year) => 0.8 * 1.3 ** year);
  return m.VGroup(
    ...tops.map((top, year) => box(1, top, [year * 1.3 - 4.55, top / 2 - 2.8], kit.ASSET, 0.5)),
    m
      .FunctionGraph((x) => 0.8 * 1.3 ** ((x + 4.55) / 1.3) - 2.4, { xRange: [-5.2, 4.7] })
      .setStroke(kit.EQUITY, { width: 10 }),
  );
};

export default storyVideo({ title: say`How Interest Compounds`, chapters: 2, picture: compound });
