import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aSeedIsPlanted from "./a-seed-is-planted.ts";
import rainFeedsThePlants from "./rain-feeds-the-plants.ts";
import aRiverOnward from "./a-river-onward.ts";
import aGardenThroughTheSeason from "./a-garden-through-the-season.ts";
import theHarvestGathered from "./the-harvest-gathered.ts";

export default AulaVideo({
  id: "a-long-music-video",
  music: { seed: "warm-field" },
  title: say`A Long Music Video`,
  theme,
  storyboard: `A test fixture: a long narrated video with a music bed, made for the web tests and the audio tests.`,
  thumbnail: (theme) => m.RegularPolygon(6, { radius: 2, color: theme.picture.accent }),
  chapters: [aSeedIsPlanted, rainFeedsThePlants, aRiverOnward, aGardenThroughTheSeason, theHarvestGathered],
});
