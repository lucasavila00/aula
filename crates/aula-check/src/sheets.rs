//! The contact sheets of `aula preview`: its pictures, and the sheets that tile them.

use aula_diagnostic::Diagnostic;
use aula_timing::{Clock, EmbedKind, FPS};
use serde::Deserialize;
use ts_rs::TS;

/// What the drawing of a chapter gives to a preview. The bytes of its scene and those of `pictures` are next to it. After an
/// error it has only the findings.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct PreviewDrawn {
    /// The findings.
    #[ts(type = "Array<Diagnostic>")]
    pub diagnostics: Vec<Diagnostic>,
    /// The timeline.
    #[ts(optional = nullable)]
    pub timeline: Option<PreviewTimeline>,
    /// The name of each picture of the scene.
    pub pictures: Vec<String>,
}

/// The part of the timeline of a drawn chapter that a preview reads.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct PreviewTimeline {
    /// The frames of its scene.
    pub frames: u32,
    /// The width of its frame, in pixels.
    pub width: u32,
    /// The height of its frame, in pixels.
    pub height: u32,
    /// Its stills, in the order of their frames.
    pub stills: Vec<PreviewStill>,
    /// Its paragraphs, in order.
    pub paragraphs: Vec<PreviewParagraph>,
}

/// One still of a chapter.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct PreviewStill {
    /// Its name.
    pub name: String,
    /// The paragraph that it shows (1 is the first one), or 0 for the heading.
    pub cue: u32,
    /// The note of its move or its clip.
    pub note: String,
    /// The frame of the scene.
    pub frame: u32,
    /// The clip that it shows.
    #[ts(optional = nullable)]
    pub embed: Option<PreviewEmbed>,
}

/// The clip of a still.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct PreviewEmbed {
    /// Its file, as written.
    pub path: String,
    /// The picture of a sound.
    #[ts(optional = nullable)]
    pub image: Option<String>,
    /// Its kind.
    #[ts(type = "\"sound\" | \"video\"")]
    pub kind: EmbedKind,
    /// Its length (`2.0 s`).
    pub length: String,
}

/// One paragraph of a chapter.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct PreviewParagraph {
    /// Its frames: the first one, and the one after its last.
    pub window: (u32, u32),
}

/// A contact sheet. A sheet has only the columns and rows that its tiles fill.
#[derive(Clone, Debug)]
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
#[derive(Clone, Debug)]
pub struct Tile {
    /// The name of its file, with no extension.
    pub name: String,
    /// The frame of the scene.
    pub frame: u32,
    /// The clip that it shows, if any.
    pub embed: Option<TileEmbed>,
}

/// What a tile shows of a clip, in place of the world.
#[derive(Clone, Debug, PartialEq)]
pub enum TileEmbed {
    /// A picture file, as written.
    Picture(String),
    /// A card with these lines.
    Card(Vec<String>),
}

/// The size of a picture on a sheet of `motion/`, in pixels: a full sheet is 1920×1080. Claude makes
/// an image with a side above 2576 pixels smaller before the model sees it.
const MOTION: (u32, u32) = (480, 270);

/// The motion stills of the scene frames `from..to` of a chapter: one each half second, at the
/// first frame of that half second, with its second.
fn motion_frames(from: i64, to: i64) -> Vec<(i64, f64)> {
    let clock = Clock { rate: 2.0, fps: FPS };
    (0..)
        .map(|k| (clock.frame(k), clock.seconds(k)))
        .skip_while(|&(f, _)| f < from)
        .take_while(|&(f, _)| f < to)
        .collect()
}

/// The sheets of a chapter, or of its paragraph `paragraph` (1 is the first one): `stills/`, the still of each move and
/// `embed`, at most 3 by 3 on one sheet, and `motion/`, a still each half second, at most 4 by 4. A still has the size of the
/// frame on its sheet, and a picture of `motion/` is smaller. A folder with no tiles has no sheet.
#[must_use]
pub fn preview_sheets(timeline: &PreviewTimeline, paragraph: Option<u32>) -> Vec<Sheet> {
    let (from, to) = match paragraph {
        Some(cue) => timeline.paragraphs[cue as usize - 1].window,
        None => (0, timeline.frames),
    };
    let stills = timeline
        .stills
        .iter()
        .filter(|s| paragraph.is_none_or(|cue| s.cue == cue))
        .map(|s| Tile { name: s.name.clone(), frame: s.frame, embed: tile_embed(s) })
        .collect();
    let motion = motion_frames(i64::from(from), i64::from(to))
        .into_iter()
        .map(|(frame, seconds)| Tile {
            name: format!("t{seconds:05.1}s"),
            frame: frame as u32,
            embed: None,
        })
        .collect();
    let still = (timeline.width, timeline.height);
    [sheets("stills", (3, 3), still, stills), sheets("motion", (4, 4), MOTION, motion)].concat()
}

/// The line of `aula preview` for the chapter folder `folder` and its `sheets`, with a range for more than one sheet:
/// `<folder>: stills/sheet-00..02.png, motion/sheet-00..10.png`.
#[must_use]
pub fn sheets_line(folder: &str, sheets: &[Sheet]) -> String {
    let entries: Vec<_> = sheets
        .chunk_by(|a, b| a.folder == b.folder)
        .map(|own| {
            let range =
                if own.len() == 1 { String::new() } else { format!("..{:02}", own.len() - 1) };
            format!("{}/sheet-00{range}.png", own[0].folder)
        })
        .collect();
    format!("{folder}: {}", entries.join(", "))
}

/// The sheets of folder `folder`: each `max_cols × max_rows` tiles, in order, make one sheet, with
/// only the columns and rows that its tiles fill. Each tile has `width × height` pixels. A folder
/// with no tiles has no sheet.
fn sheets(
    folder: &str,
    (max_cols, max_rows): (u32, u32),
    (width, height): (u32, u32),
    tiles: Vec<Tile>,
) -> Vec<Sheet> {
    tiles
        .chunks((max_cols * max_rows) as usize)
        .enumerate()
        .map(|(page, tiles)| Sheet {
            folder: folder.into(),
            file: format!("sheet-{page:02}.png"),
            cols: max_cols.min(tiles.len() as u32),
            rows: (tiles.len() as u32).div_ceil(max_cols),
            width,
            height,
            tiles: tiles.to_vec(),
        })
        .collect()
}

/// What the still of an `embed` item shows of its clip: a sound shows its image, and nothing when it
/// has none; a video shows a card with its note, its file and its length.
fn tile_embed(still: &PreviewStill) -> Option<TileEmbed> {
    let clip = still.embed.as_ref()?;
    Some(match clip.kind {
        EmbedKind::Sound => TileEmbed::Picture(clip.image.clone()?),
        EmbedKind::Video => TileEmbed::Card(vec![
            still.note.strip_prefix("embed: ").unwrap_or(&still.note).to_string(),
            format!("{} · {}", clip.path, clip.length),
        ]),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tiles(prefix: &str, count: u32) -> Vec<Tile> {
        (0..count)
            .map(|k| Tile { name: format!("{prefix}{k}"), frame: k * 30, embed: None })
            .collect()
    }

    #[test]
    fn the_tiles_of_a_folder_fill_its_sheets_in_order() {
        let pages = [
            sheets("stills", (3, 3), (854, 480), tiles("L", 10)),
            sheets("motion", (4, 4), MOTION, tiles("t", 16)),
        ]
        .concat();
        let got: Vec<_> = pages
            .iter()
            .map(|p| (p.folder.as_str(), p.file.as_str(), p.tiles.len(), p.cols, p.rows))
            .collect();
        assert_eq!(
            got,
            [
                ("stills", "sheet-00.png", 9, 3, 3),
                ("stills", "sheet-01.png", 1, 1, 1),
                ("motion", "sheet-00.png", 16, 4, 4)
            ]
        );
        let line = "/out/a: stills/sheet-00..01.png, motion/sheet-00.png";
        assert_eq!(sheets_line("/out/a", &pages), line);
        let names: Vec<_> =
            pages[..2].iter().flat_map(|p| p.tiles.iter().map(|t| t.name.clone())).collect();
        assert_eq!(names, tiles("L", 10).into_iter().map(|t| t.name).collect::<Vec<_>>());
    }

    #[test]
    fn a_folder_with_no_tiles_has_no_sheet_and_sheets_have_two_digits() {
        assert!(sheets("stills", (3, 3), (854, 480), vec![]).is_empty());
        let files: Vec<_> =
            sheets("motion", (1, 1), MOTION, tiles("t", 12)).into_iter().map(|p| p.file).collect();
        assert_eq!(files[8..12], ["sheet-08.png", "sheet-09.png", "sheet-10.png", "sheet-11.png"]);
    }

    fn still(name: &str, cue: u32, frame: u32, embed: Option<PreviewEmbed>) -> PreviewStill {
        PreviewStill { name: name.into(), cue, note: "embed: the demo plays".into(), frame, embed }
    }

    #[test]
    fn a_paragraph_has_its_stills_and_the_motion_of_its_window() {
        let video = PreviewEmbed {
            path: "clips/demo.mp4".into(),
            image: None,
            kind: EmbedKind::Video,
            length: "2.0 s".into(),
        };
        let t = PreviewTimeline {
            frames: 200,
            width: 854,
            height: 480,
            stills: vec![still("L0005", 1, 50, None), still("E0009", 2, 130, Some(video))],
            paragraphs: [(0, 100), (100, 200)].map(|window| PreviewParagraph { window }).to_vec(),
        };
        let sheets = preview_sheets(&t, Some(2));
        assert_eq!(sheets[0].tiles.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(), ["E0009"]);
        assert_eq!(
            sheets[0].tiles[0].embed,
            Some(TileEmbed::Card(vec!["the demo plays".into(), "clips/demo.mp4 · 2.0 s".into()]))
        );
        let motion: Vec<_> = sheets[1].tiles.iter().map(|t| (t.name.as_str(), t.frame)).collect();
        assert_eq!(motion, [("t002.0s", 120), ("t002.5s", 150), ("t003.0s", 180)]);
        // The whole chapter: every still, and the motion from frame 0.
        let all = preview_sheets(&t, None);
        assert_eq!(all[0].tiles.len(), 2);
        assert_eq!(all[1].tiles[0].name, "t000.0s");
    }
}
