//! Rate functions, ported from Manim (`manim.utils.rate_functions`). Each maps the
//! animation's linear progress 0..=1 to its eased progress.
//!
//! A [`Rate`] is a built-in function, known by its name ([`Named`]), or any other function (a
//! JS function in the browser). The scene stores a built-in rate by its name, and the sampler
//! calls the same Rust function. It stores another rate as a table of [`TABLE`] values at even
//! points of 0 to 1 ([`Rate::table`]), and the sampler interpolates in it ([`table_at`]).

use std::f64::consts::PI;
use std::rc::Rc;

/// A rate function: a built-in one ([`Named`]), or any function (a JS function in the browser).
#[derive(Clone)]
pub enum Rate {
    /// A built-in rate function.
    Named(Named),
    /// Any other function.
    Custom(Rc<dyn Fn(f64) -> f64>),
}

impl std::fmt::Debug for Rate {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Rate::Named(n) => write!(f, "Rate::Named({n:?})"),
            Rate::Custom(_) => write!(f, "Rate::Custom"),
        }
    }
}

impl Rate {
    /// The value at `t`.
    pub fn at(&self, t: f64) -> f64 {
        match self {
            Rate::Named(n) => n.function()(t),
            Rate::Custom(f) => f(t),
        }
    }

    /// The values at [`TABLE`] even points of 0 to 1: `t = k / (TABLE - 1)`.
    pub fn table(&self) -> Vec<f32> {
        (0..TABLE).map(|k| self.at(k as f64 / (TABLE - 1) as f64) as f32).collect()
    }
}

impl From<Named> for Rate {
    fn from(n: Named) -> Rate {
        Rate::Named(n)
    }
}

impl<F: Fn(f64) -> f64 + 'static> From<F> for Rate {
    fn from(f: F) -> Rate {
        Rate::Custom(Rc::new(f))
    }
}

/// The points of the table of a rate that is not built in ([`Rate::table`]).
pub const TABLE: usize = 4097;

/// The value at `t` of a rate table ([`Rate::table`]): the line between its two points around
/// `t`, with `t` clamped to 0..=1.
pub fn table_at(table: impl Fn(usize) -> f32, t: f64) -> f64 {
    let x = t.clamp(0.0, 1.0) * (TABLE - 1) as f64;
    let k = (x.floor() as usize).min(TABLE - 2);
    let w = x - k as f64;
    let (a, b) = (f64::from(table(k)), f64::from(table(k + 1)));
    a + w * (b - a)
}

macro_rules! named {
    ($($name:ident => $f:ident),* $(,)?) => {
        /// The built-in rate functions, in the order of `rate-name` of the engine's WIT. The
        /// scene stores a built-in rate by its number ([`Named::id`]).
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        pub enum Named {
            $(
                #[doc = concat!("[`", stringify!($f), "`]")]
                $name,
            )*
        }

        impl Named {
            /// Every built-in rate, in order of [`Named::id`].
            pub const ALL: &'static [Named] = &[$(Named::$name),*];

            /// The function.
            pub fn function(self) -> fn(f64) -> f64 {
                match self {
                    $(Named::$name => $f,)*
                }
            }
        }
    };
}

named! {
    Linear => linear,
    Smooth => smooth,
    RushInto => rush_into,
    RushFrom => rush_from,
    SlowInto => slow_into,
    DoubleSmooth => double_smooth,
    ThereAndBack => there_and_back,
    ThereAndBackWithPause => there_and_back_with_pause,
    EaseInSine => ease_in_sine,
    EaseOutSine => ease_out_sine,
    EaseInOutSine => ease_in_out_sine,
    EaseInQuad => ease_in_quad,
    EaseOutQuad => ease_out_quad,
    EaseInOutQuad => ease_in_out_quad,
    EaseInCubic => ease_in_cubic,
    EaseOutCubic => ease_out_cubic,
    EaseInOutCubic => ease_in_out_cubic,
    EaseInQuart => ease_in_quart,
    EaseOutQuart => ease_out_quart,
    EaseInOutQuart => ease_in_out_quart,
    EaseInQuint => ease_in_quint,
    EaseOutQuint => ease_out_quint,
    EaseInOutQuint => ease_in_out_quint,
    EaseInExpo => ease_in_expo,
    EaseOutExpo => ease_out_expo,
    EaseInOutExpo => ease_in_out_expo,
    EaseInCirc => ease_in_circ,
    EaseOutCirc => ease_out_circ,
    EaseInOutCirc => ease_in_out_circ,
    EaseInBack => ease_in_back,
    EaseOutBack => ease_out_back,
    EaseInOutBack => ease_in_out_back,
    EaseInElastic => ease_in_elastic,
    EaseOutElastic => ease_out_elastic,
    EaseInOutElastic => ease_in_out_elastic,
    EaseInBounce => ease_in_bounce,
    EaseOutBounce => ease_out_bounce,
    EaseInOutBounce => ease_in_out_bounce,
}

impl Named {
    /// The number of the rate in the scene: its place in [`Named::ALL`].
    pub fn id(self) -> u32 {
        Named::ALL.iter().position(|n| *n == self).expect("in ALL") as u32
    }

    /// The rate of number `id` ([`Named::id`]).
    pub fn of(id: u32) -> Option<Named> {
        Named::ALL.get(id as usize).copied()
    }
}

fn sigmoid(x: f64) -> f64 {
    1.0 / (1.0 + (-x).exp())
}

/// Constant speed.
pub fn linear(t: f64) -> f64 {
    t
}

/// Manim's default: slow start and end (`smooth`, inflection 10).
pub fn smooth(t: f64) -> f64 {
    let inflection = 10.0;
    let error = sigmoid(-inflection / 2.0);
    ((sigmoid(inflection * (t - 0.5)) - error) / (1.0 - 2.0 * error)).clamp(0.0, 1.0)
}

/// Starts slow, ends fast.
pub fn rush_into(t: f64) -> f64 {
    2.0 * smooth(t / 2.0)
}

/// Starts fast, ends slow.
pub fn rush_from(t: f64) -> f64 {
    2.0 * smooth(t / 2.0 + 0.5) - 1.0
}

/// Decelerates into the end.
pub fn slow_into(t: f64) -> f64 {
    (1.0 - (1.0 - t) * (1.0 - t)).sqrt()
}

/// Two smooth halves.
pub fn double_smooth(t: f64) -> f64 {
    if t < 0.5 { 0.5 * smooth(2.0 * t) } else { 0.5 * (1.0 + smooth(2.0 * t - 1.0)) }
}

/// Goes to the end and back (`Indicate`).
pub fn there_and_back(t: f64) -> f64 {
    smooth(if t < 0.5 { 2.0 * t } else { 2.0 * (1.0 - t) })
}

/// Goes to the end, stays for the middle third, and comes back (`pause_ratio` 1/3).
pub fn there_and_back_with_pause(t: f64) -> f64 {
    let pause_ratio = 1.0 / 3.0;
    let a = 2.0 / (1.0 - pause_ratio);
    if t < 0.5 - pause_ratio / 2.0 {
        smooth(a * t)
    } else if t < 0.5 + pause_ratio / 2.0 {
        1.0
    } else {
        smooth(a - a * t)
    }
}

// --- the ease functions of easings.net, as in Manim --------------------------------------

/// `ease_in_sine`.
pub fn ease_in_sine(t: f64) -> f64 {
    1.0 - (t * PI / 2.0).cos()
}
/// `ease_out_sine`.
pub fn ease_out_sine(t: f64) -> f64 {
    (t * PI / 2.0).sin()
}
/// `ease_in_out_sine`.
pub fn ease_in_out_sine(t: f64) -> f64 {
    -((PI * t).cos() - 1.0) / 2.0
}
/// `ease_in_quad`.
pub fn ease_in_quad(t: f64) -> f64 {
    t * t
}
/// `ease_out_quad`.
pub fn ease_out_quad(t: f64) -> f64 {
    1.0 - (1.0 - t) * (1.0 - t)
}
/// `ease_in_out_quad`.
pub fn ease_in_out_quad(t: f64) -> f64 {
    if t < 0.5 { 2.0 * t * t } else { 1.0 - (-2.0 * t + 2.0).powi(2) / 2.0 }
}
/// `ease_in_cubic`.
pub fn ease_in_cubic(t: f64) -> f64 {
    t * t * t
}
/// `ease_out_cubic`.
pub fn ease_out_cubic(t: f64) -> f64 {
    1.0 - (1.0 - t).powi(3)
}
/// `ease_in_out_cubic`.
pub fn ease_in_out_cubic(t: f64) -> f64 {
    if t < 0.5 { 4.0 * t * t * t } else { 1.0 - (-2.0 * t + 2.0).powi(3) / 2.0 }
}
/// `ease_in_quart`.
pub fn ease_in_quart(t: f64) -> f64 {
    t.powi(4)
}
/// `ease_out_quart`.
pub fn ease_out_quart(t: f64) -> f64 {
    1.0 - (1.0 - t).powi(4)
}
/// `ease_in_out_quart`.
pub fn ease_in_out_quart(t: f64) -> f64 {
    if t < 0.5 { 8.0 * t.powi(4) } else { 1.0 - (-2.0 * t + 2.0).powi(4) / 2.0 }
}
/// `ease_in_quint`.
pub fn ease_in_quint(t: f64) -> f64 {
    t.powi(5)
}
/// `ease_out_quint`.
pub fn ease_out_quint(t: f64) -> f64 {
    1.0 - (1.0 - t).powi(5)
}
/// `ease_in_out_quint`.
pub fn ease_in_out_quint(t: f64) -> f64 {
    if t < 0.5 { 16.0 * t.powi(5) } else { 1.0 - (-2.0 * t + 2.0).powi(5) / 2.0 }
}
/// `ease_in_expo`.
pub fn ease_in_expo(t: f64) -> f64 {
    if t == 0.0 { 0.0 } else { 2f64.powf(10.0 * t - 10.0) }
}
/// `ease_out_expo`.
pub fn ease_out_expo(t: f64) -> f64 {
    if t == 1.0 { 1.0 } else { 1.0 - 2f64.powf(-10.0 * t) }
}
/// `ease_in_out_expo`.
pub fn ease_in_out_expo(t: f64) -> f64 {
    if t == 0.0 {
        0.0
    } else if t == 1.0 {
        1.0
    } else if t < 0.5 {
        2f64.powf(20.0 * t - 10.0) / 2.0
    } else {
        (2.0 - 2f64.powf(-20.0 * t + 10.0)) / 2.0
    }
}
/// `ease_in_circ`.
pub fn ease_in_circ(t: f64) -> f64 {
    1.0 - (1.0 - t * t).sqrt()
}
/// `ease_out_circ`.
pub fn ease_out_circ(t: f64) -> f64 {
    (1.0 - (t - 1.0).powi(2)).sqrt()
}
/// `ease_in_out_circ`.
pub fn ease_in_out_circ(t: f64) -> f64 {
    if t < 0.5 {
        (1.0 - (1.0 - (2.0 * t).powi(2)).sqrt()) / 2.0
    } else {
        ((1.0 - (-2.0 * t + 2.0).powi(2)).sqrt() + 1.0) / 2.0
    }
}
const C1: f64 = 1.70158;
/// `ease_in_back`.
pub fn ease_in_back(t: f64) -> f64 {
    let c3 = C1 + 1.0;
    c3 * t * t * t - C1 * t * t
}
/// `ease_out_back`.
pub fn ease_out_back(t: f64) -> f64 {
    let c3 = C1 + 1.0;
    1.0 + c3 * (t - 1.0).powi(3) + C1 * (t - 1.0).powi(2)
}
/// `ease_in_out_back`.
pub fn ease_in_out_back(t: f64) -> f64 {
    let c2 = C1 * 1.525;
    if t < 0.5 {
        (2.0 * t).powi(2) * ((c2 + 1.0) * 2.0 * t - c2) / 2.0
    } else {
        ((2.0 * t - 2.0).powi(2) * ((c2 + 1.0) * (t * 2.0 - 2.0) + c2) + 2.0) / 2.0
    }
}
/// `ease_in_elastic`.
pub fn ease_in_elastic(t: f64) -> f64 {
    let c4 = 2.0 * PI / 3.0;
    if t == 0.0 || t == 1.0 {
        t
    } else {
        -2f64.powf(10.0 * t - 10.0) * ((t * 10.0 - 10.75) * c4).sin()
    }
}
/// `ease_out_elastic`.
pub fn ease_out_elastic(t: f64) -> f64 {
    let c4 = 2.0 * PI / 3.0;
    if t == 0.0 || t == 1.0 {
        t
    } else {
        2f64.powf(-10.0 * t) * ((t * 10.0 - 0.75) * c4).sin() + 1.0
    }
}
/// `ease_in_out_elastic`.
pub fn ease_in_out_elastic(t: f64) -> f64 {
    let c5 = 2.0 * PI / 4.5;
    if t == 0.0 || t == 1.0 {
        t
    } else if t < 0.5 {
        -(2f64.powf(20.0 * t - 10.0) * ((20.0 * t - 11.125) * c5).sin()) / 2.0
    } else {
        2f64.powf(-20.0 * t + 10.0) * ((20.0 * t - 11.125) * c5).sin() / 2.0 + 1.0
    }
}
/// `ease_in_bounce`.
pub fn ease_in_bounce(t: f64) -> f64 {
    1.0 - ease_out_bounce(1.0 - t)
}
/// `ease_out_bounce`.
pub fn ease_out_bounce(t: f64) -> f64 {
    let (n1, d1) = (7.5625, 2.75);
    if t < 1.0 / d1 {
        n1 * t * t
    } else if t < 2.0 / d1 {
        n1 * (t - 1.5 / d1).powi(2) + 0.75
    } else if t < 2.5 / d1 {
        n1 * (t - 2.25 / d1).powi(2) + 0.9375
    } else {
        n1 * (t - 2.625 / d1).powi(2) + 0.984375
    }
}
/// `ease_in_out_bounce`.
pub fn ease_in_out_bounce(t: f64) -> f64 {
    if t < 0.5 {
        (1.0 - ease_out_bounce(1.0 - 2.0 * t)) / 2.0
    } else {
        (1.0 + ease_out_bounce(2.0 * t - 1.0)) / 2.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ends() {
        let eases: [fn(f64) -> f64; 30] = [
            ease_in_sine,
            ease_out_sine,
            ease_in_out_sine,
            ease_in_quad,
            ease_out_quad,
            ease_in_out_quad,
            ease_in_cubic,
            ease_out_cubic,
            ease_in_out_cubic,
            ease_in_quart,
            ease_out_quart,
            ease_in_out_quart,
            ease_in_quint,
            ease_out_quint,
            ease_in_out_quint,
            ease_in_expo,
            ease_out_expo,
            ease_in_out_expo,
            ease_in_circ,
            ease_out_circ,
            ease_in_out_circ,
            ease_in_back,
            ease_out_back,
            ease_in_out_back,
            ease_in_elastic,
            ease_out_elastic,
            ease_in_out_elastic,
            ease_in_bounce,
            ease_out_bounce,
            ease_in_out_bounce,
        ];
        let named: [fn(f64) -> f64; 6] =
            [linear, smooth, rush_into, rush_from, slow_into, double_smooth];
        for f in named.into_iter().chain(eases) {
            assert!(f(0.0).abs() < 1e-9 && (f(1.0) - 1.0).abs() < 1e-9);
        }
        let paused = there_and_back_with_pause;
        assert!(paused(0.0).abs() < 1e-9 && paused(1.0).abs() < 1e-9 && paused(0.5) == 1.0);
        assert!(there_and_back(1.0).abs() < 1e-9 && (there_and_back(0.5) - 1.0).abs() < 1e-9);
        assert!((smooth(0.5) - 0.5).abs() < 1e-9);
    }
}
