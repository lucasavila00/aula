//! The jobs of `host.draw`: the frames of a scene, drawn by `aula-render` to PNG files, or to ffmpeg.

use std::io::{ErrorKind, Write};
use std::path::Path;
use std::process::Command;

use aula_render::{Player, embed_still, png, sheet};
use serde::Deserialize;

use crate::Files;
use crate::ffmpeg::{Ran, Stop};
use crate::host::{Failure, read};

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
    make_folder(files, &folder)?;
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

fn make_folder(files: &dyn Files, folder: &Path) -> Result<(), Failure> {
    files
        .make_folder(folder)
        .map_err(|error| Failure::of_file(&error, &format!("mkdir '{}'", folder.display())))
}

/// The video of one chapter (`HostClip` of packages/aula-cli/src/bare/host.ts).
#[derive(Debug, Deserialize)]
pub struct Clip {
    /// The path of the scene file.
    scene: String,
    /// The path of the video.
    out: String,
    /// The frame of the scene for each frame of the video.
    frames: Vec<u32>,
    width: u16,
    height: u16,
    captions: Vec<Caption>,
    /// The arguments of ffmpeg.
    ffmpeg: Vec<String>,
}

/// The caption of the frames `from..to` of the video, as draw commands.
#[derive(Debug, Deserialize)]
struct Caption {
    from: usize,
    to: usize,
    commands: Vec<u32>,
    geometry: Vec<u32>,
}

/// Draws the frames of `job`, each with its caption over it, and `ffmpeg` encodes them to the video: how
/// it ended. `None` when it is not on the PATH.
pub fn clip(
    files: &dyn Files,
    job: &Clip,
    mut ffmpeg: Command,
    stop: &Stop,
) -> Result<Option<Ran>, Failure> {
    let mut scene = Player::load(read(files, &job.scene)?)?;
    if let Some(folder) = Path::new(&job.out).parent() {
        make_folder(files, folder)?;
    }
    ffmpeg.args(&job.ffmpeg);
    stop.run(
        ffmpeg,
        Some(&mut |stdin| {
            for (k, frame) in job.frames.iter().enumerate() {
                stop.check()?;
                let over =
                    job.captions.iter().find(|caption| (caption.from..caption.to).contains(&k));
                let over =
                    over.map(|Caption { commands, geometry, .. }| (&**commands, &**geometry));
                let picture = scene.rgba(*frame, job.width, job.height, over);
                match stdin.write_all(picture) {
                    // ffmpeg stopped: its exit code and its message say why.
                    Err(error) if error.kind() == ErrorKind::BrokenPipe => break,
                    written => written.map_err(|error| Failure::of_file(&error, "write"))?,
                }
            }
            Ok(())
        }),
    )
}
