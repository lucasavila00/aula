//! The speech of one sentence ([ADR 59](../../../docs/adr/59-speech-is-one-sentence.md)). For aula-voice it is
//! one call of the model: the G2P of the language gives the phonemes of the sentence, the
//! token table gives their ids (`aula_voice_tts::tokens`), and the model gives the audio and the
//! frames of each token. A sentence that is too long for one call is an error. The frames give each phoneme its
//! samples, and the sounds of each word read alone are aligned to them (`aula_voice_tts::align_words`). A word
//! starts at a sample: the frames of its first sound times the hop of the model. A sound has the frames of its
//! own token, of the stress marks before it and of the tilde after it ([`sounds`]). The sound of the sentence
//! is found in the audio by its level: its first word starts there, and each other word has its predicted place
//! in the audio ([`speak`]). `aula_script::pace` cuts the audio to that sound and its margins. The equalizer of
//! the voice (`aula_voice_tts::Engine::equalize`) is the last step.
//!
//! The predicted clock ([`predict`]) comes from the lengths of the tokens alone, with no audio. It is near the clock of
//! the speech, and not equal to it. The checks use it, and never the clock of the speech.
//!
//! A voice that reads text has no durations: its sound is found by its level too, and its word starts come from the
//! speech of aula-voice ([`warped`]).

use aula_contract::{NarrationLanguage, SpokenSentence};
use aula_diagnostic::Diagnostic;
use aula_script::pace::{SentenceSound, speech_by_level};
use aula_voice_g2p::neural::Doubt;
use aula_voice_tts::tokens::{self, MAX_CALL_PHONEMES};
use aula_voice_tts::{G2p, HOP, Phone, align_words};
use serde::{Deserialize, Serialize};

use crate::text::Reader;

/// Samples a second of the speech.
pub(crate) const RATE: f64 = aula_voice_tts::SAMPLE_RATE as f64;
/// Samples a frame of a model.
const HOP_SAMPLES: i64 = HOP as i64;

/// The frames from the start of the first token of a sentence to the sound that a person hears, and from the end of
/// its last token to the end of that sound: 2 frames are 25 ms. The speech that the voices learned from has it: there,
/// the first token starts at the first frame whose window of 50 ms has sound, and that sound starts 24 ms (English)
/// or 32 ms (Spanish) after the start of the token, for a vowel, a plosive or a hiss.
const EDGE_FRAMES: i64 = 2;

/// The speech of a sentence.
#[derive(Clone, Debug, PartialEq)]
pub struct SentenceSpeech {
    /// Its samples, with a short margin before and after its sound.
    pub samples: Vec<f32>,
    /// The sample where each of its words starts.
    pub words: Vec<u32>,
}

/// The speech of a sentence that a model spoke, and what the voice of the browser needs to speak it again.
pub struct SpokenSpeech {
    /// The speech.
    pub speech: SentenceSpeech,
    /// The first sample of its sound in the audio of the model call, and the sample after its last one.
    pub sound: (u32, u32),
    /// The tokens of the call, with the pads.
    pub tokens: Vec<u32>,
    /// The frames of each token.
    pub frames: Vec<u32>,
}

/// The predicted time of a sentence, or why it has no speech.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SentenceTime {
    /// It has no phonemes.
    NoPhonemes,
    /// Its phonemes have no sound.
    NoSpoken,
    /// Its clock, near the clock of its speech.
    Spoken {
        /// The samples of the sentence.
        samples: u32,
        /// The sample where each word starts.
        words: Vec<u32>,
        /// The number of words that the narrator speaks: a number is its words.
        spoken: u32,
        /// The words that the G2P guesses.
        guesses: Vec<Guess>,
    },
}

/// A word that the G2P guesses.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Guess {
    /// The word.
    pub word: String,
    /// True for a word that the G2P knows, but is not sure of.
    pub unsure: bool,
}

/// What a model gives for one call: the samples of the speech, cut to its sound with its margins and equalized, where that
/// sound is in all the audio of the call, and the frames of each token.
pub struct Said {
    /// The samples.
    pub samples: Vec<f32>,
    /// The place of the sound.
    pub sound: SentenceSound,
    /// The frames.
    pub frames: Vec<u32>,
}

/// The name of the G2P that writes the tokens of `language`, as a model has it: a model for another one is an error.
#[must_use]
pub fn g2p_name(language: NarrationLanguage) -> &'static str {
    match language {
        NarrationLanguage::En => G2p::AulaEn,
        NarrationLanguage::PtBr => G2p::AulaPt,
        NarrationLanguage::Es => G2p::AulaEs,
    }
    .name()
}

/// What the model reads of a sentence: its phonemes, the token ids of its model call with the pads, and its known phonemes.
struct Read {
    phonemes: String,
    ids: Vec<u32>,
    known: Vec<char>,
    guesses: Vec<Guess>,
}

/// The number of `phonemes`, the phonemes of a sentence, when they are more than one call of the
/// model takes ([`MAX_CALL_PHONEMES`]).
fn over_limit(phonemes: &str) -> Option<usize> {
    let count = phonemes.chars().count();
    (count > MAX_CALL_PHONEMES).then_some(count)
}

/// The number of phonemes of the sentence `words` when it is too long for one call of the model.
pub fn too_many_phonemes(
    reader: &mut Reader<'_>,
    words: &[String],
) -> Result<Option<usize>, Diagnostic> {
    Ok(over_limit(&tokens::keep_vocab(&reader.phonemes(&words.join(" "))?)))
}

/// What the model reads of `sentence`, or `NoPhonemes` or `NoSpoken`. A sentence that is too long for one call of the model
/// is an error: `aula check` gives it at the line of its text.
fn read(
    reader: &mut Reader<'_>,
    sentence: &SpokenSentence,
) -> Result<Result<Read, SentenceTime>, Diagnostic> {
    let text = sentence.words.join(" ");
    let reading = reader.read(&text)?;
    let phonemes = tokens::keep_vocab(&reading.phonemes);
    if let Some(count) = over_limit(&phonemes) {
        let written = crate::lexicon::written_words(&text);
        let written = aula_stage::words(&written);
        return Err(crate::text::too_many_phonemes(&written, count));
    }
    let (ids, known) = tokens::tokenize(&phonemes);
    if ids.is_empty() {
        return Ok(Err(SentenceTime::NoPhonemes));
    }
    if !known.iter().any(|&c| tokens::is_sound(c)) {
        return Ok(Err(SentenceTime::NoSpoken));
    }
    let guess = |guess: aula_voice_g2p::neural::Guess| Guess {
        word: guess.word,
        unsure: guess.doubt == Doubt::Unsure,
    };
    let guesses = reading.guesses.into_iter().map(guess).collect();
    let ids = [&[tokens::PAD], &ids[..], &[tokens::PAD]].concat();
    Ok(Ok(Read { phonemes, ids, known, guesses }))
}

/// The samples of each sound of one call: phoneme i is token i + 1 of the call, after the first pad. The voice
/// learned to give the start of a sound to the stress marks before it, and the end of a nasal vowel to its tilde: a
/// sound has the frames of these tokens too.
fn sounds(known: &[char], durations: &[u32]) -> Vec<Phone> {
    let frames = |i: usize| i64::from(durations.get(i).copied().unwrap_or(0)) * HOP_SAMPLES;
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
/// first token to [`EDGE_FRAMES`] after the end of the last one. The words are the sounds of
/// each word read alone, aligned to the spoken sounds.
fn sound_and_words(
    reader: &mut Reader<'_>,
    words: &[String],
    spoken: &[Phone],
) -> Result<(SentenceSound, Vec<i64>), Diagnostic> {
    let sounds = |word: &String| {
        Ok(reader.phonemes(word)?.chars().filter(|&c| tokens::is_sound(c)).collect())
    };
    let read = words.iter().map(sounds).collect::<Result<Vec<Vec<char>>, Diagnostic>>()?;
    let (Some(first), Some(last)) = (spoken.first(), spoken.last()) else {
        let text = words.join(" ");
        let message = if read.iter().any(|w| !w.is_empty()) {
            format!("the narrator gave no phoneme timings for {text:?}")
        } else {
            format!("Nothing to say: {text:?} has no spoken sounds")
        };
        return Err(Diagnostic::error(message).code("speech-no-sound"));
    };
    let edge = EDGE_FRAMES * HOP_SAMPLES;
    let sound = SentenceSound { start: (first.start + edge).min(first.end), end: last.end + edge };
    Ok((sound, align_words(spoken, &read).into_iter().map(|s| s.start).collect()))
}

/// The starts of the words, as an answer has them.
fn starts(words: Vec<i64>) -> Vec<u32> {
    words.into_iter().map(|word| word as u32).collect()
}

/// The speech of `sentence`: `model` speaks the tokens of its call. The first word starts at
/// the start of the sound. A word inside the sentence has no silence before it, so a level does not find it: it keeps its
/// predicted place in the audio. It does not move with the start of the sentence: on 451 new sentences, the error of
/// that start says nothing about the error of the words after it.
///
/// # Errors
///
/// The sentence has nothing to say, it is too long, or its text or its speech cannot be made.
pub fn speak(
    reader: &mut Reader<'_>,
    sentence: &SpokenSentence,
    model: impl FnOnce(&[u32]) -> Result<Said, Diagnostic>,
) -> Result<SpokenSpeech, Diagnostic> {
    let Ok(read) = read(reader, sentence)? else {
        let text = serde_json::Value::from(&*sentence.plain);
        return Err(Diagnostic::error(format!("Nothing to say: {text} has no spoken sounds")));
    };
    let Said { samples, sound, frames } = model(&read.ids)?;
    let spoken = sounds(&read.known, &frames);
    let (predicted, words) = sound_and_words(reader, &sentence.words, &spoken)?;
    // The first word is the one that starts before the predicted sound: the edge of the sentence is in it.
    let words: Vec<i64> = words
        .into_iter()
        .map(|word| if word < predicted.start { sound.start } else { word })
        .collect();
    let words = starts(sound.clock(&words, RATE).words);
    Ok(SpokenSpeech {
        speech: SentenceSpeech { samples, words },
        sound: (sound.start as u32, sound.end as u32),
        tokens: read.ids,
        frames,
    })
}

/// The predicted time of `sentence`: `model` gives the frames of the tokens of its call, with no sound. The clock is near
/// that of [`speak`].
///
/// # Errors
///
/// The sentence is too long, or its text cannot be read.
pub fn predict(
    reader: &mut Reader<'_>,
    sentence: &SpokenSentence,
    model: impl FnOnce(&[u32]) -> Result<Vec<u32>, Diagnostic>,
) -> Result<SentenceTime, Diagnostic> {
    let read = match read(reader, sentence)? {
        Ok(read) => read,
        Err(silent) => return Ok(silent),
    };
    let spoken = sounds(&read.known, &model(&read.ids)?);
    let (sound, words) = sound_and_words(reader, &sentence.words, &spoken)?;
    let clock = sound.clock(&words, RATE);
    Ok(SentenceTime::Spoken {
        samples: clock.samples as u32,
        words: starts(clock.words),
        spoken: tokens::spoken_words(&read.phonemes) as u32,
        guesses: read.guesses,
    })
}

/// The speech of a voice with no durations: `audio` is its audio of the sentence `text`. The start of each
/// word is the sample of the start of that word in `reference` (the speech of aula-voice of the same
/// sentence) on the warp of the two sounds. The first word starts at the first sound of both.
///
/// # Errors
///
/// `audio` has no sound, or it does not align with the reference.
pub fn warped(
    audio: &[f32],
    text: &str,
    reference: &SentenceSpeech,
) -> Result<SentenceSpeech, Diagnostic> {
    let (samples, sound) = speech_by_level(audio, text, RATE, |_| ())
        .map_err(|message| Diagnostic::error(message).code("speech-no-sound"))?;
    let length = reference.samples.len() as u32;
    let marks: Vec<u32> = reference.words.iter().map(|&w| w.min(length)).collect();
    let first = sound.clock(&[sound.start], RATE).words;
    let anchors: Vec<(u32, u32)> = marks
        .first()
        .zip(first.first())
        .map(|(&mark, &at)| (mark, at as u32))
        .into_iter()
        .collect();
    let words = aula_voice_tts::warp(&reference.samples, &samples, &marks, &anchors)
        .map_err(|e| Diagnostic::error(e.0).code("warp-error"))?;
    Ok(SentenceSpeech { samples, words })
}

/// The phonemes and the token ids of `text`, in one batch with no cut. None when it has no phonemes.
///
/// # Errors
///
/// The G2P cannot read `text`.
pub fn token_batches(
    reader: &mut Reader<'_>,
    text: &str,
) -> Result<Option<(String, Vec<u32>)>, Diagnostic> {
    let phonemes = tokens::keep_vocab(&reader.phonemes(text)?);
    let ids = tokens::tokenize(&phonemes).0;
    Ok((!phonemes.is_empty()).then_some((phonemes, ids)))
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::lexicon::FrontEnd;
    use crate::text::G2p;
    use aula_voice_g2p::neural::Reading;

    /// A G2P that reads a text as its letters, in lower case.
    struct Letters;

    impl G2p for Letters {
        fn read(&mut self, text: &str) -> Result<Reading, Diagnostic> {
            Ok(Reading { phonemes: text.to_lowercase(), guesses: Vec::new() })
        }
    }

    fn reader(letters: &mut Letters) -> Reader<'_> {
        Reader { front_end: FrontEnd::British, g2p: letters }
    }

    fn sentence(text: &str) -> SpokenSentence {
        let words = text.split(' ').map(str::to_string).collect();
        SpokenSentence { words, plain: text.to_string() }
    }

    /// Two frames for each token.
    fn frames(tokens: &[u32]) -> Vec<u32> {
        vec![2; tokens.len()]
    }

    fn time(text: &str) -> Result<SentenceTime, Diagnostic> {
        predict(&mut reader(&mut Letters), &sentence(text), |tokens| Ok(frames(tokens)))
    }

    #[test]
    fn the_first_word_starts_at_the_sound_and_the_others_at_their_predicted_places() {
        // The start mark, "hi", a space, "you", the period and the end mark.
        let sound = SentenceSound { start: 3 * HOP_SAMPLES, end: 15 * HOP_SAMPLES };
        let model =
            |tokens: &[u32]| Ok(Said { samples: vec![0.5; 100], sound, frames: frames(tokens) });
        let spoken = speak(&mut reader(&mut Letters), &sentence("Hi you."), model).unwrap();
        assert_eq!(spoken.speech.samples, vec![0.5; 100]);
        // "Hi" starts at the sound, after the lead margin. "you" is three tokens of two frames after the first token.
        // The predicted sound starts two frames after the start of that token, and the audio starts it one frame
        // after: "you" has the same place in the audio in both.
        let (lead, trail, hop) = (3600, 4800, HOP_SAMPLES as u32);
        assert_eq!(spoken.speech.words, vec![lead, lead + (3 * 2 - 1) * hop]);
        let time = time("Hi you.").unwrap();
        // The predicted sound is six tokens: its two edges are equal.
        let samples = lead + 6 * 2 * hop + trail;
        let words = vec![lead, lead + (3 * 2 - EDGE_FRAMES as u32) * hop];
        assert_eq!(time, SentenceTime::Spoken { samples, words, spoken: 2, guesses: vec![] });
    }

    #[test]
    fn a_sentence_that_is_too_long_for_one_call_is_an_error() {
        // 50 words of 4 letters, 49 spaces and the period are 250 phonemes.
        let most = vec!["word"; 50].join(" ") + ".";
        assert!(time(&most).is_ok());
        let error = time(&format!("a {most}")).unwrap_err();
        assert_eq!(error.code.as_deref(), Some("sentence-too-long"));
        assert_eq!(
            error.message,
            "this sentence is too long to narrate: \"a word word word word word word word…\" has 252 sounds and marks; a sentence has at most 250 sounds and marks"
        );
    }

    #[test]
    fn a_sentence_with_no_phonemes_or_no_sound_has_no_speech() {
        for (text, why) in [("\u{1}", SentenceTime::NoPhonemes), ("...", SentenceTime::NoSpoken)] {
            assert_eq!(time(text).unwrap(), why);
            let model = |_: &[u32]| panic!("the model speaks nothing");
            let error = speak(&mut reader(&mut Letters), &sentence(text), model).err().unwrap();
            assert!(error.message.starts_with("Nothing to say: "), "{}", error.message);
        }
    }

    #[test]
    fn token_batches_keep_the_phonemes_of_the_table() {
        let batches = token_batches(&mut reader(&mut Letters), "Ab, gb.").unwrap();
        assert_eq!(batches, Some(("ab, b.".to_string(), vec![43, 44, 3, 16, 44, 4])));
    }
}
