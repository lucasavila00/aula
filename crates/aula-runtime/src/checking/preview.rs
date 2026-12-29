//! `aula preview`: the check of some chapters of a video, then their pictures as PNG files.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use aula_check::preview::preview_end;
use aula_check::sheets::{PreviewDrawn, preview_sheets, sheets_line};
use aula_check::targets::{preview_jobs, preview_targets};
use aula_check::types::CheckEnd;
use aula_command::Command;
use aula_diagnostic::{Diagnostic, report};
use aula_narration::chapters::{ChaptersToCheck, DrawKeeps};
use aula_site::paths::resolve;
use aula_stage::ChapterText;
use cached_dag::in_order;

use super::Checking;
use crate::chapters::{Checked, Failed, Steps, checked, of_json};
use crate::draw::{Scene, make_folder, write};
use crate::host::remove;
use crate::nodes::{Place, run};

/// The end of the command after the errors of the thumbnail.
fn stopped(problems: Vec<Diagnostic>) -> CheckEnd {
    let problems: Vec<_> = problems.into_iter().filter(Diagnostic::is_error).collect();
    CheckEnd { lines: report::error_lines(&problems), ok: false }
}

impl Checking {
    /// Writes the thumbnail of the video `local_id` into `<out>/thumbnail.png`: its path, or its problems.
    async fn thumbnail(
        &self,
        local_id: &str,
        out: &str,
    ) -> Result<Result<String, Vec<Diagnostic>>, Failed> {
        let thumbnail = match self.thumbnail_of(local_id).await?.0 {
            Ok(thumbnail) => thumbnail,
            Err(problems) => return Ok(Err(problems)),
        };
        self.may_change().await?;
        let files = &*self.files;
        make_folder(files, Path::new(out))?;
        let picture = thumbnail.first_frame()?;
        Ok(Ok(write(files, &Path::new(out).join("thumbnail.png"), &picture)?))
    }

    /// `aula preview`: checks the chapters (all, or the given ones) and draws them on the predicted times of their narration
    /// into `<out>/<chapter>/` (or `<chapter>-L<line>/`, the frames of that paragraph): one still for each move, a motion
    /// still each half second, and the contact sheets. An error of a chapter stops it before it draws.
    pub(super) async fn preview(&self, cwd: &str, command: &Command) -> Result<CheckEnd, Failed> {
        let selected = self.select().await?;
        let listed = selected.one()?;
        let (out, given) =
            command.positional.split_first().map_or(("", &[][..]), |(out, given)| (out, given));
        let (local_id, out) = (&listed.local_id, resolve(cwd, out));
        let (plan, with_thumbnail) = preview_targets(self.project.video(local_id)?.count(), given)?;
        if plan.targets.is_empty() {
            return Ok(match self.thumbnail(local_id, &out).await? {
                Ok(file) => CheckEnd { lines: vec![file], ok: true },
                Err(problems) => stopped(problems),
            });
        }
        let loaded = self.load_one(&selected, plan.chapters.clone()).await?;
        let count = loaded.last_chapter();
        let chapters = plan.chapters.unwrap_or_else(|| (0..=count).collect());
        let check = ChaptersToCheck {
            text: loaded.text,
            count,
            chapters: chapters.clone(),
            draws: chapters.clone(),
            keeps: DrawKeeps::Pictures,
            failed: loaded.findings.iter().any(Diagnostic::is_error),
        };
        let steps = Steps::new(&self.runner, local_id, Place::default(), None);
        let made = checked(&steps, &self.speaker.narrator, check, |_, _| ()).await;
        self.print(steps.printed());
        let Checked { chapters: passes, drawn } = made?;
        let mut timing = HashMap::new();
        let mut scenes = HashMap::new();
        for (chapter, (value, bytes)) in chapters.into_iter().zip(drawn) {
            let PreviewDrawn { diagnostics, timeline, pictures } = of_json(&value)?;
            timing.insert(chapter, diagnostics);
            if let Some((timeline, scene)) = timeline.zip(Scene::of(bytes, pictures)) {
                scenes.insert(chapter, (timeline, Arc::new(scene)));
            }
        }
        let unspoken: Vec<_> =
            passes.chapters.iter().flat_map(|one| &one.unspoken).cloned().collect();
        if !unspoken.is_empty() {
            return Err(Failed::Problems(unspoken));
        }
        let mut texts = HashMap::new();
        for one in &passes.chapters {
            if let Some(text) = one.text.clone() {
                let text: ChapterText = serde_json::from_value(text)
                    .map_err(|error| Failed::Isolate(format!("the text of a chapter: {error}")))?;
                texts.insert(one.chapter, text);
            }
        }
        let mut written = Vec::new();
        if passes.timed {
            let previews =
                preview_jobs(&plan.targets, &loaded.names, |chapter| texts.get(&chapter).cloned())?;
            self.may_change().await?;
            let mut pages = Vec::new();
            for preview in &previews {
                let folder = resolve(&out, &preview.folder);
                remove(&*self.files, Path::new(&folder))?;
                let Some((timeline, scene)) = scenes.get(&preview.chapter) else { continue };
                let sheets = preview_sheets(timeline, preview.cue);
                if !sheets.is_empty() {
                    written.push(sheets_line(&folder, &sheets));
                }
                pages.extend(sheets.into_iter().map(|page| (scene, folder.clone(), page)));
            }
            let guides = !command.no_guides;
            // One `VideoNode` for each contact sheet, so that each thread that draws has work.
            let draws = pages.into_iter().enumerate().map(async |(at, (scene, out, page))| {
                let place = Place { chapter: at, ..Place::default() };
                run!(self.runner, place, Sheet { scene: Arc::clone(scene), out, page, guides })
            });
            in_order(draws).await?;
            if with_thumbnail {
                match self.thumbnail(local_id, &out).await? {
                    Ok(file) => written.push(file),
                    Err(problems) => return Ok(stopped(problems)),
                }
            }
        }
        preview_end(local_id, loaded.findings, passes, timing, written)
            .map_err(|error| Failed::Isolate(format!("the text of a chapter: {error}")))
    }
}
