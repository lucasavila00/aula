//! The speech of a cue of aula-voice, in one engine call: the G2P of the language and the project
//! lexicon give the phonemes of each sentence, the token table cuts them into model calls
//! (`aula_voice_tts::tokens`), the model gives the audio and the frames of each token, the
//! frames give each phoneme its samples, the sounds of each word read alone are aligned to them
//! (`aula_voice_tts::align_words`), and the pace of the cue joins the sentences
//! (`aula_script::pace`). A word starts at a sample: the frames of its first sound times the hop
//! of the model.
//!
//! The predicted clock (`time`) is the same path with the duration predictor alone: no sound. A
//! voice with no durations (Phonon) gets its word starts from the speech of aula-voice
//! (`warped`). The engine keeps the readings of a run: a text is read once for each language and
//! lexicon.

use std::cell::RefCell;
use std::collections::HashMap;

use aula_script::narration::Spoken;
use aula_script::pace::{SentenceSound, pace_cue, pace_speech};
use aula_voice_tts::tokens::{self, MAX_CALL_PHONEMES, MAX_PHONEME_LENGTH};
use aula_voice_tts::{Phone, align_words};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::LexiconEntry;
use crate::convert::err_code;
use crate::lexicon::{FrontEnd, Project};

/// Samples a second of the speech.
const RATE: f64 = aula_voice_tts::SAMPLE_RATE as f64;

/// The text of a cue: its words, the first word of each sentence, and the seconds from the last
/// sound of a sentence to the first sound of the next.
pub(crate) struct Cue {
    pub(crate) words: Vec<String>,
    pub(crate) sentences: Vec<u32>,
    pub(crate) pause: f64,
}

/// Why a cue has no speech.
#[derive(Debug, PartialEq)]
pub(crate) enum NoSpeech {
    /// The cue has no phonemes.
    Phonemes,
    /// Its phonemes have no sound.
    Spoken,
}

/// The G2P of the cues: the phonemes of a text as the G2P gives them (marks and stress marks
/// too).
pub(crate) trait Reader {
    /// The phonemes of `text`.
    fn phonemes(&mut self, text: &str) -> Result<String, Diagnostic>;
    /// The phonemes of each of `words`, read alone.
    fn alone(&mut self, words: &[String]) -> Result<Vec<String>, Diagnostic>;
    /// The phonemes of `text` and the words of it that no dictionary has.
    fn unknowns(&mut self, text: &str) -> Result<(String, Vec<String>), Diagnostic>;
}

/// The model of a voice: one call of token ids, with the pads.
pub(crate) trait Voice {
    /// Samples a frame.
    fn hop(&self) -> i64;
    /// The audio and the frames of each token.
    fn speak(&mut self, ids: &[u32]) -> Result<(Vec<f32>, Vec<u32>), Diagnostic>;
    /// The frames of each token, with no audio.
    fn durations(&mut self, ids: &[u32]) -> Result<Vec<u32>, Diagnostic>;
}

thread_local! {
    /// The phonemes of each text of a run, by front end and project lexicon.
    static READINGS: RefCell<HashMap<(FrontEnd, String, String), String>> = RefCell::new(HashMap::new());
}

/// The G2P of the language set now (`set-narration-language`) with a project lexicon, with the
/// readings of the run.
pub(crate) struct Readings {
    front_end: FrontEnd,
    project: Project,
    lexicon: String,
}

impl Readings {
    pub(crate) fn new(lexicon: Vec<LexiconEntry>) -> Readings {
        let key = format!("{lexicon:?}");
        Readings {
            front_end: crate::text::front_end(),
            project: crate::lexicon::project(lexicon).0,
            lexicon: key,
        }
    }

    fn key(&self, text: &str) -> (FrontEnd, String, String) {
        (self.front_end, self.lexicon.clone(), text.to_string())
    }

    fn kept(&self, text: &str) -> Option<String> {
        READINGS.with(|r| r.borrow().get(&self.key(text)).cloned())
    }

    fn keep(&self, text: &str, phonemes: &str) {
        READINGS.with(|r| r.borrow_mut().insert(self.key(text), phonemes.to_string()));
    }
}

impl Reader for Readings {
    fn phonemes(&mut self, text: &str) -> Result<String, Diagnostic> {
        if let Some(kept) = self.kept(text) {
            return Ok(kept);
        }
        let phonemes = self.front_end.phonemize_words(&self.project.apply(text))?;
        self.keep(text, &phonemes);
        Ok(phonemes)
    }

    fn alone(&mut self, words: &[String]) -> Result<Vec<String>, Diagnostic> {
        if self.front_end != FrontEnd::British {
            return words.iter().map(|w| self.phonemes(w)).collect();
        }
        // The tagger reads the words that the run has not read in one batch.
        let mut out: Vec<Option<String>> = words.iter().map(|w| self.kept(w)).collect();
        let missing: Vec<usize> = (0..words.len()).filter(|&i| out[i].is_none()).collect();
        let said: Vec<String> = missing
            .iter()
            .map(|&i| crate::lexicon::say(&self.project.apply(&words[i]), FrontEnd::British))
            .collect();
        let read = if said.is_empty() { Vec::new() } else { crate::text::phonemize_many(&said)? };
        for (&i, phonemes) in missing.iter().zip(read) {
            self.keep(&words[i], &phonemes);
            out[i] = Some(phonemes);
        }
        Ok(out.into_iter().map(Option::unwrap_or_default).collect())
    }

    fn unknowns(&mut self, text: &str) -> Result<(String, Vec<String>), Diagnostic> {
        if !self.front_end.has_dictionary_misses() {
            return Ok((self.phonemes(text)?, Vec::new()));
        }
        let said = crate::lexicon::say(&self.project.apply(text), FrontEnd::British);
        crate::text::phonemize_with_unknowns(&said)
    }
}

/// The words `[first, end)` of each sentence of a cue of `count` words whose sentences start at
/// `starts`: `0` first, and in order.
fn sentence_ranges(starts: &[u32], count: usize) -> Result<Vec<(usize, usize)>, Diagnostic> {
    let starts: Vec<usize> = starts.iter().map(|&s| s as usize).collect();
    let ordered = starts.windows(2).all(|w| w[0] < w[1]);
    if starts.first() != Some(&0) || !ordered || starts.last().is_some_and(|&l| l >= count.max(1)) {
        return Err(err_code(
            format!("the sentence starts {starts:?} do not fit a cue of {count} words"),
            None,
            "speech-sentences",
        ));
    }
    Ok(starts
        .iter()
        .enumerate()
        .map(|(k, &s)| (s, starts.get(k + 1).copied().unwrap_or(count)))
        .collect())
}

/// The text of each sentence of `cue`, for a voice that reads text: its words that are not empty
/// (a sign whose number has its words has no words of its own), with one space.
pub(crate) fn sentence_texts(cue: &Cue) -> Result<Vec<String>, Diagnostic> {
    Ok(sentence_ranges(&cue.sentences, cue.words.len())?
        .into_iter()
        .map(|(first, end)| {
            cue.words[first..end]
                .iter()
                .filter(|w| !w.is_empty())
                .cloned()
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect())
}

/// One sentence of a cue: its words, its phonemes, and the token ids and the phonemes of each of
/// its model calls (without the pads).
struct Sentence {
    words: (usize, usize),
    phonemes: String,
    calls: Vec<(Vec<u32>, Vec<char>)>,
}

/// The sentences of `cue`, each phonemized in its own pass and cut into calls of at most
/// [`MAX_CALL_PHONEMES`].
fn prepare(
    reader: &mut dyn Reader,
    cue: &Cue,
) -> Result<Result<Vec<Sentence>, NoSpeech>, Diagnostic> {
    if cue.words.is_empty() {
        return Ok(Err(NoSpeech::Phonemes));
    }
    let mut sentences = Vec::new();
    for (first, end) in sentence_ranges(&cue.sentences, cue.words.len())? {
        let phonemes = tokens::keep_vocab(&reader.phonemes(&cue.words[first..end].join(" "))?);
        let calls = tokens::batches(&phonemes, MAX_CALL_PHONEMES)
            .into_iter()
            .map(|batch| {
                let (ids, known) = tokens::tokenize(&batch);
                if ids.is_empty() {
                    return Err(err_code(
                        format!(
                            "No phonemes of {:?} ({batch:?}) are in the model's token table",
                            cue.words.join(" ")
                        ),
                        None,
                        "speech-tokens",
                    ));
                }
                Ok((ids, known))
            })
            .collect::<Result<Vec<_>, _>>()?;
        sentences.push(Sentence { words: (first, end), phonemes, calls });
    }
    if sentences.iter().all(|s| s.calls.is_empty()) {
        return Ok(Err(NoSpeech::Phonemes));
    }
    let sound =
        |s: &Sentence| s.calls.iter().any(|(_, known)| known.iter().any(|&c| tokens::is_sound(c)));
    if !sentences.iter().any(sound) {
        return Ok(Err(NoSpeech::Spoken));
    }
    Ok(Ok(sentences))
}

/// The ids of one call: the pads at both ends.
fn padded(ids: &[u32]) -> Vec<u32> {
    let mut call = Vec::with_capacity(ids.len() + 2);
    call.push(tokens::PAD);
    call.extend_from_slice(ids);
    call.push(tokens::PAD);
    call
}

/// The samples of each phoneme of one call, from `offset` (the samples of the calls before it in
/// its sentence): phoneme i is token i + 1 of the call, after the first pad.
fn phones(known: &[char], durations: &[u32], offset: i64, hop: i64, out: &mut Vec<Phone>) {
    let frames = |i: usize| i64::from(durations.get(i).copied().unwrap_or(0)) * hop;
    let mut edge = frames(0);
    for (i, &phoneme) in known.iter().enumerate() {
        let next = edge + frames(i + 1);
        out.push(Phone { phoneme, start: offset + edge, end: offset + next });
        edge = next;
    }
}

/// The sample where each of `words` starts in the speech whose phonemes are `phones`: the sounds
/// of each word read alone, aligned to the spoken sounds.
fn word_starts(
    reader: &mut dyn Reader,
    words: &[String],
    phones: &[Phone],
) -> Result<Vec<i64>, Diagnostic> {
    let read: Vec<Vec<char>> = reader
        .alone(words)?
        .iter()
        .map(|r| r.chars().filter(|&c| tokens::is_sound(c)).collect())
        .collect();
    let spoken: Vec<Phone> =
        phones.iter().copied().filter(|p| tokens::is_sound(p.phoneme)).collect();
    if spoken.is_empty() {
        let text = words.join(" ");
        let message = if read.iter().any(|w| !w.is_empty()) {
            format!("the narrator gave no phoneme timings for {text:?}")
        } else {
            format!("Nothing to say: {text:?} has no spoken sounds")
        };
        return Err(err_code(message, None, "speech-no-sound"));
    }
    Ok(align_words(&spoken, &read).into_iter().map(|s| s.start).collect())
}

/// The number of words that the narrator speaks in `sentences`.
fn spoken_words(sentences: &[Sentence]) -> usize {
    sentences.iter().map(|s| tokens::spoken_words(&s.phonemes)).sum()
}

/// The speech of `cue` with `voice`: its samples and its clock.
pub(crate) fn speak(
    voice: &mut dyn Voice,
    reader: &mut dyn Reader,
    cue: &Cue,
) -> Result<Result<(Vec<f32>, Spoken), NoSpeech>, Diagnostic> {
    let sentences = match prepare(reader, cue)? {
        Ok(s) => s,
        Err(no) => return Ok(Err(no)),
    };
    let hop = voice.hop();
    let mut sounds = Vec::with_capacity(sentences.len());
    let mut starts = Vec::with_capacity(sentences.len());
    let mut texts = Vec::with_capacity(sentences.len());
    for s in &sentences {
        let mut sound: Vec<f32> = Vec::new();
        let mut timed = Vec::new();
        for (ids, known) in &s.calls {
            let (audio, durations) = voice.speak(&padded(ids))?;
            phones(known, &durations, sound.len() as i64, hop, &mut timed);
            sound.extend(audio);
        }
        let words = &cue.words[s.words.0..s.words.1];
        starts.push(word_starts(reader, words, &timed)?);
        texts.push(words.join(" "));
        sounds.push(sound);
    }
    let (samples, mut spoken) = pace_speech(&sounds, &texts, Some(&starts), cue.pause, RATE)
        .map_err(|m| err_code(m, None, "speech-no-sound"))?;
    spoken.spoken = Some(spoken_words(&sentences));
    Ok(Ok((samples, spoken)))
}

/// The clock of `cue` with the duration predictor of `voice` alone: the sound of a sentence is
/// from the start of its first sound token to the end of its last one.
pub(crate) fn time(
    voice: &mut dyn Voice,
    reader: &mut dyn Reader,
    cue: &Cue,
) -> Result<Result<Spoken, NoSpeech>, Diagnostic> {
    let sentences = match prepare(reader, cue)? {
        Ok(s) => s,
        Err(no) => return Ok(Err(no)),
    };
    let hop = voice.hop();
    let mut spans = Vec::with_capacity(sentences.len());
    for s in &sentences {
        let mut timed = Vec::new();
        let mut offset = 0;
        for (ids, known) in &s.calls {
            let durations = voice.durations(&padded(ids))?;
            phones(known, &durations, offset, hop, &mut timed);
            offset += durations.iter().map(|&d| i64::from(d)).sum::<i64>() * hop;
        }
        let words = &cue.words[s.words.0..s.words.1];
        let mut sounds = timed.iter().filter(|p| tokens::is_sound(p.phoneme));
        let (Some(first), Some(last)) =
            (sounds.next(), timed.iter().rfind(|p| tokens::is_sound(p.phoneme)))
        else {
            return Err(err_code(
                format!("the voice gave no sound for the sentence {:?}", words.join(" ")),
                None,
                "speech-no-sound",
            ));
        };
        let (start, end) = (first.start, last.end);
        spans.push(SentenceSound { start, end, words: Some(word_starts(reader, words, &timed)?) });
    }
    let mut spoken = pace_cue(&spans, cue.pause, RATE);
    spoken.spoken = Some(spoken_words(&sentences));
    Ok(Ok(spoken))
}

/// The notes of `aula check` for the words of a cue: the phonemes of the cue, of each word alone,
/// and the words that no dictionary has.
pub(crate) fn cue_phonemes(
    reader: &mut dyn Reader,
    words: &[String],
) -> Result<(String, Vec<String>, Vec<String>), Diagnostic> {
    let alone = reader.alone(words)?;
    let (phonemes, unknowns) = reader.unknowns(&words.join(" "))?;
    Ok((phonemes, alone, unknowns))
}

/// The speech of a voice with no durations: `sounds` is its sound of each sentence of `cue`. The
/// pace is the one of every voice; the start of each word is the sample of the start of that word
/// in `reference` (the speech of aula-voice of the same cue) on the warp of the two sounds, which
/// goes through the start of each sentence.
pub(crate) fn warped(
    sounds: &[Vec<f32>],
    cue: &Cue,
    reference: &[f32],
    clock: &Spoken,
) -> Result<(Vec<f32>, Spoken), Diagnostic> {
    let ranges = sentence_ranges(&cue.sentences, cue.words.len())?;
    let texts = sentence_texts(cue)?;
    let (samples, mut spoken) = pace_speech(sounds, &texts, None, cue.pause, RATE)
        .map_err(|m| err_code(m, None, "speech-no-sound"))?;
    let starts = spoken.sounds.clone().unwrap_or_default();
    let length = reference.len() as i64;
    let marks: Vec<u32> =
        clock.words.iter().flatten().map(|&w| w.min(length).max(0) as u32).collect();
    // The start of each sentence is the start of its first sound in both speeches.
    let anchors: Vec<(u32, u32)> = ranges
        .iter()
        .enumerate()
        .skip(1)
        .map(|(k, &(first, _))| {
            (marks.get(first).copied().unwrap_or(0), starts.get(k).copied().unwrap_or(0) as u32)
        })
        .collect();
    let warped = aula_voice_tts::warp(reference, &samples, &marks, &anchors)
        .map_err(|e| err_code(e.0, None, "warp-error"))?;
    spoken.words = Some(warped.into_iter().map(i64::from).collect());
    Ok((samples, spoken))
}

/// `aula tokens`: the phonemes and the token ids of each model call of `text`, in batches of at
/// most [`MAX_PHONEME_LENGTH`] phonemes.
pub(crate) fn token_batches(
    reader: &mut dyn Reader,
    text: &str,
) -> Result<Vec<(String, Vec<u32>)>, Diagnostic> {
    let phonemes = tokens::keep_vocab(&reader.phonemes(text)?);
    Ok(tokens::batches(&phonemes, MAX_PHONEME_LENGTH)
        .into_iter()
        .map(|batch| {
            let ids = tokens::tokenize(&batch).0;
            (batch, ids)
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A G2P that reads a text as its letters, in lower case.
    struct Letters;

    impl Reader for Letters {
        fn phonemes(&mut self, text: &str) -> Result<String, Diagnostic> {
            Ok(text.to_lowercase())
        }
        fn alone(&mut self, words: &[String]) -> Result<Vec<String>, Diagnostic> {
            Ok(words.iter().map(|w| w.to_lowercase()).collect())
        }
        fn unknowns(&mut self, text: &str) -> Result<(String, Vec<String>), Diagnostic> {
            Ok((text.to_lowercase(), Vec::new()))
        }
    }

    /// A voice that gives each token `frames` frames of 1,200 samples (a multiple of the 10 ms of
    /// the level scan), loud for a sound and silent for any other token. It counts its calls.
    struct Tones {
        frames: u32,
        calls: usize,
    }

    impl Voice for Tones {
        fn hop(&self) -> i64 {
            1200
        }
        fn speak(&mut self, ids: &[u32]) -> Result<(Vec<f32>, Vec<u32>), Diagnostic> {
            self.calls += 1;
            let durations = self.durations(ids)?;
            let mut audio = Vec::new();
            for &id in ids {
                let sound = tokens::VOCAB.iter().any(|&(c, i)| i == id && tokens::is_sound(c));
                let n = (self.frames * 1200) as usize;
                audio.extend((0..n).map(|i| {
                    if !sound {
                        0.0
                    } else if i % 2 == 0 {
                        0.5
                    } else {
                        -0.5
                    }
                }));
            }
            Ok((audio, durations))
        }
        fn durations(&mut self, ids: &[u32]) -> Result<Vec<u32>, Diagnostic> {
            Ok(vec![self.frames; ids.len()])
        }
    }

    fn cue(text: &str, sentences: &[u32]) -> Cue {
        Cue {
            words: text.split(' ').map(str::to_string).collect(),
            sentences: sentences.to_vec(),
            pause: 1.0,
        }
    }

    #[test]
    fn speak_and_time_give_the_same_clock() {
        let cue = cue("Hi you. A cat sat.", &[0, 2]);
        let mut voice = Tones { frames: 2, calls: 0 };
        let (samples, spoken) = speak(&mut voice, &mut Letters, &cue).unwrap().unwrap();
        let timed = time(&mut voice, &mut Letters, &cue).unwrap().unwrap();
        assert_eq!(spoken, timed);
        assert_eq!(samples.len() as i64, spoken.samples);
        assert_eq!(spoken.spoken, Some(5));
        // A word starts at a sample of the grid of its frames: "Hi" at its first sound, after the
        // lead margin.
        let lead = (aula_script::pace::LEAD_MARGIN * RATE) as i64;
        assert_eq!(spoken.words.as_ref().unwrap()[0], lead);
        // "you" starts after "hi" and the space: three tokens of two frames.
        assert_eq!(spoken.words.as_ref().unwrap()[1], lead + 3 * 2 * 1200);
    }

    #[test]
    fn a_long_sentence_is_cut_into_calls_and_its_words_stay_in_order() {
        let text = vec!["word"; 80].join(" ") + ".";
        let mut voice = Tones { frames: 1, calls: 0 };
        let (_, spoken) = speak(&mut voice, &mut Letters, &cue(&text, &[0])).unwrap().unwrap();
        assert_eq!(voice.calls, 2);
        let words = spoken.words.unwrap();
        assert_eq!(words.len(), 80);
        assert!(words.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn a_cue_with_no_phonemes_or_no_sound_has_no_speech() {
        let mut voice = Tones { frames: 1, calls: 0 };
        let none = Cue { words: Vec::new(), sentences: Vec::new(), pause: 1.0 };
        assert_eq!(
            speak(&mut voice, &mut Letters, &none).unwrap().unwrap_err(),
            NoSpeech::Phonemes
        );
        assert_eq!(
            time(&mut voice, &mut Letters, &cue("\u{1}", &[0])).unwrap().unwrap_err(),
            NoSpeech::Phonemes
        );
        assert_eq!(
            speak(&mut voice, &mut Letters, &cue("...", &[0])).unwrap().unwrap_err(),
            NoSpeech::Spoken
        );
        assert_eq!(voice.calls, 0);
    }

    #[test]
    fn sentence_starts_that_do_not_fit_are_an_error() {
        let mut voice = Tones { frames: 1, calls: 0 };
        let error = time(&mut voice, &mut Letters, &cue("a b", &[1])).err().unwrap();
        assert!(error.message.contains("do not fit a cue of 2 words"), "{}", error.message);
        assert!(sentence_texts(&cue("a b", &[0, 2])).is_err());
    }

    #[test]
    fn the_text_of_a_sentence_has_no_empty_words() {
        let mut c = cue("a x b. c", &[0, 3]);
        c.words[1] = String::new();
        assert_eq!(sentence_texts(&c).unwrap(), ["a b.", "c"]);
    }

    #[test]
    fn token_batches_keep_the_phonemes_of_the_table() {
        let batches = token_batches(&mut Letters, "Ab, gb.").unwrap();
        assert_eq!(batches, [("ab, b.".to_string(), vec![43, 44, 3, 16, 44, 4])]);
    }

    #[test]
    fn the_notes_have_the_cue_and_each_word_alone() {
        let words = ["Hi".to_string(), "you.".to_string()];
        let (phonemes, alone, unknowns) = cue_phonemes(&mut Letters, &words).unwrap();
        assert_eq!(
            (phonemes.as_str(), alone, unknowns),
            ("hi you.", vec!["hi".into(), "you.".into()], vec![])
        );
    }
}
