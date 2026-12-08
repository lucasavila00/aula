//! The plan of the textures of a scene, and the level of detail of one draw.

use aula_scene::SceneView;
use aula_scene::sample::picture_reach;

use crate::MAX_SIDE;

/// The planned size of the texture of one picture.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plan {
    /// The pixels of level 0: the largest size on screen, rounded up, from 1 to [`MAX_SIDE`].
    pub width: u32,
    /// The pixels of level 0.
    pub height: u32,
    /// The largest size on screen, in pixels of the output, before the limit.
    pub needed: [f64; 2],
}

impl Plan {
    /// True when the picture needs more than [`MAX_SIDE`] pixels for a side.
    pub fn over(&self) -> bool {
        self.needed.iter().any(|&n| n > f64::from(MAX_SIDE))
    }
}

/// The plan of each picture of `scene` for an output of `scale` pixels for each pixel of the
/// scene: the largest size at which the picture shows in the chapter. A picture that never shows
/// has none.
pub fn plan(scene: &SceneView, scale: f64) -> Vec<Option<Plan>> {
    picture_reach(scene)
        .into_iter()
        .enumerate()
        .map(|(i, [across, down])| {
            let p = scene.picture(i);
            let needed = [f64::from(p.width) * across * scale, f64::from(p.height) * down * scale];
            if !(needed[0] > 0.0 && needed[1] > 0.0) {
                return None;
            }
            // A size that is a whole number but for the rounding of the transform stays that size.
            let side = |n: f64| {
                if n.is_finite() {
                    ((n - 1e-3).ceil().max(1.0) as u32).min(MAX_SIDE)
                } else {
                    MAX_SIDE
                }
            };
            Some(Plan { width: side(needed[0]), height: side(needed[1]), needed })
        })
        .collect()
}

/// The levels to draw a texture of `levels` levels, whose level 0 is `size` pixels, for a
/// picture of `own` pixels that a draw places with the transform `[a, b, c, d]` (the pixels of
/// the picture to the pixels of the output): the level at or above the size on screen, and the
/// share of the next smaller level to blend with it (trilinear filtering). The share is 0 on
/// level 0 when the picture shows at its texture size or larger, and on the last level.
///
/// A share within 1/256 of 0 or of 1 is that whole level, so a draw that is almost on a level
/// draws one level.
pub fn pick(
    size: (u32, u32),
    own: (f64, f64),
    [a, b, c, d]: [f64; 4],
    levels: usize,
) -> (usize, f64) {
    let shown = [a.hypot(b) * own.0, c.hypot(d) * own.1];
    let ratio = (f64::from(size.0) / shown[0]).max(f64::from(size.1) / shown[1]);
    let last = levels.saturating_sub(1);
    let lod = if ratio.is_finite() && ratio > 1.0 { ratio.log2() } else { 0.0 };
    if lod >= last as f64 {
        return (last, 0.0);
    }
    let level = lod.floor();
    let share = lod - level;
    if share < 1.0 / 256.0 {
        (level as usize, 0.0)
    } else if share > 255.0 / 256.0 {
        (level as usize + 1, 0.0)
    } else {
        (level as usize, share)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_at_or_above_its_texture_size_draws_level_0() {
        assert_eq!(pick((100, 50), (100.0, 50.0), [1.0, 0.0, 0.0, 1.0], 8), (0, 0.0));
        assert_eq!(pick((100, 50), (100.0, 50.0), [3.0, 0.0, 0.0, 3.0], 8), (0, 0.0));
    }

    #[test]
    fn a_picture_between_two_levels_blends_them() {
        // Shown at 1/3 of its texture: log2(3) = 1.585, so level 1 and 58.5 % of level 2.
        let (level, share) = pick((300, 300), (300.0, 300.0), [1.0 / 3.0, 0.0, 0.0, 1.0 / 3.0], 10);
        assert_eq!(level, 1);
        assert!((share - 3f64.log2().fract()).abs() < 1e-9, "{share}");
        // Turned by 90°: the same size on screen.
        let turned = pick((300, 300), (300.0, 300.0), [0.0, 1.0 / 3.0, -1.0 / 3.0, 0.0], 10);
        assert_eq!(turned.0, 1);
        assert!((turned.1 - share).abs() < 1e-9);
    }

    #[test]
    fn the_last_level_is_the_smallest_that_a_draw_takes() {
        assert_eq!(pick((4, 4), (4.0, 4.0), [0.01, 0.0, 0.0, 0.01], 3), (2, 0.0));
    }

    #[test]
    fn a_share_near_a_level_is_that_level() {
        assert_eq!(pick((256, 256), (256.0, 256.0), [0.5001, 0.0, 0.0, 0.5001], 9), (1, 0.0));
        assert_eq!(pick((256, 256), (256.0, 256.0), [0.4999, 0.0, 0.0, 0.4999], 9), (1, 0.0));
    }
}
