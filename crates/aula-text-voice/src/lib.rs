//! # What it is
//!
//! A voice for a web page that speaks a text of a person: a core WebAssembly module, with no component model.
//! The package `@beff/aula-voice` ([`packages/aula-voice`](../../packages/aula-voice)) loads it in a worker.
//!
//! It becomes two modules with the same exports. The one of the target `wasm32-unknown-unknown` has one thread and no imports. The one
//! of `wasm32-wasip1-threads` has threads: it imports its memory, what starts a thread, and some functions of WASI.
//!
//! It is one crate because it is a module of its own. It has the model that reads a text, and a page that plays a video must
//! not download that model: such a page loads `aula-browser-voice`.
//!
//! # What it refuses
//!
//! - **A rule of the text.** How a word sounds and what a text must not have look right here, but `aula-narration` has them for the
//!   `aula` program and for the speech servers. This crate only calls it, so a page and a program read a text in the same way.
//! - **A place in the sound for each word.** A page that only speaks does not use it.
//!
//! Its API has no address of a page, no speaker and no cache: the worker gives the bytes of the files that it names.
//!
//! # What it exports
//!
//! The exports, in the order of use. A negative status is an error: the bytes at `error_ptr()` (`error_len()` of them, UTF-8)
//! say why, in the words of aula.
//!
//! - `start_threads(count)`: only in the module with threads. It starts `count` threads, with the one that calls, and waits until they run.
//! - `stage(len) -> ptr`: the place in memory where the caller writes `len` bytes for the next call.
//! - `open_voice() -> len`: takes the staged JSON, the options of the page (`VoiceOptions`). The `len` bytes at
//!   `files_ptr()` are the JSON of its two files (`ModelFile`): the text model, then the voice.
//! - `load_text_model() -> status` and `load_voice() -> status`: each takes the staged bytes of its file.
//! - `read_text() -> n`: takes the staged JSON, the sentences of a text and the sounds of its words (`SpokenText`), and gives the number of the
//!   sentences to speak. A sentence with nothing to say is not one of them, and a text with no other sentence is one silence.
//! - `speak(sentence) -> n`: speaks the sentence `sentence` of the text, from 0. The `n` samples (`f32`, mono, 48,000 a
//!   second) are at `samples_ptr()` until the next call. They end with the silence before the next sentence.
//! - `pack(start) -> n`: the samples of the last `speak` as `n` bytes of FLAC (the module `flac` of `aula-sound`) at `packed_ptr()`. They are
//!   at the sample `start` of the sound that the page plays.
//!
//! The program `text-voice-types` writes the types of the JSON as TypeScript.
//!
//! The pointers are byte addresses in the memory of the module. The memory can grow in each call: after it, the caller makes
//! its views of the memory again.
//!
//! The functions are safe Rust. Only the names of the exports need `no_mangle`, which the workspace lint
//! `unsafe_code` counts as unsafe.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Read a text, and speak a sentence | `aula-narration`, with the two models |
//! | Download the files, and keep them | The package `@beff/aula-voice` |
//! | Play the samples | The package `@beff/aula-voice` |
#![allow(unsafe_code)]

use std::cell::RefCell;
use std::collections::BTreeMap;

use aula_contract::{NarrationLanguage, WordSounds};
use aula_diagnostic::Diagnostic;
use aula_diagnostic::report::{Printer, ReportEntry, Under};
use aula_narration::cue::default_gap;
use aula_narration::models::{TextModel, VoiceModel, g2p_file, weight_file};
use aula_narration::script::{CueSentence, Lexicon, LexiconEntry, OnUnclear, page_sentences};
use aula_sound::flac;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The voice that a page asks for.
#[derive(Deserialize, TS)]
pub struct VoiceOptions {
    /// The language of the texts. aula has one voice for each language.
    language: NarrationLanguage,
    /// The sounds of a word in each text of this voice: each key is a written word.
    #[ts(optional = nullable, type = "Readonly<Record<string, Reading>> | null")]
    lexicon: Option<BTreeMap<String, Reading>>,
    /// What the voice does with a part of a text that aula cannot read with certainty, for example `3/4`. `"error"`, also with no
    /// option: the text is an error. `"silence"`: a pause is in the place of that part, and the voice says all the other words.
    #[ts(optional = nullable)]
    unclear: Option<OnUnclear>,
}

/// How the voice says a word.
#[derive(Deserialize, TS)]
pub struct Reading {
    /// All its sounds, in the International Phonetic Alphabet. A stress mark is before its syllable, and a space is between two
    /// spoken words.
    ipa: String,
}

/// How to say one text.
#[derive(Deserialize, TS)]
pub struct SpeakOptions {
    /// The exact sounds of words of this text. The place of a word counts those of all its sentences. They come before the lexicon.
    #[ts(optional = nullable)]
    ipa: Option<Vec<WordSounds>>,
}

/// A text to speak: that of a request to a speech server, but with any number of sentences.
#[derive(Deserialize, TS)]
pub struct SpokenText {
    /// Its sentences, as a person writes them.
    #[ts(type = "readonly string[]")]
    sentences: Vec<String>,
    /// How to say it.
    #[ts(optional = nullable)]
    options: Option<SpeakOptions>,
}

/// A file on aula's host.
#[derive(Serialize, TS)]
pub struct ModelFile {
    /// Its address.
    url: String,
    /// The SHA-256 of its bytes.
    sha256: String,
}

/// What a page asked for.
struct Asked {
    language: NarrationLanguage,
    lexicon: Lexicon,
    on_unclear: OnUnclear,
}

/// The voice, the staged bytes, and what the last call gave.
#[derive(Default)]
struct State {
    asked: Option<Asked>,
    text_model: Option<TextModel>,
    voice: Option<VoiceModel>,
    sentences: Vec<CueSentence>,
    staged: Vec<u8>,
    files: Vec<u8>,
    samples: Vec<f32>,
    packed: Vec<u8>,
    error: String,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
}

fn with<T>(f: impl FnOnce(&mut State) -> T) -> T {
    STATE.with(|s| f(&mut s.borrow_mut()))
}

/// The value of `call`, or -1 with its error kept.
fn status(call: impl FnOnce(&mut State) -> Result<usize, Diagnostic>) -> i32 {
    with(|s| match call(s) {
        Ok(value) => value as i32,
        Err(error) => {
            // The page throws it: its class says that it is an error, and a visitor can read it.
            let entry = ReportEntry {
                text: error.message.clone(),
                code: None,
                ..ReportEntry::from(&error)
            };
            s.error = Printer::default().lines(&[entry], Under::default(), None).join("\n");
            -1
        }
    })
}

/// The value of the staged JSON, which `what` names.
fn json<T: for<'a> Deserialize<'a>>(s: &mut State, what: &str) -> Result<T, Diagnostic> {
    serde_json::from_slice(&std::mem::take(&mut s.staged))
        .map_err(|why| Diagnostic::error(format!("{what}: {why}")).code("wrong-argument"))
}

impl State {
    /// What the page asked for.
    fn asked(&self) -> &Asked {
        self.asked.as_ref().expect("`open_voice` comes first")
    }
}

/// Starts the threads of the module: `count`, with the one that calls. Only the module with threads has it, and its first call
/// is this one.
#[cfg(target_os = "wasi")]
#[unsafe(no_mangle)]
pub extern "C" fn start_threads(count: u32) {
    aula_kernels::start_threads(count as usize);
}

/// The address of `len` bytes for the next call.
#[unsafe(no_mangle)]
pub extern "C" fn stage(len: u32) -> u32 {
    with(|s| {
        s.staged = vec![0; len as usize];
        s.staged.as_ptr() as usize as u32
    })
}

/// Takes the staged options of the page: the length of the JSON of its files.
#[unsafe(no_mangle)]
pub extern "C" fn open_voice() -> i32 {
    status(|s| {
        let VoiceOptions { language, lexicon, unclear } = json(s, "loadVoice")?;
        let entries: Vec<_> = lexicon
            .unwrap_or_default()
            .into_iter()
            .map(|(word, Reading { ipa })| LexiconEntry { word, ipa })
            .collect();
        let lexicon = Lexicon::of(&entries, language)?;
        s.asked = Some(Asked { language, lexicon, on_unclear: unclear.unwrap_or_default() });
        let files = [g2p_file(language, None), weight_file(language, None)];
        let files = files.map(|file| ModelFile { url: file.url(), sha256: file.sha256 });
        s.files = serde_json::to_vec(&files).expect("two texts are JSON");
        Ok(s.files.len())
    })
}

/// The address of the JSON of the files.
#[unsafe(no_mangle)]
pub extern "C" fn files_ptr() -> u32 {
    with(|s| s.files.as_ptr() as usize as u32)
}

/// Takes the staged text model.
#[unsafe(no_mangle)]
pub extern "C" fn load_text_model() -> i32 {
    status(|s| {
        s.text_model = Some(TextModel::new(s.asked().language, &std::mem::take(&mut s.staged))?);
        Ok(0)
    })
}

/// Takes the staged weight file of the voice.
#[unsafe(no_mangle)]
pub extern "C" fn load_voice() -> i32 {
    status(|s| {
        s.voice = Some(VoiceModel::new(s.asked().language, &std::mem::take(&mut s.staged))?);
        Ok(0)
    })
}

/// Takes the staged text: the number of its sentences. A text with nothing to say is one silence.
#[unsafe(no_mangle)]
pub extern "C" fn read_text() -> i32 {
    status(|s| {
        let SpokenText { sentences, options } = json(s, "speak")?;
        let sentences: Vec<&str> = sentences.iter().map(String::as_str).collect();
        let ipa = options.and_then(|one| one.ipa).unwrap_or_default();
        let Asked { language, lexicon, on_unclear } = s.asked();
        s.sentences = page_sentences(&sentences, &ipa, lexicon, *language, *on_unclear)?;
        Ok(s.sentences.len().max(1))
    })
}

/// Speaks a sentence of the text: the number of its samples.
#[unsafe(no_mangle)]
pub extern "C" fn speak(sentence: u32) -> i32 {
    status(|s| {
        if s.sentences.is_empty() {
            s.samples = vec![0.0; default_gap() as usize];
            return Ok(s.samples.len());
        }
        let at = sentence as usize;
        let last = at + 1 == s.sentences.len();
        let sentence = &s.sentences[at].spoken;
        let voice = s.voice.as_mut().expect("a loaded voice");
        let text_model = s.text_model.as_mut().expect("a loaded text model");
        let spoken = text_model.speech(sentence, |call| voice.speak(call, sentence))?;
        let mut samples = spoken.samples;
        if !last {
            samples.resize(samples.len() + default_gap() as usize, 0.0);
        }
        s.samples = samples;
        Ok(s.samples.len())
    })
}

/// The address of the samples of the last [`speak`].
#[unsafe(no_mangle)]
pub extern "C" fn samples_ptr() -> u32 {
    with(|s| s.samples.as_ptr() as usize as u32)
}

/// Packs the samples of the last [`speak`] as a piece of a sound, from its sample `start`: the number of its bytes.
#[unsafe(no_mangle)]
pub extern "C" fn pack(start: u32) -> u32 {
    with(|s| {
        s.packed = flac::piece(&s.samples, start.into());
        s.packed.len() as u32
    })
}

/// The address of the bytes of the last [`pack`].
#[unsafe(no_mangle)]
pub extern "C" fn packed_ptr() -> u32 {
    with(|s| s.packed.as_ptr() as usize as u32)
}

/// The address of the message of the last error.
#[unsafe(no_mangle)]
pub extern "C" fn error_ptr() -> u32 {
    with(|s| s.error.as_ptr() as usize as u32)
}

/// The length in bytes of the message of the last error.
#[unsafe(no_mangle)]
pub extern "C" fn error_len() -> u32 {
    with(|s| s.error.len() as u32)
}
