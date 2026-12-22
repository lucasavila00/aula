//! The renderer of aula. It draws the frames of a scene (the scene of a
//! chapter from `aula-scene`): the pictures for a review, the contact sheets and the frames of a
//! video. The sampler of `aula-scene` gives the commands of a frame, and vello_cpu draws them.
//!
//! It has two builds of the same code:
//!
//! - Native, in the build host (`aula-build`), which draws on all the cores.
//! - A WebAssembly component (`wit/render.wit`), for the CLI in Node. It is apart from the engine,
//!   because the web app draws the same commands with Canvas 2D: the browser does not download the
//!   renderer.
//!
//! vello_cpu uses the vector instructions of the machine, so the frames of two builds can differ a
//! little in the rounding of a colour.
//!
//! To update the text golden picture: `UPDATE_SNAPSHOTS=1 cargo test -p aula-render text_glyphs`,
//! then look at the PNG and commit it.

mod embed;
mod encode;
mod picture;
mod player;
mod sheet;

use std::cell::RefCell;

pub use embed::still as embed_still;
pub use encode::png;
pub use player::Player;
pub use sheet::tile as sheet;

/// The bindings that wit-bindgen generates from `wit/render.wit`.
#[allow(unsafe_code, missing_docs, clippy::all)]
mod bindings {
    wit_bindgen::generate!({ world: "aula-render", path: "wit" });
    use super::Component;
    export!(Component with_types_in self);
}

use bindings::exports::aula::render::render::{
    Guest, GuestPicture, GuestPlayer, Overlay, Picture, PictureBorrow, Tile,
};
use vello_cpu::Pixmap;

/// The component.
pub(crate) struct Component;

/// A [`Player`] behind the WIT resource.
pub(crate) struct PlayerResource(RefCell<Player>);

/// A drawn picture behind the WIT resource.
pub(crate) struct PictureResource(Pixmap);

impl Guest for Component {
    type Player = PlayerResource;
    type Picture = PictureResource;

    fn sheet(tiles: Vec<Tile>, cols: u32, rows: u32) -> Result<Vec<u8>, String> {
        let tiles: Vec<(&str, &Pixmap)> = tiles
            .iter()
            .map(|t| (t.name.as_str(), &t.picture.get::<PictureResource>().0))
            .collect();
        self::sheet(&tiles, cols, rows)
    }

    fn embed_still(
        held: PictureBorrow<'_>,
        picture: Option<Vec<u8>>,
        lines: Vec<String>,
    ) -> Result<Picture, String> {
        let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
        let still = embed_still(&held.get::<PictureResource>().0, picture.as_deref(), &lines)?;
        Ok(Picture::new(PictureResource(still)))
    }
}

impl GuestPicture for PictureResource {
    fn png(&self) -> Vec<u8> {
        self::png(self.0.clone())
    }
}

impl GuestPlayer for PlayerResource {
    fn load(scene: Vec<u8>) -> Result<bindings::exports::aula::render::render::Player, String> {
        let player = Player::load(scene)?;
        Ok(bindings::exports::aula::render::render::Player::new(PlayerResource(RefCell::new(
            player,
        ))))
    }

    fn fps(&self) -> f64 {
        self.0.borrow().fps()
    }

    fn frames(&self) -> u32 {
        self.0.borrow().frames() as u32
    }

    fn png(&self, frame: u32) -> Vec<u8> {
        self.0.borrow_mut().png(frame)
    }

    fn still(&self, frame: u32, guides: bool) -> Picture {
        Picture::new(PictureResource(self.0.borrow_mut().still(frame, guides)))
    }

    fn rgba(&self, frame: u32, width: u32, height: u32, over: Option<Overlay>) -> Vec<u8> {
        let size = |n: u32| u16::try_from(n).unwrap_or(u16::MAX);
        let over = over.as_ref().map(|o| (o.commands.as_slice(), o.geometry.as_slice()));
        self.0.borrow_mut().rgba(frame, size(width), size(height), over).to_vec()
    }
}

#[cfg(test)]
mod manim;

#[cfg(test)]
mod text_glyphs;
