//! The frames of a scene, drawn by `aula-render` to PNG files, or to ffmpeg.

use std::io::{ErrorKind, Write};
use std::path::Path;
use std::process::Command;

use aula_check::export::{ExportCaption, ExportChapter, VideoFormat};
use aula_check::sheets::{Sheet, Tile, TileEmbed};
use aula_render::{Behind, ClipPicture, Player, png, sheet};

use crate::Files;
use crate::ffmpeg::{Ran, Stop};
use crate::host::Failure;

/// The file of a scene, and the file of each of its pictures by its name.
#[derive(Default)]
pub struct Scene {
    pub bytes: Vec<u8>,
    pub pictures: Vec<(String, Vec<u8>)>,
}

impl Scene {
    /// The scene of a step whose bytes are `bytes`, with pictures that have the names `names`: none when the step gave no
    /// bytes.
    pub fn of(bytes: Vec<Vec<u8>>, names: Vec<String>) -> Option<Self> {
        let mut bytes = bytes.into_iter();
        let scene = bytes.next()?;
        Some(Self { bytes: scene, pictures: names.into_iter().zip(bytes).collect() })
    }

    fn player(&self) -> Result<Player, Failure> {
        Player::load(self.bytes.clone(), |name| {
            let found = self.pictures.iter().find(|(picture, _)| picture == name);
            found
                .map(|(_, bytes)| bytes.clone())
                .ok_or_else(|| Failure::from(format!("the scene has no picture {name}")))
        })
    }

    /// The number of its frames.
    pub fn frames(&self) -> Result<usize, Failure> {
        let scene = aula_scene::SceneView::new(&self.bytes).map_err(Failure::from)?;
        Ok((scene.seconds() * aula_stage::chapter::FPS).round() as usize)
    }

    /// The PNG file of its first frame.
    pub fn first_frame(&self) -> Result<Vec<u8>, Failure> {
        Ok(self.player()?.png(0))
    }

    /// The PNG file of its first frame for a list of videos, 960 × 540 pixels. The box of a video in a list is 240 pixels
    /// wide. The picture is 4 times as wide, or 2 times on a screen with 2 pixels for each point. With a width that is not
    /// a multiple, the browser mixes a different part of a thin line into each pixel, and the line looks dotted.
    pub fn list_picture(&self) -> Result<Vec<u8>, Failure> {
        Ok(self.player()?.sized_png(0, 960, 540))
    }
}

/// The memory of [`pictures`]: at most 16 pictures, and the sheet.
pub const PICTURES_MEMORY: u64 = 76 << 20;

/// The pictures of one contact sheet of a chapter.
pub struct Pictures<'a> {
    pub scene: &'a Scene,
    /// The folder of the pictures of the chapter.
    pub out: &'a str,
    pub page: &'a Sheet,
    /// Draw the dashed guide of the safe area on each picture.
    pub guides: bool,
}

/// Writes each picture of `pictures` as `<out>/<folder>/<name>.png`, and the sheet that tiles them at the size
/// that it gives. `file_of` gives the bytes of the picture of a clip. An error of the
/// drawing writes no file.
pub fn pictures(
    files: &dyn Files,
    pictures: Pictures<'_>,
    file_of: impl Fn(&str) -> Result<Vec<u8>, Failure>,
    stop: impl Fn() -> Result<(), Failure>,
) -> Result<(), Failure> {
    let mut scene = pictures.scene.player()?;
    let Sheet { folder, file, cols, rows, width, height, tiles } = pictures.page;
    let mut drawn = Vec::with_capacity(tiles.len());
    for Tile { name, frame, embed } in tiles {
        stop()?;
        let picture = match embed {
            None => scene.still(*frame, pictures.guides, None)?,
            Some(TileEmbed::Picture(file)) => {
                let clip = ClipPicture::Picture(&file_of(file)?);
                scene.still(*frame, pictures.guides, Some(&clip))?
            }
            Some(TileEmbed::Card(lines)) => {
                let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
                scene.still(*frame, pictures.guides, Some(&ClipPicture::Card(&lines)))?
            }
        };
        drawn.push((name, picture));
    }

    let folder = Path::new(pictures.out).join(folder);
    make_folder(files, &folder)?;
    let tiles: Vec<_> = drawn.iter().map(|(name, picture)| (name.as_str(), picture)).collect();
    let sheet = sheet(&tiles, (*cols, *rows), (*width, *height))?;
    for (name, picture) in drawn {
        stop()?;
        write(files, &folder.join(format!("{name}.png")), &png(picture))?;
    }
    write(files, &folder.join(file), &sheet)?;
    Ok(())
}

/// Writes the file `path`, and gives its path.
pub fn write(files: &dyn Files, path: &Path, bytes: &[u8]) -> Result<String, Failure> {
    let name = path.display().to_string();
    match files.write(path, bytes) {
        Ok(()) => Ok(name),
        Err(error) => Err(Failure::of_file(&error, &format!("write {name}"))),
    }
}

pub fn make_folder(files: &dyn Files, folder: &Path) -> Result<(), Failure> {
    files
        .make_folder(folder)
        .map_err(|error| Failure::of_file(&error, &format!("make the folder {}", folder.display())))
}

/// Starts ffmpeg.
pub struct Encoder<'a> {
    /// It has its arguments.
    pub ffmpeg: &'a mut Command,
    pub stop: &'a Stop,
}

/// The memory of [`clip`], with its ffmpeg. It holds a fixed number of whole frames: those of x264 (`superfast`, `animation`,
/// one thread), and those that wait in the queues of ffmpeg, because aula draws faster than x264 encodes. From its
/// version 7, ffmpeg has room for 44 frames in all. The length and the frames of a second change almost nothing.
pub fn clip_memory(VideoFormat { width, height, .. }: VideoFormat, clips: usize) -> u64 {
    let pixels = u64::from(width) * u64::from(height);
    (32 << 20) + 204 * pixels + clips as u64 * (CLIP_MEMORY + 28 * pixels)
}

/// The memory of the decoder of a clip of 3840 × 2160 pixels: 20 MB, and 13 pictures of 12 MB. ffmpeg opens all the clips of a
/// chapter at its start, and holds the pictures of each one until it has the first picture of all of them. The decoder needs 3
/// packets for its first picture, and then 10 more are on their way: 8 in its queue, one before it and one in it. How many of
/// them it decodes before the filters take a picture depends on the timing of the threads. No option of ffmpeg makes this
/// queue shorter: from its version 7, it does not use `-thread_queue_size` for an input.
const CLIP_MEMORY: u64 = 176 << 20;

/// Draws the frames of `chapter`, each with its caption over it and transparent where a clip shows, at `width` × `height` pixels. `encoder` encodes them to the
/// video: how it ended. `None` when it is not on the PATH. It calls `drew` after each frame, with the number of the frames.
pub fn clip(
    scene: &Scene,
    chapter: &ExportChapter,
    (width, height): (u16, u16),
    Encoder { ffmpeg, stop }: Encoder<'_>,
    drew: &dyn Fn(usize),
) -> Result<Option<Ran>, Failure> {
    let mut scene = scene.player()?;
    stop.run(
        ffmpeg,
        Some(&mut |stdin| {
            for (k, frame) in chapter.frames.iter().enumerate() {
                stop.check()?;
                let over =
                    chapter.captions.iter().find(|caption| (caption.from..caption.to).contains(&k));
                let over =
                    over.map(|ExportCaption { commands, geometry, .. }| (&**commands, &**geometry));
                let in_clip = chapter
                    .clips
                    .iter()
                    .any(|clip| (clip.from as usize..clip.to as usize).contains(&k));
                let behind = if in_clip { Behind::Clip } else { Behind::World };
                let picture = scene.rgba(*frame, width, height, over, behind);
                match stdin.write_all(picture) {
                    // ffmpeg stopped: its exit code and its message say why.
                    Err(error) if error.kind() == ErrorKind::BrokenPipe => break,
                    written => {
                        written.map_err(|error| Failure::of_file(&error, "write to ffmpeg"))?
                    }
                }
                drew(k + 1);
            }
            Ok(())
        }),
    )
}
