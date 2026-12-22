//! `frame <scene> <width> <height> <frame>...`: draws frames of a scene file as `aula export` does, and
//! writes their RGBA pixels to stdout, one after the other. The golden frames and the Manim parity
//! test use it.

use std::io::Write as _;

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [scene, width, height, frames @ ..] = args.as_slice() else {
        return Err("give <scene> <width> <height> <frame>...".into());
    };
    let size = |text: &str| text.parse::<u16>().map_err(|e| format!("{text}: {e}"));
    let (width, height) = (size(width)?, size(height)?);
    let bytes = std::fs::read(scene).map_err(|e| format!("{scene}: {e}"))?;
    let mut player = aula_render::Player::load(bytes)?;
    let mut out = std::io::stdout().lock();
    for frame in frames {
        let frame: u32 = frame.parse().map_err(|e| format!("{frame}: {e}"))?;
        if frame as usize >= player.frames() {
            return Err(format!("the scene has no frame {frame}"));
        }
        out.write_all(player.rgba(frame, width, height, None)).map_err(|e| e.to_string())?;
    }
    Ok(())
}
