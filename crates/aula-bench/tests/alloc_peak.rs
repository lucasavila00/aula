//! Allocation peak checks for the counting allocator (#616).
//!
//! This is a separate Cargo test target with `harness = false`, so it always runs as one
//! process with one thread: peak measurements are safe by construction. Put new peak asserts
//! here (call them from `main`), never in the parallel unit-test suite.

use aula_kernels::allocations::{Counting, measure};
use aula_scene::Behind;

#[global_allocator]
static ALLOCATOR: Counting = Counting;

fn measure_counts_what_the_code_allocates() {
    let (v, used) = measure(|| vec![7u8; 4096]);
    assert_eq!(v.len(), 4096);
    assert!(used.count >= 1);
    assert!(used.bytes >= 4096);
    assert!(used.peak >= 4096);
}

/// The sampler sizes its buffers when it loads a scene: after the first frame, no frame of the
/// workload chapter allocates (#826).
fn the_sampler_does_not_allocate_after_the_first_frame() {
    let recording = aula_bench::workload::recorded(2, 1.0);
    let mut sampler = aula_scene::Sampler::new(recording.scene([0.0; 3]).to_bytes()).unwrap();
    let frames = recording.frames() as u32;
    sampler.frame(0.0, 0.0, Behind::World);
    let ((), used) = measure(|| {
        for k in 1..frames {
            sampler.nth_frame(k, Behind::World);
        }
    });
    assert_eq!(used.count, 0, "{frames} frames allocated {} times", used.count);
}

/// The renderer of the scene of `recording`, which has no picture.
fn player_of(recording: &aula_scene::Recording) -> aula_render::Player {
    let no_picture = |name: &str| Err(format!("no picture {name}"));
    aula_render::Player::load(recording.scene([0.0; 3]).to_bytes(), no_picture).unwrap()
}

/// The draw keeps the chords and the stroke outlines of the paths that are keys of the scene: a
/// frame drawn again, and the frames of a hold or of a move of the transform, allocate nothing
/// in aula's code after the first frame (#826). vello_cpu 0.5 makes its own fine and depth
/// buffers on each render (a TODO in its `single_threaded.rs`), so each frame may allocate what
/// the render of an empty frame allocates, and no more. (An outline between two keys is new on
/// each frame: its stroke outline allocates.)
fn the_draw_does_not_allocate_after_the_first_frame() {
    use aula_mobject::Color;
    use aula_mobject::shapes::{circle, rectangle};
    use aula_mobject::text::text;
    let label = text("a label that moves", 30.0, Color::hex("#FFFFFF")).expect("the house font");
    let shapes = [
        label.clone(),
        rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 0.5).set_stroke(
            Color::hex("#EBB24C"),
            4.0,
            1.0,
        ),
        circle(1.0).set_stroke(Color::hex("#00FF00"), 4.0, 1.0).shift([3.0, 0.0]),
    ];
    let mut recording = aula_scene::Recording::default();
    for _ in 0..30 {
        label.shift([0.05, 0.0]);
        recording.frame(&shapes);
    }
    let mut player = player_of(&recording);
    player.rgba(0, 1280, 720, None, Behind::World);
    let ((), used) = measure(|| {
        for k in 1..30 {
            player.rgba(k, 1280, 720, None, Behind::World);
        }
        player.rgba(29, 1280, 720, None, Behind::World);
    });
    let mut empty = player_of(&aula_scene::Recording::default());
    empty.rgba(0, 1280, 720, None, Behind::World);
    let ((), render) = measure(|| {
        empty.rgba(0, 1280, 720, None, Behind::World);
    });
    println!(
        "vello_cpu's own allocations for each render: {} ({} bytes)",
        render.count, render.bytes
    );
    assert_eq!(
        used.count,
        30 * render.count,
        "the draw of 30 frames allocated {} times",
        used.count
    );
}

fn main() {
    measure_counts_what_the_code_allocates();
    println!("test measure_counts_what_the_code_allocates ... ok");
    the_sampler_does_not_allocate_after_the_first_frame();
    println!("test the_sampler_does_not_allocate_after_the_first_frame ... ok");
    the_draw_does_not_allocate_after_the_first_frame();
    println!("test the_draw_does_not_allocate_after_the_first_frame ... ok");
}
