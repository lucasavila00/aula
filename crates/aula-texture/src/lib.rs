//! The textures of the pictures of a scene (#896). The export (`crates/aula-render`) and the
//! render worker of the web player (through `crates/aula-sampler`) both draw every picture
//! with this one piece of code, so the two have the same textures.
//!
//! A picture goes through three steps, as in a game engine:
//!
//! 1. **The source** (`Source`) gives the pixels of a picture for a requested size, and has
//!    no other job. An SVG file is drawn at that size (resvg). A raster file (PNG, JPEG, WebP,
//!    the first frame of a GIF) gives its own pixels: its largest size is the size of the file,
//!    and a smaller size is the file reduced in linear light. A new format adds only a source.
//! 2. **The plan** (`plan`) comes from the recorded scene, before playback. The sampler knows
//!    the transform of each picture on each frame, so the plan is the largest size of each
//!    picture on screen in the chapter, times the pixels of the output for each pixel of the
//!    scene (the device pixel ratio of the player, or the resolution of the export). A side is at
//!    most `MAX_SIDE` pixels: `aula check` names a picture that needs more.
//! 3. **The texture** (`Texture::make`) is the source at the planned size, and a mip chain
//!    from it: the same pixels at 1/2, 1/4 and smaller sizes, down to 1×1. Each level is made
//!    from the level above with a box filter in linear light, then converted back to sRGB. The
//!    pixels have premultiplied alpha, so edges get no dark or light fringes.
//!
//! A draw names the texture (the picture of an `op::PICTURE` command), its transform and its
//! opacity, and never pixels. The renderer takes the level of detail of the draw from `pick`:
//! the level at or above the size on screen, and the share of the next smaller level. It samples
//! both levels bilinearly and blends them with that share (trilinear filtering), so a slow zoom
//! does not jump when it crosses a level. So no picture is made again during playback: not for
//! a move, a turn, a fade, a zoom or a scale. The planned size is the largest size on screen, so
//! no frame stretches the pixels of a texture; only a raster file shown larger than the file is
//! stretched.

mod level;
mod plan;
mod source;

pub use level::Level;
pub use plan::{Plan, pick, plan};
pub use source::Source;

/// The most pixels on a side of a texture.
pub const MAX_SIDE: u32 = aula_mobject::limits::PICTURE_SIDE;

/// The texture of one picture: its levels, from the planned size down to 1×1 pixel.
#[derive(Clone, Debug)]
pub struct Texture {
    /// Level 0 is the largest; each next level is half as large, rounded up.
    pub levels: Vec<Level>,
}

impl Texture {
    /// The texture of `source` for the planned size `plan`: a raster source gives at most its
    /// own pixels on each side.
    pub fn make(source: &Source, plan: Plan) -> Texture {
        let (mut w, mut h) = (plan.width.clamp(1, MAX_SIDE), plan.height.clamp(1, MAX_SIDE));
        if let Some((fw, fh)) = source.largest() {
            (w, h) = (w.min(fw), h.min(fh));
        }
        let mut levels = vec![source.pixels(w, h)];
        while let Some(last) = levels.last().filter(|l| l.width > 1 || l.height > 1) {
            let next = last.resample(last.width.div_ceil(2), last.height.div_ceil(2));
            levels.push(next);
        }
        Texture { levels }
    }

    /// The size in pixels of level 0.
    pub fn size(&self) -> (u32, u32) {
        self.levels.first().map_or((0, 0), |l| (l.width, l.height))
    }

    /// The bytes of all the levels.
    pub fn bytes(&self) -> usize {
        self.levels.iter().map(|l| l.pixels.len()).sum()
    }
}
