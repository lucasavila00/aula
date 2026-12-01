//! The renderer of aula as a WebAssembly component: `wit/render.wit` is the interface.
//!
//! The CLI (`packages/aula-cli/src/render.ts`) runs the jco output of this crate: it
//! reads the files, writes the frames to ffmpeg and saves the results.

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

use bindings::exports::aula::render::render::{Guest, GuestPlayer, Image, Tile};

/// The component.
pub(crate) struct Component;

/// A [`Player`] behind the WIT resource.
pub(crate) struct PlayerResource(RefCell<Player>);

impl Guest for Component {
    type Player = PlayerResource;

    fn sheet(tiles: Vec<Tile>, cols: u32, rows: u32) -> Result<Image, String> {
        let tiles: Vec<(&str, &[u8])> =
            tiles.iter().map(|t| (t.name.as_str(), t.png.as_slice())).collect();
        let (width, height, rgba) = sheet::tile(&tiles, cols, rows)?;
        Ok(Image { width, height, rgba })
    }
}

impl GuestPlayer for PlayerResource {
    fn parse(json: Vec<u8>) -> Result<bindings::exports::aula::render::render::Player, String> {
        let player = Player::parse(&json)?;
        Ok(bindings::exports::aula::render::render::Player::new(PlayerResource(RefCell::new(
            player,
        ))))
    }

    fn width(&self) -> u32 {
        self.0.borrow().size().0
    }

    fn height(&self) -> u32 {
        self.0.borrow().size().1
    }

    fn fps(&self) -> f64 {
        self.0.borrow().fps()
    }

    fn frames(&self) -> u32 {
        self.0.borrow().frames() as u32
    }

    fn frame(&self, frame: f64) -> Vec<u8> {
        self.0.borrow_mut().frame(frame).to_vec()
    }

    fn png(&self, frame: f64) -> Result<Vec<u8>, String> {
        self.0.borrow_mut().png(frame)
    }
}

#[cfg(test)]
mod prefix;

#[cfg(test)]
mod tests {
    use super::*;

    /// `examples/two-columns` chapter 1 as Lottie (18 s at 15 fps).
    const TWO_COLUMNS: &[u8] = include_bytes!("../fixtures/two-columns.json");

    #[test]
    fn two_columns_draws_the_same_pixels_twice() {
        let mut player = Player::parse(TWO_COLUMNS).unwrap();
        assert_eq!(player.frames(), 270);
        let last = (player.frames() - 1) as f64;
        let rgba = player.frame(last).to_vec();
        let at = |x: usize, y: usize| &rgba[(y * 854 + x) * 4..(y * 854 + x) * 4 + 3];
        assert_eq!(at(5, 5), &[0x0F, 0x13, 0x18], "background");
        assert_ne!(at(427 - 105, 330), &[0x0F, 0x13, 0x18], "the first shape is drawn");
        let again = Player::parse(TWO_COLUMNS).unwrap().frame(last).to_vec();
        assert!(rgba == again, "the same frame drawn twice differs");
    }
}
