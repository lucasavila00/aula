//! Prints the start of the sound of a page as TypeScript: the header of the file and one second of silence. The build of
//! `@beff/aula-voice` (packages/aula-voice/scripts/build.ts) writes it as `src/generated/sound-start.ts`.

use aula_sound::flac;
use aula_timing::SAMPLE_RATE;

fn main() {
    let bytes = [flac::header(), flac::piece(&vec![0.0; SAMPLE_RATE as usize], 0)].concat();
    let hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    println!(
        "// Written by crates/aula-text-voice. Do not edit: `pnpm build:engine` replaces it.\n"
    );
    println!(
        "/** The header of a sound in FLAC and MP4, and its first second, which is silent: bytes in hexadecimal. */"
    );
    println!("export const SOUND_START =\n  \"{hex}\";");
}
