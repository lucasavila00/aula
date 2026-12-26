//! The videos and the chapter targets of a run.

use aula_diagnostic::Diagnostic;
use aula_stage::ChapterText;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// What a command runs on.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct VideoRun {
    /// The name of the command (`check`, `preview`).
    pub command: String,
    /// The entry file of the project, as the messages name it.
    pub entry: String,
    /// Whether the project lists a playlist or a library.
    pub playlist: bool,
    /// The `--video <id>`.
    pub only: Option<String>,
    /// Whether the command needs one video: every command but `check` of whole videos, and `build`.
    pub one: bool,
}

/// One target of `check` and `timeline`: a chapter (0 is the title card), and the line of a paragraph in it.
#[derive(Clone, Debug)]
pub struct RunTarget {
    /// The index of the chapter.
    pub chapter: u32,
    /// Its name.
    pub name: String,
    /// The line of a paragraph.
    pub line: Option<u32>,
    /// The folder of its pictures (`<chapter>` or `<chapter>-L<line>`).
    folder: String,
}

/// The targets of a command.
#[derive(Clone, Debug)]
pub struct RunPlan {
    /// Each target.
    pub targets: Vec<RunTarget>,
    /// The chapters that they need: every chapter when none.
    pub chapters: Option<Vec<u32>>,
}

/// One job of `aula preview`.
#[derive(Clone, Debug, Serialize, TS)]
pub struct PreviewJob {
    /// The index of the chapter: 0 is the title card.
    pub chapter: u32,
    /// The folder of its pictures.
    pub folder: String,
    /// The paragraph to draw (1 is the first one): the whole chapter when none.
    pub cue: Option<u32>,
}

/// The targets of `aula preview`, before the text of each chapter is read.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PreviewTargetPlan {
    /// The chapters that they need: every chapter when none.
    pub chapters: Option<Vec<u32>>,
    /// Whether it draws the thumbnail.
    pub thumbnail: bool,
    /// Whether it draws only the thumbnail.
    pub thumbnail_only: bool,
}

/// The error of a wrong argument.
fn wrong_argument(message: impl Into<String>) -> Diagnostic {
    Diagnostic::error(message).code("wrong-argument")
}

/// The ids of the videos of a run, in the order of `videos`, those of the project. With `only`, that video; with `one` and
/// no `only`, the video of a project that is not a playlist.
///
/// # Errors
///
/// No video has the id `only`, or the command needs one video.
pub fn run_videos(run: VideoRun, videos: Vec<String>) -> Result<Vec<String>, Diagnostic> {
    let command = &run.command;
    let ids = format!("the ids of the videos: {}", videos.join(", "));
    let wrong = |message: String| Err(wrong_argument(message).hint(ids.as_str()));
    if let Some(only) = run.only {
        if !videos.contains(&only) {
            return wrong(format!("aula {command}: {} has no video {only}", run.entry));
        }
        return Ok(vec![only]);
    }
    if run.one && run.playlist {
        // `check` of some chapters takes a playlist of one video.
        if command != "check" {
            return wrong(format!(
                "aula {command} needs one video: {} is a playlist; give --video <id>",
                run.entry
            ));
        }
        if videos.len() > 1 {
            return wrong(format!(
                "aula check needs one video for its chapters: {} is a playlist; give --video <id>",
                run.entry
            ));
        }
    }
    Ok(videos)
}

/// The target of `preview` that draws the thumbnail of the video: `<out>/thumbnail.png`.
const THUMBNAIL: &str = "thumbnail";

/// The targets of a command, the chapters that they need, and, for `preview`, whether it draws
/// the thumbnail. With `preview` and only `thumbnail` given, there is no chapter target and no
/// chapter.
fn plan_targets(
    names: &[String],
    given: &[String],
    preview: bool,
) -> Result<(Vec<RunTarget>, Option<Vec<u32>>, bool), Diagnostic> {
    let chapters: Vec<&String> =
        given.iter().filter(|target| !preview || target.as_str() != THUMBNAIL).collect();
    let thumbnail = preview && (given.is_empty() || chapters.len() < given.len());
    if chapters.is_empty() {
        let targets = if given.is_empty() {
            names
                .iter()
                .enumerate()
                .map(|(i, name)| RunTarget {
                    chapter: i as u32,
                    name: name.clone(),
                    line: None,
                    folder: name.clone(),
                })
                .collect()
        } else {
            vec![]
        };
        let indexes = (!given.is_empty()).then(Vec::new);
        return Ok((targets, indexes, thumbnail));
    }
    let count = names.len().saturating_sub(1);
    let targets = chapters
        .iter()
        .map(|target| {
            let (chapter, line) = split_line(target);
            let index = chapter_index(count, chapter)?;
            let name = names[index].clone();
            let folder = match line {
                Some(line) => format!("{name}-L{line}"),
                None => name.clone(),
            };
            Ok(RunTarget { chapter: index as u32, name, line, folder })
        })
        .collect::<Result<Vec<_>, Diagnostic>>()?;
    let mut indexes: Vec<u32> = vec![];
    for t in &targets {
        if !indexes.contains(&t.chapter) {
            indexes.push(t.chapter);
        }
    }
    Ok((targets, Some(indexes), thumbnail))
}

/// The targets `given` (`<chapter>`, `<chapter>:<line>`) of `check` and `timeline`, for a video whose chapters have the
/// names `names`, the title card first: every chapter when none is given.
///
/// # Errors
///
/// A chapter is not a number of the video.
pub fn run_targets(names: &[String], given: &[String]) -> Result<RunPlan, Diagnostic> {
    let (targets, chapters, _) = plan_targets(names, given, false)?;
    Ok(RunPlan { targets, chapters })
}

/// The targets `given` (`<chapter>`, `<chapter>:<line>`, `thumbnail`) of `aula preview`.
///
/// # Errors
///
/// A chapter is not a number of the video.
pub fn preview_targets(
    names: &[String],
    given: &[String],
) -> Result<PreviewTargetPlan, Diagnostic> {
    let (targets, chapters, thumbnail) = plan_targets(names, given, true)?;
    Ok(PreviewTargetPlan { chapters, thumbnail, thumbnail_only: targets.is_empty() && thumbnail })
}

/// The jobs of `aula preview`: each target with the cue of its paragraph. `text` gives the text of a chapter.
///
/// # Errors
///
/// A chapter is not a number of the video, or a line is in no paragraph.
pub fn preview_jobs(
    names: &[String],
    given: &[String],
    text: impl Fn(u32) -> Option<ChapterText>,
) -> Result<Vec<PreviewJob>, Diagnostic> {
    let (targets, ..) = plan_targets(names, given, true)?;
    let mut jobs = Vec::with_capacity(targets.len());
    for target in targets {
        let cue = match (target.chapter, target.line) {
            (0, _) | (_, None) => None,
            (chapter, Some(line)) => {
                let text = text(chapter)
                    .ok_or_else(|| wrong_argument(format!("no text of chapter {}", target.name)))?;
                Some(paragraph_cue(&text, &target.name, line)?)
            }
        };
        jobs.push(PreviewJob { chapter: target.chapter, folder: target.folder, cue });
    }
    Ok(jobs)
}

/// A target `<chapter>:<line>` as its chapter and its line; any other target as a chapter.
fn split_line(target: &str) -> (&str, Option<u32>) {
    match target.rsplit_once(':') {
        Some((chapter, line)) if !line.is_empty() && line.bytes().all(|b| b.is_ascii_digit()) => {
            match line.parse() {
                Ok(line) => (chapter, Some(line)),
                Err(_) => (target, None),
            }
        }
        _ => (target, None),
    }
}

/// The chapter index of `name` in a video of `count` chapters: the number of its row in the
/// chapter list of the page, 0 for the title card and `k` for chapter `k`.
fn chapter_index(count: usize, name: &str) -> Result<usize, Diagnostic> {
    let number = (name == "0" || (!name.starts_with('0') && !name.is_empty()))
        && name.bytes().all(|b| b.is_ascii_digit());
    match name.parse::<usize>() {
        Ok(at) if number && at <= count => Ok(at),
        _ => Err(wrong_argument(format!(
            "no chapter '{name}': give the number of the chapter, from 1 to {count} (0 is the title card)"
        ))
        .hint(
            "the number of a chapter is its place in chapters, as the chapter list of the page numbers it",
        )),
    }
}

/// The paragraph (1 is the first one) of the chapter `name` that holds the line `line`.
///
/// # Errors
///
/// The line is in no paragraph: the error lists where the paragraphs start.
pub fn paragraph_cue(text: &ChapterText, name: &str, line: u32) -> Result<u32, Diagnostic> {
    if let Some(at) = text.paragraph_at(line) {
        return Ok(at as u32 + 1);
    }
    let starts: Vec<String> = text
        .paragraphs
        .iter()
        .filter_map(|p| p.place.as_ref().map(|at| at.line.to_string()))
        .collect();
    let list = match starts.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{} and {last}", rest.join(", ")),
        _ => starts.concat(),
    };
    Err(wrong_argument(format!(
        "line {line} of {name} is in no paragraph; the paragraphs start at lines {list}"
    )))
}

#[cfg(test)]
mod tests {
    use aula_diagnostic::Location;
    use aula_stage::text::ParagraphText;

    use super::*;

    fn names() -> Vec<String> {
        ["title", "intro", "middle"].map(String::from).to_vec()
    }

    fn given(targets: &[&str]) -> Vec<String> {
        targets.iter().map(|t| t.to_string()).collect()
    }

    fn plan(targets: &[&str]) -> RunPlan {
        run_targets(&names(), &given(targets)).unwrap()
    }

    fn folders(plan: &RunPlan) -> Vec<(u32, &str, Option<u32>)> {
        plan.targets.iter().map(|t| (t.chapter, t.folder.as_str(), t.line)).collect()
    }

    #[test]
    fn no_target_is_every_chapter() {
        let all = plan(&[]);
        assert_eq!(folders(&all), [(0, "title", None), (1, "intro", None), (2, "middle", None)]);
        assert_eq!(all.chapters, None);
    }

    #[test]
    fn a_target_is_a_chapter_or_the_paragraph_of_a_line() {
        let some = plan(&["2:14", "1", "2"]);
        assert_eq!(
            folders(&some),
            [(2, "middle-L14", Some(14)), (1, "intro", None), (2, "middle", None)]
        );
        assert_eq!(some.chapters, Some(vec![2, 1]));
        let with = plan(&["0"]);
        assert_eq!(folders(&with), vec![(0, "title", None)]);
        assert_eq!(with.chapters, Some(vec![0]));
    }

    #[test]
    fn preview_has_thumbnail_and_no_chapter_jobs() {
        let only = preview_targets(&names(), &given(&["thumbnail"])).unwrap();
        assert_eq!(
            (only.chapters, only.thumbnail, only.thumbnail_only),
            (Some(vec![]), true, true)
        );
        let all = preview_targets(&names(), &given(&[])).unwrap();
        assert_eq!((all.chapters, all.thumbnail, all.thumbnail_only), (None, true, false));
        let with = preview_targets(&names(), &given(&["thumbnail", "0"])).unwrap();
        assert_eq!(
            (with.chapters, with.thumbnail, with.thumbnail_only),
            (Some(vec![0]), true, false)
        );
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
        let run =
            preview_jobs(&names(), &given(&["2:5", "0", "1"]), |_| Some(chapter.clone())).unwrap();
        let jobs: Vec<_> = run.iter().map(|j| (j.chapter, j.folder.as_str(), j.cue)).collect();
        assert_eq!(jobs, [(2, "middle-L5", Some(1)), (0, "title", None), (1, "intro", None)]);
    }

    #[test]
    fn a_chapter_that_is_not_a_number_of_the_video_is_an_error() {
        for wrong in ["3", "intro", "01", "-1", "", "thumbnail"] {
            let d = run_targets(&names(), &given(&[wrong])).unwrap_err();
            assert_eq!(d.code.as_deref(), Some("wrong-argument"));
            assert_eq!(
                d.message,
                format!(
                    "no chapter '{wrong}': give the number of the chapter, from 1 to 2 (0 is the title card)"
                )
            );
            assert_eq!(
                d.hint.as_deref(),
                Some(
                    "the number of a chapter is its place in chapters, as the chapter list of the page numbers it"
                )
            );
        }
        assert_eq!(
            run_targets(&names(), &given(&["x:3"])).unwrap_err().message.split(':').next(),
            Some("no chapter 'x'")
        );
        assert_eq!(preview_jobs(&names(), &given(&["thumbnail"]), |_| None).unwrap().len(), 0);
        assert!(preview_targets(&names(), &given(&["x:3"])).is_err());
    }

    #[test]
    fn a_line_in_no_paragraph_lists_where_the_paragraphs_start() {
        let paragraph = |line| ParagraphText {
            place: Some(Location { file: "chapter.ts".into(), line, col: 3 }),
            notes: vec![],
            pause: None,
            says: vec![],
            moves: vec![],
            embeds: vec![],
        };
        let text = |lines: &[u32]| ChapterText {
            place: None,
            heading: String::new(),
            heading_parts: vec![],
            metaphor: String::new(),
            paragraphs: lines.iter().map(|&l| paragraph(l)).collect(),
        };
        assert_eq!(paragraph_cue(&text(&[5, 9]), "intro", 10).ok(), Some(2));
        let d = paragraph_cue(&text(&[5, 9, 14]), "intro", 2).unwrap_err();
        assert_eq!(
            d.message,
            "line 2 of intro is in no paragraph; the paragraphs start at lines 5, 9 and 14"
        );
        let one = paragraph_cue(&text(&[5]), "intro", 2).unwrap_err();
        assert_eq!(
            one.message,
            "line 2 of intro is in no paragraph; the paragraphs start at lines 5"
        );
    }
}
