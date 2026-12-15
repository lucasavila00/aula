//! The renderer of aula, as a WebAssembly component. It draws the frames of a scene (the scene of a
//! chapter from `aula-scene`): the pictures for a review, the contact sheets and the frames of a
//! video. The sampler of `aula-scene` gives the commands of a frame, and vello_cpu draws them.
//!
//! It is a separate component, apart from the engine, because only the CLI draws frames. The web
//! app draws the same commands with Canvas 2D in the browser and does not load the renderer, so
//! the browser does not download it.

mod caption;
mod embed;
mod encode;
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

use bindings::exports::aula::render::render::{
    CaptionStyle, Guest, GuestPicture, GuestPlayer, Picture, PictureBorrow, Tile,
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
        sheet::tile(&tiles, cols, rows)
    }

    fn embed_still(
        held: PictureBorrow<'_>,
        picture: Option<Vec<u8>>,
        lines: Vec<String>,
        notice_band: f64,
    ) -> Result<Picture, String> {
        let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
        let still = embed::still(
            &held.get::<PictureResource>().0,
            picture.as_deref(),
            &lines,
            notice_band,
        )?;
        Ok(Picture::new(PictureResource(still)))
    }

    fn caption(
        text: String,
        width: u32,
        height: u32,
        style: CaptionStyle,
    ) -> Result<Picture, String> {
        let size = |n: u32| u16::try_from(n).map_err(|_| format!("a caption of {width}×{height}"));
        let style = caption::Style {
            size: style.size,
            line_height: style.line_height,
            padding_x: style.padding_x,
            padding_y: style.padding_y,
            radius: style.radius,
            bottom: style.bottom,
            color: style.color,
            background: style.background,
        };
        let picture = caption::caption(&text, size(width)?, size(height)?, &style)?;
        Ok(Picture::new(PictureResource(picture)))
    }
}

impl GuestPicture for PictureResource {
    fn png(&self) -> Vec<u8> {
        encode::png(self.0.clone())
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

    fn still(&self, frame: u32, guides: bool, notice_band: f64) -> Picture {
        Picture::new(PictureResource(self.0.borrow_mut().still(frame, guides, notice_band)))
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
