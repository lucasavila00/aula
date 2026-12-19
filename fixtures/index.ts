import { AulaLibrary, AulaSeries, m } from "@beff/aula";
import { theme } from "example-kit";
import { theme as logoTheme } from "logo-kit";
import bankFunding from "./bank-funding-and-solvency/index.ts";
import counter from "./counter/index.ts";
import embedClip from "./embed-clip/index.ts";
import embedTopBand from "./embed-top-band/index.ts";
import equityFormula from "./equity-formula/index.ts";
import firstVideo from "./first-video/index.ts";
import firstVideoDraft from "./first-video-draft/index.ts";
import imageScene from "./image-scene/index.ts";
import ownLogo from "./kit-logo/own-logo/index.ts";
import talk from "./kit-logo/talk/index.ts";
import mGallery from "./m-gallery/index.ts";
import lightTheme from "./light-theme/index.ts";
import oneFrameStreak from "./one-frame-streak/index.ts";
import ruleOff from "./rule-off/index.ts";
import startHere from "./series/start-here/index.ts";
import nextSteps from "./series/next-steps/index.ts";
import wip from "./series/wip/index.ts";
import shortDot from "./short/short-dot/index.ts";
import shortFormula from "./short/short-formula/index.ts";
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
    AulaSeries({
      id: "short",
      title: "Short",
      description: "Two videos of a few seconds, each with one sentence.",
      videos: [shortDot, shortFormula],
    }),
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
    AulaSeries({
      id: "series",
      title: "Series",
      description: "A series of two videos and a draft.",
      videos: [startHere, nextSteps, wip],
    }),
    AulaSeries({
      id: "kit-logo",
      title: "Kit logo",
      description: "The look of two kits: one video takes it, and one sets its own card.",
      theme: m.mergeTheme(theme, logoTheme),
      videos: [ownLogo, talk],
    }),
    AulaSeries({
      id: "rules",
      title: "Rules",
      description: "A video that turns off a rule of the repository theme.",
      videos: [ruleOff],
    }),
  ],
});
