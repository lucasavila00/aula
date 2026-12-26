//! `aula preview`: the check of some chapters of a video, then their pictures as PNG files.

use std::collections::HashMap;
use std::path::Path;

use aula_check::preview::preview_end;
use aula_check::sheets::{PreviewDrawn, preview_sheets};
use aula_check::steps::{LoadStep, ProjectChecked, ProjectStep, ThumbnailDrawn, ThumbnailStep};
use aula_check::targets::{preview_jobs, preview_targets};
use aula_check::types::{CheckEnd, PreviewCheck};
use aula_command::Command;
use aula_diagnostic::{Diagnostic, Severity, report};
use aula_narration::chapters::{ChapterCheck, DrawKeeps};
use aula_site::paths::resolve;
use aula_stage::ChapterText;

use super::{Checking, ended, numbers};
use crate::chapters::{Checked, Failed, Steps, checked, of_json};
use crate::draw::{Pictures, Scene, make_folder, pictures, write};
use crate::host::{Failure, remove};
use crate::jobs;
use crate::run::State;

fn is_error(problem: &Diagnostic) -> bool {
    matches!(problem.severity, Severity::Error)
}

fn failed(failure: Failure) -> Failed {
    Failed::Isolate(failure.message)
}

/// The scene of a step whose bytes are `bytes`, with pictures that have the names `names`: none when the step gave no bytes.
fn scene_of(bytes: Vec<Vec<u8>>, names: Vec<String>) -> Option<Scene> {
    let mut bytes = bytes.into_iter();
    let scene = bytes.next()?;
    Some(Scene { bytes: scene, pictures: names.into_iter().zip(bytes).collect() })
}

/// The end of the command: `lines`, and whether it found no error.
fn end(CheckEnd { lines, ok }: CheckEnd) -> ProjectChecked {
    ProjectChecked { lines, ok, findings: vec![], snapshot: None }
}

/// The end of the command after the errors of the thumbnail.
fn stopped(problems: Vec<Diagnostic>) -> ProjectChecked {
    let problems: Vec<_> = problems.into_iter().filter(is_error).collect();
    let lines = report::text(&problems).lines().map(str::to_owned).collect();
    end(CheckEnd { lines, ok: false })
}

impl Checking {
    /// Waits for the types: a command changes no file before they are correct.
    fn may_change(&self) -> Result<(), Failed> {
        let passes = self.first.ask(|scope| State::of(scope).all_types_pass());
        if passes == Some(true) { Ok(()) } else { Err(ended()) }
    }

    /// Writes the thumbnail of the video `id` into `<out>/thumbnail.png`: its path, or its problems.
    fn thumbnail(&self, id: &str, out: &str) -> Result<Result<String, Vec<Diagnostic>>, Failed> {
        let step = ProjectStep::Thumbnail(ThumbnailStep { video: id });
        let (ThumbnailDrawn { diagnostics, pictures }, bytes, _) = self.step(&step)?;
        let Some(scene) = scene_of(bytes, pictures) else { return Ok(Err(diagnostics)) };
        self.may_change()?;
        let files = &*self.files;
        make_folder(files, Path::new(out)).map_err(failed)?;
        let picture = scene.first_frame().map_err(failed)?;
        write(files, &Path::new(out).join("thumbnail.png"), &picture).map(Ok).map_err(failed)
    }

    /// `aula preview`: checks the chapters (all, or the given ones) and draws them on the predicted times of their narration
    /// into `<out>/<chapter>/` (or `<chapter>-L<line>/`, the frames of that paragraph): one still for each move, a motion
    /// still each half second, and the contact sheets. An error of a chapter stops it before it draws.
    pub(super) fn preview(&self, cwd: &str, command: &Command) -> Result<ProjectChecked, Failed> {
        let selected = self.select(command.name, command.video.as_deref(), true)?;
        let listed = selected.videos().next();
        let listed = listed.ok_or_else(|| Failed::Isolate("no video".to_owned()))?;
        let (out, given) =
            command.positional.split_first().map_or(("", &[][..]), |(out, given)| (out, given));
        let (id, out) = (&listed.id, resolve(cwd, out));
        // The names of the chapters are in their modules.
        let targets = preview_targets(&numbers(Some(listed)), given)?;
        if targets.thumbnail_only {
            return Ok(match self.thumbnail(id, &out)? {
                Ok(file) => end(CheckEnd { lines: vec![file], ok: true }),
                Err(problems) => stopped(problems),
            });
        }
        let load = LoadStep {
            videos: vec![id.clone()],
            chapters: targets.chapters.clone(),
            thumbnails: false,
        };
        let loaded = self.load(load)?.0.into_iter().next();
        let loaded = loaded.ok_or_else(|| Failed::Isolate("no video loaded".to_owned()))?;
        let (loaded, _) = loaded.map_err(Failed::Problems)?;
        let names = loaded.names;
        let count = names.len() as u32;
        let chapters = targets.chapters.unwrap_or_else(|| (0..count).collect());
        let check = ChapterCheck {
            video: id.clone(),
            language: self.project.declared.json.language,
            text: loaded.text,
            count: count.saturating_sub(1),
            chapters: chapters.clone(),
            draws: chapters.clone(),
            keeps: DrawKeeps::Pictures,
            failed: loaded.findings.iter().any(is_error),
        };
        let steps = Steps::new(self.pool.clone(), id.clone(), None);
        let made = checked(&steps, &self.narrator.another(), check);
        self.print(steps.printed());
        let Checked { chapters: passes, drawn } = made?;
        let mut timing = HashMap::new();
        let mut scenes = HashMap::new();
        for (chapter, (value, bytes)) in chapters.into_iter().zip(drawn) {
            let PreviewDrawn { diagnostics, timeline, pictures } = of_json(&value)?;
            timing.insert(chapter, diagnostics);
            if let Some(drawn) = timeline.zip(scene_of(bytes, pictures)) {
                scenes.insert(chapter, drawn);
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
        let (mut written, mut thumbnail) = (Vec::new(), None);
        if passes.timed {
            let jobs = preview_jobs(&names, given, |chapter| texts.get(&chapter).cloned())?;
            self.may_change()?;
            let mut pages = Vec::new();
            for job in &jobs {
                let folder = resolve(&out, &job.folder);
                remove(&*self.files, Path::new(&folder)).map_err(failed)?;
                let Some((timeline, scene)) = scenes.get(&job.chapter) else { continue };
                let sheets = preview_sheets(timeline, job.cue);
                pages.extend(sheets.into_iter().map(|page| (scene, folder.clone(), page)));
            }
            let guides = !command.no_guides;
            // One job for each contact sheet, so that each thread that draws has work.
            let draws = pages.into_iter().map(|(scene, out, page)| {
                move || {
                    let job = Pictures { scene, out: &out, page, guides };
                    pictures(&*self.files, job, |name| self.project.file(name), || self.goes_on())
                }
            });
            written = self.at_once(draws.collect())?;
            if targets.thumbnail {
                match self.thumbnail(id, &out)? {
                    Ok(file) => thumbnail = Some(file),
                    Err(problems) => return Ok(stopped(problems)),
                }
            }
        }
        let check = PreviewCheck { name: id.clone(), findings: loaded.findings, checked: passes };
        preview_end(check, timing, written, thumbnail)
            .map(end)
            .map_err(|error| Failed::Isolate(format!("the text of a chapter: {error}")))
    }

    /// An error when the run ended.
    fn goes_on(&self) -> Result<(), Failure> {
        if self.own.ended() { Err("the run ended".to_owned().into()) } else { Ok(()) }
    }

    /// Does `draws` at the same time, as far as the cores and the free memory hold them: what each one gave, in their order.
    fn at_once<T: Send>(
        &self,
        draws: Vec<impl FnOnce() -> Result<T, Failure> + Send>,
    ) -> Result<Vec<T>, Failed> {
        let most = self.first.ask(|scope| {
            let state = State::of(scope);
            state.jobs.at_once(state.free_memory())
        });
        let most = most.ok_or_else(ended)? as usize;
        let made = jobs::at_once(&self.kept, self.own.run, most, || self.own.ended(), draws);
        made.ok_or_else(ended)?.into_iter().collect::<Result<_, _>>().map_err(failed)
    }
}
