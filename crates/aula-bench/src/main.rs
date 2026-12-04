//! The benchmark of the Rust engine: `cargo run --release -p aula-bench`.
//!
//! It runs one chapter (`workload.rs`) and reports, for each part of the work, the median time
//! of several runs and the allocations of one run: running the moves, recording the frames,
//! and the Lottie output. See `docs/agents/development.md` (Benchmarks).

mod alloc;
mod workload;

use std::time::{Duration, Instant};

use alloc::{Allocations, measure};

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
const FPS: f64 = aula_engine::chapter::FPS;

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
    let (tree_time, tree_used, tree) = timed(runs, || recording.lottie("bench", [0.0, 0.0, 0.0]));
    let (write_time, write_used, lottie) =
        timed(runs, || serde_json::to_string(&tree).expect("Lottie JSON"));
    println!(
        "chapter of {paragraphs} paragraphs, {} frames, median of {runs} runs\n",
        recording.frames()
    );
    println!("| Part | Time (ms) | Allocations | Allocated (MiB) | Peak (MiB) |");
    println!("| --- | ---: | ---: | ---: | ---: |");
    row("run the moves", moves_time, moves_used);
    row("run the moves and record the frames", both_time, both_used);
    row("build the Lottie tree", tree_time, tree_used);
    row("write the Lottie string", write_time, write_used);
    println!(
        "\nLottie: {:.1} MiB, {} keyframes",
        lottie.len() as f64 / 1048576.0,
        lottie.matches("\"t\":").count()
    );
    if let Some(path) = a.out {
        std::fs::write(&path, &lottie).expect("write the Lottie file");
    }
}
