//! The JSON files of the builds that the server keeps in its memory.
//!
//! A player asks for about 40 files of a video, and for each one the server must know that it is a file of that video. The
//! name of a file is the hash of its bytes, so an entry is never old.

use std::sync::{Arc, Mutex, PoisonError};

use lru::LruCache;

/// The most bytes of the files. The file that nobody asked for since the longest time goes first.
const MOST: usize = 64_000_000;

/// The files, by their keys in the bucket.
pub struct Memory(Mutex<Kept>);

struct Kept {
    files: LruCache<String, Arc<str>>,
    bytes: usize,
}

impl Default for Memory {
    fn default() -> Self {
        Self(Mutex::new(Kept { files: LruCache::unbounded(), bytes: 0 }))
    }
}

impl Memory {
    /// The file `key`, when it is here.
    pub fn get(&self, key: &str) -> Option<Arc<str>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).files.get(key).cloned()
    }

    /// Keeps the file `key`.
    pub fn keep(&self, key: String, file: Arc<str>) {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        kept.bytes += file.len();
        // Two requests can read the same file at the same time.
        let mut gone = kept.files.put(key, file);
        loop {
            kept.bytes -= gone.map_or(0, |file| file.len());
            if kept.bytes <= MOST {
                return;
            }
            gone = kept.files.pop_lru().map(|(_, file)| file);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_file_that_nobody_asks_for_goes_first() {
        let memory = Memory::default();
        let file: Arc<str> = "a".repeat(MOST / 2).into();
        for key in ["one", "two", "two"] {
            memory.keep(key.to_owned(), file.clone());
        }
        assert!(memory.get("one").is_some());
        memory.keep("three".to_owned(), "a".into());
        let here = ["one", "two", "three"].map(|key| memory.get(key).is_some());
        assert_eq!(here, [true, false, true]);
    }
}
