//! The commands that check a project: `aula check`, `aula timeline`, `aula preview` (`preview`), `aula export` (`export`),
//! `aula build` (`building`) and `aula build-cloud` (`cloud`). The work is one future (`runner`). JavaScript
//! does only the steps that run the code of the project: the first isolate lists the videos, loads them and calls the rules
//! of their themes (`ProjectStep`), and the other isolates do the steps of the chapters (`chapters`).

mod building;
mod cloud;
mod export;
mod preview;
mod running;
mod saving;
mod speaking;

pub use self::saving::{ChapterToSave, SavedChapter, StoredVoice, mix_memory};

use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use aula_check::modules::{
    PlacedChapter, PlacedVideo, ProjectInfo, part_findings, project_facts, static_chapters,
};
use aula_check::run::{end, findings_json, timeline_json};
use aula_check::snapshot::snapshot_video;
use aula_check::steps::{
    ListedProject, ListedVideo, LoadStep, LoadedChapter, LoadedVideo, ProjectStep, RuleFindings,
    RulesStep, RulesVideo, ThumbnailDrawn, ThumbnailStep,
};
use aula_check::targets::{RunPlan, VideoRun, run_targets, run_videos};
use aula_check::text::timeline_text;
use aula_check::types::{
    ChapterDrawn, CheckEnd, CheckRun, CheckedVideo, ClipHash, SnapshotChapter, SnapshotMusic,
    VideoOutcome,
};
use aula_check::video::{Drawing, Made, VideoToCheck};
use aula_command::{Command, CommandName};
use aula_contract::{BuildRoot, Finding, SnapshotVideo};
use aula_diagnostic::{Diagnostic, Location, Severity, report};
use aula_narration::chapters::DrawKeeps;
use aula_narration::script::{Cue, Script, VideoText};
use aula_site::catalog;
use aula_site::link_id::{self, LinkedVideo, Random};
use aula_site::modules::TypesVideos;
use aula_site::paths::resolve;
use aula_site::project::ENTRY;
use aula_site::stems;
use aula_stage::timeline::Clip;
use futures_util::stream::{FuturesOrdered, StreamExt};
use serde::de::DeserializeOwned;
use tokio::sync::oneshot;

use self::cloud::Out;
use self::running::Ahead;
use crate::chapters::{Checked, Failed, Steps, checked, cloud_of, narrator, of_json};
use crate::draw::Scene;
use crate::ffmpeg::Stop;
use crate::host::{Either, Failure, files_of, look, serve};
use crate::isolates::{ISOLATE_MEMORY, Stepped};
use crate::load::{FullGraph, Modules};
use crate::nodes::{MORE, Place, Runner, guarded, too_large};
use crate::outside::{First, keep_function, on_thread};
use crate::project::{self, Project};
use crate::run::{Printed, State, load};
use crate::voice::Narrator;
use crate::{Files, Kept};

/// The check of a project.
pub struct Checking {
    first: First,
    /// The kept function that does a `ProjectStep`.
    steps: u32,
    project: Arc<Project>,
    /// All the files of the project, for a command whose results other commands can use.
    graph: Option<FullGraph>,
    files: Arc<dyn Files>,
    version: Arc<str>,
    narrator: Narrator,
    kept: Arc<Kept>,
    runner: Runner,
    /// What stops the ffmpeg of the run.
    stop: Arc<Stop>,
    /// The folder of the temporary files.
    temp: String,
    /// The aula-cloud install that the hosted files of the command come from.
    cloud: Option<String>,
    /// The folder of the page of a site.
    page: PathBuf,
    /// What the code of the chapters wrote, in the order of the videos.
    printed: Mutex<Vec<Printed>>,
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

/// A video whose load ended, or its errors. They are empty for a video that has the error of the one before it: a stopped
/// engine.
type Loaded = Result<LoadedVideo, Vec<Diagnostic>>;

/// The name of the music bed of a video.
fn bed_name(loaded: &Loaded) -> Result<Option<String>, Failed> {
    let Some(SnapshotMusic { track, seed }) =
        loaded.as_ref().ok().and_then(|video| video.look.music.as_ref())
    else {
        return Ok(None);
    };
    Ok(Some(stems::pick(track, seed).map_err(saving::no_music)?.name))
}

/// The scene of a thumbnail, or its findings.
type Thumbnail = Result<ThumbnailScene, Vec<Diagnostic>>;

/// The scene of a thumbnail, and its module.
struct ThumbnailScene {
    scene: Scene,
    module: Option<String>,
}

/// A video whose text is read.
struct Written {
    listed: ListedVideo,
    loaded: LoadedVideo,
    text: Arc<VideoText>,
    /// The cues of each chapter, the title card first.
    cues: Arc<Vec<Vec<Cue>>>,
    /// `None`: it has an error.
    thumbnail: Option<Scene>,
}

/// What the check of a project gives.
struct ProjectChecked {
    end: CheckEnd,
    /// The findings of the videos in their order, then those of the project.
    findings: Vec<(Severity, Finding)>,
    selected: Selected,
    /// The videos, for a build whose check found no error.
    videos: Vec<Arc<Written>>,
    /// What each of `videos` says and shows, for `aula build-cloud`.
    texts: Vec<SnapshotVideo>,
}

/// What a check of a project checks.
struct Scope<'a> {
    /// The targets `<chapter>` or `<chapter>:<line>` of one video: the whole videos when none.
    given: &'a [String],
    /// The command that checks them.
    command: CommandName,
}

/// The errors of `failed`.
pub fn problems(failed: Failed) -> Vec<Diagnostic> {
    match failed {
        Failed::Problems(problems) | Failed::Unspoken(problems) => problems,
        Failed::Isolate(error) => vec![Diagnostic::error(error).code("thrown")],
    }
}

/// The name of a folder.
fn base_name(folder: &str) -> &str {
    folder.rsplit('/').next().unwrap_or(folder)
}

/// `problems` as the result of a build has them. `chapter` is that of a problem that names none.
fn findings_of<'a>(
    video: Option<&str>,
    chapter: Option<u32>,
    problems: impl IntoIterator<Item = &'a Diagnostic>,
) -> Vec<(Severity, Finding)> {
    let one = |problem: &Diagnostic| {
        let mut finding = Finding::from(problem.clone());
        finding.video = video.map(str::to_owned);
        finding.chapter_number = finding.chapter_number.or(chapter);
        finding.fix = finding.fix.filter(|fix| !fix.is_empty());
        (problem.severity, finding)
    };
    problems.into_iter().map(one).collect()
}

/// The findings of the video `model`: its own, then those of each chapter and of its items.
fn findings_of_model(model: &CheckedVideo) -> Vec<(Severity, Finding)> {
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

/// The passes of the chapters of `video`: its model, its text and its cues.
async fn made_of(
    steps: &Steps,
    narrator: &Narrator,
    video: VideoToCheck,
    known: impl FnOnce(&Arc<VideoText>, &Script),
) -> Result<Made, Failed> {
    let Checked { chapters, drawn } = checked(steps, narrator, video.passes(), known).await?;
    let drawn = drawn.into_iter().map(drawing).collect::<Result<Vec<_>, _>>()?;
    Ok(video.model(chapters, drawn)?)
}

impl Checking {
    /// `steps` is the function that does a `ProjectStep`. The voice of the project starts here: its load overlaps the load of
    /// the videos.
    fn new(
        scope: &mut v8::PinScope<'_, '_>,
        steps: v8::Local<'_, v8::Function>,
    ) -> Result<Self, Failure> {
        let steps = keep_function(scope, steps);
        let state = State::of(scope);
        let closed = || "no project is open".to_owned();
        let project = state.project.get().cloned().ok_or_else(closed)?;
        let narrator = narrator(state)?;
        Ok(Self {
            first: First::of(state),
            steps,
            runner: narrator.runner.clone(),
            narrator,
            files: Arc::clone(&state.files),
            version: Arc::clone(&state.version),
            kept: Arc::clone(&state.kept),
            stop: Arc::clone(&state.programs.0),
            temp: state.host.env().temp,
            cloud: cloud_of(state, &project),
            page: state.modules.next_to_entry("../web/site").into(),
            project,
            graph: None,
            printed: Mutex::default(),
        })
    }

    /// Shows a line of the progress, or with `working` one that says only that the command goes on.
    fn told(&self, line: String, working: bool) {
        tell(&self.first, line, working);
    }

    /// Does `step` in the first isolate: its value, its files, and whether it stopped the engine.
    async fn step<T: DeserializeOwned>(
        &self,
        step: &ProjectStep<'_>,
    ) -> Result<(T, Vec<Vec<u8>>, bool), Failed> {
        let step = serde_json::to_string(step).map_err(|e| Failed::Isolate(e.to_string()))?;
        let Stepped { value, bytes, last } =
            self.first.step(self.steps, step).await.map_err(Failed::Isolate)?;
        Ok((of_json(&value)?, bytes, last))
    }

    /// Gives the check of the types the videos of the command: from then on, the run waits for the types before it changes
    /// something.
    async fn use_videos(&self, videos: TypesVideos) {
        let used = self.first.ask(|scope| {
            if let Some(types) = &mut State::of(scope).types {
                types.use_videos(videos);
            }
        });
        used.await;
    }

    /// Lists the videos, and picks those of `command`. With `one`, it needs one video.
    async fn select(
        &self,
        command: CommandName,
        only: Option<&str>,
        one: bool,
    ) -> Result<Selected, Failed> {
        let project: ListedProject = match self.step(&ProjectStep::List).await {
            Ok((project, ..)) => project,
            Err(failed) => {
                // No video is known: the check of the types leaves out nothing.
                self.use_videos(TypesVideos { used: vec![], unused: vec![] }).await;
                return Err(failed);
            }
        };
        let run = VideoRun {
            command: command.as_str().to_owned(),
            entry: self.project.declared.entry_name.clone(),
            playlist: project.root != BuildRoot::Video,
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
        self.use_videos(TypesVideos { used: files(used), unused: files(unused) }).await;
        Ok(Selected { project, ids })
    }

    /// Loads the videos of `selected`, with only `chapters` when it has some, and checks their voices.
    async fn load(
        &self,
        selected: &Selected,
        chapters: Option<Vec<u32>>,
    ) -> Result<Vec<Loaded>, Failed> {
        let step = ProjectStep::Load(LoadStep { videos: selected.ids.clone(), chapters });
        let (videos, ..) = self.step::<Vec<Either<Vec<Diagnostic>, LoadedVideo>>>(&step).await?;
        let language = self.project.declared.json.language;
        let checked = |(listed, loaded): (&ListedVideo, Either<_, LoadedVideo>)| {
            let mut loaded = loaded.result()?;
            let ListedVideo { narrator, prebuilt_voices, place, .. } = listed;
            let voices =
                catalog::voice_problems(narrator, prebuilt_voices.as_deref(), language, place);
            loaded.findings.splice(0..0, voices.into_iter().map(|one| self.project.named(one)));
            Ok(loaded)
        };
        Ok(selected.videos().zip(videos).map(checked).collect())
    }

    /// Draws the thumbnail of the video `id`, and says whether it stopped the engine.
    async fn thumbnail_of(&self, id: &str) -> Result<(Thumbnail, bool), Failed> {
        let step = ProjectStep::Thumbnail(ThumbnailStep { video: id });
        let (ThumbnailDrawn { diagnostics, pictures, module }, bytes, last) =
            self.step(&step).await?;
        let scene = Scene::of(bytes, pictures).map(|scene| ThumbnailScene { scene, module });
        Ok((scene.ok_or(diagnostics), last))
    }

    /// Draws the thumbnails of the videos `ids`, and says whether one of them stopped the engine: the next ones then have no
    /// scene and no finding.
    async fn thumbnails(&self, ids: &[String]) -> Result<(Vec<Thumbnail>, bool), Failed> {
        let mut drawn = Vec::new();
        for (at, id) in (1..).zip(ids) {
            let (thumbnail, last) = self.thumbnail_of(id).await?;
            drawn.push(thumbnail);
            if last {
                drawn.resize_with(ids.len(), || Err(vec![]));
                return Ok((drawn, true));
            }
            self.told(format!("drew {at}/{} thumbnails", ids.len()), true);
        }
        Ok((drawn, false))
    }

    /// Loads the one video of `selected`, with only `chapters` when it has some.
    async fn load_one(
        &self,
        selected: &Selected,
        chapters: Option<Vec<u32>>,
    ) -> Result<LoadedVideo, Failed> {
        let loaded = self.load(selected, chapters).await?.into_iter().next();
        let loaded = loaded.ok_or_else(|| Failed::Isolate("no video loaded".to_owned()))?;
        loaded.map_err(Failed::Problems)
    }

    /// Waits for the types: a command changes no file before they are correct.
    async fn may_change(&self) -> Result<(), Failed> {
        let passes = self.first.ask(|scope| State::of(scope).all_types_pass()).await;
        if passes { Ok(()) } else { Err(Failed::Isolate("the run ended".to_owned())) }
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
    async fn timeline(&self, command: &Command) -> Result<CheckEnd, Failed> {
        let selected = self.select(command.name, command.video.as_deref(), true).await?;
        let count = selected.videos().next().map_or(0, |video| video.chapters);
        let plan = run_targets(count, &command.positional)?;
        let id = selected.one()?;
        let loaded = self.load_one(&selected, plan.chapters.clone()).await?;
        let video = VideoToCheck { warnings_are_errors: false, ..self.video(id, loaded, plan) };
        let steps = Steps::new(&self.runner, &video.id, Place::default(), None);
        let made = made_of(&steps, &self.narrator, video, |_, _| ()).await;
        self.print(steps.printed());
        let (model, _) = made?;
        let text = if command.json { timeline_json(&model) } else { timeline_text(&model) };
        Ok(CheckEnd { lines: vec![text], ok: model.errors == 0 })
    }

    /// The problem of the link id of each listed video. With `cloud`, each video needs one.
    fn links(
        &self,
        project: &ListedProject,
        cloud: bool,
    ) -> Result<Vec<Option<Diagnostic>>, Failed> {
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
        link_id::problems(&videos, cloud, random)
            .map_err(|error| Failed::Isolate(format!("the link ids: {error}")))
    }

    /// The listed videos with the chapters that loaded.
    fn placed(&self, selected: &Selected, loaded: &[Loaded]) -> Vec<PlacedVideo> {
        let chapters = |id: &String| {
            let at = selected.ids.iter().position(|one| one == id)?;
            let loaded = loaded.get(at)?.as_ref().ok()?;
            let chapter = |LoadedChapter { place, module }: &LoadedChapter| PlacedChapter {
                module: module.as_ref().unwrap_or(&place.file).clone(),
                place: place.clone(),
            };
            Some(loaded.chapters.iter().map(chapter).collect())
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
        thumbnails: &[Thumbnail],
        placed: &[PlacedVideo],
        cloud: bool,
    ) -> Result<Vec<Vec<Diagnostic>>, Failed> {
        let Project { cwd, declared, loader } = &*self.project;
        let chapters: HashSet<_> =
            placed.iter().flat_map(|video| video.chapters.iter().map(|one| &one.module)).collect();
        let parts = loader.parts().into_iter().filter(|part| !chapters.contains(part));
        let with_entry = loader.graph.walk(parts.chain([ENTRY.to_owned()]), |_, one| one.loads());
        let modules = static_chapters(&loader.graph.statements(&with_entry), placed);
        let links = self.links(&selected.project, cloud)?;
        let of = |(at, id): (usize, &String)| {
            let listed = selected.project.videos.iter().position(|video| video.id == *id);
            let link = listed.and_then(|at| links.get(at).cloned().flatten());
            let modules = listed.and_then(|at| modules.get(at).cloned()).unwrap_or_default();
            let thumbnail = thumbnails.get(at).and_then(|one| one.as_ref().err());
            let thumbnail = thumbnail.cloned().unwrap_or_default();
            let parts =
                part_findings(modules, thumbnail, &declared.tree_root, cwd, &declared.folder);
            link.into_iter().chain(parts).collect()
        };
        Ok(selected.ids.iter().enumerate().map(of).collect())
    }

    /// The files of the project. A folder with an `aula.json` of its own is of another one.
    fn files(&self) -> Result<Vec<String>, Failure> {
        let is_project = |folder: &Path| {
            matches!(look(&*self.files, &folder.join("aula.json"), true), Ok(Some(_)))
        };
        files_of(&*self.files, Path::new(&self.project.declared.folder), is_project)
    }

    /// The findings of the rules that run one time for all the videos, whose music beds are `beds`. Those of the whole
    /// project need a check of whole videos.
    async fn rules(
        &self,
        selected: &Selected,
        beds: Vec<Option<String>>,
        placed: &[PlacedVideo],
        whole: bool,
    ) -> Result<Vec<Diagnostic>, Failed> {
        let Project { cwd, declared, loader } = &*self.project;
        let Selected { project, ids } = selected;
        let (used, unused): (Vec<_>, Vec<_>) =
            project.videos.iter().partition(|video| ids.contains(&video.id));
        let all = unused.is_empty();
        let facts = if whole {
            let files = if all { Some(self.files()) } else { None };
            let files = files
                .transpose()
                .map_err(|failure| Diagnostic::error(failure.message).code("thrown"))?;
            let info = ProjectInfo {
                entry: &declared.entry_path,
                theme: &declared.theme_path,
                single_video: project.root == BuildRoot::Video,
                folder: &declared.folder,
                tree_root: &declared.tree_root,
                cwd,
                files,
            };
            let file = |video: &ListedVideo| video.place.file.clone();
            let used = loader.parts().into_iter().chain(used.into_iter().map(file));
            let unused = unused.into_iter().map(file).collect();
            let modules = loader.graph.of_command(used, &unused, |_, one| one.loads());
            Some(project_facts(&loader.graph.statements(&modules), placed, &info))
        } else {
            None
        };
        let videos = ids.iter().cloned().zip(beds).map(|(id, bed)| RulesVideo { id, bed });
        let step = RulesStep { videos: videos.collect(), facts: facts.as_ref() };
        let (RuleFindings { mut playlist, project: mut of_project }, ..) =
            self.step(&ProjectStep::Rules(step)).await?;
        if let Some(facts) = facts.filter(|_| !all) {
            // No finding is in a file that only another video loads.
            let files: HashSet<_> = facts.files.iter().map(|file| &file.place.file).collect();
            of_project
                .retain(|one| one.location.as_ref().is_none_or(|at| files.contains(&at.file)));
        }
        playlist.append(&mut of_project);
        Ok(playlist)
    }

    /// The hashes of the clips of each chapter of the video `listed`. `said` has the clips, and `thumbnail` is the module of
    /// the thumbnail.
    fn clips(
        &self,
        project: &ListedProject,
        listed: &ListedVideo,
        loaded: &LoadedVideo,
        thumbnail: Option<&String>,
        said: &aula_check::types::SnapshotVideo,
    ) -> Result<Vec<Vec<ClipHash>>, Failed> {
        let chapters = loaded.chapters.iter().map(|chapter| chapter.module.as_ref());
        let parts = chapters.clone().flatten().chain(thumbnail).cloned().collect();
        let videos = project.videos.iter().map(|video| video.module.clone()).collect();
        let of = |(module, chapter): (Option<&String>, &SnapshotChapter)| {
            let module = module.unwrap_or(&listed.module);
            let modules = Modules {
                chapter: module,
                video: &listed.module,
                theme: &self.project.declared.theme_path,
                parts: &parts,
                videos: listed.entry_theme.then_some(&videos),
            };
            let files = self.graph.as_ref().map(|graph| graph.of_step(&modules));
            let hash = |name: &String| {
                let path = self.project.asset(name);
                let hash = path.and_then(|path| files.as_ref()?.get(&path)?.hash);
                hash.ok_or_else(|| self.project.named(not_imported(name, module)))
            };
            let clip = |clip: &Clip| {
                let image = clip.image.as_ref().map(hash).transpose()?;
                Ok(ClipHash { file: hash(&clip.path)?, image })
            };
            chapter.clips.iter().map(clip).collect()
        };
        chapters.zip(&said.chapters).map(of).collect()
    }

    /// Loads the videos of `selected` and checks them at the same time. A build has `ahead`.
    async fn project(
        &self,
        selected: Selected,
        scope: &Scope<'_>,
        json: bool,
        ahead: Option<Ahead<'_>>,
    ) -> Result<ProjectChecked, Failed> {
        let Scope { given, command } = scope;
        let whole = given.is_empty();
        let cloud = *command == CommandName::BuildCloud;
        let declared = &self.project.declared;
        let warnings_are_errors = declared.json.warnings_are_errors;
        // Chapters need one video. A wrong one fails its check, and not the command.
        let chapters = selected.videos().next().map_or(0, |video| video.chapters);
        let plan = run_targets(chapters, given);
        let (loaded, (thumbnails, stopped)) = match plan {
            Err(problem) => (vec![Err(vec![problem])], Default::default()),
            Ok(plan) => {
                if whole {
                    self.told("drawing the thumbnails".to_owned(), false);
                }
                match self.load(&selected, plan.chapters).await {
                    Err(failed) if !whole => (vec![Err(problems(failed))], Default::default()),
                    Ok(loaded) if !whole => (loaded, Default::default()),
                    loaded => (loaded?, self.thumbnails(&selected.ids).await?),
                }
            }
        };
        let placed = self.placed(&selected, &loaded);
        let beds = loaded.iter().map(bed_name).collect::<Result<Vec<_>, _>>()?;
        let parts = if whole {
            let cloud = cloud || declared.json.cloud.is_some();
            self.parts(&selected, &thumbnails, &placed, cloud)?
        } else {
            vec![vec![]; loaded.len()]
        };
        let count = selected.ids.len();
        let (to, progress) = match ahead {
            Some(Ahead { videos, progress }) => (videos, Some(progress)),
            None => (vec![], None),
        };
        let one = async |at, id: &String, loaded: Loaded, parts, scene, to: Option<_>| {
            let place = Place { video: at, ..Place::default() };
            let loaded = match loaded {
                Ok(loaded) => loaded,
                Err(problems) => return (Err(problems), Vec::new()),
            };
            let (first, video) = (self.first.clone(), id.clone());
            let working = Box::new(move |line| tell(&first, format!("{video}: {line}"), true));
            let steps = Steps::new(&self.runner, id, place, Some(working));
            let made = guarded(async {
                let plan = run_targets(loaded.last_chapter(), given)?;
                let keeps = if cloud { DrawKeeps::Files } else { DrawKeeps::Timeline };
                let kept = to.as_ref().map(|_| loaded.clone());
                let listed = selected.videos().find(|video| video.id == *id).cloned();
                let open_moves_are_errors = *command == CommandName::Export;
                let video = self.video(id, loaded, plan);
                let video = VideoToCheck { parts, keeps, open_moves_are_errors, ..video };
                let (scene, module) = match scene {
                    Some(ThumbnailScene { scene, module }) => (Some(scene), module),
                    None => (None, None),
                };
                let mut written = None;
                let known = |text: &Arc<VideoText>, script: &Script| {
                    let Some(((listed, loaded), to)) = listed.zip(kept).zip(to) else { return };
                    let (text, cues) = (Arc::clone(text), Arc::new(script.cues.clone()));
                    let video = Arc::new(Written { listed, loaded, text, cues, thumbnail: scene });
                    // An error: the save ended.
                    let _ = oneshot::Sender::send(to, Arc::clone(&video));
                    written = Some(video);
                };
                let (model, snapshot) = made_of(&steps, &self.narrator, video, known).await?;
                // Only the hashes stay: the scenes and the files of all the videos together are large.
                let said = snapshot.zip(written.as_deref());
                let said =
                    said.map(|((video, mut bytes), Written { listed, loaded, thumbnail, .. })| {
                        if let Some(thumbnail) = thumbnail {
                            bytes.thumbnail.clone_from(&thumbnail.bytes);
                        }
                        let module = module.as_ref();
                        let clips =
                            self.clips(&selected.project, listed, loaded, module, &video)?;
                        for (chapter, clips) in bytes.chapters.iter_mut().zip(clips) {
                            chapter.clips = clips;
                        }
                        Ok::<_, Failed>(snapshot_video(&video, &bytes))
                    });
                Ok((model, said.transpose()?, written))
            });
            (made.await.map_err(problems), steps.printed())
        };
        let scenes = thumbnails.into_iter().map(Result::ok).chain(std::iter::repeat_with(|| None));
        let to = to.into_iter().map(Some).chain(std::iter::repeat_with(|| None));
        let of_videos = selected.ids.iter().zip(loaded).zip(parts).zip(scenes).zip(to);
        let running = (1..).zip(of_videos).map(|(at, ((((id, loaded), parts), thumbnail), to))| {
            self.told(format!("checking {at}/{count} {id}"), false);
            one(at, id, loaded, parts, thumbnail, to)
        });
        let mut running: FuturesOrdered<_> = running.collect();
        let mut ends = Vec::with_capacity(count);
        while let Some(end) = running.next().await {
            ends.push(end);
            let at = ends.len();
            match progress {
                Some(progress) => self.checked(progress),
                None => self.told(format!("checked {at}/{count} {}", selected.ids[at - 1]), false),
            }
        }
        drop(running);
        let mut findings = Vec::new();
        let mut videos = Vec::new();
        let mut texts = Vec::new();
        let mut all_written = Vec::new();
        for (id, (made, printed)) in selected.ids.iter().zip(ends) {
            self.print(printed);
            match made {
                Ok((model, said, written)) => {
                    findings.extend(findings_of_model(&model));
                    texts.extend(said);
                    all_written.extend(written);
                    videos.push(VideoOutcome::Checked { model: Box::new(model) });
                }
                Err(problems) if problems.is_empty() => {}
                Err(problems) => {
                    findings.extend(findings_of(Some(id), None, &problems));
                    videos.push(VideoOutcome::Failed { name: id.clone(), findings: problems });
                }
            }
        }
        let playlist =
            if stopped { vec![] } else { self.rules(&selected, beds, &placed, whole).await? };
        findings.extend(findings_of(None, None, &playlist));
        if warnings_are_errors {
            for (severity, _) in &mut findings {
                *severity = Severity::Error;
            }
        }
        let end = end(CheckRun {
            label: base_name(&declared.folder).to_owned(),
            videos,
            playlist,
            json,
            warnings_are_errors,
            site: matches!(command, CommandName::Build | CommandName::BuildCloud),
        });
        Ok(ProjectChecked { end, findings, selected, videos: all_written, texts })
    }

    /// `aula check`.
    async fn check(&self, command: &Command) -> Result<CheckEnd, Failed> {
        let scope = Scope { given: &command.positional, command: command.name };
        let one = !scope.given.is_empty();
        let selected = self.select(command.name, command.video.as_deref(), one).await?;
        Ok(self.project(selected, &scope, command.json, None).await?.end)
    }

    /// Does `command`: its end, and what the code of the chapters wrote. `aula build-cloud` has `cloud`: its folder.
    async fn of_command(
        mut self,
        cwd: &str,
        command: &Command,
        cloud: Option<Out>,
    ) -> (Result<CheckEnd, Failed>, Vec<Printed>) {
        // The steps of the chapters have no error of their own for this.
        if let Err(error) = self.kept.queue.holds("a chapter", ISOLATE_MEMORY) {
            return (Err(too_large(&error, MORE).into()), vec![]);
        }
        self.graph =
            needs_all(command).then(|| FullGraph::new(Arc::clone(&self.project.loader.graph)));
        if let Some(out) = cloud {
            let made = guarded(self.build_cloud(command, out)).await;
            return (made, self.take_printed());
        }
        let made = guarded(async {
            match command.name {
                CommandName::Timeline => self.timeline(command).await,
                CommandName::Preview => self.preview(cwd, command).await,
                CommandName::Export => self.export(cwd, command).await,
                CommandName::Build => self.build(cwd, command).await,
                _ => self.check(command).await,
            }
        });
        (made.await, self.take_printed())
    }
}

/// Whether `command` reads all the files of the project before its first step. The others read only what they need.
fn needs_all(command: &Command) -> bool {
    match command.name {
        CommandName::Build | CommandName::BuildCloud | CommandName::Export => true,
        CommandName::Check => command.positional.is_empty() && command.video.is_none(),
        _ => false,
    }
}

/// The error of the file `name` of a clip that a chapter shows and does not import. `module` is that of the chapter.
fn not_imported(name: &str, module: &str) -> Diagnostic {
    Diagnostic::error(format!(
        "the chapter shows {name}, and no import of the chapter, its video or its theme reaches this file"
    ))
    .code("asset-not-imported")
    .at_opt(Some(Location::new(module, 1, 0)))
    .hint("import the file in the module that shows it")
}

/// Shows a line of the progress of the command that works for `first`, or with `working` one that says only that the command
/// goes on.
fn tell(first: &First, line: String, working: bool) {
    first.tell(move |scope| {
        let state = State::of(scope);
        // A terminal that is closed does not stop the command.
        let _ = if working { state.working(&line) } else { state.show(Some(&line)) };
    });
}

/// Runs `command`, one of those of this module: the exit code. `entry` is the module of the program.
pub fn run(
    scope: &mut v8::PinScope<'_, '_>,
    entry: &str,
    command: &Command,
) -> Result<i32, String> {
    let folder =
        resolve(&State::of(scope).host.env().cwd, command.project.as_deref().unwrap_or("."));
    let (made, printed) = made(scope, entry, command, &folder)?;
    let (text, code, message) = match made {
        Ok(CheckEnd { lines, ok }) => (text_of(&lines), i32::from(!ok), false),
        Err(problems) if command.json => {
            (format!("{}\n", findings_json(base_name(&folder), problems)), 1, false)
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
type Ended = (Result<CheckEnd, Vec<Diagnostic>>, Vec<Printed>);

/// Opens the project `folder` and checks it for `command`.
fn made(
    scope: &mut v8::PinScope<'_, '_>,
    entry: &str,
    command: &Command,
    folder: &str,
) -> Result<Ended, String> {
    let failed = |failure: Failure| failure.message;
    let cwd = State::of(scope).host.env().cwd;
    let mut cloud = None;
    if command.name == CommandName::BuildCloud {
        let state = State::of(scope);
        state.for_server();
        let out = resolve(&cwd, command.positional.first().map_or("", String::as_str));
        match Out::new(state, &out, folder) {
            Ok(out) => cloud = Some(out),
            Err(problem) => return Ok((Err(vec![problem]), vec![])),
        }
    }
    let exports = load(scope, entry)?;
    State::of(scope).show(Some("loading the project")).map_err(failed)?;
    if let Err(problems) = project::open(scope, folder, command.name, None).map_err(failed)? {
        let ended = match cloud {
            Some(out) => {
                Ok(cloud::refused(State::of(scope), vec![], &out, &problems).map_err(failed)?)
            }
            None => Err(problems),
        };
        return Ok((ended, vec![]));
    }
    State::of(scope).show(Some("checking the types")).map_err(failed)?;
    State::of(scope).show(Some("loading the videos")).map_err(failed)?;
    let steps = serve(scope, exports)?;
    let checking = Checking::new(scope, steps).map_err(failed)?;
    let command = command.clone();
    let (made, printed) =
        on_thread(scope, async move || checking.of_command(&cwd, &command, cloud).await)?;
    Ok((made.map_err(problems), printed))
}
