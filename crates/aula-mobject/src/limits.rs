//! The hard limits of the engine: constants with no setting.
//!
//! The engine is a wasm32 component: it has 4 GB of memory and a small stack. A scene that goes
//! over one of these limits gets a clear error at the author's call, before the work that could
//! break the engine (a trap, a stack overflow, memory out). Each check is a loop, not a
//! recursion. The recorder (`aula-scene`) has the two limits of a frame and of a recording, with
//! the same [`Breach`].

use crate::anim::Anim;
use crate::geometry::js_number;
use crate::mobject::Mob;

/// The most levels of nested groups: a group in a group in a group, and so on.
pub const GROUP_DEPTH: usize = 500;
/// The most levels of nested animations (`AnimationGroup`, `Succession`, `LaggedStart`).
pub const ANIMATION_DEPTH: usize = 100;
/// The most curves of the own path of one object. The frame is 854 pixels wide.
pub const CURVES: usize = 100_000;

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

/// A count that decides how many curves or objects the engine makes: a whole number up to [`CURVES`].
/// The field is private, so a number of an author becomes a count only through the check of
/// [`Count::new`]. A function that makes that many things takes a `Count`, not a `usize`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Count(usize);

impl Count {
    /// The count `n` of an author. The error is the end of a sentence that starts with the name of
    /// the argument.
    pub fn new(n: f64, least: usize) -> Result<Count, String> {
        if n.fract() != 0.0 || n < least as f64 {
            return Err(format!(
                "must be a whole number >= {least}; got the number {}",
                js_number(n)
            ));
        }
        if n > CURVES as f64 {
            return Err(format!(
                "must be a whole number up to {}; got the number {}",
                grouped(CURVES),
                js_number(n)
            ));
        }
        Ok(Count(n as usize))
    }

    /// A count that is in the code: a compile error when it is over the limit.
    pub const fn fixed<const N: usize>() -> Count {
        const { assert!(N <= CURVES) };
        Count(N)
    }

    /// How many values a range gives: `n` steps of `step`. The error is the end of a sentence that
    /// starts with the name of the range.
    pub fn of_steps(step: f64, n: f64) -> Result<Count, String> {
        if step.is_nan() || step <= 0.0 {
            return Err(format!("must have a step > 0; got the number {}", js_number(step)));
        }
        if n > CURVES as f64 {
            return Err(format!(
                "has a step of {}, which gives {} values; the limit is {}",
                js_number(step),
                // The engine has 32 bits: a `usize` cannot hold each number of an author.
                if n < 1e15 { spaced(&n.to_string()) } else { js_number(n) },
                grouped(CURVES)
            ));
        }
        Ok(Count(n as usize))
    }

    /// The number.
    pub const fn get(self) -> usize {
        self.0
    }
}

/// The steps of all the lines of `StreamLines`. A step makes no curve of its own, but it calls the
/// function of the author: about 5 seconds of `aula check` for so many.
pub const FIELD_STEPS: usize = 5_000_000;

/// The pairs of vertices in all the iterations of the `spring` layout: about 5 seconds of
/// `aula check` for so many.
pub const VERTEX_PAIRS: usize = 50_000_000;

/// The product of counts that the engine multiplies, up to `limit`: [`CURVES`] for things that it
/// makes, such as the cells of a grid, and a limit of its own for the steps of a calculation, which
/// make nothing. Each factor has its name in the words of the author. The error is the end of a
/// sentence that starts with the name of the call. The engine has 32 bits, and two correct counts
/// can have a larger product, so the calculation is in 128 bits.
pub fn product(factors: &[(&str, usize)], limit: usize) -> Result<usize, String> {
    let total = factors.iter().fold(1u128, |all, &(_, n)| all.saturating_mul(n as u128));
    if total <= limit as u128 {
        return Ok(total as usize);
    }
    let list = |part: &dyn Fn(&(&str, usize)) -> String| {
        factors.iter().map(part).collect::<Vec<_>>().join(" × ")
    };
    Err(format!(
        "{} is {} = {}; the limit is {}",
        list(&|(name, _)| name.to_string()),
        list(&|(_, n)| grouped(*n)),
        spaced(&total.to_string()),
        grouped(limit)
    ))
}

/// The place in a list of `len` for step `i` of `steps`: `i * len / steps`. The engine has 32 bits, and
/// the product of two counts within the limit does not fit a `usize` there.
pub(crate) fn place(i: usize, len: usize, steps: usize) -> usize {
    (i as u64 * len as u64 / steps as u64) as usize
}

/// `n` with a space between each group of three digits: `100 001`.
pub fn grouped(n: usize) -> String {
    spaced(&n.to_string())
}

fn spaced(digits: &str) -> String {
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
    curve_count(m.node().path.subpaths.iter().map(|s| s.curves.len()).sum(), class)
}

/// The error when one object of `class` gets `count` curves, more than [`CURVES`].
pub fn curve_count(count: usize, class: &str) -> Result<(), Breach> {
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

    #[test]
    fn numbers_have_a_space_between_groups_of_three_digits() {
        assert_eq!(grouped(5), "5");
        assert_eq!(grouped(1200), "1 200");
        assert_eq!(grouped(100_001), "100 001");
    }
}
