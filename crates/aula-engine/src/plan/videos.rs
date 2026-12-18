//! The videos and the chapter targets of a run.

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic};
use crate::bindings::exports::aula::engine::engine::{
    ListedVideo, PreviewJob, PreviewRun, PreviewTargetPlan, RunPlan, RunTarget, RunVideo, VideoRun,
};

/// The videos of a run (`run-videos`).
pub(crate) fn run_videos(
    run: VideoRun,
    videos: Vec<ListedVideo>,
) -> Result<Vec<RunVideo>, Diagnostic> {
    let command = &run.command;
    let wrong = |message: String, hint: &str| {
        crate::convert::err_code(message, Some(hint), "wrong-argument")
    };
    let listed: Vec<&str> = videos
        .iter()
        .filter(|each| run.include_drafts || !each.draft)
        .map(|each| each.id.as_str())
        .collect();
    let ids = format!(
        "the ids of the videos: {}",
        if listed.is_empty() { "none".to_string() } else { listed.join(", ") }
    );
    let draft = |id: &str| {
        wrong(format!("aula {command}: {id} is a draft"), "pass --include-drafts to run a draft")
    };
    let picked = |video: &ListedVideo| RunVideo { id: video.id.clone(), skip: None };
    if let Some(only) = &run.only {
        let Some(found) = videos.iter().find(|each| &each.id == only) else {
            return Err(wrong(format!("aula {command}: {} has no video {only}", run.entry), &ids));
        };
        if found.draft && !run.include_drafts {
            return Err(draft(only));
        }
        return Ok(vec![picked(found)]);
    }
    // `check` of some chapters checks the videos that it does not skip: one at most.
    if run.one && command == "check" && listed.len() > 1 {
        return Err(wrong(
            format!(
                "aula check needs one video for its chapters: {} is a series; give --video <id>",
                run.entry
            ),
            &ids,
        ));
    }
    if run.one && command != "check" {
        return match videos.first() {
            Some(only) if !run.series => {
                if only.draft && !run.include_drafts {
                    Err(draft(&only.id))
                } else {
                    Ok(vec![picked(only)])
                }
            }
            _ => Err(wrong(
                format!(
                    "aula {command} needs one video: {} is a series; give --video <id>",
                    run.entry
                ),
                &ids,
            )),
        };
    }
    Ok(videos
        .iter()
        .map(|video| RunVideo {
            id: video.id.clone(),
            skip: (video.draft && !run.include_drafts).then(|| {
                format!(
                    "skipping {} because it is a draft (pass --include-drafts to check it)",
                    video.id
                )
            }),
        })
        .collect())
}

#[cfg(test)]
mod run_videos_tests {
    use super::*;

    fn listed() -> Vec<ListedVideo> {
        vec![
            ListedVideo { id: "intro".into(), draft: false },
            ListedVideo { id: "wip".into(), draft: true },
        ]
    }

    fn run(command: &str, series: bool, only: Option<&str>, one: bool) -> VideoRun {
        VideoRun {
            command: command.into(),
            entry: "course/main.ts".into(),
            series,
            only: only.map(str::to_string),
            include_drafts: false,
            one,
        }
    }

    fn failed(run: VideoRun, videos: Vec<ListedVideo>) -> (String, String) {
        let d = run_videos(run, videos).unwrap_err();
        assert_eq!(d.code.as_deref(), Some("wrong-argument"));
        (d.message, d.hint.unwrap_or_default())
    }

    #[test]
    fn check_of_chapters_needs_one_video() {
        let two = vec![
            ListedVideo { id: "a".into(), draft: false },
            ListedVideo { id: "b".into(), draft: false },
        ];
        assert_eq!(
            failed(run("check", true, None, true), two),
            (
                "aula check needs one video for its chapters: course/main.ts is a series; give --video <id>"
                    .into(),
                "the ids of the videos: a, b".into()
            )
        );
        // One video that is not a draft: its chapters, and the draft's line.
        let out = run_videos(run("check", true, None, true), listed()).unwrap();
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].skip, None);
    }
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

/// The targets of `check` and `timeline` (`run-targets`).
pub(crate) fn run_targets(names: Vec<String>, given: Vec<String>) -> Result<RunPlan, Diagnostic> {
    let (targets, chapters, _) = plan_targets(&names, &given, false)?;
    Ok(RunPlan { targets, chapters })
}

/// The targets of `aula preview` (`preview-targets`).
pub(crate) fn preview_targets(
    names: Vec<String>,
    given: Vec<String>,
) -> Result<PreviewTargetPlan, Diagnostic> {
    let (targets, chapters, thumbnail) = plan_targets(&names, &given, true)?;
    Ok(PreviewTargetPlan {
        jobs: targets.len() as u32,
        chapters,
        thumbnail,
        thumbnail_only: targets.is_empty() && thumbnail,
    })
}

/// The jobs of `aula preview` (`preview-jobs`): each target with the cue of its paragraph.
pub(crate) fn preview_jobs(
    names: Vec<String>,
    given: Vec<String>,
    texts: Vec<ChapterText>,
) -> Result<PreviewRun, Diagnostic> {
    let (targets, chapters, thumbnail) = plan_targets(&names, &given, true)?;
    let mut jobs = Vec::with_capacity(targets.len());
    for target in targets {
        let cue = match (target.chapter, target.line) {
            (0, _) | (_, None) => None,
            (chapter, Some(line)) => {
                let text = texts.get(chapter as usize - 1).cloned().ok_or_else(|| {
                    crate::convert::err_code(
                        format!("no text of chapter {}", target.name),
                        None,
                        "wrong-argument",
                    )
                })?;
                Some(paragraph_cue(text, target.name, line)?)
            }
        };
        jobs.push(PreviewJob { chapter: target.chapter, folder: target.folder, cue });
    }
    Ok(PreviewRun { jobs, chapters, thumbnail })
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
        _ => Err(crate::convert::err_code(
            format!(
                "no chapter '{name}': give the number of the chapter, from 1 to {count} (0 is the title card)"
            ),
            Some(
                "the number of a chapter is its place in chapters, as the chapter list of the page numbers it",
            ),
            "wrong-argument",
        )),
    }
}

/// The cue of the paragraph that holds a line (`paragraph-cue`).
pub(crate) fn paragraph_cue(text: ChapterText, name: String, line: u32) -> Result<u32, Diagnostic> {
    let text = crate::convert::chapter_text(text);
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
    Err(crate::convert::err_code(
        format!("line {line} of {name} is in no paragraph; the paragraphs start at lines {list}"),
        None,
        "wrong-argument",
    ))
}

#[cfg(test)]
mod run_targets_tests {
    use super::*;
    fn names() -> Vec<String> {
        ["title", "intro", "middle"].map(String::from).to_vec()
    }

    fn given(targets: &[&str]) -> Vec<String> {
        targets.iter().map(|t| t.to_string()).collect()
    }

    fn plan(targets: &[&str]) -> RunPlan {
        run_targets(names(), given(targets)).unwrap()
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
        let only = preview_targets(names(), given(&["thumbnail"])).unwrap();
        assert_eq!(
            (only.jobs, only.chapters, only.thumbnail, only.thumbnail_only),
            (0, Some(vec![]), true, true)
        );
        let all = preview_targets(names(), given(&[])).unwrap();
        assert_eq!(
            (all.jobs, all.chapters, all.thumbnail, all.thumbnail_only),
            (3, None, true, false)
        );
        let with = preview_targets(names(), given(&["thumbnail", "0"])).unwrap();
        assert_eq!(
            (with.jobs, with.chapters, with.thumbnail, with.thumbnail_only),
            (1, Some(vec![0]), true, false)
        );
    }

    #[test]
    fn preview_jobs_have_the_cue_of_the_paragraph_of_a_line() {
        use crate::bindings::aula::engine::types::{ChapterText, Location, ParagraphText};
        let chapter = ChapterText {
            place: None,
            heading: String::new(),
            heading_spoken: String::new(),
            heading_plain: vec![],
            heading_readers: vec![],
            metaphor: String::new(),
            paragraphs: vec![ParagraphText {
                place: Some(Location { file: "chapter.ts".into(), line: 5, col: 3 }),
                notes: vec![],
                says: vec![],
                moves: vec![],
                embeds: vec![],
            }],
        };
        let texts = vec![chapter.clone(), chapter];
        let run = preview_jobs(names(), given(&["2:5", "0", "1"]), texts).unwrap();
        let jobs: Vec<_> = run.jobs.iter().map(|j| (j.chapter, j.folder.as_str(), j.cue)).collect();
        assert_eq!(jobs, [(2, "middle-L5", Some(1)), (0, "title", None), (1, "intro", None)]);
    }

    #[test]
    fn a_chapter_that_is_not_a_number_of_the_video_is_an_error() {
        for wrong in ["3", "intro", "01", "-1", "", "thumbnail"] {
            let d = run_targets(names(), given(&[wrong])).unwrap_err();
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
            run_targets(names(), given(&["x:3"])).unwrap_err().message.split(':').next(),
            Some("no chapter 'x'")
        );
        assert_eq!(preview_targets(names(), given(&["thumbnail"])).unwrap().jobs, 0);
        assert!(preview_targets(names(), given(&["x:3"])).is_err());
    }

    #[test]
    fn a_line_in_no_paragraph_lists_where_the_paragraphs_start() {
        use crate::bindings::aula::engine::types::{Location, ParagraphText};
        let paragraph = |line| ParagraphText {
            place: Some(Location { file: "chapter.ts".into(), line, col: 3 }),
            notes: vec![],
            says: vec![],
            moves: vec![],
            embeds: vec![],
        };
        let text = |lines: &[u32]| ChapterText {
            place: None,
            heading: String::new(),
            heading_spoken: String::new(),
            heading_plain: vec![],
            heading_readers: vec![],
            metaphor: String::new(),
            paragraphs: lines.iter().map(|&l| paragraph(l)).collect(),
        };
        assert_eq!(paragraph_cue(text(&[5, 9]), "intro".into(), 10).ok(), Some(2));
        let d = paragraph_cue(text(&[5, 9, 14]), "intro".into(), 2).unwrap_err();
        assert_eq!(
            d.message,
            "line 2 of intro is in no paragraph; the paragraphs start at lines 5, 9 and 14"
        );
        let one = paragraph_cue(text(&[5]), "intro".into(), 2).unwrap_err();
        assert_eq!(
            one.message,
            "line 2 of intro is in no paragraph; the paragraphs start at lines 5"
        );
    }
}
