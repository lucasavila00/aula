// The music bed: one looped take of each instrument of aula's stem library, under the narration.
//
// The stems are the track of aula-ost v0.1.0 (`major-107`) and two tracks of aula-ost v0.2.0
// (https://github.com/lucasavila00/aula-ost): WAV files, mono 16-bit at the rate of the narration. A track has its own key, tempo and chord cycle,
// and its loops have one length; the takes of one track play together (#1379). aula pins each
// file by name, size and SHA-256 (`MUSIC_LIBRARY`), and loads it from the host of the stems
// (`MUSIC_HOST`, #956). To change the library, change this one object, and upload the new stems
// to the host (aula-ost's README).
//
// A project turns the bed on with `AulaVideo({ music: { seed } })`, and its theme picks the track
// (`theme.music.track`, `"major-125"` by default). The seed picks one take of each instrument of
// the track with a fixed hash (`pickBed`, in the engine). The seed has no other meaning.
//
// The instruments follow an arc across the chapters: each one enters at its place of the video
// (`enterAt` of `MUSIC_LIBRARY`: the pad and the bass play in every chapter, the pulse from a
// quarter of the way through the video, the piano from half way; a video of one chapter plays
// them all). No set gets more gain, so the bed starts quieter and comes up to the level of the
// full bed in the second half of the video. The arc is not a setting.
//
// The engine makes the music of each chapter from the chapter's timeline: it knows where the
// narration speaks, so the music is low under the speech and up in the long pauses.
//
// The engine also mixes (crates/aula-stage/src/mix.rs): `chapterMixer` keeps the music of a
// chapter (or silence, with no music), and its `mix` adds the sound of each cue. `joinChapters`
// puts the chapters one after the other, each tail on the next chapter. `aula export` and the web
// app mix with these functions only, so they give the same samples.

import type { Track } from "@beff/aula";
import { FPS, type MixSound, music, type MusicChapter, type Narration, type NarrationWait } from "aula-engine";

import type { AssetFile } from "aula-voice";
import { placeCues } from "aula-voice";

/** A file of the stem library: its name in the release, its size and its SHA-256. */
export type StemFile = AssetFile;

/** The name of an instrument of the library. */
export type InstrumentName = "pulse" | "piano" | "pad" | "bass";

/** One instrument of a track: its takes, its level in decibels (`gainDb`) and the place of the
 * arc of the chapters where it enters (`enterAt`: the position of the video, from 0 to 1, from
 * which it plays; 0 plays in every chapter). These are aula's values, not the values of the
 * release's manifest: each track has aula's level of the instrument, plus the dB that its stems
 * are under the level of aula-ost's first track (the `gainDb` of the manifest less the
 * manifest's level of the instrument). Its duck is in the mix (`MusicMix`). */
interface Instrument {
  name: InstrumentName;
  gainDb: number;
  enterAt: number;
  takes: readonly StemFile[];
}

/** One track of the library: the length of its loops in samples, and its instruments, in the
 * order of a bed. */
export interface TrackStems {
  loopSamples: number;
  instruments: readonly Instrument[];
}

/** The mix of a bed (#1115): the level of every stem, added to the gain of its instrument
 * (`levelDb`), the duck of each instrument under speech and clips (`ducksDb`), the duck of every
 * stem under a card with no speech near it (`cardDuckDb`), all in decibels, and the times of the
 * duck in seconds: the shortest pause between two spans in which the duck ends (`holdSeconds`),
 * the start before the speech (`duckLeadSeconds`), the full duck after it
 * (`releaseDelaySeconds`), and the end (`duckReleaseSeconds`). The engine makes the ramps
 * (crates/aula-stage/src/music.rs). */
export interface MusicMix {
  levelDb: number;
  ducksDb: Record<InstrumentName, number>;
  cardDuckDb: number;
  holdSeconds: number;
  duckLeadSeconds: number;
  releaseDelaySeconds: number;
  duckReleaseSeconds: number;
}

/** aula's mix: the mix of every video. The values of the engine are the same (`Mix::DEFAULT`).
 * The instruments in the voice band (pulse, piano) go down more than the bass. Since #1009
 * aula-voice speaks each sentence in its own calls, and its speech is about 0.4 LU louder: the
 * bed is 0.4 dB louder too (−12.6 dB), so it stays the same number of LU under the narration. The
 * player's settings can change the mix while a person watches (#1115). */
export const MUSIC_MIX: MusicMix = {
  levelDb: -12.6,
  ducksDb: { pulse: -14, piano: -12, pad: -11, bass: -6 },
  cardDuckDb: -6,
  holdSeconds: 4,
  duckLeadSeconds: 1,
  releaseDelaySeconds: 0.5,
  duckReleaseSeconds: 5,
};

/** The host of the stems: the asset host (`aula.lucasavila.com`), which holds the stems of the release. The CLI and the page download each stem from there. */
export const MUSIC_HOST = "https://aula.lucasavila.com/aula-ost/stems/";

/** The stem library: each track. Each take is a WAV file: mono, 16-bit, `sampleRate`, the
 * `loopSamples` of its track. */
export const MUSIC_LIBRARY: {
  sampleRate: number;
  tracks: Readonly<Record<Track, TrackStems>>;
} = {
  sampleRate: 24_000,
  tracks: {
    "major-125": {
      loopSamples: 737_280,
      instruments: [
        {
          name: "pulse",
          gainDb: -13.39,
          enterAt: 0.25,
          takes: [
            {
              path: "major-125-pulse-0.wav",
              bytes: 1_474_604,
              sha256: "0d4477013dfba137f512d82888a66e4841f7306cecf8f2c02d6a5118335d1caf",
            },
            {
              path: "major-125-pulse-1.wav",
              bytes: 1_474_604,
              sha256: "3d86dbc4d9b72494df5e4dddc91059316b82708bef50fb21ed99605458f77aee",
            },
            {
              path: "major-125-pulse-2.wav",
              bytes: 1_474_604,
              sha256: "19564368e65ad7ab14fc67e9482071cde1d945cac488bca00aa5463d2b11ceef",
            },
            {
              path: "major-125-pulse-3.wav",
              bytes: 1_474_604,
              sha256: "ed3991ddc862cb14426e57823c87fa610fcb334de5b24167547da8ea118eb618",
            },
          ],
        },
        {
          name: "piano",
          gainDb: -8.84,
          enterAt: 0.5,
          takes: [
            {
              path: "major-125-piano-0.wav",
              bytes: 1_474_604,
              sha256: "f8ebfb0daf6852bda436b300309044c41ea30fae71e0e1098a13ad28f3adbbd1",
            },
            {
              path: "major-125-piano-1.wav",
              bytes: 1_474_604,
              sha256: "99468b7c0f98c26ab8b9a3705f6e4b86ab0a0f4f2b63a97d10c8424b505892c1",
            },
            {
              path: "major-125-piano-2.wav",
              bytes: 1_474_604,
              sha256: "10edebeecc5a857aeb06bd4877e2759e156d7c4247c54ea37567d77afe75bba2",
            },
            {
              path: "major-125-piano-3.wav",
              bytes: 1_474_604,
              sha256: "c6ede4c433ca024c0d4588e915c936b52be46b270e7dae2d90c3563e2ef273da",
            },
          ],
        },
        {
          name: "pad",
          gainDb: -3.99,
          enterAt: 0,
          takes: [
            {
              path: "major-125-pad-0.wav",
              bytes: 1_474_604,
              sha256: "5cc65cda2c3ff6ee4f3494b2489c0fd66cf0482ce0fd8625811c0c34314d6b51",
            },
            {
              path: "major-125-pad-1.wav",
              bytes: 1_474_604,
              sha256: "fb2383c9f0f945565abdfd9755b12bca60ff5b322460d6177a34b35dcbb40cbf",
            },
            {
              path: "major-125-pad-2.wav",
              bytes: 1_474_604,
              sha256: "0ab87a91d486bd2b0d09ef4e60e9540971b684c1f68c871bc5e962f1316490d8",
            },
            {
              path: "major-125-pad-3.wav",
              bytes: 1_474_604,
              sha256: "723fee0e0dc81e4c92f3c2ec5d8db860ac0659f95e0292b05e5407f56646cf3e",
            },
          ],
        },
        {
          name: "bass",
          gainDb: -12,
          enterAt: 0,
          takes: [
            {
              path: "major-125-bass-0.wav",
              bytes: 1_474_604,
              sha256: "9637fe6c5098eb9fafc74b7da0a07ab6b6a3caaff3e140d9293db7766e678eed",
            },
            {
              path: "major-125-bass-1.wav",
              bytes: 1_474_604,
              sha256: "93bb502d262bbdfa468dfbbd454282dd234b7b60da4883bdc4769912c127a717",
            },
            {
              path: "major-125-bass-2.wav",
              bytes: 1_474_604,
              sha256: "8f86f2a392a5fd150336047d687e352b6753567ecaef17e0c3216d08af85ec6a",
            },
            {
              path: "major-125-bass-3.wav",
              bytes: 1_474_604,
              sha256: "bdf535452b431f29c1ba53785bf731840c13faf4b7d197036a400e5c45f970b7",
            },
          ],
        },
      ],
    },
    "minor-94": {
      loopSamples: 983_040,
      instruments: [
        {
          name: "pulse",
          gainDb: -12.89,
          enterAt: 0.25,
          takes: [
            {
              path: "minor-94-pulse-0.wav",
              bytes: 1_966_124,
              sha256: "4ef1496bdd632b54fd660e7aba797fbdaaa80cc694c40034d5575d720c93a680",
            },
            {
              path: "minor-94-pulse-1.wav",
              bytes: 1_966_124,
              sha256: "0d16f8475805f4afe48f9b89fc38de0053a8d97edba4f679e1428d46aafc8567",
            },
            {
              path: "minor-94-pulse-2.wav",
              bytes: 1_966_124,
              sha256: "95b44ac5b856af1ee73db1e20ff43b728e5e6bf0d7b73bfe56714aaf0affcbba",
            },
            {
              path: "minor-94-pulse-3.wav",
              bytes: 1_966_124,
              sha256: "e4af34ff98ca4ba5f18e5df594b18b89b21d343cbed314d788ed70e6dbc035cb",
            },
          ],
        },
        {
          name: "piano",
          gainDb: -9,
          enterAt: 0.5,
          takes: [
            {
              path: "minor-94-piano-0.wav",
              bytes: 1_966_124,
              sha256: "cd532b0574787e70f16eda734bb5155f1131ebf5886ec589f083f3580e79f17d",
            },
            {
              path: "minor-94-piano-1.wav",
              bytes: 1_966_124,
              sha256: "5ccacf45823d8da07e8c53a32ae079f427e1ae0892936c6a59e4f0bd39fe2f1c",
            },
            {
              path: "minor-94-piano-2.wav",
              bytes: 1_966_124,
              sha256: "ad7247a747e38c119f82480ffd69ce1fe9c753e960bb03b7abd4f0c228b6c198",
            },
            {
              path: "minor-94-piano-3.wav",
              bytes: 1_966_124,
              sha256: "3dc857f2317452206a84ba1185e1185da8db4d56fb62c545086405bc6d916394",
            },
          ],
        },
        {
          name: "pad",
          // The makeup of the manifest (-7.25) less 0.5 dB: the band of 800 Hz is 17 dB under the
          // voice with no duck (music-level.test.ts).
          gainDb: -7.75,
          enterAt: 0,
          takes: [
            {
              path: "minor-94-pad-0.wav",
              bytes: 1_966_124,
              sha256: "0cf3153707d6bece2b0d670c5624f7f3affd3e1f9188d57f04c67f46bf3cc5f2",
            },
            {
              path: "minor-94-pad-1.wav",
              bytes: 1_966_124,
              sha256: "4447de3818f9276f70b2d6ce9a4868a7e93248ed66aa6929cdd4eb0a7bcaeb12",
            },
            {
              path: "minor-94-pad-2.wav",
              bytes: 1_966_124,
              sha256: "65edcec710de08201405ba5d4f3b55be016437f4a02af1d31b324a0bc903cbd5",
            },
            {
              path: "minor-94-pad-3.wav",
              bytes: 1_966_124,
              sha256: "38742f396d8a0c9af6723aae7a1d845346af75e8fe8a60488c1f2a6441f7a98e",
            },
          ],
        },
        {
          name: "bass",
          gainDb: -12,
          enterAt: 0,
          takes: [
            {
              path: "minor-94-bass-0.wav",
              bytes: 1_966_124,
              sha256: "54c43535feedbdde24437d3b9a14883fd51b04d6e68cec2da7525e2891eff43b",
            },
            {
              path: "minor-94-bass-1.wav",
              bytes: 1_966_124,
              sha256: "8001b213ffbbfa6b63c5cff8e2294bf675601e9399a36387e382292963280b1f",
            },
            {
              path: "minor-94-bass-2.wav",
              bytes: 1_966_124,
              sha256: "80b56c49ba33a0c262c511482659ba58af568e4d4de342a9076911eaeec1936a",
            },
            {
              path: "minor-94-bass-3.wav",
              bytes: 1_966_124,
              sha256: "129ad0144e844f76507c42472a34abd5479686057640ac7ff8606a0cffa6c435",
            },
          ],
        },
      ],
    },
    "major-107": {
      loopSamples: 860_160,
      instruments: [
        {
          name: "pulse",
          gainDb: -14,
          enterAt: 0.25,
          takes: [
            {
              path: "pulse-0.wav",
              bytes: 1_720_364,
              sha256: "8d89078f818d6fceff387af13521e3bee6b21d0681fdb93a04949a390e5c256e",
            },
            {
              path: "pulse-1.wav",
              bytes: 1_720_364,
              sha256: "29cf9dffa8c4c15be170cd532ef7e402d40312dc69613b273dbb3be50cccf722",
            },
            {
              path: "pulse-2.wav",
              bytes: 1_720_364,
              sha256: "73a8f0fd86332efb9e7eb91043d9e1494c71d09d2bb54169d36f2774ac26b0cd",
            },
            {
              path: "pulse-3.wav",
              bytes: 1_720_364,
              sha256: "2644db092ec09764b4f6dc5359893ec71b8810140990cb1d3ceb0c3f039961e1",
            },
          ],
        },
        {
          name: "piano",
          gainDb: -9,
          enterAt: 0.5,
          takes: [
            {
              path: "piano-0.wav",
              bytes: 1_720_364,
              sha256: "6fff0708ef9506e3fcb1577228e28d811abc58369d161eafbd578c0d13e5c2a1",
            },
            {
              path: "piano-1.wav",
              bytes: 1_720_364,
              sha256: "d1c28d17025b68555da9ef1ad06ed32557d78fb774434bdedb0367170206a825",
            },
            {
              path: "piano-2.wav",
              bytes: 1_720_364,
              sha256: "344cd18b342eb740f15230eff83a3b29dd32c96f86c30959f0040c7bf0d7f9d9",
            },
            {
              path: "piano-3.wav",
              bytes: 1_720_364,
              sha256: "8749f0f0366e37a4f0be288581f57fa6b935c5485dedad6aff1b0c8824412c0c",
            },
          ],
        },
        {
          name: "pad",
          gainDb: -12,
          enterAt: 0,
          takes: [
            {
              path: "pad-0.wav",
              bytes: 1_720_364,
              sha256: "1d37f97e907e11f40fc8bd67f5d891346dc9f838c309b44cc66dbf08877e8336",
            },
            {
              path: "pad-1.wav",
              bytes: 1_720_364,
              sha256: "5d46a16bd15ca2de76ef2ad1f97e56017608061696b7aa72286d69295c4e6dec",
            },
            {
              path: "pad-2.wav",
              bytes: 1_720_364,
              sha256: "d321cd5fc3b36c9b9121d18808b3212fa5289e78a16a6669aced59eb699a4e52",
            },
            {
              path: "pad-3.wav",
              bytes: 1_720_364,
              sha256: "22b7d6d4ceb358eebc06de42590df4eaa321be88fa21d8488830723f77f569e2",
            },
          ],
        },
        {
          name: "bass",
          gainDb: -12,
          enterAt: 0,
          takes: [
            {
              path: "bass-0.wav",
              bytes: 1_720_364,
              sha256: "fdfb20623627955a7f20735539b8ef2a18c61a3fd43c573506b0180a0b605550",
            },
            {
              path: "bass-1.wav",
              bytes: 1_720_364,
              sha256: "0ccd9cacf0ba0a76df09bd70d26809a028c4a354f28f7c45a7a831a66720db46",
            },
            {
              path: "bass-2.wav",
              bytes: 1_720_364,
              sha256: "32183dde8272bde6ad6bd29b8494bdfff5539a11b537c3eaf1b9b35c846f690a",
            },
            {
              path: "bass-3.wav",
              bytes: 1_720_364,
              sha256: "81de70d7db3eff4a2e1b8bdd4d1b908271cbea5276d703d7553970e1857c1fe0",
            },
          ],
        },
      ],
    },
  },
};

/** The take of each instrument of the track `track` for `seed` (the engine's fixed hash), as
 * files, in the order of the instruments of the track. Load the engine first. */
export function pickBed(track: Track, seed: string): StemFile[] {
  const { instruments } = MUSIC_LIBRARY.tracks[track];
  const picks = music.pick(
    seed,
    Uint32Array.from(instruments, (i) => i.takes.length),
  );
  return instruments.map((instrument, i) => {
    const file = instrument.takes[picks[i] ?? 0];
    if (!file) throw new Error(`the music library has no take of ${instrument.name} in ${track}`);
    return file;
  });
}

/** The name of the bed `files` of the track `track`: the track, then the take of each instrument
 * (`major-125: pulse-2 piano-0 …`). */
export function bedName(track: Track, files: readonly StemFile[]): string {
  const picked = MUSIC_LIBRARY.tracks[track].instruments.map(({ name, takes }, i) => {
    const file = files[i];
    return `${name}-${String(file ? takes.indexOf(file) : -1)}`;
  });
  return `${track}: ${picked.join(" ")}`;
}

/** The loop length of the stem file named `name`: the `loopSamples` of its track, or undefined
 * for a name that is not a stem of the library. */
function loopOf(name: string): number | null | undefined {
  return Object.values(MUSIC_LIBRARY.tracks).find((t) =>
    t.instruments.some((instrument) => instrument.takes.some((file) => file.path === name)),
  )?.loopSamples;
}

/** The samples of the stem file named `name`: a mono 16-bit PCM WAV at the library's rate with
 * the loop length of its track. Any other file is an error. */
export function stemSamples(bytes: Uint8Array, name: string): Int16Array {
  const loopSamples = loopOf(name);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));
  const fail = (why: string): never => {
    throw new Error(`the stem ${name} is not a stem of the music library: ${why}`);
  };
  if (loopSamples == null) fail("no track of the library has it");
  if (bytes.length < 44 || text(0) !== "RIFF" || text(8) !== "WAVE") fail("not a WAV file");
  let at = 12;
  let format: { channels: number; rate: number; bits: number; code: number } | undefined | null;
  while (at + 8 <= bytes.length) {
    const id = text(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "fmt ") {
      format = {
        code: view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        rate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true),
      };
    } else if (id === "data") {
      if (!format || format.code !== 1 || format.channels !== 1 || format.bits !== 16) fail("not mono 16-bit PCM");
      if (format?.rate !== MUSIC_LIBRARY.sampleRate) fail(`not ${String(MUSIC_LIBRARY.sampleRate)} samples a second`);
      const count = Math.floor(Math.min(size, bytes.length - body) / 2);
      if (count !== loopSamples) fail(`${String(count)} samples, not ${String(loopSamples)}`);
      const out = new Int16Array(count);
      for (let i = 0; i < count; i++) out[i] = view.getInt16(body + i * 2, true);
      return out;
    }
    at = body + size + (size % 2);
  }
  return fail("no data");
}

/** A bed, loaded in the engine: the music of each chapter. */
export interface LoadedBed {
  /** The music of chapter `index` of `count` (0 is the title card): the samples of the chapter,
   * and 2 seconds more (the crossfade into the next chapter) when it is not the last. */
  chapter(timeline: ChapterTimeline, index: number, count: number): Float32Array<ArrayBuffer>;
  /** The mixer of chapter `index` of `count`, with its music, which gives the audio at `rate`
   * samples per second. */
  mixer(timeline: ChapterTimeline, index: number, count: number, rate: number): ChapterMixer;
}

/** The mixer of one chapter, in the engine: it keeps the music of the chapter.
 * `[Symbol.dispose]` frees the music in the engine (`using`): the mixer does not mix after this. */
export interface ChapterMixer extends Disposable {
  /** The audio of the chapter: its music (or silence) with each of `sounds` added at its place.
   * At another `speed` (the player's speed, #1151; the export is at 1) the sounds are stretched
   * to `1 / speed` of their length with the same pitch, and the music plays at 1× under them: it
   * is the music of the chapter's timeline divided by `speed` (#1247). It has the samples of the
   * chapter (divided by `speed`), and 2 seconds more when its music has a tail. */
  mix(sounds: readonly MixSound[], speed: number): Float32Array<ArrayBuffer>;
  /** `mix` in steps: `start` takes the sounds and the speed, each `step` resamples and stretches
   * up to `samples` samples of the audio and gives how many (fewer when the mix is done), and
   * `finish` gives the audio. A new `start` drops a mix that is not finished. */
  start(sounds: readonly MixSound[], speed: number): void;
  step(samples: number): number;
  finish(): Float32Array<ArrayBuffer>;
}

/** The timeline of a chapter that the bed needs: the narration before the waits, the waits of
 * its drawing, and its clips (`embed` items) on the clock of the picture. */
export interface ChapterTimeline {
  narration: Narration;
  waits: readonly NarrationWait[];
  /** Each clip: its first sample and its length in samples, after the waits. */
  clips: readonly { at: number; samples: number }[];
}

/** The timeline of a chapter from its drawing: the narration before the waits, the waits, and
 * the clips of its `embed` items (`start` sample, `frames` at `FPS`). */
export function chapterTimeline(
  narration: Narration,
  waits: readonly NarrationWait[],
  embeds: readonly { start: number; frames: number }[],
): ChapterTimeline {
  return {
    narration,
    waits,
    clips: embeds.map(({ start, frames }) => ({
      at: start,
      samples: Math.round((frames * narration.sampleRate) / FPS),
    })),
  };
}

/** The samples of a chapter, with its waits. */
export const chapterLength = (timeline: ChapterTimeline): number =>
  timeline.narration.endFrame + timeline.waits.reduce((sum, w) => sum + w.samples, 0);

/** The engine's mixer as a `ChapterMixer`. */
function mixerOf(mixer: ReturnType<typeof music.ChapterMix.silent>): ChapterMixer {
  return {
    mix: (sounds, speed) => new Float32Array(mixer.mix([...sounds], speed)),
    start: (sounds, speed) => {
      mixer.start([...sounds], speed);
    },
    step: (samples) => mixer.step(samples),
    finish: () => new Float32Array(mixer.finish()),
    [Symbol.dispose]: () => {
      mixer[Symbol.dispose]();
    },
  };
}

/** The mixer of chapter `index` of `count` on `timeline`: with the music of `bed`, or with no
 * music when `bed` is null. It gives the audio at `rate` samples per second: the export asks for
 * the rate of the narration, and the web app for the rate of its audio context (#1110). The
 * sounds that it mixes are at the rate of the narration. Load the engine first. */
export function chapterMixer(
  bed: LoadedBed | null | undefined,
  timeline: ChapterTimeline,
  index: number,
  count: number,
  rate: number,
): ChapterMixer {
  return bed
    ? bed.mixer(timeline, index, count, rate)
    : mixerOf(music.ChapterMix.silent(chapterLength(timeline), rate));
}

/** The audio of a video: the audio of each chapter (`mix` of its mixer) after the one before it,
 * at the sum of the lengths before it (`length`: the samples of the chapter without its tail).
 * The tail of a chapter adds to the start of the next. The engine joins them. */
export function joinChapters(parts: readonly { samples: Float32Array; length: number }[]): Float32Array<ArrayBuffer> {
  return new Float32Array(music.join(parts.map(({ samples, length }) => ({ samples, length }))));
}

/** The engine's timeline of chapter `index` of `count`: its place in the video gives the
 * instruments of the arc (0 is the title card), and whether it fades in (the first) or fades out
 * (the last). */
const chapterOf = (timeline: ChapterTimeline, index: number, count: number): MusicChapter => ({
  sampleRate: timeline.narration.sampleRate,
  length: chapterLength(timeline),
  index,
  count,
  spans: musicSpans(timeline),
});

/** The bed of the stems `stems` of the track `track` (one take of each instrument, in the order
 * of the track), in the engine, with the levels of the track and the mix `mix`. Load the engine
 * first. */
export function loadMusicBed(track: Track, stems: readonly Int16Array[], mix: MusicMix): LoadedBed {
  const { sampleRate } = MUSIC_LIBRARY;
  const { instruments } = MUSIC_LIBRARY.tracks[track];
  if (stems.length !== instruments.length) throw new Error("a music bed has one stem for each instrument");
  const { ducksDb, ...rest } = mix;
  const bed = music.MusicBed.load(
    stems.map((samples, i) => {
      const instrument = instruments[i];
      if (!instrument) throw new Error("a music bed has one stem for each instrument");
      return {
        samples,
        gainDb: instrument.gainDb,
        duckDb: ducksDb[instrument.name],
        enter: instrument.enterAt,
      };
    }),
    sampleRate,
    rest,
  );
  return {
    chapter: (timeline, index, count) => new Float32Array(bed.chapter(chapterOf(timeline, index, count))),
    mixer: (timeline, index, count, rate) => mixerOf(bed.mixer(chapterOf(timeline, index, count), rate)),
  };
}

/** The spans of a chapter for the bed, on the clock of the picture: the speech of each cue, with
 * the waits inside it cut out (the first cue of a chapter, the title or the heading, is a card),
 * and each clip. */
export function musicSpans(timeline: ChapterTimeline): { start: number; end: number; kind: "card" | "speech" }[] {
  const out: { start: number; end: number; kind: "card" | "speech" }[] = [];
  placeCues(timeline.narration, timeline.waits).forEach((place, i) => {
    const kind = i === 0 ? "card" : "speech";
    // A wait's `sample` is on the clock of the speech alone: each wait before it moves it later.
    let from = place.at;
    let shift = 0;
    for (const wait of place.waits) {
      const at = place.at + wait.sample + shift;
      if (at > from) out.push({ start: from, end: at, kind });
      from = at + wait.samples;
      shift += wait.samples;
    }
    if (place.at + place.length > from) out.push({ start: from, end: place.at + place.length, kind });
  });
  for (const clip of timeline.clips) out.push({ start: clip.at, end: clip.at + clip.samples, kind: "speech" });
  return out;
}
