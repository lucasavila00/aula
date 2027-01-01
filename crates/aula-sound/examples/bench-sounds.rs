//! Prints the sounds of the sound bench (packages/web-tests/sound-bench), one on each line, as the hexadecimal bytes of a file of
//! pieces of 30,000 samples: 1 kHz for 120 seconds, and 1 kHz in the first 0.1 seconds of each of 120 seconds.

use aula_sound::flac;
use aula_timing::SAMPLE_RATE;

fn main() {
    let rate = SAMPLE_RATE as usize;
    let sine = |i: usize| {
        (0.3 * (std::f64::consts::TAU * 1000.0 * (i % rate) as f64 / SAMPLE_RATE).sin()) as f32
    };
    let print = |samples: Vec<f32>| {
        let pieces = samples
            .chunks(30_000)
            .enumerate()
            .map(|(i, piece)| flac::piece(piece, 30_000 * i as u64));
        let bytes = std::iter::once(flac::header()).chain(pieces).flatten();
        println!("{}", bytes.map(|byte| format!("{byte:02x}")).collect::<String>());
    };
    print((0..120 * rate).map(sine).collect());
    print((0..120 * rate).map(|i| if i % rate < rate / 10 { sine(i) } else { 0.0 }).collect());
}
