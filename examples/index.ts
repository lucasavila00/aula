import { AulaSeries } from "@beff/aula";
import { method } from "@beff/aula-method";
import bankFunding from "./bank-funding-and-solvency/index.ts";
import embedClip from "./embed-clip/index.ts";
import embedTopBand from "./embed-top-band/index.ts";
import equityFormula from "./equity-formula/index.ts";
import firstVideo from "./first-video/index.ts";
import firstVideoDraft from "./first-video-draft/index.ts";
import imageScene from "./image-scene/index.ts";
import kitLogo from "./kit-logo/index.ts";
import lightTheme from "./light-theme/index.ts";
import oneFrameStreak from "./one-frame-streak/index.ts";
import series from "./series/index.ts";
import short from "./short/index.ts";
import videoFonts from "./video-fonts/index.ts";
import videoLexicon from "./video-lexicon/index.ts";
import twoColumns from "./two-columns/index.ts";
import twoColumnsDraft from "./two-columns-draft/index.ts";
import twoColumnsShort from "./two-columns-short/index.ts";
import voicePhonon from "./voice-phonon/index.ts";

// The examples and the test fixtures: every video, in this order. A folder that this list does not
// import is not in it.
export default AulaSeries({
  id: "examples",
  title: "Aula examples",
  base: method(),
  videos: [
    bankFunding,
    embedClip,
    embedTopBand,
    equityFormula,
    firstVideo,
    firstVideoDraft,
    imageScene,
    kitLogo,
    lightTheme,
    oneFrameStreak,
    series,
    short,
    videoFonts,
    videoLexicon,
    twoColumns,
    twoColumnsShort,
    twoColumnsDraft,
    voicePhonon,
  ],
});
