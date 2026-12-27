//! The level of the music under the narration, with the real voices and the stems of the library.
//!
//! The measures of this file are not those of the engine (`aula_stage::loudness`): a test of the engine by its own measure
//! shows nothing. The loudness is that of EBU R128, and the true peak that of ITU-R BS.1770 with 4 times the samples.

use std::f64::consts::PI;

use aula_contract::NarrationLanguage;
use aula_narration::cue::{CueSpeech, joined};
use aula_narration::script::{Cue, CueKind};
use aula_narration::speech::{Said, speak};
use aula_script::narration::{Kind, Line, Spoken, narration};
use aula_script::pace::{LEAD_MARGIN, TRAIL_MARGIN, speech_by_level};
use aula_site::catalog::voice_files;
use aula_site::stems;
use aula_stage::Clock;
use aula_stage::chapter::FPS;
use aula_stage::mix::{ChapterMix, Sound};
use aula_stage::music::{Bed, Chapter, Ducks, Mix};
use aula_stage::timeline::{ChapterTimeline, CuePlace, Piece};
use aula_voice_tts::{Engine, Options};
use serde_json::{Value, json};

use super::{EN, Model, PT, cached, parts, place, say};

/// The samples of a second.
const RATE: f64 = aula_voice_tts::SAMPLE_RATE as f64;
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
    let (k, q) = ((PI * 1681.974450955533 / RATE).tan(), 0.7071752369554196);
    let high = 10f64.powf(3.999843853973347 / 20.0);
    let band = high.powf(0.4996667741545416);
    let a0 = 1.0 + k / q + k * k;
    let shelf = filtered(
        &samples,
        [high + band * k / q + k * k, 2.0 * (k * k - high), high - band * k / q + k * k]
            .map(|b| b / a0),
        [2.0 * (k * k - 1.0), 1.0 - k / q + k * k].map(|a| a / a0),
    );
    let (k, q) = ((PI * 38.13547087602444 / RATE).tan(), 0.5003270373238773);
    let a0 = 1.0 + k / q + k * k;
    let a = [2.0 * (k * k - 1.0), 1.0 - k / q + k * k].map(|a| a / a0);
    let weighted = filtered(&shelf, [1.0, -2.0, 1.0], a);
    let (block, step) = ((0.4 * RATE) as usize, (0.1 * RATE) as usize);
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
            let said = |tokens: &[u32]| {
                let said = engine.speak(tokens, &Options::default()).unwrap();
                let equalize = |samples: &mut [f32]| engine.equalize(samples);
                let (samples, sound) =
                    speech_by_level(&said.audio, &sentence.plain, RATE, equalize).unwrap();
                Ok(Said { samples, sound, frames: said.durations })
            };
            speak(&mut model.reader(), &sentence, said).unwrap().speech
        });
        joined(sentences.collect(), cue.sentence_pause)
    };
    cues.iter().map(&mut speech).collect()
}

/// The timeline of the chapter that says `cues` with `speeches`, with no wait and no clip: each speech is in one piece.
fn timeline(cues: Vec<Cue>, speeches: &[CueSpeech]) -> ChapterTimeline {
    let line = |cue: Cue| Line {
        text: cue.text,
        words: cue.words,
        kind: match cue.kind {
            CueKind::Title => Kind::Title,
            CueKind::Heading => Kind::Heading,
            CueKind::Paragraph => Kind::Paragraph,
        },
        place: cue.place,
        pause: cue.pause,
        sentences: cue.sentences.into_iter().map(|word| word as usize).collect(),
        sentence_pause: cue.sentence_pause,
    };
    let places = |places: &[u32]| Some(places.iter().map(|&at| at.into()).collect());
    let spoken = |speech: &CueSpeech| Spoken {
        samples: speech.samples.len() as i64,
        words: places(&speech.words),
        sentences: places(&speech.sentences),
        spoken: None,
    };
    let lines: Vec<_> = cues.into_iter().map(line).collect();
    let spoken: Vec<_> = speeches.iter().map(spoken).collect();
    let narration = narration(&lines, &spoken, RATE).unwrap();
    let place = |cue: &aula_stage::narration::Cue| {
        let (at, samples) = (cue.speech_start_frame, cue.end_frame - cue.speech_start_frame);
        CuePlace { at, samples, pieces: vec![Piece { from: 0, at, samples }] }
    };
    ChapterTimeline {
        clock: Clock { rate: RATE, fps: FPS },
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
    let files = stems::pick(track, SEED).unwrap().files;
    let samples = files.iter().map(|file| stems::samples(&cached(file), &file.name).unwrap());
    Bed::of(track, samples.collect(), Mix::DEFAULT, &Ducks::DEFAULT).unwrap()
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
    let beds = stems::TRACKS.map(|track| (track.id, bed(track.id)));
    // The sound of each paragraph, with no margin: the bed is low under the margins too, but they are not voice.
    let (lead, trail) = ((LEAD_MARGIN * RATE) as usize, (TRAIL_MARGIN * RATE) as usize);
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
                    full: voice - loudness(&full[2 * RATE as usize..narration.len()]),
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
    println!("{:.1} s, {:.1} LUFS, {peak:.2} dBTP", mix.len() as f64 / RATE, loudness(&mix));
    assert!(mix.len() as f64 > 15.0 * RATE);
    assert!(peak <= -1.0, "{peak} dBTP");
}
