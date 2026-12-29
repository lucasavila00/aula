//! The check of one video: what it asks of the passes of the chapters, and what it makes of their results.

use std::collections::HashMap;

use aula_contract::NarrationLanguage;
use aula_diagnostic::Diagnostic;
use aula_narration::chapters::{ChaptersToCheck, CheckedChapters, DrawKeeps};
use aula_script::narration::Kind;

use crate::model::{video_check, video_findings};
use crate::steps::LoadedVideo;
use crate::targets::{RunPlan, paragraph_cue, unique};
use crate::types::{
    ChapterBytes, ChapterDrawn, ChapterFindings, CheckOptions, CheckTarget, CheckedChapter,
    CheckedVideo, SnapshotBytes, SnapshotChapter, SnapshotVideo,
};

/// The drawing of a chapter, and its bytes: its scene. A check that keeps only the timeline has none.
pub type Drawing = (ChapterDrawn, Vec<Vec<u8>>);

/// The model of a video, and what its snapshot has: none after an error, and for a check that keeps only the timeline.
pub type Made = (CheckedVideo, Option<(SnapshotVideo, SnapshotBytes)>);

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
    /// Makes each warning an error.
    pub warnings_are_errors: bool,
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

    /// The model of the video. `drawn` has the drawing of each chapter of `passes().draws`, or is empty after an error.
    ///
    /// # Errors
    ///
    /// The line of a target is in no paragraph, or the text of a chapter is not one.
    pub fn model(self, checked: CheckedChapters, drawn: Vec<Drawing>) -> Result<Made, Diagnostic> {
        let mut drawn: HashMap<u32, Drawing> = self.draws().into_iter().zip(drawn).collect();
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
        let chapters: Vec<_> = indexes
            .iter()
            .map(|&index| {
                let (findings, text, timeline, pace) = run_of(index);
                let of = |all: &[String]| all.get(index as usize).cloned().unwrap_or_default();
                let (name, ambient_motion) = (of(&loaded.names), of(&loaded.ambient_motions));
                CheckedChapter { name, text, ambient_motion, findings, timeline, pace }
            })
            .collect();
        let mut targets = Vec::new();
        for target in &plan.targets {
            let Some(chapter) = indexes.iter().position(|&one| one == target.chapter) else {
                continue;
            };
            let text = chapters.get(chapter).and_then(|one| one.text.as_ref());
            let line = target.line.filter(|_| text.is_some());
            let cue = match (line, text) {
                (Some(line), Some(text)) => {
                    let name = loaded.names.get(target.chapter as usize);
                    Some(paragraph_cue(text, name.map_or("", String::as_str), line)?)
                }
                _ => None,
            };
            targets.push(CheckTarget { chapter: chapter as u32, line, cue });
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
                targets,
                script: script.cues.clone(),
                scope: plan.chapters,
                unclear: script.unclear,
                warnings_are_errors: self.warnings_are_errors,
                open_moves_are_errors: self.open_moves_are_errors,
            },
        );
        let title = bytes.remove(&0).and_then(|own| own.into_iter().next());
        let Some(title_card) =
            title.filter(|_| model.errors == 0 && matches!(self.keeps, DrawKeeps::Files))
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
