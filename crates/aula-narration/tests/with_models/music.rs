//! The level of the music under the narration, with the real voices and the stems of the library.
//!
//! The measures of this file are not those of the engine (`aula_sound::loudness`): a test of the engine by its own measure
//! shows nothing. The loudness is that of EBU R128, and the true peak that of ITU-R BS.1770 with 4 times the samples.

use std::f64::consts::PI;

use aula_contract::NarrationLanguage;
use aula_narration::cue::{CueSpeech, joined};
use aula_narration::script::{Cue, narration};
use aula_narration::speech::{Call, Frames, Said, speak};
use aula_script::pace::{LEAD_MARGIN, TRAIL_MARGIN, speech_by_level};
use aula_sound::loudness::levels;
use aula_sound::mix::{ChapterMix, Sound};
use aula_sound::music::{BAND_UNDER_VOICE, Bed, Chapter, Ducks, Mix, Span, SpanKind, Take, Voice};
use aula_sound::resample::resampled;
use aula_timing::narration::Spoken;
use aula_timing::timeline::{ChapterTimeline, CuePlace, Piece};
use aula_timing::{Clock, FPS, SAMPLE_RATE};
use aula_voice_tts::Engine;
use aula_voices::voice_files;
use serde_json::{Value, json};

use super::{EN, ES, Model, PT, cached, parts, place, say};

/// The samples of a second of the measures of the bands.
const BAND_RATE: f64 = 24_000.0;
/// The seed of the takes.
const SEED: &str = "warm-field";

/// The root mean square of `samples`.
fn rms(samples: &[f32]) -> f64 {
    let sum: f64 = samples.iter().map(|&x| f64::from(x).powi(2)).sum();
    (sum / samples.len() as f64).sqrt()
}

/// `samples` through a filter: its `b`, and its `a` after the 1.
fn filtered(samples: &[f64], b: [f64; 3], a: [f64; 2]) -> Vec<f64> {
    let (mut x, mut y) = ([0.0; 2], [0.0; 2]);
    let next = |&now: &f64| {
        let out = b[0] * now + b[1] * x[0] + b[2] * x[1] - a[0] * y[0] - a[1] * y[1];
        (x, y) = ([now, x[0]], [out, y[0]]);
        out
    };
    samples.iter().map(next).collect()
}

/// The integrated loudness of `samples` in LUFS: the K-weighting filter from its analog values, blocks of 400 ms each
/// 100 ms, a gate at -70 LUFS and a gate 10 LU under the mean.
fn loudness(samples: &[f32]) -> f64 {
    let samples: Vec<f64> = samples.iter().map(|&x| x.into()).collect();
    let (k, q) = ((PI * 1681.974450955533 / SAMPLE_RATE).tan(), 0.7071752369554196);
    let high = 10f64.powf(3.999843853973347 / 20.0);
    let band = high.powf(0.4996667741545416);
    let a0 = 1.0 + k / q + k * k;
    let shelf = filtered(
        &samples,
        [high + band * k / q + k * k, 2.0 * (k * k - high), high - band * k / q + k * k]
            .map(|b| b / a0),
        [2.0 * (k * k - 1.0), 1.0 - k / q + k * k].map(|a| a / a0),
    );
    let (k, q) = ((PI * 38.13547087602444 / SAMPLE_RATE).tan(), 0.5003270373238773);
    let a0 = 1.0 + k / q + k * k;
    let a = [2.0 * (k * k - 1.0), 1.0 - k / q + k * k].map(|a| a / a0);
    let weighted = filtered(&shelf, [1.0, -2.0, 1.0], a);
    let (block, step) = ((0.4 * SAMPLE_RATE) as usize, (0.1 * SAMPLE_RATE) as usize);
    let powers = weighted.windows(block).step_by(step);
    let powers = powers.map(|w| w.iter().map(|x| x * x).sum::<f64>() / block as f64);
    let lufs = |power: f64| -0.691 + 10.0 * power.log10();
    let mean = |powers: &[f64]| powers.iter().sum::<f64>() / powers.len() as f64;
    let mut loud: Vec<f64> = powers.filter(|&power| lufs(power) > -70.0).collect();
    let gate = lufs(mean(&loud)) - 10.0;
    loud.retain(|&power| lufs(power) > gate);
    lufs(mean(&loud))
}

/// The true peak of `samples` in dBTP: the largest value at each sample and at 3 places between two samples, from a sinc
/// of 32 samples on each side with a Blackman window.
fn true_peak(samples: &[f32]) -> f64 {
    const SIDE: usize = 32;
    let taps = |phase: usize| -> [f64; 2 * SIDE] {
        std::array::from_fn(|i| {
            let x = i as f64 + 1.0 - SIDE as f64 - phase as f64 / 4.0;
            let at = 2.0 * PI * (x + SIDE as f64) / (2 * SIDE) as f64;
            (PI * x).sin() / (PI * x) * (0.42 - 0.5 * at.cos() + 0.08 * (2.0 * at).cos())
        })
    };
    let phases = [1, 2, 3].map(taps);
    let silence = [0.0; SIDE];
    let padded = [&silence, samples, &silence].concat();
    let between = padded.windows(2 * SIDE).flat_map(|window| {
        phases
            .iter()
            .map(move |taps| taps.iter().zip(window).map(|(tap, &x)| tap * f64::from(x)).sum())
    });
    let own = samples.iter().map(|&x| x.into());
    20.0 * own.chain(between).fold(0.0, |peak: f64, x: f64| peak.max(x.abs())).log10()
}

/// The cues of a chapter with the heading `heading` and `paragraphs`, each with its says, at the pauses of a video that
/// sets none.
fn cues(model: &mut Model, heading: &str, paragraphs: &[&[&str]]) -> Vec<Cue> {
    let paragraph = |says: &&[&str]| -> Value {
        json!({ "place": place(4), "says": says.iter().map(|text| say(5, text)).collect::<Vec<_>>() })
    };
    let script = model.script(json!({
        "title": say(1, "Yes"),
        "lexicon": { "place": place(2), "entries": [] },
        "paragraphPauseSeconds": 2.0,
        "sentencePauseSeconds": 1.0,
        "chapters": [{
            "place": place(3),
            "headingParts": parts(heading),
            "paragraphs": paragraphs.iter().map(paragraph).collect::<Vec<_>>(),
        }],
    }));
    assert_eq!(script.texts.concat(), []);
    script.cues.into_iter().nth(1).unwrap()
}

/// The speech of each of `cues` by the default voice of `language`.
fn spoken(model: &mut Model, language: NarrationLanguage, cues: &[Cue]) -> Vec<CueSpeech> {
    let mut engine = Engine::new(&cached(&voice_files(language)[0])).unwrap();
    let mut speech = |cue: &Cue| {
        let sentences = cue.spoken_sentences().unwrap().into_iter().map(|sentence| {
            let said = |call: &Call| {
                let said = engine.speak(&call.tokens, &call.options()).unwrap();
                let equalize = |samples: &mut [f32]| engine.equalize(samples);
                let rate = engine.rate();
                let hertz = rate.hertz().into();
                let (samples, sound) =
                    speech_by_level(&said.audio, &sentence.plain, hertz, equalize).unwrap();
                Ok(Said { samples, sound, frames: Frames { tokens: said.durations, rate } })
            };
            speak(&mut model.reader(), &sentence, said).unwrap().speech
        });
        joined(sentences.collect(), cue.sentence_pause)
    };
    cues.iter().map(&mut speech).collect()
}

/// The timeline of the chapter that says `cues` with `speeches`, with no wait and no clip: each speech is in one piece.
fn timeline(cues: Vec<Cue>, speeches: &[CueSpeech]) -> ChapterTimeline {
    let places = |places: &[u32]| Some(places.iter().map(|&at| at.into()).collect());
    let spoken = |speech: &CueSpeech| Spoken {
        samples: speech.samples.len() as i64,
        words: places(&speech.words),
        sentences: places(&speech.sentences),
        spoken: None,
    };
    let spoken: Vec<_> = speeches.iter().map(spoken).collect();
    let narration = narration(&cues, &spoken, SAMPLE_RATE).unwrap();
    let place = |cue: &aula_timing::narration::Cue| {
        let (at, samples) = (cue.speech_start_frame, cue.end_frame - cue.speech_start_frame);
        CuePlace { at, samples, pieces: vec![Piece { from: 0, at, samples }] }
    };
    ChapterTimeline {
        clock: Clock { rate: SAMPLE_RATE, fps: FPS },
        samples: narration.end_frame,
        frames: 0,
        cues: narration.cues.iter().map(place).collect(),
        narration,
        clips: vec![],
        moves: vec![],
        lights: vec![],
    }
}

/// The bed of the track `track`.
fn bed(track: &str) -> Bed {
    let files = aula_sound::library::pick(track, SEED).unwrap().files;
    let samples =
        files.iter().map(|file| aula_sound::library::samples(&cached(file), &file.name).unwrap());
    Bed::of(
        track,
        samples.map(|one| Take::of_stem(&one).unwrap()).collect(),
        Mix::DEFAULT,
        &Ducks::DEFAULT,
    )
    .unwrap()
}

/// What the music of a chapter measures.
#[derive(Debug)]
struct Levels {
    /// The LU of the bed under the narration while the narrator speaks.
    under: f64,
    /// The LU of the bed under the narration with no duck.
    full: f64,
    /// The duck in the pause after the heading over the middle one of the ducks between two paragraphs, in dB.
    swell: f64,
}

/// The voice of a person can be louder or quieter: the test changes the level of its samples. Each chapter of 8 has the
/// instruments of its place: chapter 1 has the pad and the bass, chapter 2 the pulse too, and chapter 4 all.
#[test]
fn the_music_is_as_far_under_the_voice_as_the_mix_says() {
    let mut model = Model::of(EN);
    let paragraphs: [&[&str]; 6] = [
        &[
            "The sprout drinks the steady air through the field and the work begins again.",
            "The leaf turns toward the cool water under the surface while light falls across the field.",
        ],
        &[
            "The stem finds the quiet shade of the row and waits for the next bright day.",
            "The rain settles into the long warmth of the afternoon while the whole row grows stronger.",
        ],
        &[
            "The sun takes in the gentle rain on its leaves before the next rain arrives.",
            "The seed holds the clear sky above it as the season moves onward.",
        ],
        &[
            "The soil spreads through the soft earth around it and the work begins again.",
            "The root drinks the rich bed it rests in while light falls across the field.",
        ],
        &[
            "The sprout turns toward the warm light of the morning and waits for the next bright day.",
            "The leaf finds the steady air through the field while the whole row grows stronger.",
        ],
        &[
            "The stem settles into the cool water under the surface before the next rain arrives.",
            "The rain takes in the quiet shade of the row as the season moves onward.",
        ],
    ];
    let cues = cues(&mut model, "A seed is planted", &paragraphs);
    let speeches = spoken(&mut model, EN, &cues);
    let drawn = timeline(cues, &speeches);
    let mut silent = drawn.clone();
    silent.cues.iter_mut().for_each(|cue| cue.pieces.clear());
    let beds = aula_sound::library::TRACKS.map(|track| (track.id, bed(track.id)));
    // The sound of each paragraph, with no margin: the bed is low under the margins too, but they are not voice.
    let (lead, trail) =
        ((LEAD_MARGIN * SAMPLE_RATE) as usize, (TRAIL_MARGIN * SAMPLE_RATE) as usize);
    let spans: Vec<_> =
        drawn.cues.iter().map(|cue| cue.at as usize..(cue.at + cue.samples) as usize).collect();
    let said = |samples: &[f32]| -> Vec<f32> {
        let sounds = spans[1..].iter().map(|span| &samples[span.start + lead..span.end - trail]);
        sounds.collect::<Vec<_>>().concat()
    };
    for gain in [0.0, 6.0, -6.0] {
        let factor = 10f64.powf(gain / 20.0) as f32;
        let speeches: Vec<Vec<f32>> =
            speeches.iter().map(|one| one.samples.iter().map(|x| x * factor).collect()).collect();
        let speeches: Vec<_> = speeches.iter().map(|one| Some(&**one)).collect();
        let mut narration = vec![0.0; drawn.samples as usize];
        for (span, speech) in spans.iter().zip(&speeches) {
            narration[span.clone()].copy_from_slice(speech.unwrap());
        }
        let voice = loudness(&said(&narration));
        for (track, bed) in &beds {
            let levels = [1, 2, 4].map(|index| {
                let music = |timeline: &ChapterTimeline| {
                    bed.chapter(&Chapter::of(timeline, &speeches, index, 8)).unwrap()
                };
                let (ducked, full) = (music(&drawn), music(&silent));
                let mut ducks = spans.windows(2).map(|pair| {
                    let pause = pair[0].end..pair[1].start;
                    20.0 * (rms(&ducked[pause.clone()]) / rms(&full[pause])).log10()
                });
                let heading = ducks.next().unwrap();
                let mut between: Vec<f64> = ducks.collect();
                between.sort_by(f64::total_cmp);
                Levels {
                    under: voice - loudness(&said(&ducked)),
                    // The first 2 seconds are the crossfade.
                    full: voice - loudness(&full[2 * SAMPLE_RATE as usize..narration.len()]),
                    swell: heading - between[between.len() / 2],
                }
            });
            println!("{track}, a voice of {voice:.1} LUFS: {levels:.1?}");
            for one in &levels {
                assert!((one.under - Mix::DEFAULT.under_voice).abs() <= 1.5, "{track}: {one:?}");
                assert!(one.full < one.under, "{track}: {one:?}");
                assert!(one.swell.abs() <= 1.5, "{track}: {one:?}");
            }
            // A chapter with more instruments has a louder bed.
            for pair in levels.windows(2) {
                assert!(pair[1].under < pair[0].under, "{track}: {pair:?}");
                assert!(pair[1].full < pair[0].full, "{track}: {pair:?}");
            }
        }
    }
}

/// [`measured`] samples over `hz` when `high`, or under it: a Butterworth filter of the 4th order.
fn pass(samples: &[f64], hz: f64, high: bool) -> Vec<f64> {
    let k = (PI * hz / BAND_RATE).tan();
    let once = |samples: &[f64], q: f64| {
        let a0 = 1.0 + k / q + k * k;
        let b = if high { [1.0, -2.0, 1.0] } else { [k * k, 2.0 * k * k, k * k] };
        let a = [2.0 * (k * k - 1.0), 1.0 - k / q + k * k].map(|a| a / a0);
        filtered(samples, b.map(|b| b / a0), a)
    };
    once(&once(samples, 0.541_196_1), 1.306_563)
}

/// `samples` at [`BAND_RATE`]. The music has no sound above it. The slope of a filter depends on the rate, and the measures of
/// the bands are those of this rate.
fn measured(samples: &[f32]) -> Vec<f32> {
    resampled(samples.to_vec(), SAMPLE_RATE as u32, BAND_RATE as u32).unwrap()
}

/// [`measured`] samples in the mids (500 to 2,000 Hz) or in the highs (over 4,800 Hz).
fn band(samples: &[f32], highs: bool) -> Vec<f64> {
    let samples: Vec<f64> = samples.iter().map(|&x| x.into()).collect();
    if highs {
        pass(&samples, 4_800.0, true)
    } else {
        pass(&pass(&samples, 500.0, true), 2_000.0, false)
    }
}

/// The decibels of the mean power of `samples`.
fn power(samples: &[f64]) -> f64 {
    10.0 * (samples.iter().map(|x| x * x).sum::<f64>() / samples.len() as f64).log10()
}

/// How far the typical level of the voice `speech` is over the mean level of `music` in a band, in decibels. The typical
/// level is the median of the pieces of 20 ms that are not pauses.
fn over(speech: &[f32], music: &[f32], highs: bool) -> f64 {
    let (speech, music) = (measured(speech), measured(music));
    let own: Vec<f64> = speech.iter().map(|&x| x.into()).collect();
    let own_band = band(&speech, highs);
    let pause = power(&own) - 20.0;
    let pieces = own.as_chunks::<480>().0.iter().zip(own_band.as_chunks::<480>().0);
    let mut spoken: Vec<f64> =
        pieces.filter(|(own, _)| power(*own) > pause).map(|(_, band)| power(band)).collect();
    spoken.sort_by(f64::total_cmp);
    spoken[spoken.len() / 2] - power(&band(&music, highs))
}

/// `samples` with the sound over 2,400 Hz, and so all the highs, `db` decibels lower (higher, when it is negative).
/// The filter runs forward and backward, so the parts stay in phase.
fn darker(samples: &[f32], db: f64) -> Vec<f32> {
    let own: Vec<f64> = measured(samples).into_iter().map(f64::from).collect();
    let mut high = pass(&own, 2_400.0, true);
    high.reverse();
    let mut high = pass(&high, 2_400.0, true);
    high.reverse();
    let cut = 1.0 - 10f64.powf(-db / 20.0);
    let dark = own.iter().zip(high).map(|(x, high)| (x - high * cut) as f32).collect();
    resampled(dark, BAND_RATE as u32, SAMPLE_RATE as u32).unwrap()
}

/// The music under a voice of each language, and under the same voice with lower highs. The music is a loop of 30 s or more
/// under one long speech, so its measure does not come from the notes under a few words.
///
/// The highs of the music follow those of the voice from one end to the other: they keep their level under a voice with very
/// strong highs, and get the deepest cut under a voice with none. So the change does not depend on how dark the voice is.
/// It is less than 10 dB in a track with most of its highs at the edge of the band.
#[test]
fn no_band_of_the_music_is_near_the_voice() {
    let beds = aula_sound::library::TRACKS.map(|track| (track.id, bed(track.id)));
    let texts: [(NarrationLanguage, &[&str]); 3] = [
        (EN, &["The scene that leaves the box has shapes and movements, but no picture yet."]),
        (PT, &["Uma imagem começa a se mover quando as suas palavras começam."]),
        (ES, &["Una imagen empieza a moverse cuando empiezan sus palabras."]),
    ];
    for (language, text) in texts {
        let mut model = Model::of(language);
        let cues = cues(&mut model, "2", &[text]);
        let speech = spoken(&mut model, language, &cues[1..]).swap_remove(0).samples;
        let dark = darker(&speech, 3.0);
        for (track, bed) in &beds {
            let music = |speech: &[f32]| {
                let length = 40 * SAMPLE_RATE as u32;
                let (samples, levels) = (speech.len() as u32, levels(speech));
                let span = Span { start: 0, end: length, kind: SpanKind::Speech };
                let voices = vec![Voice { at: 0, samples, levels }];
                let (spans, lights) = (vec![span], vec![]);
                let (index, count, sample_rate) = (4, 8, SAMPLE_RATE);
                let chapter = Chapter { sample_rate, length, index, count, spans, lights, voices };
                // The first 2 seconds are the crossfade.
                bed.chapter(&chapter).unwrap()[2 * SAMPLE_RATE as usize..].to_vec()
            };
            let (under, under_dark) = (music(&speech), music(&dark));
            let distances = [
                over(&speech, &under, false),
                over(&speech, &under, true),
                over(&dark, &under_dark, false),
                over(&dark, &under_dark, true),
            ];
            println!("{language:?} {track}: {distances:.1?}");
            assert!(distances.iter().all(|&one| one > BAND_UNDER_VOICE - 1.5), "{distances:?}");
            let highs = |db: f64| {
                // The whole music follows the loudness of the voice, so this voice gets its own loudness again.
                let other = darker(&speech, db);
                let gain = 10f64.powf((loudness(&speech) - loudness(&other)) / 20.0) as f32;
                let music = music(&other.iter().map(|x| x * gain).collect::<Vec<_>>());
                power(&band(&measured(&music), true))
            };
            let cut = highs(40.0) - highs(-20.0);
            println!("{language:?} {track}: the highs go down by {cut:.1} dB");
            assert!(cut < -3.0, "{language:?} {track}: {cut}");
        }
    }
}

/// aula/dora-pt has the highest peaks of the voices of aula. The peak of the mix is that of the voice, so one track is
/// enough.
#[test]
fn the_true_peak_of_a_video_is_at_most_minus_1_dbtp() {
    let mut model = Model::of(PT);
    let paragraphs: [&[&str]; 2] = [
        &[
            "A narração lê cada palavra com a voz da sua língua.",
            "Por que o backend demora 50 ms para responder?",
        ],
        &[
            "Em 2024, o coração da manhã guarda cada arquivo com carinho.",
            "O filho caminha pela terra e sonha com o ferro do carro.",
        ],
    ];
    let cues = cues(&mut model, "O som da língua", &paragraphs);
    let speeches = spoken(&mut model, PT, &cues);
    let drawn = timeline(cues, &speeches);
    let samples: Vec<_> = speeches.iter().map(|one| Some(&*one.samples)).collect();
    let music = ChapterMix::new(&bed("major-125"), &Chapter::of(&drawn, &samples, 0, 1)).unwrap();
    let sounds = drawn.cues.iter().zip(&speeches);
    let sounds = sounds.map(|(cue, one)| Sound { at: cue.at as u32, samples: &one.samples });
    let mix = music.mix(&sounds.collect::<Vec<_>>()).unwrap();
    let peak = true_peak(&mix);
    println!("{:.1} s, {:.1} LUFS, {peak:.2} dBTP", mix.len() as f64 / SAMPLE_RATE, loudness(&mix));
    assert!(mix.len() as f64 > 15.0 * SAMPLE_RATE);
    assert!(peak <= -1.0, "{peak} dBTP");
}
