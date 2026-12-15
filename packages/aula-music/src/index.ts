// aula-music: the music bed: the pinned stems, the pick of a bed, the mix, and the music rule of a
// video. `./node` has the stems through the asset cache in Node.
export { projectFiles, siteVoices } from "./hosted.ts";
export type { BundledVoices } from "./hosted.ts";
export {
  MUSIC_HOST,
  MUSIC_LIBRARY,
  MUSIC_MIX,
  bedName,
  chapterLength,
  chapterMixer,
  chapterTimeline,
  joinChapters,
  loadMusicBed,
  musicSpans,
  pickBed,
  stemSamples,
} from "./music.ts";
export type { ChapterMixer, ChapterTimeline, InstrumentName, LoadedBed, MusicMix, StemFile } from "./music.ts";
export { seriesChecks } from "./video-music.ts";
