//! The jobs of the renderer of the `aula` program, as the commands give them, and how ffmpeg ended. The
//! types are here and not in `aula-runtime`, which draws: `pnpm install` makes the TypeScript of this
//! crate, and `aula-runtime` has V8.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The pictures of one contact sheet of a chapter (`preview-plan` of the engine).
#[derive(Debug, Deserialize, TS)]
pub struct Pictures {
    /// The path of the scene file. The files of its pictures are in the same folder: the name of each
    /// one is its SHA-256 in lowercase hexadecimal.
    pub scene: String,
    /// The folder of the pictures of the chapter.
    pub out: String,
    /// The sheet.
    pub page: Sheet,
    /// Draw the dashed guide of the safe area on each picture (the default of `preview`).
    pub guides: bool,
}

/// A contact sheet.
#[derive(Debug, Deserialize, TS)]
pub struct Sheet {
    /// Its folder, in the folder of the pictures.
    pub folder: String,
    /// The name of its file.
    pub file: String,
    /// How many tiles a row has.
    pub cols: u32,
    /// How many rows it has.
    pub rows: u32,
    /// The width of each tile on the sheet, in pixels, at most the width of the frame.
    pub width: u32,
    /// The height of each tile on the sheet, in pixels, at most the height of the frame.
    pub height: u32,
    /// Its tiles.
    pub tiles: Vec<Tile>,
}

/// One picture of a contact sheet.
#[derive(Debug, Deserialize, TS)]
pub struct Tile {
    /// The name of its file, with no extension.
    pub name: String,
    /// The frame of the scene.
    pub frame: u32,
    /// The clip that it shows, if any.
    #[ts(optional = nullable)]
    pub embed: Option<Embed>,
}

/// What a tile shows of a clip: its picture file, or a card with lines of text.
#[derive(Debug, Deserialize, TS)]
pub struct Embed {
    /// The path of the picture.
    #[ts(optional = nullable)]
    pub picture: Option<String>,
    /// The lines of the card.
    pub lines: Vec<String>,
}

/// The video of one chapter of `aula export`.
#[derive(Debug, Deserialize, TS)]
pub struct Clip {
    /// The path of the scene file, with its pictures in the same folder, as in [`Pictures`].
    pub scene: String,
    /// The path of the video.
    pub out: String,
    /// The frame of the scene for each frame of the video.
    pub frames: Vec<u32>,
    /// The width of the video, in pixels.
    pub width: u16,
    /// The height of the video, in pixels.
    pub height: u16,
    /// The captions to draw over the frames.
    pub captions: Vec<Caption>,
    /// The arguments of ffmpeg, which reads the frames from its stdin.
    pub ffmpeg: Vec<String>,
}

/// The caption of the frames `from..to` of the video, as draw commands (`overlay` of the engine).
#[derive(Debug, Deserialize, TS)]
pub struct Caption {
    /// Its first frame.
    pub from: usize,
    /// The frame after its last one.
    pub to: usize,
    /// The draw commands.
    pub commands: Vec<u32>,
    /// Their geometry.
    pub geometry: Vec<u32>,
}

/// How ffmpeg ended.
#[derive(Debug, Serialize, TS)]
pub struct Ran {
    /// Its exit code: none after a signal.
    pub code: Option<i32>,
    /// The signal that ended it.
    pub signal: Option<&'static str>,
    /// Its output.
    pub stdout: String,
    /// Its error output.
    pub stderr: String,
}
