//! The commands that check a project: `aula check`, `aula timeline`, `aula preview` (`preview`), `aula export` (`export`),
//! `aula build` (`building`) and `aula build-cloud` (`cloud`). The work is one future (`runner`). JavaScript
//! does only the steps that run the code of the project: the first isolate lists the videos, loads them and calls the rules
//! of their themes (`ProjectStep`), and the other isolates do the steps of the chapters (`chapters`).

mod building;
mod cloud;
mod export;
mod mixing;
mod preview;
mod running;
mod saving;
mod speaking;
mod speech_files;

pub use self::mixing::{ChapterToMix, FinalSound, bed_of, mix_memory, music_error};
pub use self::saving::{ChapterToSave, SAVE_MEMORY, SavedChapter, StoredVoice};

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use aula_check::project::project_facts;
use aula_check::run::{end, findings_json, timeline_end};
use aula_check::snapshot::snapshot_video;
use aula_check::steps::{
    CardStep, DrawingAnswer, ListedVideo, LoadStep, LoadedVideo, ProjectStep, RuleFindings,
    RulesStep, RulesVideo, ThumbnailStep,
};
use aula_check::targets::{RunPlan, run_targets};
use aula_check::text::words_text;
use aula_check::types::{
    ChapterDrawn, CheckEnd, CheckRun, CheckedVideo, ClipHash, ExampleCard, SnapshotChapter,
    SnapshotMusic, VideoOutcome,
};
use aula_check::video::{Drawing, Made, VideoToCheck};
use aula_command::{Command, CommandName};
use aula_contract::{Finding, SiteSettings, SnapshotVideo};
use aula_diagnostic::{Diagnostic, Severity, report};
use aula_narration::chapters::DrawKeeps;
use aula_narration::script::{Cue, Script, VideoText};
use aula_site::catalog;
use aula_site::paths::{relative, resolve};
use aula_site::project::RunVideo;
use aula_site::stems;
use aula_timing::timeline::Clip;
use cached_dag::both;
use futures_util::future::{FutureExt, Shared};
use futures_util::stream::{FuturesOrdered, StreamExt};
use serde::de::DeserializeOwned;
use tokio::sync::oneshot;

use self::cloud::Out;
use self::running::Ahead;
use self::speaking::Speaker;
use crate::chapters::{Checked, Failed, Steps, checked, narrator, of_json};
use crate::draw::Scene;
use crate::host::{Either, Failure, files_of, is_there, serve};
use crate::isolates::{ISOLATE_MEMORY, Stepped};
use crate::limits::Own;
use crate::load::Reach;
use crate::nodes::{MORE, Place, Runner, guarded, too_large};
use crate::outside::{First, keep_function, on_thread};
use crate::progress::{ProgressLine, Reader};
use crate::project::{self, Project};
use crate::run::{Printed, State, load};
use crate::sounds::SOUNDS_PAGE;
use crate::voice::Narrator;
use crate::{Files, Kept, lock};

/// The check of a project.
pub struct Checking {
    first: First,
    /// The kept function that does a `ProjectStep`.
    steps: u32,
    project: Arc<Project>,
    files: Arc<dyn Files>,
    version: Arc<str>,
    speaker: Speaker,
    kept: Arc<Kept>,
    runner: Runner,
    /// The folder of the temporary files.
    temp: String,
    /// The aula-cloud install that the hosted files of the command come from.
    cloud: Option<String>,
    /// The folder of the page of a site.
    page: PathBuf,
    /// The built page of `aula speak`.
    sounds_page: PathBuf,
    /// What the code of the chapters wrote, in the order of the videos.
    printed: Mutex<Vec<Printed>>,
}

/// The videos of the command, in their order.
struct Selected {
    local_ids: Vec<String>,
    /// Those whose themes load.
    videos: Vec<ListedVideo>,
    /// The errors of the themes of the others. The theme of a playlist gives its errors to each of its videos: they are here one
    /// time.
    failed: Vec<Diagnostic>,
}

impl Selected {
    /// The video of a command that needs one.
    fn one(&self) -> Result<&ListedVideo, Failed> {
        self.videos.first().ok_or_else(|| match &self.failed[..] {
            [] => Failed::Isolate("no video".to_owned()),
            failed => Failed::Problems(failed.to_vec()),
        })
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
    Ok(Some(stems::pick(track, seed).map_err(mixing::no_music)?.name(track)))
}

/// The scene of a thumbnail, or its findings.
type Thumbnail = Result<Scene, Vec<Diagnostic>>;

/// A thumbnail that can still be in work. Each work that needs it awaits it.
#[derive(Clone)]
struct ComingThumbnail(Shared<oneshot::Receiver<Arc<Thumbnail>>>);

impl ComingThumbnail {
    async fn get(&self) -> Result<Arc<Thumbnail>, Failed> {
        self.0.clone().await.map_err(|error| Failed::Isolate(error.to_string()))
    }
}

/// A video whose text is read.
struct Written {
    listed: ListedVideo,
    loaded: LoadedVideo,
    text: Arc<VideoText>,
    /// The cues of each chapter, the title card first.
    cues: Arc<Vec<Vec<Cue>>>,
    /// `None`: the command checks only some chapters.
    thumbnail: Option<ComingThumbnail>,
}

/// What the check of a project gives.
struct ProjectChecked {
    end: CheckEnd,
    /// The findings of the types, those of the videos in their order, then those of the project.
    findings: Vec<(Severity, Finding)>,
    selected: Selected,
    /// The videos, for a build whose check found no error.
    videos: Vec<Arc<Written>>,
    /// What each of `videos` says and shows, for `aula build-cloud`.
    texts: Vec<(SnapshotVideo, SiteSettings)>,
}

/// What a check of a project checks.
struct Scope<'a> {
    /// The targets `<chapter>` or `<chapter>:<line>` of one video: the whole videos when none.
    given: &'a [String],
    /// The command that checks them.
    command: CommandName,
}

/// The errors of `failed`.
pub fn problems(failed: impl Into<Failed>) -> Vec<Diagnostic> {
    match failed.into() {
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
    let mut all = findings_of(Some(&model.local_id), None, &model.findings);
    for (chapter, one) in (1..).zip(&model.chapters) {
        let own = one.findings.iter().chain(one.items.iter().flat_map(|item| &item.findings));
        all.extend(findings_of(Some(&model.local_id), Some(chapter), own));
    }
    all
}

/// The findings of `video`.
fn findings_of_outcome(video: &VideoOutcome) -> Vec<(Severity, Finding)> {
    match video {
        VideoOutcome::Checked { model } => findings_of_model(model),
        VideoOutcome::Failed { local_id, findings } => findings_of(Some(local_id), None, findings),
    }
}

/// The drawing that a step gave.
fn drawing((value, bytes): (Vec<u8>, Vec<Vec<u8>>)) -> Result<Drawing, Failed> {
    of_json::<ChapterDrawn>(&value).map(|drawn| (drawn, bytes))
}

/// The passes of the chapters of `video`: its model, its text and its cues. `parts` are the findings of its thumbnail, which
/// the passes do not wait for.
async fn made_of(
    steps: &Steps,
    narrator: &Narrator,
    video: VideoToCheck,
    known: impl FnOnce(&Arc<VideoText>, &Script),
    parts: impl Future<Output = Result<Vec<Diagnostic>, Failed>>,
) -> Result<Made, Failed> {
    let Checked { chapters, drawn } = checked(steps, narrator, video.passes(), known).await?;
    let video = VideoToCheck { parts: parts.await?, ..video };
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
            speaker: Speaker::new(state, narrator, project.declared.json.language),
            files: Arc::clone(&state.files),
            version: Arc::clone(&state.version),
            kept: Arc::clone(&state.kept),
            temp: state.host.env().temp,
            cloud: project.declared.json.cloud.clone(),
            page: state.modules.next_to_entry("../web/site").into(),
            sounds_page: state.modules.next_to_entry(SOUNDS_PAGE).into(),
            project,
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

    /// The videos of the command.
    async fn select(&self) -> Result<Selected, Failed> {
        let (listed, ..) =
            self.step::<Vec<Either<Vec<Diagnostic>, ListedVideo>>>(&ProjectStep::List).await?;
        let local_ids: Vec<_> =
            self.project.run.videos.iter().map(|video| video.local_id.clone()).collect();
        let (mut videos, mut failed) = (Vec::new(), Vec::new());
        for listed in listed {
            match listed.result() {
                Ok(video) => videos.push(video),
                Err(problems) => {
                    for problem in problems {
                        if !failed.contains(&problem) {
                            failed.push(problem);
                        }
                    }
                }
            }
        }
        Ok(Selected { local_ids, videos, failed })
    }

    /// Loads the videos of `selected` whose themes load, with only `chapters` when it has some, and checks their voices.
    async fn load(
        &self,
        selected: &Selected,
        chapters: Option<Vec<u32>>,
    ) -> Result<Vec<Loaded>, Failed> {
        let local_ids = selected.videos.iter().map(|video| video.local_id.clone()).collect();
        let step = ProjectStep::Load(LoadStep { local_ids, chapters });
        let (videos, ..) = self.step::<Vec<Either<Vec<Diagnostic>, LoadedVideo>>>(&step).await?;
        let language = self.project.declared.json.language;
        let checked = |(listed, loaded): (&ListedVideo, Either<_, LoadedVideo>)| {
            let mut loaded = loaded.result()?;
            let ListedVideo { local_id, narrator, prebuilt_voices } = listed;
            let place = &self.project.video(local_id).map_err(problems)?.place;
            let voices =
                catalog::voice_problems(narrator, prebuilt_voices.as_deref(), language, place);
            loaded.findings.splice(0..0, voices.into_iter().map(|one| self.project.named(one)));
            Ok(loaded)
        };
        Ok(selected.videos.iter().zip(videos).map(checked).collect())
    }

    /// Draws the thumbnail of the video `local_id`, and says whether it stopped the engine.
    async fn thumbnail_of(&self, local_id: &str) -> Result<(Thumbnail, bool), Failed> {
        let step = ProjectStep::Thumbnail(ThumbnailStep { local_id });
        let (DrawingAnswer { diagnostics, pictures }, bytes, last) = self.step(&step).await?;
        Ok((Scene::of(bytes, pictures).ok_or(diagnostics), last))
    }

    /// The scenes of the default card of the video `local_id` with the text of an example. A video with its own card has none.
    async fn card_of(&self, local_id: &str) -> Result<Option<ExampleCard>, Failed> {
        let step = ProjectStep::Card(CardStep { local_id });
        let ((), bytes, _) = self.step(&step).await?;
        let mut scenes = bytes.into_iter();
        Ok(scenes.next().zip(scenes.next()).map(|(title, chapter)| ExampleCard { title, chapter }))
    }

    /// Draws the thumbnails of the videos `local_ids` into `to`, and says whether one of them stopped the engine: the next ones then
    /// have no scene and no finding.
    async fn thumbnails(
        &self,
        local_ids: &[String],
        to: Vec<oneshot::Sender<Arc<Thumbnail>>>,
    ) -> Result<bool, Failed> {
        let mut stopped = false;
        for ((at, local_id), to) in (1..).zip(local_ids).zip(to) {
            let thumbnail = if stopped {
                Err(vec![])
            } else {
                let (thumbnail, last) = self.thumbnail_of(local_id).await?;
                stopped = last;
                self.told(format!("drew {at}/{} thumbnails", local_ids.len()), true);
                thumbnail
            };
            // An error: the check of the video ended.
            let _ = to.send(Arc::new(thumbnail));
        }
        Ok(stopped)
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

    /// The findings of the check of the types, for the report of the command. What no report takes is in the messages.
    async fn types(&self) -> Result<Vec<Diagnostic>, Failed> {
        self.first.ask(|scope| State::of(scope).types()).await.map_err(Failed::Isolate)
    }

    /// What the code of the chapters wrote since the last call.
    fn take_printed(&self) -> Vec<Printed> {
        std::mem::take(&mut *lock(&self.printed))
    }

    fn print(&self, printed: Vec<Printed>) {
        lock(&self.printed).extend(printed);
    }

    /// The video `local_id` with the targets of `plan`.
    fn video(&self, local_id: &str, loaded: LoadedVideo, plan: RunPlan) -> VideoToCheck {
        let json = &self.project.declared.json;
        VideoToCheck {
            local_id: local_id.to_owned(),
            language: json.language,
            loaded,
            plan,
            parts: vec![],
            keeps: DrawKeeps::Timeline,
            warnings_are_errors: json.warnings_are_errors,
            open_moves_are_errors: true,
        }
    }

    /// `aula timeline`: the text, and whether it has no error.
    async fn timeline(&self, command: &Command) -> Result<CheckEnd, Failed> {
        let selected = self.select().await?;
        let local_id = &selected.one()?.local_id;
        let plan = run_targets(self.project.video(local_id)?.count(), &command.positional)?;
        let loaded = self.load_one(&selected, plan.chapters.clone()).await?;
        // The title card has no heading and no paragraph.
        let numbers: Vec<u32> =
            plan.targets.iter().map(|one| one.chapter).filter(|&i| i > 0).collect();
        // The view of the author: a move that is not written yet stops nothing.
        let video = VideoToCheck {
            warnings_are_errors: false,
            open_moves_are_errors: false,
            ..self.video(local_id, loaded, plan)
        };
        let steps = Steps::new(&self.runner, &video.local_id, Place::default(), None);
        let made =
            made_of(&steps, &self.speaker.narrator, video, |_, _| (), async { Ok(vec![]) }).await;
        self.print(steps.printed());
        let (model, _) = made?;
        // The words need no check: only a text that is not read fails them.
        if let Some(words) = command.words.then(|| words_text(&model, &numbers)).flatten() {
            return Ok(CheckEnd { lines: vec![words], ok: true });
        }
        let CheckEnd { lines, ok } = timeline_end(model, self.types().await?, command.json);
        Ok(CheckEnd { lines, ok: ok && !command.words })
    }

    /// The findings of `thumbnail`, with files from the folder of `aula.json`.
    fn of_thumbnail(&self, thumbnail: &Thumbnail) -> Vec<Diagnostic> {
        let Project { cwd, declared, .. } = &*self.project;
        let named = |mut one: Diagnostic| {
            if let Some(at) = &mut one.location {
                at.file = relative(&declared.folder, &resolve(cwd, &at.file));
            }
            one
        };
        let found = thumbnail.as_ref().err().cloned().unwrap_or_default();
        found.into_iter().map(named).collect()
    }

    /// The files of the project. A folder with an `aula.json` of its own is of another one.
    fn files(&self) -> Result<Vec<String>, Failure> {
        let is_project = |folder: &Path| is_there(&*self.files, &folder.join("aula.json"));
        files_of(&*self.files, Path::new(&self.project.declared.folder), is_project)
    }

    /// The findings of the rules that run one time for all the videos, whose music beds are `beds`. Those of the whole
    /// project need a check of whole videos.
    async fn rules(
        &self,
        selected: &Selected,
        beds: Vec<Option<String>>,
        whole: bool,
    ) -> Result<Vec<Diagnostic>, Failed> {
        let Project { cwd, declared, graph, start, .. } = &*self.project;
        let facts = if whole {
            let files = if selected.local_ids.len() == declared.videos.len() {
                self.files()?
            } else {
                let loaded = graph.reach(start, Reach::Runs).into_iter();
                let own = loaded.filter(|id| graph.package(id.as_str()).is_none());
                own.map(|id| id.to_string()).collect()
            };
            Some(project_facts(&declared.folder, cwd, files))
        } else {
            None
        };
        let videos = selected.videos.iter().zip(beds);
        let videos =
            videos.map(|(video, bed)| RulesVideo { local_id: video.local_id.clone(), bed });
        let step = RulesStep { videos: videos.collect(), facts: facts.as_ref() };
        let (RuleFindings { mut playlist, project: mut of_project }, ..) =
            self.step(&ProjectStep::Rules(step)).await?;
        playlist.append(&mut of_project);
        Ok(playlist)
    }

    /// The hashes of the clips of each chapter of `said`.
    fn clips(
        &self,
        said: &aula_check::types::SnapshotVideo,
    ) -> Result<Vec<Vec<ClipHash>>, Failure> {
        let hash = |id: &String| self.project.graph.hash(&self.project.media(id)?);
        let clip = |clip: &Clip| {
            let image = clip.image.as_ref().map(hash).transpose()?;
            Ok(ClipHash { file: hash(&clip.path)?, image })
        };
        let of = |chapter: &SnapshotChapter| chapter.clips.iter().map(clip).collect();
        said.chapters.iter().map(of).collect()
    }

    /// Loads the videos of the command and checks them at the same time. A build has `ahead`.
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
        let one =
            selected.local_ids.first().map(|local_id| self.project.video(local_id)).transpose()?;
        let plan = run_targets(one.map_or(0, RunVideo::count), given);
        let loaded = match plan {
            // The errors of its themes are the only ones of the video.
            _ if selected.videos.is_empty() => vec![],
            Err(problem) => vec![Err(vec![problem])],
            Ok(plan) => match self.load(&selected, plan.chapters).await {
                Err(failed) if !whole => vec![Err(problems(failed))],
                loaded => loaded?,
            },
        };
        let beds = loaded.iter().map(bed_name).collect::<Result<Vec<_>, _>>()?;
        let count = selected.videos.len();
        let (to, progress) = match ahead {
            Some(Ahead { videos, progress }) => (videos, Some(progress)),
            None => (vec![], None),
        };
        let one = async |at,
                         local_id: &String,
                         loaded: Loaded,
                         thumbnail: Option<ComingThumbnail>,
                         to: Option<_>| {
            let place = Place { video: at, ..Place::default() };
            let loaded = match loaded {
                Ok(loaded) => loaded,
                Err(problems) => return (Err(problems), Vec::new()),
            };
            let (first, video) = (self.first.clone(), local_id.clone());
            let working = Box::new(move |line| tell(&first, format!("{video}: {line}"), true));
            let steps = Steps::new(&self.runner, local_id, place, Some(working));
            let made = guarded(async {
                let plan = run_targets(loaded.last_chapter(), given)?;
                let keeps = if cloud { DrawKeeps::Files } else { DrawKeeps::Timeline };
                let kept = to.as_ref().map(|_| loaded.clone());
                let listed =
                    selected.videos.iter().find(|video| video.local_id == *local_id).cloned();
                let video = VideoToCheck { keeps, ..self.video(local_id, loaded, plan) };
                let mut written = None;
                let (scene, coming) = (thumbnail.clone(), thumbnail);
                let parts = async {
                    let Some(thumbnail) = &coming else { return Ok(vec![]) };
                    Ok(self.of_thumbnail(&*thumbnail.get().await?))
                };
                let known = |text: &Arc<VideoText>, script: &Script| {
                    let Some(((listed, loaded), to)) = listed.zip(kept).zip(to) else { return };
                    let (text, cues) = (Arc::clone(text), Arc::new(script.cues.clone()));
                    let video = Arc::new(Written { listed, loaded, text, cues, thumbnail: scene });
                    // An error: the save ended.
                    let _ = oneshot::Sender::send(to, Arc::clone(&video));
                    written = Some(video);
                };
                let (model, snapshot) =
                    made_of(&steps, &self.speaker.narrator, video, known, parts).await?;
                // Only the hashes stay: the scenes and the files of all the videos together are large.
                let said = snapshot.filter(|_| written.is_some());
                let drawn = match &coming {
                    Some(thumbnail) => Some(thumbnail.get().await?),
                    None => None,
                };
                let card = match &said {
                    Some(_) => self.card_of(local_id).await?,
                    None => None,
                };
                let said = said.map(|(video, mut bytes)| {
                    bytes.card = card;
                    if let Some(Ok(scene)) = drawn.as_deref() {
                        bytes.thumbnail.clone_from(&scene.bytes);
                    }
                    let clips = self.clips(&video)?;
                    for (chapter, clips) in bytes.chapters.iter_mut().zip(clips) {
                        chapter.clips = clips;
                    }
                    Ok::<_, Failed>(snapshot_video(&video, &bytes))
                });
                Ok((model, said.transpose()?, written))
            });
            (made.await.map_err(problems), steps.printed())
        };
        let own: Vec<_> =
            selected.videos.iter().filter(|_| whole).map(|one| one.local_id.clone()).collect();
        if whole {
            self.told("drawing the thumbnails".to_owned(), false);
        }
        let (drawn, coming): (Vec<_>, Vec<_>) = own.iter().map(|_| oneshot::channel()).unzip();
        let coming = coming.into_iter().map(|one| Some(ComingThumbnail(one.shared())));
        let coming = coming.chain(std::iter::repeat_with(|| None));
        let to = to.into_iter().map(Some).chain(std::iter::repeat_with(|| None));
        let of_videos = selected.videos.iter().zip(loaded).zip(coming).zip(to);
        let running = (1..).zip(of_videos).map(
            |(at, (((ListedVideo { local_id, .. }, loaded), thumbnail), to))| {
                self.told(format!("checking {at}/{count} {local_id}"), false);
                one(at, local_id, loaded, thumbnail, to)
            },
        );
        let mut running: FuturesOrdered<_> = running.collect();
        let mut ends = Vec::with_capacity(count);
        let checks = async {
            while let Some(end) = running.next().await {
                ends.push(end);
                let at = ends.len();
                match progress {
                    Some(progress) => progress.checked(),
                    None => {
                        let local_id = &selected.videos[at - 1].local_id;
                        self.told(format!("checked {at}/{count} {local_id}"), false);
                    }
                }
            }
            Ok(())
        };
        // The checks and the speech of the videos do not wait for the thumbnails.
        let (stopped, ()) = both(self.thumbnails(&own, drawn), checks).await?;
        drop(running);
        let mut videos = Vec::new();
        let mut texts = Vec::new();
        let mut all_written = Vec::new();
        for (ListedVideo { local_id, .. }, (made, printed)) in selected.videos.iter().zip(ends) {
            self.print(printed);
            match made {
                Ok((model, said, written)) => {
                    texts.extend(said);
                    all_written.extend(written);
                    videos.push(VideoOutcome::Checked { model: Box::new(model) });
                }
                Err(problems) if problems.is_empty() => {}
                Err(problems) => {
                    videos.push(VideoOutcome::Failed {
                        local_id: local_id.clone(),
                        findings: problems,
                    });
                }
            }
        }
        let mut playlist = selected.failed.clone();
        if !stopped {
            playlist.extend(self.rules(&selected, beds, whole).await?);
        }
        let types = self.types().await?;
        let mut findings = findings_of(None, None, &types);
        findings.extend(videos.iter().flat_map(findings_of_outcome));
        findings.extend(findings_of(None, None, &playlist));
        if warnings_are_errors {
            for (severity, _) in &mut findings {
                *severity = Severity::Error;
            }
        }
        let end = end(CheckRun {
            label: base_name(&declared.folder).to_owned(),
            local_ids: selected.local_ids.clone(),
            types,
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
        let selected = self.select().await?;
        Ok(self.project(selected, &scope, command.json, None).await?.end)
    }

    /// Does `command`: its end, and what the code of the chapters wrote. `aula build-cloud` has `cloud`: its folder.
    async fn of_command(
        self,
        cwd: &str,
        command: &Command,
        cloud: Option<Out>,
    ) -> (Result<CheckEnd, Failed>, Vec<Printed>) {
        // The steps of the chapters have no error of their own for this.
        if let Err(error) = self.kept.queue.holds("a chapter", ISOLATE_MEMORY) {
            return (Err(too_large(&error, MORE).into()), vec![]);
        }
        if let Some(out) = cloud {
            let made = guarded(self.build_cloud(command, out)).await;
            return (made, self.take_printed());
        }
        let made = guarded(async {
            match command.name {
                CommandName::Timeline => self.timeline(command).await,
                CommandName::Preview => self.preview(cwd, command).await,
                CommandName::Speak => self.speech_files(cwd, command).await,
                CommandName::Export => self.export(cwd, command).await,
                CommandName::Build => self.build(cwd, command).await,
                _ => self.check(command).await,
            }
        });
        (made.await, self.take_printed())
    }
}

/// Shows a line of the progress of the command that works for `first`, or with `working` one that says only that the command
/// goes on.
pub fn tell(first: &First, line: String, working: bool) {
    first.tell(move |scope| {
        let state = State::of(scope);
        // A terminal that is closed does not stop the command.
        let _ = state.show(&line, working);
    });
}

/// The line with what the speech server took, for a person who runs `command`.
fn spent(own: &Own, command: &Command) -> Option<String> {
    let for_person =
        matches!(command.name, CommandName::Speak | CommandName::Export | CommandName::Build);
    own.turns.spent().filter(|_| for_person).map(|spent| format!("{spent}\n"))
}

/// Runs `command`, one of those of this module: the exit code. `entry` is the module of the program. At the end, also after an
/// error, a person reads what the speech server took.
pub fn run(
    scope: &mut v8::PinScope<'_, '_>,
    entry: &str,
    command: &Command,
) -> Result<i32, String> {
    let ended = run_command(scope, entry, command);
    let state = State::of(scope);
    if let Some(spent) = spent(&state.own, command) {
        let said = say(state, vec![], &spent, ended != Ok(0));
        said.map_err(|failure| failure.message)?;
    }
    ended
}

fn run_command(
    scope: &mut v8::PinScope<'_, '_>,
    entry: &str,
    command: &Command,
) -> Result<i32, String> {
    let folder =
        resolve(&State::of(scope).host.env().cwd, command.project.as_deref().unwrap_or("."));
    let made = made(scope, entry, command, &folder);
    let state = State::of(scope);
    let failed = |failure: Failure| failure.message;
    // Those that no report has. They are above the error of the code.
    let mut found = state.types()?;
    let (made, printed) = match made {
        Ok(ended) => ended,
        Err(error) => {
            say(state, vec![], &report::text(&found), true).map_err(failed)?;
            return Err(error);
        }
    };
    let (lines, ok) = match made {
        Ok(CheckEnd { lines, ok }) => (lines, ok && !found.iter().any(Diagnostic::is_error)),
        Err(problems) => {
            found.extend(problems);
            let json = |found| vec![findings_json(base_name(&folder), found)];
            (if command.json { json(std::mem::take(&mut found)) } else { vec![] }, false)
        }
    };
    say(state, printed, &report::text(&found), true).map_err(failed)?;
    say(state, vec![], &text_of(&lines), false).map_err(failed)?;
    Ok(i32::from(!ok))
}

/// The text of `lines`.
fn text_of(lines: &[String]) -> String {
    lines.iter().map(|line| format!("{line}\n")).collect()
}

/// Writes what the code of the chapters wrote, then `text`, in place of the line of the progress.
fn say(state: &mut State, printed: Vec<Printed>, text: &str, message: bool) -> Result<(), Failure> {
    state.clear()?;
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
    let state = State::of(scope);
    state.progress = ProgressLine::new(match command.name {
        CommandName::BuildCloud => Reader::Server,
        _ if state.host.env().terminal => Reader::Terminal,
        _ => Reader::Nobody,
    });
    if let Some(phrase) = &command.text {
        return Ok((speech_files::of_phrase(scope, phrase, command, &cwd)?, vec![]));
    }
    if command.name == CommandName::BuildCloud {
        let out = resolve(&cwd, command.positional.first().map_or("", String::as_str));
        match Out::new(state, &out, folder) {
            Ok(out) => cloud = Some(out),
            Err(problem) => return Ok((Err(vec![problem]), vec![])),
        }
    }
    let exports = load(scope, entry)?;
    State::of(scope).show("loading the project", false).map_err(failed)?;
    if let Err(problems) = project::open(scope, folder, command, None).map_err(failed)? {
        let ended = match cloud {
            Some(out) => {
                Ok(cloud::refused(State::of(scope), vec![], &out, &problems).map_err(failed)?)
            }
            None => Err(problems),
        };
        return Ok((ended, vec![]));
    }
    State::of(scope).show("checking the types", false).map_err(failed)?;
    State::of(scope).show("loading the videos", false).map_err(failed)?;
    let steps = serve(scope, exports)?;
    let checking = Checking::new(scope, steps).map_err(failed)?;
    let command = command.clone();
    let (made, printed) =
        on_thread(scope, async move || checking.of_command(&cwd, &command, cloud).await)?;
    Ok((made.map_err(problems), printed))
}
