//! Rate functions, ported from Manim (`manim.utils.rate_functions`). Each maps the
//! animation's linear progress 0..=1 to its eased progress.

/// A rate function.
pub type Rate = fn(f64) -> f64;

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ends() {
        for f in [linear, smooth, rush_into, rush_from, slow_into, double_smooth] {
            assert!(f(0.0).abs() < 1e-9 && (f(1.0) - 1.0).abs() < 1e-9);
        }
        assert!(there_and_back(1.0).abs() < 1e-9 && (there_and_back(0.5) - 1.0).abs() < 1e-9);
        assert!((smooth(0.5) - 0.5).abs() < 1e-9);
    }
}
