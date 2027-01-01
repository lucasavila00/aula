//! The plan of `aula preview`: the chapters that its arguments name, its pictures, and the contact sheets that tile them.

use aula_check::steps::{SceneTimeline, Still};
use aula_check::targets::{RunPlan, RunTarget, paragraph_cue, run_targets};
use aula_diagnostic::Diagnostic;
use aula_timing::{ChapterText, Clock, EmbedKind, FPS};

/// The target that draws the thumbnail of the video: `<out>/thumbnail.png`.
const THUMBNAIL: &str = "thumbnail";

/// One job of `aula preview`.
#[derive(Clone, Debug)]
pub struct PreviewJob {
    /// The index of the chapter: 0 is the title card.
    pub chapter: u32,
    /// The folder of its pictures.
    pub folder: String,
    /// The paragraph to draw (1 is the first one): the whole chapter when none.
    pub cue: Option<u32>,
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

/// The targets `given` (`<chapter>`, `<chapter>:<line>`, `thumbnail`) of `aula preview`, and whether it draws the thumbnail.
/// With only `thumbnail` given, there is no target and no chapter.
///
/// # Errors
///
/// A chapter is not a number of the video.
pub fn preview_targets(count: u32, given: &[String]) -> Result<(RunPlan, bool), Diagnostic> {
    if given.is_empty() {
        return Ok((run_targets(count, given)?, true));
    }
    let chapters: Vec<String> =
        given.iter().filter(|target| *target != THUMBNAIL).cloned().collect();
    // `run_targets` of no target is every chapter.
    let plan = if chapters.is_empty() {
        RunPlan { targets: vec![], chapters: Some(vec![]) }
    } else {
        run_targets(count, &chapters)?
    };
    Ok((plan, chapters.len() < given.len()))
}

/// The jobs of `aula preview`: each of `targets` with its folder and the cue of its paragraph. `names` has the name of each
/// chapter, the title card first, and `text` gives the text of a chapter.
///
/// # Errors
///
/// A line is in no paragraph.
pub fn preview_jobs(
    targets: &[RunTarget],
    names: &[String],
    text: impl Fn(u32) -> Option<ChapterText>,
) -> Result<Vec<PreviewJob>, Diagnostic> {
    let job = |&RunTarget { chapter, line }: &RunTarget| {
        let name = names.get(chapter as usize).map_or("", String::as_str);
        let cue = match line {
            None => None,
            Some(line) => {
                let text = text(chapter).ok_or_else(|| {
                    Diagnostic::error(format!("no text of chapter {name}")).code("wrong-argument")
                })?;
                Some(paragraph_cue(&text, name, line)?)
            }
        };
        let folder = line.map_or_else(|| name.to_owned(), |line| format!("{name}-L{line}"));
        Ok(PreviewJob { chapter, folder, cue })
    };
    targets.iter().map(job).collect()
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

/// The sheets of a chapter, or of its paragraph `paragraph` (1 is the first one): `stills/`, the still of its card and of each
/// move and `embed`, at most 3 by 3 on one sheet, and `motion/`, a still each half second, at most 4 by 4. A still has the size of the
/// frame on its sheet, and a picture of `motion/` is smaller. A folder with no tiles has no sheet.
#[must_use]
pub fn preview_sheets(timeline: &SceneTimeline, paragraph: Option<u32>) -> Vec<Sheet> {
    let (from, to) = match paragraph {
        Some(cue) => timeline.paragraphs[cue as usize - 1].window,
        None => (0, timeline.chapter.frames as u32),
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
fn tile_embed(still: &Still) -> Option<TileEmbed> {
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
    use aula_check::steps::{ParagraphView, StillEmbed};
    use aula_diagnostic::Location;
    use aula_timing::narration::Narration;
    use aula_timing::timeline::ChapterTimeline;
    use aula_timing::{ParagraphText, SAMPLE_RATE};

    use super::*;

    fn given(targets: &[&str]) -> Vec<String> {
        targets.iter().map(|t| t.to_string()).collect()
    }

    /// The chapters and the lines of the targets of a plan, and the chapters that it needs.
    type Planned = (Vec<(u32, Option<u32>)>, Option<Vec<u32>>);

    fn planned(plan: RunPlan) -> Planned {
        (plan.targets.iter().map(|t| (t.chapter, t.line)).collect(), plan.chapters)
    }

    #[test]
    fn preview_can_have_the_thumbnail_and_no_chapter() {
        let plan = |targets: &[&str]| {
            let (plan, thumbnail) = preview_targets(2, &given(targets)).unwrap();
            (planned(plan), thumbnail)
        };
        assert_eq!(plan(&["thumbnail"]), ((vec![], Some(vec![])), true));
        assert_eq!(plan(&[]), ((vec![(0, None), (1, None), (2, None)], None), true));
        assert_eq!(plan(&["thumbnail", "0"]), ((vec![(0, None)], Some(vec![0])), true));
        assert_eq!(plan(&["1"]), ((vec![(1, None)], Some(vec![1])), false));
        assert!(preview_targets(2, &given(&["x:3"])).is_err());
        assert!(preview_targets(2, &given(&["1", "0:14"])).is_err());
    }

    #[test]
    fn preview_jobs_have_the_cue_of_the_paragraph_of_a_line() {
        let chapter = ChapterText {
            place: None,
            heading: String::new(),
            heading_parts: vec![],
            metaphor: String::new(),
            paragraphs: vec![ParagraphText {
                place: Some(Location { file: "chapter.ts".into(), line: 5, col: 3 }),
                notes: vec![],
                pause: None,
                says: vec![],
                moves: vec![],
                embeds: vec![],
            }],
        };
        let plan = run_targets(2, &given(&["2:5", "0", "1"])).unwrap();
        let run =
            preview_jobs(&plan.targets, &["title", "intro", "middle"].map(String::from), |_| {
                Some(chapter.clone())
            })
            .unwrap();
        let jobs: Vec<_> = run.iter().map(|j| (j.chapter, j.folder.as_str(), j.cue)).collect();
        assert_eq!(jobs, [(2, "middle-L5", Some(1)), (0, "title", None), (1, "intro", None)]);
    }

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

    fn still(name: &str, cue: u32, frame: u32, embed: Option<StillEmbed>) -> Still {
        Still { name: name.into(), cue, note: "embed: the demo plays".into(), frame, embed }
    }

    #[test]
    fn a_paragraph_has_its_stills_and_the_motion_of_its_window() {
        let video = StillEmbed {
            path: "clips/demo.mp4".into(),
            image: None,
            kind: EmbedKind::Video,
            length: "2.0 s".into(),
        };
        let view =
            |window| ParagraphView { still: 0, window, alt: String::new(), has_embed: false };
        let t = SceneTimeline {
            chapter: ChapterTimeline {
                clock: Clock { rate: SAMPLE_RATE, fps: FPS },
                samples: 0,
                frames: 200,
                narration: Narration { sample_rate: SAMPLE_RATE, end: 0, cues: vec![] },
                cues: vec![],
                clips: vec![],
                moves: vec![],
                lights: vec![],
            },
            card_frame: 0,
            width: 854,
            height: 480,
            stills: vec![still("L0005", 1, 50, None), still("E0009", 2, 130, Some(video))],
            paragraphs: [(0, 100), (100, 200)].map(view).to_vec(),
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
