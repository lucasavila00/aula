//! The contact sheets of `aula preview`.

use aula_stage::timeline::motion_frames;

use crate::bindings::aula::engine::types::EmbedKind;
use crate::bindings::exports::aula::engine::engine::{
    DrawnTimeline, Sheet, Still, Tile, TileEmbed,
};

/// The size of a picture on a sheet of `motion/`, in pixels: a full sheet is 1920×1080. Claude makes
/// an image with a side above 2576 pixels smaller before the model sees it.
const MOTION: (u32, u32) = (480, 270);

/// The sheets of a chapter or of one of its paragraphs (`preview-plan`).
pub(crate) fn preview_plan(timeline: DrawnTimeline, paragraph: Option<u32>) -> Vec<Sheet> {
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

/// What the still of an `embed` item draws: a sound shows its image (or the picture that
/// stays); a video shows a card with its note, its file and its length.
fn tile_embed(still: &Still) -> Option<TileEmbed> {
    let clip = still.embed.as_ref()?;
    Some(match clip.kind {
        EmbedKind::Sound => TileEmbed { picture: clip.image.clone(), lines: vec![] },
        EmbedKind::Video => TileEmbed {
            picture: None,
            lines: vec![
                still.note.strip_prefix("embed: ").unwrap_or(&still.note).to_string(),
                format!("{} · {}", clip.path, clip.length),
            ],
        },
    })
}

/// The path of the thumbnail picture of `aula preview` in `out` (`preview-thumbnail-file`).
pub(crate) fn preview_thumbnail_file(out: &str) -> String {
    format!("{}/thumbnail.png", out.trim_end_matches('/'))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bindings::exports::aula::engine::engine::{Narration, ParagraphView, StillEmbed};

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

    fn still(name: &str, cue: u32, frame: u32, embed: Option<StillEmbed>) -> Still {
        Still {
            name: name.into(),
            cue,
            place: None,
            note: "embed: the demo plays".into(),
            frame,
            embed,
        }
    }

    fn drawn(frames: u32, stills: Vec<Still>, paragraphs: Vec<ParagraphView>) -> DrawnTimeline {
        DrawnTimeline {
            sample_rate: 60.0,
            samples: frames,
            frames,
            width: 854,
            height: 480,
            narration: Narration { sample_rate: 60.0, end_frame: frames, cues: vec![] },
            cues: vec![],
            clips: vec![],
            moves: vec![],
            card_frame: 0,
            stills,
            paragraphs,
        }
    }

    #[test]
    fn the_thumbnail_file_is_in_the_output_folder() {
        assert_eq!(preview_thumbnail_file("/out"), "/out/thumbnail.png");
        assert_eq!(preview_thumbnail_file("/out/"), "/out/thumbnail.png");
    }

    #[test]
    fn a_paragraph_has_its_stills_and_the_motion_of_its_window() {
        let view =
            |window| ParagraphView { window, still: 0, alt: String::new(), has_embed: false };
        let video = StillEmbed {
            path: "clips/demo.mp4".into(),
            image: None,
            kind: EmbedKind::Video,
            length: "2.0 s".into(),
        };
        let t = drawn(
            200,
            vec![still("L0005", 1, 50, None), still("E0009", 2, 130, Some(video))],
            vec![view((0, 100)), view((100, 200))],
        );
        let sheets = preview_plan(t.clone(), Some(2));
        assert_eq!(sheets[0].tiles.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(), ["E0009"]);
        assert_eq!(
            sheets[0].tiles[0].embed.as_ref().map(|e| e.lines.clone()),
            Some(vec!["the demo plays".to_string(), "clips/demo.mp4 · 2.0 s".to_string()])
        );
        let motion: Vec<_> = sheets[1].tiles.iter().map(|t| (t.name.as_str(), t.frame)).collect();
        assert_eq!(motion, [("t002.0s", 120), ("t002.5s", 150), ("t003.0s", 180)]);
        // The whole chapter: every still, and the motion from frame 0.
        let all = preview_plan(t, None);
        assert_eq!(all[0].tiles.len(), 2);
        assert_eq!(all[1].tiles[0].name, "t000.0s");
    }
}
