//! The spoken blocks of a Markdown script, as `narrate.py` reads them (the same
//! Markdown rules), for timing estimates. The narration itself runs in Python
//! (`packages/lonim/narration/narrate.py`, run with `uv run`), started by the Node CLI.

pub mod blocks;

pub use blocks::{Block, InlineMath, Readings, blocks, readings};
