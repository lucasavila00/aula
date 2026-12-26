//! The float kernels that the narrator's model and the neural G2P share: the
//! matrix product, the transformer stack and the other small operations that set the bits of their
//! output. It also has the readers of their weight files: safetensors, half floats, int8 and JSON.
//! The filters of audio are here too: the narrator's model and the music (`aula-stage`) have the same ones.
//!
//! It is a separate crate so that these kernels have one home. aula must give the same bits on
//! every run and on every target, and two copies of a kernel would drift apart. `aula-voice-tts`,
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
