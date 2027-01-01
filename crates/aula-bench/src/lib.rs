//! # What it is
//!
//! The benchmark of the Rust engine. It runs one fixed chapter through the engine, the scene, the sampler and the draw, and
//! measures the time and the allocations of each part, so that a change that makes the engine slower, or makes it allocate more,
//! shows as a number.
//!
//! It is a separate crate because aula does not ship it: the allocator that counts and the fixed chapter would be in the `aula` program.
//!
//! # What it refuses
//!
//! - **A second chapter.** Two results compare only when they come from the same chapter. A chapter that shows one slow case is in
//!   the stress bench of `packages/dev-scripts`.
//! - **A benchmark of a command.** It looks right here, but it needs the finished program and its V8.
//!
//! # What it exports
//!
//! It has two programs, and the module `workload`, the fixed chapter, for them and for the test of the peak memory. Only
//! for tests, with the feature `test-support`: the program `frame`.
//!
//! | Program | What it does | Who starts it |
//! | --- | --- | --- |
//! | `aula-bench` | It prints a table of the time and the allocations of each part. With `--fps <number>`, the chapter has the frames of that frame rate. | The workflow `bench.yml`, and a person |
//! | `frame <scene> <width> <height> <frame>...` | It draws frames of a scene file, and writes their pixels to stdout. | The tests of the golden frames and of the Manim parity, with the feature `test-support` |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Measure a whole command, or the page | `packages/dev-scripts` |
//! | Count the allocations | `aula-kernels` |
//! | Draw a frame | `aula-render` |

pub mod workload;
