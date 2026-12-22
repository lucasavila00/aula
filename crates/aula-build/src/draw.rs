//! The jobs of `host.draw`: the frames of a scene, drawn by `aula-render` to PNG files.

use std::path::Path;

use aula_render::{Player, embed_still, png, sheet};
use serde::Deserialize;

use crate::Files;
use crate::host::{Failure, read};
use crate::jobs::Stop;

/// The pictures of one contact sheet (`Pictures` of packages/aula-cli/src/capabilities.ts).
#[derive(Debug, Deserialize)]
pub struct Pictures {
    /// The path of the scene file.
    scene: String,
    /// The folder of the pictures of the chapter.
    out: String,
    page: Sheet,
    /// Draw the guides of the safe area on each picture.
    guides: bool,
}

#[derive(Debug, Deserialize)]
struct Sheet {
    folder: String,
    file: String,
    cols: u32,
    rows: u32,
    tiles: Vec<Tile>,
}

#[derive(Debug, Deserialize)]
struct Tile {
    name: String,
    frame: u32,
    embed: Option<Embed>,
}

/// What a tile shows of a clip: its picture file, or a card with lines of text.
#[derive(Debug, Deserialize)]
struct Embed {
    picture: Option<String>,
    lines: Vec<String>,
}

/// Writes each picture of `job` as `<out>/<folder>/<name>.png`, and the sheet that tiles them: the path
/// of the sheet. An error of the drawing writes no file.
pub fn pictures(files: &dyn Files, job: &Pictures, stop: &Stop) -> Result<String, Failure> {
    let mut scene = Player::load(read(files, &job.scene)?)?;
    let Sheet { folder, file, cols, rows, tiles } = &job.page;
    let mut drawn = Vec::with_capacity(tiles.len());
    for Tile { name, frame, embed } in tiles {
        stop.check()?;
        let mut picture = scene.still(*frame, job.guides);
        if let Some(Embed { picture: file, lines }) = embed {
            let file = file.as_ref().map(|file| read(files, file)).transpose()?;
            let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
            picture = embed_still(&picture, file.as_deref(), &lines)?;
        }
        drawn.push((name.as_str(), picture));
    }

    let folder = Path::new(&job.out).join(folder);
    files
        .make_folder(&folder)
        .map_err(|error| Failure::of_file(&error, &format!("mkdir '{}'", folder.display())))?;
    let write = |name: &str, file: &[u8]| {
        let path = folder.join(name);
        let path = path.display().to_string();
        match files.write(Path::new(&path), file) {
            Ok(()) => Ok(path),
            Err(error) => Err(Failure::of_file(&error, &format!("open '{path}'"))),
        }
    };
    let tiles: Vec<_> = drawn.iter().map(|(name, picture)| (*name, picture)).collect();
    let sheet = sheet(&tiles, *cols, *rows)?;
    for (name, picture) in drawn {
        stop.check()?;
        write(&format!("{name}.png"), &png(picture))?;
    }
    write(file, &sheet)
}

/// The PNG file of the first frame of `scene`.
pub fn first_frame(scene: Vec<u8>) -> Result<Vec<u8>, Failure> {
    Ok(Player::load(scene)?.png(0))
}
