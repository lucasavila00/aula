//! The renderer of aula, as a WebAssembly component. It draws the frames of a scene (the scene of a
//! chapter from `aula-scene`): the pictures for a review, the contact sheets and the frames of a
//! video. The sampler of `aula-scene` gives the commands of a frame, and vello_cpu draws them.
//!
//! It is a separate component, apart from the engine, because only the CLI draws frames. The web
//! app draws the same commands with Canvas 2D in the browser and does not load the renderer, so
//! the browser does not download it.

mod embed;
mod picture;
mod player;
mod sheet;

use std::cell::RefCell;

pub use player::Player;

/// The bindings that wit-bindgen generates from `wit/render.wit`.
#[allow(unsafe_code, missing_docs, clippy::all)]
mod bindings {
    wit_bindgen::generate!({ world: "aula-render", path: "wit" });
    use super::Component;
    export!(Component with_types_in self);
}

use bindings::exports::aula::render::render::{Guest, GuestPlayer, Tile};

/// The component.
pub(crate) struct Component;

/// A [`Player`] behind the WIT resource.
pub(crate) struct PlayerResource(RefCell<Player>);

impl Guest for Component {
    type Player = PlayerResource;

    fn sheet(tiles: Vec<Tile>, cols: u32, rows: u32) -> Result<Vec<u8>, String> {
        let tiles: Vec<(&str, &[u8])> =
            tiles.iter().map(|t| (t.name.as_str(), t.png.as_slice())).collect();
        sheet::tile(&tiles, cols, rows)
    }

    fn embed_still(
        held: Vec<u8>,
        picture: Option<Vec<u8>>,
        lines: Vec<String>,
    ) -> Result<Vec<u8>, String> {
        let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
        embed::still(&held, picture.as_deref(), &lines)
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

    fn still(&self, frame: u32) -> Vec<u8> {
        self.0.borrow_mut().still(frame)
    }

    fn rgba(&self, frame: u32, width: u32, height: u32) -> Vec<u8> {
        let size = |n: u32| u16::try_from(n).unwrap_or(u16::MAX);
        self.0.borrow_mut().rgba(frame, size(width), size(height)).to_vec()
    }
}

#[cfg(test)]
mod manim;

#[cfg(test)]
mod text_glyphs;
