//! The music bed: a few looped stems under the narration. Its level comes from the loudness of the
//! narration, its balance from the sound of the voice, and its ducks from the timeline.
//!
//! A bed is one take of each instrument of a stem library. All takes have the same key, tempo,
//! chords and loop length, so any choice of takes plays together. `pick` chooses the takes from
//! the project's seed, and `Bed::chapter` makes the music of one chapter.
//!
//! The music of a chapter is a pure function of the stems and of the chapter ([`BedChapter`]): where
//! the narration speaks and how loud it is, where the cards speak, the length, and the place of the
//! chapter in the video (`index` of `count`). The loop starts again at the start of each
//! chapter, so a chapter that plays alone (a click on a chapter in the web app) has the same music
//! as in the whole video. Two chapters join with a crossfade: the music of a chapter that is not
//! the last is `TAIL` seconds longer than the chapter, and fades out while the music of the next
//! chapter fades in (equal power).
//!
//! The instruments follow an arc across the chapters: each stem enters at its place of the video
//! (`Stem::enter`), so the bed starts with the pad and the bass and gets its other instruments
//! as the video goes on. The position of a chapter is `index / (count - 1)` (0 is the intro),
//! and a stem plays when the position is at its `enter` or after it; a video of one chapter plays
//! every stem. No set gets more gain, so the loudness of the bed rises with the arc: with the
//! library v0.1.0 of aula-ost, the pad and the bass are 1.3 LU under the full bed with no duck
//! (0.8 LU under speech) and the pad, the bass and the pulse are 0.9 LU under it (0.6 LU under
//! speech). An instrument that enters comes in with the crossfade of its chapter: it has no fade
//! of its own, and the loop starts again at each chapter, so it enters on a bar line.
//!
//! # The layers
//!
//! The sound of a chapter is two channels: the music and the narration. Each reason to change a channel is
//! one layer. This is the complete list, in the order in which they apply:
//!
//! | Layer | Channel | What it changes | Its place in the code |
//! | --- | --- | --- | --- |
//! | `Equalizer` | Music | The level of the mids and of the highs, for the whole chapter | `Bed::cuts`; the bands of each loop come from `Take::read` |
//! | `Arc` | Music, each instrument | On or off, for the whole chapter | `Loop::plays` |
//! | `Library` | Music, each instrument | The level | `instrument_db` |
//! | `Duck` | Music, each instrument | The level | `instrument_db`; its amount at a sample is a `Moment` (`fractions`, and `SilentCards` at a silent card) |
//! | `UnderVoice` | Music | The level | `Bed::part`; its value at a sample comes from `Level` |
//! | `Light` | Music | The level | `Bed::part` adds it to the decibels of `UnderVoice`; its amount at a sample is `lit` |
//! | `Fade` | Music | The level, down to silence | `Bed::part`; its values at a sample come from `Fades` |
//! | (none) | Narration | Nothing | The mix adds each sample as it is |
//! | `Headroom` | The sum of the two channels | The level | [`crate::mix::gain`], in [`crate::mix::chapter_sound`] and in `aula-sampler` |
//!
//! The layers of an instrument add up in decibels. The layers of the whole channel then multiply the sum of the
//! instruments, which is the same as a sum in decibels. A fade is a factor, because silence has no decibels.
//!
//! A new layer is one more row here, and one more term in `instrument_db` (a layer of each instrument) or in
//! `Bed::part` (a layer of a whole channel). `Equalizer` changes the samples of a loop, so `Bed::part` applies it
//! before the other layers. The list is fixed: a video cannot change it.
//!
//! # The level
//!
//! This is the layer `UnderVoice`. The bed is `UNDER_VOICE` LU under the voice that speaks, for each voice:
//! - the loudness of the bed is measured one time, when it loads: all its instruments, each with
//!   its duck of aula (`Stem::duck_reference_db`);
//! - the loudness of each cue is measured on the samples of its speech (LUFS), and
//!   counts as `QUIETEST_CUE` at the lowest and `LOUDEST_CUE` at the highest. The target of the
//!   bed is the distance under it;
//! - a chapter starts at the target of its first cue. From the start of each cue, the level moves to
//!   the target of the cue by `MOVE` decibels each second. When it is there, it stays, in the
//!   pauses too;
//! - at another speed ([`BedChapter::at_speed`]) the targets are the same, and the level moves as
//!   fast in real time.
//!
//! # The equalizer
//!
//! This is the layer `Equalizer`: the balance of the music fits the voice of the chapter, for each voice. There are two bands,
//! the mids (500 to 2,000 Hz) and the highs (over 4,800 Hz). In the other bands, the music is far under each voice.
//! - A band of the music is at least `BAND_UNDER_VOICE` decibels under the voice. When it is nearer, it goes down, by
//!   `DEEPEST_CUT` at most. It never goes up: the music gets darker with a darker voice.
//! - The level of the voice in a band is measured with the loudness of each cue ([`crate::loudness::levels`]). The voice of
//!   a chapter is the mean of its cues, and a long cue counts more. A chapter with no speech has no cut.
//! - The level of the music in a band is measured one time, when it loads, as its loudness is.
//! - In a chapter the gains do not change: the words of a cue change its highs more than another voice does. The next
//!   chapter comes with its gains in the crossfade.
//! - The distance is that of the mix of aula (`UNDER_VOICE`). A person who makes the music louder in the player gets the
//!   same balance.
//!
//! Each loop has its two bands as two more loops, and a chapter adds them with its gains. They have no shift of phase: the
//! filters go over the loop forward and then backward.
//!
//! # The ducks
//!
//! This is the layer `Duck`: the timeline gives it. The distance, the ducks and their times are the
//! [`Mix`] of the bed, which the caller gives (the player's settings can change them, #1115);
//! `Mix::DEFAULT` has the values below (`UNDER_VOICE`, `HOLD`, `DUCK_LEAD`, `RELEASE_DELAY`,
//! `DUCK_RELEASE` and `CARD_DUCK`):
//! - under the speech of a paragraph or of a heading, and while a clip plays, the duck of the
//!   stem's instrument (`Stem::duck_db`): the instruments in the voice band go down more than
//!   the bass;
//! - a pause shorter than `HOLD` seconds between two spans keeps the duck. This joins the
//!   sentences and the paragraphs, and it joins a card (a heading) with the speech after it, so
//!   the music does not go up after a heading;
//! - a card with no speech near it (the title of a video with no hook) has `CARD_DUCK` while it is spoken;
//! - under a silent card, the music rises to `CARD_DUCK` (see below);
//! - the duck starts `DUCK_LEAD` seconds before the speech and is full at its first word. It
//!   stays full for `RELEASE_DELAY` seconds after the speech, then ends over `DUCK_RELEASE`
//!   seconds. Both ramps follow the curve 3t² − 2t³ in decibels (`smooth`): they start and end
//!   with no corner. A pause shorter than 6.5 seconds (0.5 + 5 + 1) does not reach the full level;
//! - in a long pause, no duck.
//!
//! # The silent card
//!
//! When nobody speaks the card of a chapter, the music rises there, and a viewer hears that a new part starts
//! (`SilentCards`). `HOLD` does not join the words on its two sides:
//! - after the last word of a chapter, the level goes from the duck to `CARD_DUCK` in `CARD_RISE` seconds. It is there at
//!   the end of the chapter. When the pause at the end is longer, the rise is still at its end;
//! - the level stays at `CARD_DUCK` under the card, also when the card of a project is longer;
//! - `DUCK_LEAD` seconds before the first word or clip, it goes down to the duck, and it is there when that starts;
//! - the title has `CARD_DUCK` already, spoken or silent. When no hook comes after it, the level stays there to the card of
//!   chapter 1;
//! - two chapters are made apart, and their levels are the same where they meet. So each chapter takes, for
//!   its side of the other one, the usual pause `CARD_RISE` or the first word or clip of the next chapter ([`SilentCard`]);
//! - the tail of a chapter follows the card of the next one, and goes down before its first word or clip;
//! - at another speed, both ramps take as long in real time. At a fast speed they meet: the music rises less, and it is
//!   low at the first word.
//!
//! # The light
//!
//! This is the layer `Light`: while the camera has a light or a focus on a part of the picture, the music is
//! 6 decibels (`LIGHT`) lower, so the voice is easier to hear. The two together are one span. The timeline gives
//! the spans, and here a light is one of the two:
//! - from the start of the light, the level goes down for `LIGHT_FADE` seconds. From its end, it comes back for as
//!   long. Both ways follow `smooth` in decibels. A light of 2 seconds makes the music at most
//!   4.3 decibels lower;
//! - a pause shorter than `HOLD` seconds between two lights keeps the level down;
//! - how strong the light is does not count, and a camera move is no light;
//! - a light at the end of the chapter keeps the level down to the end. The next chapter starts with no light;
//! - at another speed, the two ways take as long in real time.
//!
//! # The other layers
//!
//! With the library v0.1.0 of aula-ost, the full bed is about 10 LU louder with no duck than under
//! speech (`crates/aula-narration/src/tests/music.rs` measures both).
//!
//! `Fade`: the first chapter fades in over `FADE_IN` seconds. The last chapter fades out over
//! `FADE_OUT` seconds, and the fade starts after the last word: when the chapter has less than
//! `FADE_OUT` seconds after its last word, the fade is shorter.
//!
//! The code uses only additions, multiplications, divisions and square roots, which give the same
//! bits on every machine. It calls no `exp`, `log`, `sin` or `pow` of the platform: [`decibels`] and
//! [`crate::loudness`] have their own polynomials, and the filters are those of `aula-kernels`.

use std::ops::Range;
use std::sync::Arc;

use aula_diagnostic::count;
use aula_kernels::{Biquad, Filter, decibels};

use crate::loudness::{Levels, bands, loudness, mean_decibels};
use crate::resample::Resampler;
use aula_timing::timeline::Piece;
use aula_timing::{Clock, FPS, SAMPLE_RATE};
use serde::Serialize;

/// Samples per second of the files of the stem library.
pub(crate) const STEM_RATE: u32 = 24_000;
/// The clock of the bed.
const CLOCK: Clock = Clock { rate: SAMPLE_RATE, fps: FPS };
/// The distance of the bed under the voice while the narrator speaks, in LU: it is over the 20 dB
/// that WCAG 2.2 (1.4.7) asks for, so the voice stays clear.
const UNDER_VOICE: f64 = 28.0;
/// The least distance of a band of the music under the voice, in decibels. At 15 dB or more, a sound takes nothing from
/// the speech in a band (the Speech Intelligibility Index, ANSI S3.5).
const BAND_UNDER_VOICE: f64 = 15.0;
/// The most that a band of the music goes down, in decibels: a band where the voice has nearly nothing does not become
/// silent.
const DEEPEST_CUT: f64 = -10.0;
/// The loudness that a quieter cue counts as, in LUFS.
const QUIETEST_CUE: f64 = -32.0;
/// The loudness that a louder cue counts as, in LUFS.
const LOUDEST_CUE: f64 = -14.0;
/// How fast the level of the bed moves to the target of a cue, in decibels for each second.
const MOVE: f64 = 0.5;
/// Seconds of the shortest pause between two spans in which the duck ends.
const HOLD: f64 = 4.0;
/// Seconds that the duck starts before the speech: it is full at the speech start.
const DUCK_LEAD: f64 = 1.0;
/// Seconds that the duck stays full after the speech, before it starts to end.
const RELEASE_DELAY: f64 = 0.5;
/// Seconds that the duck takes to end, after `RELEASE_DELAY`.
const DUCK_RELEASE: f64 = 5.0;
/// The duck of every stem under the speech of a card with no speech near it (the title), in
/// decibels.
const CARD_DUCK: f64 = -6.0;

/// Seconds that the music takes to rise to `CARD_DUCK` at the end of a chapter, before a silent card. It is the time from
/// the end of the last speech to the end of the chapter, when its last paragraph has no pause of its own: 1 second of silence
/// less the margin after the speech.
/// A test compares it with the pauses of `aula-script`.
pub const CARD_RISE: f64 = 0.8;

/// The level of the layer `Light`, in decibels.
const LIGHT: f64 = -6.0;
/// The seconds in which the music goes to `LIGHT`, and the seconds in which it comes back. Not more than `HOLD`: a
/// way back ends before the next way down.
const LIGHT_FADE: f64 = 4.0;

/// The duck of the pulse under speech and clips, in decibels.
const PULSE_DUCK: f64 = -14.0;
/// The duck of the piano under speech and clips, in decibels.
const PIANO_DUCK: f64 = -12.0;
/// The duck of the pad under speech and clips, in decibels.
const PAD_DUCK: f64 = -11.0;
/// The duck of the bass under speech and clips, in decibels.
const BASS_DUCK: f64 = -6.0;

/// The duck of each instrument of a bed under speech and clips, in decibels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ducks {
    /// The duck of the pulse, in decibels.
    pub pulse: f64,
    /// The duck of the piano, in decibels.
    pub piano: f64,
    /// The duck of the pad, in decibels.
    pub pad: f64,
    /// The duck of the bass, in decibels.
    pub bass: f64,
}

impl Ducks {
    /// The duck of aula: `PULSE_DUCK`, `PIANO_DUCK`, `PAD_DUCK` and `BASS_DUCK`.
    pub const DEFAULT: Ducks =
        Ducks { pulse: PULSE_DUCK, piano: PIANO_DUCK, pad: PAD_DUCK, bass: BASS_DUCK };
}

/// One instrument of a track of the library: its name, its level in decibels, its duck under
/// speech and clips, and the place where it enters the arc of the chapters.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Instrument {
    /// The name of the instrument: `pulse`, `piano`, `pad` or `bass`.
    pub name: &'static str,
    /// The level of the instrument in the library, in decibels.
    pub gain_db: f64,
    /// The duck of the instrument under speech and clips, in decibels.
    pub duck_db: f64,
    /// Where the instrument enters in the arc of the chapters: the position of the video, from 0
    /// to 1, from which it plays (0 plays in every chapter).
    pub enter: f64,
}

/// One track of the stem library: its id, the length of the loops of its files in samples, and its
/// instruments, in the order of a bed.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Track {
    /// The id of the track.
    pub id: &'static str,
    /// The length of each loop of the track, in samples at `STEM_RATE`.
    pub loop_samples: u32,
    /// The instruments of the track, in the order of a bed.
    pub instruments: &'static [Instrument],
}

/// The instruments of a track, in the order of a bed: pulse, piano, pad, bass.
macro_rules! instruments {
    ($pulse:expr, $piano:expr, $pad:expr, $bass:expr) => {
        &[
            Instrument { name: "pulse", gain_db: $pulse, duck_db: PULSE_DUCK, enter: 0.25 },
            Instrument { name: "piano", gain_db: $piano, duck_db: PIANO_DUCK, enter: 0.5 },
            Instrument { name: "pad", gain_db: $pad, duck_db: PAD_DUCK, enter: 0.0 },
            Instrument { name: "bass", gain_db: $bass, duck_db: BASS_DUCK, enter: 0.0 },
        ]
    };
}

/// The id of the track in F major, 125 BPM.
pub(crate) const MAJOR_125: &str = "major-125";
/// The id of the track in E minor, 93.75 BPM.
pub(crate) const MINOR_94: &str = "minor-94";
/// The id of the track in D major, 107.14 BPM.
pub(crate) const MAJOR_107: &str = "major-107";

/// The tracks of the stem library, in the order of the release.
const TRACKS: [Track; 3] = [
    Track {
        id: MAJOR_125,
        loop_samples: 737_280,
        instruments: instruments!(-13.39, -8.84, -3.99, -12.0),
    },
    Track {
        id: MINOR_94,
        loop_samples: 983_040,
        instruments: instruments!(-12.89, -9.0, -7.75, -12.0),
    },
    Track {
        id: MAJOR_107,
        loop_samples: 860_160,
        instruments: instruments!(-14.0, -9.0, -12.0, -12.0),
    },
];

/// The track `id`, if the library has it.
pub(crate) fn track(id: &str) -> Option<&'static Track> {
    TRACKS.iter().find(|track| track.id == id)
}

/// The values of the mix of a bed: its distance under the voice, its card duck and the times of its duck. The duck of
/// each instrument is `Stem::duck_db`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mix {
    /// The distance of the bed under the voice while the narrator speaks, in LU, with the ducks of
    /// aula. Another duck of an instrument changes the bed under speech, and not in a long pause.
    pub under_voice: f64,
    /// Seconds of the shortest pause between two spans in which the duck ends.
    pub hold: f64,
    /// Seconds that the duck starts before the speech.
    pub duck_lead: f64,
    /// Seconds that the duck stays full after the speech.
    pub release_delay: f64,
    /// Seconds that the duck takes to end, after the release delay.
    pub duck_release: f64,
    /// The duck of every stem under a card with no speech near it, in decibels.
    pub card_duck: f64,
}

impl Mix {
    /// The mix of aula: `UNDER_VOICE`, `HOLD`, `DUCK_LEAD`, `RELEASE_DELAY`, `DUCK_RELEASE` and
    /// `CARD_DUCK`.
    pub const DEFAULT: Mix = Mix {
        under_voice: UNDER_VOICE,
        hold: HOLD,
        duck_lead: DUCK_LEAD,
        release_delay: RELEASE_DELAY,
        duck_release: DUCK_RELEASE,
        card_duck: CARD_DUCK,
    };
}

/// The value of a sample of 1 in a stem.
const FULL: f64 = 32_768.0;
/// Seconds of the crossfade between the music of two chapters.
const TAIL: f64 = 2.0;
/// Seconds of the fade in at the start of the first chapter.
const FADE_IN: f64 = 4.0;
/// Seconds of the fade out at the end of the last chapter, after its last word.
const FADE_OUT: f64 = 5.0;

/// One take of an instrument: its loop, and the bands of the loop. They do not depend on the mix, so each bed of the same
/// takes shares them.
#[derive(Debug)]
pub struct Take {
    /// The loop: mono 16-bit samples at [`SAMPLE_RATE`]. Sample `n` of a chapter is sample `n % len` of
    /// the loop.
    samples: Vec<i16>,
    /// The mids and the highs of the loop.
    bands: [Vec<i16>; 2],
}

impl Take {
    /// The take with the loop `samples`, at [`SAMPLE_RATE`].
    fn made(samples: Vec<i16>) -> Arc<Take> {
        let bands = bands().map(|filters| band(&samples, &filters));
        Arc::new(Take { samples, bands })
    }

    /// The take with the loop `samples`, at the rate of the narration.
    #[cfg(any(test, feature = "test-support"))]
    pub fn new(samples: Vec<i16>) -> Arc<Take> {
        Take::made(samples)
    }

    /// The take of the WAV file `wav` of the track `track`. An error names the file `name`: the library has no such track, or it is
    /// not a mono 16-bit file with the rate of the library and the length of a loop of the track.
    pub fn read(track: &str, name: &str, wav: &[u8]) -> Result<Arc<Take>, String> {
        let samples = stem_samples(track, wav)
            .map_err(|why| format!("the stem {name} is not a stem of the music library: {why}"))?;
        Take::of_stem(&samples)
    }

    /// The take with the loop `samples` of a file of the library, at `STEM_RATE`. The filter reads the end of the loop
    /// before its start and the start after its end, so the loop keeps no seam. An error when the loop is empty.
    fn of_stem(samples: &[i16]) -> Result<Arc<Take>, String> {
        if samples.is_empty() {
            return Err("a stem of the music bed has no samples".into());
        }
        let resampler = Resampler::new(STEM_RATE, SAMPLE_RATE as u32)?;
        let count = resampler.length(samples.len());
        let (from, to) = resampler.reads(0, count);
        let looped = |n: isize| f32::from(samples[n.rem_euclid(samples.len() as isize) as usize]);
        let input: Vec<f32> = (from..to).map(looped).collect();
        let own = resampler.resample(&input, from, 0, count);
        Ok(Take::made(own.into_iter().map(|sample| sample.round() as i16).collect()))
    }
}

/// The samples of the WAV file `wav` of a stem of the track `track`: mono, at `STEM_RATE`, and as long as a loop of the
/// track.
fn stem_samples(track: &str, wav: &[u8]) -> Result<Vec<i16>, String> {
    let Some(track) = self::track(track) else {
        return Err(format!("the library has no track {track}"));
    };
    let aula_media::Pcm { rate, channels, samples } = aula_media::pcm_samples(wav)?;
    if channels != 1 {
        return Err("not mono".into());
    }
    if rate != STEM_RATE {
        return Err(format!("not {} samples a second", count(STEM_RATE)));
    }
    if samples.len() != track.loop_samples as usize {
        return Err(format!("{} samples, not {}", count(samples.len()), count(track.loop_samples)));
    }
    Ok(samples)
}

/// One stem of a bed: one take of one instrument.
#[derive(Clone, Debug)]
pub(crate) struct Stem {
    /// Its take.
    pub take: Arc<Take>,
    /// The level of the instrument in the library, in decibels.
    pub gain_db: f64,
    /// The duck of the instrument under speech and clips, in decibels.
    pub duck_db: f64,
    /// The duck of the instrument in the mix of aula (`Instrument::duck_db`), in decibels: the
    /// loudness of the bed is measured with it.
    pub duck_reference_db: f64,
    /// Where the instrument enters in the arc of the chapters: the position of the video, from 0
    /// to 1, from which it plays (0 plays in every chapter). A video of one chapter plays every
    /// instrument.
    pub enter: f64,
}

/// What a span of the timeline is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum SpanKind {
    /// The speech of the title or of a heading.
    Card,
    /// The speech of a paragraph, or a clip that plays.
    Speech,
    /// The light or the focus of the camera is on.
    Light,
}

/// One span of a chapter's timeline, in samples from the chapter start: `start..end`.
#[derive(Clone, Copy, Debug)]
struct Span {
    /// The first sample.
    pub start: u32,
    /// The sample after the last.
    pub end: u32,
    /// What it is.
    pub kind: SpanKind,
}

/// The speech of one cue of a chapter.
#[derive(Clone, Copy, Debug)]
struct Voice {
    /// The sample of the chapter where the cue starts.
    at: u32,
    /// The number of its samples at the speed 1.
    samples: u32,
    /// The levels of its samples.
    levels: Levels,
}

/// One chapter, as the bed needs it: where a person speaks and how loud, where a clip plays, and where the camera has a light.
#[derive(Clone, Debug)]
pub struct BedChapter {
    /// The samples of the chapter, with its waits.
    length: u32,
    /// The place of the chapter in the video: 0 is the first chapter (the intro), which fades
    /// in. With `count` it gives the instruments of the arc (`Stem::enter`).
    index: u32,
    /// The number of chapters of the video, the intro included. The chapter `count - 1` is
    /// the last: it fades out, and has no tail.
    count: u32,
    /// The spans of speech, of cards and of clips.
    spans: Vec<Span>,
    /// The spans in which the light or the focus of the camera is on.
    lights: Vec<Span>,
    /// Each cue with speech, in the order of their starts.
    voices: Vec<Voice>,
    /// Its card, when nobody speaks it.
    silent_card: Option<SilentCard>,
    /// True when the chapter before has a paragraph ([`ChapterPlace::paragraph_before`]).
    paragraph_before: bool,
    /// That of the next chapter ([`ChapterPlace::silent_next`]).
    silent_next: Option<SilentCard>,
    /// The samples of `CARD_RISE` on the timeline of the chapter.
    card_rise: u32,
}

/// The place of a chapter in its video.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
pub struct ChapterPlace {
    /// Its index: 0 is the intro.
    pub index: u32,
    /// The number of chapters of the video, with the intro.
    pub count: u32,
    /// Whether the chapter before has a paragraph. False for the first chapter, and for one after an intro that is only the
    /// title.
    pub paragraph_before: bool,
    /// The card of the next chapter, when nobody speaks it. None for the last chapter.
    pub silent_next: Option<SilentCard>,
}

/// The card of a chapter that nobody speaks.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
pub struct SilentCard {
    /// The sample of the chapter where its first speech or its first clip starts: the music is down there. None when it has none.
    pub sound: Option<u32>,
}

impl SilentCard {
    /// That of a chapter. Each of `cues` is the pieces of its speech, and the first one is the card. Each of `clips` is the
    /// first sample of a clip. None when somebody speaks the card.
    fn of<'a>(
        cues: impl IntoIterator<Item = &'a [Piece]>,
        clips: impl IntoIterator<Item = u32>,
    ) -> Option<SilentCard> {
        let mut cues = cues.into_iter();
        if !cues.next()?.is_empty() {
            return None;
        }
        let spoken = cues.flatten().filter(|piece| piece.samples > 0).map(|piece| piece.at as u32);
        Some(SilentCard { sound: spoken.chain(clips).min() })
    }
}

impl ChapterPlace {
    /// The place of each chapter of a video. Each of `chapters`, in order, has the pieces of the speech of its cues, and the first
    /// sample of each of its clips.
    pub fn of_all<'a, Cues, Clips>(
        chapters: impl IntoIterator<Item = (Cues, Clips)>,
    ) -> Vec<ChapterPlace>
    where
        Cues: IntoIterator<Item = &'a [Piece], IntoIter: Clone>,
        Clips: IntoIterator<Item = u32>,
    {
        let chapter = |(cues, clips): (Cues, Clips)| {
            let cues = cues.into_iter();
            (cues.clone().nth(1).is_some(), SilentCard::of(cues, clips))
        };
        let chapters: Vec<_> = chapters.into_iter().map(chapter).collect();
        let place = |index: usize| ChapterPlace {
            index: index as u32,
            count: chapters.len() as u32,
            paragraph_before: index > 0 && chapters[index - 1].0,
            silent_next: chapters.get(index + 1).and_then(|&(_, card)| card),
        };
        (0..chapters.len()).map(place).collect()
    }
}

impl BedChapter {
    /// The chapter at `place` of a video, with `length` samples. Each of `cues` has the pieces of its speech and the levels
    /// of that speech ([`crate::loudness::levels`]), or no piece when nobody speaks it; the first one is the title or the heading. Each of `clips` and of `lights`
    /// has its first sample and the sample after its last one.
    pub fn new<'a>(
        length: u32,
        ChapterPlace { index, count, paragraph_before, silent_next }: ChapterPlace,
        cues: impl IntoIterator<Item = (&'a [Piece], Levels)>,
        clips: impl IntoIterator<Item = (u32, u32)>,
        lights: impl IntoIterator<Item = (u32, u32)>,
    ) -> BedChapter {
        let (cues, clips): (Vec<_>, Vec<_>) =
            (cues.into_iter().collect(), clips.into_iter().collect());
        let silent_card =
            SilentCard::of(cues.iter().map(|&(pieces, _)| pieces), clips.iter().map(|clip| clip.0));
        let (mut spans, mut voices) = (Vec::new(), Vec::new());
        for (number, (pieces, levels)) in cues.into_iter().enumerate() {
            let kind = if number == 0 { SpanKind::Card } else { SpanKind::Speech };
            let spoken = pieces.iter().filter(|piece| piece.samples > 0);
            spans.extend(spoken.map(|piece| Span {
                start: piece.at as u32,
                end: (piece.at + piece.samples) as u32,
                kind,
            }));
            // The music does not change for a cue that nobody speaks.
            let Some(first) = pieces.first() else { continue };
            voices.push(Voice {
                at: first.at as u32,
                samples: pieces.iter().map(|piece| piece.samples).sum::<i64>() as u32,
                levels,
            });
        }
        let of = |kind: SpanKind| move |(start, end): (u32, u32)| Span { start, end, kind };
        spans.extend(clips.into_iter().map(of(SpanKind::Speech)));
        let lights = lights.into_iter().map(of(SpanKind::Light)).collect();
        BedChapter {
            length,
            index,
            count,
            spans,
            lights,
            voices,
            silent_card,
            paragraph_before,
            silent_next,
            card_rise: card_rise(),
        }
    }

    /// True for the last chapter of the video.
    fn last(&self) -> bool {
        self.index >= self.count.saturating_sub(1)
    }

    /// The timeline of this chapter when it plays at `speed` (issue #1247): the length, each
    /// span, each light and the start of each voice divided by `speed`, to the nearest sample. The music of the player at a speed is the
    /// music of this timeline: the loop plays at its own tempo, and the ducks stay under the
    /// speech, which is `1 / speed` as long.
    pub fn at_speed(&self, speed: f64) -> BedChapter {
        let scale = |n: u32| (f64::from(n) / speed).round() as u32;
        let card = |SilentCard { sound }: SilentCard| SilentCard { sound: sound.map(scale) };
        let scaled = |spans: &[Span]| {
            let scaled = |s: &Span| Span { start: scale(s.start), end: scale(s.end), kind: s.kind };
            spans.iter().map(scaled).collect()
        };
        BedChapter {
            length: scale(self.length),
            index: self.index,
            count: self.count,
            spans: scaled(&self.spans),
            lights: scaled(&self.lights),
            voices: self.voices.iter().map(|v| Voice { at: scale(v.at), ..*v }).collect(),
            silent_card: self.silent_card.map(card),
            paragraph_before: self.paragraph_before,
            silent_next: self.silent_next.map(card),
            card_rise: scale(self.card_rise),
        }
    }
}

/// The samples of `CARD_RISE` at the speed 1.
fn card_rise() -> u32 {
    CLOCK.samples(CARD_RISE) as u32
}

/// The duck of a chapter at the silent cards on its two sides. The samples of each ramp are those of real time.
struct SilentCards {
    /// From the start of the chapter to its first speech or clip, under its own card. Empty with no silent card.
    own: Range<i64>,
    /// From the end of its last speech to the end of its tail. Empty with no silent card after it.
    next: Range<i64>,
    /// The samples where the rise before each of the two starts. None when the level is that of a card before it too.
    rises: [Option<i64>; 2],
    /// The samples of the first speech or clip after each of the two. None when there is none.
    sounds: [Option<i64>; 2],
    /// The samples of the rise and of the way down.
    ramps: [f64; 2],
}

impl SilentCards {
    /// Those of `chapter`, whose music has `total` samples.
    fn of(chapter: &BedChapter, total: usize, mix: &Mix) -> SilentCards {
        let (length, total) = (i64::from(chapter.length), total as i64);
        let ramps = [CARD_RISE, mix.duck_lead].map(|seconds| CLOCK.samples(seconds));
        let quiet = i64::from(chapter.card_rise);
        // At a slow speed, the rise is at the end of the silence.
        let quiet = quiet.min(ramps[0]);
        let last = chapter.spans.iter().max_by_key(|span| span.end);
        // A card with no speech after it goes to the card of the next chapter, or to the end.
        let rest = if chapter.silent_next.is_some() { length } else { total };
        let sound = |card: Option<SilentCard>| card.and_then(|card| card.sound).map(i64::from);
        let first = sound(chapter.silent_card);
        let own = if chapter.silent_card.is_some() { 0..first.unwrap_or(rest) } else { 0..0 };
        // Under the title, the music has the level of a card already.
        let before = chapter.paragraph_before.then_some(-quiet);
        let end = last.map_or(length, |span| i64::from(span.end));
        let next = if chapter.silent_next.is_some() { end..total } else { 0..0 };
        let after =
            last.filter(|span| span.kind == SpanKind::Speech).map(|_| end.max(length - quiet));
        SilentCards {
            own,
            next,
            rises: [before, after],
            sounds: [first, sound(chapter.silent_next).map(|sound| length + sound)],
            ramps: ramps.map(|samples| samples as f64),
        }
    }

    /// How much of the speech duck applies at sample `n`. The rest is the duck of a card. None when no silent card is near.
    fn at(&self, n: usize) -> Option<f64> {
        let n = n as i64;
        let side = [&self.own, &self.next].iter().position(|one| one.contains(&n))?;
        let part = |from: i64, ramp: f64| smooth(((n - from) as f64 / ramp).clamp(0.0, 1.0));
        let [rise, fall] = self.ramps;
        let before = self.rises[side].map_or(0.0, |from| 1.0 - part(from, rise));
        let after = self.sounds[side].map_or(0.0, |sound| part(sound - fall as i64, fall));
        Some(before.max(after))
    }
}

/// How much of the layer `Duck` applies at one sample, 0 to 1.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Moment {
    /// Under speech and clips.
    speech: f64,
    /// Under a card with no speech near it.
    card: f64,
    /// Under a silent card. It goes up as `speech` goes down, so the level goes from the one duck to the other.
    silent: f64,
}

/// The layers of one instrument at `moment`, in decibels.
fn instrument_db(stem: &Loop, moment: &Moment, mix: &Mix) -> f64 {
    let library = stem.gain_db;
    // Under speech and under a card, the lower one of the two.
    let duck = (moment.speech * stem.duck_db).min(moment.card * mix.card_duck);
    library + duck + moment.silent * mix.card_duck
}

/// One stem of a loaded bed: its take, and its levels.
#[derive(Clone, Debug)]
struct Loop {
    take: Arc<Take>,
    gain_db: f64,
    duck_db: f64,
    enter: f64,
}

impl Loop {
    /// The layer `Arc`: true when the instrument plays in `chapter`. The position of the chapter in the video is
    /// `index / (count - 1)`, and an instrument plays from its `enter` on. The values of the library (0, 0.25 and 0.5)
    /// are exact, so every machine gives the same chapters. A video of one chapter plays every instrument.
    fn plays(&self, chapter: &BedChapter) -> bool {
        let span = f64::from(chapter.count.saturating_sub(1));
        chapter.count == 1 || f64::from(chapter.index) >= self.enter * span
    }
}

/// The stems of one bed, checked (all have the same loop length), with their bands, its levels, and its
/// mix. A clone shares the loops.
#[derive(Clone, Debug)]
pub struct Bed {
    loops: Arc<[Loop]>,
    /// The loudness of all the stems at the level 0 dB, with the ducks of aula, in LUFS.
    loudness: f64,
    /// The level of its mids and of its highs over `loudness`, in decibels.
    bands: [f64; 2],
    mix: Mix,
}

impl Bed {
    /// The bed of the track `track` with `stems`, one take of each of its instruments in their order, and the mix `mix`
    /// with the ducks `ducks`. An error when the library has no such track, when there is not one stem for each
    /// instrument, and for the errors of `Bed::new`.
    pub fn of(track: &str, stems: Vec<Arc<Take>>, mix: Mix, ducks: &Ducks) -> Result<Bed, String> {
        let found =
            self::track(track).ok_or_else(|| format!("the music library has no track {track}"))?;
        if stems.len() != found.instruments.len() {
            return Err("a music bed has one stem for each instrument".into());
        }
        let stem = |(take, instrument): (Arc<Take>, &Instrument)| {
            let duck_db = match instrument.name {
                "pulse" => ducks.pulse,
                "piano" => ducks.piano,
                "pad" => ducks.pad,
                "bass" => ducks.bass,
                other => return Err(format!("the music library has no instrument {other}")),
            };
            Ok(Stem {
                take,
                gain_db: instrument.gain_db,
                duck_db,
                duck_reference_db: instrument.duck_db,
                enter: instrument.enter,
            })
        };
        let stems = stems.into_iter().zip(found.instruments).map(stem);
        Bed::new(stems.collect::<Result<_, _>>()?, mix)
    }

    /// A bed of `stems` with the mix `mix`. An error when there is no stem, when
    /// a stem is empty, when two stems have loops of different lengths, or when the stems have
    /// no sound.
    pub(crate) fn new(stems: Vec<Stem>, mix: Mix) -> Result<Bed, String> {
        let first = stems.first().ok_or("a music bed needs one stem or more")?;
        let len = first.take.samples.len();
        if len == 0 {
            return Err("a stem of the music bed has no samples".into());
        }
        if stems.iter().any(|s| s.take.samples.len() != len) {
            return Err("the stems of a music bed must have loops of the same length".into());
        }
        let loops: Arc<[Loop]> = stems
            .iter()
            .map(|s| Loop {
                take: Arc::clone(&s.take),
                gain_db: s.gain_db,
                duck_db: s.duck_db,
                enter: s.enter,
            })
            .collect::<Vec<_>>()
            .into();
        // Whole loops, one second or more: a loop can be shorter than a block of the measure.
        let mut whole = vec![0.0f32; len * (SAMPLE_RATE as usize).div_ceil(len)];
        for (stem, played) in stems.iter().zip(loops.iter()) {
            let gain = decibels(stem.gain_db + stem.duck_reference_db);
            for (n, value) in whole.iter_mut().enumerate() {
                *value += (f64::from(played.take.samples[n % len]) / FULL * gain) as f32;
            }
        }
        let loudness = loudness(&whole);
        if loudness == f64::NEG_INFINITY {
            return Err("the stems of the music bed have no sound".into());
        }
        drop(whole);
        let gains: Vec<f64> =
            stems.iter().map(|s| decibels(s.gain_db + s.duck_reference_db) / FULL).collect();
        let bands = [0, 1].map(|band| {
            let sample = |n: usize| -> f64 {
                loops
                    .iter()
                    .zip(&gains)
                    .map(|(one, gain)| f64::from(one.take.bands[band][n]) * gain)
                    .sum()
            };
            let power = (0..len).map(|n| sample(n) * sample(n)).sum::<f64>() / len as f64;
            mean_decibels(power) - loudness
        });
        Ok(Bed { loops, loudness, bands, mix })
    }

    /// One loop of the bed alone: each instrument at its level in the library, plus `gain_db` decibels. It is the music of a
    /// video with no speech, out of the fades, at another gain.
    #[must_use]
    pub fn alone(&self, gain_db: f64) -> Vec<f32> {
        let mut out = vec![0.0f32; self.loops.first().map_or(0, |one| one.take.samples.len())];
        for stem in self.loops.iter() {
            let gain = decibels(stem.gain_db + gain_db) / FULL;
            for (value, &sample) in out.iter_mut().zip(&stem.take.samples) {
                *value += (f64::from(sample) * gain) as f32;
            }
        }
        out
    }

    /// The level of the bed under a cue of `loudness` LUFS, in decibels.
    fn target(&self, loudness: f64) -> f64 {
        loudness.clamp(QUIETEST_CUE, LOUDEST_CUE) - self.mix.under_voice - self.loudness
    }

    /// The gains of the mids and of the highs in `chapter`, in decibels.
    #[cfg(any(test, feature = "test-support"))]
    pub fn equalizer(&self, chapter: &BedChapter) -> [f64; 2] {
        self.cuts(chapter)
    }

    /// The layer `Equalizer`: the gains of the mids and of the highs in `chapter`, in decibels.
    fn cuts(&self, chapter: &BedChapter) -> [f64; 2] {
        let samples: f64 = chapter.voices.iter().map(|voice| f64::from(voice.samples)).sum();
        if samples == 0.0 {
            return [0.0; 2];
        }
        let voice = |level: fn(&Levels) -> f64| {
            let cues = chapter.voices.iter();
            cues.map(|one| level(&one.levels) * f64::from(one.samples)).sum::<f64>() / samples
        };
        let voice = [voice(|levels| levels.mids), voice(|levels| levels.highs)];
        [0, 1].map(|band| {
            let distance = voice[band] - self.bands[band] + UNDER_VOICE;
            (distance - BAND_UNDER_VOICE).clamp(DEEPEST_CUT, 0.0)
        })
    }

    /// The samples of the music of `chapter`: its own, and `TAIL` seconds more when it is not the last chapter.
    pub fn samples(chapter: &BedChapter) -> usize {
        let tail = if chapter.last() { 0 } else { CLOCK.samples(TAIL) };
        chapter.length as usize + tail as usize
    }

    /// The music of `chapter`: [`Bed::samples`]. Only the stems of the arc that play in the chapter are in it.
    pub(crate) fn chapter(&self, chapter: &BedChapter) -> Vec<f32> {
        self.part(chapter, 0..Bed::samples(chapter))
    }

    /// The samples `range` of the music of `chapter`, with the bits that they have in `Bed::chapter`. It needs
    /// the levels of all the cues of the chapter.
    pub fn part(&self, chapter: &BedChapter, range: Range<usize>) -> Vec<f32> {
        let total = Bed::samples(chapter);
        let (speech, card) = fractions(&chapter.spans, total, &range, &CLOCK, &self.mix);
        let silent = SilentCards::of(chapter, total, &self.mix);
        let mut out = vec![0.0f32; range.len()];
        let [mids, highs] = self.cuts(chapter).map(|db| decibels(db) - 1.0);
        // The layers of each instrument.
        for stem in self.loops.iter().filter(|stem| stem.plays(chapter)) {
            let len = stem.take.samples.len();
            let [own, own_mids, own_highs] =
                [&stem.take.samples, &stem.take.bands[0], &stem.take.bands[1]];
            let mut seen = Moment { speech: f64::NAN, card: f64::NAN, silent: f64::NAN };
            let mut gain = 0.0;
            for ((n, value), (&speech, &card)) in
                range.clone().zip(&mut out).zip(speech.iter().zip(&card))
            {
                let moment = match silent.at(n) {
                    Some(speech) => Moment { speech, card: 0.0, silent: 1.0 - speech },
                    None => Moment { speech, card, silent: 0.0 },
                };
                if moment != seen {
                    gain = decibels(instrument_db(stem, &moment, &self.mix)) / FULL;
                    seen = moment;
                }
                let at = n % len;
                let [own, mids_of, highs_of] =
                    [own, own_mids, own_highs].map(|one| f64::from(one[at]));
                *value += ((own + mids * mids_of + highs * highs_of) * gain) as f32;
            }
        }
        // The layers of the channel.
        let fades = Fades::of(chapter, total);
        let lights = joined(&chapter.lights, &CLOCK, HOLD);
        let mut level = self.level(chapter, range.start);
        let mut gain = (f64::NAN, 0.0);
        for (n, value) in range.zip(&mut out) {
            let level = level.at(n) + LIGHT * lit(&lights, n);
            if level != gain.0 {
                gain = (level, decibels(level));
            }
            let fades = fades.at(n);
            let factor = gain.1 * fades[0] * fades[1];
            *value = (f64::from(*value) * factor) as f32;
        }
        out
    }

    /// The level of the music of `chapter`, for its samples from `from` on. A chapter with no speech has the level of
    /// the quietest cue.
    fn level(&self, chapter: &BedChapter, from: usize) -> Level {
        let moves = chapter.voices.iter().map(|v| (v.at as usize, self.target(v.levels.loudness)));
        let moves: Vec<_> = moves.collect();
        let first = moves.first().map_or_else(|| self.target(QUIETEST_CUE), |one| one.1);
        let mut level = Level { moves, next: 0, start: 0, from: first, target: first };
        level.reach(from);
        level
    }
}

/// How much of the layer `Light` applies at sample `n`, 0 to 1. `lights` are the joined spans of the light.
fn lit(lights: &[(usize, usize, SpanKind)], n: usize) -> f64 {
    let Some(&(start, end, _)) = lights.iter().rfind(|one| one.0 <= n) else { return 0.0 };
    let gone = |from: usize| smooth(((n - from) as f64 / (LIGHT_FADE * SAMPLE_RATE)).min(1.0));
    gone(start) * (1.0 - if n > end { gone(end) } else { 0.0 })
}

/// The fades of the music of a chapter: one at its start and one at its end.
struct Fades {
    /// The first chapter of the video fades in from silence, and each other one crossfades.
    first: bool,
    /// The last chapter fades out to silence, and each other one crossfades in its tail.
    last: bool,
    /// The samples of the fade at the start.
    start: usize,
    /// The first sample of the fade at the end, and the sample after its last one.
    end: Range<usize>,
}

impl Fades {
    /// The fades of `chapter`, whose music has `total` samples.
    fn of(chapter: &BedChapter, total: usize) -> Fades {
        let (first, last) = (chapter.index == 0, chapter.last());
        let length = chapter.length as usize;
        // The fade out starts after the last word.
        let words_end = chapter.spans.iter().map(|s| s.end as usize).max().unwrap_or(0);
        let fade_out = length.saturating_sub(CLOCK.samples(FADE_OUT) as usize);
        let end = if last { fade_out.max(words_end.min(length)) } else { length };
        let start = CLOCK.samples(if first { FADE_IN } else { TAIL }) as usize;
        Fades { first, last, start, end: end..total }
    }

    /// The two factors at sample `n`: 1 out of the fade.
    fn at(&self, n: usize) -> [f64; 2] {
        let start = if n < self.start {
            let part = n as f64 / self.start as f64;
            if self.first { part } else { part.sqrt() }
        } else {
            1.0
        };
        let end = if n >= self.end.start {
            let samples = self.end.len() as f64;
            if self.last {
                (self.end.end - n) as f64 / samples
            } else {
                (1.0 - (n - self.end.start) as f64 / samples).sqrt()
            }
        } else {
            1.0
        };
        [start, end]
    }
}

/// The level of the music in a chapter: it moves to the target of each cue from the start of the cue on.
struct Level {
    /// The start and the target of each cue.
    moves: Vec<(usize, f64)>,
    /// The next one of them.
    next: usize,
    /// The start of the move in work, its first level and its target.
    start: usize,
    from: f64,
    target: f64,
}

impl Level {
    /// Goes to the last move that starts at sample `n` or before.
    fn reach(&mut self, n: usize) {
        while let Some(&(at, target)) = self.moves.get(self.next).filter(|one| one.0 <= n) {
            // A move starts from the level of the sample before it.
            self.from = if at > self.start { self.now(at - 1) } else { self.from };
            (self.start, self.target) = (at, target);
            self.next += 1;
        }
    }

    /// The level at sample `n` of the move in work.
    fn now(&self, n: usize) -> f64 {
        let moved = MOVE * (n - self.start) as f64 / SAMPLE_RATE;
        if self.target > self.from {
            (self.from + moved).min(self.target)
        } else {
            (self.from - moved).max(self.target)
        }
    }

    /// The level at sample `n`: each call has a later sample.
    fn at(&mut self, n: usize) -> f64 {
        self.reach(n);
        self.now(n)
    }
}

/// The band of the loop `samples` that `filters` let through. They go over the loop forward and then backward, so the band has
/// no shift of phase. Each time the loop is in its steady state: the filters first run over whole loops for one second or
/// more, and their impulse response is gone long before that.
fn band(samples: &[i16], filters: &[Biquad]) -> Vec<i16> {
    let len = samples.len();
    let warm = len * (SAMPLE_RATE as usize).div_ceil(len.max(1));
    let backward = |next: &dyn Fn(usize) -> f64| -> Vec<f32> {
        let mut run: Vec<_> = filters.iter().copied().map(Filter::new).collect();
        let mut out = vec![0.0; len];
        for n in 0..warm + len {
            let y = run.iter_mut().fold(next(n % len), |x, filter| filter.next(x));
            if n >= warm {
                out[warm + len - 1 - n] = y as f32;
            }
        }
        out
    };
    let once = backward(&|n| samples[n].into());
    backward(&|n| once[n].into()).iter().map(|x| x.round() as i16).collect()
}

/// The curve of the ramps: 3t² − 2t³ for t in 0..=1. It goes from 0 to 1 with a slope of 0 at
/// both ends, and its steepest slope is 1.5 (at t = 0.5).
fn smooth(t: f64) -> f64 {
    t * t * (3.0 - 2.0 * t)
}

/// The spans, in order, with each pause shorter than `hold` seconds between two spans filled:
/// one span from the start of the first to the end of the last. A joined span with speech in it
/// is speech; a card with no speech near it stays a card.
fn joined(spans: &[Span], clock: &Clock, hold: f64) -> Vec<(usize, usize, SpanKind)> {
    let mut parts: Vec<(usize, usize, SpanKind)> = spans
        .iter()
        .map(|s| (s.start as usize, (s.end as usize).max(s.start as usize), s.kind))
        .collect();
    parts.sort_unstable_by_key(|&(start, end, _)| (start, end));
    let hold = clock.samples(hold) as usize;
    let mut out: Vec<(usize, usize, SpanKind)> = Vec::with_capacity(parts.len());
    for (start, end, kind) in parts {
        match out.last_mut() {
            Some(last) if start < last.1 + hold => {
                last.1 = last.1.max(end);
                if kind == SpanKind::Speech {
                    last.2 = SpanKind::Speech;
                }
            }
            _ => out.push((start, end, kind)),
        }
    }
    out
}

/// For each sample of `range` of the `total` samples, how much of the speech duck and of the card duck applies: 1 in a
/// joined span ([`joined`]) and for the release delay of `mix` after it, 0 far from every span,
/// and the curve `smooth` over its duck lead before a span and over its duck release after the
/// delay. Where spans are near, the largest value.
fn fractions(
    spans: &[Span],
    total: usize,
    range: &Range<usize>,
    clock: &Clock,
    mix: &Mix,
) -> (Vec<f64>, Vec<f64>) {
    let mut speech = vec![0.0f64; range.len()];
    let mut card = vec![0.0f64; range.len()];
    let lead = clock.samples(mix.duck_lead) as usize;
    let delay = clock.samples(mix.release_delay) as usize;
    let release = clock.samples(mix.duck_release) as usize;
    for (start, end, kind) in joined(spans, clock, mix.hold) {
        let out = if kind == SpanKind::Speech { &mut speech } else { &mut card };
        let start = start.min(total);
        let end = end.clamp(start, total);
        let held = (end + delay).min(total);
        let mut raise = |from: usize, to: usize, value: &dyn Fn(usize) -> f64| {
            for n in from.max(range.start)..to.min(range.end) {
                let own = &mut out[n - range.start];
                *own = own.max(value(n));
            }
        };
        raise(start.saturating_sub(lead), start, &|n| {
            smooth(1.0 - (start - n) as f64 / lead as f64)
        });
        raise(start, held, &|_| 1.0);
        raise(held, (held + release).min(total), &|n| {
            1.0 - smooth((n - held + 1) as f64 / release as f64)
        });
    }
    (speech, card)
}

/// lowbias32 (Chris Wellons' integer hash): a fixed 32-bit mix that is the same in every
/// language.
fn lowbias32(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    x
}

/// The take of each instrument for `seed`: `takes[i]` is the number of takes of instrument `i`,
/// and the result has one index for each. The hash of the seed is `h = 0x811c9dc5`, then
/// `h = lowbias32(h ^ b)` for each byte `b` of its UTF-8. Instrument `i` gets
/// `lowbias32(h ^ lowbias32(i + 1)) % takes[i]`. An instrument with no take gets 0.
pub(crate) fn pick(seed: &str, takes: &[u32]) -> Vec<u32> {
    let mut h: u32 = 0x811c_9dc5;
    for b in seed.bytes() {
        h = lowbias32(h ^ u32::from(b));
    }
    takes
        .iter()
        .enumerate()
        .map(|(i, &n)| if n == 0 { 0 } else { lowbias32(h ^ lowbias32(i as u32 + 1)) % n })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::loudness::levels;

    /// `seconds` as a sample of the bed.
    fn at(seconds: f64) -> u32 {
        (seconds * SAMPLE_RATE).round() as u32
    }

    /// A stem that plays in every chapter of the arc (`enter` 0).
    fn stem(values: &[i16], gain_db: f64, duck_db: f64) -> Stem {
        let take = Take::new(values.to_vec());
        Stem { take, gain_db, duck_db, duck_reference_db: duck_db, enter: 0.0 }
    }

    /// A bed of `stems` that is at 0 dB in a chapter with no voice.
    fn bed(stems: Vec<Stem>, mix: Mix) -> Bed {
        let loudness = QUIETEST_CUE - UNDER_VOICE;
        Bed { loudness, ..Bed::new(stems, mix).unwrap() }
    }

    /// A bed of one constant stem of 0.5 with the duck `duck_db`: a constant has no band.
    fn flat(duck_db: f64) -> Bed {
        bed(vec![stem(&[16384], 0.0, duck_db)], Mix::DEFAULT)
    }

    /// The level of a constant stem of 0.5 at sample `n` of `out`, in decibels over its level in
    /// a long pause.
    fn duck_at(out: &[f32], n: usize) -> f64 {
        let x = f64::from(out[n]) / 0.5;
        20.0 * x.log10()
    }

    /// The chapter `index` of `count` of a video: 0 is the first (it fades in) and `count - 1`
    /// the last (it fades out, and has no tail).
    fn chapter(length: u32, index: u32, count: u32, spans: Vec<Span>) -> BedChapter {
        let (silent_card, silent_next, card_rise) = (None, None, card_rise());
        BedChapter {
            length,
            index,
            count,
            spans,
            lights: vec![],
            voices: vec![],
            silent_card,
            paragraph_before: index > 1,
            silent_next,
            card_rise,
        }
    }

    fn speech(from: f64, to: f64) -> Span {
        Span { start: at(from), end: at(to), kind: SpanKind::Speech }
    }

    fn card(from: f64, to: f64) -> Span {
        Span { start: at(from), end: at(to), kind: SpanKind::Card }
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-5
    }

    #[test]
    fn a_stem_has_one_channel_the_rate_of_the_library_and_the_length_of_a_loop() {
        let samples: Vec<i16> = (0..737_280).map(|i| (i % 700) as i16 - 300).collect();
        let file = aula_media::pcm_wav(&samples, STEM_RATE);
        assert_eq!(stem_samples(MAJOR_125, &file), Ok(samples.clone()));
        let why = |track: &str, wav: &[u8]| Take::read(track, "bass-3.wav", wav).unwrap_err();
        let prefix = "the stem bass-3.wav is not a stem of the music library: ";
        let mut stereo = file.clone();
        stereo[22] = 2;
        assert_eq!(why(MAJOR_125, &stereo), format!("{prefix}not mono"));
        let fast = aula_media::pcm_wav(&samples, 48_000);
        assert_eq!(why(MAJOR_125, &fast), format!("{prefix}not 24,000 samples a second"));
        let short = aula_media::pcm_wav(&samples[1..], STEM_RATE);
        assert_eq!(why(MAJOR_125, &short), format!("{prefix}737,279 samples, not 737,280"));
        assert_eq!(why(MAJOR_125, &[0; 10]), format!("{prefix}not a WAV file"));
        assert_eq!(why("jazz", &file), format!("{prefix}the library has no track jazz"));
    }

    #[test]
    fn lowbias32_known_values() {
        assert_eq!(lowbias32(0), 0);
        assert_eq!(lowbias32(1), 0x6889_90c0);
    }

    #[test]
    fn pick_is_stable_and_in_range() {
        let a = pick("my-video", &[3, 3, 3, 3]);
        assert_eq!(a, pick("my-video", &[3, 3, 3, 3]));
        assert!(a.iter().all(|&i| i < 3));
        assert_eq!(pick("x", &[0, 1]), vec![0, 0]);
        // Different seeds reach every take of an instrument.
        let mut seen = [false; 4];
        for n in 0..64 {
            seen[pick(&format!("seed-{n}"), &[4])[0] as usize] = true;
        }
        assert!(seen.iter().all(|&s| s));
    }

    #[test]
    fn a_band_that_is_too_near_to_the_voice_goes_down() {
        // A loop of 240 samples holds a whole number of periods of each tone: a tone in each band, and one out of them.
        let tone =
            |hz: f64, n: i32| (2.0 * std::f64::consts::PI * hz * f64::from(n) / SAMPLE_RATE).sin();
        let tones = [100.0, 1_000.0, 8_000.0];
        let values = (0..240).map(|n| tones.map(|hz| tone(hz, n) * 8_192.0).iter().sum::<f64>());
        let values: Vec<i16> = values.map(|x| x.round() as i16).collect();
        // The change of each tone under a voice whose bands are `over` decibels over the limit.
        let change = |over: [f64; 2], mix: Mix| {
            let bed = bed(vec![stem(&values, 0.0, 0.0)], mix);
            let limit = BAND_UNDER_VOICE - UNDER_VOICE;
            let [mids, highs] = [0, 1].map(|band| bed.bands[band] + limit + over[band]);
            let levels = Levels { loudness: QUIETEST_CUE, mids, highs };
            let voices = vec![Voice { at: 0, samples: 1, levels }];
            let chapter = BedChapter { voices, ..chapter(at(4.0), 1, 3, vec![]) };
            let out = bed.chapter(&chapter);
            let base = bed.chapter(&BedChapter { voices: vec![], ..chapter });
            let level = |out: &[f32], hz: f64| {
                (0..240)
                    .map(|n| f64::from(out[at(3.0) as usize + n as usize]) * tone(hz, n))
                    .sum::<f64>()
            };
            tones.map(|hz| 20.0 * (level(&out, hz) / level(&base, hz)).log10())
        };
        let louder = Mix { under_voice: UNDER_VOICE - 12.0, ..Mix::DEFAULT };
        for (over, mix, want) in [
            ([0.0, 0.0], Mix::DEFAULT, [0.0, 0.0, 0.0]),
            ([5.0, 20.0], Mix::DEFAULT, [0.0, 0.0, 0.0]),
            ([-4.0, 0.0], Mix::DEFAULT, [0.0, -4.0, 0.0]),
            ([0.0, -4.0], Mix::DEFAULT, [0.0, 0.0, -4.0]),
            ([0.0, -4.0], louder, [0.0, 0.0, -4.0]),
            ([-40.0, -40.0], Mix::DEFAULT, [0.0, DEEPEST_CUT, DEEPEST_CUT]),
        ] {
            let got = change(over, mix);
            // A tone is not alone in its band, and the edges of a band are not steep.
            assert!(got.iter().zip(want).all(|(a, b)| (a - b).abs() < 2.0), "{over:?}: {got:?}");
        }
    }

    #[test]
    fn the_loop_repeats_with_no_seam() {
        let values = [1000, 2000, 3000, 4000, -3000, 500, 0];
        let bed = bed(vec![stem(&values, 0.0, 0.0)], Mix::DEFAULT);
        let out = bed.chapter(&chapter(at(5.0), 1, 3, vec![]));
        assert_eq!(out.len() as u32, at(5.0) + at(TAIL));
        // After the crossfade in, the loop repeats: sample n is sample n + 7, the seam
        // of the loop too.
        for n in at(TAIL) as usize..at(5.0) as usize - 7 {
            assert_eq!(out[n].to_bits(), out[n + 7].to_bits(), "{n}");
        }
    }

    #[test]
    fn speech_ducks_with_smooth_ramps() {
        // After the crossfade in of the first 2 s.
        let out = flat(-10.0).chapter(&chapter(at(16.0), 1, 3, vec![speech(5.0, 6.0)]));
        assert!(close(duck_at(&out, at(3.99) as usize), 0.0), "before the lead");
        // The lead is 1 s and ends at the speech start, on 3t² − 2t³: half way, half the duck.
        assert!(close(duck_at(&out, at(4.5) as usize), -5.0));
        assert!(close(duck_at(&out, at(4.25) as usize), -10.0 * smooth(0.25)));
        assert!(close(duck_at(&out, at(5.0) as usize), -10.0), "full at the speech start");
        assert!(close(duck_at(&out, at(6.0) as usize - 1), -10.0), "in the speech");
        // The release is 5 s, after 0.5 s: half way at 6 + 0.5 + 2.5 s.
        assert!((duck_at(&out, at(9.0) as usize) + 5.0).abs() < 0.01);
        assert!(close(duck_at(&out, at(11.5) as usize), 0.0), "after the release");
    }

    #[test]
    fn the_rise_starts_half_a_second_after_the_speech() {
        let out = flat(-10.0).chapter(&chapter(at(16.0), 1, 3, vec![speech(5.0, 6.0)]));
        let end = at(6.0) as usize;
        let delay = at(RELEASE_DELAY) as usize;
        for n in end..end + delay {
            assert!(close(duck_at(&out, n), -10.0), "{n}");
        }
        // 0.1 s into the rise, on the curve: 10 dB × smooth(0.02).
        let rise = duck_at(&out, end + delay + at(0.1) as usize) + 10.0;
        assert!((rise - 10.0 * smooth(0.02)).abs() < 1e-3, "{rise}");
    }

    #[test]
    fn no_ramp_is_faster_than_its_curve() {
        // Many speeches and pauses of all lengths: in each sample, the level changes by no more
        // than the steepest slope of 3t² − 2t³ (1.5 / length) times the duck.
        let mut spans = Vec::new();
        let mut now = 1.5;
        for (len, gap) in [(0.4, 0.1), (1.2, 4.5), (0.3, 6.0), (2.0, 9.0), (0.5, 1.2), (1.0, 7.0)] {
            spans.push(speech(now, now + len));
            now += len + gap;
        }
        let duck = -14.0;
        let out = flat(duck).chapter(&chapter(at(now), 1, 3, spans));
        let down = -duck * 1.5 / (DUCK_LEAD * SAMPLE_RATE) + 1e-5;
        let up = -duck * 1.5 / (DUCK_RELEASE * SAMPLE_RATE) + 1e-5;
        let mut rose = false;
        for n in at(TAIL) as usize + 1..at(now) as usize {
            let step = duck_at(&out, n) - duck_at(&out, n - 1);
            assert!(step >= -down && step <= up, "{n}: {step}");
            rose |= step > up * 0.9;
        }
        assert!(rose, "the steepest rise is the slope of the curve");
    }

    #[test]
    fn a_short_pause_keeps_the_duck() {
        // A pause of 3.9 s between two speeches: the music stays down in all of it.
        let out =
            flat(-10.0).chapter(&chapter(at(12.0), 1, 3, vec![speech(2.0, 3.0), speech(6.9, 8.0)]));
        for n in at(2.0)..at(8.0) {
            assert!(close(duck_at(&out, n as usize), -10.0), "{n}");
        }
        // A pause of 8 s: the music goes all the way up, and is down again at the next speech.
        let out = flat(-10.0).chapter(&chapter(
            at(16.0),
            1,
            3,
            vec![speech(2.0, 3.0), speech(11.0, 12.0)],
        ));
        assert!(close(duck_at(&out, at(9.5) as usize), 0.0), "up in the long pause");
        assert!(close(duck_at(&out, at(11.0) as usize), -10.0), "down at the next speech");
    }

    /// The duck of an instrument of -11 dB at sample `n` of `chapter`, in decibels: with no fade and no level.
    fn duck_of(bed: &Bed, chapter: &BedChapter, n: u32) -> f64 {
        let total = Bed::samples(chapter);
        let n = n as usize;
        let (speech, card) = fractions(&chapter.spans, total, &(n..n + 1), &CLOCK, &bed.mix);
        let moment = match SilentCards::of(chapter, total, &bed.mix).at(n) {
            Some(speech) => Moment { speech, card: 0.0, silent: 1.0 - speech },
            None => Moment { speech: speech[0], card: card[0], silent: 0.0 },
        };
        instrument_db(&bed.loops[0], &moment, &bed.mix)
    }

    /// Seconds from the start of a chapter with a silent card to its first speech.
    const CARD_TO_WORD: f64 = 2.35;

    /// A silent card with its first sound at `seconds`.
    fn silent_card(seconds: f64) -> SilentCard {
        SilentCard { sound: Some(at(seconds)) }
    }

    /// A video of the title, chapters 1 and 2 with a silent card, and the last chapter, with the usual pauses.
    fn video() -> [BedChapter; 4] {
        let silent = |index, length, end| BedChapter {
            silent_card: Some(silent_card(CARD_TO_WORD)),
            silent_next: (index < 3).then(|| silent_card(CARD_TO_WORD)),
            ..chapter(at(length), index, 4, vec![speech(CARD_TO_WORD, end)])
        };
        let title = BedChapter {
            silent_next: Some(silent_card(CARD_TO_WORD)),
            ..chapter(at(2.8), 0, 4, vec![card(0.0, 2.0)])
        };
        // The last paragraph of chapter 2 has a pause of its own.
        [title, silent(1, 12.8, 12.0), silent(2, 20.0, 12.0), silent(3, 12.8, 12.0)]
    }

    #[test]
    fn the_music_rises_under_a_silent_card_and_is_low_at_the_first_word() {
        let (bed, [title, one, two, _]) = (flat(-11.0), video());
        let duck = |chapter: &BedChapter, seconds| duck_of(&bed, chapter, at(seconds));
        assert!(close(duck(&one, 12.0), -11.0), "the last word");
        assert!(duck(&one, 12.3) > -10.0, "it rises");
        for seconds in [0.0, 0.7, 1.35] {
            assert!(close(duck(&two, seconds), CARD_DUCK), "the card, at {seconds}");
        }
        assert!(close(duck(&two, 1.85), (CARD_DUCK - 11.0) / 2.0), "half way down");
        assert!(close(duck(&two, CARD_TO_WORD), -11.0), "the first word");
        // A long pause at the end: the rise is its last part.
        assert!(close(duck(&two, 19.2), -11.0));
        assert!(close(duck(&two, 20.0), CARD_DUCK));
        // From the title to the first word of chapter 1, there is no step and no rise.
        for seconds in [1.0, 2.0, 2.3, 2.8] {
            assert!(close(duck(&title, seconds), CARD_DUCK), "the title, at {seconds}");
        }
        assert!(close(duck(&one, 0.0), CARD_DUCK));
        // A card of 7 s keeps the level.
        let long = BedChapter {
            spans: vec![speech(7.0, 9.0)],
            silent_card: Some(silent_card(7.0)),
            ..two
        };
        assert!(close(duck(&long, 5.9), CARD_DUCK));
        assert!(close(duck(&long, 7.0), -11.0));
    }

    #[test]
    fn two_chapters_have_the_same_duck_where_they_meet_at_each_speed() {
        let bed = flat(-11.0);
        for speed in [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 3.0] {
            let chapters = video().map(|one| one.at_speed(speed));
            for pair in chapters.windows(2) {
                let [one, two] = pair else { unreachable!("two chapters") };
                let place = format!("chapter {} at the speed {speed}", two.index);
                // From the border to the end of the tail or to the first word: the tail of the one has the level of the other.
                let word = two.spans[0].start;
                for n in (0..word.min(at(TAIL))).step_by(480) {
                    let [tail, own] = [duck_of(&bed, one, one.length + n), duck_of(&bed, two, n)];
                    assert!((tail - own).abs() < 1e-2, "{place}, {n}: {tail} and {own}");
                }
                assert!(close(duck_of(&bed, two, word), -11.0), "{place}: the first word");
            }
        }
    }

    #[test]
    fn two_chapters_have_the_same_duck_where_they_meet_with_a_clip_before_the_first_word() {
        let bed = flat(-11.0);
        let levels = crate::loudness::levels(&[0.1; 24_000]);
        let word = [Piece { from: 0, at: i64::from(at(10.0)), samples: i64::from(at(1.0)) }];
        let (cues, clip) = ([&[][..], &word[..]], (at(1.0), at(4.0)));
        let places = ChapterPlace::of_all([(cues, [clip.0]), (cues, [clip.0])]);
        let [one, two] = [0, 1].map(|index| {
            let cues = cues.map(|pieces| (pieces, levels));
            BedChapter::new(at(16.0), places[index], cues, [clip], [])
        });
        for n in (0..at(TAIL)).step_by(480) {
            let [tail, own] = [duck_of(&bed, &one, one.length + n), duck_of(&bed, &two, n)];
            assert!((tail - own).abs() < 1e-2, "{n}: {tail} and {own}");
        }
        assert!(close(duck_of(&bed, &two, clip.0), -11.0), "the start of the clip");
    }

    #[test]
    fn the_title_and_the_hook_are_one_part_with_speech_and_the_music_rises_after_the_hook() {
        let (bed, [title, one, ..]) = (flat(-11.0), video());
        let spans = vec![card(0.0, 2.0), speech(3.0, 12.0)];
        let intro = BedChapter { length: at(12.8), spans, ..title };
        let one = BedChapter { paragraph_before: true, ..one };
        let duck = |chapter: &BedChapter, seconds| duck_of(&bed, chapter, at(seconds));
        for seconds in [1.0, 2.5, 3.5, 12.0] {
            assert!(close(duck(&intro, seconds), -11.0), "the title and the hook, at {seconds}");
        }
        assert!(close(duck(&intro, 12.8), CARD_DUCK), "the end of the intro");
        for n in (0..at(TAIL)).step_by(480) {
            let [tail, own] = [duck_of(&bed, &intro, intro.length + n), duck_of(&bed, &one, n)];
            assert!((tail - own).abs() < 1e-2, "{n}: {tail} and {own}");
        }
    }

    #[test]
    fn a_card_that_nobody_speaks_is_no_span_of_speech() {
        let levels = crate::loudness::levels(&[0.1; 24_000]);
        let speech = [Piece { from: 0, at: i64::from(at(5.0)), samples: i64::from(at(1.0)) }];
        let cues = |card| [card, &speech[..]].map(|pieces: &[Piece]| (pieces, levels));
        let silent = BedChapter::new(
            at(16.0),
            ChapterPlace { index: 1, count: 3, paragraph_before: true, silent_next: None },
            cues(&[]),
            [],
            [],
        );
        let [span] = &silent.spans[..] else { panic!("{} spans", silent.spans.len()) };
        assert_eq!((span.start, span.end, span.kind), (at(5.0), at(6.0), SpanKind::Speech));
        assert_eq!((silent.voices.len(), silent.silent_card), (1, Some(silent_card(5.0))));
    }

    #[test]
    fn a_card_alone_has_the_card_duck() {
        // The title: no speech near it.
        let out =
            flat(-12.0).chapter(&chapter(at(20.0), 0, 2, vec![card(4.0, 6.0), speech(15.0, 17.0)]));
        assert!(close(duck_at(&out, at(5.0) as usize), CARD_DUCK));
        assert!(close(duck_at(&out, at(12.5) as usize), 0.0), "up between the card and the speech");
        assert!(close(duck_at(&out, at(16.0) as usize), -12.0));
    }

    #[test]
    fn each_instrument_has_its_own_duck() {
        let ducks = [-14.0, -12.0, -11.0, -6.0];
        for duck in ducks {
            let out = flat(duck).chapter(&chapter(at(8.0), 1, 3, vec![speech(3.0, 5.0)]));
            assert!(close(duck_at(&out, at(4.0) as usize), duck), "{duck}");
            assert!(close(duck_at(&out, at(2.5) as usize), duck / 2.0), "{duck}");
        }
        // In one bed, each stem goes down by its own duck: the sum is the sum of the ducked stems.
        let stems = ducks.iter().map(|&d| stem(&[8192], 0.0, d)).collect();
        let bed = bed(stems, Mix::DEFAULT);
        let out = bed.chapter(&chapter(at(8.0), 1, 3, vec![speech(3.0, 5.0)]));
        let want: f64 = ducks.iter().map(|&d| 0.25 * decibels(d)).sum();
        assert!((f64::from(out[at(4.0) as usize]) - want).abs() < 1e-7);
    }

    #[test]
    fn chapters_crossfade_and_the_video_fades() {
        let bed = bed(vec![stem(&[16384], 0.0, -10.0)], Mix::DEFAULT);
        let length = at(10.0);
        let first = bed.chapter(&chapter(length, 0, 2, vec![]));
        assert_eq!(first[0], 0.0);
        assert!(close(f64::from(first[at(2.0) as usize]), 0.25), "half way up the fade in");
        // The tail fades out with sqrt(1 - t), the next chapter fades in with sqrt(t): equal power.
        let next = bed.chapter(&chapter(length, 1, 2, vec![]));
        for k in 0..at(TAIL) as usize {
            let a = f64::from(first[length as usize + k]) / 0.5;
            let b = f64::from(next[k]) / 0.5;
            assert!(close(a * a + b * b, 1.0), "{k}");
        }
        assert_eq!(next.len() as u32, length, "the last chapter has no tail");
        // With no words, the fade out is the last 5 s: half way at 7.5 s.
        assert!(close(f64::from(next[at(7.5) as usize]) / 0.5, 0.5));
        assert!(f64::from(next[length as usize - 1]) / 0.5 < 1e-4, "the end fades to silence");
    }

    #[test]
    fn the_fade_out_starts_after_the_last_word() {
        let bed = bed(vec![stem(&[16384], 0.0, -10.0)], Mix::DEFAULT);
        let length = at(10.0);
        let spans = vec![speech(3.0, 8.0)];
        let last = bed.chapter(&chapter(length, 1, 2, spans.clone()));
        let more = bed.chapter(&chapter(length, 1, 3, spans));
        // The fade: the last chapter over the same chapter with a tail.
        let fade = |n: u32| f64::from(last[n as usize]) / f64::from(more[n as usize]);
        assert!(close(fade(at(7.99)), 1.0), "no fade under the words");
        assert!(close(fade(at(9.0)), 0.5), "from the last word to the end: half way at 9 s");
    }

    #[test]
    fn each_chapter_plays_the_instruments_of_its_place_in_the_arc() {
        // Four constant stems, each with its own value: the sum names the set that plays. A
        // constant has no band, and the gain of each stem is the level of the bed.
        const PULSE: i16 = 1;
        const PIANO: i16 = 2;
        const PAD: i16 = 4;
        const BASS: i16 = 8;
        let stems = [
            Stem { enter: 0.25, ..stem(&[1024 * PULSE], 0.0, 0.0) },
            Stem { enter: 0.5, ..stem(&[1024 * PIANO], 0.0, 0.0) },
            stem(&[1024 * PAD], 0.0, 0.0),
            stem(&[1024 * BASS], 0.0, 0.0),
        ];
        let bed = bed(stems.to_vec(), Mix::DEFAULT);
        // 10 s into a chapter of 20 s: no fade and no crossfade is there.
        let set = |index: u32, count: u32| {
            let out = bed.chapter(&chapter(at(20.0), index, count, vec![]));
            (f64::from(out[at(10.0) as usize]) * 32.0).round() as i16
        };
        let (low, mid) = (PAD | BASS, PAD | BASS | PULSE);
        let all = PAD | BASS | PULSE | PIANO;
        // The instruments of each chapter, from the first one (the intro).
        for (count, want) in [
            (1, vec![all]),
            (2, vec![low, all]),
            (4, vec![low, mid, all, all]),
            (8, vec![low, low, mid, mid, all, all, all, all]),
        ] {
            for (index, &want) in want.iter().enumerate() {
                assert_eq!(set(index as u32, count), want, "chapter {index} of {count}");
            }
        }
    }

    #[test]
    fn an_instrument_enters_with_the_crossfade() {
        // The pulse enters in chapter 1 of 2: its position is 1, which is at 0.25 and after it.
        // It has no fade of its own: it comes in with the crossfade of the chapter, sqrt(t), so
        // it is 6 dB down after 0.5 s, 3 dB down after 1 s, and full after 2 s.
        let bed = bed(vec![Stem { enter: 0.25, ..stem(&[16384], 0.0, 0.0) }], Mix::DEFAULT);
        let before = bed.chapter(&chapter(at(12.0), 0, 2, vec![]));
        assert!(before.iter().all(|&v| v == 0.0), "no pulse in chapter 0 of 2");
        let out = bed.chapter(&chapter(at(12.0), 1, 2, vec![]));
        let level = |n: usize| f64::from(out[n]) / 0.5;
        let cross = at(TAIL) as usize;
        for n in 0..cross {
            assert!(close(level(n), (n as f64 / cross as f64).sqrt()), "{n}");
        }
        assert!(close(level(at(0.5) as usize), 0.5), "6 dB down after 0.5 s");
        assert!(close(level(at(1.0) as usize), 0.5f64.sqrt()), "3 dB down after 1 s");
        assert!(close(level(at(2.0) as usize), 1.0), "full after 2 s");
        assert!(close(level(at(4.0) as usize), 1.0), "and it stays there");
    }

    #[test]
    fn a_loop_alone_is_the_music_of_a_video_with_no_speech_at_another_gain() {
        // A loop of 1 s of each instrument, with its own samples, its level and its duck.
        let values = |step: i32| -> Vec<i16> {
            (0..48_000).map(|i| ((i * step) % 16_384 - 8_192) as i16).collect()
        };
        let instruments = track(MINOR_94).unwrap().instruments;
        let stems = instruments.iter().zip([1, 3, 7, 13]);
        let stems = stems.map(|(one, step)| stem(&values(step), one.gain_db, one.duck_db));
        let bed = bed(stems.collect(), Mix::DEFAULT);
        let video = bed.chapter(&chapter(at(20.0), 0, 1, vec![]));
        // From 8 s to 9 s: after the fade at the start, and before the one at the end.
        let (video, alone) = (&video[at(8.0) as usize..at(9.0) as usize], bed.alone(6.0));
        assert_eq!(alone.len(), video.len());
        let (loudest, _) =
            alone.iter().enumerate().max_by(|a, b| a.1.abs().total_cmp(&b.1.abs())).unwrap();
        let gain = f64::from(video[loudest]) / f64::from(alone[loudest]);
        for (&own, &played) in alone.iter().zip(video) {
            assert!((f64::from(own) * gain - f64::from(played)).abs() < 1e-6);
        }
    }

    #[test]
    fn a_stem_of_the_library_has_the_rate_of_the_video_and_no_seam() {
        // 7 periods in a loop of 997 samples.
        let wave = |count: usize| {
            let turn = std::f64::consts::TAU * 7.0 / count as f64;
            (0..count).map(move |n| ((n as f64 * turn).sin() * 9_000.0).round() as i16)
        };
        let take = Take::of_stem(&wave(997).collect::<Vec<_>>()).unwrap();
        assert_eq!(take.samples.len(), 2 * 997);
        for (n, (&made, want)) in take.samples.iter().zip(wave(2 * 997)).enumerate() {
            assert!((made - want).abs() <= 2, "sample {n}: {made} and not {want}");
        }
        assert!(Take::of_stem(&[]).is_err());
    }

    #[test]
    fn same_input_same_bits() {
        let values: Vec<i16> = (0..997).map(|i| ((i * 7919) % 65536 - 32768) as i16).collect();
        // The four instruments of the library, with their place in the arc.
        let stems = [
            Stem { enter: 0.25, ..stem(&values, -14.0, -14.0) },
            Stem { enter: 0.5, ..stem(&values, -9.0, -12.0) },
            stem(&values, -12.0, -11.0),
            stem(&values, -12.0, -6.0),
        ];
        let bed = Bed::new(stems.to_vec(), Mix::DEFAULT).unwrap();
        let spans = vec![card(0.1, 0.5), speech(1.0, 3.0), speech(9.0, 9.5)];
        // The level moves in the chapter, and the voice is dark: the measured levels of a cue and the gains of the bands are in
        // the bits too.
        let voices = [(0.1, 3), (1.0, 5), (9.0, 2)].map(|(seconds, part)| {
            let speech: Vec<f32> = (0..48_000)
                .map(|i| ((i % 480) * (480 - i % 480)) as f32 / 57_600.0 / part as f32)
                .collect();
            Voice { at: at(seconds), samples: speech.len() as u32, levels: levels(&speech) }
        });
        let voices = voices.to_vec();
        let bits = |x: &[f32]| x.iter().map(|v| v.to_bits()).collect::<Vec<_>>();
        // A hash of all the bits (FNV-1a).
        let hash = |x: &[f32]| {
            bits(x).iter().fold(0xcbf2_9ce4_8422_2325u64, |h, &x| {
                (h ^ u64::from(x)).wrapping_mul(0x0000_0100_0000_01b3)
            })
        };
        // A chapter of each set of the arc: 1 of 8 is the pad and the bass, 2 of 8 adds the pulse,
        // and 4 of 8 is all four.
        for (index, want) in
            [(1, 0x1d22_6e15_8f41_9b63), (2, 0x0a0c_3208_d190_1448), (4, 0xebd9_550d_e2f5_c3e7)]
        {
            let voices = voices.clone();
            let chapter = BedChapter { voices, ..chapter(at(12.0), index, 8, spans.clone()) };
            let a = bed.chapter(&chapter);
            let b = bed.chapter(&chapter);
            assert_eq!(bits(&a), bits(&b));
            // The same bits on every machine: the hash is pinned.
            let hash = hash(&a);
            assert_eq!(hash, want, "chapter {index} of 8: {hash:#x}");
        }
        // A last chapter of 3 s whose word ends after 1 s: from 1 s to 2 s, the crossfade in and the fade out apply
        // at the same time.
        let last =
            BedChapter { voices: vec![voices[0]], ..chapter(at(3.0), 7, 8, vec![card(0.1, 1.0)]) };
        let hash = hash(&bed.chapter(&last));
        assert_eq!(hash, 0x6f8b_3cd7_2009_e106, "the last chapter of 8: {hash:#x}");
    }

    #[test]
    fn another_mix_gives_another_music() {
        let spans = vec![card(0.1, 0.5), speech(8.0, 9.0), speech(16.0, 17.0)];
        let length = at(20.0);
        let music = |mix: Mix, duck: f64, spans: Vec<Span>| {
            let bed = bed(vec![stem(&[16384], 0.0, duck)], mix);
            bed.chapter(&chapter(length, 1, 3, spans))
        };
        // The duck at `seconds` with the mix `mix` and the instrument's duck `duck`, in decibels: the
        // music over the same music with no span (so the fades cancel).
        let duck = |mix: Mix, duck: f64, seconds: f64| {
            let n = at(seconds) as usize;
            let out = music(mix, duck, spans.clone());
            let base = music(mix, duck, vec![]);
            20.0 * (f64::from(out[n]) / f64::from(base[n])).log10()
        };
        let default = |seconds: f64| duck(Mix::DEFAULT, -10.0, seconds);
        // The distance under the voice moves every sample by the same decibels.
        let n = at(6.5) as usize;
        let louder =
            music(Mix { under_voice: UNDER_VOICE - 6.0, ..Mix::DEFAULT }, -10.0, spans.clone());
        let base = music(Mix::DEFAULT, -10.0, spans.clone());
        assert!(close(f64::from(louder[n]) / f64::from(base[n]), decibels(6.0)));
        // The duck of the instrument under the speech; no duck in the long pause.
        assert!(close(duck(Mix::DEFAULT, -20.0, 8.5), -20.0));
        assert!(close(default(8.5), -10.0));
        assert!(close(duck(Mix::DEFAULT, -20.0, 6.5), 0.0));
        // The card duck, under the title.
        assert!(close(duck(Mix { card_duck: -2.0, ..Mix::DEFAULT }, -10.0, 0.3), -2.0));
        assert!(close(default(0.3), CARD_DUCK));
        // A hold longer than the pause of 7 s joins the two spans: the bed stays down in it.
        assert!(close(duck(Mix { hold: 8.0, ..Mix::DEFAULT }, -10.0, 12.5), -10.0));
        assert!(default(12.5) > -10.0 + 1e-3);
        // A longer release delay keeps the full duck longer after the speech.
        assert!(close(duck(Mix { release_delay: 2.0, ..Mix::DEFAULT }, -10.0, 10.5), -10.0));
        assert!(default(10.5) > -10.0 + 1e-3);
        // A shorter lead starts the duck later; a shorter release ends it sooner.
        assert!(close(duck(Mix { duck_lead: 0.2, ..Mix::DEFAULT }, -10.0, 7.5), 0.0));
        assert!(default(7.5) < -1e-3);
        assert!(close(duck(Mix { duck_release: 1.0, ..Mix::DEFAULT }, -10.0, 11.0), 0.0));
        assert!(default(11.0) < -1e-3);
    }

    #[test]
    fn the_level_moves_to_each_cue() {
        // The bed is at 0 dB under the quietest cue. Cues of 0, 3 and 60 LU over it: the third one
        // counts as the loudest cue.
        let voice = |seconds: f64, over: f64| {
            let levels = Levels { loudness: QUIETEST_CUE + over, mids: 0.0, highs: 0.0 };
            Voice { at: at(seconds), samples: 1, levels }
        };
        let voices = vec![voice(5.0, 0.0), voice(10.0, 3.0), voice(20.0, 60.0)];
        let bed = flat(-10.0);
        // A move that starts in a move starts at the level of the sample before it.
        let near = |a: f64, b: f64| (a - b).abs() < 1e-3;
        let chapter = BedChapter { voices, ..chapter(at(80.0), 1, 3, vec![]) };
        let most = LOUDEST_CUE - QUIETEST_CUE;
        for (speed, ends) in [(1.0, 80.0), (2.0, 40.0)] {
            let out = bed.chapter(&chapter.at_speed(speed));
            // The seconds of real time after the start of a cue.
            let level = |cue: f64, after: f64| duck_at(&out, at(cue / speed + after) as usize);
            assert!(near(level(5.0, 0.0), 0.0), "a chapter starts at the target of its first cue");
            assert!(near(level(10.0, 0.0), 0.0));
            assert!(near(level(10.0, 2.0), 1.0), "0.5 dB each second of real time, at {speed}");
            assert!(speed > 1.0 || near(level(10.0, 9.0), 3.0), "it stays at the target");
            let from = if speed > 1.0 { 2.5 } else { 3.0 };
            assert!(near(level(20.0, 4.0), from + 2.0), "from where it is, at {speed}");
            assert!(speed > 1.0 || near(level(0.0, ends - 1.0), most), "the bound of a cue");
        }
    }

    #[test]
    fn the_light_of_the_camera_makes_the_music_quieter() {
        let light = |&(from, to): &_| Span { start: at(from), end: at(to), kind: SpanKind::Light };
        let lights = |spans: &[(f64, f64)]| spans.iter().map(light).collect();
        // Speech to 12 s, and then a long pause with no duck. The second light starts 3.9 s after the first one.
        let dark = chapter(at(60.0), 1, 3, vec![speech(3.0, 12.0)]);
        let lit = BedChapter {
            lights: lights(&[(4.0, 10.0), (13.9, 30.0), (50.0, 52.0)]),
            ..dark.clone()
        };
        let values: Vec<i16> = (0..997).map(|i| ((i * 7919) % 65536 - 32768) as i16).collect();
        let bed = bed(vec![stem(&values, 0.0, -10.0)], Mix::DEFAULT);
        for speed in [1.0, 2.0] {
            let (dark, lit) = (dark.at_speed(speed), lit.at_speed(speed));
            let (base, out) = (bed.chapter(&dark), bed.chapter(&lit));
            // The change of the music in the 0.1 s from `after` seconds of real time after `from`, in decibels.
            let change = |from: f64, after: f64| {
                let first = at(from / speed + after) as usize;
                let power = |x: &[f32]| -> f64 {
                    x[first..first + 4_800].iter().map(|&v| f64::from(v).powi(2)).sum()
                };
                10.0 * (power(&out) / power(&base)).log10()
            };
            let near = |a: f64, b: f64| assert!((a - b).abs() < 0.1, "{a} and not {b}, at {speed}");
            near(change(4.0, -0.2), 0.0);
            near(change(4.0, 1.95), LIGHT / 2.0);
            // Under the voice, between the two lights, and with no duck.
            for after in [4.0, 20.0 / speed, 25.9 / speed] {
                near(change(4.0, after), LIGHT);
            }
            near(change(30.0, 1.95), LIGHT / 2.0);
            near(change(30.0, 4.0), 0.0);
            // A part of the music has the bits of the whole.
            for range in [at(1.0)..at(5.0), at(6.1)..at(6.3), at(24.0)..at(27.5)] {
                let range = range.start as usize..range.end as usize;
                assert_eq!(bed.part(&lit, range.clone()), out[range]);
            }
        }
    }

    #[test]
    fn bad_beds_are_errors() {
        assert!(Bed::new(vec![], Mix::DEFAULT).is_err());
        assert!(
            Bed::new(vec![stem(&[1, 2], 0.0, 0.0), stem(&[1], 0.0, 0.0)], Mix::DEFAULT).is_err()
        );
        assert!(Bed::new(vec![stem(&[0], 0.0, 0.0)], Mix::DEFAULT).is_err());
    }
}
