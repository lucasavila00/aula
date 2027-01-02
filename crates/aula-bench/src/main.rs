//! The benchmark of the Rust engine: `cargo run --release -p aula-bench`, with `--fps <number>` for another frame rate.
//!
//! It runs one chapter (`workload.rs`) and reports, for each part of the work, the median time
//! of several runs and the allocations of one run: running the moves, recording the frames,
//! the scene, the sampler of every frame and the draw of frames at 1280×720. Then it reports the time and
//! the allocations of one step for a shape that code draws again (`alwaysRedraw`). See
//! `packages/dev-scripts/README.md` (Benchmarks).

use std::time::{Duration, Instant};

use aula_bench::workload;
use aula_kernels::allocations::{Allocations, Counting, measure};
use aula_scene::Behind;

#[global_allocator]
static ALLOCATOR: Counting = Counting;

/// The paragraphs of the chapter.
const PARAGRAPHS: usize = 12;

/// The runs of each part. The table has their median.
const RUNS: usize = 5;

/// The frame rate of the engine.
const FPS: f64 = aula_timing::FPS;

/// How many times more frames the chapter has than at the frame rate of the engine: `--fps <number>`.
fn stretch() -> f64 {
    match &std::env::args().skip(1).collect::<Vec<_>>()[..] {
        [] => 1.0,
        [flag, fps] if flag == "--fps" => fps.parse::<f64>().expect("a number") / FPS,
        other => panic!("unknown arguments {other:?}: use --fps <number>"),
    }
}

/// The median time of `runs` runs of `f`, and the allocations of the last one.
fn timed<T>(runs: usize, mut f: impl FnMut() -> T) -> (Duration, Allocations, T) {
    let mut times = Vec::new();
    let mut last = None;
    for _ in 0..runs {
        let start = Instant::now();
        let (out, used) = measure(&mut f);
        times.push(start.elapsed());
        last = Some((out, used));
    }
    times.sort();
    let (out, used) = last.expect("at least one run");
    (times[times.len() / 2], used, out)
}

fn row(part: &str, time: Duration, used: Allocations) {
    let mib = |b: usize| b as f64 / 1048576.0;
    println!(
        "| {part} | {:.1} | {} | {:.1} | {:.1} |",
        time.as_secs_f64() * 1000.0,
        used.count,
        mib(used.bytes),
        mib(used.peak)
    );
}

fn main() {
    let stretch = stretch();
    let (moves_time, moves_used, ()) = timed(RUNS, || workload::moves(PARAGRAPHS, stretch));
    let (both_time, both_used, recording) = timed(RUNS, || workload::recorded(PARAGRAPHS, stretch));
    let (scene_time, scene_used, scene) =
        timed(RUNS, || recording.scene([0.0, 0.0, 0.0]).to_bytes());
    let frames = recording.frames() as u32;
    let mut sampler = aula_scene::Sampler::new(scene.clone()).expect("a scene");
    sampler.frame(0.0, 0.0, Behind::World);
    let (sample_time, sample_used, ()) = timed(RUNS, || {
        for k in 1..frames {
            sampler.nth_frame(k, Behind::World);
        }
    });
    // The draw of every 10th frame at the size of a video.
    let no_picture = |name: &str| Err(format!("no picture {name}"));
    let mut player = aula_render::Player::load(scene.clone(), no_picture).expect("a scene");
    player.rgba(0, 1280, 720, None, Behind::World);
    let drawn: Vec<u32> = (1..frames).step_by(10).collect();
    let (draw_time, draw_used, ()) = timed(RUNS.min(3), || {
        for &k in &drawn {
            player.rgba(k, 1280, 720, None, Behind::World);
        }
    });
    println!("chapter of {PARAGRAPHS} paragraphs, {frames} frames, median of {RUNS} runs\n");
    println!("| Part | Time (ms) | Allocations | Allocated (MiB) | Peak (MiB) |");
    println!("| --- | ---: | ---: | ---: | ---: |");
    row("run the moves", moves_time, moves_used);
    row("run the moves and record the frames", both_time, both_used);
    row("make the scene and its bytes", scene_time, scene_used);
    row(&format!("sample frames 1 to {} (after frame 0)", frames - 1), sample_time, sample_used);
    row(&format!("draw {} frames at 1280×720 (after frame 0)", drawn.len()), draw_time, draw_used);
    let per = |t: Duration, n: usize| t.as_secs_f64() * 1000.0 / n.max(1) as f64;
    println!(
        "\nScene: {}. Sample: {:.3} ms a frame. Draw: {:.2} ms a frame.",
        aula_diagnostic::file_size(scene.len() as u64),
        per(sample_time, frames as usize - 1),
        per(draw_time, drawn.len())
    );
    println!(
        "\nA shape that code draws again on each step, more than the same chapter without it:\n"
    );
    println!(
        "| Shape | Steps | Time of a step (µs) | Allocations of a step | Allocated in a step (bytes) |"
    );
    println!("| --- | ---: | ---: | ---: | ---: |");
    let (without, without_used, _) = timed(RUNS, || workload::redraw(None));
    for (shape, draw) in workload::REDRAWS {
        let (time, used, steps) = timed(RUNS, || workload::redraw(Some(draw)));
        let per = |more: f64| more / steps as f64;
        println!(
            "| {shape} | {steps} | {:.2} | {:.1} | {:.0} |",
            per((time.as_secs_f64() - without.as_secs_f64()) * 1e6),
            per(used.count as f64 - without_used.count as f64),
            per(used.bytes as f64 - without_used.bytes as f64),
        );
    }
}
