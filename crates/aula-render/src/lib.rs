//! The renderer of aula, as a WebAssembly component. It draws the frames of a Lottie document: the
//! pictures for a review, the contact sheets and the frames of a video.
//!
//! It is a separate component, apart from the engine, because only the CLI draws frames. The web
//! app plays Lottie in the browser and does not load the renderer, so the browser does not
//! download it.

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
    fn parse(json: Vec<u8>) -> Result<bindings::exports::aula::render::render::Player, String> {
        let player = Player::parse(&json)?;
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

    fn png(&self, frame: f64) -> Vec<u8> {
        self.0.borrow_mut().png(frame)
    }

    fn still(&self, frame: f64) -> Vec<u8> {
        self.0.borrow_mut().still(frame)
    }

    fn rgba(&self, frame: f64, width: u32, height: u32) -> Vec<u8> {
        let size = |n: u32| u16::try_from(n).unwrap_or(u16::MAX);
        self.0.borrow_mut().rgba(frame, size(width), size(height)).to_vec()
    }
}

#[cfg(test)]
mod manim;

#[cfg(test)]
mod text_glyphs;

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

    /// The fixture of the player test (#403), which `packages/web-tests/tests/players.spec.ts`
    /// also plays in lottie-web: keyframes at times that are not whole frames. On 120×40
    /// pixels, a white 10×20 rectangle moves from x 0 at frame 0.5 to x 55 at frame 3.25 while
    /// its fill fades in from 0 at frame 0.5 to 100% at frame 2.5. Under it, the path of a
    /// rectangle grows from 10 to 50 pixels wide from frame 0.5 to frame 4.5. Each one holds
    /// after its last keyframe.
    const FRACTIONAL: &[u8] = include_bytes!("../fixtures/fractional-keyframes.json");

    /// What the fixture shows at `frame`: the centre x of the moving rectangle, its opacity
    /// (0 to 1) and the width of the growing one.
    fn fractional_expected(frame: f64) -> (f64, f64, f64) {
        let t = |end: f64| ((frame - 0.5) / (end - 0.5)).clamp(0.0, 1.0);
        (5.0 + 55.0 * t(3.25), t(2.5), 10.0 + 40.0 * t(4.5))
    }

    /// What the pixels show: the centre x and the opacity of the bright pixels of rows 0 to 19,
    /// and the bright width of rows 20 to 39.
    fn fractional_measured(rgba: &[u8]) -> (f64, f64, f64) {
        let grey = |x: usize, y: usize| f64::from(rgba[(y * 120 + x) * 4]) / 255.0;
        let (mut sum, mut moment) = (0.0, 0.0);
        for y in 0..20 {
            for x in 0..120 {
                sum += grey(x, y);
                moment += grey(x, y) * (x as f64 + 0.5);
            }
        }
        let width: f64 = (20..40)
            .flat_map(|y| (0..120).map(move |x| (x, y)))
            .map(|(x, y)| grey(x, y))
            .sum::<f64>()
            / 20.0;
        (moment / sum, sum / 200.0, width)
    }

    #[test]
    fn velato_plays_keyframes_between_whole_frames() {
        let mut player = Player::parse(FRACTIONAL).unwrap();
        for frame in [1.0, 1.5, 2.0, 2.25, 3.0, 4.0, 5.0] {
            let (x, opacity, width) = fractional_measured(player.frame(frame));
            let (ex, eo, ew) = fractional_expected(frame);
            assert!((x - ex).abs() < 0.1, "frame {frame}: the rectangle is at {x}, not {ex}");
            assert!((opacity - eo).abs() < 0.02, "frame {frame}: opacity {opacity}, not {eo}");
            assert!((width - ew).abs() < 0.1, "frame {frame}: width {width}, not {ew}");
        }
    }

    #[test]
    fn a_video_frame_is_the_frame_scaled_to_its_height() {
        let mut player = Player::parse(TWO_COLUMNS).unwrap();
        let rgba = player.rgba(269.0, 1280, 720).to_vec();
        assert_eq!(rgba.len(), 1280 * 720 * 4);
        let at = |x: usize, y: usize| &rgba[(y * 1280 + x) * 4..(y * 1280 + x) * 4 + 3];
        assert_eq!(at(1279, 719), &[0x0F, 0x13, 0x18], "the background fills the frame");
        assert_ne!(
            at((427 - 105) * 3 / 2, 330 * 3 / 2),
            &[0x0F, 0x13, 0x18],
            "the first shape is drawn"
        );
    }
}
