//! # What it is
//!
//! All that is between the text of a video and its speech: how each word sounds, what a voice gets for a sentence, the speech,
//! and when each word starts in it. It is the front end and the driver of a speech synthesiser, but for the videos of aula. It
//! knows the words of a video: heading, `say`, `pronounce`, lexicon, voice.
//!
//! It is one crate because the `aula` program and the git + build server of aula-cloud speak the same sentence to the same
//! file. That server does not have the runtime of the commands.
//!
//! # What it refuses
//!
//! - **A file that it finds by itself, a thread and a connection.** The caller gives the folder of the model files, the
//!   interface that reads them, and the sound of a server.
//! - **A rule that the engine or the page needs too.** They must not get the text model. The cut of a sentence at its
//!   silence looks right here, but `aula-script` has it: the page cuts a sentence as the build does.
//!
//! Its API has no picture, no music and no command line.
//!
//! # What it exports
//!
//! | Module | Why it is here |
//! | --- | --- |
//! | `script` | What a video says: the text that the project gives (`script::VideoText`), its paragraphs with their readings (`script::ScriptCue`), and the problems of the text |
//! | `unclear` | The doubts of the two steps before the voice ([ADR 86](../../docs/adr/86-unclear-text-is-an-error-an-unsure-sound-is-a-warning.md)): the error for a text that is not clear, the warning for a word whose sounds can be wrong, the line with a reading that an author can copy, and the silence that a page can have in place of the error |
//! | `speech` | The speech and the time of one sentence, with the place of each word in it ([ADR 59](../../docs/adr/59-speech-is-one-sentence.md)), and the speech in the sound that a server gave |
//! | `cue` | The sentences of a paragraph one after the other, with their pauses |
//! | `stored` | The key, the bytes and the time of a stored speech. The `aula` program and the build server of aula-cloud find the same file |
//! | `models` | The files of the two models of a language, and a voice from their bytes, for a page. It speaks a sentence as `voice` does |
//! | `voice` | The voices of aula in a program, which keeps its models and its speech in files. It reads a part of a text, speaks a sentence, predicts its time, and names the files of the speech. A caller keeps its models and sees no phoneme and no token |
//!
//! The program `narration-types` writes the types that the project reads as TypeScript.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Write a number as words | `aula-text-to-words` |
//! | Run the two models | `aula-voice-g2p` (text to phonemes) and `aula-voice-tts` (phonemes to sound) |
//! | Read the standard IPA of an author | `aula-voice-g2p`, which has the table of the phonemes |
//! | The list of the voices and of their files | `aula-voices` |
//! | The pauses, the margins of a sentence, and the estimate with no model | `aula-script` |
//! | Get a file, ask a speech server, and keep the speech | `aula-runtime`, and `aula-cloud-git-build` for its server |
//! | Say which steps a check has, and what each one gives | `aula-check` |
//! | Mix the speech with the music | `aula-sound` |

// A page only speaks a text. The native build checks that each part has a user.
#![cfg_attr(target_arch = "wasm32", allow(dead_code))]

mod align;
pub mod cue;
mod lexicon;
pub mod models;
mod say;
pub mod script;
pub mod speech;
pub mod stored;
#[cfg(test)]
mod tests;
mod text;
pub mod unclear;
// Its interface to the files does not compile for WebAssembly, and a page has no files.
#[cfg(not(target_arch = "wasm32"))]
pub mod voice;
