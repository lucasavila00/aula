//! # What it is
//!
//! A library of fast loops on slices of float32 numbers, for small models and for sound: the matrix product and the
//! transformer of a model, and the filters of audio. It also reads the file of a model (safetensors). It is as the kernels of
//! ONNX Runtime, with no graph and no session.
//!
//! It is one crate because two models and the music use it. The page loads one of the models with no other, and the text
//! tool of aula-voice (another repository) builds the other one with no music. Two copies of a loop would give two sounds.
//!
//! # What it refuses
//!
//! - **The name of a tensor, and a layer that only one model has.** The block of the language model of the voice looks right
//!   here, because it is attention too. But only the voice has it, so `aula-voice-tts` has it.
//! - **A thread, a file and a clock.** The caller gives the slices, and the bytes of a file.
//!
//! Its API has no phoneme, no token, no voice and no note.
//!
//! # What it exports
//!
//! | Concept | Why it is here | The same in |
//! | --- | --- | --- |
//! | `gemm`, with `pack`, `GemmScratch`, `strides` and `fill_blocks` | The matrix product with a packed weight. The caller of `gemm` gives the blocks of the sum, because their sizes decide the last bits | `MlasGemm` of ONNX Runtime |
//! | `transformer`: `linear`, `depthwise`, `attend`, `rotary_table`, `stack`, `Shape`, `StackWork` | The layers and the transformer stack that the two models have. The sizes of `attend` are parameters, and the stack has 192 channels and 4 heads: the two models have no other one | |
//! | `gelu`, `exp`, `layer_norm_welford`, `layer_norm_eps` | The other loops of a layer | The kernels of ONNX Runtime |
//! | `Biquad`, `Filter`, `Shape`, `decibels` | The filters of audio, for the voice and for the music | `BiquadFilterNode` of Web Audio |
//! | `safetensors` | The reader of a model file, and `Tensor::engine_layout`, which turns each matrix from the layout of PyTorch into that of `gemm` | The crate `safetensors` |
//! | `decode_f32_le`, `decode_f16_le`, `decode_i8` | The number formats of a file as float32 | |
//! | `Arena` | One block of memory for all the buffers of a call | `bumpalo` |
//! | `is_wide`, `wide!` | A loop of the caller in the wide form too | |
//!
//! With the feature `test-support`, `allocations` counts the allocations of a program, and `portable` runs a test with the
//! portable form. No program that aula ships has this feature.
//!
//! ## The two forms of a loop
//!
//! The large loops have two forms of one body. The portable form gives the same bits on every target, and WebAssembly has only
//! this one. The wide form is for a CPU with AVX2 and FMA, or with NEON: it is faster, and its last bits are other ones. So the
//! speech of the `aula` program is near that of a page, not equal (`packages/aula-cli/test/voice/native.test.ts` has the
//! limits).
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Know which tensor is which part of a model | `aula-voice-tts` and `aula-voice-g2p` |
//! | Mix the music with the voice | `aula-sound` |
//! | Give the output of ONNX Runtime bit for bit in the wide form | Nobody: only the portable form has its order of operations |

#[cfg(feature = "test-support")]
pub mod allocations;
mod arena;
mod biquad;
mod cpu;
mod decode;
mod exp;
mod gelu;
mod gemm;
mod norm;
pub mod safetensors;
mod simd;
pub mod transformer;

pub use arena::Arena;
pub use biquad::{Biquad, Filter, Shape, decibels};
pub use cpu::is_wide;
#[cfg(any(test, feature = "test-support"))]
pub use cpu::portable;
pub use decode::{decode_f16_le, decode_f32_le, decode_i8};
pub use exp::exp;
pub use gelu::gelu;
pub use gemm::{GemmScratch, fill_blocks, gemm, pack, strides};
use gemm::{STRIP, packed_len};
pub use norm::{layer_norm_eps, layer_norm_welford};
use simd::V4;
