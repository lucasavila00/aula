//! Shared float kernels for the voice duration model (`aula-tts`) and the part-of-speech tagger
//! (`aula-g2p`).
//!
//! This crate is the only home of the dense matrix product, the voice layer norm, GELU, the
//! four-lane float type, and the little-endian `f32` load. `aula-tts` and `aula-g2p` call these
//! functions. Do not copy them back into either crate.
//!
//! `gemm` keeps the duration model's block-sum order: each K block sums from zero, then
//! C = S0, then C = Sj + C. Multiply and add stay separate `f32` operations, so every target
//! gives the same bits. The crate starts no thread, reads no files, and uses no `unsafe` code.

mod decode;
mod gelu;
mod gemm;
mod norm;
mod simd;

pub use decode::decode_f32_le;
pub use gelu::gelu;
pub use gemm::{STRIP, blocks, gemm, pack, packed_len, strides};
pub use norm::layer_norm_welford;
pub use simd::V4;
