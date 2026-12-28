//! The benchmark of the Rust engine: `cargo run --release -p aula-bench`.
//!
//! It runs one chapter (`workload.rs`) and reports, for each part of the work, the median time
//! of several runs and the allocations of one run: running the moves, recording the frames,
//! the scene, the sampler of every frame and the draw of frames at 1280×720. Then it reports the time and
//! the allocations of one step for a shape that code draws again (`alwaysRedraw`). See
//! `packages/dev-scripts/README.md` (Benchmarks).

use std::time::{Duration, Instant};

use aula_bench::alloc::{self, Allocations, measure};
use aula_bench::workload;
use aula_render::Behind;

#[global_allocator]
static ALLOCATOR: alloc::Counting = alloc::Counting;

struct Args {
    paragraphs: usize,
    runs: usize,
    stretch: f64,
    out: Option<String>,
}

fn args() -> Args {
    let mut a = Args { paragraphs: 12, runs: 5, stretch: 1.0, out: None };
    let mut argv = std::env::args().skip(1);
    while let Some(flag) = argv.next() {
        let mut value = || argv.next().unwrap_or_else(|| panic!("{flag} needs a value"));
        match flag.as_str() {
            "--paragraphs" => a.paragraphs = value().parse().expect("a number"),
            "--runs" => a.runs = value().parse().expect("a number"),
            "--fps" => a.stretch = value().parse::<f64>().expect("a number") / FPS,
            "--out" => a.out = Some(value()),
            other => panic!("unknown flag {other}: use --paragraphs, --runs, --fps or --out"),
        }
    }
    a
}

/// The frame rate of the engine.
const FPS: f64 = aula_stage::chapter::FPS;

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
    let a = args();
    let (paragraphs, stretch, runs) = (a.paragraphs, a.stretch, a.runs);
    let (moves_time, moves_used, ()) = timed(runs, || workload::moves(paragraphs, stretch));
    let (both_time, both_used, recording) = timed(runs, || workload::recorded(paragraphs, stretch));
    let (scene_time, scene_used, scene) =
        timed(runs, || recording.scene([0.0, 0.0, 0.0]).to_bytes());
    let frames = recording.frames() as u32;
    let mut sampler = aula_scene::Sampler::new(scene.clone()).expect("a scene");
    sampler.frame(0.0, 0.0, Behind::World);
    let (sample_time, sample_used, ()) = timed(runs, || {
        for k in 1..frames {
            sampler.frame(f64::from(k) / FPS, f64::from(k) / FPS, Behind::World);
        }
    });
    // The draw of every 10th frame at the size of a video.
    let mut player = aula_render::Player::of(&recording.scene([0.0, 0.0, 0.0])).expect("a scene");
    player.rgba(0, 1280, 720, None, Behind::World);
    let drawn: Vec<u32> = (1..frames).step_by(10).collect();
    let (draw_time, draw_used, ()) = timed(runs.min(3), || {
        for &k in &drawn {
            player.rgba(k, 1280, 720, None, Behind::World);
        }
    });
    println!("chapter of {paragraphs} paragraphs, {frames} frames, median of {runs} runs\n");
    println!("| Part | Time (ms) | Allocations | Allocated (MiB) | Peak (MiB) |");
    println!("| --- | ---: | ---: | ---: | ---: |");
    row("run the moves", moves_time, moves_used);
    row("run the moves and record the frames", both_time, both_used);
    row("make the scene and its bytes", scene_time, scene_used);
    row(&format!("sample frames 1 to {} (after frame 0)", frames - 1), sample_time, sample_used);
    row(&format!("draw {} frames at 1280×720 (after frame 0)", drawn.len()), draw_time, draw_used);
    let per = |t: Duration, n: usize| t.as_secs_f64() * 1000.0 / n.max(1) as f64;
    println!(
        "\nScene: {:.2} MiB. Sample: {:.3} ms a frame. Draw: {:.2} ms a frame.",
        scene.len() as f64 / 1048576.0,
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
    let (without, without_used, _) = timed(runs, || workload::redraw(None));
    for (shape, draw) in workload::REDRAWS {
        let (time, used, steps) = timed(runs, || workload::redraw(Some(draw)));
        let per = |more: f64| more / steps as f64;
        println!(
            "| {shape} | {steps} | {:.2} | {:.1} | {:.0} |",
            per((time.as_secs_f64() - without.as_secs_f64()) * 1e6),
            per(used.count as f64 - without_used.count as f64),
            per(used.bytes as f64 - without_used.bytes as f64),
        );
    }
    if let Some(path) = a.out {
        std::fs::write(&path, &scene).expect("write the scene file");
    }
}
