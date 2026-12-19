import { AulaLibrary, AulaSeries } from "@beff/aula";
import bankFunding from "./bank-funding-and-solvency/index.ts";
import counter from "./counter/index.ts";
import embedClip from "./embed-clip/index.ts";
import embedTopBand from "./embed-top-band/index.ts";
import equityFormula from "./equity-formula/index.ts";
import firstVideo from "./first-video/index.ts";
import firstVideoDraft from "./first-video-draft/index.ts";
import imageScene from "./image-scene/index.ts";
import kitLogo from "./kit-logo/index.ts";
import mGallery from "./m-gallery/index.ts";
import lightTheme from "./light-theme/index.ts";
import oneFrameStreak from "./one-frame-streak/index.ts";
import ruleOff from "./rule-off/index.ts";
import series from "./series/index.ts";
import short from "./short/index.ts";
import videoFonts from "./video-fonts/index.ts";
import videoLexicon from "./video-lexicon/index.ts";
import twoColumns from "./two-columns/index.ts";
import twoColumnsDraft from "./two-columns-draft/index.ts";
import twoColumnsShort from "./two-columns-short/index.ts";
import voicePhonon from "./voice-phonon/index.ts";

// The fixtures and the test fixtures: every video, in these series, in this order. A folder that
// this library does not import is not in it.
export default AulaLibrary({
  id: "fixtures",
  title: "Aula fixtures",
  description: "The fixture videos of aula: the tests, the docs and the bench use them.",
  series: [
    AulaSeries({
      id: "basics",
      title: "Basics",
      description: "Whole videos with the kit: a first video, a formula and a bank, and a light theme.",
      videos: [bankFunding, equityFormula, firstVideo, firstVideoDraft, lightTheme],
    }),
    short,
    AulaSeries({
      id: "layouts",
      title: "Layouts and clips",
      description: "Two columns, pictures, one-frame moves and the clips of embed items.",
      videos: [
        twoColumns,
        twoColumnsShort,
        twoColumnsDraft,
        imageScene,
        oneFrameStreak,
        counter,
        embedClip,
        embedTopBand,
      ],
    }),
    AulaSeries({
      id: "text-and-voice",
      title: "Text and voice",
      description: "The fonts and the lexicon of a video, and a Phonon voice.",
      videos: [videoFonts, videoLexicon, voicePhonon],
    }),
    AulaSeries({
      id: "m",
      title: "The m library",
      description: "Each area of m in one still that a test compares pixel by pixel.",
      videos: [mGallery],
    }),
    series,
    kitLogo,
    AulaSeries({
      id: "rules",
      title: "Rules",
      description: "A video that turns off a rule of the repository theme.",
      videos: [ruleOff],
    }),
  ],
});
