//! The speech of one sentence ([ADR 59](../../../docs/adr/59-speech-is-one-sentence.md)). For aula-voice it is
//! one call of the model: the G2P of the language gives the phonemes of the sentence, the
//! token table gives their ids (`aula_voice_tts::tokens`), and the model gives the audio and the
//! frames of each token. A sentence that is too long for one call is an error. The frames give each phoneme its
//! samples, and the sounds of each word read alone are aligned to them (`align_words`). A word
//! starts at a sample: the frames of its first sound times the samples of a frame. A sound has the frames of its
//! own token, of the stress marks before it and of the tilde after it (`sounds`). The sound of the sentence
//! is found in the audio by its level: its first word starts there, and each other word has its predicted place
//! in the audio (`speak`). `aula_script::pace` cuts the audio to that sound and its margins. Then it gets
//! the equalizer of the voice (`aula_voice_tts::Engine::equalize`) and the rate of the video.
//!
//! The predicted clock (`predict`) comes from the lengths of the tokens alone, with no audio. It is near the clock of
//! the speech, and not equal to it. The checks use it, and never the clock of the speech.
//!
//! A voice of a speech server has no durations: its sound is found by its level too, and its word starts come from the
//! speech of aula-voice ([`of_server`]).

use aula_contract::{NarrationLanguage, SpeechSentence};
use aula_diagnostic::Diagnostic;
use aula_script::pace::{LEAD_MARGIN, SentenceSound, TRAIL_MARGIN, speech_by_level};
use aula_sound::loudness::Powers;
use aula_sound::resample::resampled;
use aula_timing::{Clock, FPS, SAMPLE_RATE};
use aula_voice_g2p::neural::TextReading;
use aula_voice_tts::tokens::{self, MAX_CALL_PHONEMES, Tokens};
use aula_voice_tts::{G2p, SampleRate, SpeechOptions, WARP_RATE};
use serde::{Deserialize, Serialize};

use crate::align::{Phone, align_words};
use crate::script::SpokenSentence;
use crate::stored;
use crate::text::Reader;

/// The frames from the start of the first token of a sentence to the sound that a person hears, and from the end of
/// its last token to the end of that sound: 2 frames are 25 ms. The speech that the voices learned from has it: there,
/// the first token starts at the first frame whose window of 50 ms has sound, and that sound starts 24 ms (English)
/// or 32 ms (Spanish) after the start of the token, for a vowel, a plosive or a hiss.
const EDGE_FRAMES: i64 = 2;

/// The sample `sample` of a clock of `from` samples a second, on a clock of `to` samples a second.
fn at_rate(from: f64, to: f64, sample: i64) -> i64 {
    Clock { rate: to, fps: FPS }.of(&Clock { rate: from, fps: FPS }, sample)
}

/// The speech of a sentence.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct SentenceSpeech {
    /// Its samples, with a short margin before and after its sound.
    pub samples: Vec<f32>,
    /// The sample where each of its words starts.
    pub words: Vec<u32>,
    /// What the voice of the browser needs to speak it. `None`: a speech server spoke it.
    pub browser: Option<SpeechSentence>,
}

/// The speech of a sentence with no samples, measured in its audio. It has nothing of the sentences next to it and no pause,
/// so [`crate::cue::measured`] makes each paragraph from it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MeasuredSentence {
    /// The sample where each of its words starts.
    pub(crate) words: Vec<u32>,
    /// The powers of its samples.
    pub(crate) powers: Powers,
    /// What the voice of the browser needs to speak it.
    pub(crate) speech: SpeechSentence,
}

impl MeasuredSentence {
    /// The measures of `speech`, the same for a new speech and for its stored one. `None`: it does not have what the voice of
    /// the browser needs.
    #[must_use]
    pub(crate) fn of(SentenceSpeech { samples, words, browser }: SentenceSpeech) -> Option<Self> {
        let speech = browser?;
        Some(Self { words, powers: Powers::of(&stored::rounded(&samples)), speech })
    }
}

/// What a model reads for a sentence.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ModelInput {
    /// The tokens, with the pads.
    pub(crate) tokens: Vec<u32>,
    /// The words and the marks of the text, with a space between them (`TextReading::text`).
    text: String,
    /// For each token, the number of its word or mark in `text`, from 1, or 0 for none.
    words: Vec<u32>,
}

impl ModelInput {
    /// That of the reading of a text, and its phonemes that the voice knows.
    fn of(reading: &TextReading) -> (Self, String) {
        let Tokens { ids, phonemes, places } = Tokens::of(&reading.phonemes);
        // A pad has no word.
        let mut words = vec![0; ids.len()];
        for (word, &place) in words[1..].iter_mut().zip(&places) {
            *word = reading.words[place];
        }
        (Self { tokens: ids, text: reading.text.clone(), words }, phonemes)
    }

    /// The options of the engine for this call.
    pub(crate) fn options(&self) -> SpeechOptions<'_> {
        SpeechOptions { text: &self.text, words: &self.words, ..SpeechOptions::default() }
    }
}

/// The time of a sentence, or why it has no speech.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum SentenceTime {
    /// It has no phonemes.
    NoPhonemes,
    /// Its phonemes have no sound.
    NoSpoken,
    /// Its clock: that of its speech, or a predicted one, which is near it.
    Spoken {
        /// The samples of the sentence.
        samples: u32,
        /// The sample where each word starts.
        words: Vec<u32>,
        /// The number of words that the narrator speaks: a number is its words. A stored speech does not have it.
        spoken: Option<u32>,
    },
}

/// The lengths of the tokens of a call.
pub struct Frames {
    /// The frames of each token.
    pub(crate) tokens: Vec<u32>,
    /// The sample rate of the model. It gives the samples of a frame.
    pub(crate) rate: SampleRate,
}

impl Frames {
    /// The samples of a frame.
    fn hop(&self) -> i64 {
        self.rate.hop() as i64
    }

    /// The samples of a second.
    fn hertz(&self) -> f64 {
        self.rate.hertz().into()
    }
}

/// What a model gives for one call: the samples of the speech, cut to its sound with its margins and equalized, where that
/// sound is in all the audio of the call, and the frames of each token. All are at the rate of the model.
pub struct Said {
    /// The samples.
    pub(crate) samples: Vec<f32>,
    /// The place of the sound.
    pub(crate) sound: SentenceSound,
    /// The frames.
    pub(crate) frames: Frames,
}

/// The G2P that writes the tokens of `language`: a model for another one is an error.
pub(crate) fn g2p_of(language: NarrationLanguage) -> G2p {
    match language {
        NarrationLanguage::En => G2p::AulaEn,
        NarrationLanguage::PtBr => G2p::AulaPt,
        NarrationLanguage::Es => G2p::AulaEs,
    }
}

/// What the model reads of a sentence, and its phonemes: one for each token between the pads.
struct Read {
    phonemes: String,
    call: ModelInput,
}

/// The error of the sentence `text` when `phonemes`, those that the voice knows, are more than one call of the model takes
/// ([`MAX_CALL_PHONEMES`]).
pub(crate) fn over_limit(text: &str, phonemes: &str) -> Option<Diagnostic> {
    let count = phonemes.chars().count();
    (count > MAX_CALL_PHONEMES)
        .then(|| crate::text::sentence_too_long(text, &aula_diagnostic::count(count)))
}

/// What the model reads of `sentence`, or `NoPhonemes` or `NoSpoken`. A sentence that is too long for one call of the model
/// is an error: `aula check` gives it at the line of its text.
fn read(
    reader: &mut Reader<'_>,
    sentence: &SpokenSentence,
) -> Result<Result<Read, SentenceTime>, Diagnostic> {
    let text = sentence.words.join(" ");
    let (call, phonemes) = ModelInput::of(&reader.read(&text)?);
    if let Some(error) = over_limit(&text, &phonemes) {
        return Err(error);
    }
    if phonemes.is_empty() {
        return Ok(Err(SentenceTime::NoPhonemes));
    }
    if !phonemes.chars().any(tokens::is_sound) {
        return Ok(Err(SentenceTime::NoSpoken));
    }
    Ok(Ok(Read { phonemes, call }))
}

/// The samples of each sound of one call: phoneme i is token i + 1 of the call, after the first pad. The voice
/// learned to give the start of a sound to the stress marks before it, and the end of a nasal vowel to its tilde: a
/// sound has the frames of these tokens too.
fn sounds(phonemes: &str, durations: &Frames) -> Vec<Phone> {
    let frames =
        |i: usize| i64::from(durations.tokens.get(i).copied().unwrap_or(0)) * durations.hop();
    let mut edge = frames(0);
    let mut stress = None;
    let mut sounds: Vec<Phone> = Vec::new();
    for (i, phoneme) in phonemes.chars().enumerate() {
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

/// The predicted sound of the speech whose sounds are `spoken`, with `hop` samples a frame, and the sample where each of `words` starts in it. The
/// sound is what a person hears, as the lengths of the tokens give it: from [`EDGE_FRAMES`] after the start of the
/// first token to [`EDGE_FRAMES`] after the end of the last one. The words are the sounds of
/// each word read alone, aligned to the spoken sounds.
fn sound_and_words(
    reader: &mut Reader<'_>,
    words: &[String],
    spoken: &[Phone],
    hop: i64,
) -> Result<(SentenceSound, Vec<i64>), Diagnostic> {
    let sounds = |word: String| word.chars().filter(|&c| tokens::is_sound(c)).collect();
    let read: Vec<Vec<char>> = reader.each_word(words)?.into_iter().map(sounds).collect();
    let (Some(first), Some(last)) = (spoken.first(), spoken.last()) else {
        let text = words.join(" ");
        let message = if read.iter().any(|w| !w.is_empty()) {
            format!("the narrator gave no phoneme timings for {text:?}")
        } else {
            format!("Nothing to say: {text:?} has no spoken sounds")
        };
        return Err(Diagnostic::error(message).code("speech-no-sound"));
    };
    let edge = EDGE_FRAMES * hop;
    let sound = SentenceSound { start: (first.start + edge).min(first.end), end: last.end + edge };
    Ok((sound, align_words(spoken, &read).into_iter().map(|s| s.start).collect()))
}

/// The clock of the speech of one sentence, in samples from the start of the speech.
#[derive(Debug, PartialEq, Eq)]
struct SentenceClock {
    /// Its length, with its margins.
    samples: i64,
    /// The start of each of its words.
    words: Vec<i64>,
}

/// The clock of the speech that `aula_script::pace::cut_sentence` makes of `sound`, at `rate` samples a second. `words` is
/// the sample of the audio where each word starts: a word stays in the sound.
fn clock(sound: SentenceSound, words: &[i64], rate: f64) -> SentenceClock {
    let SentenceSound { start, end } = sound;
    let clock = Clock { rate, fps: FPS };
    let lead = clock.samples(LEAD_MARGIN);
    SentenceClock {
        samples: lead + end - start + clock.samples(TRAIL_MARGIN),
        words: words.iter().map(|word| lead + (*word).clamp(start, end) - start).collect(),
    }
}

/// The number of words of `phonemes` that the narrator speaks: each run between spaces or
/// hyphens with a sound in it. The G2P writes each spoken word as its own run, after its text
/// normalization, so "1,024" is four words ("one thousand twenty four"), and a mark alone ("—") is
/// none.
fn spoken_words(phonemes: &str) -> usize {
    phonemes.split([' ', '-']).filter(|run| run.chars().any(tokens::is_sound)).count()
}

/// The starts of the words in an audio of `rate` samples a second, as an answer has them.
fn starts(rate: f64, words: Vec<i64>) -> Vec<u32> {
    words.into_iter().map(|word| at_rate(rate, SAMPLE_RATE, word) as u32).collect()
}

/// The speech of `sentence`: `model` speaks the tokens of its call. The first word starts at
/// the start of the sound. A word inside the sentence has no silence before it, so a level does not find it: it keeps its
/// predicted place in the audio. It does not move with the start of the sentence: on 451 new sentences, the error of
/// that start says nothing about the error of the words after it.
///
/// All the times are found in the audio of the model. Then the speech gets the rate of the video.
///
/// # Errors
///
/// The sentence has nothing to say, it is too long, or its text or its speech cannot be made.
pub(crate) fn speak(
    reader: &mut Reader<'_>,
    sentence: &SpokenSentence,
    model: impl FnOnce(&ModelInput) -> Result<Said, Diagnostic>,
) -> Result<SentenceSpeech, Diagnostic> {
    let Ok(read) = read(reader, sentence)? else {
        let text = serde_json::Value::from(&*sentence.plain);
        let error = Diagnostic::error(format!("Nothing to say: {text} has no spoken sounds"));
        return Err(error.code("speech-no-sound").hint("give words that the narrator can say"));
    };
    let Said { samples, sound, frames } = model(&read.call)?;
    let spoken = sounds(&read.phonemes, &frames);
    let (predicted, words) = sound_and_words(reader, &sentence.words, &spoken, frames.hop())?;
    // The first word is the one that starts before the predicted sound: the edge of the sentence is in it.
    let words: Vec<i64> = words
        .into_iter()
        .map(|word| if word < predicted.start { sound.start } else { word })
        .collect();
    let rate = frames.hertz();
    let words = starts(rate, clock(sound, &words, rate).words);
    let samples =
        resampled(samples, frames.rate.hertz(), SAMPLE_RATE as u32).map_err(Diagnostic::error)?;
    let to_video = |sample: i64| at_rate(rate, SAMPLE_RATE, sample) as u32;
    let ModelInput { tokens, text, words: words_of } = read.call;
    let browser = SpeechSentence {
        samples: samples.len() as u32,
        sound: (to_video(sound.start), to_video(sound.end)),
        tokens,
        frames: frames.tokens,
        text,
        words: words_of,
    };
    Ok(SentenceSpeech { samples, words, browser: Some(browser) })
}

/// The predicted time of `sentence`: `model` gives the frames of the tokens of its call, with no sound. The clock is near
/// that of [`speak`].
///
/// # Errors
///
/// The sentence is too long, or its text cannot be read.
pub(crate) fn predict(
    reader: &mut Reader<'_>,
    sentence: &SpokenSentence,
    model: impl FnOnce(&ModelInput) -> Result<Frames, Diagnostic>,
) -> Result<SentenceTime, Diagnostic> {
    let read = match read(reader, sentence)? {
        Ok(read) => read,
        Err(silent) => return Ok(silent),
    };
    let frames = model(&read.call)?;
    let spoken = sounds(&read.phonemes, &frames);
    let (sound, words) = sound_and_words(reader, &sentence.words, &spoken, frames.hop())?;
    let rate = frames.hertz();
    let clock = clock(sound, &words, rate);
    Ok(SentenceTime::Spoken {
        samples: at_rate(rate, SAMPLE_RATE, clock.samples) as u32,
        words: starts(rate, clock.words),
        spoken: Some(spoken_words(&read.phonemes) as u32),
    })
}

/// The samples of the predicted speech of `words`, a sentence of a card that nobody speaks: those of [`predict`]. No text is an error
/// here, because nobody hears it. A word that aula does not read counts as its letters and its numbers: `24/7` as `24 7`. A sentence
/// that is too long for one call of the model is two halves. What has no sound has no samples.
///
/// # Errors
///
/// `model` has an error.
pub(crate) fn length(
    reader: &mut Reader<'_>,
    words: &[String],
    model: &mut dyn FnMut(&ModelInput) -> Result<Frames, Diagnostic>,
) -> Result<u32, Diagnostic> {
    let sentence = SpokenSentence { ipa: vec![], plain: String::new(), words: words.to_vec() };
    if read(reader, &sentence).is_ok() {
        return Ok(match predict(reader, &sentence, model)? {
            SentenceTime::Spoken { samples, .. } => samples,
            SentenceTime::NoPhonemes | SentenceTime::NoSpoken => 0,
        });
    }
    let plain = words.iter().flat_map(|word| match reader.read(word) {
        Ok(_) => vec![word.clone()],
        Err(_) => letters_and_numbers(word),
    });
    let plain: Vec<String> = plain.collect();
    if plain != words {
        return length(reader, &plain, model);
    }
    if words.len() < 2 {
        return Ok(0);
    }
    let (one, two) = words.split_at(words.len() / 2);
    Ok(length(reader, one, model)? + length(reader, two, model)?)
}

/// The runs of letters and the runs of digits of `word`, with no sounds and no marks.
fn letters_and_numbers(word: &str) -> Vec<String> {
    let word = crate::lexicon::written_words(word);
    let marks = |c: char| !c.is_alphabetic() && !c.is_ascii_digit();
    let runs = word.split(marks).flat_map(|run| {
        let same = |a: &char, b: &char| a.is_ascii_digit() == b.is_ascii_digit();
        let chars: Vec<char> = run.chars().collect();
        chars.chunk_by(same).map(String::from_iter).collect::<Vec<_>>()
    });
    runs.collect()
}

/// The samples of the WAV file `wav`, mono, at the rate of the video: resampled when the file has another rate.
fn wav_samples(wav: &[u8]) -> Result<Vec<f32>, Diagnostic> {
    let (rate, samples) = aula_media::speech_samples(wav).map_err(Diagnostic::error)?;
    resampled(samples, rate, SAMPLE_RATE as u32).map_err(Diagnostic::error)
}

/// The speech in the WAV file `wav` that a speech server gave for `sentence`. It has no times, so the starts of the words
/// come from `own`, the speech of aula-voice of the same sentence.
///
/// # Errors
///
/// `wav` is not a WAV file of speech, it has no sound, or it does not align with `own`.
pub fn of_server(
    wav: &[u8],
    sentence: &SpokenSentence,
    own: &SentenceSpeech,
) -> Result<SentenceSpeech, Diagnostic> {
    warped(&wav_samples(wav)?, &sentence.plain, own)
}

/// The speech of a voice with no durations: `audio` is its audio of the sentence `text`. The start of each
/// word is the sample of the start of that word in `reference` (the speech of aula-voice of the same
/// sentence) on the warp of the two sounds. The first word starts at the first sound of both. The warp hears the two
/// sounds at its own rate.
fn warped(
    audio: &[f32],
    text: &str,
    reference: &SentenceSpeech,
) -> Result<SentenceSpeech, Diagnostic> {
    let (samples, sound) = speech_by_level(audio, text, SAMPLE_RATE)
        .map_err(|message| Diagnostic::error(message).code("speech-no-sound"))?;
    let length = reference.samples.len() as u32;
    let marks: Vec<u32> = reference.words.iter().map(|&w| w.min(length)).collect();
    let first = clock(sound, &[sound.start], SAMPLE_RATE).words[0] as u32;
    let to_warp = |at: u32| at_rate(SAMPLE_RATE, WARP_RATE.into(), at.into()) as u32;
    let heard = |sound: &[f32]| {
        resampled(sound.to_vec(), SAMPLE_RATE as u32, WARP_RATE).map_err(Diagnostic::error)
    };
    let marks: Vec<u32> = marks.into_iter().map(to_warp).collect();
    let (own, other) = (heard(&reference.samples)?, heard(&samples)?);
    let words = aula_voice_tts::warp(&own, &other, &marks, to_warp(first))
        .map_err(|e| Diagnostic::error(e.to_string()).code("warp-error"))?;
    let words = starts(WARP_RATE.into(), words.into_iter().map(i64::from).collect());
    Ok(SentenceSpeech { samples, words, browser: None })
}

#[cfg(test)]
mod tests {
    use super::*;

    use aula_voice_g2p::capital::{TextKind, TwoReadings};
    use aula_voice_g2p::neural::{Given, SentenceTooLarge};

    use crate::lexicon::FrontEnd;
    use crate::text::G2p;

    /// A G2P that reads a text as its letters, in lower case.
    struct Letters;

    impl G2p for Letters {
        fn read(&mut self, text: &str, _: &[Given]) -> Result<TextReading, SentenceTooLarge> {
            let words = text.chars().map(|c| u32::from(c != ' ')).collect();
            Ok(TextReading {
                phonemes: text.to_lowercase(),
                text: text.into(),
                words,
                guesses: vec![],
            })
        }

        fn hidden_words(
            &mut self,
            _: &str,
            _: &[Given],
            _: TextKind,
        ) -> Result<Vec<TwoReadings>, SentenceTooLarge> {
            Ok(vec![])
        }
    }

    fn reader(letters: &mut Letters) -> Reader<'_> {
        Reader { front_end: FrontEnd::British, g2p: letters }
    }

    fn sentence(text: &str) -> SpokenSentence {
        let words = text.split(' ').map(str::to_string).collect();
        SpokenSentence { ipa: vec![], words, plain: text.to_string() }
    }

    /// Two frames for each token.
    fn frames(call: &ModelInput, rate: SampleRate) -> Frames {
        Frames { tokens: vec![2; call.tokens.len()], rate }
    }

    fn time_at(rate: SampleRate, text: &str) -> Result<SentenceTime, Diagnostic> {
        predict(&mut reader(&mut Letters), &sentence(text), |call| Ok(frames(call, rate)))
    }

    fn time(text: &str) -> Result<SentenceTime, Diagnostic> {
        time_at(SampleRate::Khz24, text)
    }

    /// The speech has the rate of the video, and a voice has the same times at each rate of its model.
    #[test]
    fn the_first_word_starts_at_the_sound_and_the_others_at_their_predicted_places() {
        for (rate, samples) in [
            (SampleRate::Khz24, resampled(vec![0.5; 100], 24_000, 48_000).unwrap()),
            (SampleRate::Khz48, vec![0.5; 100]),
        ] {
            // The start mark, "hi", a space, "you", the period and the end mark.
            let hop = rate.hop() as i64;
            let sound = SentenceSound { start: 3 * hop, end: 15 * hop };
            let model = |call: &ModelInput| {
                Ok(Said { samples: vec![0.5; 100], sound, frames: frames(call, rate) })
            };
            let spoken = speak(&mut reader(&mut Letters), &sentence("Hi you."), model).unwrap();
            assert_eq!(spoken.samples, samples);
            // "Hi" starts at the sound, after the lead margin. "you" is three tokens of two frames after the first token.
            // The predicted sound starts two frames after the start of that token, and the audio starts it one frame
            // after: "you" has the same place in the audio in both.
            let (lead, trail, hop) = (7200, 9600, 600);
            assert_eq!(spoken.browser.unwrap().sound, (3 * hop, 15 * hop));
            assert_eq!(spoken.words, vec![lead, lead + (3 * 2 - 1) * hop]);
            let time = time_at(rate, "Hi you.").unwrap();
            // The predicted sound is six tokens: its two edges are equal.
            let samples = lead + 6 * 2 * hop + trail;
            let words = vec![lead, lead + (3 * 2 - EDGE_FRAMES as u32) * hop];
            assert_eq!(time, SentenceTime::Spoken { samples, words, spoken: Some(2) });
        }
    }

    #[test]
    fn a_word_stays_in_the_sound_of_its_sentence() {
        // 150 of margin, 200 of sound and 200 of margin.
        let made = clock(SentenceSound { start: 100, end: 300 }, &[50, 250, 400], 1000.0);
        assert_eq!(made, SentenceClock { samples: 550, words: vec![150, 300, 350] });
    }

    #[test]
    fn spoken_words_are_the_runs_with_a_sound() {
        assert_eq!(spoken_words("wˈʌn θˈaʊzənd — ˈ"), 2);
        assert_eq!(spoken_words("wˈɜːd-fə-wˈɜːd, wˈaɪfaɪ"), 4);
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
            "this sentence is too long to narrate: \"a word word word word word word word…\" has 252 sounds and marks in 51 words; a sentence has at most 250 sounds and marks"
        );
    }

    #[test]
    fn a_sentence_with_no_phonemes_or_no_sound_has_no_speech() {
        for (text, why) in [("", SentenceTime::NoPhonemes), ("...", SentenceTime::NoSpoken)] {
            assert_eq!(time(text).unwrap(), why);
            let model = |_: &ModelInput| panic!("the model speaks nothing");
            let error = speak(&mut reader(&mut Letters), &sentence(text), model).err().unwrap();
            assert!(error.message.starts_with("Nothing to say: "), "{}", error.message);
        }
    }

    #[test]
    fn a_call_keeps_the_phonemes_of_the_table() {
        let made = ModelInput::of(&reader(&mut Letters).read("Ab, gb.").unwrap());
        let call = ModelInput {
            tokens: vec![0, 43, 44, 3, 16, 44, 4, 0],
            text: "Ab, gb.".into(),
            words: vec![0, 1, 1, 1, 0, 1, 1, 0],
        };
        assert_eq!(made, (call, "ab, b.".to_string()));
    }

    #[test]
    fn a_speech_at_another_rate_comes_back_at_the_rate_of_the_video() {
        let samples: Vec<f32> = (0..1000).map(|i| (i as f32 / 10.0).sin() / 4.0).collect();
        assert_eq!(wav_samples(&aula_media::float_wav(&samples, 24_000)).unwrap().len(), 2000);
        let same = aula_media::float_wav(&samples, SAMPLE_RATE as u32);
        assert_eq!(wav_samples(&same).unwrap(), samples);
        assert!(wav_samples(&[0; 10]).is_err());
    }
}
