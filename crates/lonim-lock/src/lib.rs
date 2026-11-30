//! The process locks of lonim, as `flock`s on files (the same files as the Python
//! `locks` package used, so old and new tools exclude each other).
//!
//! - [`heavy`]: one heavy job on this host at a time (a narration or the frame renders
//!   of one command). It waits. `lonim-render lock heavy` holds it for the Node
//!   process, which shares it among its jobs. Lint, checks and tests take no lock.
//! - [`recipe`]: one narration or render of a recipe at a time, in this checkout. A
//!   second one fails at once.

use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::path::{Path, PathBuf};

/// The heavy lock file: `~/.cache/lonim/heavy.lock`.
pub fn heavy_path() -> PathBuf {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    home.join(".cache/lonim/heavy.lock")
}

/// The lock file of one recipe: `.cache/lonim/<slug>.lock` in the working directory.
pub fn recipe_path(slug: &str) -> PathBuf {
    Path::new(".cache/lonim").join(format!("{slug}.lock"))
}

fn open(path: &Path) -> io::Result<File> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    OpenOptions::new().create(true).append(true).open(path)
}

/// Holds the heavy lock until dropped.
pub struct Heavy(#[allow(dead_code)] File);

/// Holds the host's heavy lock, waiting while another process holds it (the wait is
/// printed on stderr).
pub fn heavy() -> Result<Heavy, String> {
    let path = heavy_path();
    let fail = |e: io::Error| format!("heavy lock {}: {e}", path.display());
    let file = open(&path).map_err(fail)?;
    match file.try_lock() {
        Ok(()) => {}
        Err(TryLockError::WouldBlock) => {
            eprintln!("Waiting for lock 'heavy': {}", path.display());
            file.lock().map_err(fail)?;
            eprintln!("Acquired lock 'heavy'");
        }
        Err(TryLockError::Error(e)) => return Err(fail(e)),
    }
    Ok(Heavy(file))
}

/// Holds the recipe lock until dropped.
pub struct RecipeLock(#[allow(dead_code)] File);

/// Holds the lock of recipe `slug`, or fails at once when another narration or render
/// of it runs.
pub fn recipe(slug: &str) -> Result<RecipeLock, String> {
    let path = recipe_path(slug);
    let file = open(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    match file.try_lock() {
        Ok(()) => Ok(RecipeLock(file)),
        Err(TryLockError::WouldBlock) => Err(format!(
            "Another narration or render of {slug} is running (lock 'lonim-render' is held by another process: {})",
            path.display()
        )),
        Err(TryLockError::Error(e)) => Err(format!("{}: {e}", path.display())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_second_recipe_lock_fails_at_once() {
        let slug = format!("lock-test-{}", std::process::id());
        let first = recipe(&slug).unwrap();
        let second = recipe(&slug).err().unwrap();
        assert!(second.starts_with(&format!("Another narration or render of {slug}")), "{second}");
        drop(first);
        recipe(&slug).unwrap();
        std::fs::remove_file(recipe_path(&slug)).ok();
    }
}
