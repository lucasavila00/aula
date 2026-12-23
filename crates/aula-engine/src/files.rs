//! The engine's synchronous `files` import (#1755): the small files it reads and writes itself
//! (kept cue times and the update check). The host gives the functions
//! from its file system; the browser gives errors. Big files stay in TypeScript.

use crate::bindings::aula::engine::files as host;

/// Reads `path`, or none when there is no such file.
pub(crate) fn read(path: &str) -> Result<Option<Vec<u8>>, String> {
    host::read(path)
}

/// Writes `bytes` to `path` atomically.
pub(crate) fn write_atomic(path: &str, bytes: &[u8]) -> Result<(), String> {
    host::write_atomic(path, bytes)
}
