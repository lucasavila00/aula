//! Writes the sounds of the sound bench (packages/web-tests/sound-bench) in the folder of the first argument: `tone` is 1 kHz
//! for 120 seconds, and `marks` is 1 kHz in the first 0.1 seconds of each second. Each one is a file of `f32` samples and a file
//! of pieces of 30,000 samples.

use aula_sound::flac;
use aula_timing::SAMPLE_RATE;

fn main() -> std::io::Result<()> {
    let folder = std::path::PathBuf::from(std::env::args().nth(1).expect("a folder"));
    let rate = SAMPLE_RATE as usize;
    let sine = |i: usize| (0.3 * (std::f64::consts::TAU * 1000.0 * i as f64 / SAMPLE_RATE).sin()) as f32;
    let write = |name: &str, samples: Vec<f32>| {
        let mut bytes = flac::header();
        for (i, piece) in samples.chunks(30_000).enumerate() {
            bytes.extend(flac::piece(piece, 30_000 * i as u64));
        }
        std::fs::write(folder.join(format!("{name}.mp4")), bytes)?;
        let samples: Vec<u8> = samples.iter().flat_map(|sample| sample.to_le_bytes()).collect();
        std::fs::write(folder.join(format!("{name}.f32")), samples)
    };
    write("tone", (0..120 * rate).map(sine).collect())?;
    write("marks", (0..120 * rate).map(|i| if i % rate < rate / 10 { sine(i % rate) } else { 0.0 }).collect())
}
