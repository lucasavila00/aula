//! The one generator of random numbers of the videos: mulberry32, from a seed, so that each
//! run gives the same numbers.

/// The next state of the generator after `state`, and its number from 0 to 1 (below 1).
pub fn next(state: u32) -> (u32, f64) {
    let a = state.wrapping_add(0x6d2b_79f5);
    let mut t = (a ^ (a >> 15)).wrapping_mul(a | 1);
    t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
    (a, f64::from(t ^ (t >> 14)) / 4_294_967_296.0)
}

/// A generator from a seed: each call of [`Random::next`] gives the next number.
pub struct Random(u32);

impl Random {
    /// A generator that starts at `seed`.
    pub fn new(seed: u32) -> Self {
        Random(seed)
    }
    /// The state after the last number: a generator that starts there goes on.
    pub fn state(&self) -> u32 {
        self.0
    }
    /// The numbers from 0 to `count - 1` in a random order (Fisher-Yates, from the last one down).
    pub fn shuffled(&mut self, count: u32) -> Vec<u32> {
        let mut order: Vec<u32> = (0..count).collect();
        for i in (1..order.len()).rev() {
            order.swap(i, (self.next() * (i + 1) as f64) as usize);
        }
        order
    }
    /// The next number, from 0 to 1 (below 1).
    #[allow(clippy::should_implement_trait)]
    pub(crate) fn next(&mut self) -> f64 {
        let (state, x) = next(self.0);
        self.0 = state;
        x
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_numbers_of_seed_zero_are_mulberry32() {
        let mut r = Random::new(0);
        let xs: Vec<f64> = (0..3).map(|_| r.next()).collect();
        // The numbers of JavaScript's mulberry32 with seed 0.
        assert_eq!(xs, [0.26642920868471265, 0.0003297457005828619, 0.2232720274478197]);
    }
}
