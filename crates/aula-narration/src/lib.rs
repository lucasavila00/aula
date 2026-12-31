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
//! - **A file that it finds by itself, a thread and a connection.** The caller gives the bytes of a model, the interface that
//!   reads them, and the speech of a server.
//! - **A rule that the engine or the page needs too.** They must not get the text model. The cut of a sentence at its
//!   silence looks right here, but `aula-script` has it: the page cuts a sentence as the build does.
//!
//! Its API has no picture, no music and no command line.
//!
//! # What it exports
//!
//! | Module | Why it is here |
//! | --- | --- |
//! | `script` | What a video says: the text that the project gives (`script::VideoText`), its paragraphs with their readings (`script::Cue`), and the problems of the text |
//! | `lexicon` | The words that a person says in another way: those of aula, and those of a project |
//! | `text` | The phonemes of a text, from the rules of a language and its model |
//! | `unclear` | The words that an author must check, because their reading can be wrong |
//! | `speech` | The speech of one sentence with the place of each word in it, and its time before it is spoken ([ADR 59](../../docs/adr/59-speech-is-one-sentence.md)) |
//! | `cue` | The sentences of a paragraph one after the other, with their pauses |
//! | `stored` | The name and the bytes of a stored speech. The `aula` program and the build server of aula-cloud find the same file |
//! | `voice` | A voice of aula in native code: its files, its models, and the speech of a sentence |
//! | `chapters` | What each step of the work on a chapter takes and gives. The commands and the JavaScript of the project share these types |
//!
//! The program `narration-types` writes the types that the project reads as TypeScript.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Write a number as words | `aula-spoken` |
//! | Run the two models | `aula-voice-g2p` (text to phonemes) and `aula-voice-tts` (phonemes to sound) |
//! | Read the standard IPA of an author | `aula-voice-g2p`, which has the table of the phonemes |
//! | The list of the voices and of their files | `aula-voices` |
//! | The pauses, the margins of a sentence, and the estimate with no model | `aula-script` |
//! | Get a file, ask a speech server, and keep the speech | `aula-runtime`, and `aula-cloud-git-build` for its server |
//! | Mix the speech with the music | `aula-sound` |

mod align;
pub mod chapters;
pub mod cue;
pub mod lexicon;
mod say;
pub mod script;
pub mod speech;
pub mod stored;
pub mod text;
pub mod unclear;
pub mod voice;
