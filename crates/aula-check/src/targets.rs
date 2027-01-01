//! The videos and the chapter targets of a run.

use aula_diagnostic::Diagnostic;
use aula_timing::ChapterText;

/// One target of `check` and `timeline`: a chapter (0 is the title card), and the line of a paragraph in it.
#[derive(Clone, Debug, PartialEq)]
pub struct RunTarget {
    /// The index of the chapter.
    pub chapter: u32,
    /// The line of a paragraph.
    pub line: Option<u32>,
}

/// The targets of a command.
#[derive(Clone, Debug)]
pub struct RunPlan {
    /// Each target, one time.
    pub targets: Vec<RunTarget>,
    /// The chapters that they need: every chapter when none.
    pub chapters: Option<Vec<u32>>,
}

/// The error of a wrong argument.
fn wrong_argument(message: impl Into<String>) -> Diagnostic {
    Diagnostic::error(message).code("wrong-argument")
}

/// The `localId`s of the videos of `command`, in the order of `videos`, those of the project whose `aula.json` is `file`: the one
/// of `--video <id>` (`only`), or all of them.
///
/// # Errors
///
/// No video has the `localId` `only`, or the command needs one video (`one`) and `only` is none.
pub fn run_videos(
    command: &str,
    file: &str,
    videos: Vec<String>,
    only: Option<&str>,
    one: bool,
) -> Result<Vec<String>, Diagnostic> {
    let hint = format!("the localIds of the videos: {}", videos.join(", "));
    let message = match only {
        Some(only) if videos.iter().any(|local_id| local_id == only) => {
            return Ok(vec![only.to_owned()]);
        }
        Some(only) => format!("aula {command}: {file} has no video {only}"),
        None if one => format!("aula {command} needs one video of {file}: give --video <id>"),
        None => return Ok(videos),
    };
    Err(wrong_argument(message).hint(hint))
}

/// The targets `given` (`<chapter>`, `<chapter>:<line>`) of `check` and `timeline`, for a video of `count` chapters, with no
/// title card: every chapter and the title card when none is given.
///
/// # Errors
///
/// A chapter is not a number of the video.
pub fn run_targets(count: u32, given: &[String]) -> Result<RunPlan, Diagnostic> {
    if given.is_empty() {
        let targets = (0..=count).map(|chapter| RunTarget { chapter, line: None }).collect();
        return Ok(RunPlan { targets, chapters: None });
    }
    plan_of(count, given)
}

/// The values of `all`, each one time, at its first place.
pub(crate) fn unique<T: PartialEq>(all: impl Iterator<Item = T>) -> Vec<T> {
    let mut out = Vec::new();
    for one in all {
        if !out.contains(&one) {
            out.push(one);
        }
    }
    out
}

/// The plan of the targets `given`.
fn plan_of(count: u32, given: &[String]) -> Result<RunPlan, Diagnostic> {
    let mut targets = vec![];
    for target in given {
        let (chapter, line) = split_line(target);
        let chapter = chapter_index(count, chapter)?;
        if let (0, Some(line)) = (chapter, line) {
            return Err(wrong_argument(format!(
                "'{target}' is line {line} of chapter 0: chapter 0 is the title card, which has no lines"
            ))
            .hint(format!(
                "write 0 for the title card, or the number of a chapter from 1 before the line, such as 1:{line}"
            )));
        }
        targets.push(RunTarget { chapter, line });
    }
    let targets = unique(targets.into_iter());
    let chapters = unique(targets.iter().map(|one| one.chapter));
    Ok(RunPlan { targets, chapters: Some(chapters) })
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
fn chapter_index(count: u32, name: &str) -> Result<u32, Diagnostic> {
    let number = (name == "0" || (!name.starts_with('0') && !name.is_empty()))
        && name.bytes().all(|b| b.is_ascii_digit());
    match name.parse::<u32>() {
        Ok(at) if number && at <= count => Ok(at),
        _ if count == 0 => Err(wrong_argument(format!(
            "no chapter '{name}': the video has no chapters, only the title card (0)"
        ))
        .hint("write the module of a chapter, and add its path to \"chapters\" of the video in aula.json")),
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
    use aula_timing::ParagraphText;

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
    fn a_target_is_a_chapter_or_the_paragraph_of_a_line() {
        let plan = |targets: &[&str]| planned(run_targets(2, &given(targets)).unwrap());
        assert_eq!(plan(&[]), (vec![(0, None), (1, None), (2, None)], None));
        let some = vec![(2, Some(14)), (1, None), (2, None)];
        assert_eq!(plan(&["2:14", "1", "2"]), (some, Some(vec![2, 1])));
        assert_eq!(plan(&["0"]), (vec![(0, None)], Some(vec![0])));
    }

    #[test]
    fn a_chapter_that_is_not_a_number_of_the_video_is_an_error() {
        for wrong in ["3", "intro", "01", "-1", "", "thumbnail"] {
            let d = run_targets(2, &given(&[wrong])).unwrap_err();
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
            run_targets(2, &given(&["x:3"])).unwrap_err().message.split(':').next(),
            Some("no chapter 'x'")
        );
    }

    #[test]
    fn a_line_of_the_title_card_is_an_error() {
        let d = run_targets(2, &given(&["1", "0:14"])).unwrap_err();
        assert_eq!(d.code.as_deref(), Some("wrong-argument"));
        assert_eq!(
            d.message,
            "'0:14' is line 14 of chapter 0: chapter 0 is the title card, which has no lines"
        );
        assert_eq!(
            d.hint.as_deref(),
            Some(
                "write 0 for the title card, or the number of a chapter from 1 before the line, such as 1:14"
            )
        );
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
