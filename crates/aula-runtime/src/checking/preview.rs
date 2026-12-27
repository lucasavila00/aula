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

use super::Checking;
use crate::chapters::{Checked, Failed, Steps, checked, is_error, of_json};
use crate::draw::{PICTURES_MEMORY, Pictures, Scene, make_folder, pictures, write};
use crate::host::remove;
use crate::order::{Layer, Order};
use crate::runner::in_order;

/// The end of the command after the errors of the thumbnail.
fn stopped(problems: Vec<Diagnostic>) -> CheckEnd {
    let problems: Vec<_> = problems.into_iter().filter(is_error).collect();
    CheckEnd { lines: report::error_lines(&problems), ok: false }
}

impl Checking {
    /// Writes the thumbnail of the video `id` into `<out>/thumbnail.png`: its path, or its problems.
    async fn thumbnail(
        &self,
        id: &str,
        out: &str,
    ) -> Result<Result<String, Vec<Diagnostic>>, Failed> {
        let thumbnail = match self.thumbnail_of(id).await?.0 {
            Ok(thumbnail) => thumbnail,
            Err(problems) => return Ok(Err(problems)),
        };
        self.may_change().await?;
        let files = &*self.files;
        make_folder(files, Path::new(out))?;
        let picture = thumbnail.scene.first_frame()?;
        Ok(Ok(write(files, &Path::new(out).join("thumbnail.png"), &picture)?))
    }

    /// `aula preview`: checks the chapters (all, or the given ones) and draws them on the predicted times of their narration
    /// into `<out>/<chapter>/` (or `<chapter>-L<line>/`, the frames of that paragraph): one still for each move, a motion
    /// still each half second, and the contact sheets. An error of a chapter stops it before it draws.
    pub(super) async fn preview(&self, cwd: &str, command: &Command) -> Result<CheckEnd, Failed> {
        let selected = self.select(command.name, command.video.as_deref(), true).await?;
        let listed = selected.videos().next();
        let listed = listed.ok_or_else(|| Failed::Isolate("no video".to_owned()))?;
        let (out, given) =
            command.positional.split_first().map_or(("", &[][..]), |(out, given)| (out, given));
        let (id, out) = (&listed.id, resolve(cwd, out));
        let (plan, with_thumbnail) = preview_targets(listed.chapters, given)?;
        if plan.targets.is_empty() {
            return Ok(match self.thumbnail(id, &out).await? {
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
            failed: loaded.findings.iter().any(is_error),
        };
        let steps = Steps::new(&self.pool, id, Order::first(Layer::Check), None);
        let made = checked(&steps, &self.narrator, check).await;
        self.print(steps.printed());
        let Checked { chapters: passes, drawn, .. } = made?;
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
            let jobs =
                preview_jobs(&plan.targets, &loaded.names, |chapter| texts.get(&chapter).cloned())?;
            self.may_change().await?;
            let mut pages = Vec::new();
            for job in &jobs {
                let folder = resolve(&out, &job.folder);
                remove(&*self.files, Path::new(&folder))?;
                let Some((timeline, scene)) = scenes.get(&job.chapter) else { continue };
                let sheets = preview_sheets(timeline, job.cue);
                if !sheets.is_empty() {
                    written.push(sheets_line(&folder, &sheets));
                }
                pages.extend(sheets.into_iter().map(|page| (scene, folder.clone(), page)));
            }
            let guides = !command.no_guides;
            // One job for each contact sheet, so that each thread that draws has work.
            let draws = pages.into_iter().enumerate().map(|(at, (scene, out, page))| {
                let order = Order { chapter: at, ..Order::first(Layer::Draw) };
                let (scene, files) = (Arc::clone(scene), Arc::clone(&self.files));
                let (project, stop) = (Arc::clone(&self.project), Arc::clone(&self.stop));
                self.runner.run(order, PICTURES_MEMORY, move || {
                    let job = Pictures { scene: &scene, out: &out, page, guides };
                    let file_of = |name: &str| project.file(name);
                    Ok(pictures(&*files, job, file_of, || stop.check())?)
                })
            });
            in_order(draws).await?;
            if with_thumbnail {
                match self.thumbnail(id, &out).await? {
                    Ok(file) => written.push(file),
                    Err(problems) => return Ok(stopped(problems)),
                }
            }
        }
        preview_end(id, loaded.findings, passes, timing, written)
            .map_err(|error| Failed::Isolate(format!("the text of a chapter: {error}")))
    }
}
