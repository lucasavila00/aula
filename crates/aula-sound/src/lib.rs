//! # What it is
//!
//! What a person hears in a video. It has the music of aula: the tracks, the instruments, and which takes a seed picks. It
//! makes the music quieter while a person speaks, and it adds the voice. It also changes the rate and the speed of a sound,
//! and it reads and writes the file of a final sound, which is Opus.
//!
//! It is one crate because the `aula` program mixes a video for a file, and the page mixes the same video while a person
//! watches. The two must sound the same.
//!
//! # What it refuses
//!
//! - **The voice.** It gets the speech as samples, so that the page does not get a voice model with the mix.
//! - **When a person speaks.** The mix needs it, but `aula-timing` has the places, because the captions need them too.
//! - **To get a file.** `library` names the file of each take, and the caller gives its bytes: the program reads a disk, and
//!   the page a server.
//!
//! # What it exports
//!
//! | Concept | Why it is here |
//! | --- | --- |
//! | Module `library` | The tracks that a video can choose, and the takes that a seed picks. The build picks the takes, and the page gets their names, so the page does not have this list |
//! | `Take`, `Bed`, `Mix` and `Ducks` of `music` | The loaded music, and how loud it is. The loudness is measured one time, when the music loads. A viewer can change the values in the player, so they are not fixed in the mix |
//! | `BedChapter` and `Bed::part` of `music` | A part of the music of a chapter. The page makes some milliseconds at a time, at the speed of the viewer, before it has the speech |
//! | `levels` and `Powers` of `loudness` | How loud and how dark a speech is. The music follows it, and the page must know it before the voice speaks. The levels of a paragraph come from the `Powers` of each of its sentences, with no sound |
//! | `chapter_sound` and `join` of `mix` | The whole sound of a chapter and of a video, for a file |
//! | `gain` of `mix` | The page adds the parts itself, and must end at the same level |
//! | Module `resample` | A voice, a speech server and the music each have their own rate. With one filter for all, the voice in the page has the samples of the build |
//! | Module `stretch` | The player plays a video faster, and the voice keeps its pitch |
//! | Module `flac` | The player gives its audio element the samples themselves, in the one format with no loss that each browser takes in pieces |
//! | Module `opus` | The file of a final sound. The page asks for the bytes of the next seconds, so it needs the size of a packet, and how many packets a new decoder must read first |
//!
//! The feature `test-support` adds the whole stretch, a take from made samples and the gains of the equalizer: the tests of
//! other crates compare with them.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Speak a text | `aula-narration` in the program, `aula-browser-voice` in the page |
//! | The places of the speech, of the clips and of the lights | `aula-timing` has them, and `aula-stage` makes them |
//! | Make the sound of the player in parts | `aula-sampler` |
//! | Get the files of the takes, and keep the final sound | `aula-runtime` |
//! | Read a WAV file | `aula-media` |
//! | Add the sound of a clip | `aula-runtime` for a file, and the player for the page |

pub mod flac;
pub mod library;
pub mod loudness;
pub mod mix;
pub mod music;
pub mod opus;
pub mod resample;
pub mod stretch;
