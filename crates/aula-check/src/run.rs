//! What a command shows of a check. A [`Report`] has all its findings and notes. The text, the counts, the JSON, the exit code
//! and the line `next:` all come from its blocks, so they cannot say different things.

use aula_contract::{Finding, ItemKind};
use aula_diagnostic::report::{Limit, Printer, Under};
use aula_diagnostic::{Diagnostic, Severity, plural};
use serde::Serialize;

use crate::text::{entries, timeline_text};
use crate::types::{ChapterCheck, CheckRun, CheckedVideo, Pace, VideoLength, WordNote};

/// The most findings of one code that a command prints of a video.
const MOST_OF_A_CODE: usize = 5;

/// The end of a command.
#[derive(Clone, Debug)]
pub struct CheckEnd {
    lines: Vec<String>,
    ok: bool,
}

impl CheckEnd {
    /// The end of a command that did its work and has no finding to show: it prints `lines`.
    #[must_use]
    pub fn done(lines: Vec<String>) -> Self {
        Self { lines, ok: true }
    }

    /// The same end after its lines are printed: `lines` are the next ones.
    #[must_use]
    pub fn then(self, lines: Vec<String>) -> Self {
        Self { lines, ..self }
    }

    /// The lines that it prints.
    #[must_use]
    pub fn lines(&self) -> &[String] {
        &self.lines
    }

    /// Whether it shows no error.
    #[must_use]
    pub fn ok(&self) -> bool {
        self.ok
    }
}

/// The findings and the notes that a command shows. Each warning is an error here when the project asks for it.
#[derive(Clone, Debug)]
pub struct Report {
    name: String,
    local_ids: Vec<String>,
    types: Vec<Diagnostic>,
    videos: Vec<CheckedVideo>,
    project: Vec<Diagnostic>,
}

/// The findings and the notes of one video, or those that no video has.
struct Block<'a> {
    local_id: Option<&'a str>,
    /// Each finding, with the number of the chapter that has it.
    findings: Vec<(Option<u32>, &'a Diagnostic)>,
    notes: Vec<&'a WordNote>,
}

impl<'a> Block<'a> {
    fn of_no_video(findings: &'a [Diagnostic]) -> Self {
        let findings = findings.iter().map(|one| (None, one)).collect();
        Self { local_id: None, findings, notes: vec![] }
    }

    /// Those of `video`, in the order of its timeline: its own, then for each chapter its own and those of its items.
    fn of_video(video: &'a CheckedVideo) -> Self {
        let mut findings: Vec<_> = video.findings.iter().map(|one| (None, one)).collect();
        let mut notes: Vec<_> = video.notes.iter().collect();
        for chapter in &video.chapters {
            let items = chapter.items.iter().flat_map(|item| &item.findings);
            let own = chapter.findings.iter().chain(items);
            findings.extend(own.map(|one| (Some(chapter.number), one)));
            notes.extend(chapter.notes.iter().chain(chapter.items.iter().flat_map(|i| &i.unclear)));
        }
        Self { local_id: Some(&video.local_id), findings, notes }
    }

    /// Its lines. Those of a video have a limit for each code, and the JSON of its check gives all.
    fn lines(&self, printer: &mut Printer) -> Vec<String> {
        let found = self.findings.iter().map(|(_, one)| *one);
        let entries = entries(found, self.notes.iter().copied());
        let all = self.local_id.map(|local_id| format!("aula check --video {local_id} --json"));
        let limit = all.as_deref().map(|all| Limit { of_a_code: MOST_OF_A_CODE, all });
        printer.lines(&entries, Under::default(), limit)
    }

    fn is_empty(&self) -> bool {
        self.findings.is_empty() && self.notes.is_empty()
    }

    fn has_error(&self) -> bool {
        self.findings.iter().any(|(_, one)| one.is_error())
    }
}

/// How many errors, warnings and notes a command shows.
struct Counts {
    errors: usize,
    warnings: usize,
    notes: usize,
}

impl Counts {
    fn of(blocks: &[Block<'_>]) -> Self {
        let all = blocks.iter().map(|block| block.findings.len()).sum::<usize>();
        let errors = blocks.iter().flat_map(|block| &block.findings);
        let errors = errors.filter(|(_, one)| one.is_error()).count();
        let notes = blocks.iter().map(|block| block.notes.len()).sum();
        Self { errors, warnings: all - errors, notes }
    }

    /// `1 error, 2 warnings, 3 notes`, with `open_moves` before the notes when the command shows them.
    fn text(&self, open_moves: Option<usize>) -> String {
        let mut all = vec![
            plural(self.errors, "error", "errors"),
            plural(self.warnings, "warning", "warnings"),
        ];
        all.extend(open_moves.map(|count| plural(count, "open move", "open moves")));
        all.push(plural(self.notes, "note", "notes"));
        all.join(", ")
    }
}

/// Whether `video` has an error.
#[must_use]
pub fn has_error(video: &CheckedVideo) -> bool {
    Block::of_video(video).has_error()
}

/// The number of open moves that `video` shows.
fn open_moves(video: &CheckedVideo) -> usize {
    let items = video.chapters.iter().flat_map(|chapter| &chapter.items);
    items.filter(|item| matches!(item.kind, ItemKind::Open)).count()
}

/// `aula check --json`: the counts, and all the findings and the notes of the run.
#[derive(Serialize)]
struct CheckJson<'a> {
    /// The name of the project.
    name: &'a str,
    errors: usize,
    warnings: usize,
    findings: Vec<InVideo<'a, &'a Diagnostic>>,
    notes: Vec<InVideo<'a, &'a WordNote>>,
}

/// A finding or a note, with the `localId` of its video. A finding of the project has none.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InVideo<'a, T> {
    #[serde(skip_serializing_if = "Option::is_none")]
    local_id: Option<&'a str>,
    #[serde(flatten)]
    of: T,
}

/// `aula timeline --json`: the video, and the counts of what it shows. `findings` and `notes` are those that no chapter owns.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TimelineJson<'a> {
    local_id: &'a str,
    title: &'a str,
    errors: usize,
    warnings: usize,
    open_moves: usize,
    findings: Vec<&'a Diagnostic>,
    notes: &'a [WordNote],
    chapters: &'a [ChapterCheck],
    video: Option<&'a Pace>,
    length: Option<&'a VideoLength>,
}

/// `findings` with each warning as an error.
fn as_errors(findings: &mut [Diagnostic]) {
    for one in findings {
        one.severity = Severity::Error;
    }
}

impl Report {
    /// The report of `run`.
    #[must_use]
    pub fn new(run: CheckRun) -> Self {
        let CheckRun {
            label: name,
            local_ids,
            mut types,
            mut videos,
            playlist: mut project,
            warnings_are_errors,
        } = run;
        if warnings_are_errors {
            as_errors(&mut types);
            as_errors(&mut project);
            for video in &mut videos {
                as_errors(&mut video.findings);
                for chapter in &mut video.chapters {
                    as_errors(&mut chapter.findings);
                    chapter.items.iter_mut().for_each(|item| as_errors(&mut item.findings));
                }
            }
        }
        Self { name, local_ids, types, videos, project }
    }

    /// The report of a command that needs one video. `types` are the findings of the types of the command.
    #[must_use]
    pub fn of_video(types: Vec<Diagnostic>, video: CheckedVideo) -> Self {
        let local_ids = vec![video.local_id.clone()];
        Self { name: String::new(), local_ids, types, videos: vec![video], project: vec![] }
    }

    /// The report of the project `name` whose command `problems` stopped.
    #[must_use]
    pub fn of_problems(name: &str, problems: Vec<Diagnostic>) -> Self {
        let name = name.to_owned();
        Self { name, local_ids: vec![], types: vec![], videos: vec![], project: problems }
    }

    /// All that the command shows: the findings of the types, those of each video in their order, then those of the project.
    fn blocks(&self) -> Vec<Block<'_>> {
        let mut blocks = vec![Block::of_no_video(&self.types)];
        blocks.extend(self.videos.iter().map(Block::of_video));
        blocks.push(Block::of_no_video(&self.project));
        blocks
    }

    /// The end of a command that prints `lines`: this is the only place that makes an end with an error.
    fn end(&self, lines: Vec<String>) -> CheckEnd {
        CheckEnd { lines, ok: !self.blocks().iter().any(Block::has_error) }
    }

    /// `aula check --json`.
    #[must_use]
    pub fn check_json(&self) -> CheckEnd {
        let blocks = self.blocks();
        let Counts { errors, warnings, .. } = Counts::of(&blocks);
        let (mut findings, mut notes) = (vec![], vec![]);
        for Block { local_id, findings: found, notes: of_block } in blocks {
            findings.extend(found.into_iter().map(|(_, of)| InVideo { local_id, of }));
            notes.extend(of_block.into_iter().map(|of| InVideo { local_id, of }));
        }
        self.end(vec![json_text(&CheckJson {
            name: &self.name,
            errors,
            warnings,
            findings,
            notes,
        })])
    }

    /// `aula check`. A clean video prints no line, and the last count line gives the totals of the project. With `next`, a run
    /// that is not clean can end with a `next:` line.
    #[must_use]
    pub fn check(&self, next: bool) -> CheckEnd {
        let blocks = self.blocks();
        let mut printer = Printer::default();
        let mut lines = Vec::new();
        for block in blocks.iter().filter(|block| !block.is_empty()) {
            lines.extend(block.lines(&mut printer));
            if let Some(local_id) = block.local_id {
                let counts = Counts::of(std::slice::from_ref(block));
                lines.push(format!("{local_id}: {}", counts.text(None)));
            }
        }
        let videos = plural(self.local_ids.len(), "video", "videos");
        lines.push(format!("{}: {videos}, {}", self.name, Counts::of(&blocks).text(None)));
        lines.extend(self.next(&blocks).filter(|_| next));
        self.end(lines)
    }

    /// The line with the command to run after `aula check`: it shows each error again, or more about a finding of a video.
    fn next(&self, blocks: &[Block<'_>]) -> Option<String> {
        let wrong: Vec<_> = blocks.iter().filter(|block| block.has_error()).collect();
        if wrong.is_empty() {
            let mut of_videos = blocks.iter().filter(|block| !block.is_empty());
            let first = of_videos.find_map(|block| block.local_id)?;
            return Some(format!("next: aula timeline --video {first}"));
        }
        let video = match (&self.local_ids[..], &wrong[..]) {
            ([only], _) => Some(only.as_str()),
            (_, [one]) => one.local_id,
            _ => None,
        };
        let video = video.map(|local_id| format!(" --video {local_id}")).unwrap_or_default();
        Some(format!("next: fix the first error of each file, then run aula check{video}"))
    }

    /// The last line of a command that needs one video: the counts, with the open moves.
    fn count_line(&self) -> String {
        let open_moves = self.videos.iter().map(open_moves).sum();
        let counts = Counts::of(&self.blocks()).text(Some(open_moves));
        format!("{}: {counts}", self.local_ids.concat())
    }

    /// `aula timeline`, or `aula timeline --json`.
    #[must_use]
    pub fn timeline(&self, json: bool) -> CheckEnd {
        let text = |video| {
            if json {
                self.timeline_json(video)
            } else {
                timeline_text(&self.types, video, &self.count_line())
            }
        };
        self.end(self.videos.iter().map(text).collect())
    }

    fn timeline_json(&self, video: &CheckedVideo) -> String {
        let Counts { errors, warnings, .. } = Counts::of(&self.blocks());
        json_text(&TimelineJson {
            local_id: &video.local_id,
            title: &video.title,
            errors,
            warnings,
            open_moves: open_moves(video),
            findings: self.types.iter().chain(&video.findings).collect(),
            notes: &video.notes,
            chapters: &video.chapters,
            video: video.video.as_ref(),
            length: video.length.as_ref(),
        })
    }

    /// `aula preview`: the findings and the notes, `written` (one line for each chapter folder, and the thumbnail), and the
    /// count line.
    #[must_use]
    pub fn preview(&self, written: Vec<String>) -> CheckEnd {
        let mut printer = Printer::default();
        let mut lines = Vec::new();
        for block in self.blocks() {
            lines.extend(block.lines(&mut printer));
        }
        lines.extend(written);
        lines.push(self.count_line());
        self.end(lines)
    }

    /// The errors and the warnings, as the result of `aula build-cloud` has them.
    #[must_use]
    pub fn findings(&self) -> (Vec<Finding>, Vec<Finding>) {
        let (mut errors, mut warnings) = (vec![], vec![]);
        for Block { local_id, findings, .. } in self.blocks() {
            for (chapter, one) in findings {
                let mut finding = Finding::from(one.clone());
                finding.video = local_id.map(str::to_owned);
                finding.chapter_number = finding.chapter_number.or(chapter);
                finding.fix = finding.fix.filter(|fix| !fix.is_empty());
                if one.is_error() { &mut errors } else { &mut warnings }.push(finding);
            }
        }
        (errors, warnings)
    }
}

/// `value` as JSON.
fn json_text(value: &impl Serialize) -> String {
    serde_json::to_string_pretty(value).expect("the value is JSON")
}
