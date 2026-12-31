//! The check of one video: what it asks of the passes of the chapters, and what it makes of their results.

use std::collections::HashMap;

use aula_contract::NarrationLanguage;
use aula_diagnostic::Diagnostic;
use aula_narration::script::{Script, VideoText};
use aula_script::narration::Kind;
use aula_timing::ChapterText;
use serde_json::Value;

use crate::model::{video_check, video_findings};
use crate::run::has_error;
use crate::steps::{DrawKeeps, LoadedVideo};
use crate::targets::{RunPlan, RunTarget, paragraph_cue, unique};
use crate::types::{
    ChapterBytes, ChapterDrawn, ChapterFindings, ChapterPart, CheckOptions, CheckedChapter,
    CheckedVideo, SnapshotBytes, SnapshotChapter, SnapshotVideo,
};

/// The drawing of a chapter, and its bytes: its scene. A check that keeps only the timeline has none.
pub type Drawing = (ChapterDrawn, Vec<Vec<u8>>);

/// The model of a video, and what its snapshot has: none after an error, and for a check that keeps only the timeline.
pub type Made = (CheckedVideo, Option<(SnapshotVideo, SnapshotBytes)>);

/// The part of the chapter `number` that `targets` name: none when one of them is the whole chapter, or when the chapter did not
/// load. `text` and `name` are those of the chapter.
fn part_of(
    targets: &[RunTarget],
    number: u32,
    text: Option<&ChapterText>,
    name: &str,
) -> Result<Option<ChapterPart>, Diagnostic> {
    let Some(text) = text else { return Ok(None) };
    let own: Vec<_> = targets.iter().filter(|one| one.chapter == number).collect();
    let lines = own.iter().filter_map(|one| one.line);
    let paragraphs = lines.clone().map(|line| paragraph_cue(text, name, line));
    let paragraphs = paragraphs.collect::<Result<_, _>>()?;
    let first = lines.min().filter(|_| own.iter().all(|one| one.line.is_some()));
    Ok(first.map(|line| ChapterPart { line, paragraphs }))
}

/// The chapters of a video to check: they are read and run in order with no clock, and then drawn on the predicted times of
/// their narration.
#[derive(Clone, Debug)]
pub struct ChaptersToCheck {
    /// The text of the video with no chapter.
    pub text: VideoText,
    /// The number of chapters of the video, with no title card.
    pub count: u32,
    /// The chapters to check.
    pub chapters: Vec<u32>,
    /// The chapters to draw.
    pub draws: Vec<u32>,
    /// What each drawing gives.
    pub keeps: DrawKeeps,
    /// Whether the video has an error of its own: then nothing is drawn.
    pub failed: bool,
}

/// What the check of the chapters of a video gives, next to the drawings.
#[derive(Clone, Debug)]
pub struct CheckedChapters {
    /// Each checked chapter, in the order of the chapters.
    pub chapters: Vec<CheckedPasses>,
    /// The narration script of the video. A chapter that did not load or is not checked has only an empty heading.
    pub script: Script,
    /// Whether the chapters have their times: with an error, they have none.
    pub timed: bool,
}

/// What each pass of the check of a chapter gave.
#[derive(Clone, Debug)]
pub struct CheckedPasses {
    /// The index of the chapter.
    pub chapter: u32,
    /// Its text, or none for the title card and for a chapter that did not load.
    pub text: Option<Value>,
    /// The findings of its read.
    pub read: Vec<Diagnostic>,
    /// The problems of its text.
    pub rules: Vec<Diagnostic>,
    /// The findings of its run in order.
    pub order: Option<Vec<Diagnostic>>,
    /// An error for each cue with no word that the narrator can say.
    pub unspoken: Vec<Diagnostic>,
}

/// A video to check.
#[derive(Clone, Debug)]
pub struct VideoToCheck {
    /// Its `localId`.
    pub local_id: String,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// What its load gave.
    pub loaded: LoadedVideo,
    /// The targets.
    pub plan: RunPlan,
    /// The findings of its link id and of its lazy parts.
    pub parts: Vec<Diagnostic>,
    /// What each drawing gives.
    pub keeps: DrawKeeps,
    /// Makes each open move an error: false for `aula timeline`, the tool to write them.
    pub open_moves_are_errors: bool,
}

impl VideoToCheck {
    /// The chapters to draw. The length of a video needs all of them, with the title card.
    fn draws(&self) -> Vec<u32> {
        match &self.plan.chapters {
            None => (0..self.loaded.names.len() as u32).collect(),
            Some(only) => only.iter().copied().filter(|&chapter| chapter > 0).collect(),
        }
    }

    /// The passes of the chapters that the check needs.
    #[must_use]
    pub fn passes(&self) -> ChaptersToCheck {
        let all = 0..self.loaded.names.len() as u32;
        let own = self.loaded.findings.iter().chain(&self.parts);
        ChaptersToCheck {
            text: self.loaded.text.clone(),
            count: self.loaded.last_chapter(),
            chapters: self.plan.chapters.clone().unwrap_or_else(|| all.collect()),
            draws: self.draws(),
            keeps: self.keeps,
            failed: own.into_iter().any(Diagnostic::is_error),
        }
    }

    /// The model of the video. `drawn` has the drawing of each chapter that has one, by its index.
    ///
    /// # Errors
    ///
    /// The line of a target is in no paragraph, or the text of a chapter is not one.
    pub fn model(
        self,
        checked: CheckedChapters,
        mut drawn: HashMap<u32, Drawing>,
    ) -> Result<Made, Diagnostic> {
        let CheckedChapters { chapters: passes, script, .. } = checked;
        let mut findings = HashMap::new();
        for one in passes {
            let chapter = one.chapter;
            let one = ChapterFindings::of(one)
                .map_err(|error| Diagnostic::error(format!("the text of a chapter: {error}")))?;
            findings.insert(chapter, one);
        }
        let Self { local_id, language, loaded, plan, parts, .. } = self;
        let mut bytes = HashMap::new();
        let mut run_of = |chapter: u32| {
            let (mut findings, text) = findings.remove(&chapter).unwrap_or_default();
            let drawn = drawn.remove(&chapter).map(|(drawn, own)| {
                bytes.insert(chapter, own);
                drawn
            });
            let ChapterDrawn { diagnostics, timeline, pace } = drawn.unwrap_or_default();
            findings.timing = diagnostics;
            (findings, text, timeline, pace)
        };
        let (title_card, _, title_timeline, _) = run_of(0);
        let indexes = unique(plan.targets.iter().map(|one| one.chapter).filter(|&i| i > 0));
        let mut chapters = Vec::with_capacity(indexes.len());
        for &number in &indexes {
            let (findings, text, timeline, pace) = run_of(number);
            let of = |all: &[String]| all.get(number as usize).cloned().unwrap_or_default();
            let (name, ambient_motion) = (of(&loaded.names), of(&loaded.ambient_motions));
            let part = part_of(&plan.targets, number, text.as_ref(), &name)?;
            chapters.push(CheckedChapter {
                number,
                name,
                text,
                ambient_motion,
                findings,
                timeline,
                pace,
                part,
            });
        }
        let mut drawn: Vec<_> = chapters
            .iter()
            .map(|one| {
                let Some(drawn) = &one.timeline else { return (vec![], f64::INFINITY) };
                let first = drawn.moves.first();
                let first = first.map_or(f64::INFINITY, |&frame| frame as f64 / drawn.clock.fps);
                (drawn.clips.clone(), first)
            })
            .collect();
        let findings = video_findings(loaded.findings, &script).into_iter().chain(parts).collect();
        let model = video_check(
            chapters,
            CheckOptions {
                local_id,
                title: loaded.title,
                findings,
                title_card,
                title_timeline,
                script: script.cues.clone(),
                scope: plan.chapters,
                unclear: script.unclear,
                open_moves_are_errors: self.open_moves_are_errors,
            },
        );
        let title = bytes.remove(&0).and_then(|own| own.into_iter().next());
        let Some(title_card) =
            title.filter(|_| !has_error(&model) && matches!(self.keeps, DrawKeeps::Files))
        else {
            return Ok((model, None));
        };
        let mut shown = Vec::new();
        for index in &indexes {
            let own = bytes.remove(index).and_then(|own| own.into_iter().next());
            let Some(scene) = own else { return Ok((model, None)) };
            shown.push(ChapterBytes { scene, clips: Vec::new() });
        }
        let cues = |index: u32| script.cues.get(index as usize).cloned().unwrap_or_default();
        let mut all = script.cues.iter().flatten();
        let first = all.find(|cue| matches!(cue.kind, Kind::Paragraph));
        let said = indexes.iter().zip(drawn.drain(..));
        let video = SnapshotVideo {
            checked: model.clone(),
            description: first.map(|cue| cue.text.clone()),
            language,
            look: loaded.look,
            title_script: cues(0),
            chapters: said
                .map(|(&index, (clips, first_move))| SnapshotChapter {
                    script: cues(index),
                    clips,
                    first_move,
                })
                .collect(),
        };
        // The caller adds the scenes of the thumbnail and of the default card, and the hashes of the clips.
        let bytes = SnapshotBytes { title_card, thumbnail: vec![], card: None, chapters: shown };
        Ok((model, Some((video, bytes))))
    }
}
