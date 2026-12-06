//! Shared float kernels for the voice duration model (`aula-tts`) and the part-of-speech tagger
//! (`aula-g2p`).
//!
//! This crate is the only home of the dense matrix product, the voice layer norm, GELU, the
//! four-lane float type, and the little-endian `f32` load. `aula-tts` and `aula-g2p` call these
//! functions. Do not copy them back into either crate.
//!
//! `gemm` keeps two add orders. The duration model sums each K block from zero, then
//! C = S0, then C = Sj + C. The tagger can use that order, or four partial sums
//! (s0 + s1) + (s2 + s3). Multiply and add stay separate `f32` operations, so every target
//! gives the same bits. The crate starts no thread and reads no files. The only `unsafe`
//! code is the bump allocator in `arena` (the `Allocator` trait requires it).

mod arena;
mod decode;
mod gelu;
mod gemm;
mod gemm_shapes;
mod norm;
mod simd;

pub use arena::Arena;
pub use decode::decode_f32_le;
pub use gelu::gelu;
pub use gemm::{
    GemmScratch, STRIP, SumOrder, blocks, fill_blocks, gemm, pack, packed_len, strides,
};
pub use norm::{layer_norm_two_pass, layer_norm_welford};
pub use simd::V4;
