//! `lonim-render`: the native tool the Node lonim runs.
//!
//! ```text
//! lonim-render video <lottie.json> <out.mp4> <fps> [<from-frame> <to-frame>]
//!     stdout: {"frames": N, "raster": seconds, "encode": seconds}
//! lonim-render png <lottie.json> <frame> <out.png>
//! lonim-render sheet <cols> <rows> <out-folder> <png>...
//!     stdout: one written sheet path per line
//! lonim-render lock heavy
//! lonim-render lock project <slug>
//!     stdout: "locked" once held; holds the lock until stdin closes
//! ```
//!
//! Errors: one line on stderr, exit 1.

mod encode;
mod player;
mod sheet;

use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use player::Player;

const USAGE: &str = "usage: lonim-render video <lottie.json> <out.mp4> <fps> [<from-frame> <to-frame>] | png <lottie.json> <frame> <out.png> | sheet <cols> <rows> <out-folder> <png>... | lock heavy | lock project <slug>";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    if let Err(e) = run(&args) {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

fn number<T: std::str::FromStr>(what: &str, text: &str) -> Result<T, String> {
    text.parse().map_err(|_| format!("{what} must be a number, not {text:?}"))
}

fn player(lottie: &str) -> Result<Player, String> {
    let json = std::fs::read(lottie).map_err(|e| format!("{lottie}: {e}"))?;
    Player::parse(&json).map_err(|e| format!("{lottie}: {e}"))
}

fn run(args: &[&str]) -> Result<(), String> {
    match args {
        ["video", lottie, out, fps, range @ ..] => {
            let mut player = player(lottie)?;
            let (from, to) = match range {
                [] => (0, player.frames()),
                [from, to] => (number("from-frame", from)?, number("to-frame", to)?),
                _ => return Err(USAGE.into()),
            };
            let (frames, raster, encode) =
                player.video(Path::new(out), number("fps", fps)?, from, to)?;
            println!(
                "{{\"frames\": {frames}, \"raster\": {:.3}, \"encode\": {:.3}}}",
                raster.as_secs_f64(),
                encode.as_secs_f64()
            );
            Ok(())
        }
        ["png", lottie, frame, out] => {
            let png = player(lottie)?.png(number("frame", frame)?)?;
            if let Some(parent) = Path::new(out).parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("{}: {e}", parent.display()))?;
            }
            std::fs::write(out, png).map_err(|e| format!("{out}: {e}"))
        }
        ["sheet", cols, rows, folder, pngs @ ..] if !pngs.is_empty() => {
            let pngs: Vec<PathBuf> = pngs.iter().map(PathBuf::from).collect();
            let sheets = sheet::tile(
                &pngs,
                Path::new(folder),
                number("cols", cols)?,
                number("rows", rows)?,
            )?;
            for path in sheets {
                println!("{}", path.display());
            }
            Ok(())
        }
        ["lock", "heavy"] => {
            let _held = lonim_lock::heavy()?;
            hold()
        }
        ["lock", "project", slug] => {
            let _held = lonim_lock::project(slug)?;
            hold()
        }
        _ => Err(USAGE.into()),
    }
}

/// Says "locked" and holds until stdin closes (the parent released the lock or exited).
fn hold() -> Result<(), String> {
    let mut stdout = std::io::stdout();
    writeln!(stdout, "locked").and_then(|()| stdout.flush()).map_err(|e| e.to_string())?;
    let mut sink = [0u8; 64];
    let mut stdin = std::io::stdin();
    while stdin.read(&mut sink).map_err(|e| e.to_string())? > 0 {}
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `examples/two-columns` chapter 1 as Lottie (18 s at 15 fps).
    const TWO_COLUMNS: &[u8] = include_bytes!("../fixtures/two-columns.json");

    #[test]
    fn two_columns_draws_the_same_pixels_twice() {
        let mut player = Player::parse(TWO_COLUMNS).unwrap();
        assert_eq!(player.frames(), 270);
        let last = (player.frames() - 1) as f64;
        let rgba = player.frame(last).to_vec();
        let at = |x: usize, y: usize| &rgba[(y * 854 + x) * 4..(y * 854 + x) * 4 + 3];
        assert_eq!(at(5, 5), &[0x0F, 0x13, 0x18], "background");
        assert_ne!(at(427 - 105, 330), &[0x0F, 0x13, 0x18], "the loans block is drawn");
        let again = Player::parse(TWO_COLUMNS).unwrap().frame(last).to_vec();
        assert!(rgba == again, "the same frame drawn twice differs");
    }
}
