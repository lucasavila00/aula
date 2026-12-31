//! `frame <scene> <width> <height> <frame>...`: draws frames of a scene file as `aula export` does, with
//! its pictures from the same folder (each one has its SHA-256 as its name), and writes their RGBA pixels to stdout, one after the other. The golden frames and the Manim parity
//! test use it.

use std::io::Write as _;
use std::path::Path;

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [scene, width, height, frames @ ..] = args.as_slice() else {
        return Err("give <scene> <width> <height> <frame>...".into());
    };
    let size = |text: &str| text.parse::<u16>().map_err(|e| format!("{text}: {e}"));
    let (width, height) = (size(width)?, size(height)?);
    let read = |path: &Path| std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()));
    let scene = Path::new(scene);
    let bytes = read(scene)?;
    let count = aula_scene::SceneView::new(&bytes)?.frames();
    let mut player = aula_render::Player::load(bytes, |name| read(&scene.with_file_name(name)))?;
    let mut out = std::io::stdout().lock();
    for frame in frames {
        let frame: u32 = frame.parse().map_err(|e| format!("{frame}: {e}"))?;
        if frame as usize >= count {
            return Err(format!("the scene has no frame {frame}"));
        }
        out.write_all(player.rgba(frame, width, height, None, aula_scene::Behind::World))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
