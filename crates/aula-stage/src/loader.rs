//! What a player loads of a video, and what it keeps: a window of the video around its position.
//!
//! The video has a list of parts. A [`Part`] is a file, or some bytes of a file, with its place in the video. The
//! [`Loader`] knows nothing else of it. The final sound of a prebuilt voice uses it ([`crate::saved`]).
//!
//! - The player loads each part from its position to [`AHEAD`] seconds after it, also over the end of a file.
//! - A [`Request`] is a run of parts of one file that follow each other, of at most [`REQUEST`] bytes. Its answer comes in
//!   pieces, and a part is there with its last byte: a player does not wait for the end of the answer.
//! - At most [`REQUESTS`] requests are in work. The part at the position is first, then the parts in the order of the
//!   video. A request in work that has none of the first missing parts stops: after a seek, it is of the old place.
//! - The parts from [`BEHIND`] seconds before the position stay, so a short seek back asks for nothing. The other parts
//!   go.

use std::collections::BTreeMap;

/// The seconds of the video after the position that the player loads.
pub const AHEAD: f64 = 60.0;
/// The seconds of the video before the position that the player keeps.
pub const BEHIND: f64 = 60.0;
/// The most bytes of a request with more than one part: 10 seconds of a final sound.
pub const REQUEST: u32 = 480_000;
/// The most requests in work.
const REQUESTS: usize = 2;
/// The seconds after [`AHEAD`] that the player keeps: a request can have parts there, up to its length.
const MORE: f64 = 10.0;

/// A file, or a part of it, with its place in the video.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Part {
    /// The index of the file.
    pub file: u32,
    /// Its first byte in the file.
    pub first: u32,
    /// The byte after its last one.
    pub after: u32,
    /// The second of the video where it starts.
    pub start: f64,
    /// The second of the video where it ends.
    pub end: f64,
}

/// A request for the bytes of `file` from `first` to `last`, as the header `Range` has them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Request {
    /// The number of the request: a new one for each.
    pub id: u32,
    /// The index of the file.
    pub file: u32,
    /// The first byte.
    pub first: u32,
    /// The last byte.
    pub last: u32,
}

/// What changes in the requests in work.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Plan {
    /// The ids of the requests to stop.
    pub stop: Vec<u32>,
    /// The new requests.
    pub start: Vec<Request>,
}

/// A request in work.
#[derive(Clone, Debug)]
struct Work {
    id: u32,
    /// The next part that comes, and the part after the last one.
    next: usize,
    after: usize,
    /// The bytes of the next part that are there.
    bytes: Vec<u8>,
}

/// The parts of a video, and those that are loaded.
#[derive(Clone, Debug)]
pub struct Loader {
    parts: Vec<Part>,
    loaded: BTreeMap<usize, Vec<u8>>,
    work: Vec<Work>,
    id: u32,
}

impl Loader {
    /// The loader of `parts`: in the order of the files, and the parts of a file in the order of their bytes.
    pub fn new(parts: Vec<Part>) -> Loader {
        Loader { parts, loaded: BTreeMap::new(), work: Vec::new(), id: 0 }
    }

    /// Drops the parts that are far from video second `at`.
    pub fn place(&mut self, at: f64) {
        let parts = &self.parts;
        self.loaded.retain(|&index, _| {
            parts[index].end > at - BEHIND && parts[index].start < at + AHEAD + MORE
        });
    }

    /// The requests to stop and to start, for a player at video second `at` that needs the parts of `from` to `to`.
    pub fn plan(&mut self, at: f64, (from, to): (f64, f64)) -> Plan {
        let mut missing = self.missing(from, to);
        let here = |part: &Part| part.start <= at && at < part.end;
        // Where two files meet, the one that starts there is first.
        let first = missing.iter().copied().rfind(|&index| here(&self.parts[index]));
        missing.sort_by(|&a, &b| {
            let key = |index| (Some(index) != first, self.parts[index].start);
            let ((far, start), (other, next)) = (key(a), key(b));
            far.cmp(&other).then(start.total_cmp(&next))
        });
        let mut kept: Vec<Work> = Vec::new();
        let mut plan = Plan::default();
        for index in missing {
            let has = |work: &Work| (work.next..work.after).contains(&index);
            if kept.iter().any(has) {
                continue;
            }
            if kept.len() == REQUESTS {
                break;
            }
            if let Some(at) = self.work.iter().position(has) {
                kept.push(self.work.swap_remove(at));
                continue;
            }
            let Part { file, first, .. } = self.parts[index];
            let mut after = index + 1;
            while let Some(part) = self.parts.get(after)
                && part.file == file
                && part.after - first <= REQUEST
                && !self.loaded.contains_key(&after)
                && !kept
                    .iter()
                    .chain(&self.work)
                    .any(|work| (work.next..work.after).contains(&after))
            {
                after += 1;
            }
            self.id += 1;
            let last = self.parts[after - 1].after - 1;
            plan.start.push(Request { id: self.id, file, first, last });
            kept.push(Work { id: self.id, next: index, after, bytes: Vec::new() });
        }
        plan.stop = self.work.iter().map(|work| work.id).collect();
        self.work = kept;
        plan
    }

    /// Takes the next bytes of the answer of request `id`. The bytes of a request that stopped are dropped. An error when the
    /// answer has more bytes than the request.
    pub fn put(&mut self, id: u32, mut bytes: &[u8]) -> Result<(), String> {
        let Some(at) = self.work.iter().position(|work| work.id == id) else { return Ok(()) };
        let work = &mut self.work[at];
        while !bytes.is_empty() {
            if work.next == work.after {
                return Err(format!("the answer has {} bytes too many", bytes.len()));
            }
            let Part { first, after, .. } = self.parts[work.next];
            let left = (after - first) as usize - work.bytes.len();
            let (own, rest) = bytes.split_at(left.min(bytes.len()));
            work.bytes.extend_from_slice(own);
            bytes = rest;
            if own.len() == left {
                self.loaded.insert(work.next, std::mem::take(&mut work.bytes));
                work.next += 1;
            }
        }
        if work.next == work.after {
            self.work.remove(at);
        }
        Ok(())
    }

    /// True while a request is in work.
    pub fn working(&self) -> bool {
        !self.work.is_empty()
    }

    /// True when each part of `from` to `to` is loaded.
    pub fn has(&self, from: f64, to: f64) -> bool {
        self.missing(from, to).is_empty()
    }

    /// The loaded parts with their bytes.
    pub fn loaded(&self) -> impl Iterator<Item = (&Part, &[u8])> {
        self.loaded.iter().map(|(&index, bytes)| (&self.parts[index], bytes.as_slice()))
    }

    /// The parts with a place in `from` to `to` that are not loaded.
    fn missing(&self, from: f64, to: f64) -> Vec<usize> {
        let parts = self.parts.iter().enumerate();
        let parts = parts.filter(|(_, part)| part.end > from && part.start < to);
        parts.map(|(index, _)| index).filter(|index| !self.loaded.contains_key(index)).collect()
    }
}
