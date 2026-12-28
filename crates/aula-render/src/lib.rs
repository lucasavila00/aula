//! The renderer of aula. It draws the frames of a scene (the scene of a
//! chapter from `aula-scene`): the pictures for a review, the contact sheets and the frames of a
//! video. The sampler of `aula-scene` gives the commands of a frame, and vello_cpu draws them.
//!
//! The runtime (`aula-runtime`) draws with it on all the cores. The web app draws the same commands
//! with Canvas 2D, so the browser does not have this crate.
//!
//! vello_cpu uses the vector instructions of the machine, so the frames of two machines can differ a
//! little in the rounding of a colour.
//!
//! To update the text golden picture: `UPDATE_SNAPSHOTS=1 cargo test -p aula-render text_glyphs`,
//! then look at the PNG and commit it.

mod effects;
mod embed;
mod encode;
mod picture;
mod player;
mod sheet;

pub use aula_scene::Behind;
pub use embed::ClipPicture;
pub use encode::png;
pub use player::Player;
pub use sheet::tile as sheet;

#[cfg(test)]
mod manim;

#[cfg(test)]
mod text_glyphs;
