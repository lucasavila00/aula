//! Maps and sets of the serial numbers of nodes ([`aula_mobject::Mob::id`]). The recorder looks up each node that a
//! step writes, 240 steps a second. A serial number comes from the engine and not from other people's data, so one
//! multiplication is enough as its hash; the default hash of Rust takes much longer.

use std::collections::{HashMap, HashSet};
use std::hash::{BuildHasherDefault, Hasher};

/// A map from the serial number of a node.
pub(crate) type IdMap<V> = HashMap<usize, V, BuildHasherDefault<IdHasher>>;
/// A set of serial numbers of nodes.
pub(crate) type IdSet = HashSet<usize, BuildHasherDefault<IdHasher>>;

/// The hash of one serial number.
#[derive(Default)]
pub(crate) struct IdHasher(u64);

impl Hasher for IdHasher {
    fn finish(&self) -> u64 {
        self.0
    }

    fn write_usize(&mut self, id: usize) {
        // The golden ratio as a 64-bit fraction: numbers that follow each other go far apart in the high bits, and
        // the low bits stay different.
        self.0 = (id as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    }

    fn write(&mut self, _bytes: &[u8]) {
        unreachable!("the key is a serial number")
    }
}
