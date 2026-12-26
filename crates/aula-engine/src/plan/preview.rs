//! The contact sheets of `aula preview`.

use std::collections::HashSet;

use aula_diagnostic::report;
use aula_stage::timeline::motion_frames;

use crate::bindings::aula::engine::types::{Diagnostic, EmbedKind, Severity};
use crate::bindings::exports::aula::engine::engine::{
    ChapterFindings, CheckEnd, CheckLines, DrawnTimeline, PreviewCheck, PreviewTiming, Sheet,
    Still, Tile, TileEmbed,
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

/// One chapter folder of the written sheets: its folder, and for each category
/// (`stills`, `motion`) its sheet files in order.
struct FolderSheets {
    folder: String,
    categories: Vec<(String, Vec<String>)>,
}

/// The line of `folder` and its categories, with a range for more than one sheet:
/// `<folder>: stills/sheet-00..02.png, motion/sheet-00..10.png`.
fn folder_line(group: &FolderSheets) -> String {
    let entries: Vec<String> = group
        .categories
        .iter()
        .map(|(category, files)| {
            if files.len() == 1 {
                return format!("{category}/{}", files.first().map_or("", String::as_str));
            }
            let numbers: Vec<u32> = files
                .iter()
                .filter_map(|file| {
                    file.strip_prefix("sheet-")
                        .and_then(|name| name.strip_suffix(".png"))
                        .and_then(|number| number.parse().ok())
                })
                .collect();
            if numbers.len() == files.len() && !numbers.is_empty() {
                let first = numbers.first().copied().unwrap_or(0);
                let last = numbers.last().copied().unwrap_or(first);
                format!("{category}/sheet-{first:02}..{last:02}.png")
            } else {
                let names: Vec<String> =
                    files.iter().map(|file| format!("{category}/{file}")).collect();
                names.join(", ")
            }
        })
        .collect();
    format!("{}: {}", group.folder, entries.join(", "))
}

/// The written sheet paths grouped by chapter folder and category, in order.
fn written_lines(written: &[String]) -> Vec<String> {
    let mut groups: Vec<FolderSheets> = Vec::new();
    let mut other: Vec<String> = Vec::new();
    for path in written {
        let mut parts = path.rsplitn(3, '/');
        let (Some(file), Some(category), Some(folder)) = (parts.next(), parts.next(), parts.next())
        else {
            other.push(path.clone());
            continue;
        };
        let group = match groups.iter_mut().find(|group| group.folder == folder) {
            Some(group) => group,
            None => {
                groups.push(FolderSheets { folder: folder.to_string(), categories: vec![] });
                groups.last_mut().unwrap_or_else(|| unreachable!())
            }
        };
        match group.categories.iter_mut().find(|(name, _)| name == category) {
            Some((_, files)) => files.push(file.to_string()),
            None => group.categories.push((category.to_string(), vec![file.to_string()])),
        }
    }
    let mut out: Vec<String> = groups.iter().map(folder_line).collect();
    out.extend(other);
    out
}

/// The lines at the end of `aula preview` (`preview-end`): the errors and the count line when a
/// finding is an error (a chapter stopped it), or one line for each chapter folder, the
/// thumbnail, and the count line when a count is not 0.
pub(crate) fn preview_end(
    checked: PreviewCheck,
    timing: Vec<PreviewTiming>,
    written: Vec<String>,
    thumbnail: Option<String>,
    notes: u32,
) -> CheckEnd {
    let timing_for = |chapter: u32| -> Vec<Diagnostic> {
        timing
            .iter()
            .find(|each| each.chapter == chapter)
            .map(|each| each.findings.clone())
            .unwrap_or_default()
    };
    let mut checked_chapters = checked.chapters;
    checked_chapters.sort_by_key(|each| each.index);
    let title_card = checked_chapters
        .iter()
        .position(|each| each.index == 0)
        .map(|at| checked_chapters.remove(at).chapter.findings)
        .unwrap_or(ChapterFindings {
            read: vec![],
            rules: vec![],
            order: None,
            timing: vec![],
            unspoken: vec![],
        });
    let mut title_card = title_card;
    title_card.timing = timing_for(0);
    let chapters = checked_chapters
        .into_iter()
        .filter(|each| each.index > 0)
        .map(|each| {
            let mut chapter = each.chapter;
            chapter.findings.timing = timing_for(each.index);
            chapter
        })
        .collect();
    let found = crate::check::order_check(checked.video, title_card, chapters);
    let stopped = found.errors > 0;
    let count = crate::check::count_line(
        &checked.name,
        found.errors,
        found.warnings,
        found.open_moves,
        notes,
    );
    let mut out = if stopped {
        let errors = found.findings.iter().filter(|d| matches!(d.severity, Severity::Error));
        let errors: Vec<_> = errors.map(crate::check::finding_entry).collect();
        report::lines(&errors, Some(&checked.name), &mut HashSet::new())
    } else {
        let mut out = written_lines(&written);
        if let Some(thumbnail) = thumbnail {
            out.push(thumbnail);
        }
        out
    };
    if stopped || found.warnings > 0 || found.open_moves > 0 || notes > 0 {
        out.push(count);
    }
    CheckEnd { lines: CheckLines { out, err: vec![] }, ok: !stopped }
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
    fn the_end_of_a_preview_orders_its_chapters_and_stops_on_an_error() {
        use crate::bindings::exports::aula::engine::engine::{CheckedChapter, PreviewChapter};
        let error = |message: &str| Diagnostic {
            severity: Severity::Error,
            code: None,
            message: message.into(),
            location: None,
            chapter: None,
            source: None,
            stack: vec![],
            hint: None,
            related: vec![],
        };
        let chapter = |name: &str, findings: ChapterFindings| PreviewChapter {
            index: if name == "title" { 0 } else { u32::from(name.as_bytes()[0] - b'a' + 1) },
            chapter: CheckedChapter {
                name: name.into(),
                text: None,
                camera: "off".into(),
                findings,
                timeline: None,
                pace: None,
            },
        };
        let none = || ChapterFindings {
            read: vec![],
            rules: vec![],
            order: None,
            timing: vec![],
            unspoken: vec![],
        };
        let with_error =
            |message: &str| ChapterFindings { order: Some(vec![error(message)]), ..none() };
        let checked = PreviewCheck {
            name: "v".into(),
            video: vec![],
            chapters: vec![
                chapter("b", with_error("second")),
                chapter("title", with_error("card")),
                chapter("a", with_error("first")),
            ],
        };
        let end = preview_end(checked, vec![], vec![], None, 0);
        assert!(!end.ok);
        assert!(!end.lines.out.is_empty());
        assert_eq!(
            end.lines.out.last().map(String::as_str),
            Some("v: 3 errors, 0 warnings, 0 open moves, 0 notes")
        );
        let body = end.lines.out[..end.lines.out.len() - 1].join("\n");
        assert!(body.contains("card") && body.contains("first") && body.contains("second"));

        let clean = PreviewCheck {
            name: "v".into(),
            video: vec![],
            chapters: vec![chapter("title", none()), chapter("a", none())],
        };
        let end = preview_end(
            clean,
            vec![],
            vec!["/out/a/stills/sheet-00.png".into(), "/out/a/stills/sheet-01.png".into()],
            Some("/out/thumbnail.png".into()),
            0,
        );
        assert!(end.ok);
        assert_eq!(end.lines.out, ["/out/a: stills/sheet-00..01.png", "/out/thumbnail.png"]);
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
