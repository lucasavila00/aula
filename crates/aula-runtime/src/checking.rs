//! The commands that check a project: `aula check`, `aula timeline`, `aula preview` (`preview`), `aula export` (`export`), and
//! the check of `aula build`. The work is on a thread of its own. JavaScript does only the steps that run the code of the project: the first isolate lists the videos,
//! loads them and calls the rules of their themes (`ProjectStep`), and the other isolates do the steps of the chapters
//! (`chapters`).

mod export;
mod preview;
mod saving;

use std::collections::{BTreeSet, HashSet};
use std::path::Path;
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;

use aula_check::modules::{
    PlacedVideo, ProjectInfo, part_findings, repository_facts, static_chapters,
};
use aula_check::run::{check_error_json, end, timeline_json};
use aula_check::snapshot::snapshot;
use aula_check::steps::{
    BuildCheck, BuildSave, CheckFinding, ListedProject, ListedVideo, LoadStep, LoadedVideo,
    ProjectChecked, ProjectStep, RuleFindings, RulesStep, SavedFiles,
};
use aula_check::targets::{RunPlan, VideoRun, run_targets, run_videos};
use aula_check::text::timeline_text;
use aula_check::types::{ChapterDrawn, CheckEnd, CheckRun, CheckedVideo, VideoOutcome};
use aula_check::video::{Drawing, Made, VideoToCheck};
use aula_command::{Command, CommandName};
use aula_contract::Finding;
use aula_diagnostic::{Diagnostic, Severity, report};
use aula_narration::chapters::DrawKeeps;
use aula_site::catalog;
use aula_site::link_id::{self, LinkedVideo, Random};
use aula_site::modules::TypesVideos;
use aula_site::paths::resolve;
use serde::de::DeserializeOwned;

use crate::chapters::{Checked, Failed, Steps, checked, guarded, narrator, of_json, pool_of};
use crate::host::{self, Either, Failure, look};
use crate::isolates::{Pool, Stepped};
use crate::jobs;
use crate::limits::Own;
use crate::outside::{self, First, keep_function};
use crate::project::{self, Project};
use crate::run::{Printed, State, call, load, settle};
use crate::voice::Narrator;
use crate::{Files, Kept, Kind};

/// Gets a line of a long check: one of its progress, or with `working` one that says only that it goes on.
pub type Tell = Arc<dyn Fn(&mut v8::PinScope<'_, '_>, &str, bool) + Send + Sync>;

/// The thread of the check of a project.
pub struct Checking {
    first: First,
    /// The kept function that does a `ProjectStep`: none for a check of a video that JavaScript loaded.
    steps: Option<u32>,
    pool: Arc<Pool>,
    project: Arc<Project>,
    files: Arc<dyn Files>,
    version: Arc<str>,
    narrator: Narrator,
    kept: Arc<Kept>,
    own: Own,
    tell: Option<Tell>,
    /// What the code of the chapters wrote, in the order of the videos.
    printed: Mutex<Vec<Printed>>,
}

/// What a thread of `Checking` needs of the first isolate.
pub struct Start {
    steps: Option<u32>,
    pool: Arc<Pool>,
    project: Arc<Project>,
    files: Arc<dyn Files>,
    version: Arc<str>,
    narrator: Narrator,
    kept: Arc<Kept>,
    own: Own,
}

impl Start {
    /// `steps` is the function that does a `ProjectStep`. The voice of the project starts here: its load overlaps the load of
    /// the videos.
    pub fn new<'s>(
        scope: &mut v8::PinScope<'s, '_>,
        steps: impl Into<Option<v8::Local<'s, v8::Function>>>,
    ) -> Result<Self, Failure> {
        let steps = steps.into().map(|steps| keep_function(scope, steps));
        let state = State::of(scope);
        let closed = || "no project is open".to_owned();
        Ok(Self {
            steps,
            pool: pool_of(state).ok_or_else(closed)?,
            project: state.project.get().cloned().ok_or_else(closed)?,
            narrator: narrator(state)?,
            kept: Arc::clone(&state.kept),
            own: state.own.clone(),
            files: Arc::clone(&state.files),
            version: Arc::clone(&state.version),
        })
    }

    /// The check, on its thread.
    pub fn on(self, first: First, tell: Option<Tell>) -> Checking {
        let Self { steps, pool, project, files, version, narrator, kept, own } = self;
        let printed = Mutex::default();
        Checking { first, steps, pool, project, files, version, narrator, kept, own, tell, printed }
    }
}

/// A listed project, and the ids of the videos of the command, in their order.
struct Selected {
    project: ListedProject,
    ids: Vec<String>,
}

impl Selected {
    /// The listed videos of the command.
    fn videos(&self) -> impl Iterator<Item = &ListedVideo> {
        let of = |id: &String| self.project.videos.iter().find(|video| video.id == *id);
        self.ids.iter().filter_map(of)
    }

    /// The id of the video of a command that needs one.
    fn one(&self) -> Result<&str, Failed> {
        let id = self.ids.first().map(String::as_str);
        id.ok_or_else(|| Failed::Isolate("no video".to_owned()))
    }
}

/// A video whose load ended: with its thumbnail, or its errors. They are empty for a video that has the error of the one
/// before it: a stopped engine.
type Loaded = Result<(LoadedVideo, Vec<u8>), Vec<Diagnostic>>;

/// What a check of a project checks.
struct Scope<'a> {
    /// The targets `<chapter>` or `<chapter>:<line>` of one video: the whole videos when none.
    given: &'a [String],
    /// `--video <id>`.
    only: Option<&'a str>,
    build: BuildCheck,
}

fn ended() -> Failed {
    Failed::Isolate("the run ended".to_owned())
}

/// The errors of `failed`.
pub fn problems(failed: Failed) -> Vec<Diagnostic> {
    match failed {
        Failed::Problems(problems) => problems,
        Failed::Isolate(error) => vec![Diagnostic::error(error).code("thrown")],
    }
}

/// The name of a folder.
fn base_name(folder: &str) -> &str {
    folder.rsplit('/').next().unwrap_or(folder)
}

/// The names of the chapters before their modules load: their numbers, the title card first.
fn numbers(video: Option<&ListedVideo>) -> Vec<String> {
    let count = video.map_or(0, |video| video.chapters);
    (0..=count).map(|chapter| chapter.to_string()).collect()
}

/// `problems` as the metadata file of a build has them. `chapter` is that of a problem that names none.
fn findings_of<'a>(
    video: Option<&str>,
    chapter: Option<u32>,
    problems: impl IntoIterator<Item = &'a Diagnostic>,
) -> Vec<CheckFinding> {
    let one = |problem: &Diagnostic| {
        let mut finding = Finding::from(problem.clone());
        finding.video = video.map(str::to_owned);
        finding.chapter_number = finding.chapter_number.or(chapter);
        finding.fix = finding.fix.filter(|fix| !fix.is_empty());
        CheckFinding { severity: problem.severity, finding }
    };
    problems.into_iter().map(one).collect()
}

/// The findings of a project that does not load. They have no video: the file says where each one is.
pub fn load_findings(problems: &[Diagnostic]) -> Vec<CheckFinding> {
    findings_of(None, None, problems)
}

/// The findings of the video `model`: its own, then those of each chapter and of its items.
fn findings_of_model(model: &CheckedVideo) -> Vec<CheckFinding> {
    let mut all = findings_of(Some(&model.name), None, &model.findings);
    for (chapter, one) in (1..).zip(&model.chapters) {
        let own = one.findings.iter().chain(one.items.iter().flat_map(|item| &item.findings));
        all.extend(findings_of(Some(&model.name), Some(chapter), own));
    }
    all
}

/// The drawing that a step gave.
fn drawing((value, bytes): (Vec<u8>, Vec<Vec<u8>>)) -> Result<Drawing, Failed> {
    of_json::<ChapterDrawn>(&value).map(|drawn| (drawn, bytes))
}

/// The passes of the chapters of `video`, and its model.
fn made_of(steps: &Steps, narrator: &Narrator, video: VideoToCheck) -> Result<Made, Failed> {
    let Checked { chapters, drawn } = checked(steps, narrator, video.passes())?;
    let drawn = drawn.into_iter().map(drawing).collect::<Result<Vec<_>, _>>()?;
    Ok(video.model(chapters, drawn)?)
}

impl Checking {
    fn told(&self, line: String, working: bool) {
        if let Some(tell) = self.tell.clone() {
            self.first.tell(move |scope| tell(scope, &line, working));
        }
    }

    /// Does `step` in the first isolate: its value, its files, and whether it stopped the engine.
    fn step<T: DeserializeOwned>(
        &self,
        step: &ProjectStep<'_>,
    ) -> Result<(T, Vec<Vec<u8>>, bool), Failed> {
        let step = serde_json::to_string(step).map_err(|e| Failed::Isolate(e.to_string()))?;
        let steps = self.steps.ok_or_else(|| Failed::Isolate("no steps".to_owned()))?;
        let Stepped { value, bytes, last } =
            self.first.step(steps, step).map_err(Failed::Isolate)?;
        Ok((of_json(&value)?, bytes, last))
    }

    /// Gives the check of the types the videos of the command: from then on, the run waits for the types before it changes
    /// something.
    fn use_videos(&self, videos: TypesVideos) -> Result<(), Failed> {
        let used = self.first.ask(|scope| {
            if let Some(types) = &mut State::of(scope).types {
                types.use_videos(videos);
            }
        });
        used.ok_or_else(ended)
    }

    /// Lists the videos, and picks those of `command`. With `one`, it needs one video.
    fn select(
        &self,
        command: CommandName,
        only: Option<&str>,
        one: bool,
    ) -> Result<Selected, Failed> {
        let project: ListedProject = match self.step(&ProjectStep::List) {
            Ok((project, ..)) => project,
            Err(failed) => {
                // No video is known: the check of the types leaves out nothing.
                self.use_videos(TypesVideos { used: vec![], unused: vec![] })?;
                return Err(failed);
            }
        };
        let run = VideoRun {
            command: command.as_str().to_owned(),
            entry: self.project.declared.entry_name.clone(),
            playlist: !project.single,
            only: only.map(str::to_owned),
            one,
        };
        let ids = run_videos(run, project.videos.iter().map(|video| video.id.clone()).collect())?;
        let (used, unused): (Vec<_>, Vec<_>) =
            project.videos.iter().partition(|video| ids.contains(&video.id));
        let files = |videos: Vec<&ListedVideo>| {
            let files: BTreeSet<_> = videos.iter().map(|video| video.place.file.clone()).collect();
            files.into_iter().collect()
        };
        self.use_videos(TypesVideos { used: files(used), unused: files(unused) })?;
        Ok(Selected { project, ids })
    }

    /// Loads videos: each one, and whether a thumbnail stopped the engine.
    fn load(&self, step: LoadStep) -> Result<(Vec<Loaded>, bool), Failed> {
        let step = ProjectStep::Load(step);
        let (videos, bytes, last) =
            self.step::<Vec<Either<Vec<Diagnostic>, LoadedVideo>>>(&step)?;
        let bytes = bytes.into_iter().chain(std::iter::repeat_with(Vec::new));
        let of = |(video, bytes): (Either<_, _>, _)| video.result().map(|video| (video, bytes));
        Ok((videos.into_iter().zip(bytes).map(of).collect(), last))
    }

    /// Loads the video `id`, with only `chapters` when it has some.
    fn load_one(&self, id: &str, chapters: Option<Vec<u32>>) -> Result<LoadedVideo, Failed> {
        let step = LoadStep { videos: vec![id.to_owned()], chapters, thumbnails: false };
        let loaded = self.load(step)?.0.into_iter().next();
        let loaded = loaded.ok_or_else(|| Failed::Isolate("no video loaded".to_owned()))?;
        Ok(loaded.map_err(Failed::Problems)?.0)
    }

    /// Waits for the types: a command changes no file before they are correct.
    fn may_change(&self) -> Result<(), Failed> {
        let passes = self.first.ask(|scope| State::of(scope).all_types_pass());
        if passes == Some(true) { Ok(()) } else { Err(ended()) }
    }

    /// How many works of the drawing or of the voice run at the same time, as far as the cores and the free memory hold them.
    fn most(&self) -> Result<usize, Failed> {
        let most = self.first.ask(|scope| {
            let state = State::of(scope);
            state.jobs.at_once(state.free_memory())
        });
        Ok(most.ok_or_else(ended)? as usize)
    }

    /// Does `works` at the same time (`most`): what each one gave, in their order.
    fn at_once<T: Send>(
        &self,
        works: Vec<impl FnOnce() -> Result<T, Failed> + Send>,
    ) -> Result<Vec<T>, Failed> {
        let most = self.most()?;
        let made = jobs::at_once(&self.kept, self.own.run, most, || self.own.ended(), works);
        made.ok_or_else(ended)?.into_iter().collect()
    }

    /// What the code of the chapters wrote since the last call.
    fn take_printed(&self) -> Vec<Printed> {
        std::mem::take(&mut *self.printed.lock().unwrap_or_else(PoisonError::into_inner))
    }

    fn print(&self, printed: Vec<Printed>) {
        self.printed.lock().unwrap_or_else(PoisonError::into_inner).extend(printed);
    }

    /// The video `id` with the targets of `plan`.
    fn video(&self, id: &str, loaded: LoadedVideo, plan: RunPlan) -> VideoToCheck {
        let json = &self.project.declared.json;
        VideoToCheck {
            id: id.to_owned(),
            language: json.language,
            loaded,
            plan,
            parts: vec![],
            keeps: DrawKeeps::Timeline,
            warnings_are_errors: json.warnings_are_errors,
            open_moves_are_errors: false,
        }
    }

    /// `aula timeline`: the text, and whether it has no error.
    fn timeline(&self, command: &Command) -> Result<ProjectChecked, Failed> {
        let selected = self.select(command.name, command.video.as_deref(), true)?;
        let plan = run_targets(&numbers(selected.videos().next()), &command.positional)?;
        let chapters = plan.chapters.clone();
        let id = selected.one()?;
        let loaded = self.load_one(id, chapters)?;
        let plan = run_targets(&loaded.names, &command.positional)?;
        let video = VideoToCheck { warnings_are_errors: false, ..self.video(id, loaded, plan) };
        let steps = Steps::new(Arc::clone(&self.pool), video.id.clone(), None);
        let made = made_of(&steps, &self.narrator, video);
        self.print(steps.printed());
        let (model, _) = made?;
        let text = if command.json { timeline_json(&model) } else { timeline_text(&model) };
        let lines = text.strip_suffix('\n').unwrap_or(&text).split('\n').map(str::to_owned);
        let ok = model.errors == 0;
        Ok(ProjectChecked { lines: lines.collect(), ok, findings: vec![], snapshot: None })
    }

    /// The problem of the link id of each listed video.
    fn links(&self, project: &ListedProject) -> Result<Vec<Option<Diagnostic>>, Failed> {
        let linked = |video: &ListedVideo| LinkedVideo {
            id: video.id.clone(),
            link_id: video.link_id.clone(),
            place: Some(video.place.clone()),
        };
        let videos: Vec<_> = project.videos.iter().map(linked).collect();
        let random = || {
            let mut random = Random::default();
            getrandom::fill(&mut random).map(|()| random)
        };
        link_id::problems(&videos, self.project.declared.json.cloud.is_some(), random)
            .map_err(|error| Failed::Isolate(format!("the link ids: {error}")))
    }

    /// The listed videos with the chapters that loaded.
    fn placed(&self, selected: &Selected, loaded: &[Loaded]) -> Vec<PlacedVideo> {
        let chapters = |id: &String| {
            let at = selected.ids.iter().position(|one| one == id)?;
            let (video, _) = loaded.get(at)?.as_ref().ok()?;
            Some(video.chapters.clone())
        };
        let placed = |video: &ListedVideo| PlacedVideo {
            id: video.id.clone(),
            place: video.place.clone(),
            chapters: chapters(&video.id).unwrap_or_default(),
        };
        selected.project.videos.iter().map(placed).collect()
    }

    /// The findings of the link id and of the lazy parts of each video of the command.
    fn parts(
        &self,
        selected: &Selected,
        loaded: &[Loaded],
        placed: &[PlacedVideo],
    ) -> Result<Vec<Vec<Diagnostic>>, Failed> {
        let Project { cwd, declared, loader } = &*self.project;
        let modules = static_chapters(&loader.graph(), placed);
        let links = self.links(&selected.project)?;
        let of = |(at, id): (usize, &String)| {
            let listed = selected.project.videos.iter().position(|video| video.id == *id);
            let link = listed.and_then(|at| links.get(at).cloned().flatten());
            let modules = listed.and_then(|at| modules.get(at).cloned()).unwrap_or_default();
            let thumbnail = loaded.get(at).and_then(|one| one.as_ref().ok());
            let thumbnail = thumbnail.map(|(video, _)| video.thumbnail.clone()).unwrap_or_default();
            let parts =
                part_findings(modules, thumbnail, &declared.tree_root, cwd, &declared.folder);
            link.into_iter().chain(parts).collect()
        };
        Ok(selected.ids.iter().enumerate().map(of).collect())
    }

    /// The files of the project, from its folder, in their order. A name that starts with a dot, `node_modules` and a folder
    /// with an `aula.json` of its own are not of the project.
    fn files(&self) -> Result<Vec<String>, Failure> {
        let folder = Path::new(&self.project.declared.folder);
        let mut found = Vec::new();
        let mut folders = vec![String::new()];
        while let Some(inside) = folders.pop() {
            let at = folder.join(&inside);
            let entries = self.files.list(&at).map_err(|error| {
                Failure::of_file(&error, &format!("scandir '{}'", at.display()))
            })?;
            for (name, kind) in entries {
                if name.starts_with('.') || name == "node_modules" {
                    continue;
                }
                let path = if inside.is_empty() { name } else { format!("{inside}/{name}") };
                if kind != Kind::Folder {
                    found.push(path);
                } else if !matches!(
                    look(&*self.files, &folder.join(&path).join("aula.json"), true),
                    Ok(Some(_))
                ) {
                    folders.push(path);
                }
            }
        }
        found.sort();
        Ok(found)
    }

    /// The findings of the rules that run one time for all the videos. Those of the whole project need a check of whole
    /// videos.
    fn rules(
        &self,
        selected: &Selected,
        placed: &[PlacedVideo],
        whole: bool,
    ) -> Result<Vec<Diagnostic>, Failed> {
        let Project { cwd, declared, loader } = &*self.project;
        let Selected { project, ids } = selected;
        let other = project.videos.iter().filter(|video| !ids.contains(&video.id));
        let unchecked: HashSet<_> = other.map(|video| video.id.as_str()).collect();
        let all = unchecked.is_empty();
        let facts = if whole {
            let files = if all { Some(self.files()) } else { None };
            let files = files
                .transpose()
                .map_err(|failure| Diagnostic::error(failure.message).code("thrown"))?;
            let info = ProjectInfo {
                entry: &declared.entry_path,
                theme: &declared.theme_path,
                single_video: project.single,
                folder: &declared.folder,
                tree_root: &declared.tree_root,
                cwd,
                files,
                unchecked,
            };
            Some(repository_facts(&loader.graph(), placed, &info))
        } else {
            None
        };
        let step = RulesStep { videos: ids.clone(), facts: facts.as_ref() };
        let (RuleFindings { mut playlist, mut repository }, ..) =
            self.step(&ProjectStep::Rules(step))?;
        if let Some(facts) = facts.filter(|_| !all) {
            // No finding is in a file that only another video loads.
            let files: HashSet<_> = facts.files.iter().map(|file| &file.place.file).collect();
            repository
                .retain(|one| one.location.as_ref().is_none_or(|at| files.contains(&at.file)));
        }
        playlist.append(&mut repository);
        Ok(playlist)
    }

    /// Loads the videos of `selected` and checks them at the same time.
    fn project(&self, scope: &Scope<'_>, json: bool) -> Result<ProjectChecked, Failed> {
        let Scope { given, only, build } = scope;
        let whole = given.is_empty();
        let selected = self.select(CommandName::Check, *only, !whole)?;
        let declared = &self.project.declared;
        let warnings_are_errors = declared.json.warnings_are_errors;
        if build.prebuilt {
            let language = declared.json.language;
            let not_live = |video: &ListedVideo| catalog::not_live(&video.voices, language);
            let problems: Vec<_> = selected.videos().filter_map(not_live).collect();
            if !problems.is_empty() {
                return Err(Failed::Problems(problems));
            }
        }
        // Chapters need one video. A wrong one fails its check, and not the command.
        let plan = run_targets(&numbers(selected.videos().next()), given);
        let (loaded, stopped) = match plan {
            Err(problem) => (vec![Err(vec![problem])], false),
            Ok(plan) => {
                if whole {
                    self.told("drawing the thumbnails".to_owned(), false);
                }
                let videos = selected.ids.clone();
                match self.load(LoadStep { videos, chapters: plan.chapters, thumbnails: whole }) {
                    Err(failed) if !whole => (vec![Err(problems(failed))], false),
                    loaded => loaded?,
                }
            }
        };
        let placed = self.placed(&selected, &loaded);
        let parts = if whole {
            self.parts(&selected, &loaded, &placed)?
        } else {
            vec![vec![]; loaded.len()]
        };
        let count = selected.ids.len();
        let one = |(id, loaded, parts): (&String, Loaded, Vec<Diagnostic>)| {
            let (loaded, thumbnail) = match loaded {
                Ok(loaded) => loaded,
                Err(problems) => return (Err(problems), Vec::new()),
            };
            let working = self.tell.clone().map(|tell| -> Box<dyn Fn(String) + Send + Sync> {
                let (first, id) = (self.first.clone(), id.clone());
                Box::new(move |line| {
                    let (tell, line) = (Arc::clone(&tell), format!("{id}: {line}"));
                    first.tell(move |scope| tell(scope, &line, true));
                })
            });
            let steps = Steps::new(Arc::clone(&self.pool), id.clone(), working);
            let made = guarded(|| {
                let plan = run_targets(&loaded.names, given)?;
                let keeps = if build.snapshot { DrawKeeps::Files } else { DrawKeeps::Timeline };
                let video = VideoToCheck { parts, keeps, ..self.video(id, loaded, plan) };
                made_of(&steps, &self.narrator.another(), video)
            });
            let made = made.map(|(model, snapshot)| {
                let snapshot = snapshot.map(|(video, mut bytes)| {
                    bytes.thumbnail = thumbnail;
                    (video, bytes)
                });
                (model, snapshot)
            });
            (made.map_err(problems), steps.printed())
        };
        let ends: Vec<_> = thread::scope(|threads| {
            let videos = selected.ids.iter().zip(loaded).zip(parts);
            let running: Vec<_> = (1..)
                .zip(videos)
                .map(|(at, ((id, loaded), parts))| {
                    self.told(format!("checking {at}/{count} {id}"), false);
                    let one = &one;
                    (at, id, threads.spawn(move || one((id, loaded, parts))))
                })
                .collect();
            let end = |(at, id, thread): (usize, &String, thread::ScopedJoinHandle<'_, _>)| {
                let end = thread.join().unwrap_or_else(|panic| std::panic::resume_unwind(panic));
                self.told(format!("checked {at}/{count} {id}"), false);
                end
            };
            running.into_iter().map(end).collect()
        });
        let mut findings = Vec::new();
        let mut videos = Vec::new();
        let mut snapshots = Vec::new();
        for (id, (made, printed)) in selected.ids.iter().zip(ends) {
            self.print(printed);
            match made {
                Ok((model, snapshot)) => {
                    findings.extend(findings_of_model(&model));
                    snapshots.extend(snapshot);
                    videos.push(VideoOutcome::Checked { model: Box::new(model) });
                }
                Err(problems) if problems.is_empty() => {}
                Err(problems) => {
                    findings.extend(findings_of(Some(id), None, &problems));
                    videos.push(VideoOutcome::Failed { name: id.clone(), findings: problems });
                }
            }
        }
        let playlist = if stopped { vec![] } else { self.rules(&selected, &placed, whole)? };
        findings.extend(findings_of(None, None, &playlist));
        if warnings_are_errors {
            for one in &mut findings {
                one.severity = Severity::Error;
            }
        }
        let CheckEnd { lines, ok } = end(CheckRun {
            label: base_name(&declared.folder).to_owned(),
            videos,
            playlist,
            json,
            warnings_are_errors,
            site: build.site,
        });
        let snapshot = (ok && build.snapshot).then(|| snapshot(&self.version, &snapshots));
        Ok(ProjectChecked { lines, ok, findings, snapshot })
    }

    /// Does `work`: what it gives, and what the code of the chapters wrote.
    fn ends<T>(
        self,
        work: impl FnOnce(&Self) -> Result<T, Failed>,
    ) -> (Result<T, Failed>, Vec<Printed>) {
        let made = guarded(|| work(&self));
        (made, self.take_printed())
    }

    /// The check of `aula build`.
    pub fn of_build(self, build: BuildCheck) -> (Result<ProjectChecked, Failed>, Vec<Printed>) {
        self.ends(|run| run.project(&Scope { given: &[], only: None, build }, false))
    }

    /// The saved files of `aula build`.
    pub fn save_build(self, build: &BuildSave) -> (Result<SavedFiles, Failed>, Vec<Printed>) {
        self.ends(|run| run.saved(build))
    }

    fn of_command(
        self,
        cwd: &str,
        command: &Command,
    ) -> (Result<ProjectChecked, Failed>, Vec<Printed>) {
        self.ends(|run| match command.name {
            CommandName::Timeline => run.timeline(command),
            CommandName::Preview => run.preview(cwd, command),
            CommandName::Export => run.export(cwd, command),
            CommandName::Mix => run.mix(cwd, command),
            _ => {
                let only = command.video.as_deref();
                let build = BuildCheck::default();
                run.project(&Scope { given: &command.positional, only, build }, command.json)
            }
        })
    }
}

/// Runs `command`, `aula check`, `aula timeline`, `aula preview`, `aula export` or `aula mix`: the exit code. `entry` is the module of the program.
pub fn run(
    scope: &mut v8::PinScope<'_, '_>,
    entry: &str,
    command: &Command,
) -> Result<i32, String> {
    let folder =
        resolve(&State::of(scope).host.env().cwd, command.repository.as_deref().unwrap_or("."));
    let (made, printed) = made(scope, entry, command, &folder)?;
    let (text, code, message) = match made {
        Ok(ProjectChecked { lines, ok, .. }) => (text_of(&lines), i32::from(!ok), false),
        Err(problems) if command.json => {
            (format!("{}\n", check_error_json(base_name(&folder), problems)), 1, false)
        }
        Err(problems) => (report::text(&problems), 1, true),
    };
    say(State::of(scope), printed, &text, message).map_err(|failure| failure.message)?;
    Ok(code)
}

/// The text of `lines`.
fn text_of(lines: &[String]) -> String {
    lines.iter().map(|line| format!("{line}\n")).collect()
}

/// Writes what the code of the chapters wrote, then `text`, in place of the line of the progress.
fn say(state: &mut State, printed: Vec<Printed>, text: &str, message: bool) -> Result<(), Failure> {
    state.show(None)?;
    for Printed { message, text } in printed {
        state.say(&text, message)?;
    }
    if text.is_empty() { Ok(()) } else { state.say(text, message) }
}

/// What a command made: its lines or its errors, and what the code of the chapters wrote.
type Ended = (Result<ProjectChecked, Vec<Diagnostic>>, Vec<Printed>);

/// Opens the project `folder` and checks it for `command`.
fn made(
    scope: &mut v8::PinScope<'_, '_>,
    entry: &str,
    command: &Command,
    folder: &str,
) -> Result<Ended, String> {
    let failed = |failure: Failure| failure.message;
    if command.name == CommandName::Mix {
        State::of(scope).for_server();
    }
    let exports = load(scope, entry)?;
    State::of(scope).show(Some("loading the repository")).map_err(failed)?;
    if let Err(problems) = project::open(scope, folder, command.name, None).map_err(failed)? {
        return Ok((Err(problems), vec![]));
    }
    // `aula mix` checks no types: `aula build` did.
    if command.name != CommandName::Mix {
        State::of(scope).show(Some("checking the types")).map_err(failed)?;
    }
    let host = host::object(scope).into();
    State::of(scope).show(Some("loading the videos")).map_err(failed)?;
    let steps = call(scope, exports, "serve", &[host])?;
    let steps = v8::Local::<v8::Function>::try_from(steps)
        .map_err(|_| format!("serve of {entry} gave no function"))?;
    let start = Start::new(scope, steps).map_err(failed)?;
    let tell: Tell = Arc::new(|scope, line, working| {
        let state = State::of(scope);
        // A terminal that is closed does not stop the command.
        let _ = if working { state.working(line) } else { state.show(Some(line)) };
    });
    let (send, got) = channel();
    let command = command.clone();
    let cwd = State::of(scope).host.env().cwd;
    let promise = outside::on_thread(
        scope,
        move |first| start.on(first, Some(tell)).of_command(&cwd, &command),
        move |scope, promise, made| {
            let _ = send.send(made);
            let nothing = v8::undefined(scope).into();
            v8::Local::new(scope, promise).resolve(scope, nothing);
        },
    );
    settle(scope, promise.ok_or("V8 gives no promise")?)?;
    let (made, printed) = got.recv().map_err(|error| error.to_string())?;
    Ok((made.map_err(problems), printed))
}
