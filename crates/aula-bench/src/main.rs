//! The benchmark of the Rust engine: `cargo run --release -p aula-bench`.
//!
//! It runs one chapter (`workload.rs`) and reports, for each part of the work, the median time
//! of several runs and the allocations of one run: running the moves, recording the frames,
//! and the Lottie output. With `--weights`, it also times loading a narrator weight file.
//! See `docs/agents/development.md` (Benchmarks).

use std::time::{Duration, Instant};

use aula_bench::alloc::{self, Allocations, measure};
use aula_bench::workload;
use aula_tts::{Engine, Weights};

#[global_allocator]
static ALLOCATOR: alloc::Counting = alloc::Counting;

struct Args {
    paragraphs: usize,
    runs: usize,
    stretch: f64,
    out: Option<String>,
    weights: Option<String>,
}

fn args() -> Args {
    let mut a = Args { paragraphs: 12, runs: 5, stretch: 1.0, out: None, weights: None };
    let mut argv = std::env::args().skip(1);
    while let Some(flag) = argv.next() {
        let mut value = || argv.next().unwrap_or_else(|| panic!("{flag} needs a value"));
        match flag.as_str() {
            "--paragraphs" => a.paragraphs = value().parse().expect("a number"),
            "--runs" => a.runs = value().parse().expect("a number"),
            "--fps" => a.stretch = value().parse::<f64>().expect("a number") / FPS,
            "--out" => a.out = Some(value()),
            "--weights" => a.weights = Some(value()),
            other => {
                panic!("unknown flag {other}: use --paragraphs, --runs, --fps, --out or --weights")
            }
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
    if let Some(path) = &a.weights {
        let file = std::fs::read(path).unwrap_or_else(|e| panic!("read {path}: {e}"));
        let bytes = file.len();
        let mut reads = Vec::new();
        let mut models = Vec::new();
        let mut memory = 0usize;
        for _ in 0..runs {
            let started = Instant::now();
            let weights = Weights::read(&file).unwrap_or_else(|e| panic!("{}", e.message()));
            reads.push(started.elapsed());
            let started = Instant::now();
            let engine = Engine::from_weights(weights).unwrap_or_else(|e| panic!("{}", e.message()));
            models.push(started.elapsed());
            memory = engine.memory_bytes();
            drop(engine);
        }
        reads.sort();
        models.sort();
        let mib = |b: usize| b as f64 / 1048576.0;
        println!(
            "narrator load from {path} ({:.1} MiB file), median of {runs} runs\n",
            mib(bytes)
        );
        println!("| Part | Time (ms) |");
        println!("| --- | ---: |");
        println!("| Weights::read | {:.1} |", reads[reads.len() / 2].as_secs_f64() * 1000.0);
        println!("| Model::new | {:.1} |", models[models.len() / 2].as_secs_f64() * 1000.0);
        println!("\nEngine memory after load: {:.1} MiB\n", mib(memory));
    }
    let (moves_time, moves_used, ()) = timed(runs, || workload::moves(paragraphs, stretch));
    let (both_time, both_used, recording) = timed(runs, || workload::recorded(paragraphs, stretch));
    let (lottie_time, lottie_used, lottie) =
        timed(runs, || recording.lottie("bench", [0.0, 0.0, 0.0]));
    println!(
        "chapter of {paragraphs} paragraphs, {} frames, median of {runs} runs\n",
        recording.frames()
    );
    println!("| Part | Time (ms) | Allocations | Allocated (MiB) | Peak (MiB) |");
    println!("| --- | ---: | ---: | ---: | ---: |");
    row("run the moves", moves_time, moves_used);
    row("run the moves and record the frames", both_time, both_used);
    row("write the Lottie", lottie_time, lottie_used);
    println!(
        "\nLottie: {:.1} MiB, {} keyframes",
        lottie.len() as f64 / 1048576.0,
        lottie.matches("\"t\":").count()
    );
    if let Some(path) = a.out {
        std::fs::write(&path, &lottie).expect("write the Lottie file");
    }
}
