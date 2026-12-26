//! The float kernels that the narrator's model and the neural G2P share: the
//! matrix product, the transformer stack and the other small operations that set the bits of their
//! output. It also has the readers of their weight files: safetensors, half floats, int8 and JSON.
//! The filters of audio are here too: the narrator's model and the music (`aula-stage`) have the same ones.
//!
//! It is a separate crate so that these kernels have one home: two copies of a kernel would drift apart. The large
//! kernels have two forms of one body. The portable form gives the same bits on every target, and WebAssembly has only
//! this one. The wide form is for a CPU with AVX2 and FMA, or with NEON: it is faster and its last bits are other ones,
//! so the speech of the `aula` program is near that of a page, not equal
//! (`packages/tts-tests/test/native.test.ts` has the limits). `aula-voice-tts`,
//! `aula-voice-g2p` and `aula-stage` call this crate. Do not copy its functions back into one of them.

mod arena;
mod biquad;
mod cpu;
mod decode;
mod exp;
mod gelu;
mod gemm;
pub mod json;
mod norm;
pub mod safetensors;
mod simd;
pub mod transformer;

pub use arena::Arena;
pub use biquad::{Biquad, Filter, Shape, decibels};
pub use cpu::{is_wide, portable};
pub use decode::{decode_f16_le, decode_f32_le, decode_i8};
pub use exp::exp;
pub use gelu::gelu;
pub use gemm::{GemmScratch, STRIP, blocks, fill_blocks, gemm, pack, packed_len, strides};
pub use norm::layer_norm_welford;
pub use simd::V4;
