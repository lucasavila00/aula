//! # What it is
//!
//! The renderer of aula: it paints the frames of a scene. `aula-scene` gives the commands of a frame (fill, stroke, picture,
//! light), and vello_cpu paints them on the processor. It knows the words of a picture (frame, pixel, outline) and those of a
//! video (scene, caption, clip, still, contact sheet, safe area).
//!
//! It is one crate because all of it needs vello_cpu, and the commands of a frame do not.
//!
//! # What it refuses
//!
//! - **To find what a frame shows.** That looks right here, but the commands are the same for each way to paint: `aula-scene`
//!   has it.
//! - **To encode a video.** It gives the pixels of a frame, and `aula-runtime` gives them to ffmpeg.
//! - **To decode a clip.** A review still shows a clip as a card, or as the picture of its sound.
//! - **To choose the frames of a review.** `aula-runtime` says which frames a contact sheet has, and their names.
//!
//! It opens no file: the scene and the files of its pictures come in as bytes, and a PNG file goes out as bytes.
//!
//! # What it exports
//!
//! | Item | Why it is here |
//! | --- | --- |
//! | `Player::load` | A scene that is ready to paint. It keeps the outlines and the pictures between the frames, so the next frame is fast |
//! | `Player::rgba` | The pixels of a frame at a size, for ffmpeg. It can paint a caption over it, and leave a hole where a clip shows |
//! | `Player::png`, `Player::sized_png` | A frame as a PNG file: a thumbnail, and the picture of a list of videos |
//! | `Player::still`, `ReviewStill`, `ClipPicture` | A frame for a review: with the lines of the safe area, and what it shows of a clip. A `ReviewStill` is not yet a PNG file, because `sheet` needs its pixels |
//! | `sheet` | The contact sheet: the stills of a chapter in one PNG file, each with its name |
//!
//! vello_cpu uses the vector instructions of the machine, so the frames of two machines can differ a little in the rounding
//! of a colour.
//!
//! The tests of the crate compare frames with those of Manim and with a picture of text. To update that picture:
//! `UPDATE_SNAPSHOTS=1 cargo test -p aula-render text_glyphs`, then look at the PNG file and commit it.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Give the commands of a frame, and the pixels of its pictures | `aula-scene` |
//! | Make the outlines of a caption | `aula-caption` |
//! | Write the pictures in a folder, and run ffmpeg | `aula-runtime` |
//! | Paint in the browser | The page of the player |

mod effects;
mod embed;
mod encode;
mod picture;
mod player;
mod sheet;

pub use embed::ClipPicture;
pub use player::{Player, ReviewStill};
pub use sheet::tile as sheet;

#[cfg(test)]
mod layers;
#[cfg(test)]
mod manim;

#[cfg(test)]
mod text_glyphs;
