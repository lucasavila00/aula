//! The float kernels that the narrator's model and the part-of-speech tagger share: the matrix
//! product and the other small operations that set the bits of their output.
//!
//! It is a separate crate so that these kernels have one home. aula must give the same bits on
//! every run and on every target, and two copies of a kernel would drift apart. `aula-voice-tts` and
//! `aula-voice-g2p` call this crate. Do not copy its functions back into either one.

mod arena;
mod decode;
mod gelu;
mod gemm;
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
