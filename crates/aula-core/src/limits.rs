//! The hard limits of the engine: constants with no setting.
//!
//! The engine is a wasm32 component: it has 4 GB of memory and a small stack. A scene that goes
//! over one of these limits gets a clear error at the author's call, before the work that could
//! break the engine (a trap, a stack overflow, memory out). Each check is a loop, not a
//! recursion. The recorder (`aula-scene`) has the two limits of a frame and of a recording, with
//! the same [`Breach`].

use crate::anim::Anim;
use crate::mobject::Mob;

/// The most levels of nested groups: a group in a group in a group, and so on.
pub const GROUP_DEPTH: usize = 500;
/// The most levels of nested animations (`AnimationGroup`, `Succession`, `LaggedStart`).
pub const ANIMATION_DEPTH: usize = 100;
/// The most curves of the own path of one object. The frame is 854 pixels wide.
pub const CURVES: usize = 100_000;
/// The most pixels on a side of the texture of a picture (`crates/aula-texture`). A picture that
/// needs more is drawn at this size, and `aula check` says so.
pub const PICTURE_SIDE: u32 = 8192;

/// A limit that a scene goes over: the message, the fix and the code of its error.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Breach {
    /// What is over the limit: the size found and the limit.
    pub message: String,
    /// The fix.
    pub hint: &'static str,
    /// The stable code of the error.
    pub code: &'static str,
}

/// `n` with a space between each group of three digits: `100 001`.
pub fn grouped(n: usize) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(' ');
        }
        out.push(c);
    }
    out
}

/// The levels of groups in `m`: 0 for an object with no children, else 1 more than its deepest
/// child. A loop over the family, with no recursion.
pub fn height(m: &Mob) -> usize {
    let mut most = 0;
    let mut stack = vec![(m.clone(), 0)];
    while let Some((node, depth)) = stack.pop() {
        let children = node.node().children().to_vec();
        if !children.is_empty() {
            most = most.max(depth + 1);
            stack.extend(children.into_iter().map(|c| (c, depth + 1)));
        }
    }
    most
}

/// The error when a group `name` with `children` is nested deeper than [`GROUP_DEPTH`].
pub fn group_depth<'a>(
    name: &str,
    children: impl IntoIterator<Item = &'a Mob>,
) -> Result<(), Breach> {
    let deepest = children.into_iter().map(height).max();
    let Some(levels) = deepest.map(|d| d + 1) else { return Ok(()) };
    if levels <= GROUP_DEPTH {
        return Ok(());
    }
    Err(Breach {
        message: format!(
            "this {name} is nested {} levels deep; the limit is {}",
            grouped(levels),
            grouped(GROUP_DEPTH)
        ),
        hint: "add the objects to one group as a flat list; do not put the group in a new group at each step of a loop",
        code: "limit-group-depth",
    })
}

/// The error when an animation that holds `anims` is nested deeper than [`ANIMATION_DEPTH`].
pub fn animation_depth(anims: &[Anim]) -> Result<(), Breach> {
    let levels = 1 + anims.iter().map(Anim::depth).max().unwrap_or(0);
    if levels <= ANIMATION_DEPTH {
        return Ok(());
    }
    Err(Breach {
        message: format!(
            "these animations are nested {} levels deep; the limit is {}",
            grouped(levels),
            grouped(ANIMATION_DEPTH)
        ),
        hint: "give the animations to one Succession or one AnimationGroup as a flat list",
        code: "limit-animation-depth",
    })
}

/// The error when the own path of `m` has more than [`CURVES`] curves. `class` names the object
/// in the message.
pub fn curves(m: &Mob, class: &str) -> Result<(), Breach> {
    let count: usize = m.node().path.subpaths.iter().map(|s| s.curves.len()).sum();
    if count <= CURVES {
        return Ok(());
    }
    Err(Breach {
        message: format!(
            "this {class} has {} curves; the limit is {}",
            grouped(count),
            grouped(CURVES)
        ),
        hint: "draw fewer points: the frame is 854 pixels wide, and more points than pixels do not show",
        code: "limit-curves",
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anim::{fade_in, group, succession};
    use crate::shapes;

    fn dot() -> Mob {
        shapes::circle(0.1)
    }

    fn chain(levels: usize) -> Mob {
        let mut g = Mob::group([dot()]);
        for _ in 1..levels {
            g = Mob::group([g, dot()]);
        }
        g
    }

    #[test]
    fn numbers_have_a_space_between_groups_of_three_digits() {
        assert_eq!(grouped(5), "5");
        assert_eq!(grouped(1200), "1 200");
        assert_eq!(grouped(100_001), "100 001");
    }

    #[test]
    fn a_group_at_the_depth_limit_passes_and_one_more_level_fails() {
        let at_limit = chain(GROUP_DEPTH - 1);
        assert_eq!(height(&at_limit), GROUP_DEPTH - 1);
        assert_eq!(group_depth("VGroup", [&at_limit, &dot()]), Ok(()));
        let deep = chain(GROUP_DEPTH);
        let e = group_depth("VGroup", [&deep]).unwrap_err();
        assert_eq!(e.message, "this VGroup is nested 501 levels deep; the limit is 500");
        assert_eq!(e.code, "limit-group-depth");
    }

    #[test]
    fn animations_at_the_depth_limit_pass_and_one_more_level_fails() {
        let mut a = fade_in(&dot());
        for i in 1..ANIMATION_DEPTH {
            assert_eq!(animation_depth(std::slice::from_ref(&a)), Ok(()));
            a = if i % 2 == 1 {
                succession(vec![a, fade_in(&dot())])
            } else {
                group(vec![a, fade_in(&dot())])
            };
        }
        assert_eq!(a.depth(), ANIMATION_DEPTH);
        let e = animation_depth(&[a]).unwrap_err();
        assert_eq!(e.message, "these animations are nested 101 levels deep; the limit is 100");
    }

    #[test]
    fn a_path_at_the_curve_limit_passes_and_one_more_curve_fails() {
        let points = |n: usize| (0..n).map(|i| [i as f64 * 1e-4, 0.0]).collect::<Vec<_>>();
        assert_eq!(curves(&shapes::polyline(&points(CURVES + 1)), "Polyline"), Ok(()));
        let e = curves(&shapes::polyline(&points(CURVES + 2)), "Polyline").unwrap_err();
        assert_eq!(e.message, "this Polyline has 100 001 curves; the limit is 100 000");
    }
}
