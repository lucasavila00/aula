import { AulaLibrary, AulaPlaylist } from "@beff/aula";
import { theme as logoTheme } from "./shared/logo-kit/card.ts";
import bankFunding from "./bank-funding-and-solvency/index.ts";
import cameraLight from "./camera-light/index.ts";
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
import pictureOverlap from "./picture-overlap/index.ts";
import ruleOff from "./rule-off/index.ts";
import startHere from "./playlist/start-here/index.ts";
import nextSteps from "./playlist/next-steps/index.ts";
import shortDot from "./short/short-dot/index.ts";
import shortFormula from "./short/short-formula/index.ts";
import videoFonts from "./video-fonts/index.ts";
import videoLexicon from "./video-lexicon/index.ts";
import twoColumns from "./two-columns/index.ts";
import twoColumnsDraft from "./two-columns-draft/index.ts";
import twoColumnsShort from "./two-columns-short/index.ts";
import zoomedCamera from "./zoomed-camera/index.ts";
import serverVoice from "./server-voice/index.ts";

// The fixtures and the test fixtures: every video, in these playlists, in this order. A folder that
// this library does not import is not in it.
export default AulaLibrary({
  id: "fixtures",
  title: "Aula fixtures",
  description: "The fixture videos of aula: the tests, the docs and the bench use them.",
  playlists: [
    AulaPlaylist({
      id: "basics",
      title: "Basics",
      description: "Whole videos with the kit: a first video, a formula and a bank, and a light theme.",
      videos: [bankFunding, equityFormula, firstVideo, firstVideoDraft, lightTheme],
    }),
    AulaPlaylist({
      id: "short",
      title: "Short",
      description: "Two videos of a few seconds, each with one sentence.",
      videos: [shortDot, shortFormula],
    }),
    AulaPlaylist({
      id: "layouts",
      title: "Layouts and clips",
      description:
        "Two columns, pictures, pictures that overlap, the light and the zoomed camera, one-frame moves and the clips of embed items.",
      videos: [
        twoColumns,
        twoColumnsShort,
        twoColumnsDraft,
        imageScene,
        pictureOverlap,
        cameraLight,
        zoomedCamera,
        oneFrameStreak,
        counter,
        embedClip,
        embedTopBand,
      ],
    }),
    AulaPlaylist({
      id: "text-and-voice",
      title: "Text and voice",
      description: "The fonts and the lexicon of a video, and a voice of the speech server.",
      videos: [videoFonts, videoLexicon, serverVoice],
    }),
    AulaPlaylist({
      id: "m",
      title: "The m library",
      description: "Each area of m in one still that a test compares pixel by pixel.",
      videos: [mGallery],
    }),
    AulaPlaylist({
      id: "playlist",
      title: "Playlist",
      description: "A playlist of two videos.",
      videos: [startHere, nextSteps],
    }),
    AulaPlaylist({
      id: "kit-logo",
      title: "Kit logo",
      description: "The look of two kits: one video takes it, and one sets its own card.",
      theme: logoTheme,
      videos: [ownLogo, talk],
    }),
    AulaPlaylist({
      id: "rules",
      title: "Rules",
      description: "A video that turns off a rule of the repository theme.",
      videos: [ruleOff],
    }),
  ],
});
