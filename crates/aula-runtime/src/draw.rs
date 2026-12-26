//! The jobs of `host.draw`: the frames of a scene, drawn by `aula-render` to PNG files, or to ffmpeg.

use std::io::{ErrorKind, Write};
use std::path::Path;
use std::process::Command;

use aula_render::{Player, embed_still, png, sheet};
use aula_site::render::{Caption, Clip, Embed, Pictures, Ran, Sheet, Tile};

use crate::Files;
use crate::ffmpeg::Stop;
use crate::host::{Failure, read};

/// Writes each picture of `job` as `<out>/<folder>/<name>.png`, and the sheet that tiles them at the size
/// that it gives: the path of the sheet. An error of the drawing writes no file.
pub fn pictures(files: &dyn Files, job: &Pictures, stop: &Stop) -> Result<String, Failure> {
    let mut scene = load(files, &job.scene)?;
    let Sheet { folder, file, cols, rows, width, height, tiles } = &job.page;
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
    let sheet = sheet(&tiles, (*cols, *rows), (*width, *height))?;
    for (name, picture) in drawn {
        stop.check()?;
        write(&format!("{name}.png"), &png(picture))?;
    }
    write(file, &sheet)
}

/// The PNG file of the first frame of the scene file `scene`.
pub fn first_frame(files: &dyn Files, scene: &str) -> Result<Vec<u8>, Failure> {
    Ok(load(files, scene)?.png(0))
}

/// The player of the scene file `scene`. The files of its pictures are in the same folder.
fn load(files: &dyn Files, scene: &str) -> Result<Player, Failure> {
    let folder = Path::new(scene).parent().unwrap_or(Path::new(""));
    Player::load(read(files, scene)?, |name| read(files, &folder.join(name).display().to_string()))
}

fn make_folder(files: &dyn Files, folder: &Path) -> Result<(), Failure> {
    files
        .make_folder(folder)
        .map_err(|error| Failure::of_file(&error, &format!("mkdir '{}'", folder.display())))
}

/// Draws the frames of `job`, each with its caption over it, and `ffmpeg` encodes them to the video: how
/// it ended. `None` when it is not on the PATH.
pub fn clip(
    files: &dyn Files,
    job: &Clip,
    mut ffmpeg: Command,
    stop: &Stop,
) -> Result<Option<Ran>, Failure> {
    let mut scene = load(files, &job.scene)?;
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
