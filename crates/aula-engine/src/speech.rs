//! The speech of one sentence ([ADR 59](../../../docs/adr/59-speech-is-one-sentence.md)). For aula-voice it is
//! one engine call: the G2P of the language and the project lexicon give the phonemes of the sentence, the
//! token table gives their ids (`aula_voice_tts::tokens`), and one call of the model gives the audio and the
//! frames of each token. A sentence that is too long for one call is an error. The frames give each phoneme its
//! samples, and the sounds of each word read alone are aligned to them (`aula_voice_tts::align_words`). A word
//! starts at a sample: the frames of its first sound times the hop of the model. A sound has the frames of its
//! own token, of the stress marks before it and of the tilde after it ([`sounds`]). The sound of the sentence
//! is found in the audio by its level: its first word starts there, and each other word has its predicted place
//! in the audio ([`speak`]). `aula_script::pace` cuts the audio to that sound and its margins. The equalizer of
//! the voice (`aula_voice_tts::Engine::equalize`) is the last step.
//!
//! The predicted clock (`time`) comes from the lengths of the tokens alone, with no audio. It is near the clock of
//! the speech, and not equal to it. The checks use it, and never the clock of the speech.
//!
//! A voice that reads text has no durations: its sound is found by its level too, and its word starts come from the
//! speech of aula-voice (`warped`). The engine keeps the readings of a run: a text is read once for each language
//! and lexicon.

use std::cell::RefCell;
use std::collections::HashMap;

use aula_script::pace::{SentenceClock, SentenceSound, cut_sentence, sound_by_level};
use aula_script::sentences::Sentence;
use aula_voice_tts::tokens::{self, MAX_CALL_PHONEMES};
use aula_voice_tts::{Phone, align_words};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::LexiconEntry;
use crate::convert::{diagnostic, err_code};
use crate::lexicon::{FrontEnd, Project};

/// Samples a second of the speech.
const RATE: f64 = aula_voice_tts::SAMPLE_RATE as f64;

/// The frames from the start of the first token of a sentence to the sound that a person hears, and from the end of
/// its last token to the end of that sound: 2 frames are 25 ms. The speech that the voices learned from has it: there,
/// the first token starts at the first frame whose window of 50 ms has sound, and that sound starts 24 ms (English)
/// or 32 ms (Spanish) after the start of the token, for a vowel, a plosive or a hiss.
const EDGE_FRAMES: i64 = 2;

/// The speech of a sentence: its samples, with its margins, and the start of each of its words.
#[derive(Debug, PartialEq)]
pub(crate) struct Speech {
    pub(crate) samples: Vec<f32>,
    pub(crate) words: Vec<i64>,
}

/// Why a sentence has no speech.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum NoSpeech {
    /// The sentence has no phonemes.
    Phonemes,
    /// Its phonemes have no sound.
    Spoken,
}

/// The G2P of the sentences: the phonemes of a text as the G2P gives them (marks and stress marks
/// too).
pub(crate) trait Reader {
    /// The phonemes of `text`.
    fn phonemes(&mut self, text: &str) -> Result<String, Diagnostic>;
    /// The phonemes of each of `words`, read alone.
    fn alone(&mut self, words: &[String]) -> Result<Vec<String>, Diagnostic> {
        words.iter().map(|w| self.phonemes(w)).collect()
    }
}

/// The model of a voice: one call of token ids, with the pads.
pub(crate) trait Voice {
    /// Samples a frame.
    fn hop(&self) -> i64;
    /// The audio and the frames of each token.
    fn speak(&mut self, ids: &[u32]) -> Result<(Vec<f32>, Vec<u32>), Diagnostic>;
    /// The frames of each token, with no audio.
    fn durations(&mut self, ids: &[u32]) -> Result<Vec<u32>, Diagnostic>;
    /// The equalizer of the voice on `samples`, the whole speech of a sentence.
    fn equalize(&self, samples: &mut [f32]);
}

thread_local! {
    /// The phonemes of each text of a run, by front end and project lexicon.
    static READINGS: RefCell<HashMap<(FrontEnd, String, String), String>> = RefCell::new(HashMap::new());
}

/// The G2P of a narration language with a project lexicon, with the readings of the run.
pub(crate) struct Readings {
    front_end: FrontEnd,
    project: Project,
    lexicon: String,
}

impl Readings {
    pub(crate) fn new(lexicon: Vec<LexiconEntry>, front_end: FrontEnd) -> Readings {
        let key = format!("{lexicon:?}");
        Readings { front_end, project: crate::lexicon::project(lexicon, front_end).0, lexicon: key }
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
}

/// What the model reads of a sentence: its phonemes, and the token ids and the phonemes of its model call
/// (without the pads).
struct Read {
    phonemes: String,
    ids: Vec<u32>,
    known: Vec<char>,
}

/// The phonemes of the sentence `words` that the model reads.
fn sentence_phonemes(reader: &mut dyn Reader, words: &[String]) -> Result<String, Diagnostic> {
    Ok(tokens::keep_vocab(&reader.phonemes(&words.join(" "))?))
}

/// The number of `phonemes`, the phonemes of a sentence, when they are more than one call of the
/// model takes ([`MAX_CALL_PHONEMES`]).
fn over_limit(phonemes: &str) -> Option<usize> {
    let count = phonemes.chars().count();
    (count > MAX_CALL_PHONEMES).then_some(count)
}

/// The number of phonemes of the sentence `words` when it is too long for one call of the model.
pub(crate) fn too_many_phonemes(
    reader: &mut dyn Reader,
    words: &[String],
) -> Result<Option<usize>, Diagnostic> {
    Ok(over_limit(&sentence_phonemes(reader, words)?))
}

/// What the model reads of `sentence`. A sentence that is too long for one call of the model is an error:
/// `aula check` gives it at the line of its text (`crate::text`).
fn read(
    reader: &mut dyn Reader,
    sentence: &Sentence,
) -> Result<Result<Read, NoSpeech>, Diagnostic> {
    let phonemes = sentence_phonemes(reader, &sentence.words)?;
    if let Some(count) = over_limit(&phonemes) {
        let written = crate::lexicon::written_words(&sentence.words.join(" "));
        let written = aula_stage::words(&written);
        return Err(diagnostic(&crate::text::too_many_phonemes(&written, count)));
    }
    let (ids, known) = tokens::tokenize(&phonemes);
    if ids.is_empty() {
        return Ok(Err(NoSpeech::Phonemes));
    }
    if !known.iter().any(|&c| tokens::is_sound(c)) {
        return Ok(Err(NoSpeech::Spoken));
    }
    Ok(Ok(Read { phonemes, ids, known }))
}

/// The ids of one call: the pads at both ends.
fn padded(ids: &[u32]) -> Vec<u32> {
    let mut call = Vec::with_capacity(ids.len() + 2);
    call.push(tokens::PAD);
    call.extend_from_slice(ids);
    call.push(tokens::PAD);
    call
}

/// The samples of each sound of one call: phoneme i is token i + 1 of the call, after the first pad. The voice
/// learned to give the start of a sound to the stress marks before it, and the end of a nasal vowel to its tilde: a
/// sound has the frames of these tokens too.
fn sounds(known: &[char], durations: &[u32], hop: i64) -> Vec<Phone> {
    let frames = |i: usize| i64::from(durations.get(i).copied().unwrap_or(0)) * hop;
    let mut edge = frames(0);
    let mut stress = None;
    let mut sounds: Vec<Phone> = Vec::new();
    for (i, &phoneme) in known.iter().enumerate() {
        let start = edge;
        edge += frames(i + 1);
        if tokens::is_stress(phoneme) {
            stress = stress.or(Some(start));
            continue;
        }
        let start = stress.take().unwrap_or(start);
        if tokens::is_sound(phoneme) {
            sounds.push(Phone { phoneme, start, end: edge });
        } else if tokens::is_nasal(phoneme)
            && let Some(vowel) = sounds.last_mut()
        {
            vowel.end = edge;
        }
    }
    sounds
}

/// The predicted sound of the speech whose sounds are `spoken`, and the sample where each of `words` starts in it. The
/// sound is what a person hears, as the lengths of the tokens give it: from [`EDGE_FRAMES`] after the start of the
/// first token to [`EDGE_FRAMES`] after the end of the last one, at `hop` samples a frame. The words are the sounds of
/// each word read alone, aligned to the spoken sounds.
fn sound_and_words(
    reader: &mut dyn Reader,
    words: &[String],
    spoken: &[Phone],
    hop: i64,
) -> Result<(SentenceSound, Vec<i64>), Diagnostic> {
    let read: Vec<Vec<char>> = reader
        .alone(words)?
        .iter()
        .map(|r| r.chars().filter(|&c| tokens::is_sound(c)).collect())
        .collect();
    let (Some(first), Some(last)) = (spoken.first(), spoken.last()) else {
        let text = words.join(" ");
        let message = if read.iter().any(|w| !w.is_empty()) {
            format!("the narrator gave no phoneme timings for {text:?}")
        } else {
            format!("Nothing to say: {text:?} has no spoken sounds")
        };
        return Err(err_code(message, None, "speech-no-sound"));
    };
    let edge = EDGE_FRAMES * hop;
    let sound = SentenceSound { start: (first.start + edge).min(first.end), end: last.end + edge };
    Ok((sound, align_words(spoken, &read).into_iter().map(|s| s.start).collect()))
}

/// The sound that a person hears in `audio`, the audio of the sentence `text`.
fn heard(audio: &[f32], text: &str) -> Result<SentenceSound, Diagnostic> {
    sound_by_level(audio, text, RATE).map_err(|message| err_code(message, None, "speech-no-sound"))
}

/// The audio of a sentence, and what is measured in it.
struct Measured {
    /// The audio of the model call.
    audio: Vec<f32>,
    /// Where the sound is in the audio.
    sound: SentenceSound,
    /// The clock of the speech.
    clock: SentenceClock,
    /// The tokens of the model call, with the pads.
    tokens: Vec<u32>,
    /// The frames of each token.
    frames: Vec<u32>,
}

/// The audio of `sentence` with `voice`. Its sound is found by its level. The first word starts at the start of
/// that sound. A word inside the sentence has no silence before it, so a level does not find it: it keeps its
/// predicted place in the audio. It does not move with the start of the sentence: on 451 new sentences, the error of
/// that start says nothing about the error of the words after it.
fn measured(
    voice: &mut dyn Voice,
    reader: &mut dyn Reader,
    sentence: &Sentence,
) -> Result<Result<Measured, NoSpeech>, Diagnostic> {
    let read = match read(reader, sentence)? {
        Ok(read) => read,
        Err(no) => return Ok(Err(no)),
    };
    let tokens = padded(&read.ids);
    let (audio, frames) = voice.speak(&tokens)?;
    let spoken = sounds(&read.known, &frames, voice.hop());
    let (predicted, words) = sound_and_words(reader, &sentence.words, &spoken, voice.hop())?;
    let sound = heard(&audio, &sentence.plain)?;
    // The first word is the one that starts before the predicted sound: the edge of the sentence is in it.
    let words: Vec<i64> = words
        .into_iter()
        .map(|word| if word < predicted.start { sound.start } else { word })
        .collect();
    Ok(Ok(Measured { audio, sound, clock: sound.clock(&words, RATE), tokens, frames }))
}

/// The speech of `sentence` with `voice`: its audio, cut to its sound and its margins.
pub(crate) fn speak(
    voice: &mut dyn Voice,
    reader: &mut dyn Reader,
    sentence: &Sentence,
) -> Result<Result<Speech, NoSpeech>, Diagnostic> {
    let measured = match measured(voice, reader, sentence)? {
        Ok(measured) => measured,
        Err(no) => return Ok(Err(no)),
    };
    let mut samples = cut_sentence(&measured.audio, measured.sound, RATE);
    voice.equalize(&mut samples);
    Ok(Ok(Speech { samples, words: measured.clock.words }))
}

/// The speech of [`speak`] with no samples.
#[derive(Debug, PartialEq)]
pub(crate) struct SilentSpeech {
    /// Where the sound is in the audio of the model call.
    pub(crate) sound: SentenceSound,
    /// The samples and the words of the speech.
    pub(crate) clock: SentenceClock,
    /// The tokens of the model call, with the pads.
    pub(crate) tokens: Vec<u32>,
    /// The frames of each token.
    pub(crate) frames: Vec<u32>,
}

/// What a voice needs to speak `sentence` again to the same samples: it speaks one time, and drops the audio.
pub(crate) fn measure(
    voice: &mut dyn Voice,
    reader: &mut dyn Reader,
    sentence: &Sentence,
) -> Result<Result<SilentSpeech, NoSpeech>, Diagnostic> {
    Ok(measured(voice, reader, sentence)?.map(
        |Measured { sound, clock, tokens, frames, .. }| SilentSpeech {
            sound,
            clock,
            tokens,
            frames,
        },
    ))
}

/// The clock of `sentence` from the lengths of the tokens alone, and the number of words that the
/// voice speaks. Its samples and its words are near those of [`speak`].
pub(crate) fn time(
    voice: &mut dyn Voice,
    reader: &mut dyn Reader,
    sentence: &Sentence,
) -> Result<Result<(SentenceClock, usize), NoSpeech>, Diagnostic> {
    let read = match read(reader, sentence)? {
        Ok(read) => read,
        Err(no) => return Ok(Err(no)),
    };
    let spoken = sounds(&read.known, &voice.durations(&padded(&read.ids))?, voice.hop());
    let (sound, words) = sound_and_words(reader, &sentence.words, &spoken, voice.hop())?;
    let clock = sound.clock(&words, RATE);
    Ok(Ok((clock, tokens::spoken_words(&read.phonemes))))
}

/// The speech of a voice with no durations: `audio` is its audio of the sentence `text`. The start of each
/// word is the sample of the start of that word in `reference` (the speech of aula-voice of the same
/// sentence) on the warp of the two sounds. The first word starts at the first sound of both.
pub(crate) fn warped(audio: &[f32], text: &str, reference: &Speech) -> Result<Speech, Diagnostic> {
    let sound = heard(audio, text)?;
    let samples = cut_sentence(audio, sound, RATE);
    let length = reference.samples.len() as i64;
    let marks: Vec<u32> = reference.words.iter().map(|&w| w.clamp(0, length) as u32).collect();
    let first = sound.clock(&[sound.start], RATE).words;
    let anchors: Vec<(u32, u32)> = marks
        .first()
        .zip(first.first())
        .map(|(&mark, &at)| (mark, at as u32))
        .into_iter()
        .collect();
    let words = aula_voice_tts::warp(&reference.samples, &samples, &marks, &anchors)
        .map_err(|e| err_code(e.0, None, "warp-error"))?;
    Ok(Speech { samples, words: words.into_iter().map(i64::from).collect() })
}

/// The phonemes and the token ids of `text`, in one batch with no cut. None when it has no phonemes.
pub(crate) fn token_batches(
    reader: &mut dyn Reader,
    text: &str,
) -> Result<Option<(String, Vec<u32>)>, Diagnostic> {
    let phonemes = tokens::keep_vocab(&reader.phonemes(text)?);
    let ids = tokens::tokenize(&phonemes).0;
    Ok((!phonemes.is_empty()).then_some((phonemes, ids)))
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
    }

    /// A voice that gives each token `frames` frames of 1,200 samples: a sound token is loud, and any other token is
    /// silent. The audio is [`LATE`] samples behind the frames. Its equalizer makes the speech too quiet for
    /// `sound_by_level`. It counts its calls.
    struct Tones {
        frames: u32,
        calls: usize,
    }

    /// The level of a sound of [`Tones`].
    const LOUD: f32 = 0.5;
    /// 50 ms: a multiple of the 10 ms of the level scan.
    const LATE: usize = 1200;

    impl Voice for Tones {
        fn hop(&self) -> i64 {
            1200
        }
        fn speak(&mut self, ids: &[u32]) -> Result<(Vec<f32>, Vec<u32>), Diagnostic> {
            self.calls += 1;
            let durations = self.durations(ids)?;
            let mut audio = vec![0.0; LATE];
            for &id in ids {
                let sound = tokens::VOCAB.iter().any(|&(c, i)| i == id && tokens::is_sound(c));
                let n = (self.frames * 1200) as usize;
                audio.extend((0..n).map(|i| {
                    if !sound {
                        0.0
                    } else if i % 2 == 0 {
                        LOUD
                    } else {
                        -LOUD
                    }
                }));
            }
            Ok((audio, durations))
        }
        fn durations(&mut self, ids: &[u32]) -> Result<Vec<u32>, Diagnostic> {
            Ok(vec![self.frames; ids.len()])
        }
        fn equalize(&self, samples: &mut [f32]) {
            samples.iter_mut().for_each(|sample| *sample /= 256.0);
        }
    }

    fn sentence(text: &str) -> Sentence {
        Sentence { words: text.split(' ').map(str::to_string).collect(), plain: text.to_string() }
    }

    #[test]
    fn the_first_word_starts_at_the_sound_and_the_others_at_their_predicted_places() {
        let sentence = sentence("Hi you.");
        let mut voice = Tones { frames: 2, calls: 0 };
        let speech = speak(&mut voice, &mut Letters, &sentence).unwrap().unwrap();
        let (clock, spoken) = time(&mut voice, &mut Letters, &sentence).unwrap().unwrap();
        assert_eq!(spoken, 2);
        // The equalizer is after the cut: the level of the sound is that of the voice.
        assert_eq!(speech.samples.iter().copied().fold(0.0, f32::max), LOUD / 256.0);
        // "Hi" starts at the sound, after the lead margin. "you" is three tokens of two frames after the first token.
        // The predicted sound starts two frames after the start of that token, and the audio starts it one frame
        // after: "you" has the same place in the audio in both.
        let (lead, trail) = (3600, 4800);
        assert_eq!(clock.words, vec![lead, lead + (3 * 2 - EDGE_FRAMES) * 1200]);
        assert_eq!(speech.words, vec![lead, lead + 3 * 2 * 1200 - LATE as i64]);
        assert_eq!(speech.samples[lead as usize], LOUD / 256.0);
        // The sound is six tokens, measured. The predicted one has the same length here: its two edges are equal.
        assert_eq!(speech.samples.len() as i64, lead + 6 * 2 * 1200 + trail);
        assert_eq!(clock.samples, speech.samples.len() as i64);
        // The measured speech is that speech: the sound is LATE samples behind its place in the frames.
        let silent = measure(&mut voice, &mut Letters, &sentence).unwrap().unwrap();
        let start = LATE as i64 + 2 * 1200;
        assert_eq!(silent.sound, SentenceSound { start, end: start + 6 * 2 * 1200 });
        assert_eq!(silent.clock.samples, speech.samples.len() as i64);
        assert_eq!(silent.clock.words, speech.words);
        // The pads, "hi you" and the period.
        assert_eq!((silent.tokens.len(), silent.frames), (9, vec![2; 9]));
    }

    #[test]
    fn a_sentence_that_is_too_long_for_one_call_is_an_error_and_is_not_spoken() {
        // 50 words of 4 letters, 49 spaces and the period are 250 phonemes.
        let most = vec!["word"; 50].join(" ") + ".";
        let mut voice = Tones { frames: 1, calls: 0 };
        assert!(speak(&mut voice, &mut Letters, &sentence(&most)).unwrap().is_ok());
        assert_eq!(voice.calls, 1);
        let more = sentence(&format!("a {most}"));
        let spoken = speak(&mut voice, &mut Letters, &more).err().unwrap();
        let timed = time(&mut voice, &mut Letters, &more).err().unwrap();
        assert_eq!(voice.calls, 1);
        for error in [spoken, timed] {
            assert_eq!(error.code.as_deref(), Some("sentence-too-long"));
            assert_eq!(
                error.message,
                "this sentence is too long to narrate: \"a word word word word word word word…\" has 252 sounds and marks; a sentence has at most 250 sounds and marks"
            );
        }
    }

    #[test]
    fn a_sentence_with_no_phonemes_or_no_sound_has_no_speech() {
        let mut voice = Tones { frames: 1, calls: 0 };
        for (text, why) in [("\u{1}", NoSpeech::Phonemes), ("...", NoSpeech::Spoken)] {
            let spoken = speak(&mut voice, &mut Letters, &sentence(text)).unwrap();
            let timed = time(&mut voice, &mut Letters, &sentence(text)).unwrap();
            assert_eq!((spoken.unwrap_err(), timed.unwrap_err()), (why.clone(), why));
        }
        assert_eq!(voice.calls, 0);
    }

    #[test]
    fn token_batches_keep_the_phonemes_of_the_table() {
        let batches = token_batches(&mut Letters, "Ab, gb.").unwrap();
        assert_eq!(batches, Some(("ab, b.".to_string(), vec![43, 44, 3, 16, 44, 4])));
    }
}
